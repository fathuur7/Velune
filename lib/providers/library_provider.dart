import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../core/models/music_models.dart';
import '../services/auth_service.dart';
import '../services/cache_service.dart';
import '../services/database_service.dart';
import '../services/innertube_client.dart';
import 'service_providers.dart';
import 'settings_provider.dart';

class LibraryState {
  final Set<String> likedIds;
  final List<Track> likedTracks;
  final List<LocalPlaylist> playlists;
  final List<HistoryEntry> history;
  final ListeningStats stats;
  final CacheSummary cacheSummary;
  final Map<String, double> downloadProgress; // videoId -> 0.0..1.0
  final AccountProfile? account;
  final List<BrowseItem> ytmPlaylists;
  final List<BrowseItem> ytmAlbums;
  final bool isSyncingYtm;

  const LibraryState({
    this.likedIds = const {},
    this.likedTracks = const [],
    this.playlists = const [],
    this.history = const [],
    this.stats = ListeningStats.empty,
    this.cacheSummary = CacheSummary.empty,
    this.downloadProgress = const {},
    this.account,
    this.ytmPlaylists = const [],
    this.ytmAlbums = const [],
    this.isSyncingYtm = false,
  });

  Set<String> get cachedIds =>
      cacheSummary.tracks.map((e) => e.track.videoId).toSet();

  Set<String> get pinnedIds => cacheSummary.tracks
      .where((e) => e.isPinned)
      .map((e) => e.track.videoId)
      .toSet();

  LibraryState copyWith({
    Set<String>? likedIds,
    List<Track>? likedTracks,
    List<LocalPlaylist>? playlists,
    List<HistoryEntry>? history,
    ListeningStats? stats,
    CacheSummary? cacheSummary,
    Map<String, double>? downloadProgress,
    AccountProfile? account,
    bool clearAccount = false,
    List<BrowseItem>? ytmPlaylists,
    List<BrowseItem>? ytmAlbums,
    bool? isSyncingYtm,
  }) {
    return LibraryState(
      likedIds: likedIds ?? this.likedIds,
      likedTracks: likedTracks ?? this.likedTracks,
      playlists: playlists ?? this.playlists,
      history: history ?? this.history,
      stats: stats ?? this.stats,
      cacheSummary: cacheSummary ?? this.cacheSummary,
      downloadProgress: downloadProgress ?? this.downloadProgress,
      account: clearAccount ? null : (account ?? this.account),
      ytmPlaylists: ytmPlaylists ?? this.ytmPlaylists,
      ytmAlbums: ytmAlbums ?? this.ytmAlbums,
      isSyncingYtm: isSyncingYtm ?? this.isSyncingYtm,
    );
  }
}

class LibraryNotifier extends StateNotifier<LibraryState> {
  final DatabaseService _db;
  final CacheService _cache;
  final InnerTubeClient _innertube;
  final AuthStorageService _authStorage;
  final Ref _ref;

  LibraryNotifier(
    this._db,
    this._cache,
    this._innertube,
    this._authStorage,
    this._ref,
  ) : super(const LibraryState()) {
    _bootstrap();
  }

  Future<void> _bootstrap() async {
    final session = await _authStorage.loadSession();
    if (session != null) {
      _innertube.setAuthCookie(
        rawCookie: session.cookie,
        authUser: session.authUser,
      );
      state = state.copyWith(account: session.profile);
    }
    await refreshAll();
  }

  Future<void> refreshAll() async {
    final maxMb = _ref.read(settingsProvider).maxCacheMb;
    final results = await Future.wait([
      _db.getLikedIds(),
      _db.getLikedTracks(),
      _db.listPlaylists(),
      _db.getHistory(limit: 120),
      _db.getListeningStats(),
      _db.getCacheSummary(maxMb),
    ]);
    state = state.copyWith(
      likedIds: results[0] as Set<String>,
      likedTracks: results[1] as List<Track>,
      playlists: results[2] as List<LocalPlaylist>,
      history: results[3] as List<HistoryEntry>,
      stats: results[4] as ListeningStats,
      cacheSummary: results[5] as CacheSummary,
    );
  }

  Future<bool> toggleLike(Track track) async {
    final liked = await _db.toggleLike(track);
    final ids = await _db.getLikedIds();
    final tracks = await _db.getLikedTracks();
    state = state.copyWith(likedIds: ids, likedTracks: tracks);

    // Sync like back to YouTube Music if signed in
    if (_innertube.isAuthenticated) {
      try {
        await _innertube.setLikeStatus(track.videoId, liked);
      } catch (_) {}
    }
    return liked;
  }

  Future<void> recordPlay(Track track) async {
    await _db.recordPlay(track);
    final history = await _db.getHistory(limit: 120);
    final stats = await _db.getListeningStats();
    state = state.copyWith(history: history, stats: stats);
  }

  Future<void> clearHistory() async {
    await _db.clearHistory();
    state = state.copyWith(history: const [], stats: ListeningStats.empty);
  }

  // --- Local Playlists ---

  Future<LocalPlaylist> createPlaylist(String name) async {
    final pl = await _db.createPlaylist(name);
    state = state.copyWith(playlists: await _db.listPlaylists());
    return pl;
  }

  Future<void> renamePlaylist(String playlistId, String name) async {
    await _db.renamePlaylist(playlistId, name);
    state = state.copyWith(playlists: await _db.listPlaylists());
  }

  Future<void> deletePlaylist(String playlistId) async {
    await _db.deletePlaylist(playlistId);
    state = state.copyWith(playlists: await _db.listPlaylists());
  }

  Future<void> addTrackToPlaylist(String playlistId, Track track) async {
    await _db.addTrackToPlaylist(playlistId, track);
    state = state.copyWith(playlists: await _db.listPlaylists());
  }

  Future<void> removeTrackFromPlaylist(String playlistId, String videoId) async {
    await _db.removeTrackFromPlaylist(playlistId, videoId);
    state = state.copyWith(playlists: await _db.listPlaylists());
  }

  Future<void> reorderPlaylistTrack(
    String playlistId,
    int fromIndex,
    int toIndex,
  ) async {
    await _db.reorderPlaylistTrack(playlistId, fromIndex, toIndex);
    state = state.copyWith(playlists: await _db.listPlaylists());
  }

  // --- Offline Downloads & Cache ---

  Future<void> downloadTrack(Track track) async {
    final maxMb = _ref.read(settingsProvider).maxCacheMb;
    state = state.copyWith(
      downloadProgress: {...state.downloadProgress, track.videoId: 0.02},
    );
    await _cache.cacheTrack(
      track,
      pin: true,
      maxCacheMb: maxMb,
      onProgress: (p) {
        if (!mounted) return;
        state = state.copyWith(
          downloadProgress: {...state.downloadProgress, track.videoId: p},
        );
      },
    );
    if (!mounted) return;
    final nextProg = Map<String, double>.from(state.downloadProgress)
      ..remove(track.videoId);
    state = state.copyWith(
      downloadProgress: nextProg,
      cacheSummary: await _db.getCacheSummary(maxMb),
    );
  }

  Future<void> refreshCache() async {
    final maxMb = _ref.read(settingsProvider).maxCacheMb;
    state = state.copyWith(cacheSummary: await _db.getCacheSummary(maxMb));
  }

  Future<void> togglePinCached(String videoId, bool pinned) async {
    await _cache.setPinned(videoId, pinned);
    await refreshCache();
  }

  Future<void> deleteCachedTrack(String videoId) async {
    await _cache.deleteCachedTrack(videoId);
    await refreshCache();
  }

  Future<void> clearUnpinnedCache() async {
    await _cache.clearUnpinnedCache();
    await refreshCache();
  }

  // --- YouTube Music Account ---

  Future<AccountProfile> signInWithCookie(
    String rawCookie, {
    String authUser = '0',
  }) async {
    final profile = await _innertube.verifyAccountCookie(
      rawCookie,
      authUser: authUser,
    );
    final norm = normalizeCookieHeader(rawCookie);
    _innertube.setAuthCookie(rawCookie: norm, authUser: authUser);
    await _authStorage.saveSession(
      StoredAuthSession(
        cookie: norm,
        authUser: authUser,
        profile: profile,
        savedAt: DateTime.now().millisecondsSinceEpoch ~/ 1000,
      ),
    );
    state = state.copyWith(account: profile);
    return profile;
  }

  Future<YtmSyncResult> syncYtmLibrary() async {
    if (!_innertube.isAuthenticated) {
      throw Exception('Sign in to YouTube Music first');
    }
    state = state.copyWith(isSyncingYtm: true);
    try {
      final results = await Future.wait([
        _innertube.getYtmLikedTracks(maxPages: 5).catchError((_) => <Track>[]),
        _innertube
            .getYtmLibraryPlaylists()
            .catchError((_) => <BrowseItem>[]),
        _innertube.getYtmSavedAlbums().catchError((_) => <BrowseItem>[]),
      ]);
      final liked = results[0] as List<Track>;
      final playlists = results[1] as List<BrowseItem>;
      final albums = results[2] as List<BrowseItem>;

      final syncedCount = await _db.upsertLikedTracksBulk(liked);
      await refreshAll();
      state = state.copyWith(
        ytmPlaylists: playlists,
        ytmAlbums: albums,
        isSyncingYtm: false,
      );
      return YtmSyncResult(
        likedSynced: syncedCount,
        playlistsFound: playlists.length,
        albumsFound: albums.length,
        accountPlaylists: playlists,
        savedAlbums: albums,
      );
    } catch (e) {
      state = state.copyWith(isSyncingYtm: false);
      rethrow;
    }
  }

  Future<void> signOutYtm() async {
    _innertube.setAuthCookie(rawCookie: null);
    await _authStorage.clearSession();
    state = state.copyWith(
      clearAccount: true,
      ytmPlaylists: const [],
      ytmAlbums: const [],
    );
  }
}

final libraryProvider =
    StateNotifierProvider<LibraryNotifier, LibraryState>((ref) {
  return LibraryNotifier(
    ref.watch(databaseProvider),
    ref.watch(cacheServiceProvider),
    ref.watch(innerTubeProvider),
    ref.watch(authStorageProvider),
    ref,
  );
});
