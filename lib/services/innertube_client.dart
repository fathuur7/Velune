import 'dart:io';
import 'package:dio/dio.dart';
import '../core/models/music_models.dart';
import '../core/utils/artwork_url.dart';
import '../core/utils/text_sanitizer.dart';
import 'auth_service.dart';

class InnerTubeException implements Exception {
  final String message;
  final int? statusCode;

  const InnerTubeException(this.message, {this.statusCode});

  @override
  String toString() =>
      statusCode != null ? 'InnerTubeException($statusCode): $message' : message;
}

class DirectPlayerCandidate {
  final String url;
  final String mimeType;
  final int? bitrateKbps;
  final double? loudnessDb;
  final int? durationSeconds;
  final String? userAgent;

  const DirectPlayerCandidate({
    required this.url,
    required this.mimeType,
    this.bitrateKbps,
    this.loudnessDb,
    this.durationSeconds,
    this.userAgent,
  });
}

class PlayerMetadata {
  final double? loudnessDb;
  final int? durationSeconds;
  final DirectPlayerCandidate? directAudio;

  const PlayerMetadata({
    this.loudnessDb,
    this.durationSeconds,
    this.directAudio,
  });
}

class DirectVideoCandidate {
  final String url;
  final String mimeType;
  final int? width;
  final int? height;
  final int? fps;
  final int? bitrateKbps;
  final int? durationSeconds;
  final String? userAgent;

  const DirectVideoCandidate({
    required this.url,
    required this.mimeType,
    this.width,
    this.height,
    this.fps,
    this.bitrateKbps,
    this.durationSeconds,
    this.userAgent,
  });
}

class VideoPlayerMetadata {
  final bool isArtTrack;
  final int? durationSeconds;
  final DirectVideoCandidate? directVideo;

  const VideoPlayerMetadata({
    required this.isArtTrack,
    this.durationSeconds,
    this.directVideo,
  });
}

class _AuthHeadersState {
  final String cookie;
  final String sapisid;
  final String authUser;

  const _AuthHeadersState({
    required this.cookie,
    required this.sapisid,
    required this.authUser,
  });
}

class _PlayerClientSpec {
  final String name;
  final String version;
  final String id;
  final String userAgent;
  final String apiUrl;
  final bool includeVisitorData;
  final bool includeOriginHeaders;
  final Map<String, dynamic> clientContext;
  final Map<String, dynamic>? thirdParty;

  const _PlayerClientSpec({
    required this.name,
    required this.version,
    required this.id,
    required this.userAgent,
    required this.clientContext,
    this.apiUrl = 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false',
    this.includeVisitorData = true,
    this.includeOriginHeaders = false,
    this.thirdParty,
  });
}

/// Verified YouTube Music InnerTube client ported 1:1 from `velune-desktop/src-tauri/src/innertube.rs`.
class InnerTubeClient {
  static const String _apiBaseYtm = 'https://music.youtube.com/youtubei/v1/';
  static const String _originYtm = 'https://music.youtube.com';
  static const String _refererYtm = 'https://music.youtube.com/';
  static const String _userAgentWeb =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';

  static const String _webRemixName = 'WEB_REMIX';
  static const String _webRemixVersion = '1.20260114.01.00';
  static const String _webRemixId = '67';

  static const String filterSong = 'EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D';
  static const String filterVideo = 'EgWKAQIQAWoKEAkQChAFEAMQBA%3D%3D';
  static const String filterAlbum = 'EgWKAQIYAWoKEAkQChAFEAMQBA%3D%3D';
  static const String filterArtist = 'EgWKAQIgAWoKEAkQChAFEAMQBA%3D%3D';
  static const String filterPlaylist = 'EgeKAQQoAEABagoQAxAEEAoQCRAF';

  static const Map<String, String> moodBrowseParams = {
    'Relax': 'ggMGCgQIgAQ%3D',
  };

  final Dio _dio;
  final String hl;
  final String gl;
  String? _visitorData;
  _AuthHeadersState? _authSession;

  InnerTubeClient({
    required Dio dio,
    this.hl = 'en',
    this.gl = 'US',
  }) : _dio = dio;

  bool get isAuthenticated => _authSession != null;

  void setAuthCookie({String? rawCookie, String authUser = '0'}) {
    if (rawCookie == null || rawCookie.trim().isEmpty) {
      _authSession = null;
      _visitorData = null;
      return;
    }
    final norm = normalizeCookieHeader(rawCookie);
    final sapisid = extractSapisid(norm);
    if (sapisid == null) {
      _authSession = null;
      _visitorData = null;
      return;
    }
    _authSession = _AuthHeadersState(
      cookie: norm,
      sapisid: sapisid,
      authUser: authUser.trim().isEmpty ? '0' : authUser.trim(),
    );
    _visitorData = null;
  }

  Map<String, dynamic> _webRemixContext(String? visitorData) {
    final client = <String, dynamic>{
      'clientName': _webRemixName,
      'clientVersion': _webRemixVersion,
      'hl': hl,
      'gl': gl,
    };
    if (visitorData != null && visitorData.isNotEmpty) {
      client['visitorData'] = visitorData;
    }
    return {'client': client};
  }

  Future<String?> _ensureVisitorData() async {
    if (_visitorData != null && _visitorData!.isNotEmpty) return _visitorData;
    try {
      await _postWebRemix('browse', {'browseId': 'FEmusic_home'});
    } catch (_) {}
    return _visitorData;
  }

  /// Clears cached `visitorData` so the next `/player` call negotiates a fresh
  /// session token if YouTube throttles or rejects the previous visitor ID.
  void resetVisitorData() {
    _visitorData = null;
  }

  void _captureVisitorData(Map<String, dynamic> val) {
    final vd = _ptr(val, ['responseContext', 'visitorData']) as String?;
    if (vd != null && vd.isNotEmpty && (_visitorData == null || _visitorData!.isEmpty)) {
      _visitorData = vd;
    }
  }

  Future<Map<String, dynamic>> _postWebRemix(
    String endpoint,
    Map<String, dynamic> body,
  ) async {
    final vd = _visitorData;
    final auth = _authSession;
    final payload = Map<String, dynamic>.from(body);
    payload['context'] = _webRemixContext(vd);

    final headers = <String, dynamic>{
      'User-Agent': _userAgentWeb,
      'Origin': _originYtm,
      'Referer': _refererYtm,
      'X-Goog-Api-Format-Version': '1',
      'X-YouTube-Client-Name': _webRemixId,
      'X-YouTube-Client-Version': _webRemixVersion,
      'X-Origin': _originYtm,
      'Accept-Language': 'en-US,en;q=0.9',
      'Content-Type': 'application/json',
    };
    if (vd != null && vd.isNotEmpty) {
      headers['X-Goog-Visitor-Id'] = vd;
    }
    if (auth != null) {
      headers['Cookie'] = auth.cookie;
      headers['Authorization'] = buildSapisidHash(auth.sapisid, _originYtm);
      headers['X-Goog-AuthUser'] = auth.authUser;
    }

    final resp = await _dio.post<Map<String, dynamic>>(
      '$_apiBaseYtm$endpoint?prettyPrint=false',
      data: payload,
      options: Options(
        headers: headers,
        receiveTimeout: const Duration(seconds: 15),
        sendTimeout: const Duration(seconds: 10),
      ),
    );

    final status = resp.statusCode ?? 0;
    if (status < 200 || status >= 300 || resp.data == null) {
      throw InnerTubeException(
        'HTTP $status from YouTube Music API',
        statusCode: status,
      );
    }
    _captureVisitorData(resp.data!);
    return resp.data!;
  }

  Future<AccountProfile> verifyAccountCookie(
    String rawCookie, {
    String authUser = '0',
  }) async {
    final normCookie = normalizeCookieHeader(rawCookie);
    final sapisid = extractSapisid(normCookie);
    if (sapisid == null) {
      throw const InnerTubeException(
        'Missing SAPISID / __Secure-3PAPISID cookie — sign in to YouTube Music first',
      );
    }
    final au = authUser.trim().isEmpty ? '0' : authUser.trim();
    final resp = await _dio.post<Map<String, dynamic>>(
      '${_apiBaseYtm}account/account_menu?prettyPrint=false',
      data: {
        'deviceTheme': 'DEVICE_THEME_SUPPORTED',
        'userInterfaceTheme': 'USER_INTERFACE_THEME_DARK',
        'context': _webRemixContext(null),
      },
      options: Options(
        headers: {
          'User-Agent': _userAgentWeb,
          'Origin': _originYtm,
          'Referer': _refererYtm,
          'X-Goog-Api-Format-Version': '1',
          'X-YouTube-Client-Name': _webRemixId,
          'X-YouTube-Client-Version': _webRemixVersion,
          'X-Origin': _originYtm,
          'Accept-Language': 'en-US,en;q=0.9',
          'Cookie': normCookie,
          'Authorization': buildSapisidHash(sapisid, _originYtm),
          'X-Goog-AuthUser': au,
          'Content-Type': 'application/json',
        },
        receiveTimeout: const Duration(seconds: 12),
      ),
    );

    if ((resp.statusCode ?? 0) < 200 ||
        (resp.statusCode ?? 0) >= 300 ||
        resp.data == null) {
      throw InnerTubeException(
        'Account verification failed',
        statusCode: resp.statusCode,
      );
    }
    final profile = parseAccountMenuProfile(resp.data!);
    if (profile == null) {
      throw const InnerTubeException(
        'Session is not signed in or cookie has expired',
      );
    }
    return profile;
  }

  Future<void> setLikeStatus(String videoId, bool liked) async {
    if (!isAuthenticated) return;
    final endpoint = liked ? 'like/like' : 'like/removelike';
    await _postWebRemix(endpoint, {
      'target': {'videoId': videoId},
    });
  }

  Future<List<Track>> getYtmLikedTracks({int maxPages = 5}) async {
    final detail = await getPlaylist('LM');
    final tracks = List<Track>.from(detail.tracks);
    var nextCont = detail.continuation;
    var pages = 1;

    while (pages < maxPages && nextCont != null && nextCont.isNotEmpty) {
      try {
        final page = await getPlaylistContinuation(nextCont);
        if (page.tracks.isEmpty) break;
        tracks.addAll(page.tracks);
        nextCont = page.continuation;
        pages += 1;
      } catch (_) {
        break;
      }
    }

    final seen = <String>{};
    return tracks
        .where((t) => t.videoId.isNotEmpty && seen.add(t.videoId))
        .toList();
  }

  Future<List<BrowseItem>> getYtmLibraryPlaylists() async {
    final val = await _postWebRemix(
      'browse',
      {'browseId': 'FEmusic_liked_playlists'},
    );
    final out = <BrowseItem>[];
    for (final sec in parseBrowseSections(val)) {
      for (final item in sec.items) {
        if (item is PlaylistBrowseItem &&
            item.browseId.isNotEmpty &&
            item.browseId != 'VLLM' &&
            item.browseId != 'LM') {
          out.add(item);
        }
      }
    }
    return _dedupeBrowseItems(out);
  }

  Future<List<BrowseItem>> getYtmSavedAlbums() async {
    final val = await _postWebRemix(
      'browse',
      {'browseId': 'FEmusic_liked_albums'},
    );
    final out = <BrowseItem>[];
    for (final sec in parseBrowseSections(val)) {
      for (final item in sec.items) {
        if (item is AlbumBrowseItem) out.add(item);
      }
    }
    return _dedupeBrowseItems(out);
  }

  Future<HomePageData> getHome({String? moodQuery}) async {
    if (moodQuery != null && moodQuery.trim().isNotEmpty) {
      final res = await search('$moodQuery music', 'all');
      return HomePageData(sections: res.sections, continuation: res.continuation);
    }

    final val = await _postWebRemix('browse', {'browseId': 'FEmusic_home'});
    final sections = parseBrowseSections(val);
    final continuation = extractContinuation(val);

    if (sections.length < 4) {
      try {
        final explore =
            await _postWebRemix('browse', {'browseId': 'FEmusic_explore'});
        for (final sec in parseBrowseSections(explore)) {
          if (sec.items.isNotEmpty &&
              !sections.any(
                (s) => s.title.toLowerCase() == sec.title.toLowerCase(),
              )) {
            sections.add(sec);
          }
        }
      } catch (_) {}
    }

    return HomePageData(sections: sections, continuation: continuation);
  }

  Future<HomePageData> getHomeContinuation(String continuation) async {
    final val = await _postWebRemix('browse', {'continuation': continuation});
    return HomePageData(
      sections: parseBrowseSections(val),
      continuation: extractContinuation(val),
    );
  }

  Future<HomePageData> getExplore() async {
    final val = await _postWebRemix('browse', {'browseId': 'FEmusic_explore'});
    final sections = parseBrowseSections(val);
    final continuation = extractContinuation(val);

    try {
      final charts = await _postWebRemix(
        'browse',
        {'browseId': 'FEmusic_charts', 'params': 'ggMGCgQIgAQ%3D'},
      );
      for (final sec in parseBrowseSections(charts)) {
        if (sec.items.isNotEmpty &&
            !sections.any((e) => e.title == sec.title)) {
          sections.add(sec);
        }
      }
    } catch (_) {}

    return HomePageData(sections: sections, continuation: continuation);
  }

  Future<SearchSuggestionsData> getSearchSuggestions(String query) async {
    if (query.trim().isEmpty) {
      return const SearchSuggestionsData(queries: [], items: []);
    }
    final val = await _postWebRemix(
      'music/get_search_suggestions',
      {'input': query},
    );

    final queries = <String>[];
    final items = <BrowseItem>[];

    final contents = val['contents'];
    if (contents is List) {
      for (final section in contents) {
        final secContents =
            _ptr(section, ['searchSuggestionsSectionRenderer', 'contents']);
        if (secContents is! List) continue;
        for (final entry in secContents) {
          if (entry is! Map<String, dynamic>) continue;
          final runs =
              _ptr(entry, ['searchSuggestionRenderer', 'suggestion', 'runs']);
          if (runs != null) {
            final q = _runsToString(runs);
            if (q.isNotEmpty) queries.add(q);
          } else if (entry['musicResponsiveListItemRenderer']
              is Map<String, dynamic>) {
            final item = parseResponsiveListItem(
              entry['musicResponsiveListItemRenderer'] as Map<String, dynamic>,
            );
            if (item != null) items.add(item);
          }
        }
      }
    }

    return SearchSuggestionsData(queries: queries, items: items);
  }

  Future<SearchPageData> search(String query, String filter) async {
    final params = switch (filter) {
      'songs' => filterSong,
      'videos' => filterVideo,
      'albums' => filterAlbum,
      'artists' => filterArtist,
      'playlists' => filterPlaylist,
      _ => null,
    };

    final body = <String, dynamic>{'query': query};
    if (params != null) body['params'] = params;

    final val = await _postWebRemix('search', body);
    return SearchPageData(
      query: query,
      filter: filter,
      sections: parseSearchSections(val),
      continuation: extractContinuation(val),
    );
  }

  Future<SearchPageData> searchContinuation(
    String query,
    String filter,
    String continuation,
  ) async {
    final val = await _postWebRemix('search', {'continuation': continuation});
    return SearchPageData(
      query: query,
      filter: filter,
      sections: parseSearchContinuationSections(val),
      continuation: extractContinuation(val),
    );
  }

  Future<AlbumDetail> getAlbum(String browseId) async {
    final val = await _postWebRemix('browse', {'browseId': browseId});
    final header = _ptr(val, [
          'contents',
          'twoColumnBrowseResultsRenderer',
          'tabs',
          0,
          'tabRenderer',
          'content',
          'sectionListRenderer',
          'contents',
          0,
          'musicResponsiveHeaderRenderer',
        ]) ??
        _ptr(val, ['header', 'musicDetailHeaderRenderer']);

    final title = _nonEmptyOr(
      _runsToString(_ptr(header, ['title'])),
      'Album',
    );
    final thumbnail = bestThumbnail(
          _ptr(header, [
                'thumbnail',
                'musicThumbnailRenderer',
                'thumbnail',
                'thumbnails',
              ]) ??
              _ptr(header, [
                'thumbnail',
                'croppedSquareThumbnailRenderer',
                'thumbnail',
                'thumbnails',
              ]),
        ) ??
        '';

    var artists =
        _extractArtistsFromRuns(_ptr(header, ['straplineTextOne', 'runs']));
    if (artists.isEmpty) {
      artists = _extractArtistsFromRuns(_ptr(header, ['subtitle', 'runs']));
    }

    String? year;
    final subRuns = _ptr(header, ['subtitle', 'runs']);
    if (subRuns is List) {
      for (final x in subRuns) {
        final t = (x is Map ? x['text'] as String? : null) ?? '';
        if (t.length == 4 && RegExp(r'^\d{4}$').hasMatch(t)) {
          year = t;
          break;
        }
      }
    }

    final descStr = _runsToString(
      _ptr(header, ['description', 'musicDescriptionShelfRenderer', 'description']) ??
          _ptr(header, ['description']),
    );
    final description = descStr.isEmpty ? null : descStr;
    final playlistId = _findFirstPlaylistId(val);
    final albumRef = AlbumRef(name: title, browseId: browseId);

    final tracks = <Track>[];
    final shelves = _ptr(val, [
          'contents',
          'twoColumnBrowseResultsRenderer',
          'secondaryContents',
          'sectionListRenderer',
          'contents',
        ]) ??
        _ptr(val, [
          'contents',
          'singleColumnBrowseResultsRenderer',
          'tabs',
          0,
          'tabRenderer',
          'content',
          'sectionListRenderer',
          'contents',
        ]);

    if (shelves is List) {
      for (final shelf in shelves) {
        final items = _ptr(shelf, ['musicShelfRenderer', 'contents']) ??
            _ptr(shelf, ['musicPlaylistShelfRenderer', 'contents']);
        if (items is! List) continue;
        for (final entry in items) {
          final mrlir = _ptr(entry, ['musicResponsiveListItemRenderer']);
          if (mrlir is Map<String, dynamic>) {
            var track = parseTrackFromMrlir(
              mrlir,
              fallbackThumbnail: thumbnail,
              fallbackAlbum: albumRef,
            );
            if (track != null) {
              if (track.artists.isEmpty && artists.isNotEmpty) {
                track = track.copyWith(artists: artists);
              }
              tracks.add(track);
            }
          }
        }
      }
    }

    return AlbumDetail(
      browseId: browseId,
      playlistId: playlistId,
      title: title,
      artists: artists,
      year: year,
      description: description,
      thumbnail: thumbnail,
      tracks: tracks,
    );
  }

  Future<PlaylistDetail> getPlaylist(String browseId) async {
    final normalizedId =
        (browseId.startsWith('VL') || browseId.startsWith('MPRE'))
            ? browseId
            : 'VL$browseId';
    final val = await _postWebRemix('browse', {'browseId': normalizedId});

    final header = _ptr(val, [
          'contents',
          'twoColumnBrowseResultsRenderer',
          'tabs',
          0,
          'tabRenderer',
          'content',
          'sectionListRenderer',
          'contents',
          0,
          'musicResponsiveHeaderRenderer',
        ]) ??
        _ptr(val, [
          'contents',
          'twoColumnBrowseResultsRenderer',
          'tabs',
          0,
          'tabRenderer',
          'content',
          'sectionListRenderer',
          'contents',
          0,
          'musicEditablePlaylistDetailHeaderRenderer',
          'header',
          'musicResponsiveHeaderRenderer',
        ]) ??
        _ptr(val, ['header', 'musicDetailHeaderRenderer']);

    final title = _nonEmptyOr(_runsToString(_ptr(header, ['title'])), 'Playlist');
    final author = _nonEmptyOr(
      _runsToString(_ptr(header, ['straplineTextOne']) ?? _ptr(header, ['subtitle'])),
      'YouTube Music',
    );
    final countStr = _runsToString(_ptr(header, ['secondSubtitle']));
    final descStr = _runsToString(
      _ptr(header, ['description', 'musicDescriptionShelfRenderer', 'description']) ??
          _ptr(header, ['description']),
    );
    final thumbnail = bestThumbnail(
          _ptr(header, [
                'thumbnail',
                'musicThumbnailRenderer',
                'thumbnail',
                'thumbnails',
              ]) ??
              _ptr(header, [
                'thumbnail',
                'croppedSquareThumbnailRenderer',
                'thumbnail',
                'thumbnails',
              ]),
        ) ??
        '';

    final tracks = <Track>[];
    final shelves = _ptr(val, [
          'contents',
          'twoColumnBrowseResultsRenderer',
          'secondaryContents',
          'sectionListRenderer',
          'contents',
        ]) ??
        _ptr(val, [
          'contents',
          'singleColumnBrowseResultsRenderer',
          'tabs',
          0,
          'tabRenderer',
          'content',
          'sectionListRenderer',
          'contents',
        ]);

    if (shelves is List) {
      for (final shelf in shelves) {
        final items = _ptr(shelf, ['musicPlaylistShelfRenderer', 'contents']) ??
            _ptr(shelf, ['musicShelfRenderer', 'contents']);
        if (items is! List) continue;
        for (final entry in items) {
          final mrlir = _ptr(entry, ['musicResponsiveListItemRenderer']);
          if (mrlir is Map<String, dynamic>) {
            final track = parseTrackFromMrlir(
              mrlir,
              fallbackThumbnail: thumbnail,
            );
            if (track != null) tracks.add(track);
          }
        }
      }
    }

    return PlaylistDetail(
      browseId: normalizedId,
      title: title,
      author: author,
      description: descStr.isEmpty ? null : descStr,
      trackCountText: countStr.isEmpty ? null : countStr,
      thumbnail: thumbnail,
      tracks: tracks,
      continuation: extractContinuation(val),
    );
  }

  Future<PlaylistContinuationData> getPlaylistContinuation(
    String continuation,
  ) async {
    final val = await _postWebRemix('browse', {'continuation': continuation});
    return PlaylistContinuationData(
      tracks: _parsePlaylistContinuationTracks(val),
      continuation: extractContinuation(val),
    );
  }

  Future<ArtistDetail> getArtist(String browseId) async {
    final val = await _postWebRemix('browse', {'browseId': browseId});
    final header = _ptr(val, ['header', 'musicImmersiveHeaderRenderer']) ??
        _ptr(val, ['header', 'musicVisualHeaderRenderer']) ??
        _ptr(val, ['header', 'musicHeaderRenderer']);

    final name = _nonEmptyOr(_runsToString(_ptr(header, ['title'])), 'Artist');
    final descStr = _runsToString(_ptr(header, ['description']));
    final subStr = _runsToString(
      _ptr(header, [
            'subscriptionButton',
            'subscribeButtonRenderer',
            'subscriberCountText',
          ]) ??
          _ptr(header, [
            'subscriptionButton',
            'subscribeButtonRenderer',
            'longSubscriberCountText',
          ]),
    );
    final thumbnail = bestThumbnail(
          _ptr(header, [
                'thumbnail',
                'musicThumbnailRenderer',
                'thumbnail',
                'thumbnails',
              ]) ??
              _ptr(header, [
                'foregroundThumbnail',
                'musicThumbnailRenderer',
                'thumbnail',
                'thumbnails',
              ]),
        ) ??
        '';

    final allSections = parseBrowseSections(val);
    final topSongs = <Track>[];
    final sections = <ShelfSection>[];
    for (final sec in allSections) {
      if (sec.title.toLowerCase() == 'songs' && topSongs.isEmpty) {
        for (final item in sec.items) {
          if (item is SongBrowseItem) topSongs.add(item.track);
        }
      } else if (sec.items.isNotEmpty) {
        sections.add(sec);
      }
    }

    return ArtistDetail(
      browseId: browseId,
      name: name,
      description: descStr.isEmpty ? null : descStr,
      subscribers: subStr.isEmpty ? null : subStr,
      thumbnail: thumbnail,
      topSongs: topSongs,
      sections: sections,
    );
  }

  Future<UpNextData> getUpNext(String videoId, {String? playlistId}) async {
    final primaryPid = playlistId ?? 'RDAMVM$videoId';
    final val = await _postWebRemix('next', {
      'videoId': videoId,
      'isAudioOnly': true,
      'enablePersistentPlaylistPanel': true,
      'tunerSettingValue': 'AUTOMIX_SETTING_NORMAL',
      'playlistId': primaryPid,
    });

    var data = parseUpNextResponse(val);
    final hasRecs = data.tracks.any((t) => t.videoId != videoId);
    if (playlistId == null && !hasRecs) {
      try {
        final fallbackVal = await _postWebRemix('next', {
          'videoId': videoId,
          'isAudioOnly': false,
          'enablePersistentPlaylistPanel': true,
          'tunerSettingValue': 'AUTOMIX_SETTING_NORMAL',
          'playlistId': 'RD$videoId',
        });
        final fallback = parseUpNextResponse(fallbackVal);
        data = UpNextData(
          tracks: fallback.tracks.any((t) => t.videoId != videoId)
              ? fallback.tracks
              : data.tracks,
          lyricsBrowseId: data.lyricsBrowseId ?? fallback.lyricsBrowseId,
        );
      } catch (_) {}
    }
    return data;
  }

  Future<String?> getYtLyrics(String lyricsBrowseId) async {
    final val = await _postWebRemix('browse', {'browseId': lyricsBrowseId});
    final text = _runsToString(
      _ptr(val, [
        'contents',
        'sectionListRenderer',
        'contents',
        0,
        'musicDescriptionShelfRenderer',
        'description',
      ]),
    );
    return text.trim().isEmpty ? null : text;
  }

  Future<String?> getMvCounterpart(String videoId) async {
    try {
      final val = await _postWebRemix('next', {
        'videoId': videoId,
        'isAudioOnly': true,
        'enablePersistentPlaylistPanel': true,
        'tunerSettingValue': 'AUTOMIX_SETTING_NORMAL',
        'playlistId': 'RDAMVM$videoId',
      });
      return extractMvCounterpart(val, videoId);
    } catch (_) {
      return null;
    }
  }

  List<_PlayerClientSpec> _playerClients({bool includeIos = true}) {
    final list = <_PlayerClientSpec>[
      _PlayerClientSpec(
        name: 'VISIONOS',
        version: '0.1',
        id: '101',
        apiUrl: 'https://music.youtube.com/youtubei/v1/player?prettyPrint=false',
        userAgent:
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
        includeVisitorData: true,
        includeOriginHeaders: true,
        clientContext: {
          'clientName': 'VISIONOS',
          'clientVersion': '0.1',
          'osName': 'visionOS',
          'osVersion': '1.3.21O771',
          'deviceMake': 'Apple',
          'deviceModel': 'RealityDevice14,1',
          'hl': hl,
          'gl': gl,
        },
      ),
      _PlayerClientSpec(
        name: 'VISIONOS',
        version: '0.1',
        id: '101',
        apiUrl: 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false',
        userAgent:
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
        includeVisitorData: true,
        includeOriginHeaders: false,
        clientContext: {
          'clientName': 'VISIONOS',
          'clientVersion': '0.1',
          'osName': 'visionOS',
          'osVersion': '1.3.21O771',
          'deviceMake': 'Apple',
          'deviceModel': 'RealityDevice14,1',
          'hl': hl,
          'gl': gl,
        },
      ),
      _PlayerClientSpec(
        name: 'ANDROID_VR',
        version: '1.65.10',
        id: '28',
        userAgent:
            'com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip',
        includeVisitorData: true,
        includeOriginHeaders: false,
        clientContext: {
          'clientName': 'ANDROID_VR',
          'clientVersion': '1.65.10',
          'osName': 'Android',
          'osVersion': '12L',
          'deviceMake': 'Oculus',
          'deviceModel': 'Quest 3',
          'androidSdkVersion': 32,
          'hl': hl,
          'gl': gl,
        },
      ),
      if (includeIos)
        _PlayerClientSpec(
          name: 'IOS',
          version: '20.10.4',
          id: '5',
          userAgent:
              'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)',
          includeVisitorData: false,
          includeOriginHeaders: false,
          clientContext: {
            'clientName': 'IOS',
            'clientVersion': '20.10.4',
            'osName': 'iPhone',
            'osVersion': '18.3.2.22D82',
            'deviceMake': 'Apple',
            'deviceModel': 'iPhone16,2',
            'hl': hl,
            'gl': gl,
          },
        ),
      if (includeIos)
        _PlayerClientSpec(
          name: 'IOS',
          version: '20.14.2',
          id: '5',
          userAgent:
              'com.google.ios.youtube/20.14.2 (iPhone16,2; U; CPU iOS 18_4 like Mac OS X;)',
          includeVisitorData: true,
          includeOriginHeaders: false,
          clientContext: {
            'clientName': 'IOS',
            'clientVersion': '20.14.2',
            'osName': 'iPhone',
            'osVersion': '18.4.0.22E240',
            'deviceMake': 'Apple',
            'deviceModel': 'iPhone16,2',
            'hl': hl,
            'gl': gl,
          },
        ),
      _PlayerClientSpec(
        name: 'ANDROID',
        version: '19.44.38',
        id: '3',
        userAgent:
            'com.google.android.youtube/19.44.38 (Linux; U; Android 14) gzip',
        includeVisitorData: true,
        includeOriginHeaders: false,
        clientContext: {
          'clientName': 'ANDROID',
          'clientVersion': '19.44.38',
          'osName': 'Android',
          'osVersion': '14',
          'androidSdkVersion': 34,
          'hl': hl,
          'gl': gl,
        },
      ),
      _PlayerClientSpec(
        name: 'TVHTML5_SIMPLY_EMBEDDED_PLAYER',
        version: '2.0',
        id: '85',
        userAgent: _userAgentWeb,
        includeVisitorData: true,
        includeOriginHeaders: false,
        clientContext: {
          'clientName': 'TVHTML5_SIMPLY_EMBEDDED_PLAYER',
          'clientVersion': '2.0',
          'clientScreen': 'EMBED',
          'hl': hl,
          'gl': gl,
        },
        thirdParty: {'embedUrl': _originYtm},
      ),
    ];
    return list;
  }

  /// Verifies that ExoPlayer/AVPlayer can open an unbounded stream (`Range: bytes=0-`)
  /// without hitting YouTube's PO-token HTTP 403 gate. Uses `ResponseType.stream` and
  /// cancels immediately after headers arrive so virtually zero bytes are downloaded.
  Future<bool> _probeStreamUrl(
    String url, {
    required String userAgent,
    bool includeOriginHeaders = false,
  }) async {
    final cancel = CancelToken();
    try {
      final headers = <String, dynamic>{
        'User-Agent': userAgent,
        'Accept-Encoding': 'identity',
        'Range': 'bytes=0-',
      };
      if (includeOriginHeaders) {
        headers['Origin'] = _originYtm;
        headers['Referer'] = _refererYtm;
      }
      final resp = await _dio.get<ResponseBody>(
        url,
        cancelToken: cancel,
        options: Options(
          responseType: ResponseType.stream,
          headers: headers,
          followRedirects: true,
          maxRedirects: 5,
          receiveTimeout: const Duration(seconds: 7),
          sendTimeout: const Duration(seconds: 6),
          validateStatus: (s) => s != null && s < 500,
        ),
      );
      final code = resp.statusCode ?? 0;
      try {
        final sub = resp.data?.stream.listen((_) {}, onError: (_) {});
        await sub?.cancel();
      } catch (_) {}
      if (!cancel.isCancelled) cancel.cancel('probe_done');
      return code == 200 || code == 206;
    } catch (_) {
      return false;
    }
  }

  /// Queries InnerTube `/player` cascade for a verified direct unencrypted audio stream.
  /// On iOS/macOS, strongly prefers AAC (`audio/mp4`) because AVPlayer cannot decode WebM/Opus.
  Future<PlayerMetadata> fetchPlayerMetadata(
    String videoId, {
    bool? preferAacOverride,
  }) async {
    final preferAac = preferAacOverride ?? (Platform.isIOS || Platform.isMacOS);
    final hadCachedVisitor =
        _visitorData != null && _visitorData!.isNotEmpty;
    final first = await _fetchPlayerMetadataPass(
      videoId,
      preferAac: preferAac,
      clients: _playerClients(includeIos: true),
    );
    if (first.directAudio != null) return first;

    // If visitorData was stale/rate-limited, refresh once and retry fast clients
    if (hadCachedVisitor) {
      resetVisitorData();
      final retry = await _fetchPlayerMetadataPass(
        videoId,
        preferAac: preferAac,
        clients: _playerClients(includeIos: false).take(3).toList(),
      );
      if (retry.directAudio != null) return retry;
    }
    return first;
  }

  Future<PlayerMetadata> _fetchPlayerMetadataPass(
    String videoId, {
    required bool preferAac,
    required List<_PlayerClientSpec> clients,
  }) async {
    final vd = await _ensureVisitorData();

    double? fallbackLoudness;
    int? fallbackDuration;

    for (final spec in clients) {
      final ctx = Map<String, dynamic>.from(spec.clientContext);
      if (spec.includeVisitorData && vd != null && vd.isNotEmpty) {
        ctx['visitorData'] = vd;
      }

      final headers = <String, dynamic>{
        'User-Agent': spec.userAgent,
        'X-Goog-Api-Format-Version': '1',
        'X-YouTube-Client-Name': spec.id,
        'X-YouTube-Client-Version': spec.version,
        'Content-Type': 'application/json',
      };
      if (spec.includeOriginHeaders) {
        headers['X-Origin'] = _originYtm;
        headers['Referer'] = _refererYtm;
      }
      if (spec.includeVisitorData && vd != null && vd.isNotEmpty) {
        headers['X-Goog-Visitor-Id'] = vd;
      }

      final contextMap = <String, dynamic>{'client': ctx};
      if (spec.thirdParty != null) {
        contextMap['thirdParty'] = spec.thirdParty;
      }

      try {
        final resp = await _dio.post<Map<String, dynamic>>(
          spec.apiUrl,
          data: {
            'videoId': videoId,
            'contentCheckOk': true,
            'racyCheckOk': true,
            'context': contextMap,
          },
          options: Options(
            headers: headers,
            receiveTimeout: const Duration(seconds: 10),
            validateStatus: (s) => s != null && s < 500,
          ),
        );
        if ((resp.statusCode ?? 0) < 200 ||
            (resp.statusCode ?? 0) >= 300 ||
            resp.data == null) {
          continue;
        }
        final val = resp.data!;
        final loudness =
            (_ptr(val, ['playerConfig', 'audioConfig', 'loudnessDb']) as num?)
                ?.toDouble();
        final durStr = _ptr(val, ['videoDetails', 'lengthSeconds']) as String?;
        final duration = durStr != null ? int.tryParse(durStr) : null;

        if (loudness != null) fallbackLoudness = loudness;
        if (duration != null) fallbackDuration = duration;

        final status = _ptr(val, ['playabilityStatus', 'status']) as String?;
        if (status != 'OK') continue;

        final adaptive = _ptr(val, ['streamingData', 'adaptiveFormats']);
        final muxed = _ptr(val, ['streamingData', 'formats']);
        final ranked = rankDirectAudioFormats(
          adaptive is List ? adaptive : const [],
          muxedFormats: muxed is List ? muxed : null,
          loudnessDb: loudness ?? fallbackLoudness,
          durationSeconds: duration ?? fallbackDuration,
          preferAac: preferAac,
          userAgent: spec.userAgent,
        );
        // Probe up to 3 top candidates (e.g. Opus -> AAC -> muxed MP4) before switching clients
        for (final cand in ranked.take(3)) {
          if (await _probeStreamUrl(
            cand.url,
            userAgent: spec.userAgent,
            includeOriginHeaders: spec.includeOriginHeaders,
          )) {
            return PlayerMetadata(
              loudnessDb: loudness ?? fallbackLoudness,
              durationSeconds: duration ?? fallbackDuration,
              directAudio: cand,
            );
          }
        }
        // HLS manifest fallback (supported natively by ExoPlayer & AVPlayer)
        final hlsUrl = _ptr(val, ['streamingData', 'hlsManifestUrl']) as String?;
        if (hlsUrl != null &&
            hlsUrl.startsWith('https://') &&
            await _probeStreamUrl(
              hlsUrl,
              userAgent: spec.userAgent,
              includeOriginHeaders: spec.includeOriginHeaders,
            )) {
          return PlayerMetadata(
            loudnessDb: loudness ?? fallbackLoudness,
            durationSeconds: duration ?? fallbackDuration,
            directAudio: DirectPlayerCandidate(
              url: hlsUrl,
              mimeType: 'application/x-mpegURL',
              loudnessDb: loudness ?? fallbackLoudness,
              durationSeconds: duration ?? fallbackDuration,
              userAgent: spec.userAgent,
            ),
          );
        }
      } catch (_) {
        continue;
      }
    }

    return PlayerMetadata(
      loudnessDb: fallbackLoudness,
      durationSeconds: fallbackDuration,
      directAudio: null,
    );
  }

  /// Resolves a direct H.264 MP4 video stream for MV playback (with Art Track detection
  /// and automatic Official MV counterpart resolution).
  Future<ResolvedVideoInfo?> resolveVideoForTrack(
    String trackVideoId, {
    int maxHeight = 720,
    String? title,
    String? artist,
  }) async {
    final primaryFuture = fetchVideoPlayerMetadata(trackVideoId, maxHeight);
    final counterpartFuture = getMvCounterpart(trackVideoId);
    final primary = await primaryFuture;
    if (!primary.isArtTrack && primary.directVideo != null) {
      final v = primary.directVideo!;
      return ResolvedVideoInfo(
        videoId: trackVideoId,
        trackVideoId: trackVideoId,
        streamUrl: v.url,
        mimeType: v.mimeType,
        width: v.width,
        height: v.height,
        fps: v.fps,
        bitrateKbps: v.bitrateKbps,
        durationSeconds: v.durationSeconds ?? primary.durationSeconds,
        source: 'innertube',
        isCounterpart: false,
        userAgent: v.userAgent,
      );
    }

    // Fast path: YouTube Music's official MV counterpart was already fetched in parallel
    final triedIds = <String>{trackVideoId};
    final cp = await counterpartFuture;
    if (cp != null && cp.isNotEmpty && triedIds.add(cp)) {
      final cpMeta = await fetchVideoPlayerMetadata(cp, maxHeight);
      final v = cpMeta.directVideo;
      if (v != null && !cpMeta.isArtTrack) {
        return ResolvedVideoInfo(
          videoId: cp,
          trackVideoId: trackVideoId,
          streamUrl: v.url,
          mimeType: v.mimeType,
          width: v.width,
          height: v.height,
          fps: v.fps,
          bitrateKbps: v.bitrateKbps,
          durationSeconds: v.durationSeconds ?? cpMeta.durationSeconds,
          source: 'innertube',
          isCounterpart: true,
          userAgent: v.userAgent,
        );
      }
    }

    // Fallback: search official video on YouTube Music
    final candidates = <String>[];
    if (title != null && title.trim().isNotEmpty) {
      final cleanTitle = title
          .replaceAll(
            RegExp(
              r'\s*[\(\[](official\s+(music\s+)?video|official\s+audio|lyrics?|visualizer|hd|4k|audio|m/?v)[\)\]]',
              caseSensitive: false,
            ),
            '',
          )
          .trim();
      final queries = <String>[
        if (artist != null && artist.trim().isNotEmpty)
          '$artist $cleanTitle MV'
        else
          '$cleanTitle MV',
        if (artist != null && artist.trim().isNotEmpty)
          '$artist $cleanTitle'
        else
          cleanTitle,
      ];
      for (final q in queries) {
        if (candidates.length >= 3) break;
        try {
          final sr = await search(q, 'videos');
          for (final sec in sr.sections) {
            for (final item in sec.items) {
              if (item is SongBrowseItem &&
                  item.track.videoId.isNotEmpty &&
                  triedIds.add(item.track.videoId)) {
                candidates.add(item.track.videoId);
                if (candidates.length >= 3) break;
              }
            }
            if (candidates.length >= 3) break;
          }
        } catch (_) {}
      }
    }

    for (final mvId in candidates.take(3)) {
      final cpMeta = await fetchVideoPlayerMetadata(mvId, maxHeight);
      final v = cpMeta.directVideo;
      if (v != null && !cpMeta.isArtTrack) {
        return ResolvedVideoInfo(
          videoId: mvId,
          trackVideoId: trackVideoId,
          streamUrl: v.url,
          mimeType: v.mimeType,
          width: v.width,
          height: v.height,
          fps: v.fps,
          bitrateKbps: v.bitrateKbps,
          durationSeconds: v.durationSeconds ?? cpMeta.durationSeconds,
          source: 'innertube',
          isCounterpart: true,
          userAgent: v.userAgent,
        );
      }
    }

    // Fall back to primary stream even if Art Track if nothing else exists
    if (primary.directVideo != null) {
      final v = primary.directVideo!;
      return ResolvedVideoInfo(
        videoId: trackVideoId,
        trackVideoId: trackVideoId,
        streamUrl: v.url,
        mimeType: v.mimeType,
        width: v.width,
        height: v.height,
        fps: v.fps,
        bitrateKbps: v.bitrateKbps,
        durationSeconds: v.durationSeconds ?? primary.durationSeconds,
        source: 'innertube',
        isCounterpart: false,
        userAgent: v.userAgent,
      );
    }
    return null;
  }

  Future<VideoPlayerMetadata> fetchVideoPlayerMetadata(
    String videoId,
    int maxHeight,
  ) async {
    final vd = await _ensureVisitorData();
    int? fallbackDuration;
    var fallbackArtTrack = false;

    for (final spec in _playerClients(includeIos: true)) {
      final ctx = Map<String, dynamic>.from(spec.clientContext);
      if (spec.includeVisitorData && vd != null && vd.isNotEmpty) {
        ctx['visitorData'] = vd;
      }

      final headers = <String, dynamic>{
        'User-Agent': spec.userAgent,
        'X-Goog-Api-Format-Version': '1',
        'X-YouTube-Client-Name': spec.id,
        'X-YouTube-Client-Version': spec.version,
        'Content-Type': 'application/json',
      };
      if (spec.includeOriginHeaders) {
        headers['X-Origin'] = _originYtm;
        headers['Referer'] = _refererYtm;
      }
      if (spec.includeVisitorData && vd != null && vd.isNotEmpty) {
        headers['X-Goog-Visitor-Id'] = vd;
      }

      try {
        final resp = await _dio.post<Map<String, dynamic>>(
          spec.apiUrl,
          data: {
            'videoId': videoId,
            'contentCheckOk': true,
            'racyCheckOk': true,
            'context': {'client': ctx},
          },
          options: Options(
            headers: headers,
            receiveTimeout: const Duration(seconds: 10),
            validateStatus: (s) => s != null && s < 500,
          ),
        );
        if ((resp.statusCode ?? 0) < 200 ||
            (resp.statusCode ?? 0) >= 300 ||
            resp.data == null) {
          continue;
        }
        final val = resp.data!;
        final durStr = _ptr(val, ['videoDetails', 'lengthSeconds']) as String?;
        final duration = durStr != null ? int.tryParse(durStr) : null;
        if (duration != null) fallbackDuration = duration;

        if (detectIsArtTrack(val, null, null)) {
          fallbackArtTrack = true;
        }

        final status = _ptr(val, ['playabilityStatus', 'status']) as String?;
        if (status != 'OK') {
          if (fallbackArtTrack) {
            return VideoPlayerMetadata(
              isArtTrack: true,
              durationSeconds: duration ?? fallbackDuration,
              directVideo: null,
            );
          }
          continue;
        }

        final combined = <dynamic>[];
        final adaptive = _ptr(val, ['streamingData', 'adaptiveFormats']);
        final muxed = _ptr(val, ['streamingData', 'formats']);
        if (adaptive is List) combined.addAll(adaptive);
        if (muxed is List) combined.addAll(muxed);

        final best = pickBestDirectVideoFormat(
          combined,
          maxHeight: maxHeight,
          durationSeconds: duration ?? fallbackDuration,
          userAgent: spec.userAgent,
        );
        if (best != null) {
          final isArt =
              fallbackArtTrack || detectIsArtTrack(val, best.width, best.height);
          if (isArt) {
            return VideoPlayerMetadata(
              isArtTrack: true,
              durationSeconds: duration ?? fallbackDuration,
              directVideo: best,
            );
          }
          if (await _probeStreamUrl(best.url, userAgent: spec.userAgent)) {
            return VideoPlayerMetadata(
              isArtTrack: false,
              durationSeconds: duration ?? fallbackDuration,
              directVideo: best,
            );
          }
        }
      } catch (_) {
        continue;
      }
    }

    return VideoPlayerMetadata(
      isArtTrack: fallbackArtTrack,
      durationSeconds: fallbackDuration,
      directVideo: null,
    );
  }

  // --- Pure Static Parsers & Format Selectors (Unit-Testable) ---

  /// Ranks all direct unencrypted audio candidates (audio-only adaptive first,
  /// then muxed MP4 fallback) from highest quality/compatibility to lowest.
  static List<DirectPlayerCandidate> rankDirectAudioFormats(
    List<dynamic> formats, {
    List<dynamic>? muxedFormats,
    double? loudnessDb,
    int? durationSeconds,
    bool preferAac = false,
    String? userAgent,
  }) {
    final scored = <({int score, DirectPlayerCandidate candidate})>[];

    for (final raw in formats) {
      if (raw is! Map<String, dynamic>) continue;
      final mime = (raw['mimeType'] as String?) ?? '';
      if (!mime.startsWith('audio/')) continue;
      final url = raw['url'] as String?;
      if (url == null || !url.startsWith('https://')) continue;

      final bitrate =
          ((raw['averageBitrate'] ?? raw['bitrate']) as num?)?.toInt() ?? 0;

      final int codecBonus;
      if (preferAac) {
        if (mime.contains('mp4') || mime.contains('m4a') || mime.contains('mp4a')) {
          codecBonus = 500000;
        } else if (mime.contains('opus') || mime.contains('webm')) {
          codecBonus = 10000;
        } else {
          codecBonus = 0;
        }
      } else {
        if (mime.contains('opus') || mime.contains('webm')) {
          codecBonus = 25000;
        } else if (mime.contains('mp4')) {
          codecBonus = 15000;
        } else {
          codecBonus = 0;
        }
      }

      final score = 1000000 + bitrate + codecBonus;
      final cleanMime = mime.split(';').first.trim();

      scored.add((
        score: score,
        candidate: DirectPlayerCandidate(
          url: url,
          mimeType: cleanMime.isEmpty ? 'audio/mp4' : cleanMime,
          bitrateKbps: bitrate > 0 ? bitrate ~/ 1000 : null,
          loudnessDb: loudnessDb,
          durationSeconds: durationSeconds,
          userAgent: userAgent,
        ),
      ));
    }

    if (muxedFormats != null) {
      for (final raw in muxedFormats) {
        if (raw is! Map<String, dynamic>) continue;
        final mime = (raw['mimeType'] as String?) ?? '';
        if (!mime.contains('mp4')) continue;
        final url = raw['url'] as String?;
        if (url == null || !url.startsWith('https://')) continue;
        final bitrate =
            ((raw['averageBitrate'] ?? raw['bitrate']) as num?)?.toInt() ?? 0;
        scored.add((
          score: bitrate,
          candidate: DirectPlayerCandidate(
            url: url,
            mimeType: 'audio/mp4',
            bitrateKbps: bitrate > 0 ? (bitrate ~/ 1000).clamp(64, 192) : 128,
            loudnessDb: loudnessDb,
            durationSeconds: durationSeconds,
            userAgent: userAgent,
          ),
        ));
      }
    }

    scored.sort((a, b) => b.score.compareTo(a.score));
    return scored.map((e) => e.candidate).toList();
  }

  static DirectPlayerCandidate? pickBestDirectAudioFormat(
    List<dynamic> formats, {
    double? loudnessDb,
    int? durationSeconds,
    bool preferAac = false,
    String? userAgent,
  }) {
    final ranked = rankDirectAudioFormats(
      formats,
      loudnessDb: loudnessDb,
      durationSeconds: durationSeconds,
      preferAac: preferAac,
      userAgent: userAgent,
    );
    return ranked.isEmpty ? null : ranked.first;
  }

  static bool detectIsArtTrack(
    Map<String, dynamic> val,
    int? width,
    int? height,
  ) {
    final mvt = (_ptr(val, ['videoDetails', 'musicVideoType']) as String?) ?? '';
    if (mvt == 'MUSIC_VIDEO_TYPE_ATV') return true;

    final author = (_ptr(val, ['videoDetails', 'author']) as String?) ?? '';
    if (author.endsWith(' - Topic')) return true;

    final desc =
        (_ptr(val, ['videoDetails', 'shortDescription']) as String?) ?? '';
    if (desc.startsWith('Provided to YouTube by ') ||
        desc.contains('Auto-generated by YouTube.')) {
      return true;
    }

    if (width != null && height != null && width > 0 && height > 0) {
      return (width - height).abs() <= 16;
    }
    return false;
  }

  static DirectVideoCandidate? pickBestDirectVideoFormat(
    List<dynamic> formats, {
    required int maxHeight,
    int? durationSeconds,
    String? userAgent,
  }) {
    int? bestScore;
    DirectVideoCandidate? best;

    for (final raw in formats) {
      if (raw is! Map<String, dynamic>) continue;
      final mime = (raw['mimeType'] as String?) ?? '';
      if (!mime.startsWith('video/')) continue;
      final url = raw['url'] as String?;
      if (url == null || !url.startsWith('https://')) continue;

      final width = (raw['width'] as num?)?.toInt();
      final height = (raw['height'] as num?)?.toInt();
      final fps = (raw['fps'] as num?)?.toInt();
      final bitrate =
          ((raw['averageBitrate'] ?? raw['bitrate']) as num?)?.toInt() ?? 0;

      final h = height ?? 360;
      final resScore = h <= maxHeight
          ? 10000000 + h * 5000
          : 5000000 - (h - maxHeight) * 1000;

      // Strongly prefer hardware-accelerated H.264 MP4 (plays on both iOS AVPlayer and Android ExoPlayer)
      final int codecScore;
      if (mime.contains('avc1')) {
        codecScore = 400000;
      } else if (mime.contains('video/mp4') && !mime.contains('av01')) {
        codecScore = 300000;
      } else if (mime.contains('vp9') || mime.contains('vp09')) {
        codecScore = 200000;
      } else if (mime.contains('av01')) {
        codecScore = -200000;
      } else {
        codecScore = 50000;
      }

      final adaptiveBonus = raw['audioQuality'] == null ? 40000 : 0;
      final bitrateBonus = (bitrate ~/ 1000).clamp(0, 8000);
      final score = resScore + codecScore + adaptiveBonus + bitrateBonus;
      final cleanMime = mime.split(';').first.trim();

      if (bestScore == null || score > bestScore) {
        bestScore = score;
        best = DirectVideoCandidate(
          url: url,
          mimeType: cleanMime.isEmpty ? 'video/mp4' : cleanMime,
          width: width,
          height: height,
          fps: fps,
          bitrateKbps: bitrate > 0 ? bitrate ~/ 1000 : null,
          durationSeconds: durationSeconds,
          userAgent: userAgent,
        );
      }
    }
    return best;
  }

  static AccountProfile? parseAccountMenuProfile(Map<String, dynamic> val) {
    final header = _findNestedObject(val, 'activeAccountHeaderRenderer');
    if (header is! Map<String, dynamic>) return null;
    final name = _runsToString(header['accountName']);
    if (name.isEmpty) return null;
    final handle = _runsToString(header['channelHandle']);
    final email = _runsToString(header['email']);
    final avatarUrl = bestThumbnail(_ptr(header, ['accountPhoto', 'thumbnails']));
    final ep = _findNestedObject(val, 'browseEndpoint');
    final rawCid = ep is Map ? ep['browseId'] as String? : null;
    final channelId =
        (rawCid != null && rawCid.startsWith('UC')) ? rawCid : null;

    return AccountProfile(
      name: name,
      handle: handle.isEmpty ? null : handle,
      email: email.isEmpty ? null : email,
      avatarUrl: avatarUrl,
      channelId: channelId,
    );
  }

  static String? extractMvCounterpart(Map<String, dynamic> val, String videoId) {
    final tabs = _ptr(val, [
      'contents',
      'singleColumnMusicWatchNextResultsRenderer',
      'tabbedRenderer',
      'watchNextTabbedResultsRenderer',
      'tabs',
    ]);
    if (tabs is! List) return null;
    for (final tab in tabs) {
      final entries = _ptr(tab, [
        'tabRenderer',
        'content',
        'musicQueueRenderer',
        'content',
        'playlistPanelRenderer',
        'contents',
      ]);
      if (entries is! List) continue;
      for (final entry in entries) {
        final wrapper = _ptr(entry, ['playlistPanelVideoWrapperRenderer']);
        if (wrapper is! Map<String, dynamic>) continue;
        final primaryId = _ptr(wrapper, [
              'primaryRenderer',
              'playlistPanelVideoRenderer',
              'videoId',
            ]) as String? ??
            '';
        if (primaryId != videoId) continue;
        final counterparts = wrapper['counterpart'];
        if (counterparts is List) {
          for (final cp in counterparts) {
            final cpId = _ptr(cp, [
              'counterpartRenderer',
              'playlistPanelVideoRenderer',
              'videoId',
            ]) as String?;
            if (cpId != null && cpId.isNotEmpty && cpId != videoId) {
              return cpId;
            }
          }
        }
      }
    }
    return null;
  }

  static List<ShelfSection> parseBrowseSections(Map<String, dynamic> val) {
    final sections = <ShelfSection>[];
    final contents = _ptr(val, [
          'contents',
          'singleColumnBrowseResultsRenderer',
          'tabs',
          0,
          'tabRenderer',
          'content',
          'sectionListRenderer',
          'contents',
        ]) ??
        _ptr(val, ['contents', 'sectionListRenderer', 'contents']) ??
        _ptr(val, ['continuationContents', 'sectionListContinuation', 'contents']);

    if (contents is! List) return sections;

    for (final entry in contents) {
      if (entry is! Map<String, dynamic>) continue;
      final carousel = entry['musicCarouselShelfRenderer'];
      if (carousel is Map<String, dynamic>) {
        final header =
            _ptr(carousel, ['header', 'musicCarouselShelfBasicHeaderRenderer']);
        final title =
            _nonEmptyOr(_runsToString(_ptr(header, ['title'])), 'Featured');
        final sub = _runsToString(_ptr(header, ['strapline']));
        final items = <BrowseItem>[];
        var hasResponsive = false;

        final list = carousel['contents'];
        if (list is List) {
          for (final raw in list) {
            if (raw is! Map<String, dynamic>) continue;
            if (raw['musicResponsiveListItemRenderer'] is Map<String, dynamic>) {
              hasResponsive = true;
              final item = parseResponsiveListItem(
                raw['musicResponsiveListItemRenderer'] as Map<String, dynamic>,
              );
              if (item != null) items.add(item);
            } else if (raw['musicTwoRowItemRenderer'] is Map<String, dynamic>) {
              final item = parseTwoRowItem(
                raw['musicTwoRowItemRenderer'] as Map<String, dynamic>,
              );
              if (item != null) items.add(item);
            }
          }
        }
        if (items.isNotEmpty) {
          sections.add(
            ShelfSection(
              title: title,
              subtitle: sub.isEmpty ? null : sub,
              layout: hasResponsive ? 'quick_picks' : 'carousel',
              items: _dedupeBrowseItems(items),
            ),
          );
        }
      } else if (entry['musicShelfRenderer'] is Map<String, dynamic>) {
        final shelf = entry['musicShelfRenderer'] as Map<String, dynamic>;
        final title = _nonEmptyOr(_runsToString(shelf['title']), 'Songs');
        final items = <BrowseItem>[];
        final list = shelf['contents'];
        if (list is List) {
          for (final raw in list) {
            final mrlir = _ptr(raw, ['musicResponsiveListItemRenderer']);
            if (mrlir is Map<String, dynamic>) {
              final item = parseResponsiveListItem(mrlir);
              if (item != null) items.add(item);
            }
          }
        }
        if (items.isNotEmpty) {
          sections.add(
            ShelfSection(
              title: title,
              layout: 'list',
              items: _dedupeBrowseItems(items),
            ),
          );
        }
      } else if (entry['gridRenderer'] is Map<String, dynamic>) {
        final grid = entry['gridRenderer'] as Map<String, dynamic>;
        final title = _nonEmptyOr(
          _runsToString(_ptr(grid, ['header', 'gridHeaderRenderer', 'title'])),
          'Browse',
        );
        final items = <BrowseItem>[];
        final list = grid['items'];
        if (list is List) {
          for (final raw in list) {
            final mtrir = _ptr(raw, ['musicTwoRowItemRenderer']);
            if (mtrir is Map<String, dynamic>) {
              final item = parseTwoRowItem(mtrir);
              if (item != null) items.add(item);
            }
          }
        }
        if (items.isNotEmpty) {
          sections.add(
            ShelfSection(
              title: title,
              layout: 'carousel',
              items: _dedupeBrowseItems(items),
            ),
          );
        }
      }
    }
    return sections;
  }

  static List<ShelfSection> parseSearchSections(Map<String, dynamic> val) {
    final sections = <ShelfSection>[];
    final contents = _ptr(val, [
      'contents',
      'tabbedSearchResultsRenderer',
      'tabs',
      0,
      'tabRenderer',
      'content',
      'sectionListRenderer',
      'contents',
    ]);
    if (contents is! List) return sections;

    final looseItems = <BrowseItem>[];
    void flushLoose() {
      if (looseItems.isNotEmpty) {
        sections.add(
          ShelfSection(
            title: sections.isEmpty ? 'Results' : 'More results',
            layout: 'list',
            items: _dedupeBrowseItems(List<BrowseItem>.from(looseItems)),
          ),
        );
        looseItems.clear();
      }
    }

    void handleEntry(dynamic entry) {
      if (entry is! Map<String, dynamic>) return;
      if (entry['itemSectionRenderer'] is Map<String, dynamic>) {
        final inner = _ptr(entry, ['itemSectionRenderer', 'contents']);
        if (inner is List) {
          for (final child in inner) {
            handleEntry(child);
          }
        }
        return;
      }
      if (entry['musicResponsiveListItemRenderer'] is Map<String, dynamic>) {
        final item = parseResponsiveListItem(
          entry['musicResponsiveListItemRenderer'] as Map<String, dynamic>,
        );
        if (item != null) looseItems.add(item);
        return;
      }
      if (entry['musicTwoRowItemRenderer'] is Map<String, dynamic>) {
        final item = parseTwoRowItem(
          entry['musicTwoRowItemRenderer'] as Map<String, dynamic>,
        );
        if (item != null) looseItems.add(item);
        return;
      }
      if (entry['musicCardShelfRenderer'] is Map<String, dynamic>) {
        flushLoose();
        final card = entry['musicCardShelfRenderer'] as Map<String, dynamic>;
        final title = _nonEmptyOr(
          _runsToString(
            _ptr(card, ['header', 'musicCardShelfHeaderBasicRenderer', 'title']),
          ),
          'Top result',
        );
        final items = <BrowseItem>[];
        final top = _parseCardShelfTopItem(card);
        if (top != null) items.add(top);
        final fallbackArtist = top is ArtistBrowseItem
            ? ArtistRef(name: top.name, browseId: top.browseId)
            : null;
        final sub = card['contents'];
        if (sub is List) {
          for (final raw in sub) {
            final mrlir = _ptr(raw, ['musicResponsiveListItemRenderer']);
            if (mrlir is Map<String, dynamic>) {
              var item = parseResponsiveListItem(mrlir);
              if (item is SongBrowseItem &&
                  item.track.artists.isEmpty &&
                  fallbackArtist != null) {
                item = SongBrowseItem(
                  item.track.copyWith(artists: [fallbackArtist]),
                );
              }
              if (item != null) items.add(item);
            }
          }
        }
        if (items.isNotEmpty) {
          sections.add(
            ShelfSection(
              title: title,
              layout: 'list',
              items: _dedupeBrowseItems(items),
            ),
          );
        }
      } else if (entry['musicShelfRenderer'] is Map<String, dynamic>) {
        flushLoose();
        final shelf = entry['musicShelfRenderer'] as Map<String, dynamic>;
        final title = _nonEmptyOr(_runsToString(shelf['title']), 'Results');
        final items = <BrowseItem>[];
        final list = shelf['contents'];
        if (list is List) {
          for (final raw in list) {
            final mrlir = _ptr(raw, ['musicResponsiveListItemRenderer']);
            if (mrlir is Map<String, dynamic>) {
              final item = parseResponsiveListItem(mrlir);
              if (item != null) items.add(item);
            }
          }
        }
        if (items.isNotEmpty) {
          sections.add(
            ShelfSection(
              title: title,
              layout: 'list',
              items: _dedupeBrowseItems(items),
            ),
          );
        }
      } else if (entry['musicCarouselShelfRenderer'] is Map<String, dynamic>) {
        flushLoose();
        final carousel =
            entry['musicCarouselShelfRenderer'] as Map<String, dynamic>;
        final title = _nonEmptyOr(
          _runsToString(
            _ptr(carousel, ['header', 'musicCarouselShelfBasicHeaderRenderer', 'title']),
          ),
          'More',
        );
        final items = <BrowseItem>[];
        final list = carousel['contents'];
        if (list is List) {
          for (final raw in list) {
            final mtrir = _ptr(raw, ['musicTwoRowItemRenderer']);
            if (mtrir is Map<String, dynamic>) {
              final item = parseTwoRowItem(mtrir);
              if (item != null) items.add(item);
            }
          }
        }
        if (items.isNotEmpty) {
          sections.add(
            ShelfSection(
              title: title,
              layout: 'carousel',
              items: _dedupeBrowseItems(items),
            ),
          );
        }
      }
    }

    for (final entry in contents) {
      handleEntry(entry);
    }
    flushLoose();
    return sections;
  }

  static List<ShelfSection> parseSearchContinuationSections(
    Map<String, dynamic> val,
  ) {
    final items = <BrowseItem>[];
    final list = _ptr(
          val,
          ['continuationContents', 'musicShelfContinuation', 'contents'],
        ) ??
        _ptr(
          val,
          ['continuationContents', 'sectionListContinuation', 'contents'],
        );

    void collectCont(dynamic raw) {
      if (raw is! Map<String, dynamic>) return;
      if (raw['itemSectionRenderer'] is Map<String, dynamic>) {
        final inner = _ptr(raw, ['itemSectionRenderer', 'contents']);
        if (inner is List) {
          for (final child in inner) {
            collectCont(child);
          }
        }
      } else if (raw['musicResponsiveListItemRenderer'] is Map<String, dynamic>) {
        final item = parseResponsiveListItem(
          raw['musicResponsiveListItemRenderer'] as Map<String, dynamic>,
        );
        if (item != null) items.add(item);
      } else if (raw['musicShelfRenderer'] is Map<String, dynamic>) {
        final sub = _ptr(raw, ['musicShelfRenderer', 'contents']);
        if (sub is List) {
          for (final entry in sub) {
            collectCont(entry);
          }
        }
      }
    }

    if (list is List) {
      for (final raw in list) {
        collectCont(raw);
      }
    }

    if (items.isEmpty) return const [];
    return [
      ShelfSection(
        title: 'More results',
        layout: 'list',
        items: _dedupeBrowseItems(items),
      ),
    ];
  }

  static List<Track> _parsePlaylistContinuationTracks(Map<String, dynamic> val) {
    final tracks = <Track>[];
    final list = _ptr(
          val,
          ['continuationContents', 'musicPlaylistShelfContinuation', 'contents'],
        ) ??
        _ptr(
          val,
          ['continuationContents', 'musicShelfContinuation', 'contents'],
        );

    if (list is List) {
      for (final entry in list) {
        final mrlir = _ptr(entry, ['musicResponsiveListItemRenderer']);
        if (mrlir is Map<String, dynamic>) {
          final track = parseTrackFromMrlir(mrlir);
          if (track != null) tracks.add(track);
        }
      }
    }

    final actions = val['onResponseReceivedActions'];
    if (actions is List) {
      for (final action in actions) {
        final items = _ptr(
          action,
          ['appendContinuationItemsAction', 'continuationItems'],
        );
        if (items is List) {
          for (final entry in items) {
            final mrlir = _ptr(entry, ['musicResponsiveListItemRenderer']);
            if (mrlir is Map<String, dynamic>) {
              final track = parseTrackFromMrlir(mrlir);
              if (track != null) tracks.add(track);
            }
          }
        }
      }
    }
    return tracks;
  }

  static String? extractContinuation(dynamic val) {
    if (val is Map<String, dynamic>) {
      final legacy = _ptr(val, ['nextContinuationData', 'continuation']);
      if (legacy is String && legacy.isNotEmpty) return legacy;
      final modern = _ptr(val, [
        'continuationItemRenderer',
        'continuationEndpoint',
        'continuationCommand',
        'token',
      ]);
      if (modern is String && modern.isNotEmpty) return modern;

      for (final entry in val.entries) {
        if (entry.key == 'chipCloudRenderer' || entry.key == 'header') continue;
        final found = extractContinuation(entry.value);
        if (found != null) return found;
      }
    } else if (val is List) {
      for (final item in val) {
        final found = extractContinuation(item);
        if (found != null) return found;
      }
    }
    return null;
  }

  static BrowseItem? _parseCardShelfTopItem(Map<String, dynamic> card) {
    final title = _runsToString(card['title']);
    if (title.isEmpty) return null;
    final subtitle = _runsToString(card['subtitle']);
    final thumbnail = bestThumbnail(
          _ptr(card, [
            'thumbnail',
            'musicThumbnailRenderer',
            'thumbnail',
            'thumbnails',
          ]),
        ) ??
        '';
    final nav = _ptr(card, ['title', 'runs', 0, 'navigationEndpoint']) ??
        card['onTap'];

    final videoId = _ptr(nav, ['watchEndpoint', 'videoId']) as String?;
    if (videoId != null && videoId.isNotEmpty) {
      return SongBrowseItem(
        Track(
          videoId: videoId,
          title: title,
          artists: _extractArtistsFromRuns(_ptr(card, ['subtitle', 'runs'])),
          durationSeconds:
              _extractDurationFromRuns(_ptr(card, ['subtitle', 'runs'])),
          thumbnail: thumbnail,
          isExplicit: _hasExplicitBadge(card),
        ),
      );
    }

    final browseId = _ptr(nav, ['browseEndpoint', 'browseId']) as String?;
    if (browseId != null && browseId.isNotEmpty) {
      final pageType = _ptr(nav, [
            'browseEndpoint',
            'browseEndpointContextSupportedConfigs',
            'browseEndpointContextMusicConfig',
            'pageType',
          ]) as String? ??
          '';
      if (pageType == 'MUSIC_PAGE_TYPE_ARTIST' || browseId.startsWith('UC')) {
        return ArtistBrowseItem(
          browseId: browseId,
          name: title,
          subtitle: subtitle,
          thumbnail: thumbnail,
        );
      } else if (pageType == 'MUSIC_PAGE_TYPE_ALBUM' ||
          browseId.startsWith('MPRE')) {
        return AlbumBrowseItem(
          browseId: browseId,
          title: title,
          subtitle: subtitle,
          thumbnail: thumbnail,
          isExplicit: _hasExplicitBadge(card),
        );
      } else {
        return PlaylistBrowseItem(
          browseId: browseId,
          playlistId: browseId.replaceFirst(RegExp(r'^VL'), ''),
          title: title,
          author: subtitle,
          thumbnail: thumbnail,
        );
      }
    }
    return null;
  }

  static BrowseItem? parseResponsiveListItem(Map<String, dynamic> mrlir) {
    final track = parseTrackFromMrlir(mrlir);
    if (track != null) return SongBrowseItem(track);

    final browseId =
        _ptr(mrlir, ['navigationEndpoint', 'browseEndpoint', 'browseId'])
            as String?;
    if (browseId == null || browseId.isEmpty) return null;

    final pageType = _ptr(mrlir, [
          'navigationEndpoint',
          'browseEndpoint',
          'browseEndpointContextSupportedConfigs',
          'browseEndpointContextMusicConfig',
          'pageType',
        ]) as String? ??
        '';
    final flex = mrlir['flexColumns'];
    if (flex is! List || flex.isEmpty) return null;

    final title = _runsToString(
      _ptr(flex[0], ['musicResponsiveListItemFlexColumnRenderer', 'text']),
    );
    if (title.isEmpty) return null;

    final subtitle = flex.length > 1
        ? _runsToString(
            _ptr(flex[1], ['musicResponsiveListItemFlexColumnRenderer', 'text']),
          )
        : '';
    final thumbnail = bestThumbnail(
          _ptr(mrlir, [
            'thumbnail',
            'musicThumbnailRenderer',
            'thumbnail',
            'thumbnails',
          ]),
        ) ??
        '';

    if (pageType == 'MUSIC_PAGE_TYPE_ARTIST' || browseId.startsWith('UC')) {
      return ArtistBrowseItem(
        browseId: browseId,
        name: title,
        subtitle: subtitle,
        thumbnail: thumbnail,
      );
    } else if (pageType == 'MUSIC_PAGE_TYPE_ALBUM' ||
        browseId.startsWith('MPRE')) {
      final pid = _ptr(mrlir, [
        'overlay',
        'musicItemThumbnailOverlayRenderer',
        'content',
        'musicPlayButtonRenderer',
        'playNavigationEndpoint',
        'watchPlaylistEndpoint',
        'playlistId',
      ]) as String?;
      return AlbumBrowseItem(
        browseId: browseId,
        playlistId: pid,
        title: title,
        subtitle: subtitle,
        year: _extractYearFromText(subtitle),
        thumbnail: thumbnail,
        isExplicit: _hasExplicitBadge(mrlir),
      );
    } else {
      final pid = _ptr(mrlir, [
            'overlay',
            'musicItemThumbnailOverlayRenderer',
            'content',
            'musicPlayButtonRenderer',
            'playNavigationEndpoint',
            'watchPlaylistEndpoint',
            'playlistId',
          ]) as String? ??
          browseId.replaceFirst(RegExp(r'^VL'), '');
      return PlaylistBrowseItem(
        browseId: browseId,
        playlistId: pid,
        title: title,
        author: subtitle,
        thumbnail: thumbnail,
      );
    }
  }

  static Track? parseTrackFromMrlir(
    Map<String, dynamic> mrlir, {
    String? fallbackThumbnail,
    AlbumRef? fallbackAlbum,
  }) {
    final videoId = (_ptr(mrlir, ['playlistItemData', 'videoId']) ??
            _ptr(mrlir, [
              'overlay',
              'musicItemThumbnailOverlayRenderer',
              'content',
              'musicPlayButtonRenderer',
              'playNavigationEndpoint',
              'watchEndpoint',
              'videoId',
            ]) ??
            _ptr(mrlir, [
              'flexColumns',
              0,
              'musicResponsiveListItemFlexColumnRenderer',
              'text',
              'runs',
              0,
              'navigationEndpoint',
              'watchEndpoint',
              'videoId',
            ]))
        as String?;
    if (videoId == null || videoId.isEmpty) return null;

    final flex = mrlir['flexColumns'];
    if (flex is! List || flex.isEmpty) return null;
    final title = _runsToString(
      _ptr(flex[0], ['musicResponsiveListItemFlexColumnRenderer', 'text']),
    );
    if (title.isEmpty) return null;

    var artists = <ArtistRef>[];
    var album = fallbackAlbum;
    int? durationSeconds;

    for (var i = 1; i < flex.length; i++) {
      final runs = _ptr(
        flex[i],
        ['musicResponsiveListItemFlexColumnRenderer', 'text', 'runs'],
      );
      if (runs == null) continue;
      final colArtists = _extractArtistsFromRuns(runs);
      if (artists.isEmpty && colArtists.isNotEmpty) artists = colArtists;
      album ??= _extractAlbumFromRuns(runs);
      durationSeconds ??= _extractDurationFromRuns(runs);
    }

    if (durationSeconds == null) {
      final fixed = mrlir['fixedColumns'];
      if (fixed is List) {
        for (final col in fixed) {
          final runs = _ptr(
            col,
            ['musicResponsiveListItemFixedColumnRenderer', 'text', 'runs'],
          );
          final d = _extractDurationFromRuns(runs);
          if (d != null) {
            durationSeconds = d;
            break;
          }
        }
      }
    }

    if (artists.isEmpty && flex.length > 1) {
      final runs = _ptr(
        flex[1],
        ['musicResponsiveListItemFlexColumnRenderer', 'text', 'runs'],
      );
      if (runs is List) {
        for (final r in runs) {
          final txt = stripEmojis(
            (r is Map ? r['text'] as String? : null)?.trim() ?? '',
          );
          final low = txt.toLowerCase();
          if (txt.isEmpty ||
              txt == '•' ||
              txt == ',' ||
              txt == '&' ||
              low == 'song' ||
              low == 'video' ||
              low.endsWith('plays') ||
              low.endsWith('views') ||
              parseDurationStr(txt) != null) {
            continue;
          }
          artists.add(ArtistRef(name: txt));
          break;
        }
      }
    }

    final thumbnail = bestThumbnail(
          _ptr(mrlir, [
            'thumbnail',
            'musicThumbnailRenderer',
            'thumbnail',
            'thumbnails',
          ]),
        ) ??
        (fallbackThumbnail != null && fallbackThumbnail.isNotEmpty
            ? fallbackThumbnail
            : 'https://i.ytimg.com/vi/$videoId/hqdefault.jpg');

    return Track(
      videoId: videoId,
      title: title,
      artists: artists,
      album: album,
      durationSeconds: durationSeconds,
      thumbnail: thumbnail,
      isExplicit: _hasExplicitBadge(mrlir),
    );
  }

  static BrowseItem? parseTwoRowItem(Map<String, dynamic> mtrir) {
    final title = _runsToString(mtrir['title']);
    if (title.isEmpty) return null;
    final subtitle = _runsToString(mtrir['subtitle']);
    final thumbnail = bestThumbnail(
          _ptr(mtrir, [
            'thumbnailRenderer',
            'musicThumbnailRenderer',
            'thumbnail',
            'thumbnails',
          ]),
        ) ??
        '';
    final nav = mtrir['navigationEndpoint'];
    if (nav == null) return null;

    final videoId = _ptr(nav, ['watchEndpoint', 'videoId']) as String?;
    if (videoId != null && videoId.isNotEmpty) {
      return SongBrowseItem(
        Track(
          videoId: videoId,
          title: title,
          artists: _extractArtistsFromRuns(_ptr(mtrir, ['subtitle', 'runs'])),
          thumbnail: thumbnail,
          isExplicit: _hasExplicitBadge(mtrir),
        ),
      );
    }

    final browseId = _ptr(nav, ['browseEndpoint', 'browseId']) as String?;
    if (browseId == null || browseId.isEmpty) return null;
    final pageType = _ptr(nav, [
          'browseEndpoint',
          'browseEndpointContextSupportedConfigs',
          'browseEndpointContextMusicConfig',
          'pageType',
        ]) as String? ??
        '';
    final playlistId = _ptr(mtrir, [
      'thumbnailOverlay',
      'musicItemThumbnailOverlayRenderer',
      'content',
      'musicPlayButtonRenderer',
      'playNavigationEndpoint',
      'watchPlaylistEndpoint',
      'playlistId',
    ]) as String?;

    if (pageType == 'MUSIC_PAGE_TYPE_ARTIST' || browseId.startsWith('UC')) {
      return ArtistBrowseItem(
        browseId: browseId,
        name: title,
        subtitle: subtitle,
        thumbnail: thumbnail,
      );
    } else if (pageType == 'MUSIC_PAGE_TYPE_ALBUM' ||
        browseId.startsWith('MPRE')) {
      return AlbumBrowseItem(
        browseId: browseId,
        playlistId: playlistId,
        title: title,
        subtitle: subtitle,
        year: _extractYearFromText(subtitle),
        thumbnail: thumbnail,
        isExplicit: _hasExplicitBadge(mtrir),
      );
    } else {
      return PlaylistBrowseItem(
        browseId: browseId,
        playlistId: playlistId ?? browseId.replaceFirst(RegExp(r'^VL'), ''),
        title: title,
        author: subtitle,
        thumbnail: thumbnail,
      );
    }
  }

  static UpNextData parseUpNextResponse(Map<String, dynamic> val) {
    final tracks = <Track>[];
    final seen = <String>{};
    String? lyricsBrowseId;

    final tabs = _ptr(val, [
      'contents',
      'singleColumnMusicWatchNextResultsRenderer',
      'tabbedRenderer',
      'watchNextTabbedResultsRenderer',
      'tabs',
    ]);
    if (tabs is List) {
      for (final tab in tabs) {
        final renderer = _ptr(tab, ['tabRenderer']);
        if (renderer is! Map<String, dynamic>) continue;
        final title = (renderer['title'] as String?) ?? '';
        final browseId =
            _ptr(renderer, ['endpoint', 'browseEndpoint', 'browseId']) as String?;
        if (title.toLowerCase() == 'lyrics' ||
            (browseId != null && browseId.startsWith('MPLYt'))) {
          if (browseId != null && browseId.isNotEmpty) {
            lyricsBrowseId = browseId;
          }
        }
        final entries = _ptr(renderer, [
          'content',
          'musicQueueRenderer',
          'content',
          'playlistPanelRenderer',
          'contents',
        ]);
        if (entries is List) {
          for (final entry in entries) {
            final panel = _ptr(entry, ['playlistPanelVideoRenderer']) ??
                _ptr(entry, [
                  'playlistPanelVideoWrapperRenderer',
                  'primaryRenderer',
                  'playlistPanelVideoRenderer',
                ]);
            if (panel is Map<String, dynamic>) {
              final track = _parsePlaylistPanelVideo(panel);
              if (track != null && seen.add(track.videoId)) {
                tracks.add(track);
              }
            }
          }
        }
      }
    }

    return UpNextData(tracks: tracks, lyricsBrowseId: lyricsBrowseId);
  }

  static Track? _parsePlaylistPanelVideo(Map<String, dynamic> panel) {
    final videoId = panel['videoId'] as String?;
    if (videoId == null || videoId.isEmpty) return null;
    final title = _runsToString(panel['title']);
    if (title.isEmpty) return null;

    var artists = _extractArtistsFromRuns(
      _ptr(panel, ['longBylineText', 'runs']) ??
          _ptr(panel, ['shortBylineText', 'runs']),
    );
    if (artists.isEmpty) {
      final fallbackName = _runsToString(panel['shortBylineText']);
      if (fallbackName.isNotEmpty) {
        artists = [ArtistRef(name: fallbackName)];
      }
    }
    final album = _extractAlbumFromRuns(_ptr(panel, ['longBylineText', 'runs']));
    final durationSeconds =
        _extractDurationFromRuns(_ptr(panel, ['lengthText', 'runs']));
    final thumbnail = bestThumbnail(_ptr(panel, ['thumbnail', 'thumbnails'])) ??
        'https://i.ytimg.com/vi/$videoId/hqdefault.jpg';

    return Track(
      videoId: videoId,
      title: title,
      artists: artists,
      album: album,
      durationSeconds: durationSeconds,
      thumbnail: thumbnail,
      isExplicit: _hasExplicitBadge(panel),
    );
  }

  static int? parseDurationStr(String s) {
    if (!s.contains(':')) return null;
    final parts = s.split(':');
    if (parts.length < 2 || parts.length > 3) return null;
    final nums = <int>[];
    for (final p in parts) {
      final v = int.tryParse(p);
      if (v == null || v < 0) return null;
      nums.add(v);
    }
    if (nums.length == 2 && nums[1] < 60) {
      return nums[0] * 60 + nums[1];
    }
    if (nums.length == 3 && nums[1] < 60 && nums[2] < 60) {
      return nums[0] * 3600 + nums[1] * 60 + nums[2];
    }
    return null;
  }

  static String? bestThumbnail(dynamic thumbnails) {
    if (thumbnails is! List || thumbnails.isEmpty) return null;
    String? bestUrl;
    var bestWidth = -1;
    for (final t in thumbnails) {
      if (t is! Map) continue;
      final url = t['url'] as String?;
      if (url == null || url.isEmpty) continue;
      final w = (t['width'] as num?)?.toInt() ?? 0;
      if (w >= bestWidth) {
        bestWidth = w;
        bestUrl = url;
      }
    }
    return bestUrl != null ? upscaleThumbnailUrl(bestUrl) : null;
  }

  static String upscaleThumbnailUrl(String url) {
    return upgradeArtworkUrl(url, googleSize: 1200);
  }

  // --- Internal JSON Helpers ---

  static dynamic _ptr(dynamic root, List<Object> path) {
    var cur = root;
    for (final key in path) {
      if (cur == null) return null;
      if (key is String && cur is Map) {
        cur = cur[key];
      } else if (key is int && cur is List && key >= 0 && key < cur.length) {
        cur = cur[key];
      } else {
        return null;
      }
    }
    return cur;
  }

  static dynamic _findNestedObject(dynamic val, String targetKey) {
    if (val is Map<String, dynamic>) {
      if (val.containsKey(targetKey)) return val[targetKey];
      for (final child in val.values) {
        final found = _findNestedObject(child, targetKey);
        if (found != null) return found;
      }
    } else if (val is List) {
      for (final child in val) {
        final found = _findNestedObject(child, targetKey);
        if (found != null) return found;
      }
    }
    return null;
  }

  static String? _findFirstPlaylistId(dynamic val) {
    if (val is Map<String, dynamic>) {
      final pid = val['playlistId'];
      if (pid is String && pid.isNotEmpty) return pid;
      for (final v in val.values) {
        final found = _findFirstPlaylistId(v);
        if (found != null) return found;
      }
    } else if (val is List) {
      for (final v in val) {
        final found = _findFirstPlaylistId(v);
        if (found != null) return found;
      }
    }
    return null;
  }

  static List<BrowseItem> _dedupeBrowseItems(List<BrowseItem> items) {
    final seen = <String>{};
    return items.where((item) => seen.add(item.dedupeKey)).toList();
  }

  static bool _hasExplicitBadge(Map<String, dynamic> node) {
    final badges = node['badges'] ?? node['subtitleBadges'];
    if (badges is! List) return false;
    return badges.any(
      (b) =>
          _ptr(b, ['musicInlineBadgeRenderer', 'icon', 'iconType']) ==
          'MUSIC_EXPLICIT_BADGE',
    );
  }

  static String _runsToString(dynamic node) {
    if (node == null) return '';
    if (node is Map) {
      final simple = node['simpleText'];
      if (simple is String) return stripEmojis(simple);
      final runs = node['runs'];
      if (runs is List) {
        return stripEmojis(
          runs
              .map((r) => (r is Map ? r['text'] as String? : null) ?? '')
              .join(),
        );
      }
    } else if (node is List) {
      return stripEmojis(
        node
            .map((r) => (r is Map ? r['text'] as String? : null) ?? '')
            .join(),
      );
    }
    return '';
  }

  static List<ArtistRef> _extractArtistsFromRuns(dynamic runs) {
    if (runs is! List) return const [];
    final out = <ArtistRef>[];
    for (final run in runs) {
      if (run is! Map) continue;
      final text = stripEmojis((run['text'] as String?) ?? '');
      if (text.isEmpty) continue;
      final browseId =
          _ptr(run, ['navigationEndpoint', 'browseEndpoint', 'browseId'])
              as String?;
      final pageType = _ptr(run, [
            'navigationEndpoint',
            'browseEndpoint',
            'browseEndpointContextSupportedConfigs',
            'browseEndpointContextMusicConfig',
            'pageType',
          ]) as String? ??
          '';
      if (browseId != null &&
          (pageType == 'MUSIC_PAGE_TYPE_ARTIST' || browseId.startsWith('UC'))) {
        out.add(ArtistRef(name: text, browseId: browseId));
      }
    }
    return out;
  }

  static AlbumRef? _extractAlbumFromRuns(dynamic runs) {
    if (runs is! List) return null;
    for (final run in runs) {
      if (run is! Map) continue;
      final text = stripEmojis((run['text'] as String?) ?? '');
      final browseId =
          _ptr(run, ['navigationEndpoint', 'browseEndpoint', 'browseId'])
              as String?;
      final pageType = _ptr(run, [
            'navigationEndpoint',
            'browseEndpoint',
            'browseEndpointContextSupportedConfigs',
            'browseEndpointContextMusicConfig',
            'pageType',
          ]) as String? ??
          '';
      if (browseId != null &&
          (pageType == 'MUSIC_PAGE_TYPE_ALBUM' ||
              browseId.startsWith('MPRE'))) {
        return AlbumRef(name: text, browseId: browseId);
      }
    }
    return null;
  }

  static int? _extractDurationFromRuns(dynamic runs) {
    if (runs is! List) return null;
    for (var i = runs.length - 1; i >= 0; i--) {
      final run = runs[i];
      final txt = (run is Map ? run['text'] as String? : null)?.trim() ?? '';
      final sec = parseDurationStr(txt);
      if (sec != null) return sec;
    }
    return null;
  }

  static String? _extractYearFromText(String s) {
    final m = RegExp(r'\b(19|20)\d{2}\b').firstMatch(s);
    return m?.group(0);
  }

  static String _nonEmptyOr(String val, String fallback) =>
      val.trim().isEmpty ? fallback : val.trim();
}
