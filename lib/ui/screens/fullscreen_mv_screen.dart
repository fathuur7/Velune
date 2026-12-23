import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:video_player/video_player.dart';
import '../../core/models/music_models.dart';
import '../../core/theme/velune_theme.dart';
import '../../core/utils/formatters.dart';
import '../../core/utils/pip_bridge.dart';
import '../../providers/player_provider.dart';
import '../../providers/settings_provider.dart';
import '../widgets/squiggly_slider.dart';

/// Opens the live MV in true landscape immersive fullscreen without recreating
/// the underlying [VideoPlayerController].
Future<void> openFullscreenMvScreen(BuildContext context) {
  return Navigator.of(context).push<void>(
    PageRouteBuilder<void>(
      opaque: true,
      transitionDuration: const Duration(milliseconds: 220),
      reverseTransitionDuration: const Duration(milliseconds: 200),
      pageBuilder: (_, __, ___) => const FullscreenMvScreen(),
      transitionsBuilder: (_, animation, __, child) =>
          FadeTransition(opacity: animation, child: child),
    ),
  );
}

class FullscreenMvScreen extends ConsumerStatefulWidget {
  const FullscreenMvScreen({super.key});

  @override
  ConsumerState<FullscreenMvScreen> createState() => _FullscreenMvScreenState();
}

class _FullscreenMvScreenState extends ConsumerState<FullscreenMvScreen> {
  bool _showHud = true;
  bool _fillScreen = false;
  bool _showSubtitles = true;
  bool _pipSupported = false;
  double? _scrubFraction;
  String? _seekIndicator;
  Timer? _hudTimer;
  Timer? _seekIndicatorTimer;
  bool _restored = false;

  @override
  void initState() {
    super.initState();
    _enterLandscapeFullscreen();
    _checkPip();
    _scheduleHudAutoHide();
  }

  Future<void> _enterLandscapeFullscreen() async {
    await SystemChrome.setPreferredOrientations(const [
      DeviceOrientation.landscapeLeft,
      DeviceOrientation.landscapeRight,
    ]);
    await SystemChrome.setEnabledSystemUIMode(SystemUiMode.immersiveSticky);
  }

  Future<void> _restorePortrait() async {
    if (_restored) return;
    _restored = true;
    await SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
    await SystemChrome.setPreferredOrientations(const [
      DeviceOrientation.portraitUp,
    ]);
  }

  Future<void> _checkPip() async {
    final supported = await PipBridge.isSupported();
    if (mounted) setState(() => _pipSupported = supported);
  }

  void _scheduleHudAutoHide() {
    _hudTimer?.cancel();
    _hudTimer = Timer(const Duration(seconds: 4), () {
      if (!mounted) return;
      final playing = ref.read(playerProvider).isPlaying;
      if (playing && _scrubFraction == null) {
        setState(() => _showHud = false);
      }
    });
  }

  void _toggleHud() {
    setState(() => _showHud = !_showHud);
    if (_showHud) {
      _scheduleHudAutoHide();
    } else {
      _hudTimer?.cancel();
    }
  }

  void _bumpHud() {
    if (!_showHud) setState(() => _showHud = true);
    _scheduleHudAutoHide();
  }

  void _seekRelative(int deltaSeconds) {
    final player = ref.read(playerProvider);
    final next = player.position + Duration(seconds: deltaSeconds);
    ref.read(playerProvider.notifier).seek(next);
    _seekIndicatorTimer?.cancel();
    setState(() {
      _seekIndicator = deltaSeconds > 0 ? '+${deltaSeconds}s' : '${deltaSeconds}s';
    });
    _seekIndicatorTimer = Timer(const Duration(milliseconds: 750), () {
      if (mounted) setState(() => _seekIndicator = null);
    });
  }

  Future<void> _exit() async {
    await _restorePortrait();
    if (mounted && Navigator.of(context).canPop()) {
      Navigator.of(context).pop();
    }
  }

  @override
  void dispose() {
    _hudTimer?.cancel();
    _seekIndicatorTimer?.cancel();
    _restorePortrait();
    super.dispose();
  }

  LyricLine? _activeLyricLine(PlaybackUiState player, AppSettings settings) {
    if (!player.lyrics.synced || player.lyrics.lines.isEmpty) return null;
    final posMs = player.position.inMilliseconds + settings.lyricsOffsetMs;
    var active = -1;
    for (var i = 0; i < player.lyrics.lines.length; i++) {
      if (player.lyrics.lines[i].startMs <= posMs) {
        active = i;
      } else {
        break;
      }
    }
    if (active < 0 || active >= player.lyrics.lines.length) return null;
    return player.lyrics.lines[active];
  }

  @override
  Widget build(BuildContext context) {
    final player = ref.watch(playerProvider);
    final settings = ref.watch(settingsProvider);
    final palette = ref.watch(activePaletteProvider);
    final track = player.currentTrack;
    final ctrl = player.mvController;
    final activeLine = _activeLyricLine(player, settings);

    final durMs = player.duration.inMilliseconds;
    final posFrac = durMs > 0
        ? (player.position.inMilliseconds / durMs).clamp(0.0, 1.0)
        : 0.0;
    final bufFrac = durMs > 0
        ? (player.bufferedPosition.inMilliseconds / durMs).clamp(0.0, 1.0)
        : 0.0;
    final displayPos = _scrubFraction != null
        ? Duration(milliseconds: (_scrubFraction! * durMs).round())
        : player.position;

    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _exit();
      },
      child: Scaffold(
        backgroundColor: Colors.black,
        body: LayoutBuilder(
          builder: (context, constraints) {
            final width = constraints.maxWidth;
            return Stack(
              fit: StackFit.expand,
              children: [
                // 1. Live full-bleed video surface + background tap/double-tap gestures
                Positioned.fill(
                  child: GestureDetector(
                    behavior: HitTestBehavior.opaque,
                    onTap: _toggleHud,
                    onDoubleTapDown: (details) {
                      final x = details.localPosition.dx;
                      if (x < width * 0.34) {
                        _seekRelative(-10);
                      } else if (x > width * 0.66) {
                        _seekRelative(10);
                      } else {
                        setState(() => _fillScreen = !_fillScreen);
                        _bumpHud();
                      }
                    },
                    child: ctrl != null
                        ? ValueListenableBuilder<VideoPlayerValue>(
                            valueListenable: ctrl,
                            builder: (_, val, __) {
                              if (!val.isInitialized) {
                                return Center(
                                  child: CircularProgressIndicator(
                                    color: palette.accent,
                                  ),
                                );
                              }
                              final vw =
                                  val.size.width > 0 ? val.size.width : 1280.0;
                              final vh =
                                  val.size.height > 0 ? val.size.height : 720.0;
                              return Stack(
                                fit: StackFit.expand,
                                children: [
                                  ClipRect(
                                    child: FittedBox(
                                      fit: _fillScreen
                                          ? BoxFit.cover
                                          : BoxFit.contain,
                                      child: SizedBox(
                                        width: vw,
                                        height: vh,
                                        child: VideoPlayer(ctrl),
                                      ),
                                    ),
                                  ),
                                  if (val.isBuffering && !_showHud)
                                    Center(
                                      child: CircularProgressIndicator(
                                        strokeWidth: 2.5,
                                        color: palette.accent,
                                      ),
                                    ),
                                ],
                              );
                            },
                          )
                        : player.mvLoading
                            ? Center(
                                child: Column(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    CircularProgressIndicator(
                                      color: palette.accent,
                                    ),
                                    const SizedBox(height: 12),
                                    const Text(
                                      'Loading Music Video...',
                                      style: TextStyle(
                                        color: VeluneColors.ink2,
                                        fontSize: 13,
                                      ),
                                    ),
                                  ],
                                ),
                              )
                            : Center(
                                child: Text(
                                  player.mvError ?? 'Music Video unavailable',
                                  style: const TextStyle(
                                    color: VeluneColors.ink2,
                                    fontSize: 14,
                                  ),
                                ),
                              ),
                  ),
                ),

                  // 2. Double-tap seek feedback pill
                  if (_seekIndicator != null)
                    Center(
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 18,
                          vertical: 10,
                        ),
                        decoration: BoxDecoration(
                          color: Colors.black.withValues(alpha: 0.72),
                          borderRadius: BorderRadius.circular(999),
                        ),
                        child: Text(
                          _seekIndicator!,
                          style: veluneMonoStyle(
                            fontSize: 16,
                            color: Colors.white,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                    ),

                  // 3. Persistent live synced lyric subtitle
                  if (_showSubtitles && activeLine != null)
                    AnimatedPositioned(
                      duration: const Duration(milliseconds: 220),
                      curve: Curves.easeOutCubic,
                      left: 48,
                      right: 48,
                      bottom: _showHud ? 88 : 24,
                      child: IgnorePointer(
                        child: Center(
                          child: Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 16,
                              vertical: 8,
                            ),
                            decoration: BoxDecoration(
                              color: Colors.black.withValues(alpha: 0.62),
                              borderRadius: BorderRadius.circular(12),
                            ),
                            child: Column(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Text(
                                  activeLine.text,
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                  textAlign: TextAlign.center,
                                  style: const TextStyle(
                                    color: Colors.white,
                                    fontSize: 15,
                                    fontWeight: FontWeight.w600,
                                    height: 1.25,
                                  ),
                                ),
                                if (settings.showRomanizedLyrics &&
                                    activeLine.romanized != null) ...[
                                  const SizedBox(height: 2),
                                  Text(
                                    activeLine.romanized!,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    textAlign: TextAlign.center,
                                    style: TextStyle(
                                      color: palette.accent,
                                      fontSize: 12.5,
                                      fontWeight: FontWeight.w500,
                                    ),
                                  ),
                                ],
                              ],
                            ),
                          ),
                        ),
                      ),
                    ),

                  // 4. Auto-hiding Fullscreen Cinema HUD
                  AnimatedOpacity(
                    opacity: _showHud ? 1.0 : 0.0,
                    duration: const Duration(milliseconds: 200),
                    child: IgnorePointer(
                      ignoring: !_showHud,
                      child: DecoratedBox(
                        decoration: BoxDecoration(
                          gradient: LinearGradient(
                            begin: Alignment.topCenter,
                            end: Alignment.bottomCenter,
                            stops: const [0.0, 0.28, 0.72, 1.0],
                            colors: [
                              Colors.black.withValues(alpha: 0.78),
                              Colors.black.withValues(alpha: 0.14),
                              Colors.black.withValues(alpha: 0.14),
                              Colors.black.withValues(alpha: 0.84),
                            ],
                          ),
                        ),
                        child: SafeArea(
                          child: Padding(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 20,
                              vertical: 10,
                            ),
                            child: Column(
                              children: [
                                // Top bar
                                Row(
                                  children: [
                                    _HudIconButton(
                                      icon: Icons.arrow_back_rounded,
                                      tooltip: 'Exit Fullscreen',
                                      onTap: _exit,
                                    ),
                                    const SizedBox(width: 10),
                                    Expanded(
                                      child: Column(
                                        crossAxisAlignment:
                                            CrossAxisAlignment.start,
                                        mainAxisSize: MainAxisSize.min,
                                        children: [
                                          Text(
                                            track?.title ?? '',
                                            maxLines: 1,
                                            overflow: TextOverflow.ellipsis,
                                            style: const TextStyle(
                                              color: Colors.white,
                                              fontSize: 15,
                                              fontWeight: FontWeight.w700,
                                            ),
                                          ),
                                          if (track != null)
                                            Text(
                                              track.artistDisplay,
                                              maxLines: 1,
                                              overflow: TextOverflow.ellipsis,
                                              style: TextStyle(
                                                color: Colors.white
                                                    .withValues(alpha: 0.72),
                                                fontSize: 12,
                                              ),
                                            ),
                                        ],
                                      ),
                                    ),
                                    if (player.mvInfo?.isCounterpart == true)
                                      Container(
                                        margin: const EdgeInsets.only(right: 8),
                                        padding: const EdgeInsets.symmetric(
                                          horizontal: 9,
                                          vertical: 4,
                                        ),
                                        decoration: BoxDecoration(
                                          color: Colors.white
                                              .withValues(alpha: 0.14),
                                          borderRadius:
                                              BorderRadius.circular(999),
                                        ),
                                        child: const Text(
                                          'Official MV',
                                          style: TextStyle(
                                            color: Colors.white,
                                            fontSize: 11,
                                            fontWeight: FontWeight.w600,
                                          ),
                                        ),
                                      ),
                                    _HudPillButton(
                                      label:
                                          '${player.mvInfo?.height ?? settings.videoQuality}p',
                                      mono: true,
                                      onTap: () {
                                        const opts = [480, 720, 1080];
                                        final idx =
                                            opts.indexOf(settings.videoQuality);
                                        final next =
                                            opts[(idx + 1) % opts.length];
                                        ref
                                            .read(playerProvider.notifier)
                                            .setVideoQuality(next);
                                        _bumpHud();
                                      },
                                    ),
                                    const SizedBox(width: 8),
                                    _HudPillButton(
                                      label: _fillScreen ? 'Fill' : 'Fit',
                                      onTap: () {
                                        setState(
                                            () => _fillScreen = !_fillScreen);
                                        _bumpHud();
                                      },
                                    ),
                                    const SizedBox(width: 8),
                                    _HudIconButton(
                                      icon: _showSubtitles
                                          ? Icons.subtitles_rounded
                                          : Icons.subtitles_off_outlined,
                                      active: _showSubtitles,
                                      accent: palette.accent,
                                      tooltip: 'Subtitles',
                                      onTap: () {
                                        setState(() =>
                                            _showSubtitles = !_showSubtitles);
                                        _bumpHud();
                                      },
                                    ),
                                    if (_pipSupported) ...[
                                      const SizedBox(width: 6),
                                      _HudIconButton(
                                        icon: Icons
                                            .picture_in_picture_alt_rounded,
                                        tooltip: 'Picture-in-Picture',
                                        onTap: () async {
                                          _hudTimer?.cancel();
                                          setState(() => _showHud = false);
                                          await PipBridge.enterPip(
                                            numerator: 16,
                                            denominator: 9,
                                          );
                                        },
                                      ),
                                    ],
                                  ],
                                ),

                                // Center transport cluster
                                Expanded(
                                  child: Center(
                                    child: Row(
                                      mainAxisSize: MainAxisSize.min,
                                      children: [
                                        _HudCircleControl(
                                          icon: Icons.skip_previous_rounded,
                                          size: 48,
                                          iconSize: 28,
                                          onTap: () {
                                            ref
                                                .read(playerProvider.notifier)
                                                .skipToPrevious();
                                            _bumpHud();
                                          },
                                        ),
                                        const SizedBox(width: 28),
                                        GestureDetector(
                                          onTap: () {
                                            ref
                                                .read(playerProvider.notifier)
                                                .togglePlayPause();
                                            _bumpHud();
                                          },
                                          child: Container(
                                            width: 64,
                                            height: 64,
                                            decoration: BoxDecoration(
                                              color: palette.accent,
                                              shape: BoxShape.circle,
                                              boxShadow: [
                                                BoxShadow(
                                                  color: Colors.black
                                                      .withValues(alpha: 0.45),
                                                  blurRadius: 18,
                                                ),
                                              ],
                                            ),
                                            alignment: Alignment.center,
                                            child: (player.isLoadingTrack ||
                                                    player.isBuffering)
                                                ? const SizedBox(
                                                    width: 24,
                                                    height: 24,
                                                    child:
                                                        CircularProgressIndicator(
                                                      strokeWidth: 2.5,
                                                      color: Color(0xFF080A0E),
                                                    ),
                                                  )
                                                : Icon(
                                                    player.isPlaying
                                                        ? Icons.pause_rounded
                                                        : Icons
                                                            .play_arrow_rounded,
                                                    size: 36,
                                                    color:
                                                        const Color(0xFF080A0E),
                                                  ),
                                          ),
                                        ),
                                        const SizedBox(width: 28),
                                        _HudCircleControl(
                                          icon: Icons.skip_next_rounded,
                                          size: 48,
                                          iconSize: 28,
                                          onTap: () {
                                            ref
                                                .read(playerProvider.notifier)
                                                .skipToNext();
                                            _bumpHud();
                                          },
                                        ),
                                      ],
                                    ),
                                  ),
                                ),

                                // Bottom scrubber + exit fullscreen
                                Row(
                                  children: [
                                    Text(
                                      formatDuration(displayPos),
                                      style: veluneMonoStyle(
                                        fontSize: 12,
                                        color: Colors.white,
                                      ),
                                    ),
                                    const SizedBox(width: 12),
                                    Expanded(
                                      child: SquigglySlider(
                                        value: _scrubFraction ?? posFrac,
                                        buffered: bufFrac,
                                        isPlaying: player.isPlaying &&
                                            _scrubFraction == null,
                                        activeColor: palette.accent,
                                        inactiveColor: Colors.white
                                            .withValues(alpha: 0.24),
                                        bufferedColor: Colors.white
                                            .withValues(alpha: 0.42),
                                        onChanged: (v) {
                                          _hudTimer?.cancel();
                                          setState(() => _scrubFraction = v);
                                        },
                                        onChangeEnd: (v) {
                                          final target = Duration(
                                            milliseconds: (v * durMs).round(),
                                          );
                                          setState(() => _scrubFraction = null);
                                          ref
                                              .read(playerProvider.notifier)
                                              .seek(target);
                                          _scheduleHudAutoHide();
                                        },
                                      ),
                                    ),
                                    const SizedBox(width: 12),
                                    Text(
                                      formatDuration(player.duration),
                                      style: veluneMonoStyle(
                                        fontSize: 12,
                                        color:
                                            Colors.white.withValues(alpha: 0.78),
                                      ),
                                    ),
                                    const SizedBox(width: 10),
                                    _HudIconButton(
                                      icon: Icons.fullscreen_exit_rounded,
                                      tooltip: 'Exit Fullscreen',
                                      onTap: _exit,
                                    ),
                                  ],
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                ],
              );
          },
        ),
      ),
    );
  }
}

class _HudPillButton extends StatelessWidget {
  final String label;
  final bool mono;
  final VoidCallback onTap;

  const _HudPillButton({
    required this.label,
    this.mono = false,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 6),
        decoration: BoxDecoration(
          color: Colors.black.withValues(alpha: 0.56),
          borderRadius: BorderRadius.circular(999),
          border: Border.all(color: Colors.white.withValues(alpha: 0.16)),
        ),
        child: Text(
          label,
          style: mono
              ? veluneMonoStyle(fontSize: 11.5, color: Colors.white)
              : const TextStyle(
                  color: Colors.white,
                  fontSize: 11.5,
                  fontWeight: FontWeight.w600,
                ),
        ),
      ),
    );
  }
}

class _HudIconButton extends StatelessWidget {
  final IconData icon;
  final String tooltip;
  final bool active;
  final Color? accent;
  final VoidCallback onTap;

  const _HudIconButton({
    required this.icon,
    required this.tooltip,
    this.active = false,
    this.accent,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return Tooltip(
      message: tooltip,
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(999),
        child: Container(
          width: 36,
          height: 36,
          decoration: BoxDecoration(
            color: Colors.black.withValues(alpha: 0.52),
            shape: BoxShape.circle,
          ),
          alignment: Alignment.center,
          child: Icon(
            icon,
            size: 20,
            color: active ? (accent ?? Colors.white) : Colors.white,
          ),
        ),
      ),
    );
  }
}

class _HudCircleControl extends StatelessWidget {
  final IconData icon;
  final double size;
  final double iconSize;
  final VoidCallback onTap;

  const _HudCircleControl({
    required this.icon,
    required this.size,
    required this.iconSize,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(999),
      child: Container(
        width: size,
        height: size,
        decoration: BoxDecoration(
          color: Colors.black.withValues(alpha: 0.48),
          shape: BoxShape.circle,
        ),
        alignment: Alignment.center,
        child: Icon(icon, size: iconSize, color: Colors.white),
      ),
    );
  }
}
