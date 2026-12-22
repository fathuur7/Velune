import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../core/models/music_models.dart';
import '../services/innertube_client.dart';
import 'library_provider.dart';
import 'service_providers.dart';
import 'settings_provider.dart';

class FeedState {
  final List<ShelfSection> sections;
  final String? continuation;
  final bool loading;
  final bool loadingMore;
  final String? error;
  final String? activeMood;

  const FeedState({
    this.sections = const [],
    this.continuation,
    this.loading = false,
    this.loadingMore = false,
    this.error,
    this.activeMood,
  });

  FeedState copyWith({
    List<ShelfSection>? sections,
    String? continuation,
    bool clearContinuation = false,
    bool? loading,
    bool? loadingMore,
    String? error,
    bool clearError = false,
    String? activeMood,
    bool clearMood = false,
  }) {
    return FeedState(
      sections: sections ?? this.sections,
      continuation:
          clearContinuation ? null : (continuation ?? this.continuation),
      loading: loading ?? this.loading,
      loadingMore: loadingMore ?? this.loadingMore,
      error: clearError ? null : (error ?? this.error),
      activeMood: clearMood ? null : (activeMood ?? this.activeMood),
    );
  }
}

class HomeFeedNotifier extends StateNotifier<FeedState> {
  final InnerTubeClient _innertube;

  HomeFeedNotifier(this._innertube) : super(const FeedState(loading: true)) {
    load();
  }

  Future<void> load({String? mood, bool clearMood = false}) async {
    final nextMood = clearMood ? null : (mood ?? state.activeMood);
    state = state.copyWith(
      loading: true,
      clearError: true,
      activeMood: nextMood,
      clearMood: nextMood == null,
    );
    try {
      final page = await _innertube.getHome(moodQuery: nextMood);
      if (!mounted) return;
      state = state.copyWith(
        sections: page.sections,
        continuation: page.continuation,
        clearContinuation: page.continuation == null,
        loading: false,
      );
    } catch (e) {
      if (!mounted) return;
      state = state.copyWith(loading: false, error: e.toString());
    }
  }

  Future<void> loadMore() async {
    final cont = state.continuation;
    if (cont == null || state.loadingMore || state.loading) return;
    state = state.copyWith(loadingMore: true);
    try {
      final page = state.activeMood != null
          ? await _innertube.searchContinuation(
              '${state.activeMood!} music',
              'all',
              cont,
            )
          : await _innertube.getHomeContinuation(cont);
      if (!mounted) return;
      final newSections = page is SearchPageData
          ? page.sections
          : (page as HomePageData).sections;
      final nextCont = page is SearchPageData
          ? page.continuation
          : (page as HomePageData).continuation;
      state = state.copyWith(
        sections: [...state.sections, ...newSections],
        continuation: nextCont,
        clearContinuation: nextCont == null,
        loadingMore: false,
      );
    } catch (_) {
      if (!mounted) return;
      state = state.copyWith(loadingMore: false);
    }
  }
}

final homeFeedProvider =
    StateNotifierProvider<HomeFeedNotifier, FeedState>((ref) {
  return HomeFeedNotifier(ref.watch(innerTubeProvider));
});

class ExploreFeedNotifier extends StateNotifier<FeedState> {
  final InnerTubeClient _innertube;

  ExploreFeedNotifier(this._innertube) : super(const FeedState(loading: true)) {
    load();
  }

  Future<void> load() async {
    state = state.copyWith(loading: true, clearError: true);
    try {
      final page = await _innertube.getExplore();
      if (!mounted) return;
      state = state.copyWith(
        sections: page.sections,
        continuation: page.continuation,
        clearContinuation: page.continuation == null,
        loading: false,
      );
    } catch (e) {
      if (!mounted) return;
      state = state.copyWith(loading: false, error: e.toString());
    }
  }
}

final exploreFeedProvider =
    StateNotifierProvider<ExploreFeedNotifier, FeedState>((ref) {
  return ExploreFeedNotifier(ref.watch(innerTubeProvider));
});

class SearchState {
  final String query;
  final String filter; // 'all' | 'songs' | 'videos' | 'albums' | 'artists' | 'playlists'
  final SearchSuggestionsData suggestions;
  final List<ShelfSection> sections;
  final String? continuation;
  final bool loading;
  final bool loadingMore;
  final String? error;

  const SearchState({
    this.query = '',
    this.filter = 'all',
    this.suggestions = const SearchSuggestionsData(queries: [], items: []),
    this.sections = const [],
    this.continuation,
    this.loading = false,
    this.loadingMore = false,
    this.error,
  });

  SearchState copyWith({
    String? query,
    String? filter,
    SearchSuggestionsData? suggestions,
    List<ShelfSection>? sections,
    String? continuation,
    bool clearContinuation = false,
    bool? loading,
    bool? loadingMore,
    String? error,
    bool clearError = false,
  }) {
    return SearchState(
      query: query ?? this.query,
      filter: filter ?? this.filter,
      suggestions: suggestions ?? this.suggestions,
      sections: sections ?? this.sections,
      continuation:
          clearContinuation ? null : (continuation ?? this.continuation),
      loading: loading ?? this.loading,
      loadingMore: loadingMore ?? this.loadingMore,
      error: clearError ? null : (error ?? this.error),
    );
  }
}

class SearchNotifier extends StateNotifier<SearchState> {
  final InnerTubeClient _innertube;
  int _reqSeq = 0;

  SearchNotifier(this._innertube) : super(const SearchState());

  Future<void> fetchSuggestions(String input) async {
    if (input.trim().isEmpty) {
      state = state.copyWith(
        suggestions: const SearchSuggestionsData(queries: [], items: []),
      );
      return;
    }
    try {
      final sug = await _innertube.getSearchSuggestions(input);
      if (!mounted) return;
      state = state.copyWith(suggestions: sug);
    } catch (_) {}
  }

  Future<void> runSearch(String query, {String? filter}) async {
    final q = query.trim();
    final f = filter ?? state.filter;
    if (q.isEmpty) {
      state = SearchState(filter: f);
      return;
    }
    final seq = ++_reqSeq;
    state = state.copyWith(
      query: q,
      filter: f,
      loading: true,
      clearError: true,
      suggestions: const SearchSuggestionsData(queries: [], items: []),
    );
    try {
      final res = await _innertube.search(q, f);
      if (!mounted || seq != _reqSeq) return;
      state = state.copyWith(
        sections: res.sections,
        continuation: res.continuation,
        clearContinuation: res.continuation == null,
        loading: false,
      );
    } catch (e) {
      if (!mounted || seq != _reqSeq) return;
      state = state.copyWith(loading: false, error: e.toString());
    }
  }

  Future<void> setFilter(String filter) async {
    if (filter == state.filter) return;
    if (state.query.isNotEmpty) {
      await runSearch(state.query, filter: filter);
    } else {
      state = state.copyWith(filter: filter);
    }
  }

  Future<void> loadMore() async {
    final cont = state.continuation;
    if (cont == null || state.loadingMore || state.loading) return;
    state = state.copyWith(loadingMore: true);
    try {
      final res =
          await _innertube.searchContinuation(state.query, state.filter, cont);
      if (!mounted) return;
      state = state.copyWith(
        sections: [...state.sections, ...res.sections],
        continuation: res.continuation,
        clearContinuation: res.continuation == null,
        loadingMore: false,
      );
    } catch (_) {
      if (!mounted) return;
      state = state.copyWith(loadingMore: false);
    }
  }

  void clear() {
    state = SearchState(filter: state.filter);
  }
}

final searchProvider =
    StateNotifierProvider<SearchNotifier, SearchState>((ref) {
  return SearchNotifier(ref.watch(innerTubeProvider));
});

// Detail FutureProviders
final albumDetailProvider =
    FutureProvider.family<AlbumDetail, String>((ref, browseId) {
  return ref.watch(innerTubeProvider).getAlbum(browseId);
});

final playlistDetailProvider =
    FutureProvider.family<PlaylistDetail, String>((ref, browseId) {
  return ref.watch(innerTubeProvider).getPlaylist(browseId);
});

final artistDetailProvider =
    FutureProvider.family<ArtistDetail, String>((ref, browseId) {
  return ref.watch(innerTubeProvider).getArtist(browseId);
});

final localPlaylistDetailProvider =
    FutureProvider.family<LocalPlaylistDetail?, String>((ref, playlistId) {
  // Re-evaluate whenever library playlists list changes
  ref.watch(libraryProvider.select((l) => l.playlists));
  return ref.watch(databaseProvider).getPlaylistDetail(playlistId);
});

final friendsFeedProvider = FutureProvider<FriendsActivityFeed?>((ref) async {
  final settings = ref.watch(settingsProvider);
  if (!settings.listenbrainzEnabled ||
      settings.listenbrainzToken.trim().isEmpty ||
      settings.listenbrainzUsername.trim().isEmpty) {
    return null;
  }
  return ref.watch(listenBrainzProvider).fetchFriendsActivity(
        token: settings.listenbrainzToken,
        username: settings.listenbrainzUsername,
      );
});
