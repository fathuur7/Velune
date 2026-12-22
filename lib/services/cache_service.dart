import 'dart:io';
import 'package:dio/dio.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import '../core/models/music_models.dart';
import 'database_service.dart';
import 'innertube_client.dart';

/// Offline download & LRU auto-cache manager for audio streams.
class CacheService {
  final Dio _dio;
  final DatabaseService _db;
  final InnerTubeClient _innertube;
  final Set<String> _inFlight = {};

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

  /// Resolves a playable audio stream — local cache first, then InnerTube direct cascade.
  Future<ResolvedStreamInfo> resolveStream(Track track) async {
    final cached = await _db.getCachedAudio(track.videoId);
    if (cached != null && File(cached.filePath).existsSync()) {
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
    }

    final meta = await _innertube.fetchPlayerMetadata(track.videoId);
    final direct = meta.directAudio;
    if (direct == null) {
      throw const InnerTubeException(
        'No direct audio stream available for this track right now',
      );
    }

    return ResolvedStreamInfo(
      videoId: track.videoId,
      streamUrl: direct.url,
      mimeType: direct.mimeType,
      bitrateKbps: direct.bitrateKbps,
      loudnessDb: direct.loudnessDb ?? meta.loudnessDb,
      durationSeconds: direct.durationSeconds ?? meta.durationSeconds ?? track.durationSeconds,
      source: 'innertube',
      isCached: false,
      isPinned: false,
    );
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
      if (stream.localFilePath != null && File(stream.localFilePath!).existsSync()) {
        if (pin) await _db.setPinnedCachedAudio(track.videoId, true);
        onProgress?.call(1.0);
        return await _db.getCachedAudio(track.videoId);
      }

      final dir = await _cacheDir();
      final ext = _extFromMime(stream.mimeType);
      final targetPath = p.join(dir.path, '${track.videoId}.$ext');
      final tmpPath = '$targetPath.part';

      await _dio.download(
        stream.streamUrl,
        tmpPath,
        options: Options(
          headers: const {
            'User-Agent':
                'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15',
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
      if (!tmpFile.existsSync()) return null;
      final sizeBytes = await tmpFile.length();
      if (sizeBytes < 4096) {
        await tmpFile.delete();
        return null;
      }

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
