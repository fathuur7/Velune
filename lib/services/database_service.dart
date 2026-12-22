import 'dart:convert';
import 'dart:io';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import 'package:sqflite/sqflite.dart';
import 'package:uuid/uuid.dart';
import '../core/models/music_models.dart';

class CachedAudioRow {
  final String videoId;
  final String filePath;
  final String mimeType;
  final int sizeBytes;
  final int? bitrateKbps;
  final double? loudnessDb;
  final bool isPinned;
  final int lastAccessed;

  const CachedAudioRow({
    required this.videoId,
    required this.filePath,
    required this.mimeType,
    required this.sizeBytes,
    this.bitrateKbps,
    this.loudnessDb,
    required this.isPinned,
    required this.lastAccessed,
  });
}

/// Full local SQLite repository matching `velune-desktop/src-tauri/src/db.rs`.
class DatabaseService {
  Database? _db;
  final String? _customPath;
  final Uuid _uuid = const Uuid();

  DatabaseService({String? customPath}) : _customPath = customPath;

  Future<Database> get database async {
    if (_db != null && _db!.isOpen) return _db!;
    final dbPath = _customPath ??
        p.join((await getApplicationDocumentsDirectory()).path, 'velune.db');
    _db = await openDatabase(
      dbPath,
      version: 1,
      onConfigure: (db) async {
        await db.execute('PRAGMA foreign_keys = ON');
      },
      onCreate: (db, version) async {
        await db.execute('''
          CREATE TABLE IF NOT EXISTS tracks (
            video_id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            artists_json TEXT NOT NULL,
            album_json TEXT,
            duration_seconds INTEGER,
            thumbnail TEXT NOT NULL,
            is_explicit INTEGER NOT NULL DEFAULT 0,
            updated_at INTEGER NOT NULL
          )
        ''');
        await db.execute('''
          CREATE TABLE IF NOT EXISTS liked_songs (
            video_id TEXT PRIMARY KEY,
            liked_at INTEGER NOT NULL,
            FOREIGN KEY (video_id) REFERENCES tracks(video_id) ON DELETE CASCADE
          )
        ''');
        await db.execute('''
          CREATE TABLE IF NOT EXISTS playlists (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
          )
        ''');
        await db.execute('''
          CREATE TABLE IF NOT EXISTS playlist_tracks (
            playlist_id TEXT NOT NULL,
            video_id TEXT NOT NULL,
            position INTEGER NOT NULL,
            added_at INTEGER NOT NULL,
            PRIMARY KEY (playlist_id, video_id),
            FOREIGN KEY (playlist_id) REFERENCES playlists(id) ON DELETE CASCADE,
            FOREIGN KEY (video_id) REFERENCES tracks(video_id) ON DELETE CASCADE
          )
        ''');
        await db.execute('''
          CREATE TABLE IF NOT EXISTS play_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            video_id TEXT NOT NULL,
            played_at INTEGER NOT NULL,
            FOREIGN KEY (video_id) REFERENCES tracks(video_id) ON DELETE CASCADE
          )
        ''');
        await db.execute(
          'CREATE INDEX IF NOT EXISTS idx_history_played_at ON play_history(played_at DESC)',
        );
        await db.execute(
          'CREATE INDEX IF NOT EXISTS idx_history_video_id ON play_history(video_id)',
        );
        await db.execute('''
          CREATE TABLE IF NOT EXISTS cached_audio (
            video_id TEXT PRIMARY KEY,
            file_path TEXT NOT NULL,
            mime_type TEXT NOT NULL,
            size_bytes INTEGER NOT NULL,
            bitrate_kbps INTEGER,
            loudness_db REAL,
            is_pinned INTEGER NOT NULL DEFAULT 0,
            last_accessed INTEGER NOT NULL
          )
        ''');
        await db.execute('''
          CREATE TABLE IF NOT EXISTS lyrics_cache (
            video_id TEXT NOT NULL,
            provider TEXT NOT NULL,
            payload_json TEXT NOT NULL,
            fetched_at INTEGER NOT NULL,
            PRIMARY KEY (video_id, provider)
          )
        ''');
        await db.execute('''
          CREATE TABLE IF NOT EXISTS sponsorblock_cache (
            video_id TEXT PRIMARY KEY,
            segments_json TEXT NOT NULL,
            fetched_at INTEGER NOT NULL
          )
        ''');
        await db.execute('''
          CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value_json TEXT NOT NULL
          )
        ''');
      },
    );
    return _db!;
  }

  Future<void> close() async {
    await _db?.close();
    _db = null;
  }

  int _nowSec() => DateTime.now().millisecondsSinceEpoch ~/ 1000;

  Future<void> upsertTrack(Track track, {DatabaseExecutor? exec}) async {
    final db = exec ?? await database;
    final artistsJson = jsonEncode(track.artists.map((a) => a.toJson()).toList());
    final albumJson = track.album != null ? jsonEncode(track.album!.toJson()) : null;
    final now = _nowSec();
    await db.rawInsert(
      '''
      INSERT INTO tracks (video_id, title, artists_json, album_json, duration_seconds, thumbnail, is_explicit, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(video_id) DO UPDATE SET
        title = excluded.title,
        artists_json = excluded.artists_json,
        album_json = COALESCE(excluded.album_json, tracks.album_json),
        duration_seconds = COALESCE(excluded.duration_seconds, tracks.duration_seconds),
        thumbnail = CASE WHEN excluded.thumbnail != '' THEN excluded.thumbnail ELSE tracks.thumbnail END,
        is_explicit = excluded.is_explicit,
        updated_at = excluded.updated_at
      ''',
      [
        track.videoId,
        track.title,
        artistsJson,
        albumJson,
        track.durationSeconds,
        track.thumbnail,
        track.isExplicit ? 1 : 0,
        now,
      ],
    );
  }

  Track _rowToTrack(Map<String, Object?> row) {
    final artists = <ArtistRef>[];
    try {
      final raw = jsonDecode((row['artists_json'] as String?) ?? '[]');
      if (raw is List) {
        for (final a in raw) {
          if (a is Map<String, dynamic>) artists.add(ArtistRef.fromJson(a));
        }
      }
    } catch (_) {}

    AlbumRef? album;
    final rawAlbum = row['album_json'] as String?;
    if (rawAlbum != null && rawAlbum.isNotEmpty) {
      try {
        final decoded = jsonDecode(rawAlbum);
        if (decoded is Map<String, dynamic>) album = AlbumRef.fromJson(decoded);
      } catch (_) {}
    }

    return Track(
      videoId: (row['video_id'] as String?) ?? '',
      title: (row['title'] as String?) ?? '',
      artists: artists,
      album: album,
      durationSeconds: (row['duration_seconds'] as num?)?.toInt(),
      thumbnail: (row['thumbnail'] as String?) ?? '',
      isExplicit: ((row['is_explicit'] as num?)?.toInt() ?? 0) != 0,
    );
  }

  // --- Likes ---

  Future<bool> toggleLike(Track track) async {
    final db = await database;
    await upsertTrack(track, exec: db);
    final rows = await db.query(
      'liked_songs',
      columns: ['video_id'],
      where: 'video_id = ?',
      whereArgs: [track.videoId],
      limit: 1,
    );
    if (rows.isNotEmpty) {
      await db.delete('liked_songs', where: 'video_id = ?', whereArgs: [track.videoId]);
      return false;
    } else {
      await db.insert('liked_songs', {
        'video_id': track.videoId,
        'liked_at': _nowSec(),
      });
      return true;
    }
  }

  Future<int> upsertLikedTracksBulk(List<Track> tracks) async {
    final db = await database;
    var inserted = 0;
    final baseTs = _nowSec();
    await db.transaction((txn) async {
      for (var i = 0; i < tracks.length; i++) {
        final t = tracks[i];
        if (t.videoId.isEmpty) continue;
        await upsertTrack(t, exec: txn);
        final res = await txn.rawInsert(
          'INSERT OR IGNORE INTO liked_songs (video_id, liked_at) VALUES (?, ?)',
          [t.videoId, baseTs - i],
        );
        if (res > 0) inserted += 1;
      }
    });
    return inserted;
  }

  Future<Set<String>> getLikedIds() async {
    final db = await database;
    final rows = await db.query(
      'liked_songs',
      columns: ['video_id'],
      orderBy: 'liked_at DESC',
    );
    return rows.map((r) => r['video_id'] as String).toSet();
  }

  Future<List<Track>> getLikedTracks() async {
    final db = await database;
    final rows = await db.rawQuery('''
      SELECT t.video_id, t.title, t.artists_json, t.album_json, t.duration_seconds, t.thumbnail, t.is_explicit
      FROM liked_songs l
      JOIN tracks t ON t.video_id = l.video_id
      ORDER BY l.liked_at DESC
    ''');
    return rows.map(_rowToTrack).toList();
  }

  // --- Local Playlists ---

  Future<List<LocalPlaylist>> listPlaylists() async {
    final db = await database;
    final rows = await db.rawQuery('''
      SELECT p.id, p.name, p.created_at, p.updated_at,
             (SELECT COUNT(*) FROM playlist_tracks pt WHERE pt.playlist_id = p.id) AS track_count,
             (SELECT t.thumbnail FROM playlist_tracks pt JOIN tracks t ON t.video_id = pt.video_id
              WHERE pt.playlist_id = p.id ORDER BY pt.position ASC LIMIT 1) AS cover
      FROM playlists p
      ORDER BY p.updated_at DESC
    ''');
    return rows
        .map(
          (r) => LocalPlaylist(
            id: r['id'] as String,
            name: r['name'] as String,
            createdAt: (r['created_at'] as num).toInt(),
            updatedAt: (r['updated_at'] as num).toInt(),
            trackCount: (r['track_count'] as num).toInt(),
            coverThumbnail: r['cover'] as String?,
          ),
        )
        .toList();
  }

  Future<LocalPlaylist> createPlaylist(String name) async {
    final db = await database;
    final id = _uuid.v4();
    final now = _nowSec();
    final finalName = name.trim().isEmpty ? 'Untitled Playlist' : name.trim();
    await db.insert('playlists', {
      'id': id,
      'name': finalName,
      'created_at': now,
      'updated_at': now,
    });
    return LocalPlaylist(
      id: id,
      name: finalName,
      createdAt: now,
      updatedAt: now,
      trackCount: 0,
    );
  }

  Future<void> renamePlaylist(String playlistId, String name) async {
    final db = await database;
    final clean = name.trim();
    if (clean.isEmpty) return;
    await db.update(
      'playlists',
      {'name': clean, 'updated_at': _nowSec()},
      where: 'id = ?',
      whereArgs: [playlistId],
    );
  }

  Future<void> deletePlaylist(String playlistId) async {
    final db = await database;
    await db.delete('playlists', where: 'id = ?', whereArgs: [playlistId]);
  }

  Future<LocalPlaylistDetail?> getPlaylistDetail(String playlistId) async {
    final db = await database;
    final plRows = await db.query(
      'playlists',
      where: 'id = ?',
      whereArgs: [playlistId],
      limit: 1,
    );
    if (plRows.isEmpty) return null;
    final pl = plRows.first;

    final trackRows = await db.rawQuery('''
      SELECT t.video_id, t.title, t.artists_json, t.album_json, t.duration_seconds, t.thumbnail, t.is_explicit
      FROM playlist_tracks pt
      JOIN tracks t ON t.video_id = pt.video_id
      WHERE pt.playlist_id = ?
      ORDER BY pt.position ASC, pt.added_at ASC
    ''', [playlistId]);
    final tracks = trackRows.map(_rowToTrack).toList();
    return LocalPlaylistDetail(
      playlist: LocalPlaylist(
        id: pl['id'] as String,
        name: pl['name'] as String,
        createdAt: (pl['created_at'] as num).toInt(),
        updatedAt: (pl['updated_at'] as num).toInt(),
        trackCount: tracks.length,
        coverThumbnail: tracks.isNotEmpty ? tracks.first.thumbnail : null,
      ),
      tracks: tracks,
    );
  }

  Future<void> addTrackToPlaylist(String playlistId, Track track) async {
    final db = await database;
    await upsertTrack(track, exec: db);
    final maxRes = await db.rawQuery(
      'SELECT COALESCE(MAX(position), -1) + 1 AS next_pos FROM playlist_tracks WHERE playlist_id = ?',
      [playlistId],
    );
    final nextPos = (maxRes.first['next_pos'] as num?)?.toInt() ?? 0;
    final now = _nowSec();
    await db.rawInsert(
      'INSERT OR IGNORE INTO playlist_tracks (playlist_id, video_id, position, added_at) VALUES (?, ?, ?, ?)',
      [playlistId, track.videoId, nextPos, now],
    );
    await db.update(
      'playlists',
      {'updated_at': now},
      where: 'id = ?',
      whereArgs: [playlistId],
    );
  }

  Future<void> removeTrackFromPlaylist(String playlistId, String videoId) async {
    final db = await database;
    await db.delete(
      'playlist_tracks',
      where: 'playlist_id = ? AND video_id = ?',
      whereArgs: [playlistId, videoId],
    );
    await db.update(
      'playlists',
      {'updated_at': _nowSec()},
      where: 'id = ?',
      whereArgs: [playlistId],
    );
  }

  Future<void> reorderPlaylistTrack(
    String playlistId,
    int fromIndex,
    int toIndex,
  ) async {
    final db = await database;
    final rows = await db.query(
      'playlist_tracks',
      columns: ['video_id'],
      where: 'playlist_id = ?',
      whereArgs: [playlistId],
      orderBy: 'position ASC, added_at ASC',
    );
    final ids = rows.map((r) => r['video_id'] as String).toList();
    if (fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= ids.length ||
        toIndex >= ids.length ||
        fromIndex == toIndex) {
      return;
    }
    final moved = ids.removeAt(fromIndex);
    ids.insert(toIndex, moved);

    final now = _nowSec();
    await db.transaction((txn) async {
      for (var i = 0; i < ids.length; i++) {
        await txn.update(
          'playlist_tracks',
          {'position': i},
          where: 'playlist_id = ? AND video_id = ?',
          whereArgs: [playlistId, ids[i]],
        );
      }
      await txn.update(
        'playlists',
        {'updated_at': now},
        where: 'id = ?',
        whereArgs: [playlistId],
      );
    });
  }

  // --- History & Stats ---

  Future<void> recordPlay(Track track) async {
    final db = await database;
    await upsertTrack(track, exec: db);
    await db.insert('play_history', {
      'video_id': track.videoId,
      'played_at': _nowSec(),
    });
  }

  Future<List<HistoryEntry>> getHistory({int limit = 100}) async {
    final db = await database;
    final rows = await db.rawQuery('''
      SELECT h.id, h.played_at, t.video_id, t.title, t.artists_json, t.album_json, t.duration_seconds, t.thumbnail, t.is_explicit
      FROM play_history h
      JOIN tracks t ON t.video_id = h.video_id
      ORDER BY h.played_at DESC
      LIMIT ?
    ''', [limit]);
    return rows
        .map(
          (r) => HistoryEntry(
            id: (r['id'] as num).toInt(),
            playedAt: (r['played_at'] as num).toInt(),
            track: _rowToTrack(r),
          ),
        )
        .toList();
  }

  Future<void> clearHistory() async {
    final db = await database;
    await db.delete('play_history');
  }

  Future<ListeningStats> getListeningStats() async {
    final db = await database;
    final summary = await db.rawQuery('''
      SELECT COUNT(*) AS total_plays,
             COUNT(DISTINCT h.video_id) AS unique_tracks,
             COALESCE(SUM(COALESCE(t.duration_seconds, 200)), 0) AS total_sec
      FROM play_history h
      LEFT JOIN tracks t ON t.video_id = h.video_id
    ''');
    final totalPlays = (summary.first['total_plays'] as num?)?.toInt() ?? 0;
    final uniqueTracks = (summary.first['unique_tracks'] as num?)?.toInt() ?? 0;
    final totalSec = (summary.first['total_sec'] as num?)?.toInt() ?? 0;

    final topTrackRows = await db.rawQuery('''
      SELECT t.video_id, t.title, t.artists_json, t.album_json, t.duration_seconds, t.thumbnail, t.is_explicit,
             COUNT(*) AS plays
      FROM play_history h
      JOIN tracks t ON t.video_id = h.video_id
      GROUP BY h.video_id
      ORDER BY plays DESC
      LIMIT 15
    ''');

    final topTracks = topTrackRows
        .map(
          (r) => TopTrackStat(
            track: _rowToTrack(r),
            playCount: (r['plays'] as num).toInt(),
          ),
        )
        .toList();

    // Aggregate top artists from play history
    final allPlayedRows = await db.rawQuery('''
      SELECT t.artists_json, t.thumbnail, COUNT(*) AS plays
      FROM play_history h
      JOIN tracks t ON t.video_id = h.video_id
      GROUP BY h.video_id
    ''');
    final artistCounts = <String, ({int plays, String? browseId, String thumb})>{};
    for (final r in allPlayedRows) {
      final plays = (r['plays'] as num).toInt();
      final thumb = (r['thumbnail'] as String?) ?? '';
      try {
        final list = jsonDecode((r['artists_json'] as String?) ?? '[]');
        if (list is List && list.isNotEmpty) {
          final first = list.first;
          if (first is Map<String, dynamic>) {
            final name = (first['name'] as String?)?.trim() ?? '';
            if (name.isEmpty) continue;
            final bid = first['browseId'] as String?;
            final cur = artistCounts[name];
            artistCounts[name] = (
              plays: (cur?.plays ?? 0) + plays,
              browseId: cur?.browseId ?? bid,
              thumb: (cur?.thumb.isNotEmpty ?? false) ? cur!.thumb : thumb,
            );
          }
        }
      } catch (_) {}
    }

    final topArtists = artistCounts.entries
        .map(
          (e) => TopArtistStat(
            artistName: e.key,
            browseId: e.value.browseId,
            playCount: e.value.plays,
            thumbnail: e.value.thumb,
          ),
        )
        .toList()
      ..sort((a, b) => b.playCount.compareTo(a.playCount));

    return ListeningStats(
      totalPlays: totalPlays,
      uniqueTracks: uniqueTracks,
      estimatedMinutes: totalSec ~/ 60,
      topTracks: topTracks,
      topArtists: topArtists.take(10).toList(),
    );
  }

  // --- Cached / Offline Audio ---

  Future<CachedAudioRow?> getCachedAudio(String videoId) async {
    final db = await database;
    final rows = await db.query(
      'cached_audio',
      where: 'video_id = ?',
      whereArgs: [videoId],
      limit: 1,
    );
    if (rows.isEmpty) return null;
    final r = rows.first;
    final filePath = r['file_path'] as String;
    if (!File(filePath).existsSync()) {
      await db.delete('cached_audio', where: 'video_id = ?', whereArgs: [videoId]);
      return null;
    }
    return CachedAudioRow(
      videoId: r['video_id'] as String,
      filePath: filePath,
      mimeType: r['mime_type'] as String,
      sizeBytes: (r['size_bytes'] as num).toInt(),
      bitrateKbps: (r['bitrate_kbps'] as num?)?.toInt(),
      loudnessDb: (r['loudness_db'] as num?)?.toDouble(),
      isPinned: ((r['is_pinned'] as num?)?.toInt() ?? 0) != 0,
      lastAccessed: (r['last_accessed'] as num).toInt(),
    );
  }

  Future<void> upsertCachedAudio(Track track, CachedAudioRow row) async {
    final db = await database;
    await upsertTrack(track, exec: db);
    await db.rawInsert(
      '''
      INSERT INTO cached_audio (video_id, file_path, mime_type, size_bytes, bitrate_kbps, loudness_db, is_pinned, last_accessed)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(video_id) DO UPDATE SET
        file_path = excluded.file_path,
        mime_type = excluded.mime_type,
        size_bytes = excluded.size_bytes,
        bitrate_kbps = excluded.bitrate_kbps,
        loudness_db = COALESCE(excluded.loudness_db, cached_audio.loudness_db),
        is_pinned = MAX(cached_audio.is_pinned, excluded.is_pinned),
        last_accessed = excluded.last_accessed
      ''',
      [
        row.videoId,
        row.filePath,
        row.mimeType,
        row.sizeBytes,
        row.bitrateKbps,
        row.loudnessDb,
        row.isPinned ? 1 : 0,
        row.lastAccessed,
      ],
    );
  }

  Future<void> touchCachedAudio(String videoId) async {
    final db = await database;
    await db.update(
      'cached_audio',
      {'last_accessed': _nowSec()},
      where: 'video_id = ?',
      whereArgs: [videoId],
    );
  }

  Future<void> setPinnedCachedAudio(String videoId, bool pinned) async {
    final db = await database;
    await db.update(
      'cached_audio',
      {'is_pinned': pinned ? 1 : 0, 'last_accessed': _nowSec()},
      where: 'video_id = ?',
      whereArgs: [videoId],
    );
  }

  Future<void> removeCachedAudioRow(String videoId) async {
    final db = await database;
    await db.delete('cached_audio', where: 'video_id = ?', whereArgs: [videoId]);
  }

  Future<CacheSummary> getCacheSummary(int maxCacheMb) async {
    final db = await database;
    final rows = await db.rawQuery('''
      SELECT c.video_id, c.file_path, c.mime_type, c.size_bytes, c.bitrate_kbps, c.loudness_db, c.is_pinned, c.last_accessed,
             t.title, t.artists_json, t.album_json, t.duration_seconds, t.thumbnail, t.is_explicit
      FROM cached_audio c
      JOIN tracks t ON t.video_id = c.video_id
      ORDER BY c.is_pinned DESC, c.last_accessed DESC
    ''');

    final tracks = <CachedTrackInfo>[];
    var totalBytes = 0;
    var pinnedCount = 0;
    for (final r in rows) {
      final path = r['file_path'] as String;
      if (!File(path).existsSync()) continue;
      final size = (r['size_bytes'] as num).toInt();
      final pinned = ((r['is_pinned'] as num?)?.toInt() ?? 0) != 0;
      totalBytes += size;
      if (pinned) pinnedCount += 1;
      tracks.add(
        CachedTrackInfo(
          track: _rowToTrack(r),
          filePath: path,
          sizeBytes: size,
          mimeType: r['mime_type'] as String,
          bitrateKbps: (r['bitrate_kbps'] as num?)?.toInt(),
          loudnessDb: (r['loudness_db'] as num?)?.toDouble(),
          isPinned: pinned,
          lastAccessed: (r['last_accessed'] as num).toInt(),
        ),
      );
    }

    return CacheSummary(
      totalBytes: totalBytes,
      cachedCount: tracks.length,
      pinnedCount: pinnedCount,
      maxCacheMb: maxCacheMb,
      tracks: tracks,
    );
  }

  Future<List<CachedAudioRow>> getEvictableCacheRows() async {
    final db = await database;
    final rows = await db.query(
      'cached_audio',
      where: 'is_pinned = 0',
      orderBy: 'last_accessed ASC',
    );
    return rows
        .map(
          (r) => CachedAudioRow(
            videoId: r['video_id'] as String,
            filePath: r['file_path'] as String,
            mimeType: r['mime_type'] as String,
            sizeBytes: (r['size_bytes'] as num).toInt(),
            bitrateKbps: (r['bitrate_kbps'] as num?)?.toInt(),
            loudnessDb: (r['loudness_db'] as num?)?.toDouble(),
            isPinned: false,
            lastAccessed: (r['last_accessed'] as num).toInt(),
          ),
        )
        .toList();
  }

  // --- Lyrics Cache ---

  Future<LyricsData?> getCachedLyrics(
    String videoId,
    String providerKey, {
    int unsyncedTtlSecs = 6 * 3600,
  }) async {
    final db = await database;
    final rows = await db.query(
      'lyrics_cache',
      where: 'video_id = ? AND provider = ?',
      whereArgs: [videoId, providerKey],
      limit: 1,
    );
    if (rows.isEmpty) return null;
    try {
      final fetchedAt = (rows.first['fetched_at'] as num).toInt();
      final decoded = jsonDecode(rows.first['payload_json'] as String);
      if (decoded is! Map<String, dynamic>) return null;
      final data = LyricsData.fromJson(decoded);
      // Do not permanently freeze unsynced lyrics under "auto"; allow re-probing synced providers.
      if (providerKey == 'auto' &&
          !data.synced &&
          !data.instrumental &&
          (_nowSec() - fetchedAt) > unsyncedTtlSecs) {
        return null;
      }
      return data;
    } catch (_) {
      return null;
    }
  }

  Future<void> saveCachedLyrics(
    String videoId,
    String providerKey,
    LyricsData data,
  ) async {
    final db = await database;
    await db.rawInsert(
      '''
      INSERT INTO lyrics_cache (video_id, provider, payload_json, fetched_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(video_id, provider) DO UPDATE SET
        payload_json = excluded.payload_json,
        fetched_at = excluded.fetched_at
      ''',
      [videoId, providerKey, jsonEncode(data.toJson()), _nowSec()],
    );
  }

  // --- SponsorBlock Cache ---

  Future<List<SponsorSegment>?> getCachedSponsorSegments(
    String videoId,
    int ttlSecs,
  ) async {
    final db = await database;
    final rows = await db.query(
      'sponsorblock_cache',
      where: 'video_id = ?',
      whereArgs: [videoId],
      limit: 1,
    );
    if (rows.isEmpty) return null;
    final fetchedAt = (rows.first['fetched_at'] as num).toInt();
    if ((_nowSec() - fetchedAt) > ttlSecs) return null;
    try {
      final raw = jsonDecode(rows.first['segments_json'] as String);
      if (raw is! List) return null;
      return raw
          .whereType<Map<String, dynamic>>()
          .map(SponsorSegment.fromJson)
          .toList();
    } catch (_) {
      return null;
    }
  }

  Future<void> putCachedSponsorSegments(
    String videoId,
    List<SponsorSegment> segments,
  ) async {
    final db = await database;
    await db.rawInsert(
      '''
      INSERT INTO sponsorblock_cache (video_id, segments_json, fetched_at)
      VALUES (?, ?, ?)
      ON CONFLICT(video_id) DO UPDATE SET
        segments_json = excluded.segments_json,
        fetched_at = excluded.fetched_at
      ''',
      [
        videoId,
        jsonEncode(segments.map((s) => s.toJson()).toList()),
        _nowSec(),
      ],
    );
  }

  // --- Settings & Persisted Queue ---

  Future<AppSettings> loadSettings() async {
    final db = await database;
    final rows = await db.query(
      'settings',
      where: 'key = ?',
      whereArgs: ['app_settings'],
      limit: 1,
    );
    if (rows.isEmpty) return const AppSettings();
    try {
      final decoded = jsonDecode(rows.first['value_json'] as String);
      if (decoded is Map<String, dynamic>) {
        return AppSettings.fromJson(decoded);
      }
    } catch (_) {}
    return const AppSettings();
  }

  Future<void> saveSettings(AppSettings settings) async {
    final db = await database;
    await db.rawInsert(
      '''
      INSERT INTO settings (key, value_json) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json
      ''',
      ['app_settings', settings.encode()],
    );
  }

  Future<PersistedQueue?> loadSavedQueue() async {
    final db = await database;
    final rows = await db.query(
      'settings',
      where: 'key = ?',
      whereArgs: ['saved_queue'],
      limit: 1,
    );
    if (rows.isEmpty) return null;
    try {
      final decoded = jsonDecode(rows.first['value_json'] as String);
      if (decoded is Map<String, dynamic>) {
        return PersistedQueue.fromJson(decoded);
      }
    } catch (_) {}
    return null;
  }

  Future<void> saveQueue(PersistedQueue queue) async {
    final db = await database;
    await db.rawInsert(
      '''
      INSERT INTO settings (key, value_json) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json
      ''',
      ['saved_queue', jsonEncode(queue.toJson())],
    );
  }
}
