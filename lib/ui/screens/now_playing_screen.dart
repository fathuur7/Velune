import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:video_player/video_player.dart';
import '../../core/models/music_models.dart';
import '../../core/theme/velune_theme.dart';
import '../../core/utils/formatters.dart';
import '../../core/utils/pip_bridge.dart';
import '../../providers/library_provider.dart';
import '../../providers/player_provider.dart';
import '../../providers/settings_provider.dart';
import '../widgets/eq_sheet.dart';
import '../widgets/onda_icons.dart';
import '../widgets/queue_sheet.dart';
import '../widgets/share_card_sheet.dart';
import '../widgets/squiggly_slider.dart';
import '../widgets/track_tile.dart';
import '../widgets/velune_artwork.dart';
import '../widgets/velune_pill_chip.dart';
import 'detail_screens.dart';
import 'fullscreen_mv_screen.dart';

Future<void> openNowPlayingScreen(BuildContext context) {
  return Navigator.of(context).push(
    PageRouteBuilder<void>(
      opaque: true,
      transitionDuration: const Duration(milliseconds: 300),
      reverseTransitionDuration: const Duration(milliseconds: 240),
      pageBuilder: (_, __, ___) => const NowPlayingScreen(),
      transitionsBuilder: (_, anim, __, child) {
        final curved = CurvedAnimation(
          parent: anim,
          curve: Curves.easeOutCubic,
          reverseCurve: Curves.easeInCubic,
        );
        return SlideTransition(
          position: Tween<Offset>(
            begin: const Offset(0, 1),
            end: Offset.zero,
          ).animate(curved),
          child: child,
        );
      },
    ),
  );
}

enum _StageMode { artwork, mv, lyrics }

class NowPlayingScreen extends ConsumerStatefulWidget {
  const NowPlayingScreen({super.key});

  @override
  ConsumerState<NowPlayingScreen> createState() => _NowPlayingScreenState();
}

class _NowPlayingScreenState extends ConsumerState<NowPlayingScreen> {
  _StageMode _stageMode = _StageMode.artwork;
  bool _inPip = false;
  bool _pipSupported = false;
  double? _scrubProgress;

  @override
  void initState() {
    super.initState();
    if (ref.read(playerProvider).mvMode) {
      _stageMode = _StageMode.mv;
    }
    _initPip();
  }

  Future<void> _initPip() async {
    if (!Platform.isAndroid) return;
    final ok = await PipBridge.isSupported();
    if (mounted) setState(() => _pipSupported = ok);
    PipBridge.setOnPipChanged((inPip) {
      if (mounted) setState(() => _inPip = inPip);
    });
  }

  void _setMode(_StageMode mode) {
    setState(() => _stageMode = mode);
    final player = ref.read(playerProvider);
    final ctrl = ref.read(playerProvider.notifier);
    if (mode == _StageMode.mv && !player.mvMode) {
      ctrl.toggleMvMode();
    } else if (mode != _StageMode.mv && player.mvMode) {
      ctrl.toggleMvMode();
    }
  }

  int _activeLyricIndex(LyricsData lyrics, int posMs) {
    if (!lyrics.synced || lyrics.lines.isEmpty) return -1;
    var active = -1;
    for (var i = 0; i < lyrics.lines.length; i++) {
      if (posMs >= lyrics.lines[i].startMs) {
        active = i;
      } else {
        break;
      }
    }
    return active;
  }

  @override
  Widget build(BuildContext context) {
    final player = ref.watch(playerProvider);
    final settings = ref.watch(settingsProvider);
    final palette = ref.watch(activePaletteProvider);
    final track = player.currentTrack;
    final media = MediaQuery.of(context);

    if (track == null) {
      return Scaffold(
        backgroundColor: VeluneColors.bgBase,
        appBar: AppBar(),
        body: const Center(
          child: Text(
            'Nothing playing',
            style: TextStyle(color: VeluneColors.ink2),
          ),
        ),
      );
    }

    final adjustedMs = player.position.inMilliseconds + settings.lyricsOffsetMs;
    final activeIdx = _activeLyricIndex(player.lyrics, adjustedMs);
    final activeLine =
        (activeIdx >= 0 && activeIdx < player.lyrics.lines.length)
            ? player.lyrics.lines[activeIdx]
            : null;

    // Android Picture-in-Picture minimal MV view
    if (_inPip && _stageMode == _StageMode.mv) {
      return Scaffold(
        backgroundColor: Colors.black,
        body: Stack(
          fit: StackFit.expand,
          children: [
            if (player.mvController != null &&
                player.mvController!.value.isInitialized)
              FittedBox(
                fit: BoxFit.cover,
                child: SizedBox(
                  width: player.mvController!.value.size.width,
                  height: player.mvController!.value.size.height,
                  child: VideoPlayer(player.mvController!),
                ),
              )
            else
              VeluneArtwork(url: track.thumbnail, size: 200, radius: 0),
            if (activeLine != null)
              Positioned(
                left: 8,
                right: 8,
                bottom: 8,
                child: Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                  decoration: BoxDecoration(
                    color: Colors.black.withValues(alpha: 0.65),
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Text(
                    settings.showRomanizedLyrics && activeLine.romanized != null
                        ? activeLine.romanized!
                        : activeLine.text,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    textAlign: TextAlign.center,
                    style: const TextStyle(
                      color: Colors.white,
                      fontSize: 11,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ),
          ],
        ),
      );
    }

    final isLiked = ref.watch(
      libraryProvider.select((l) => l.likedIds.contains(track.videoId)),
    );
    final isPinned = ref.watch(
      libraryProvider.select((l) => l.pinnedIds.contains(track.videoId)),
    );
    final dlProg = ref.watch(
      libraryProvider.select((l) => l.downloadProgress[track.videoId]),
    );

    final durMs = player.duration.inMilliseconds;
    final posFrac = durMs > 0
        ? (player.position.inMilliseconds / durMs).clamp(0.0, 1.0)
        : 0.0;
    final bufFrac = durMs > 0
        ? (player.bufferedPosition.inMilliseconds / durMs).clamp(0.0, 1.0)
        : 0.0;
    final displayPos = _scrubProgress != null && durMs > 0
        ? Duration(milliseconds: (_scrubProgress! * durMs).round())
        : player.position;

    final isArtworkMode = _stageMode == _StageMode.artwork;
    final posterHeight = (media.size.height * 0.56).clamp(320.0, 520.0);

    return Scaffold(
      backgroundColor: VeluneColors.bgBase,
      body: Stack(
        fit: StackFit.expand,
        children: [
          // Ambient studio backdrop (used by Video & Lyrics, and softly behind Poster)
          AnimatedContainer(
            duration: const Duration(milliseconds: 550),
            decoration: BoxDecoration(
              gradient: RadialGradient(
                center: const Alignment(0.1, -0.45),
                radius: 1.3,
                colors: [
                  palette.tonalHi,
                  palette.tonalMid,
                  VeluneColors.bgBase,
                ],
                stops: const [0.0, 0.48, 1.0],
              ),
            ),
          ),

          // Full-bleed edge-to-edge editorial poster artwork in Track mode
          // Uses alpha ShaderMask so artwork dissolves seamlessly into the dynamic backdrop with zero seam
          if (isArtworkMode)
            Positioned(
              top: 0,
              left: 0,
              right: 0,
              height: posterHeight,
              child: Hero(
                tag: 'onda_now_playing_art',
                child: ShaderMask(
                  shaderCallback: (rect) => const LinearGradient(
                    begin: Alignment.topCenter,
                    end: Alignment.bottomCenter,
                    stops: [0.0, 0.38, 0.66, 0.88, 1.0],
                    colors: [
                      Colors.white,
                      Colors.white,
                      Color(0xAAFFFFFF),
                      Color(0x22FFFFFF),
                      Colors.transparent,
                    ],
                  ).createShader(rect),
                  blendMode: BlendMode.dstIn,
                  child: Stack(
                    fit: StackFit.expand,
                    children: [
                      if (track.thumbnail.isNotEmpty)
                        ClipRect(
                          child: Transform.scale(
                            scale: 1.14,
                            child: OndaHdArtwork(
                              url: track.thumbnail,
                              googleSize: 1200,
                              cropLetterboxOnFallback: true,
                              errorBuilder: (_) =>
                                  Container(color: VeluneColors.bgElevated),
                            ),
                          ),
                        )
                      else
                        Container(color: VeluneColors.bgElevated),
                      // Subtle top status-bar protection scrim for floating editorial tabs
                      DecoratedBox(
                        decoration: BoxDecoration(
                          gradient: LinearGradient(
                            begin: Alignment.topCenter,
                            end: Alignment.bottomCenter,
                            stops: const [0.0, 0.28, 0.55],
                            colors: [
                              Colors.black.withValues(alpha: 0.62),
                              Colors.black.withValues(alpha: 0.14),
                              Colors.transparent,
                            ],
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),

          // Main foreground layout
          SafeArea(
            child: Column(
              children: [
                // Minimal floating editorial top bar
                Padding(
                  padding: const EdgeInsets.fromLTRB(14, 6, 14, 6),
                  child: Row(
                    children: [
                      _FrostedCircleIcon(
                        icon: Icons.keyboard_arrow_down_rounded,
                        size: 26,
                        onTap: () => Navigator.of(context).pop(),
                      ),
                      Expanded(
                        child: Row(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            _EditorialModeTab(
                              label: 'Track',
                              selected: _stageMode == _StageMode.artwork,
                              accent: palette.accent,
                              onTap: () => _setMode(_StageMode.artwork),
                            ),
                            const SizedBox(width: 22),
                            _EditorialModeTab(
                              label: 'Video',
                              selected: _stageMode == _StageMode.mv,
                              accent: palette.accent,
                              onTap: () => _setMode(_StageMode.mv),
                            ),
                            const SizedBox(width: 22),
                            _EditorialModeTab(
                              label: 'Lyrics',
                              selected: _stageMode == _StageMode.lyrics,
                              accent: palette.accent,
                              onTap: () => _setMode(_StageMode.lyrics),
                            ),
                          ],
                        ),
                      ),
                      _FrostedCircleIcon(
                        icon: Icons.more_horiz_rounded,
                        size: 22,
                        onTap: () => showTrackActionsSheet(context, ref, track),
                      ),
                    ],
                  ),
                ),

                if (player.error != null && player.error!.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.fromLTRB(18, 4, 18, 6),
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 8,
                      ),
                      decoration: BoxDecoration(
                        color: VeluneColors.danger.withValues(alpha: 0.16),
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(
                          color: VeluneColors.danger.withValues(alpha: 0.35),
                        ),
                      ),
                      child: Row(
                        children: [
                          const Icon(
                            Icons.error_outline_rounded,
                            size: 16,
                            color: VeluneColors.danger,
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Text(
                              player.error!,
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                color: VeluneColors.ink1,
                                fontSize: 12,
                              ),
                            ),
                          ),
                          TextButton(
                            onPressed: () => ref
                                .read(playerProvider.notifier)
                                .togglePlayPause(),
                            child: const Text(
                              'Retry',
                              style: TextStyle(fontSize: 12),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),

                // Dynamic upper stage
                Expanded(
                  child: AnimatedSwitcher(
                    duration: const Duration(milliseconds: 240),
                    child: switch (_stageMode) {
                      _StageMode.artwork => _PosterOverlayStage(
                          key: const ValueKey('poster'),
                          activeLine: activeLine,
                          showRomanized: settings.showRomanizedLyrics,
                          palette: palette,
                          onTapLyrics: () => _setMode(_StageMode.lyrics),
                        ),
                      _StageMode.mv => _MvStage(
                          key: const ValueKey('mv'),
                          track: track,
                          player: player,
                          quality: settings.videoQuality,
                          activeLine: activeLine,
                          showRomanized: settings.showRomanizedLyrics,
                          palette: palette,
                          pipSupported: _pipSupported,
                          onCycleQuality: () {
                            final nextQ = switch (settings.videoQuality) {
                              480 => 720,
                              720 => 1080,
                              _ => 480,
                            };
                            ref
                                .read(playerProvider.notifier)
                                .setVideoQuality(nextQ);
                          },
                          onEnterPip: () => PipBridge.enterPip(),
                          onEnterFullscreen: () =>
                              openFullscreenMvScreen(context),
                          onTogglePlay: () => ref
                              .read(playerProvider.notifier)
                              .togglePlayPause(),
                        ),
                      _StageMode.lyrics => _LyricsStage(
                          key: const ValueKey('lyrics'),
                          track: track,
                          lyrics: player.lyrics,
                          loading: player.lyricsLoading,
                          posMs: adjustedMs,
                          activeIndex: activeIdx,
                          settings: settings,
                          palette: palette,
                        ),
                    },
                  ),
                ),

                // Asymmetric Editorial Lower Deck
                Padding(
                  padding: const EdgeInsets.fromLTRB(22, 4, 22, 12),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      // Row 1: Editorial left-aligned title block + subtle right utility icons
                      Row(
                        crossAxisAlignment: CrossAxisAlignment.end,
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                if (player.currentStream != null)
                                  Padding(
                                    padding: const EdgeInsets.only(bottom: 4),
                                    child: Text(
                                      _streamBadge(player.currentStream!),
                                      style: veluneMonoStyle(
                                        fontSize: 10,
                                        color: palette.accent,
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                  ),
                                Text(
                                  track.title,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: ondaEditorialStyle(
                                    fontSize: 26,
                                    fontWeight: FontWeight.w600,
                                    letterSpacing: -0.7,
                                    height: 1.1,
                                  ),
                                ),
                                const SizedBox(height: 3),
                                GestureDetector(
                                  onTap: () {
                                    final bid = track.artists
                                        .where((a) => a.browseId != null)
                                        .firstOrNull
                                        ?.browseId;
                                    if (bid != null) {
                                      Navigator.of(context).push(
                                        MaterialPageRoute(
                                          builder: (_) => ArtistDetailScreen(
                                              browseId: bid),
                                        ),
                                      );
                                    }
                                  },
                                  child: Text(
                                    track.artistDisplay,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: const TextStyle(
                                      color: VeluneColors.ink2,
                                      fontSize: 14.5,
                                      fontWeight: FontWeight.w500,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                          const SizedBox(width: 8),
                          if (dlProg != null)
                            Padding(
                              padding:
                                  const EdgeInsets.symmetric(horizontal: 10),
                              child: SizedBox(
                                width: 18,
                                height: 18,
                                child: CircularProgressIndicator(
                                  value: dlProg > 0.03 ? dlProg : null,
                                  strokeWidth: 2,
                                  color: palette.accent,
                                ),
                              ),
                            )
                          else
                            IconButton(
                              tooltip: isPinned
                                  ? 'Downloaded offline'
                                  : 'Download offline',
                              icon: OndaIcon(
                                isPinned
                                    ? OndaGlyph.offlineDone
                                    : OndaGlyph.download,
                                color: isPinned
                                    ? palette.accent
                                    : VeluneColors.ink2,
                                size: 20,
                              ),
                              onPressed: () {
                                if (isPinned) {
                                  ref
                                      .read(libraryProvider.notifier)
                                      .deleteCachedTrack(track.videoId);
                                } else {
                                  ref
                                      .read(libraryProvider.notifier)
                                      .downloadTrack(track);
                                }
                              },
                            ),
                          IconButton(
                            tooltip: isLiked ? 'Unlike' : 'Like',
                            icon: OndaIcon(
                              isLiked
                                  ? OndaGlyph.heartFilled
                                  : OndaGlyph.heart,
                              color: isLiked
                                  ? VeluneColors.likePink
                                  : VeluneColors.ink2,
                              size: 21,
                            ),
                            onPressed: () => ref
                                .read(libraryProvider.notifier)
                                .toggleLike(track),
                          ),
                        ],
                      ),
                      const SizedBox(height: 12),

                      // Row 2: Waveform scrubber + tabular timestamps
                      SquigglySlider(
                        value: _scrubProgress ?? posFrac,
                        buffered: bufFrac,
                        isPlaying: player.isPlaying,
                        activeColor: palette.accent,
                        inactiveColor: Colors.white.withValues(alpha: 0.14),
                        bufferedColor: Colors.white.withValues(alpha: 0.28),
                        onChanged: (v) => setState(() => _scrubProgress = v),
                        onChangeEnd: (v) {
                          setState(() => _scrubProgress = null);
                          if (durMs > 0) {
                            ref.read(playerProvider.notifier).seek(
                                  Duration(milliseconds: (v * durMs).round()),
                                );
                          }
                        },
                      ),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(
                            formatDuration(displayPos),
                            style: veluneMonoStyle(fontSize: 11),
                          ),
                          Text(
                            formatDuration(player.duration),
                            style: veluneMonoStyle(fontSize: 11),
                          ),
                        ],
                      ),
                      const SizedBox(height: 14),

                      // Row 3: Asymmetric Transport Architecture
                      // Left: Compact mode pill (Shuffle + Repeat) | Right: Sculpted Stadium Play Capsule
                      Row(
                        children: [
                          Container(
                            height: 50,
                            padding: const EdgeInsets.symmetric(horizontal: 6),
                            decoration: BoxDecoration(
                              color: VeluneColors.bgSurface,
                              borderRadius: BorderRadius.circular(999),
                            ),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                IconButton(
                                  icon: OndaIcon(
                                    OndaGlyph.shuffle,
                                    size: 18,
                                    active: player.shuffle,
                                    color: player.shuffle
                                        ? palette.accent
                                        : VeluneColors.ink3,
                                  ),
                                  visualDensity: VisualDensity.compact,
                                  onPressed: () => ref
                                      .read(playerProvider.notifier)
                                      .toggleShuffle(),
                                ),
                                IconButton(
                                  icon: OndaIcon(
                                    player.repeat == RepeatMode.one
                                        ? OndaGlyph.repeatOne
                                        : OndaGlyph.repeat,
                                    size: 18,
                                    active: player.repeat != RepeatMode.off,
                                    color: player.repeat != RepeatMode.off
                                        ? palette.accent
                                        : VeluneColors.ink3,
                                  ),
                                  visualDensity: VisualDensity.compact,
                                  onPressed: () => ref
                                      .read(playerProvider.notifier)
                                      .cycleRepeatMode(),
                                ),
                              ],
                            ),
                          ),
                          const Spacer(),
                          Container(
                            height: 58,
                            padding: const EdgeInsets.symmetric(horizontal: 6),
                            decoration: BoxDecoration(
                              color: VeluneColors.bgSurface,
                              borderRadius: BorderRadius.circular(999),
                            ),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                IconButton(
                                  icon: const OndaIcon(
                                    OndaGlyph.prev,
                                    size: 21,
                                    color: VeluneColors.ink1,
                                  ),
                                  onPressed: () => ref
                                      .read(playerProvider.notifier)
                                      .skipToPrevious(),
                                ),
                                const SizedBox(width: 4),
                                GestureDetector(
                                  onTap: () => ref
                                      .read(playerProvider.notifier)
                                      .togglePlayPause(),
                                  child: AnimatedContainer(
                                    duration: const Duration(milliseconds: 220),
                                    width: 78,
                                    height: 46,
                                    decoration: BoxDecoration(
                                      color: palette.accent,
                                      borderRadius: BorderRadius.circular(999),
                                      boxShadow: [
                                        BoxShadow(
                                          color: palette.accent
                                              .withValues(alpha: 0.32),
                                          blurRadius: 18,
                                          offset: const Offset(0, 4),
                                        ),
                                      ],
                                    ),
                                    alignment: Alignment.center,
                                    child: (player.isLoadingTrack ||
                                            player.isBuffering)
                                        ? const SizedBox(
                                            width: 22,
                                            height: 22,
                                            child: CircularProgressIndicator(
                                              strokeWidth: 2.3,
                                              color: VeluneColors.bgBase,
                                            ),
                                          )
                                        : OndaIcon(
                                            player.isPlaying
                                                ? OndaGlyph.pause
                                                : OndaGlyph.play,
                                            size: 24,
                                            color: VeluneColors.bgBase,
                                          ),
                                  ),
                                ),
                                const SizedBox(width: 4),
                                IconButton(
                                  icon: const OndaIcon(
                                    OndaGlyph.next,
                                    size: 21,
                                    color: VeluneColors.ink1,
                                  ),
                                  onPressed: () => ref
                                      .read(playerProvider.notifier)
                                      .skipToNext(),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),

                      const SizedBox(height: 16),
                      const Divider(
                        height: 1,
                        thickness: 1,
                        color: VeluneColors.hairline,
                      ),
                      const SizedBox(height: 10),

                      // Row 4: Clean editorial studio utility strip
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          _EditorialUtilityItem(
                            glyph: OndaGlyph.equalizer,
                            label: settings.eqEnabled ? 'EQ On' : 'Audio',
                            active: settings.eqEnabled ||
                                player.sleepTimer is! SleepTimerOff,
                            accent: palette.accent,
                            onTap: () => showAudioStudioSheet(context),
                          ),
                          _EditorialUtilityItem(
                            glyph: OndaGlyph.radio,
                            label: 'Radio',
                            active: false,
                            accent: palette.accent,
                            onTap: () => ref
                                .read(playerProvider.notifier)
                                .startRadioFromTrack(track),
                          ),
                          _EditorialUtilityItem(
                            glyph: OndaGlyph.share,
                            label: 'Share',
                            active: false,
                            accent: palette.accent,
                            onTap: () => showShareCardSheet(
                              context,
                              track: track,
                              lyricQuote: activeLine?.text,
                              romanizedQuote: settings.showRomanizedLyrics
                                  ? activeLine?.romanized
                                  : null,
                            ),
                          ),
                          _EditorialUtilityItem(
                            glyph: OndaGlyph.queue,
                            label: 'Queue (${player.queue.length})',
                            active: false,
                            accent: palette.accent,
                            onTap: () => showQueueSheet(context),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  String _streamBadge(ResolvedStreamInfo s) {
    final codec = s.mimeType.contains('mp4')
        ? 'AAC'
        : (s.mimeType.contains('webm') ? 'OPUS' : 'AUDIO');
    final kbps = s.bitrateKbps != null ? ' ${s.bitrateKbps}k' : '';
    final src = s.isCached ? ' · OFFLINE' : '';
    return '$codec$kbps$src';
  }
}

class _FrostedCircleIcon extends StatelessWidget {
  final IconData icon;
  final double size;
  final VoidCallback onTap;

  const _FrostedCircleIcon({
    required this.icon,
    required this.size,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      onTap: onTap,
      child: Container(
        width: 40,
        height: 40,
        decoration: BoxDecoration(
          color: Colors.black.withValues(alpha: 0.36),
          shape: BoxShape.circle,
        ),
        alignment: Alignment.center,
        child: Icon(icon, size: size, color: VeluneColors.ink1),
      ),
    );
  }
}

class _EditorialModeTab extends StatelessWidget {
  final String label;
  final bool selected;
  final Color accent;
  final VoidCallback onTap;

  const _EditorialModeTab({
    required this.label,
    required this.selected,
    required this.accent,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      onTap: onTap,
      behavior: HitTestBehavior.opaque,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            label,
            style: selected
                ? ondaEditorialStyle(
                    fontSize: 16,
                    color: VeluneColors.ink1,
                    fontWeight: FontWeight.w600,
                    fontStyle: FontStyle.italic,
                    letterSpacing: -0.2,
                  )
                : TextStyle(
                    color: VeluneColors.ink1.withValues(alpha: 0.62),
                    fontSize: 13.5,
                    fontWeight: FontWeight.w600,
                  ),
          ),
          const SizedBox(height: 3),
          AnimatedContainer(
            duration: const Duration(milliseconds: 200),
            width: selected ? 18 : 0,
            height: 2,
            decoration: BoxDecoration(
              color: accent,
              borderRadius: BorderRadius.circular(2),
            ),
          ),
        ],
      ),
    );
  }
}

class _EditorialUtilityItem extends StatelessWidget {
  final OndaGlyph glyph;
  final String label;
  final bool active;
  final Color accent;
  final VoidCallback onTap;

  const _EditorialUtilityItem({
    required this.glyph,
    required this.label,
    required this.active,
    required this.accent,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final color = active ? accent : VeluneColors.ink2;
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(12),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            OndaIcon(glyph, size: 17, active: active, color: color),
            const SizedBox(width: 5),
            Text(
              label,
              style: TextStyle(
                color: color,
                fontSize: 12,
                fontWeight: FontWeight.w600,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Transparent poster showcase stage anchoring the pull-quote lyric cleanly above the lower deck.
class _PosterOverlayStage extends StatelessWidget {
  final LyricLine? activeLine;
  final bool showRomanized;
  final TonalPalette palette;
  final VoidCallback onTapLyrics;

  const _PosterOverlayStage({
    super.key,
    required this.activeLine,
    required this.showRomanized,
    required this.palette,
    required this.onTapLyrics,
  });

  @override
  Widget build(BuildContext context) {
    return Align(
      alignment: Alignment.bottomLeft,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(22, 0, 22, 16),
        child: activeLine == null
            ? const SizedBox.shrink()
            : GestureDetector(
                onTap: onTapLyrics,
                child: Container(
                  padding: const EdgeInsets.only(left: 12),
                  decoration: BoxDecoration(
                    border: Border(
                      left: BorderSide(color: palette.accent, width: 2.2),
                    ),
                  ),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        activeLine!.text,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          color: VeluneColors.ink1,
                          fontSize: 15,
                          fontWeight: FontWeight.w600,
                          height: 1.25,
                        ),
                      ),
                      if (showRomanized && activeLine!.romanized != null) ...[
                        const SizedBox(height: 2),
                        Text(
                          activeLine!.romanized!,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            color: palette.accent,
                            fontSize: 12.5,
                            fontStyle: FontStyle.italic,
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
      ),
    );
  }
}

class _MvStage extends StatelessWidget {
  final Track track;
  final PlaybackUiState player;
  final int quality;
  final LyricLine? activeLine;
  final bool showRomanized;
  final TonalPalette palette;
  final bool pipSupported;
  final VoidCallback onCycleQuality;
  final VoidCallback onEnterPip;
  final VoidCallback onEnterFullscreen;
  final VoidCallback onTogglePlay;

  const _MvStage({
    super.key,
    required this.track,
    required this.player,
    required this.quality,
    required this.activeLine,
    required this.showRomanized,
    required this.palette,
    required this.pipSupported,
    required this.onCycleQuality,
    required this.onEnterPip,
    required this.onEnterFullscreen,
    required this.onTogglePlay,
  });

  @override
  Widget build(BuildContext context) {
    final ctrl = player.mvController;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16),
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          AspectRatio(
            aspectRatio: 16 / 9,
            child: Container(
              decoration: BoxDecoration(
                color: Colors.black,
                borderRadius: BorderRadius.circular(24),
                border: Border.all(color: Colors.white.withValues(alpha: 0.1)),
                boxShadow: [
                  BoxShadow(
                    color: Colors.black.withValues(alpha: 0.56),
                    blurRadius: 30,
                    offset: const Offset(0, 14),
                  ),
                ],
              ),
              clipBehavior: Clip.antiAlias,
              child: Stack(
                fit: StackFit.expand,
                children: [
                  if (ctrl != null)
                    ValueListenableBuilder<VideoPlayerValue>(
                      valueListenable: ctrl,
                      builder: (_, val, __) {
                        if (!val.isInitialized) {
                          return Center(
                            child: CircularProgressIndicator(
                                color: palette.accent),
                          );
                        }
                        final w = val.size.width > 0 ? val.size.width : 1280.0;
                        final h = val.size.height > 0 ? val.size.height : 720.0;
                        return GestureDetector(
                          onTap: onTogglePlay,
                          onDoubleTap: onEnterFullscreen,
                          behavior: HitTestBehavior.opaque,
                          child: Stack(
                            fit: StackFit.expand,
                            children: [
                              FittedBox(
                                fit: BoxFit.cover,
                                child: SizedBox(
                                  width: w,
                                  height: h,
                                  child: VideoPlayer(ctrl),
                                ),
                              ),
                              if (val.isBuffering)
                                Center(
                                  child: Container(
                                    padding: const EdgeInsets.all(10),
                                    decoration: BoxDecoration(
                                      color:
                                          Colors.black.withValues(alpha: 0.45),
                                      shape: BoxShape.circle,
                                    ),
                                    child: SizedBox(
                                      width: 22,
                                      height: 22,
                                      child: CircularProgressIndicator(
                                        strokeWidth: 2.2,
                                        color: palette.accent,
                                      ),
                                    ),
                                  ),
                                )
                              else if (!player.isPlaying)
                                Center(
                                  child: Container(
                                    width: 54,
                                    height: 54,
                                    decoration: BoxDecoration(
                                      color:
                                          Colors.black.withValues(alpha: 0.58),
                                      shape: BoxShape.circle,
                                    ),
                                    child: const Icon(
                                      Icons.play_arrow_rounded,
                                      color: Colors.white,
                                      size: 32,
                                    ),
                                  ),
                                ),
                            ],
                          ),
                        );
                      },
                    )
                  else if (player.mvLoading)
                    Center(
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          CircularProgressIndicator(color: palette.accent),
                          const SizedBox(height: 10),
                          const Text(
                            'Resolving Music Video...',
                            style: TextStyle(
                              color: VeluneColors.ink2,
                              fontSize: 12.5,
                            ),
                          ),
                        ],
                      ),
                    )
                  else
                    Center(
                      child: Padding(
                        padding: const EdgeInsets.all(16),
                        child: Text(
                          player.mvError ?? 'Music Video unavailable',
                          textAlign: TextAlign.center,
                          style: const TextStyle(
                            color: VeluneColors.ink2,
                            fontSize: 13,
                          ),
                        ),
                      ),
                    ),
                  // Top-right MV toolbar (quality + Android PiP + Fullscreen)
                  Positioned(
                    top: 10,
                    right: 10,
                    child: Row(
                      children: [
                        GestureDetector(
                          onTap: onCycleQuality,
                          child: Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 10,
                              vertical: 5,
                            ),
                            decoration: BoxDecoration(
                              color: Colors.black.withValues(alpha: 0.65),
                              borderRadius: BorderRadius.circular(999),
                            ),
                            child: Text(
                              '${player.mvInfo?.height ?? quality}p',
                              style: veluneMonoStyle(
                                fontSize: 11,
                                color: VeluneColors.ink1,
                              ),
                            ),
                          ),
                        ),
                        if (pipSupported) ...[
                          const SizedBox(width: 6),
                          GestureDetector(
                            onTap: onEnterPip,
                            child: Container(
                              padding: const EdgeInsets.all(6),
                              decoration: BoxDecoration(
                                color: Colors.black.withValues(alpha: 0.65),
                                shape: BoxShape.circle,
                              ),
                              child: const Icon(
                                Icons.picture_in_picture_alt_rounded,
                                size: 16,
                                color: Colors.white,
                              ),
                            ),
                          ),
                        ],
                        const SizedBox(width: 6),
                        GestureDetector(
                          onTap: onEnterFullscreen,
                          child: Container(
                            padding: const EdgeInsets.all(6),
                            decoration: BoxDecoration(
                              color: Colors.black.withValues(alpha: 0.65),
                              shape: BoxShape.circle,
                            ),
                            child: const OndaIcon(
                              OndaGlyph.fullscreen,
                              size: 16,
                              color: Colors.white,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                  if (player.mvInfo?.isCounterpart == true)
                    Positioned(
                      top: 10,
                      left: 10,
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 9,
                          vertical: 4,
                        ),
                        decoration: BoxDecoration(
                          color: Colors.black.withValues(alpha: 0.65),
                          borderRadius: BorderRadius.circular(999),
                        ),
                        child: const Text(
                          'Official MV',
                          style: TextStyle(
                            color: VeluneColors.ink1,
                            fontSize: 10.5,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                    ),
                  if (activeLine != null)
                    Positioned(
                      left: 12,
                      right: 12,
                      bottom: 10,
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 6,
                        ),
                        decoration: BoxDecoration(
                          color: Colors.black.withValues(alpha: 0.62),
                          borderRadius: BorderRadius.circular(10),
                        ),
                        child: Text(
                          showRomanized && activeLine!.romanized != null
                              ? activeLine!.romanized!
                              : activeLine!.text,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          textAlign: TextAlign.center,
                          style: const TextStyle(
                            color: Colors.white,
                            fontSize: 12.5,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                    ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _LyricsStage extends ConsumerStatefulWidget {
  final Track track;
  final LyricsData lyrics;
  final bool loading;
  final int posMs;
  final int activeIndex;
  final AppSettings settings;
  final TonalPalette palette;

  const _LyricsStage({
    super.key,
    required this.track,
    required this.lyrics,
    required this.loading,
    required this.posMs,
    required this.activeIndex,
    required this.settings,
    required this.palette,
  });

  @override
  ConsumerState<_LyricsStage> createState() => _LyricsStageState();
}

class _LyricsStageState extends ConsumerState<_LyricsStage> {
  final ScrollController _scrollCtrl = ScrollController();
  final Map<int, GlobalKey> _lineKeys = {};
  int _lastScrolledIdx = -1;
  bool _userDragging = false;
  DateTime _lastUserScrollAt = DateTime.fromMillisecondsSinceEpoch(0);

  GlobalKey _keyForLine(int index) =>
      _lineKeys.putIfAbsent(index, () => GlobalKey());

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && widget.activeIndex >= 0) {
        _scrollToActive(widget.activeIndex, animate: false);
      }
    });
  }

  @override
  void didUpdateWidget(covariant _LyricsStage oldWidget) {
    super.didUpdateWidget(oldWidget);
    final lyricsChanged =
        oldWidget.lyrics.lines.length != widget.lyrics.lines.length ||
            oldWidget.track.videoId != widget.track.videoId;
    if (lyricsChanged) {
      _lineKeys.clear();
      _lastScrolledIdx = -1;
    }
    if (widget.activeIndex != _lastScrolledIdx && widget.activeIndex >= 0) {
      final recentlyScrolledByUser = _userDragging ||
          DateTime.now().difference(_lastUserScrollAt) <
              const Duration(seconds: 3);
      if (!recentlyScrolledByUser || lyricsChanged) {
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted) {
            _scrollToActive(widget.activeIndex, animate: !lyricsChanged);
          }
        });
      }
    }
  }

  void _scrollToActive(int index, {required bool animate}) {
    final ctx = _lineKeys[index]?.currentContext;
    if (ctx == null) return;
    _lastScrolledIdx = index;
    Scrollable.ensureVisible(
      ctx,
      alignment: 0.32,
      duration: animate ? const Duration(milliseconds: 280) : Duration.zero,
      curve: Curves.easeOutCubic,
    );
  }

  @override
  void dispose() {
    _scrollCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    const providers = [
      ('auto', 'Auto'),
      ('betterlyrics', 'BetterLyrics'),
      ('lrclib', 'LRCLIB'),
      ('ytmusic', 'YouTube'),
    ];

    return Column(
      children: [
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 6),
          child: Row(
            children: [
              for (final (key, label) in providers)
                Padding(
                  padding: const EdgeInsets.only(right: 6),
                  child: VelunePillChip(
                    label: label,
                    selected: widget.settings.preferredLyricsProvider == key,
                    palette: widget.palette,
                    compact: true,
                    unselectedBackground: Colors.black.withValues(alpha: 0.25),
                    onTap: () => ref
                        .read(playerProvider.notifier)
                        .reloadLyrics(provider: key, forceRefresh: true),
                  ),
                ),
              const SizedBox(width: 4),
              VelunePillChip(
                label: 'Romaji',
                selected: widget.settings.showRomanizedLyrics,
                palette: widget.palette,
                compact: true,
                unselectedBackground: Colors.black.withValues(alpha: 0.25),
                onTap: () => ref.read(settingsProvider.notifier).update(
                      (s) => s.copyWith(
                        showRomanizedLyrics: !s.showRomanizedLyrics,
                      ),
                    ),
              ),
              const SizedBox(width: 6),
              _offsetChip(ref, -100, '-0.1s'),
              const SizedBox(width: 4),
              Text(
                '${widget.settings.lyricsOffsetMs}ms',
                style:
                    veluneMonoStyle(fontSize: 10.5, color: VeluneColors.ink2),
              ),
              const SizedBox(width: 4),
              _offsetChip(ref, 100, '+0.1s'),
            ],
          ),
        ),
        const SizedBox(height: 4),
        Expanded(child: _buildLyricsBody()),
      ],
    );
  }

  Widget _offsetChip(WidgetRef ref, int deltaMs, String label) {
    return GestureDetector(
      onTap: () {
        ref.read(settingsProvider.notifier).update(
              (s) => s.copyWith(
                lyricsOffsetMs:
                    (s.lyricsOffsetMs + deltaMs).clamp(-3000, 3000),
              ),
            );
      },
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 4),
        decoration: BoxDecoration(
          color: Colors.black.withValues(alpha: 0.25),
          borderRadius: BorderRadius.circular(8),
        ),
        child: Text(
          label,
          style: veluneMonoStyle(fontSize: 10.5, color: VeluneColors.ink2),
        ),
      ),
    );
  }

  Widget _buildLyricsBody() {
    if (widget.loading) {
      return Center(
        child: CircularProgressIndicator(color: widget.palette.accent),
      );
    }
    if (widget.lyrics.instrumental) {
      return const Center(
        child: Text(
          'Instrumental track',
          style: TextStyle(color: VeluneColors.ink2, fontSize: 16),
        ),
      );
    }
    if (widget.lyrics.synced && widget.lyrics.lines.isNotEmpty) {
      return NotificationListener<ScrollNotification>(
        onNotification: (n) {
          if (n is ScrollStartNotification && n.dragDetails != null) {
            _userDragging = true;
            _lastUserScrollAt = DateTime.now();
          } else if (n is ScrollEndNotification) {
            _userDragging = false;
          }
          return false;
        },
        child: SingleChildScrollView(
          controller: _scrollCtrl,
          padding: const EdgeInsets.fromLTRB(24, 24, 24, 120),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              for (var i = 0; i < widget.lyrics.lines.length; i++)
                Builder(
                  key: _keyForLine(i),
                  builder: (_) {
                    final line = widget.lyrics.lines[i];
                    final isActive = i == widget.activeIndex;
                    final isPast =
                        widget.activeIndex >= 0 && i < widget.activeIndex;
                    return InkWell(
                      onTap: () {
                        _lastUserScrollAt =
                            DateTime.fromMillisecondsSinceEpoch(0);
                        ref
                            .read(playerProvider.notifier)
                            .seek(Duration(milliseconds: line.startMs));
                      },
                      onLongPress: () => showShareCardSheet(
                        context,
                        track: widget.track,
                        lyricQuote: line.text,
                        romanizedQuote: widget.settings.showRomanizedLyrics
                            ? line.romanized
                            : null,
                      ),
                      borderRadius: BorderRadius.circular(12),
                      child: Padding(
                        padding: const EdgeInsets.symmetric(
                          vertical: 11,
                          horizontal: 6,
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            if (isActive && line.words.isNotEmpty)
                              Wrap(
                                children: line.words.map((w) {
                                  final lit = widget.posMs >= w.startMs;
                                  return Text(
                                    w.text,
                                    style: TextStyle(
                                      color: lit
                                          ? VeluneColors.ink1
                                          : VeluneColors.ink1
                                              .withValues(alpha: 0.34),
                                      fontSize: 23,
                                      fontWeight: FontWeight.w700,
                                      height: 1.28,
                                    ),
                                  );
                                }).toList(),
                              )
                            else
                              AnimatedDefaultTextStyle(
                                duration: const Duration(milliseconds: 160),
                                style: TextStyle(
                                  color: isActive
                                      ? VeluneColors.ink1
                                      : (isPast
                                          ? VeluneColors.ink1
                                              .withValues(alpha: 0.38)
                                          : VeluneColors.ink1
                                              .withValues(alpha: 0.56)),
                                  fontSize: isActive ? 23 : 18.5,
                                  fontWeight: isActive
                                      ? FontWeight.w700
                                      : FontWeight.w600,
                                  height: 1.3,
                                ),
                                child: Text(line.text),
                              ),
                            if (widget.settings.showRomanizedLyrics &&
                                line.romanized != null) ...[
                              const SizedBox(height: 4),
                              Text(
                                line.romanized!,
                                style: TextStyle(
                                  color: isActive
                                      ? widget.palette.accent
                                      : VeluneColors.ink2
                                          .withValues(alpha: 0.65),
                                  fontSize: isActive ? 13.5 : 12,
                                  fontStyle: FontStyle.italic,
                                  fontWeight: FontWeight.w500,
                                ),
                              ),
                            ],
                          ],
                        ),
                      ),
                    );
                  },
                ),
              Padding(
                padding: const EdgeInsets.only(top: 20),
                child: Text(
                  'Source: ${widget.lyrics.provider} · Tap line to seek · Long press to share',
                  style: const TextStyle(
                    color: VeluneColors.ink3,
                    fontSize: 11.5,
                  ),
                ),
              ),
            ],
          ),
        ),
      );
    }

    if (widget.lyrics.plain != null && widget.lyrics.plain!.trim().isNotEmpty) {
      return SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(24, 16, 24, 60),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Unsynced lyrics · ${widget.lyrics.provider}',
              style: const TextStyle(color: VeluneColors.ink3, fontSize: 11.5),
            ),
            const SizedBox(height: 12),
            Text(
              widget.lyrics.plain!,
              style: const TextStyle(
                color: VeluneColors.ink1,
                fontSize: 16.5,
                height: 1.55,
              ),
            ),
          ],
        ),
      );
    }

    return Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          const Text(
            'No lyrics found for this track.',
            style: TextStyle(color: VeluneColors.ink2, fontSize: 14),
          ),
          const SizedBox(height: 10),
          OutlinedButton(
            onPressed: () => ref
                .read(playerProvider.notifier)
                .reloadLyrics(forceRefresh: true),
            child: const Text('Retry Lookup'),
          ),
        ],
      ),
    );
  }
}
