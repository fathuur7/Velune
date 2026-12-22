import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../services/audio_handler.dart';
import '../services/auth_service.dart';
import '../services/cache_service.dart';
import '../services/database_service.dart';
import '../services/innertube_client.dart';
import '../services/listenbrainz_service.dart';
import '../services/lyrics_service.dart';
import '../services/sponsorblock_service.dart';

final dioProvider = Provider<Dio>((ref) {
  return Dio(
    BaseOptions(
      connectTimeout: const Duration(seconds: 12),
      receiveTimeout: const Duration(seconds: 15),
    ),
  );
});

final databaseProvider = Provider<DatabaseService>((ref) {
  final db = DatabaseService();
  ref.onDispose(db.close);
  return db;
});

final authStorageProvider = Provider<AuthStorageService>((ref) {
  return AuthStorageService();
});

final innerTubeProvider = Provider<InnerTubeClient>((ref) {
  return InnerTubeClient(dio: ref.watch(dioProvider));
});

final lyricsServiceProvider = Provider<LyricsService>((ref) {
  return LyricsService(
    dio: ref.watch(dioProvider),
    innertube: ref.watch(innerTubeProvider),
    db: ref.watch(databaseProvider),
  );
});

final sponsorBlockProvider = Provider<SponsorBlockService>((ref) {
  return SponsorBlockService(
    dio: ref.watch(dioProvider),
    db: ref.watch(databaseProvider),
  );
});

final listenBrainzProvider = Provider<ListenBrainzService>((ref) {
  return ListenBrainzService(dio: ref.watch(dioProvider));
});

final cacheServiceProvider = Provider<CacheService>((ref) {
  return CacheService(
    dio: ref.watch(dioProvider),
    db: ref.watch(databaseProvider),
    innertube: ref.watch(innerTubeProvider),
  );
});

/// Overridden in `main.dart` with the initialized [VeluneAudioHandler].
final audioHandlerProvider = Provider<VeluneAudioHandler>((ref) {
  throw UnimplementedError('audioHandlerProvider must be overridden in main()');
});
