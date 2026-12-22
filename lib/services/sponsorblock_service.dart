import 'dart:convert';
import 'package:dio/dio.dart';
import '../core/models/music_models.dart';
import '../core/utils/formatters.dart';
import 'database_service.dart';

class SponsorBlockService {
  static const String _apiUrl = 'https://sponsor.ajay.app/api/skipSegments';
  static const int _cacheTtlSecs = 7 * 24 * 3600;

  final Dio _dio;
  final DatabaseService _db;

  SponsorBlockService({required Dio dio, required DatabaseService db})
      : _dio = dio,
        _db = db;

  /// Parses, validates, sorts, and merges overlapping SponsorBlock skip segments.
  static List<SponsorSegment> parseAndNormalizeSegments(String body) {
    dynamic decoded;
    try {
      decoded = jsonDecode(body);
    } catch (_) {
      return const [];
    }
    if (decoded is! List) return const [];

    final clean = <SponsorSegment>[];
    for (final item in decoded) {
      if (item is! Map<String, dynamic>) continue;
      final seg = item['segment'];
      if (seg is! List || seg.length < 2) continue;
      final start = (seg[0] as num?)?.toDouble();
      final end = (seg[1] as num?)?.toDouble();
      if (start == null ||
          end == null ||
          !start.isFinite ||
          !end.isFinite ||
          start < 0.0 ||
          end <= start + 0.5) {
        continue;
      }
      final cat = (item['category'] as String?)?.trim() ?? '';
      clean.add(
        SponsorSegment(
          startSec: start,
          endSec: end,
          category: cat.isEmpty ? 'music_offtopic' : cat,
          uuid: (item['UUID'] as String?) ?? '',
        ),
      );
    }

    clean.sort((a, b) => a.startSec.compareTo(b.startSec));

    // Merge overlapping or adjacent intervals (< 0.4s gap)
    final merged = <SponsorSegment>[];
    for (final seg in clean) {
      if (merged.isNotEmpty) {
        final last = merged.last;
        if (seg.startSec <= last.endSec + 0.4) {
          if (seg.endSec > last.endSec) {
            merged[merged.length - 1] = SponsorSegment(
              startSec: last.startSec,
              endSec: seg.endSec,
              category: last.category,
              uuid: last.uuid,
            );
          }
          continue;
        }
      }
      merged.add(seg);
    }
    return merged;
  }

  Future<List<SponsorSegment>> getSponsorSegments(String videoId) async {
    final vid = videoId.trim();
    if (!isValidVideoId(vid)) return const [];

    final cached = await _db.getCachedSponsorSegments(vid, _cacheTtlSecs);
    if (cached != null) return cached;

    try {
      final resp = await _dio.get<String>(
        _apiUrl,
        queryParameters: {
          'videoID': vid,
          'categories': '["music_offtopic"]',
        },
        options: Options(
          responseType: ResponseType.plain,
          receiveTimeout: const Duration(seconds: 6),
          sendTimeout: const Duration(seconds: 6),
          headers: const {'User-Agent': 'VeluneMobile/0.1'},
          validateStatus: (code) => code != null && code < 500,
        ),
      );

      final code = resp.statusCode ?? 0;
      if (code == 404) {
        await _db.putCachedSponsorSegments(vid, const []);
        return const [];
      }
      if (code >= 200 && code < 300) {
        final segments = parseAndNormalizeSegments(resp.data ?? '');
        await _db.putCachedSponsorSegments(vid, segments);
        return segments;
      }
      return const [];
    } catch (_) {
      return const [];
    }
  }
}
