import 'package:dio/dio.dart';
import '../core/models/music_models.dart';
import '../core/utils/formatters.dart';

class ListenBrainzService {
  static const String _apiBase = 'https://api.listenbrainz.org/1';
  static const int _maxPlayingNowProbes = 12;
  static const int _maxFeedItems = 50;

  final Dio _dio;

  ListenBrainzService({required Dio dio}) : _dio = dio;

  static bool isPlausibleToken(String raw) {
    final t = raw.trim();
    if (t.length < 16 || t.length > 128) return false;
    for (final c in t.codeUnits) {
      final ok = (c >= 48 && c <= 57) ||
          (c >= 65 && c <= 90) ||
          (c >= 97 && c <= 122) ||
          c == 45 ||
          c == 95;
      if (!ok) return false;
    }
    return true;
  }

  static ListenBrainzValidation parseValidateTokenResponse(
      Map<String, dynamic> val) {
    final valid = val['valid'] == true;
    final rawUser = (val['user_name'] as String?)?.trim();
    final username = (rawUser != null && rawUser.isNotEmpty) ? rawUser : null;
    final rawMsg = (val['message'] as String?)?.trim();
    final message = (rawMsg != null && rawMsg.isNotEmpty)
        ? rawMsg
        : (valid ? 'Token verified' : 'Invalid ListenBrainz user token');
    return ListenBrainzValidation(
      valid: valid && username != null,
      username: username,
      message: message,
    );
  }

  static Map<String, dynamic> buildSubmitListenPayload(
    Track track, {
    required bool playingNow,
    int? listenedAt,
  }) {
    final additionalInfo = <String, dynamic>{
      'media_player': 'Velune Mobile',
      'submission_client': 'Velune Mobile',
      'submission_client_version': '0.1.0',
    };
    if ((track.durationSeconds ?? 0) > 0) {
      additionalInfo['duration_ms'] = track.durationSeconds! * 1000;
    }
    if (isValidVideoId(track.videoId)) {
      additionalInfo['origin_url'] =
          'https://music.youtube.com/watch?v=${track.videoId}';
    }

    final trackMeta = <String, dynamic>{
      'artist_name': track.artistDisplay,
      'track_name': track.title.trim(),
      'additional_info': additionalInfo,
    };
    final albumName = track.album?.name.trim() ?? '';
    if (albumName.isNotEmpty) {
      trackMeta['release_name'] = albumName;
    }

    final item = <String, dynamic>{'track_metadata': trackMeta};
    if (!playingNow) {
      item['listened_at'] =
          listenedAt ?? (DateTime.now().millisecondsSinceEpoch ~/ 1000);
    }

    return {
      'listen_type': playingNow ? 'playing_now' : 'single',
      'payload': [item],
    };
  }

  static String? _extractCoverUrl(Map<String, dynamic> trackMeta) {
    final mapping = trackMeta['mbid_mapping'];
    if (mapping is! Map<String, dynamic>) return null;
    final releaseMbid = (mapping['caa_release_mbid'] as String?)?.trim();
    final caaId = mapping['caa_id'];
    if (releaseMbid != null && releaseMbid.isNotEmpty && caaId is num) {
      if (RegExp(r'^[0-9a-fA-F-]+$').hasMatch(releaseMbid)) {
        return 'https://coverartarchive.org/release/$releaseMbid/front-250';
      }
    }
    return null;
  }

  static FriendListenItem? parsePlayingNowResponse(
    String username,
    Map<String, dynamic> val,
  ) {
    final payload = val['payload'];
    if (payload is! Map<String, dynamic>) return null;
    final listens = payload['listens'];
    if (listens is! List || listens.isEmpty) return null;
    final first = listens.first;
    if (first is! Map<String, dynamic>) return null;
    final trackMeta = first['track_metadata'];
    if (trackMeta is! Map<String, dynamic>) return null;

    final trackName = (trackMeta['track_name'] as String?)?.trim() ?? '';
    if (trackName.isEmpty) return null;
    final artistName = (trackMeta['artist_name'] as String?)?.trim() ?? '';
    final releaseName = (trackMeta['release_name'] as String?)?.trim();
    final additional = trackMeta['additional_info'] as Map<String, dynamic>?;
    final rawOrigin = (additional?['origin_url'] as String?)?.trim();
    final originUrl =
        (rawOrigin != null && rawOrigin.startsWith('https://')) ? rawOrigin : null;
    final mediaPlayer = ((additional?['media_player'] ??
            additional?['submission_client']) as String?)
        ?.trim();

    return FriendListenItem(
      id: 'now:$username:$artistName:$trackName',
      username: username,
      trackName: trackName,
      artistName: artistName.isEmpty ? 'Unknown Artist' : artistName,
      releaseName: (releaseName != null && releaseName.isNotEmpty) ? releaseName : null,
      listenedAt: (first['inserted_at'] as num?)?.toInt(),
      isPlayingNow: true,
      originUrl: originUrl,
      mediaPlayer: (mediaPlayer != null && mediaPlayer.isNotEmpty) ? mediaPlayer : null,
      coverUrl: _extractCoverUrl(trackMeta),
    );
  }

  static List<FriendListenItem> parseFollowingFeedResponse(
      Map<String, dynamic> val) {
    final payload = val['payload'];
    if (payload is! Map<String, dynamic>) return const [];
    final events = payload['events'];
    if (events is! List) return const [];

    final out = <FriendListenItem>[];
    for (var i = 0; i < events.length; i++) {
      final ev = events[i];
      if (ev is! Map<String, dynamic>) continue;
      final meta = (ev['metadata'] as Map<String, dynamic>?) ?? ev;
      final trackMeta = meta['track_metadata'];
      if (trackMeta is! Map<String, dynamic>) continue;

      final trackName = (trackMeta['track_name'] as String?)?.trim() ?? '';
      if (trackName.isEmpty) continue;
      final artistName = (trackMeta['artist_name'] as String?)?.trim() ?? '';
      final releaseName = (trackMeta['release_name'] as String?)?.trim();
      final additional = trackMeta['additional_info'] as Map<String, dynamic>?;
      final rawOrigin = (additional?['origin_url'] as String?)?.trim();
      final originUrl =
          (rawOrigin != null && rawOrigin.startsWith('https://')) ? rawOrigin : null;
      final mediaPlayer = ((additional?['media_player'] ??
              additional?['submission_client']) as String?)
          ?.trim();

      final rawUser =
          ((ev['user_name'] ?? meta['user_name']) as String?)?.trim() ?? '';
      final username = rawUser.isEmpty ? 'friend' : rawUser;
      final listenedAt =
          ((meta['listened_at'] ?? ev['created']) as num?)?.toInt();
      final evId = (ev['id'] as num?)?.toInt()?.toString() ??
          '$username:${listenedAt ?? 0}:$i';

      out.add(
        FriendListenItem(
          id: 'ev:$evId',
          username: username,
          trackName: trackName,
          artistName: artistName.isEmpty ? 'Unknown Artist' : artistName,
          releaseName:
              (releaseName != null && releaseName.isNotEmpty) ? releaseName : null,
          listenedAt: listenedAt,
          isPlayingNow: false,
          originUrl: originUrl,
          mediaPlayer:
              (mediaPlayer != null && mediaPlayer.isNotEmpty) ? mediaPlayer : null,
          coverUrl: _extractCoverUrl(trackMeta),
        ),
      );
    }
    return out;
  }

  Future<ListenBrainzValidation> validateToken(String token) async {
    final clean = token.trim();
    if (!isPlausibleToken(clean)) {
      return const ListenBrainzValidation(
        valid: false,
        message: 'Paste your ListenBrainz User Token from listenbrainz.org/settings',
      );
    }
    try {
      final resp = await _dio.get<Map<String, dynamic>>(
        '$_apiBase/validate-token',
        options: Options(
          headers: {'Authorization': 'Token $clean'},
          receiveTimeout: const Duration(seconds: 8),
        ),
      );
      return parseValidateTokenResponse(resp.data ?? const {});
    } catch (e) {
      return ListenBrainzValidation(
        valid: false,
        message: 'Could not reach ListenBrainz: $e',
      );
    }
  }

  Future<void> submitListen(
    String token,
    Track track, {
    required bool playingNow,
    int? listenedAt,
  }) async {
    final clean = token.trim();
    if (!isPlausibleToken(clean) || track.title.trim().isEmpty) return;
    try {
      await _dio.post<dynamic>(
        '$_apiBase/submit-listens',
        data: buildSubmitListenPayload(
          track,
          playingNow: playingNow,
          listenedAt: listenedAt,
        ),
        options: Options(
          headers: {'Authorization': 'Token $clean'},
          receiveTimeout: const Duration(seconds: 8),
        ),
      );
    } catch (_) {
      // Scrobbling is best-effort and never blocks playback.
    }
  }

  Future<FriendsActivityFeed> fetchFriendsActivity({
    required String token,
    required String username,
  }) async {
    final cleanToken = token.trim();
    final cleanUser = username.trim();
    if (!isPlausibleToken(cleanToken) || cleanUser.isEmpty) {
      throw Exception('Connect your ListenBrainz token in Settings first');
    }
    final encUser = Uri.encodeComponent(cleanUser);

    final results = await Future.wait([
      _dio
          .get<Map<String, dynamic>>(
            '$_apiBase/user/$encUser/following',
            options: Options(
              headers: {'Authorization': 'Token $cleanToken'},
              receiveTimeout: const Duration(seconds: 8),
              validateStatus: (s) => s != null && s < 500,
            ),
          )
          .catchError((_) => Response<Map<String, dynamic>>(
                requestOptions: RequestOptions(),
                statusCode: 0,
              )),
      _dio.get<Map<String, dynamic>>(
        '$_apiBase/user/$encUser/feed/events/listens/following',
        queryParameters: const {'count': 40},
        options: Options(
          headers: {'Authorization': 'Token $cleanToken'},
          receiveTimeout: const Duration(seconds: 10),
          validateStatus: (s) => s != null && s < 500,
        ),
      ),
    ]);

    final followingResp = results[0];
    final feedResp = results[1];

    if (feedResp.statusCode == 401 || feedResp.statusCode == 403) {
      throw Exception('ListenBrainz token rejected — please re-verify in Settings');
    }

    final following = <String>[];
    if ((followingResp.statusCode ?? 0) >= 200 &&
        (followingResp.statusCode ?? 0) < 300) {
      final raw = followingResp.data?['following'];
      if (raw is List) {
        for (final f in raw) {
          if (f is String && f.trim().isNotEmpty) {
            following.add(f.trim());
          }
        }
      }
    }

    final feedItems = ((feedResp.statusCode ?? 0) >= 200 &&
            (feedResp.statusCode ?? 0) < 300)
        ? parseFollowingFeedResponse(feedResp.data ?? const {})
        : <FriendListenItem>[];

    // Probe live playing-now for up to 12 followed users in parallel
    final probeTargets = following.take(_maxPlayingNowProbes).toList();
    final playingNowResults = await Future.wait(
      probeTargets.map((friend) async {
        try {
          final enc = Uri.encodeComponent(friend);
          final r = await _dio.get<Map<String, dynamic>>(
            '$_apiBase/user/$enc/playing-now',
            options: Options(receiveTimeout: const Duration(seconds: 4)),
          );
          if ((r.statusCode ?? 0) >= 200 &&
              (r.statusCode ?? 0) < 300 &&
              r.data != null) {
            return parsePlayingNowResponse(friend, r.data!);
          }
        } catch (_) {}
        return null;
      }),
    );

    final liveKeys = <String>{};
    final merged = <FriendListenItem>[];
    for (final item in playingNowResults.whereType<FriendListenItem>()) {
      final key =
          '${item.username.toLowerCase()}::${item.artistName.toLowerCase()}::${item.trackName.toLowerCase()}';
      liveKeys.add(key);
      merged.add(item);
    }

    final recent = List<FriendListenItem>.from(feedItems)
      ..sort((a, b) => (b.listenedAt ?? 0).compareTo(a.listenedAt ?? 0));
    for (final item in recent) {
      final key =
          '${item.username.toLowerCase()}::${item.artistName.toLowerCase()}::${item.trackName.toLowerCase()}';
      if (!liveKeys.contains(key)) {
        merged.add(item);
      }
      if (merged.length >= _maxFeedItems) break;
    }

    return FriendsActivityFeed(
      username: cleanUser,
      followingCount: following.length,
      following: following,
      items: merged,
      fetchedAt: DateTime.now().millisecondsSinceEpoch ~/ 1000,
    );
  }
}
