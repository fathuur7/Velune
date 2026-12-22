import 'dart:typed_data';
import 'package:flutter_test/flutter_test.dart';
import 'package:image/image.dart' as img;
import 'package:sqflite_common_ffi/sqflite_ffi.dart';
import 'package:velune_mobile/core/models/music_models.dart';
import 'package:velune_mobile/core/theme/color_extractor.dart';
import 'package:velune_mobile/core/theme/velune_theme.dart';
import 'package:velune_mobile/services/auth_service.dart';
import 'package:velune_mobile/services/database_service.dart';
import 'package:velune_mobile/services/innertube_client.dart';
import 'package:velune_mobile/services/listenbrainz_service.dart';
import 'package:velune_mobile/services/lyrics_service.dart';
import 'package:velune_mobile/services/romanizer.dart';
import 'package:velune_mobile/services/sponsorblock_service.dart';

void main() {
  setUpAll(() {
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfi;
  });

  group('OfflineRomanizer', () {
    test('skips pure Latin lines', () {
      expect(OfflineRomanizer.romanizeLine('You make me feel like ELEVEN'), isNull);
      expect(OfflineRomanizer.romanizeLine('1, 2, 3, 4, 5'), isNull);
    });

    test('romanizes Korean Hangul with vowel liaison and mixed English', () {
      expect(OfflineRomanizer.romanizeLine('사랑해'), 'saranghae');
      expect(OfflineRomanizer.romanizeLine('잘 봐'), 'jal bwa');
      expect(
        OfflineRomanizer.romanizeLine('잘 봐 One, two, three'),
        'jal bwa One, two, three',
      );
      final liaison = OfflineRomanizer.romanizeLine('가만히 들여다보다');
      expect(liaison, isNotNull);
      expect(liaison, contains('gamanhi'));
      expect(liaison, contains('deuryeodaboda'));
    });

    test('romanizes Japanese Hiragana, Katakana, sokuon, and long vowel', () {
      expect(OfflineRomanizer.romanizeLine('ありがとう'), 'arigatou');
      expect(OfflineRomanizer.romanizeLine('しゃしん'), 'shashin');
      expect(OfflineRomanizer.romanizeLine('カップ'), 'kappu');
      expect(OfflineRomanizer.romanizeLine('パーティー'), 'paatii');
      expect(OfflineRomanizer.romanizeLine('まっちゃ'), 'matcha');
    });
  });

  group('LyricsService parsers', () {
    test('parses standard and enhanced LRC', () {
      const lrc = '''
[ti:Test Song]
[00:12.50]First line here
[00:16.200]<00:16.200>Hello <00:16.700>world
[00:20.00][01:00.00]Repeated chorus
''';
      final lines = LyricsService.parseLrc(lrc);
      expect(lines.length, 4);
      expect(lines[0].startMs, 12500);
      expect(lines[0].text, 'First line here');
      expect(lines[1].startMs, 16200);
      expect(lines[1].text, 'Hello world');
      expect(lines[1].words.length, 2);
      expect(lines[1].words[0].endMs, 16700);
      expect(lines[2].startMs, 20000);
      expect(lines[3].startMs, 60000);
    });

    test('parses BetterLyrics TTML with word timings', () {
      const ttml = '''<?xml version="1.0" encoding="utf-8"?>
<tt xmlns="http://www.w3.org/ns/ttml">
  <body>
    <div>
      <p begin="00:10.500" end="00:14.000">
        <span begin="00:10.500" end="00:11.200">Night </span>
        <span begin="00:11.200" end="00:12.500">lights</span>
      </p>
      <p begin="15.25s" end="18.0s">Simple line</p>
    </div>
  </body>
</tt>''';
      final lines = LyricsService.parseTtml(ttml);
      expect(lines.length, 2);
      expect(lines[0].startMs, 10500);
      expect(lines[0].endMs, 14000);
      expect(lines[0].text, 'Night lights');
      expect(lines[0].words.length, 2);
      expect(lines[1].startMs, 15250);
      expect(lines[1].text, 'Simple line');
    });

    test('cleans official video noise from song titles', () {
      expect(
        LyricsService.cleanSongTitle('Midnight City (Official Music Video)'),
        'Midnight City',
      );
      expect(
        LyricsService.cleanSongTitle('Nujabes - Feather [Official Audio]'),
        'Nujabes - Feather',
      );
    });
  });

  group('InnerTubeClient parsers & selectors', () {
    test('prefers AAC on iOS and Opus on Android', () {
      final formats = [
        {
          'url': 'https://cdn.example/opus.webm',
          'mimeType': 'audio/webm; codecs="opus"',
          'averageBitrate': 140000,
        },
        {
          'url': 'https://cdn.example/aac.m4a',
          'mimeType': 'audio/mp4; codecs="mp4a.40.2"',
          'averageBitrate': 128000,
        },
      ];

      final iosPick = InnerTubeClient.pickBestDirectAudioFormat(
        formats,
        preferAac: true,
      );
      expect(iosPick, isNotNull);
      expect(iosPick!.mimeType, 'audio/mp4');
      expect(iosPick.url, 'https://cdn.example/aac.m4a');

      final androidPick = InnerTubeClient.pickBestDirectAudioFormat(
        formats,
        preferAac: false,
      );
      expect(androidPick, isNotNull);
      expect(androidPick!.mimeType, 'audio/webm');
      expect(androidPick.url, 'https://cdn.example/opus.webm');
    });

    test('picks best 720p H.264 MP4 video stream over AV1/VP9', () {
      final formats = [
        {
          'url': 'https://cdn.example/1080av1.mp4',
          'mimeType': 'video/mp4; codecs="av01.0.08M.08"',
          'width': 1920,
          'height': 1080,
          'averageBitrate': 2200000,
        },
        {
          'url': 'https://cdn.example/720vp9.webm',
          'mimeType': 'video/webm; codecs="vp9"',
          'width': 1280,
          'height': 720,
          'averageBitrate': 1500000,
        },
        {
          'url': 'https://cdn.example/720h264.mp4',
          'mimeType': 'video/mp4; codecs="avc1.64001f"',
          'width': 1280,
          'height': 720,
          'fps': 30,
          'averageBitrate': 1200000,
        },
      ];

      final best = InnerTubeClient.pickBestDirectVideoFormat(
        formats,
        maxHeight: 720,
        durationSeconds: 180,
      );
      expect(best, isNotNull);
      expect(best!.url, 'https://cdn.example/720h264.mp4');
      expect(best.height, 720);
    });

    test('parses MRLIR track, durations, thumbnails, and MV counterpart', () {
      expect(InnerTubeClient.parseDurationStr('3:45'), 225);
      expect(InnerTubeClient.parseDurationStr('1:02:10'), 3730);
      expect(InnerTubeClient.parseDurationStr('3:75'), isNull);
      expect(
        InnerTubeClient.upscaleThumbnailUrl(
          'https://lh3.googleusercontent.com/abc=w60-h60-l90-rj',
        ),
        'https://lh3.googleusercontent.com/abc=w544-h544-l90-rj',
      );

      final mrlir = <String, dynamic>{
        'playlistItemData': {'videoId': 'abc123XYZ00'},
        'flexColumns': [
          {
            'musicResponsiveListItemFlexColumnRenderer': {
              'text': {
                'runs': [
                  {'text': 'Midnight City'},
                ],
              },
            },
          },
          {
            'musicResponsiveListItemFlexColumnRenderer': {
              'text': {
                'runs': [
                  {
                    'text': 'M83',
                    'navigationEndpoint': {
                      'browseEndpoint': {
                        'browseId': 'UC12345',
                        'browseEndpointContextSupportedConfigs': {
                          'browseEndpointContextMusicConfig': {
                            'pageType': 'MUSIC_PAGE_TYPE_ARTIST',
                          },
                        },
                      },
                    },
                  },
                  {'text': ' • '},
                  {'text': '4:03'},
                ],
              },
            },
          },
        ],
        'thumbnail': {
          'musicThumbnailRenderer': {
            'thumbnail': {
              'thumbnails': [
                {
                  'url': 'https://lh3.googleusercontent.com/cov=w120-h120-l90-rj',
                  'width': 120,
                },
              ],
            },
          },
        },
      };

      final track = InnerTubeClient.parseTrackFromMrlir(mrlir);
      expect(track, isNotNull);
      expect(track!.videoId, 'abc123XYZ00');
      expect(track.title, 'Midnight City');
      expect(track.artists.first.name, 'M83');
      expect(track.durationSeconds, 243);
      expect(track.thumbnail.endsWith('=w544-h544-l90-rj'), isTrue);
    });
  });

  group('Auth SAPISIDHASH', () {
    test('normalizes cookies, extracts SAPISID, and builds valid SAPISIDHASH', () {
      const raw =
          'Cookie: HSID=abc; __Secure-3PAPISID=tok3p/xyz; SAPISID=tokMain/123\nSID=def';
      final norm = normalizeCookieHeader(raw);
      expect(norm.toLowerCase().startsWith('cookie:'), isFalse);
      expect(extractSapisid(norm), 'tokMain/123');
      expect(
        extractSapisid('SID=def; __Secure-3PAPISID=fallback3p/99'),
        'fallback3p/99',
      );
      expect(extractSapisid('SID=def; HSID=abc'), isNull);

      final hdr = buildSapisidHash(
        'test_sapisid',
        'https://music.youtube.com',
        unixTs: 1700000000,
      );
      expect(hdr.startsWith('SAPISIDHASH 1700000000_'), isTrue);
      expect(hdr.split('_').last.length, 40);
    });
  });

  group('SponsorBlock & ListenBrainz', () {
    test('filters and merges overlapping SponsorBlock segments', () {
      const body = '''[
        {"segment": [165.0, 192.5], "category": "music_offtopic", "UUID": "u3"},
        {"segment": [0.0, 14.2], "category": "music_offtopic", "UUID": "u1"},
        {"segment": [14.0, 18.8], "category": "music_offtopic", "UUID": "u2"},
        {"segment": [30.0, 30.2], "category": "music_offtopic", "UUID": "short"},
        {"segment": [-2.0, 5.0], "category": "music_offtopic", "UUID": "neg"}
      ]''';
      final segs = SponsorBlockService.parseAndNormalizeSegments(body);
      expect(segs.length, 2);
      expect(segs[0].startSec, closeTo(0.0, 1e-6));
      expect(segs[0].endSec, closeTo(18.8, 1e-6));
      expect(segs[1].startSec, closeTo(165.0, 1e-6));
      expect(segs[1].endSec, closeTo(192.5, 1e-6));
    });

    test('builds valid ListenBrainz playing_now and single scrobble payloads', () {
      const t = Track(
        videoId: '0EK_M2taRIM',
        title: 'ELEVEN',
        artists: [ArtistRef(name: 'IVE')],
        album: AlbumRef(name: 'ELEVEN'),
        durationSeconds: 179,
        thumbnail: 'https://lh3.googleusercontent.com/sample',
      );
      final now = ListenBrainzService.buildSubmitListenPayload(
        t,
        playingNow: true,
      );
      expect(now['listen_type'], 'playing_now');
      expect(
        (now['payload'] as List).first['track_metadata']['artist_name'],
        'IVE',
      );

      final single = ListenBrainzService.buildSubmitListenPayload(
        t,
        playingNow: false,
        listenedAt: 1734000000,
      );
      expect(single['listen_type'], 'single');
      expect((single['payload'] as List).first['listened_at'], 1734000000);
    });
  });

  group('SQLite DatabaseService', () {
    test('persists likes, playlists, history, stats, settings, and queue', () async {
      final db = DatabaseService(customPath: inMemoryDatabasePath);
      const t1 = Track(
        videoId: 'track0000001',
        title: 'ELEVEN',
        artists: [ArtistRef(name: 'IVE', browseId: 'UCive')],
        album: AlbumRef(name: 'ELEVEN', browseId: 'MPRE1'),
        durationSeconds: 179,
        thumbnail: 'https://example.com/1.jpg',
      );
      const t2 = Track(
        videoId: 'track0000002',
        title: 'Hype Boy',
        artists: [ArtistRef(name: 'NewJeans', browseId: 'UCnj')],
        durationSeconds: 180,
        thumbnail: 'https://example.com/2.jpg',
      );

      expect(await db.toggleLike(t1), isTrue);
      expect((await db.getLikedIds()).contains(t1.videoId), isTrue);

      final pl = await db.createPlaylist('Late Night');
      await db.addTrackToPlaylist(pl.id, t1);
      await db.addTrackToPlaylist(pl.id, t2);
      await db.reorderPlaylistTrack(pl.id, 1, 0);
      final detail = await db.getPlaylistDetail(pl.id);
      expect(detail, isNotNull);
      expect(detail!.tracks.first.videoId, t2.videoId);

      await db.recordPlay(t1);
      await db.recordPlay(t1);
      await db.recordPlay(t2);
      final stats = await db.getListeningStats();
      expect(stats.totalPlays, 3);
      expect(stats.uniqueTracks, 2);
      expect(stats.topTracks.first.track.videoId, t1.videoId);
      expect(stats.topArtists.first.artistName, 'IVE');

      const customSettings = AppSettings(
        eqEnabled: true,
        eqPreset: 'Bass Boost',
        videoQuality: 1080,
        lyricsOffsetMs: -200,
      );
      await db.saveSettings(customSettings);
      final loaded = await db.loadSettings();
      expect(loaded.eqEnabled, isTrue);
      expect(loaded.eqPreset, 'Bass Boost');
      expect(loaded.videoQuality, 1080);
      expect(loaded.lyricsOffsetMs, -200);

      await db.saveQueue(
        const PersistedQueue(
          tracks: [t1, t2],
          currentIndex: 1,
          positionSeconds: 42.5,
          shuffle: true,
          repeat: RepeatMode.all,
        ),
      );
      final q = await db.loadSavedQueue();
      expect(q, isNotNull);
      expect(q!.currentIndex, 1);
      expect(q.shuffle, isTrue);
      expect(q.repeat, RepeatMode.all);

      await db.close();
    });
  });

  group('ColorExtractor', () {
    test('extracts non-default cohesive tonal palette from rose artwork', () {
      final image = img.Image(width: 32, height: 32);
      img.fill(image, color: img.ColorRgba8(220, 90, 120, 255));
      final png = Uint8List.fromList(img.encodePng(image));
      final palette = extractTonalPaletteFromBytes(png);
      expect(palette, isNot(equals(TonalPalette.defaultPalette)));
    });
  });
}
