import 'dart:io';
import 'package:dio/dio.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import '../core/models/music_models.dart';
import 'database_service.dart';
import 'innertube_client.dart';

class _MemoryStreamEntry {
  final ResolvedStreamInfo stream;
  final DateTime resolvedAt;
  const _MemoryStreamEntry(this.stream, this.resolvedAt);
}

/// Offline download, LRU auto-cache, and short-lived in-memory stream pre-warm cache.
class CacheService {
  // Keep in-memory CDN URL TTL short (8 min) so IP-bound googlevideo URLs
  // don't go stale across mobile 5G/CGNAT handoffs.
  static const Duration _memoryTtl = Duration(minutes: 8);
  final Dio _dio;
  final DatabaseService _db;
  final InnerTubeClient _innertube;
  final Set<String> _inFlight = {};
  final Map<String, _MemoryStreamEntry> _resolvedCache = {};
  final Map<String, Future<ResolvedStreamInfo>> _pendingResolves = {};

  CacheService({
    required Dio dio,
    required DatabaseService db,
    required InnerTubeClient innertube,
  })  : _dio = dio,
        _db = db,
        _innertube = innertube;

  Future<Directory> _cacheDir() async {
    final base = await getApplicationDocumentsDirectory();
    final dir = Directory(p.join(base.path, 'audio_cache'));
    if (!dir.existsSync()) {
      await dir.create(recursive: true);
    }
    return dir;
  }

  String _extFromMime(String mime) {
    final m = mime.toLowerCase();
    if (m.contains('mp4') || m.contains('m4a') || m.contains('aac')) return 'm4a';
    if (m.contains('webm') || m.contains('opus')) return 'webm';
    if (m.contains('ogg')) return 'ogg';
    return 'audio';
  }

  /// Validates that a local cached audio file is non-trivial and is real binary
  /// media rather than an HLS `.m3u8` text playlist or an HTML error response.
  static bool isValidCachedAudioFile(File file) {
    try {
      if (!file.existsSync()) return false;
      if (file.lengthSync() < 4096) return false;
      final raf = file.openSync(mode: FileMode.read);
      try {
        final header = raf.readSync(16);
        if (header.length < 8) return false;
        final prefix = String.fromCharCodes(header).trimLeft().toLowerCase();
        if (prefix.startsWith('#extm3u') ||
            prefix.startsWith('<!doc') ||
            prefix.startsWith('<html') ||
            prefix.startsWith('{')) {
          return false;
        }
      } finally {
        raf.closeSync();
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  /// Evicts any cached in-memory stream URL for [videoId] after a playback error.
  void invalidateStream(String videoId) {
    _resolvedCache.remove(videoId);
    _pendingResolves.remove(videoId);
  }

  /// Resolves a playable audio stream: local disk cache first, then in-memory
  /// pre-warmed stream URL, then InnerTube direct cascade.
  Future<ResolvedStreamInfo> resolveStream(
    Track track, {
    bool forceRefresh = false,
  }) async {
    if (!forceRefresh) {
      final cached = await _db.getCachedAudio(track.videoId);
      if (cached != null) {
        final f = File(cached.filePath);
        if (isValidCachedAudioFile(f)) {
          await _db.touchCachedAudio(track.videoId);
          return ResolvedStreamInfo(
            videoId: track.videoId,
            streamUrl: Uri.file(cached.filePath).toString(),
            localFilePath: cached.filePath,
            mimeType: cached.mimeType,
            bitrateKbps: cached.bitrateKbps,
            loudnessDb: cached.loudnessDb,
            durationSeconds: track.durationSeconds,
            source: 'cache',
            isCached: true,
            isPinned: cached.isPinned,
          );
        } else {
          // Self-heal truncated, corrupted, or mis-cached HLS `.m3u8` disk entries
          await deleteCachedTrack(track.videoId);
        }
      }
    }

    if (!forceRefresh) {
      final mem = _resolvedCache[track.videoId];
      if (mem != null &&
          DateTime.now().difference(mem.resolvedAt) < _memoryTtl) {
        return mem.stream;
      }
      final inflight = _pendingResolves[track.videoId];
      if (inflight != null) {
        return inflight;
      }
    } else {
      invalidateStream(track.videoId);
    }

    final future = _fetchAndMemoize(track);
    _pendingResolves[track.videoId] = future;
    try {
      return await future;
    } finally {
      _pendingResolves.remove(track.videoId);
    }
  }

  /// Silently pre-resolves an upcoming track in the background so Next/Auto-advance
  /// starts playing immediately without waiting for InnerTube + CDN probing.
  Future<void> prewarmTrack(Track track) async {
    if (track.videoId.isEmpty) return;
    final mem = _resolvedCache[track.videoId];
    if (mem != null &&
        DateTime.now().difference(mem.resolvedAt) < _memoryTtl) {
      return;
    }
    if (_pendingResolves.containsKey(track.videoId)) return;
    try {
      await resolveStream(track);
    } catch (_) {}
  }

  Future<ResolvedStreamInfo> _fetchAndMemoize(Track track) async {
    final meta = await _innertube.fetchPlayerMetadata(track.videoId);
    final direct = meta.directAudio;
    if (direct == null) {
      throw const InnerTubeException(
        'No direct audio stream available for this track right now',
      );
    }

    final info = ResolvedStreamInfo(
      videoId: track.videoId,
      streamUrl: direct.url,
      mimeType: direct.mimeType,
      bitrateKbps: direct.bitrateKbps,
      loudnessDb: direct.loudnessDb ?? meta.loudnessDb,
      durationSeconds:
          direct.durationSeconds ?? meta.durationSeconds ?? track.durationSeconds,
      source: 'innertube',
      isCached: false,
      isPinned: false,
      userAgent: direct.userAgent,
    );
    if (_resolvedCache.length > 32) {
      _resolvedCache.remove(_resolvedCache.keys.first);
    }
    _resolvedCache[track.videoId] = _MemoryStreamEntry(info, DateTime.now());
    return info;
  }

  /// Downloads and caches [track] to local disk. Set [pin] to true for explicit Offline Downloads.
  Future<CachedAudioRow?> cacheTrack(
    Track track, {
    ResolvedStreamInfo? existingStream,
    bool pin = false,
    int maxCacheMb = 1024,
    void Function(double progress)? onProgress,
  }) async {
    if (_inFlight.contains(track.videoId)) return null;
    final existing = await _db.getCachedAudio(track.videoId);
    if (existing != null && File(existing.filePath).existsSync()) {
      if (pin && !existing.isPinned) {
        await _db.setPinnedCachedAudio(track.videoId, true);
      }
      onProgress?.call(1.0);
      return existing;
    }

    _inFlight.add(track.videoId);
    try {
      final stream = existingStream ?? await resolveStream(track);
      if (stream.localFilePath != null &&
          isValidCachedAudioFile(File(stream.localFilePath!))) {
        if (pin) await _db.setPinnedCachedAudio(track.videoId, true);
        onProgress?.call(1.0);
        return await _db.getCachedAudio(track.videoId);
      }

      // Never save HLS `.m3u8` text manifests as local audio files
      final mimeLower = stream.mimeType.toLowerCase();
      if (mimeLower.contains('mpegurl') ||
          stream.streamUrl.toLowerCase().contains('.m3u8')) {
        return null;
      }

      final dir = await _cacheDir();
      final ext = _extFromMime(stream.mimeType);
      final targetPath = p.join(dir.path, '${track.videoId}.$ext');
      final tmpPath = '$targetPath.part';

      await _dio.download(
        stream.streamUrl,
        tmpPath,
        options: Options(
          headers: {
            'User-Agent': stream.userAgent ??
                'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)',
          },
          receiveTimeout: const Duration(minutes: 3),
        ),
        onReceiveProgress: (received, total) {
          if (total > 0) {
            onProgress?.call((received / total).clamp(0.0, 1.0));
          }
        },
      );

      final tmpFile = File(tmpPath);
      if (!isValidCachedAudioFile(tmpFile)) {
        if (tmpFile.existsSync()) await tmpFile.delete();
        return null;
      }
      final sizeBytes = await tmpFile.length();

      final targetFile = File(targetPath);
      if (targetFile.existsSync()) await targetFile.delete();
      await tmpFile.rename(targetPath);

      final row = CachedAudioRow(
        videoId: track.videoId,
        filePath: targetPath,
        mimeType: stream.mimeType,
        sizeBytes: sizeBytes,
        bitrateKbps: stream.bitrateKbps,
        loudnessDb: stream.loudnessDb,
        isPinned: pin,
        lastAccessed: DateTime.now().millisecondsSinceEpoch ~/ 1000,
      );
      await _db.upsertCachedAudio(track, row);
      await evictOverBudget(maxCacheMb);
      onProgress?.call(1.0);
      return row;
    } catch (_) {
      return null;
    } finally {
      _inFlight.remove(track.videoId);
    }
  }

  Future<void> setPinned(String videoId, bool pinned) async {
    await _db.setPinnedCachedAudio(videoId, pinned);
  }

  Future<void> deleteCachedTrack(String videoId) async {
    final row = await _db.getCachedAudio(videoId);
    if (row != null) {
      final f = File(row.filePath);
      if (f.existsSync()) {
        try {
          await f.delete();
        } catch (_) {}
      }
    }
    await _db.removeCachedAudioRow(videoId);
  }

  Future<void> clearUnpinnedCache() async {
    final rows = await _db.getEvictableCacheRows();
    for (final row in rows) {
      final f = File(row.filePath);
      if (f.existsSync()) {
        try {
          await f.delete();
        } catch (_) {}
      }
      await _db.removeCachedAudioRow(row.videoId);
    }
  }

  Future<void> evictOverBudget(int maxCacheMb) async {
    final maxBytes = maxCacheMb * 1024 * 1024;
    final summary = await _db.getCacheSummary(maxCacheMb);
    if (summary.totalBytes <= maxBytes) return;

    var currentBytes = summary.totalBytes;
    final evictable = await _db.getEvictableCacheRows();
    for (final row in evictable) {
      if (currentBytes <= maxBytes) break;
      final f = File(row.filePath);
      if (f.existsSync()) {
        try {
          await f.delete();
        } catch (_) {}
      }
      await _db.removeCachedAudioRow(row.videoId);
      currentBytes -= row.sizeBytes;
    }
  }
}
