import 'dart:convert';

class ArtistRef {
  final String name;
  final String? browseId;

  const ArtistRef({required this.name, this.browseId});

  Map<String, dynamic> toJson() => {
        'name': name,
        'browseId': browseId,
      };

  factory ArtistRef.fromJson(Map<String, dynamic> json) => ArtistRef(
        name: (json['name'] as String?) ?? '',
        browseId: json['browseId'] as String?,
      );
}

class AlbumRef {
  final String name;
  final String? browseId;

  const AlbumRef({required this.name, this.browseId});

  Map<String, dynamic> toJson() => {
        'name': name,
        'browseId': browseId,
      };

  factory AlbumRef.fromJson(Map<String, dynamic> json) => AlbumRef(
        name: (json['name'] as String?) ?? '',
        browseId: json['browseId'] as String?,
      );
}

class Track {
  final String videoId;
  final String title;
  final List<ArtistRef> artists;
  final AlbumRef? album;
  final int? durationSeconds;
  final String thumbnail;
  final bool isExplicit;

  const Track({
    required this.videoId,
    required this.title,
    required this.artists,
    this.album,
    this.durationSeconds,
    required this.thumbnail,
    this.isExplicit = false,
  });

  String get artistDisplay {
    if (artists.isEmpty) return 'Unknown Artist';
    return artists.map((a) => a.name).where((s) => s.isNotEmpty).join(', ');
  }

  Track copyWith({
    String? videoId,
    String? title,
    List<ArtistRef>? artists,
    AlbumRef? album,
    int? durationSeconds,
    String? thumbnail,
    bool? isExplicit,
  }) {
    return Track(
      videoId: videoId ?? this.videoId,
      title: title ?? this.title,
      artists: artists ?? this.artists,
      album: album ?? this.album,
      durationSeconds: durationSeconds ?? this.durationSeconds,
      thumbnail: thumbnail ?? this.thumbnail,
      isExplicit: isExplicit ?? this.isExplicit,
    );
  }

  Map<String, dynamic> toJson() => {
        'videoId': videoId,
        'title': title,
        'artists': artists.map((a) => a.toJson()).toList(),
        'album': album?.toJson(),
        'durationSeconds': durationSeconds,
        'thumbnail': thumbnail,
        'isExplicit': isExplicit,
      };

  factory Track.fromJson(Map<String, dynamic> json) {
    final rawArtists = json['artists'];
    final artists = <ArtistRef>[];
    if (rawArtists is List) {
      for (final a in rawArtists) {
        if (a is Map<String, dynamic>) {
          artists.add(ArtistRef.fromJson(a));
        }
      }
    }
    final rawAlbum = json['album'];
    return Track(
      videoId: (json['videoId'] as String?) ?? '',
      title: (json['title'] as String?) ?? '',
      artists: artists,
      album: rawAlbum is Map<String, dynamic> ? AlbumRef.fromJson(rawAlbum) : null,
      durationSeconds: (json['durationSeconds'] as num?)?.toInt(),
      thumbnail: (json['thumbnail'] as String?) ?? '',
      isExplicit: json['isExplicit'] == true,
    );
  }
}

sealed class BrowseItem {
  const BrowseItem();

  String get dedupeKey;
}

class SongBrowseItem extends BrowseItem {
  final Track track;
  const SongBrowseItem(this.track);

  @override
  String get dedupeKey => 's:${track.videoId}';
}

class AlbumBrowseItem extends BrowseItem {
  final String browseId;
  final String? playlistId;
  final String title;
  final String subtitle;
  final String? year;
  final String thumbnail;
  final bool isExplicit;

  const AlbumBrowseItem({
    required this.browseId,
    this.playlistId,
    required this.title,
    required this.subtitle,
    this.year,
    required this.thumbnail,
    this.isExplicit = false,
  });

  @override
  String get dedupeKey => 'al:$browseId';
}

class ArtistBrowseItem extends BrowseItem {
  final String browseId;
  final String name;
  final String subtitle;
  final String thumbnail;

  const ArtistBrowseItem({
    required this.browseId,
    required this.name,
    required this.subtitle,
    required this.thumbnail,
  });

  @override
  String get dedupeKey => 'ar:$browseId';
}

class PlaylistBrowseItem extends BrowseItem {
  final String browseId;
  final String? playlistId;
  final String title;
  final String author;
  final String thumbnail;

  const PlaylistBrowseItem({
    required this.browseId,
    this.playlistId,
    required this.title,
    required this.author,
    required this.thumbnail,
  });

  @override
  String get dedupeKey => 'pl:$browseId';
}

class ShelfSection {
  final String title;
  final String? subtitle;
  final String layout; // 'quick_picks' | 'carousel' | 'list'
  final List<BrowseItem> items;

  const ShelfSection({
    required this.title,
    this.subtitle,
    required this.layout,
    required this.items,
  });
}

class HomePageData {
  final List<ShelfSection> sections;
  final String? continuation;

  const HomePageData({
    required this.sections,
    this.continuation,
  });
}

class SearchSuggestionsData {
  final List<String> queries;
  final List<BrowseItem> items;

  const SearchSuggestionsData({
    required this.queries,
    required this.items,
  });
}

class SearchPageData {
  final String query;
  final String filter;
  final List<ShelfSection> sections;
  final String? continuation;

  const SearchPageData({
    required this.query,
    required this.filter,
    required this.sections,
    this.continuation,
  });
}

class AlbumDetail {
  final String browseId;
  final String? playlistId;
  final String title;
  final List<ArtistRef> artists;
  final String? year;
  final String? description;
  final String thumbnail;
  final List<Track> tracks;

  const AlbumDetail({
    required this.browseId,
    this.playlistId,
    required this.title,
    required this.artists,
    this.year,
    this.description,
    required this.thumbnail,
    required this.tracks,
  });

  String get artistDisplay =>
      artists.isEmpty ? 'Various Artists' : artists.map((a) => a.name).join(', ');
}

class PlaylistDetail {
  final String browseId;
  final String title;
  final String author;
  final String? description;
  final String? trackCountText;
  final String thumbnail;
  final List<Track> tracks;
  final String? continuation;

  const PlaylistDetail({
    required this.browseId,
    required this.title,
    required this.author,
    this.description,
    this.trackCountText,
    required this.thumbnail,
    required this.tracks,
    this.continuation,
  });
}

class PlaylistContinuationData {
  final List<Track> tracks;
  final String? continuation;

  const PlaylistContinuationData({
    required this.tracks,
    this.continuation,
  });
}

class ArtistDetail {
  final String browseId;
  final String name;
  final String? description;
  final String? subscribers;
  final String thumbnail;
  final List<Track> topSongs;
  final List<ShelfSection> sections;

  const ArtistDetail({
    required this.browseId,
    required this.name,
    this.description,
    this.subscribers,
    required this.thumbnail,
    required this.topSongs,
    required this.sections,
  });
}

class UpNextData {
  final List<Track> tracks;
  final String? lyricsBrowseId;

  const UpNextData({
    required this.tracks,
    this.lyricsBrowseId,
  });
}

class ResolvedStreamInfo {
  final String videoId;
  final String streamUrl;
  final String mimeType;
  final int? bitrateKbps;
  final double? loudnessDb;
  final int? durationSeconds;
  final String source; // 'cache' | 'innertube'
  final bool isCached;
  final bool isPinned;
  final String? localFilePath;
  final String? userAgent;

  const ResolvedStreamInfo({
    required this.videoId,
    required this.streamUrl,
    required this.mimeType,
    this.bitrateKbps,
    this.loudnessDb,
    this.durationSeconds,
    required this.source,
    this.isCached = false,
    this.isPinned = false,
    this.localFilePath,
    this.userAgent,
  });
}

class ResolvedVideoInfo {
  final String videoId;
  final String trackVideoId;
  final String streamUrl;
  final String mimeType;
  final int? width;
  final int? height;
  final int? fps;
  final int? bitrateKbps;
  final int? durationSeconds;
  final String source;
  final bool isCounterpart;
  final String? userAgent;

  const ResolvedVideoInfo({
    required this.videoId,
    required this.trackVideoId,
    required this.streamUrl,
    required this.mimeType,
    this.width,
    this.height,
    this.fps,
    this.bitrateKbps,
    this.durationSeconds,
    required this.source,
    required this.isCounterpart,
    this.userAgent,
  });
}

class LyricWord {
  final int startMs;
  final int endMs;
  final String text;

  const LyricWord({
    required this.startMs,
    required this.endMs,
    required this.text,
  });

  Map<String, dynamic> toJson() => {
        'startMs': startMs,
        'endMs': endMs,
        'text': text,
      };

  factory LyricWord.fromJson(Map<String, dynamic> json) => LyricWord(
        startMs: (json['startMs'] as num?)?.toInt() ?? 0,
        endMs: (json['endMs'] as num?)?.toInt() ?? 0,
        text: (json['text'] as String?) ?? '',
      );
}

class LyricLine {
  final int startMs;
  final int? endMs;
  final String text;
  final List<LyricWord> words;
  final String? romanized;

  const LyricLine({
    required this.startMs,
    this.endMs,
    required this.text,
    this.words = const [],
    this.romanized,
  });

  LyricLine copyWith({
    int? startMs,
    int? endMs,
    String? text,
    List<LyricWord>? words,
    String? romanized,
  }) {
    return LyricLine(
      startMs: startMs ?? this.startMs,
      endMs: endMs ?? this.endMs,
      text: text ?? this.text,
      words: words ?? this.words,
      romanized: romanized ?? this.romanized,
    );
  }

  Map<String, dynamic> toJson() => {
        'startMs': startMs,
        'endMs': endMs,
        'text': text,
        'words': words.map((w) => w.toJson()).toList(),
        'romanized': romanized,
      };

  factory LyricLine.fromJson(Map<String, dynamic> json) {
    final rawWords = json['words'];
    final words = <LyricWord>[];
    if (rawWords is List) {
      for (final w in rawWords) {
        if (w is Map<String, dynamic>) {
          words.add(LyricWord.fromJson(w));
        }
      }
    }
    return LyricLine(
      startMs: (json['startMs'] as num?)?.toInt() ?? 0,
      endMs: (json['endMs'] as num?)?.toInt(),
      text: (json['text'] as String?) ?? '',
      words: words,
      romanized: json['romanized'] as String?,
    );
  }
}

class LyricsData {
  final String provider;
  final bool synced;
  final bool instrumental;
  final List<LyricLine> lines;
  final String? plain;

  const LyricsData({
    required this.provider,
    required this.synced,
    required this.instrumental,
    required this.lines,
    this.plain,
  });

  static const empty = LyricsData(
    provider: 'none',
    synced: false,
    instrumental: false,
    lines: [],
    plain: null,
  );

  LyricsData copyWith({
    String? provider,
    bool? synced,
    bool? instrumental,
    List<LyricLine>? lines,
    String? plain,
  }) {
    return LyricsData(
      provider: provider ?? this.provider,
      synced: synced ?? this.synced,
      instrumental: instrumental ?? this.instrumental,
      lines: lines ?? this.lines,
      plain: plain ?? this.plain,
    );
  }

  Map<String, dynamic> toJson() => {
        'provider': provider,
        'synced': synced,
        'instrumental': instrumental,
        'lines': lines.map((l) => l.toJson()).toList(),
        'plain': plain,
      };

  factory LyricsData.fromJson(Map<String, dynamic> json) {
    final rawLines = json['lines'];
    final lines = <LyricLine>[];
    if (rawLines is List) {
      for (final l in rawLines) {
        if (l is Map<String, dynamic>) {
          lines.add(LyricLine.fromJson(l));
        }
      }
    }
    return LyricsData(
      provider: (json['provider'] as String?) ?? 'none',
      synced: json['synced'] == true,
      instrumental: json['instrumental'] == true,
      lines: lines,
      plain: json['plain'] as String?,
    );
  }
}

class LocalPlaylist {
  final String id;
  final String name;
  final int createdAt;
  final int updatedAt;
  final int trackCount;
  final String? coverThumbnail;

  const LocalPlaylist({
    required this.id,
    required this.name,
    required this.createdAt,
    required this.updatedAt,
    required this.trackCount,
    this.coverThumbnail,
  });
}

class LocalPlaylistDetail {
  final LocalPlaylist playlist;
  final List<Track> tracks;

  const LocalPlaylistDetail({
    required this.playlist,
    required this.tracks,
  });
}

class HistoryEntry {
  final int id;
  final Track track;
  final int playedAt;

  const HistoryEntry({
    required this.id,
    required this.track,
    required this.playedAt,
  });
}

class TopTrackStat {
  final Track track;
  final int playCount;

  const TopTrackStat({
    required this.track,
    required this.playCount,
  });
}

class TopArtistStat {
  final String artistName;
  final String? browseId;
  final int playCount;
  final String thumbnail;

  const TopArtistStat({
    required this.artistName,
    this.browseId,
    required this.playCount,
    required this.thumbnail,
  });
}

class ListeningStats {
  final int totalPlays;
  final int uniqueTracks;
  final int estimatedMinutes;
  final List<TopTrackStat> topTracks;
  final List<TopArtistStat> topArtists;

  const ListeningStats({
    required this.totalPlays,
    required this.uniqueTracks,
    required this.estimatedMinutes,
    required this.topTracks,
    required this.topArtists,
  });

  static const empty = ListeningStats(
    totalPlays: 0,
    uniqueTracks: 0,
    estimatedMinutes: 0,
    topTracks: [],
    topArtists: [],
  );
}

class CachedTrackInfo {
  final Track track;
  final String filePath;
  final int sizeBytes;
  final String mimeType;
  final int? bitrateKbps;
  final double? loudnessDb;
  final bool isPinned;
  final int lastAccessed;

  const CachedTrackInfo({
    required this.track,
    required this.filePath,
    required this.sizeBytes,
    required this.mimeType,
    this.bitrateKbps,
    this.loudnessDb,
    required this.isPinned,
    required this.lastAccessed,
  });
}

class CacheSummary {
  final int totalBytes;
  final int cachedCount;
  final int pinnedCount;
  final int maxCacheMb;
  final List<CachedTrackInfo> tracks;

  const CacheSummary({
    required this.totalBytes,
    required this.cachedCount,
    required this.pinnedCount,
    required this.maxCacheMb,
    required this.tracks,
  });

  static const empty = CacheSummary(
    totalBytes: 0,
    cachedCount: 0,
    pinnedCount: 0,
    maxCacheMb: 1024,
    tracks: [],
  );
}

class SponsorSegment {
  final double startSec;
  final double endSec;
  final String category;
  final String uuid;

  const SponsorSegment({
    required this.startSec,
    required this.endSec,
    required this.category,
    required this.uuid,
  });

  Map<String, dynamic> toJson() => {
        'startSec': startSec,
        'endSec': endSec,
        'category': category,
        'uuid': uuid,
      };

  factory SponsorSegment.fromJson(Map<String, dynamic> json) => SponsorSegment(
        startSec: (json['startSec'] as num?)?.toDouble() ?? 0.0,
        endSec: (json['endSec'] as num?)?.toDouble() ?? 0.0,
        category: (json['category'] as String?) ?? 'music_offtopic',
        uuid: (json['uuid'] as String?) ?? '',
      );
}

class AccountProfile {
  final String name;
  final String? handle;
  final String? email;
  final String? avatarUrl;
  final String? channelId;

  const AccountProfile({
    required this.name,
    this.handle,
    this.email,
    this.avatarUrl,
    this.channelId,
  });

  Map<String, dynamic> toJson() => {
        'name': name,
        'handle': handle,
        'email': email,
        'avatarUrl': avatarUrl,
        'channelId': channelId,
      };

  factory AccountProfile.fromJson(Map<String, dynamic> json) => AccountProfile(
        name: (json['name'] as String?) ?? '',
        handle: json['handle'] as String?,
        email: json['email'] as String?,
        avatarUrl: json['avatarUrl'] as String?,
        channelId: json['channelId'] as String?,
      );
}

class YtmSyncResult {
  final int likedSynced;
  final int playlistsFound;
  final int albumsFound;
  final List<BrowseItem> accountPlaylists;
  final List<BrowseItem> savedAlbums;

  const YtmSyncResult({
    required this.likedSynced,
    required this.playlistsFound,
    required this.albumsFound,
    required this.accountPlaylists,
    required this.savedAlbums,
  });
}

class ListenBrainzValidation {
  final bool valid;
  final String? username;
  final String message;

  const ListenBrainzValidation({
    required this.valid,
    this.username,
    required this.message,
  });
}

class FriendListenItem {
  final String id;
  final String username;
  final String trackName;
  final String artistName;
  final String? releaseName;
  final int? listenedAt;
  final bool isPlayingNow;
  final String? originUrl;
  final String? mediaPlayer;
  final String? coverUrl;

  const FriendListenItem({
    required this.id,
    required this.username,
    required this.trackName,
    required this.artistName,
    this.releaseName,
    this.listenedAt,
    required this.isPlayingNow,
    this.originUrl,
    this.mediaPlayer,
    this.coverUrl,
  });
}

class FriendsActivityFeed {
  final String username;
  final int followingCount;
  final List<String> following;
  final List<FriendListenItem> items;
  final int fetchedAt;

  const FriendsActivityFeed({
    required this.username,
    required this.followingCount,
    required this.following,
    required this.items,
    required this.fetchedAt,
  });
}

enum RepeatMode { off, all, one }

sealed class SleepTimerMode {
  const SleepTimerMode();
}

class SleepTimerOff extends SleepTimerMode {
  const SleepTimerOff();
}

class SleepTimerEndOfTrack extends SleepTimerMode {
  const SleepTimerEndOfTrack();
}

class SleepTimerMinutes extends SleepTimerMode {
  final int endsAtMs;
  const SleepTimerMinutes(this.endsAtMs);
}

class PersistedQueue {
  final List<Track> tracks;
  final int currentIndex;
  final double positionSeconds;
  final bool shuffle;
  final RepeatMode repeat;

  const PersistedQueue({
    required this.tracks,
    required this.currentIndex,
    required this.positionSeconds,
    required this.shuffle,
    required this.repeat,
  });

  Map<String, dynamic> toJson() => {
        'tracks': tracks.map((t) => t.toJson()).toList(),
        'currentIndex': currentIndex,
        'positionSeconds': positionSeconds,
        'shuffle': shuffle,
        'repeat': repeat.name,
      };

  factory PersistedQueue.fromJson(Map<String, dynamic> json) {
    final rawTracks = json['tracks'];
    final tracks = <Track>[];
    if (rawTracks is List) {
      for (final item in rawTracks) {
        if (item is Map<String, dynamic>) {
          tracks.add(Track.fromJson(item));
        }
      }
    }
    final repeatName = (json['repeat'] as String?) ?? 'off';
    final repeat = RepeatMode.values.firstWhere(
      (r) => r.name == repeatName,
      orElse: () => RepeatMode.off,
    );
    return PersistedQueue(
      tracks: tracks,
      currentIndex: (json['currentIndex'] as num?)?.toInt() ?? 0,
      positionSeconds: (json['positionSeconds'] as num?)?.toDouble() ?? 0.0,
      shuffle: json['shuffle'] == true,
      repeat: repeat,
    );
  }
}

const List<int> eqFrequencies = [
  31,
  62,
  125,
  250,
  500,
  1000,
  2000,
  4000,
  8000,
  16000,
];

const Map<String, List<double>> eqPresets = {
  'Flat': [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  'Bass Boost': [6.5, 5.0, 3.5, 1.5, 0, 0, 0, 0.5, 1.0, 1.5],
  'Vocal Clarity': [-2.0, -1.5, -0.5, 1.5, 3.5, 4.5, 3.5, 2.0, 0.5, -0.5],
  'Electronic': [5.0, 4.0, 1.5, 0, -1.5, 1.0, 2.5, 3.5, 4.5, 4.0],
  'Acoustic': [2.5, 2.0, 1.0, 0.5, 1.5, 2.0, 2.5, 3.0, 2.5, 1.5],
  'Rock': [4.0, 3.0, 1.5, -1.0, -1.5, 0.5, 2.5, 3.5, 4.0, 3.5],
  'Late Night': [3.0, 2.0, 0.5, -1.0, -1.5, -1.0, 0.5, 1.5, 1.0, 0],
};

class AppSettings {
  final double volume;
  final bool loudnessNormalization;
  final double playbackSpeed;
  final bool eqEnabled;
  final String eqPreset;
  final List<double> eqBands; // 10 bands (-12.0..+12.0 dB)
  final int maxCacheMb;
  final bool autoCache;
  final String preferredLyricsProvider; // 'auto' | 'betterlyrics' | 'lrclib' | 'ytmusic'
  final int lyricsOffsetMs;
  final bool dynamicTheme;
  final bool showRomanizedLyrics;
  final bool sponsorBlockEnabled;
  final bool listenbrainzEnabled;
  final String listenbrainzToken;
  final String listenbrainzUsername;
  final int videoQuality; // 480 | 720 | 1080
  final bool autoplayEnabled;

  const AppSettings({
    this.volume = 1.0,
    this.loudnessNormalization = true,
    this.playbackSpeed = 1.0,
    this.eqEnabled = false,
    this.eqPreset = 'Flat',
    this.eqBands = const [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    this.maxCacheMb = 1024,
    this.autoCache = true,
    this.preferredLyricsProvider = 'auto',
    this.lyricsOffsetMs = 0,
    this.dynamicTheme = true,
    this.showRomanizedLyrics = true,
    this.sponsorBlockEnabled = true,
    this.listenbrainzEnabled = false,
    this.listenbrainzToken = '',
    this.listenbrainzUsername = '',
    this.videoQuality = 720,
    this.autoplayEnabled = true,
  });

  AppSettings copyWith({
    double? volume,
    bool? loudnessNormalization,
    double? playbackSpeed,
    bool? eqEnabled,
    String? eqPreset,
    List<double>? eqBands,
    int? maxCacheMb,
    bool? autoCache,
    String? preferredLyricsProvider,
    int? lyricsOffsetMs,
    bool? dynamicTheme,
    bool? showRomanizedLyrics,
    bool? sponsorBlockEnabled,
    bool? listenbrainzEnabled,
    String? listenbrainzToken,
    String? listenbrainzUsername,
    int? videoQuality,
    bool? autoplayEnabled,
  }) {
    return AppSettings(
      volume: volume ?? this.volume,
      loudnessNormalization: loudnessNormalization ?? this.loudnessNormalization,
      playbackSpeed: playbackSpeed ?? this.playbackSpeed,
      eqEnabled: eqEnabled ?? this.eqEnabled,
      eqPreset: eqPreset ?? this.eqPreset,
      eqBands: eqBands ?? this.eqBands,
      maxCacheMb: maxCacheMb ?? this.maxCacheMb,
      autoCache: autoCache ?? this.autoCache,
      preferredLyricsProvider:
          preferredLyricsProvider ?? this.preferredLyricsProvider,
      lyricsOffsetMs: lyricsOffsetMs ?? this.lyricsOffsetMs,
      dynamicTheme: dynamicTheme ?? this.dynamicTheme,
      showRomanizedLyrics: showRomanizedLyrics ?? this.showRomanizedLyrics,
      sponsorBlockEnabled: sponsorBlockEnabled ?? this.sponsorBlockEnabled,
      listenbrainzEnabled: listenbrainzEnabled ?? this.listenbrainzEnabled,
      listenbrainzToken: listenbrainzToken ?? this.listenbrainzToken,
      listenbrainzUsername: listenbrainzUsername ?? this.listenbrainzUsername,
      videoQuality: videoQuality ?? this.videoQuality,
      autoplayEnabled: autoplayEnabled ?? this.autoplayEnabled,
    );
  }

  Map<String, dynamic> toJson() => {
        'volume': volume,
        'loudnessNormalization': loudnessNormalization,
        'playbackSpeed': playbackSpeed,
        'eqEnabled': eqEnabled,
        'eqPreset': eqPreset,
        'eqBands': eqBands,
        'maxCacheMb': maxCacheMb,
        'autoCache': autoCache,
        'preferredLyricsProvider': preferredLyricsProvider,
        'lyricsOffsetMs': lyricsOffsetMs,
        'dynamicTheme': dynamicTheme,
        'showRomanizedLyrics': showRomanizedLyrics,
        'sponsorBlockEnabled': sponsorBlockEnabled,
        'listenbrainzEnabled': listenbrainzEnabled,
        'listenbrainzToken': listenbrainzToken,
        'listenbrainzUsername': listenbrainzUsername,
        'videoQuality': videoQuality,
        'autoplayEnabled': autoplayEnabled,
      };

  factory AppSettings.fromJson(Map<String, dynamic> json) {
    final rawBands = json['eqBands'];
    List<double> bands = const [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    if (rawBands is List && rawBands.length == 10) {
      bands = rawBands
          .map((e) => ((e as num?)?.toDouble() ?? 0.0).clamp(-12.0, 12.0))
          .toList();
    }
    final rawQuality = (json['videoQuality'] as num?)?.toInt() ?? 720;
    final quality = (rawQuality == 480 || rawQuality == 720 || rawQuality == 1080)
        ? rawQuality
        : 720;
    return AppSettings(
      volume: ((json['volume'] as num?)?.toDouble() ?? 1.0).clamp(0.0, 1.0),
      loudnessNormalization: json['loudnessNormalization'] != false,
      playbackSpeed:
          ((json['playbackSpeed'] as num?)?.toDouble() ?? 1.0).clamp(0.5, 2.0),
      eqEnabled: json['eqEnabled'] == true,
      eqPreset: (json['eqPreset'] as String?) ?? 'Flat',
      eqBands: bands,
      maxCacheMb: ((json['maxCacheMb'] as num?)?.toInt() ?? 1024).clamp(128, 8192),
      autoCache: json['autoCache'] != false,
      preferredLyricsProvider:
          (json['preferredLyricsProvider'] as String?) ?? 'auto',
      lyricsOffsetMs:
          ((json['lyricsOffsetMs'] as num?)?.toInt() ?? 0).clamp(-3000, 3000),
      dynamicTheme: json['dynamicTheme'] != false,
      showRomanizedLyrics: json['showRomanizedLyrics'] != false,
      sponsorBlockEnabled: json['sponsorBlockEnabled'] != false,
      listenbrainzEnabled: json['listenbrainzEnabled'] == true,
      listenbrainzToken: (json['listenbrainzToken'] as String?) ?? '',
      listenbrainzUsername: (json['listenbrainzUsername'] as String?) ?? '',
      videoQuality: quality,
      autoplayEnabled: json['autoplayEnabled'] != false,
    );
  }

  String encode() => jsonEncode(toJson());
}
