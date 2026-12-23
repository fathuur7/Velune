import 'dart:convert';
import 'dart:math' as math;
import 'package:dio/dio.dart';
import 'package:xml/xml.dart';
import '../core/models/music_models.dart';
import 'database_service.dart';
import 'innertube_client.dart';
import 'romanizer.dart';

class _LrcLibCandidate {
  final String trackName;
  final String artistName;
  final double? duration; // Nullable so `"duration": null` never breaks JSON parsing
  final bool instrumental;
  final String? syncedLyrics;
  final String? plainLyrics;

  const _LrcLibCandidate({
    required this.trackName,
    required this.artistName,
    this.duration,
    required this.instrumental,
    this.syncedLyrics,
    this.plainLyrics,
  });

  factory _LrcLibCandidate.fromJson(Map<String, dynamic> json) {
    return _LrcLibCandidate(
      trackName: (json['trackName'] as String?) ?? '',
      artistName: (json['artistName'] as String?) ?? '',
      duration: (json['duration'] as num?)?.toDouble(),
      instrumental: json['instrumental'] == true,
      syncedLyrics: json['syncedLyrics'] as String?,
      plainLyrics: json['plainLyrics'] as String?,
    );
  }
}

/// Multi-provider synced lyrics engine (BetterLyrics TTML word-level, LRCLIB LRC/Enhanced LRC,
/// YouTube Music fallback) with offline Hangul/Kana romanization and anti-poisoning cache logic.
class LyricsService {
  static const String _betterLyricsUrl =
      'https://lyrics-api.boidu.dev/getLyrics';
  static const String _lrclibSearchUrl = 'https://lrclib.net/api/search';
  static const int _unsyncedCacheTtlSecs = 6 * 3600; // Re-probe synced lyrics after 6h

  final Dio _dio;
  final InnerTubeClient _innertube;
  final DatabaseService _db;

  LyricsService({
    required Dio dio,
    required InnerTubeClient innertube,
    required DatabaseService db,
  })  : _dio = dio,
        _innertube = innertube,
        _db = db;

  Future<LyricsData> getLyrics({
    required String videoId,
    required String title,
    required String artist,
    String? album,
    int? durationSeconds,
    String preferredProvider = 'auto',
    String? lyricsBrowseId,
    bool forceRefresh = false,
  }) async {
    final cacheKey = preferredProvider.isEmpty ? 'auto' : preferredProvider;

    if (!forceRefresh) {
      final cached = await _db.getCachedLyrics(
        videoId,
        cacheKey,
        unsyncedTtlSecs: _unsyncedCacheTtlSecs,
      );
      if (cached != null) {
        return OfflineRomanizer.annotateLyrics(cached);
      }
    }

    final order = switch (cacheKey) {
      'betterlyrics' => const ['betterlyrics', 'lrclib', 'ytmusic'],
      'lrclib' => const ['lrclib', 'betterlyrics', 'ytmusic'],
      'ytmusic' => const ['ytmusic', 'lrclib', 'betterlyrics'],
      _ => const ['betterlyrics', 'lrclib', 'ytmusic'],
    };

    LyricsData? plainFallback;

    for (final provider in order) {
      final candidate = switch (provider) {
        'betterlyrics' => await _fetchBetterLyrics(
            title: title,
            artist: artist,
            album: album,
            durationSeconds: durationSeconds,
          ),
        'lrclib' => await _fetchLrcLib(
            title: title,
            artist: artist,
            album: album,
            durationSeconds: durationSeconds,
          ),
        'ytmusic' => await _fetchYtMusicLyrics(
            videoId: videoId,
            lyricsBrowseId: lyricsBrowseId,
          ),
        _ => null,
      };

      if (candidate != null) {
        final annotated = OfflineRomanizer.annotateLyrics(candidate);
        if (cacheKey == provider || annotated.synced || annotated.instrumental) {
          await _db.saveCachedLyrics(videoId, cacheKey, annotated);
          return annotated;
        }
        plainFallback ??= annotated;
      }
    }

    if (plainFallback != null) {
      await _db.saveCachedLyrics(videoId, cacheKey, plainFallback);
      return plainFallback;
    }

    return LyricsData.empty;
  }

  Future<LyricsData?> _fetchBetterLyrics({
    required String title,
    required String artist,
    String? album,
    int? durationSeconds,
  }) async {
    final cleanTitle = cleanSongTitle(title);
    final strippedTitle = _stripAllParentheticals(cleanTitle);
    final cleanArtist = artist.trim();
    if (cleanTitle.isEmpty || cleanArtist.isEmpty) return null;

    // Try with album + duration first (matches cached BetterLyrics entries without API key),
    // then without duration/album, and finally with parentheticals stripped (e.g. "(LIZ Solo)").
    final attempts = <Map<String, String>>[
      {
        's': cleanTitle,
        'a': cleanArtist,
        if (album != null && album.trim().isNotEmpty) 'al': album.trim(),
        if (durationSeconds != null && durationSeconds > 0)
          'd': durationSeconds.toString(),
      },
      if (strippedTitle.isNotEmpty && strippedTitle != cleanTitle)
        {
          's': strippedTitle,
          'a': cleanArtist,
          if (album != null && album.trim().isNotEmpty) 'al': album.trim(),
          if (durationSeconds != null && durationSeconds > 0)
            'd': durationSeconds.toString(),
        },
      if ((durationSeconds != null && durationSeconds > 0) ||
          (album != null && album.trim().isNotEmpty))
        {
          's': cleanTitle,
          'a': cleanArtist,
        },
    ];

    for (final params in attempts) {
      try {
        final resp = await _dio.get<String>(
          _betterLyricsUrl,
          queryParameters: params,
          options: Options(
            responseType: ResponseType.plain,
            receiveTimeout: const Duration(seconds: 8),
            validateStatus: (s) => s != null && s < 500,
          ),
        );
        if ((resp.statusCode ?? 0) < 200 ||
            (resp.statusCode ?? 0) >= 300 ||
            resp.data == null ||
            resp.data!.trim().isEmpty) {
          continue;
        }
        final decoded = jsonDecode(resp.data!);
        if (decoded is! Map<String, dynamic>) continue;
        final ttml = (decoded['ttml'] as String?) ?? '';
        if (ttml.trim().isEmpty) continue;
        final lines = parseTtml(ttml);
        if (lines.isEmpty) continue;

        return LyricsData(
          provider: 'BetterLyrics',
          synced: true,
          instrumental: false,
          lines: lines,
          plain: lines.map((l) => l.text).join('\n'),
        );
      } catch (_) {
        continue;
      }
    }
    return null;
  }

  Future<LyricsData?> _fetchLrcLib({
    required String title,
    required String artist,
    String? album,
    int? durationSeconds,
  }) async {
    final cleanTitle = cleanSongTitle(title);
    final strippedTitle = _stripAllParentheticals(cleanTitle);
    final cleanArtist = artist.trim();
    if (cleanTitle.isEmpty) return null;

    Future<List<_LrcLibCandidate>> queryLrcLib(Map<String, String> params) async {
      try {
        final resp = await _dio.get<String>(
          _lrclibSearchUrl,
          queryParameters: params,
          options: Options(
            responseType: ResponseType.plain,
            headers: const {'User-Agent': 'OndaMobile/0.1.0'},
            receiveTimeout: const Duration(seconds: 8),
            validateStatus: (s) => s != null && s < 500,
          ),
        );
        if ((resp.statusCode ?? 0) < 200 ||
            (resp.statusCode ?? 0) >= 300 ||
            resp.data == null ||
            resp.data!.trim().isEmpty) {
          return const [];
        }
        final decoded = jsonDecode(resp.data!);
        if (decoded is! List) return const [];
        return decoded
            .whereType<Map<String, dynamic>>()
            .map(_LrcLibCandidate.fromJson)
            .toList();
      } catch (_) {
        return const [];
      }
    }

    var tracks = await queryLrcLib({
      'track_name': cleanTitle,
      if (cleanArtist.isNotEmpty) 'artist_name': cleanArtist,
      if (album != null && album.trim().isNotEmpty) 'album_name': album.trim(),
    });

    if (tracks.isEmpty && album != null && album.trim().isNotEmpty) {
      tracks = await queryLrcLib({
        'track_name': cleanTitle,
        if (cleanArtist.isNotEmpty) 'artist_name': cleanArtist,
      });
    }

    if (tracks.isEmpty && strippedTitle.isNotEmpty && strippedTitle != cleanTitle) {
      tracks = await queryLrcLib({
        'track_name': strippedTitle,
        if (cleanArtist.isNotEmpty) 'artist_name': cleanArtist,
      });
    }

    if (tracks.isEmpty && cleanArtist.isNotEmpty) {
      tracks = await queryLrcLib({'q': '$cleanTitle $cleanArtist'});
    }

    if (tracks.isEmpty) return null;

    tracks.sort((a, b) {
      final sa = _scoreLrcLibCandidate(a, cleanTitle, cleanArtist, durationSeconds);
      final sb = _scoreLrcLibCandidate(b, cleanTitle, cleanArtist, durationSeconds);
      return sb.compareTo(sa);
    });

    final best = tracks.first;
    final hasSynced =
        best.syncedLyrics != null && best.syncedLyrics!.trim().isNotEmpty;
    final hasPlain =
        best.plainLyrics != null && best.plainLyrics!.trim().isNotEmpty;

    if (best.instrumental && !hasSynced && !hasPlain) {
      return const LyricsData(
        provider: 'LRCLIB',
        synced: false,
        instrumental: true,
        lines: [],
        plain: 'Instrumental',
      );
    }

    if (hasSynced) {
      final lines = parseLrc(best.syncedLyrics!);
      if (lines.isNotEmpty) {
        return LyricsData(
          provider: 'LRCLIB',
          synced: true,
          instrumental: false,
          lines: lines,
          plain: best.plainLyrics,
        );
      }
    }

    if (hasPlain) {
      return LyricsData(
        provider: 'LRCLIB',
        synced: false,
        instrumental: false,
        lines: const [],
        plain: best.plainLyrics,
      );
    }

    return null;
  }

  Future<LyricsData?> _fetchYtMusicLyrics({
    required String videoId,
    String? lyricsBrowseId,
  }) async {
    try {
      var bid = lyricsBrowseId;
      if (bid == null || bid.isEmpty) {
        final up = await _innertube.getUpNext(videoId);
        bid = up.lyricsBrowseId;
      }
      if (bid == null || bid.isEmpty) return null;
      final text = await _innertube.getYtLyrics(bid);
      if (text == null || text.trim().isEmpty) return null;
      return LyricsData(
        provider: 'YouTube Music',
        synced: false,
        instrumental: false,
        lines: const [],
        plain: text,
      );
    } catch (_) {
      return null;
    }
  }

  // --- Pure Static Helpers & Parsers (Unit-Testable) ---

  static double _scoreLrcLibCandidate(
    _LrcLibCandidate cand,
    String title,
    String artist,
    int? durationSeconds,
  ) {
    var score = 0.0;
    if (cand.syncedLyrics != null && cand.syncedLyrics!.trim().isNotEmpty) {
      score += 3.0;
    } else if (cand.plainLyrics != null && cand.plainLyrics!.trim().isNotEmpty) {
      score += 1.0;
    }

    if (durationSeconds != null && cand.duration != null) {
      final delta = (cand.duration! - durationSeconds).abs();
      if (delta <= 2.0) {
        score += 2.5;
      } else if (delta <= 5.0) {
        score += 1.5;
      } else if (delta <= 10.0) {
        score += 0.5;
      } else {
        score -= math.min(3.0, delta / 30.0);
      }
    }

    score += _tokenSimilarity(title, cand.trackName) * 2.0;
    if (artist.isNotEmpty) {
      score += _tokenSimilarity(artist, cand.artistName) * 1.5;
    }
    return score;
  }

  static double _tokenSimilarity(String a, String b) {
    List<String> norm(String s) => s
        .toLowerCase()
        .split(RegExp(r'[^a-z0-9\u00C0-\uFFFF]+'))
        .where((w) => w.isNotEmpty)
        .toList();
    final ta = norm(a);
    final tb = norm(b);
    if (ta.isEmpty || tb.isEmpty) return 0.0;
    final setB = tb.toSet();
    final matches = ta.where(setB.contains).length;
    return (2.0 * matches) / (ta.length + tb.length);
  }

  static final RegExp _reNoiseParens = RegExp(
    r'\s*[\(\[](official\s+(music\s+)?video|official\s+audio|lyrics?|visualizer|hd|4k|audio|m/?v)[\)\]]',
    caseSensitive: false,
  );

  static String cleanSongTitle(String title) {
    return title.replaceAll(_reNoiseParens, '').trim();
  }

  static String _stripAllParentheticals(String title) {
    return title
        .replaceAll(RegExp(r'\s*[\(\[][^\)\]]*[\)\]]'), '')
        .replaceAll(RegExp(r'\s+'), ' ')
        .trim();
  }

  static final RegExp _reLineTag =
      RegExp(r'\[(\d{1,3}):(\d{2})(?:[\.:](\d{1,3}))?\]');
  static final RegExp _reWordTag =
      RegExp(r'<(\d{1,3}):(\d{2})(?:[\.:](\d{1,3}))?>([^<]*)');

  /// Parses standard LRC (`[mm:ss.xx] Line`) and Enhanced LRC (`[mm:ss.xx] <mm:ss.xx>Word`).
  static List<LyricLine> parseLrc(String lrc) {
    final lines = <LyricLine>[];

    for (final rawLine in lrc.split(RegExp(r'\r?\n'))) {
      final trimmed = rawLine.trim();
      if (trimmed.isEmpty) continue;

      final timestamps = <int>[];
      var lastTagEnd = 0;

      for (final m in _reLineTag.allMatches(trimmed)) {
        if (m.start != lastTagEnd &&
            trimmed.substring(lastTagEnd, m.start).trim().isNotEmpty) {
          break;
        }
        final ms = _parseMmSsFrac(m.group(1)!, m.group(2)!, m.group(3));
        if (ms != null) {
          timestamps.add(ms);
          lastTagEnd = m.end;
        }
      }

      if (timestamps.isEmpty) continue;

      final body = trimmed.substring(lastTagEnd).trim();
      final words = <LyricWord>[];
      String cleanText;

      if (body.contains('<') && _reWordTag.hasMatch(body)) {
        final joined = StringBuffer();
        final matches = _reWordTag.allMatches(body).toList();
        for (var idx = 0; idx < matches.length; idx++) {
          final m = matches[idx];
          final startMs =
              _parseMmSsFrac(m.group(1)!, m.group(2)!, m.group(3)) ?? 0;
          final seg = m.group(4) ?? '';
          final nextStart = idx + 1 < matches.length
              ? _parseMmSsFrac(
                  matches[idx + 1].group(1)!,
                  matches[idx + 1].group(2)!,
                  matches[idx + 1].group(3),
                )
              : null;
          final endMs = math.max(startMs + 50, nextStart ?? (startMs + 600));
          joined.write(seg);
          if (seg.trim().isNotEmpty) {
            words.add(LyricWord(startMs: startMs, endMs: endMs, text: seg));
          }
        }
        cleanText = joined.toString().trim();
      } else {
        cleanText = body;
      }

      for (final ts in timestamps) {
        lines.add(
          LyricLine(
            startMs: ts,
            endMs: null,
            text: cleanText,
            words: List<LyricWord>.from(words),
          ),
        );
      }
    }

    lines.sort((a, b) => a.startMs.compareTo(b.startMs));

    return List<LyricLine>.generate(lines.length, (i) {
      final cur = lines[i];
      if (cur.endMs != null) return cur;
      final endMs =
          i + 1 < lines.length ? lines[i + 1].startMs : cur.startMs + 5000;
      return cur.copyWith(endMs: endMs);
    });
  }

  /// Parses BetterLyrics TTML (`<p begin="..." end="...">` with optional word `<span>`).
  static List<LyricLine> parseTtml(String xmlStr) {
    XmlDocument doc;
    try {
      doc = XmlDocument.parse(xmlStr);
    } catch (_) {
      return const [];
    }

    final lines = <LyricLine>[];

    for (final p in doc.descendants.whereType<XmlElement>()) {
      if (p.localName != 'p') continue;
      final pBegin = _attrTime(p, 'begin');
      final pEnd = _attrTime(p, 'end');

      final words = <LyricWord>[];
      final textBuf = StringBuffer();

      for (final node in p.children) {
        if (node is XmlElement && node.localName == 'span') {
          final sb = _attrTime(node, 'begin');
          final se = _attrTime(node, 'end');
          final txt = node.innerText;
          if (sb != null && txt.isNotEmpty) {
            textBuf.write(txt);
            words.add(
              LyricWord(
                startMs: sb,
                endMs: math.max(sb + 50, se ?? (sb + 400)),
                text: txt,
              ),
            );
          } else if (txt.isNotEmpty) {
            textBuf.write(txt);
          }
        } else if (node is XmlText) {
          final txt = node.value;
          textBuf.write(txt);
          if (words.isNotEmpty && txt.isNotEmpty) {
            final last = words.last;
            if (txt.trim().isEmpty) {
              if (!last.text.endsWith(' ')) {
                words[words.length - 1] = LyricWord(
                  startMs: last.startMs,
                  endMs: last.endMs,
                  text: '${last.text} ',
                );
              }
            } else {
              words[words.length - 1] = LyricWord(
                startMs: last.startMs,
                endMs: last.endMs,
                text: '${last.text}$txt',
              );
            }
          }
        }
      }

      final cleanText =
          textBuf.toString().trim().replaceAll(RegExp(r'\s+'), ' ');
      if (words.isNotEmpty) {
        final last = words.last;
        words[words.length - 1] = LyricWord(
          startMs: last.startMs,
          endMs: last.endMs,
          text: last.text.trimRight(),
        );
      }

      if (cleanText.isNotEmpty) {
        final startMs =
            pBegin ?? (words.isNotEmpty ? words.first.startMs : 0);
        final endMs = pEnd ?? (words.isNotEmpty ? words.last.endMs : null);
        lines.add(
          LyricLine(
            startMs: startMs,
            endMs: endMs,
            text: cleanText,
            words: words,
          ),
        );
      }
    }

    lines.sort((a, b) => a.startMs.compareTo(b.startMs));
    return List<LyricLine>.generate(lines.length, (i) {
      final cur = lines[i];
      if (cur.endMs != null) return cur;
      final endMs =
          i + 1 < lines.length ? lines[i + 1].startMs : cur.startMs + 4000;
      return cur.copyWith(endMs: endMs);
    });
  }

  static int? _attrTime(XmlElement el, String localName) {
    for (final a in el.attributes) {
      if (a.localName == localName) {
        return parseTtmlTime(a.value);
      }
    }
    return null;
  }

  static int? _parseMmSsFrac(String mStr, String sStr, String? fracStr) {
    final mins = int.tryParse(mStr);
    final secs = int.tryParse(sStr);
    if (mins == null || secs == null) return null;
    var ms = 0;
    if (fracStr != null && fracStr.isNotEmpty) {
      if (fracStr.length == 1) {
        ms = (int.tryParse(fracStr) ?? 0) * 100;
      } else if (fracStr.length == 2) {
        ms = (int.tryParse(fracStr) ?? 0) * 10;
      } else {
        ms = int.tryParse(fracStr.substring(0, 3)) ?? 0;
      }
    }
    return (mins * 60 + secs) * 1000 + ms;
  }

  static int? parseTtmlTime(String raw) {
    final s = raw.trim();
    if (s.endsWith('ms')) {
      final v = double.tryParse(s.substring(0, s.length - 2));
      return v?.round();
    }
    if (s.endsWith('s')) {
      final v = double.tryParse(s.substring(0, s.length - 1));
      return v != null ? (v * 1000.0).round() : null;
    }
    final parts = s.split(':');
    if (parts.length == 1) {
      final v = double.tryParse(parts[0]);
      return v != null ? (v * 1000.0).round() : null;
    } else if (parts.length == 2) {
      final m = double.tryParse(parts[0]);
      final sc = double.tryParse(parts[1]);
      if (m == null || sc == null) return null;
      return ((m * 60.0 + sc) * 1000.0).round();
    } else if (parts.length == 3) {
      final h = double.tryParse(parts[0]);
      final m = double.tryParse(parts[1]);
      final sc = double.tryParse(parts[2]);
      if (h == null || m == null || sc == null) return null;
      return ((h * 3600.0 + m * 60.0 + sc) * 1000.0).round();
    }
    return null;
  }
}
