import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';
import 'package:velune_mobile/core/models/music_models.dart';
import 'package:velune_mobile/core/theme/velune_theme.dart';
import 'package:velune_mobile/providers/player_provider.dart';
import 'package:velune_mobile/providers/service_providers.dart';
import 'package:velune_mobile/services/database_service.dart';
import 'package:velune_mobile/ui/screens/fullscreen_mv_screen.dart';
import 'package:velune_mobile/ui/widgets/onda_mark.dart';
import 'package:velune_mobile/ui/widgets/velune_pill_chip.dart';

class _FakePlayerController extends StateNotifier<PlaybackUiState>
    implements PlayerController {
  _FakePlayerController(super.initial);

  int seekCount = 0;
  int qualityChanges = 0;

  @override
  Future<void> togglePlayPause() async {
    state = state.copyWith(isPlaying: !state.isPlaying);
  }

  @override
  Future<void> seek(Duration pos) async {
    seekCount++;
    state = state.copyWith(position: pos);
  }

  @override
  Future<void> setVideoQuality(int quality) async {
    qualityChanges++;
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

void main() {
  setUpAll(() {
    sqfliteFfiInit();
    databaseFactory = databaseFactoryFfi;
    GoogleFonts.config.allowRuntimeFetching = false;
  });

  testWidgets(
    'FullscreenMvScreen locks landscape immersive mode, toggles Fit/Fill, and restores portrait on exit',
    (tester) async {
      final chromeCalls = <MethodCall>[];
      tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
        SystemChannels.platform,
        (call) async {
          chromeCalls.add(call);
          return null;
        },
      );
      addTearDown(() {
        tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
          SystemChannels.platform,
          null,
        );
      });

      final db = DatabaseService(customPath: inMemoryDatabasePath);
      addTearDown(db.close);

      const track = Track(
        videoId: '0EK_M2taRIM',
        title: 'ELEVEN',
        artists: [ArtistRef(name: 'IVE')],
        durationSeconds: 179,
        thumbnail: '',
      );
      final fakePlayer = _FakePlayerController(
        const PlaybackUiState(
          queue: [track],
          currentIndex: 0,
          isPlaying: true,
          position: Duration(seconds: 24),
          duration: Duration(seconds: 179),
          mvMode: true,
          mvInfo: ResolvedVideoInfo(
            videoId: 'mv_eleven',
            trackVideoId: '0EK_M2taRIM',
            streamUrl: 'https://example.com/mv.mp4',
            mimeType: 'video/mp4',
            width: 1280,
            height: 720,
            fps: 30,
            source: 'innertube',
            isCounterpart: true,
          ),
          lyrics: LyricsData(
            synced: true,
            instrumental: false,
            provider: 'betterlyrics',
            lines: [
              LyricLine(
                startMs: 10000,
                endMs: 30000,
                text: '잊을 수 없는 memory',
                romanized: 'ijeul su eopneun memory',
              ),
            ],
          ),
        ),
      );

      tester.view.physicalSize = const Size(915, 411);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(() {
        tester.view.resetPhysicalSize();
        tester.view.resetDevicePixelRatio();
      });

      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            databaseProvider.overrideWithValue(db),
            playerProvider.overrideWith((_) => fakePlayer),
          ],
          child: MaterialApp(
            theme: buildVeluneTheme(TonalPalette.defaultPalette),
            home: Builder(
              builder: (context) => Scaffold(
                body: Center(
                  child: FilledButton(
                    onPressed: () => openFullscreenMvScreen(context),
                    child: const Text('Open Fullscreen'),
                  ),
                ),
              ),
            ),
          ),
        ),
      );

      await tester.tap(find.text('Open Fullscreen'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      // Verify landscape orientation + immersiveSticky entered
      final orientCalls = chromeCalls
          .where((c) => c.method == 'SystemChrome.setPreferredOrientations')
          .toList();
      expect(orientCalls, isNotEmpty);
      expect(
        orientCalls.last.arguments,
        containsAll([
          'DeviceOrientation.landscapeLeft',
          'DeviceOrientation.landscapeRight',
        ]),
      );
      final uiModeCalls = chromeCalls
          .where((c) => c.method == 'SystemChrome.setEnabledSystemUIMode')
          .toList();
      expect(uiModeCalls, isNotEmpty);
      expect(uiModeCalls.last.arguments, 'SystemUiMode.immersiveSticky');

      // Verify cinema HUD, Official MV badge, quality, and synced lyric subtitle
      expect(find.text('ELEVEN'), findsOneWidget);
      expect(find.text('IVE'), findsOneWidget);
      expect(find.text('Official MV'), findsOneWidget);
      expect(find.text('720p'), findsOneWidget);
      expect(find.text('Fit'), findsOneWidget);
      expect(find.text('잊을 수 없는 memory'), findsOneWidget);
      expect(find.text('ijeul su eopneun memory'), findsOneWidget);

      // Toggle Fit -> Fill
      await tester.tap(find.text('Fit'));
      await tester.pump();
      expect(find.text('Fill'), findsOneWidget);

      // Exit fullscreen and verify portrait + edgeToEdge restored
      await tester.tap(find.byIcon(Icons.fullscreen_exit_rounded));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));

      final afterOrient = chromeCalls
          .where((c) => c.method == 'SystemChrome.setPreferredOrientations')
          .toList();
      expect(afterOrient.last.arguments, ['DeviceOrientation.portraitUp']);

      final afterUiMode = chromeCalls
          .where((c) => c.method == 'SystemChrome.setEnabledSystemUIMode')
          .toList();
      expect(afterUiMode.last.arguments, 'SystemUiMode.edgeToEdge');
      expect(find.text('Open Fullscreen'), findsOneWidget);
    },
  );

  testWidgets('OndaMark and borderless VelunePillChip render cleanly', (
    tester,
  ) async {
    var tapped = false;
    await tester.pumpWidget(
      MaterialApp(
        theme: buildVeluneTheme(TonalPalette.defaultPalette),
        home: Scaffold(
          body: Row(
            children: [
              const OndaMark(size: 32),
              const SizedBox(width: 8),
              VelunePillChip(
                label: 'Feel good',
                selected: true,
                palette: TonalPalette.defaultPalette,
                onTap: () => tapped = true,
              ),
            ],
          ),
        ),
      ),
    );

    expect(find.byType(OndaMark), findsOneWidget);
    expect(find.text('Feel good'), findsOneWidget);
    await tester.tap(find.text('Feel good'));
    expect(tapped, isTrue);
  });
}
