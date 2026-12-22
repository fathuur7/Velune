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
import '../widgets/queue_sheet.dart';
import '../widgets/share_card_sheet.dart';
import '../widgets/squiggly_slider.dart';
import '../widgets/track_tile.dart';
import '../widgets/velune_artwork.dart';
import 'detail_screens.dart';

Future<void> openNowPlayingScreen(BuildContext context) {
  return Navigator.of(context).push(
    PageRouteBuilder<void>(
      opaque: true,
      transitionDuration: const Duration(milliseconds: 280),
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
    final activeLine = (activeIdx >= 0 && activeIdx < player.lyrics.lines.length)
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
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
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

    return Scaffold(
      body: AnimatedContainer(
        duration: const Duration(milliseconds: 500),
        decoration: BoxDecoration(
          gradient: LinearGradient(
            begin: Alignment.topCenter,
            end: Alignment.bottomCenter,
            colors: [
              palette.tonalHi,
              palette.tonalMid,
              palette.tonalLo,
              VeluneColors.bgBase,
            ],
            stops: const [0.0, 0.34, 0.72, 1.0],
          ),
        ),
        child: SafeArea(
          child: Column(
            children: [
              // Top bar + Song / MV / Lyrics segmented switcher
              Padding(
                padding: const EdgeInsets.fromLTRB(8, 6, 8, 6),
                child: Row(
                  children: [
                    IconButton(
                      icon: const Icon(
                        Icons.keyboard_arrow_down_rounded,
                        size: 30,
                      ),
                      onPressed: () => Navigator.of(context).pop(),
                    ),
                    Expanded(
                      child: Center(
                        child: Container(
                          padding: const EdgeInsets.all(3),
                          decoration: BoxDecoration(
                            color: Colors.black.withValues(alpha: 0.28),
                            borderRadius: BorderRadius.circular(999),
                            border: Border.all(
                              color: Colors.white.withValues(alpha: 0.09),
                            ),
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              _ModeTab(
                                label: 'Song',
                                selected: _stageMode == _StageMode.artwork,
                                accent: palette.accent,
                                onTap: () => _setMode(_StageMode.artwork),
                              ),
                              _ModeTab(
                                label: 'MV',
                                selected: _stageMode == _StageMode.mv,
                                accent: palette.accent,
                                onTap: () => _setMode(_StageMode.mv),
                              ),
                              _ModeTab(
                                label: 'Lyrics',
                                selected: _stageMode == _StageMode.lyrics,
                                accent: palette.accent,
                                onTap: () => _setMode(_StageMode.lyrics),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                    IconButton(
                      icon: const Icon(Icons.more_horiz_rounded, size: 24),
                      onPressed: () => showTrackActionsSheet(context, ref, track),
                    ),
                  ],
                ),
              ),

              // Main dynamic stage
              Expanded(
                child: AnimatedSwitcher(
                  duration: const Duration(milliseconds: 240),
                  child: switch (_stageMode) {
                    _StageMode.artwork => _ArtworkStage(
                        key: const ValueKey('artwork'),
                        track: track,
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

              // Bottom transport & metadata deck
              Padding(
                padding: const EdgeInsets.fromLTRB(22, 6, 22, 14),
                child: Column(
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                track.title,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  color: VeluneColors.ink1,
                                  fontSize: 20,
                                  fontWeight: FontWeight.w700,
                                  letterSpacing: -0.2,
                                ),
                              ),
                              const SizedBox(height: 2),
                              GestureDetector(
                                onTap: () {
                                  final bid = track.artists
                                      .where((a) => a.browseId != null)
                                      .firstOrNull
                                      ?.browseId;
                                  if (bid != null) {
                                    Navigator.of(context).push(
                                      MaterialPageRoute(
                                        builder: (_) =>
                                            ArtistDetailScreen(browseId: bid),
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
                                    fontSize: 14,
                                    fontWeight: FontWeight.w500,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                        if (dlProg != null)
                          Padding(
                            padding: const EdgeInsets.symmetric(horizontal: 10),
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
                            icon: Icon(
                              isPinned
                                  ? Icons.offline_pin_rounded
                                  : Icons.download_outlined,
                              color: isPinned ? palette.accent : VeluneColors.ink2,
                              size: 22,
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
                          icon: Icon(
                            isLiked
                                ? Icons.favorite_rounded
                                : Icons.favorite_border_rounded,
                            color: isLiked
                                ? VeluneColors.likePink
                                : VeluneColors.ink2,
                            size: 24,
                          ),
                          onPressed: () => ref
                              .read(libraryProvider.notifier)
                              .toggleLike(track),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),

                    // Squiggly waveform seekbar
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
                          style: veluneMonoStyle(fontSize: 11.5),
                        ),
                        if (player.currentStream != null)
                          Text(
                            _streamBadge(player.currentStream!),
                            style: veluneMonoStyle(
                              fontSize: 10,
                              color: VeluneColors.ink3,
                            ),
                          ),
                        Text(
                          formatDuration(player.duration),
                          style: veluneMonoStyle(fontSize: 11.5),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),

                    // Primary transport controls
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        IconButton(
                          icon: Icon(
                            Icons.shuffle_rounded,
                            size: 22,
                            color: player.shuffle
                                ? palette.accent
                                : VeluneColors.ink2,
                          ),
                          onPressed: () =>
                              ref.read(playerProvider.notifier).toggleShuffle(),
                        ),
                        IconButton(
                          icon: const Icon(
                            Icons.skip_previous_rounded,
                            size: 34,
                            color: VeluneColors.ink1,
                          ),
                          onPressed: () => ref
                              .read(playerProvider.notifier)
                              .skipToPrevious(),
                        ),
                        GestureDetector(
                          onTap: () => ref
                              .read(playerProvider.notifier)
                              .togglePlayPause(),
                          child: Container(
                            width: 66,
                            height: 66,
                            decoration: BoxDecoration(
                              shape: BoxShape.circle,
                              color: VeluneColors.ink1,
                              boxShadow: [
                                BoxShadow(
                                  color: Colors.black.withValues(alpha: 0.35),
                                  blurRadius: 16,
                                  offset: const Offset(0, 6),
                                ),
                              ],
                            ),
                            alignment: Alignment.center,
                            child: (player.isLoadingTrack || player.isBuffering)
                                ? const SizedBox(
                                    width: 24,
                                    height: 24,
                                    child: CircularProgressIndicator(
                                      strokeWidth: 2.5,
                                      color: VeluneColors.bgBase,
                                    ),
                                  )
                                : Icon(
                                    player.isPlaying
                                        ? Icons.pause_rounded
                                        : Icons.play_arrow_rounded,
                                    size: 36,
                                    color: VeluneColors.bgBase,
                                  ),
                          ),
                        ),
                        IconButton(
                          icon: const Icon(
                            Icons.skip_next_rounded,
                            size: 34,
                            color: VeluneColors.ink1,
                          ),
                          onPressed: () =>
                              ref.read(playerProvider.notifier).skipToNext(),
                        ),
                        IconButton(
                          icon: Icon(
                            player.repeat == RepeatMode.one
                                ? Icons.repeat_one_rounded
                                : Icons.repeat_rounded,
                            size: 22,
                            color: player.repeat != RepeatMode.off
                                ? palette.accent
                                : VeluneColors.ink2,
                          ),
                          onPressed: () => ref
                              .read(playerProvider.notifier)
                              .cycleRepeatMode(),
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),

                    // Utility row: EQ/Sleep, Share Card, Radio, Queue
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceAround,
                      children: [
                        _UtilityButton(
                          icon: Icons.equalizer_rounded,
                          label: settings.eqEnabled ? 'EQ On' : 'Audio',
                          active: settings.eqEnabled ||
                              player.sleepTimer is! SleepTimerOff,
                          accent: palette.accent,
                          onTap: () => showAudioStudioSheet(context),
                        ),
                        _UtilityButton(
                          icon: Icons.radio_rounded,
                          label: 'Radio',
                          active: false,
                          accent: palette.accent,
                          onTap: () => ref
                              .read(playerProvider.notifier)
                              .startRadioFromTrack(track),
                        ),
                        _UtilityButton(
                          icon: Icons.ios_share_rounded,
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
                        _UtilityButton(
                          icon: Icons.queue_music_rounded,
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

class _ModeTab extends StatelessWidget {
  final String label;
  final bool selected;
  final Color accent;
  final VoidCallback onTap;

  const _ModeTab({
    required this.label,
    required this.selected,
    required this.accent,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      onTap: onTap,
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 180),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
        decoration: BoxDecoration(
          color: selected ? accent.withValues(alpha: 0.2) : Colors.transparent,
          borderRadius: BorderRadius.circular(999),
        ),
        child: Text(
          label,
          style: TextStyle(
            color: selected ? accent : VeluneColors.ink2,
            fontSize: 12.5,
            fontWeight: FontWeight.w600,
          ),
        ),
      ),
    );
  }
}

class _UtilityButton extends StatelessWidget {
  final IconData icon;
  final String label;
  final bool active;
  final Color accent;
  final VoidCallback onTap;

  const _UtilityButton({
    required this.icon,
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
      borderRadius: BorderRadius.circular(10),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 20, color: color),
            const SizedBox(height: 3),
            Text(
              label,
              style: TextStyle(
                color: color,
                fontSize: 11,
                fontWeight: FontWeight.w500,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _ArtworkStage extends StatelessWidget {
  final Track track;
  final LyricLine? activeLine;
  final bool showRomanized;
  final TonalPalette palette;
  final VoidCallback onTapLyrics;

  const _ArtworkStage({
    super.key,
    required this.track,
    required this.activeLine,
    required this.showRomanized,
    required this.palette,
    required this.onTapLyrics,
  });

  @override
  Widget build(BuildContext context) {
    final size = (MediaQuery.of(context).size.width - 68).clamp(210.0, 340.0);
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 24),
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Container(
            padding: const EdgeInsets.all(6),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(24),
              color: Colors.white.withValues(alpha: 0.05),
              border: Border.all(color: Colors.white.withValues(alpha: 0.08)),
              boxShadow: [
                BoxShadow(
                  color: Colors.black.withValues(alpha: 0.48),
                  blurRadius: 36,
                  offset: const Offset(0, 18),
                ),
              ],
            ),
            child: Hero(
              tag: 'velune_now_playing_art',
              child: VeluneArtwork(
                url: track.thumbnail,
                size: size,
                radius: 19,
              ),
            ),
          ),
          if (activeLine != null) ...[
            const SizedBox(height: 20),
            GestureDetector(
              onTap: onTapLyrics,
              child: Container(
                width: double.infinity,
                padding:
                    const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                decoration: BoxDecoration(
                  color: Colors.black.withValues(alpha: 0.24),
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: Colors.white.withValues(alpha: 0.07)),
                ),
                child: Column(
                  children: [
                    Text(
                      activeLine!.text,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      textAlign: TextAlign.center,
                      style: const TextStyle(
                        color: VeluneColors.ink1,
                        fontSize: 14,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    if (showRomanized && activeLine!.romanized != null) ...[
                      const SizedBox(height: 3),
                      Text(
                        activeLine!.romanized!,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        textAlign: TextAlign.center,
                        style: TextStyle(
                          color: palette.accent,
                          fontSize: 12,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ),
          ],
        ],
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
  });

  @override
  Widget build(BuildContext context) {
    final ctrl = player.mvController;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 18),
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          AspectRatio(
            aspectRatio: 16 / 9,
            child: Container(
              decoration: BoxDecoration(
                color: Colors.black,
                borderRadius: BorderRadius.circular(18),
                border: Border.all(color: Colors.white.withValues(alpha: 0.1)),
              ),
              clipBehavior: Clip.antiAlias,
              child: Stack(
                fit: StackFit.expand,
                children: [
                  if (ctrl != null && ctrl.value.isInitialized)
                    FittedBox(
                      fit: BoxFit.cover,
                      child: SizedBox(
                        width: ctrl.value.size.width,
                        height: ctrl.value.size.height,
                        child: VideoPlayer(ctrl),
                      ),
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
                  // Top-right MV toolbar (quality + Android PiP)
                  Positioned(
                    top: 10,
                    right: 10,
                    child: Row(
                      children: [
                        GestureDetector(
                          onTap: onCycleQuality,
                          child: Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 9,
                              vertical: 4,
                            ),
                            decoration: BoxDecoration(
                              color: Colors.black.withValues(alpha: 0.65),
                              borderRadius: BorderRadius.circular(999),
                              border: Border.all(
                                color: Colors.white.withValues(alpha: 0.15),
                              ),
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
                              padding: const EdgeInsets.all(5),
                              decoration: BoxDecoration(
                                color: Colors.black.withValues(alpha: 0.65),
                                shape: BoxShape.circle,
                                border: Border.all(
                                  color: Colors.white.withValues(alpha: 0.15),
                                ),
                              ),
                              child: const Icon(
                                Icons.picture_in_picture_alt_rounded,
                                size: 16,
                                color: Colors.white,
                              ),
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                  if (player.mvInfo?.isCounterpart == true)
                    Positioned(
                      top: 10,
                      left: 10,
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 8,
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
  int _lastScrolledIdx = -1;

  @override
  void didUpdateWidget(covariant _LyricsStage oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.activeIndex != _lastScrolledIdx &&
        widget.activeIndex >= 0 &&
        _scrollCtrl.hasClients) {
      _lastScrolledIdx = widget.activeIndex;
      final target = (widget.activeIndex * 68.0 - 110.0)
          .clamp(0.0, _scrollCtrl.position.maxScrollExtent);
      _scrollCtrl.animateTo(
        target,
        duration: const Duration(milliseconds: 340),
        curve: Curves.easeOutCubic,
      );
    }
  }

  @override
  void dispose() {
    _scrollCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final providers = const [
      ('auto', 'Auto'),
      ('betterlyrics', 'BetterLyrics'),
      ('lrclib', 'LRCLIB'),
      ('ytmusic', 'YouTube'),
    ];

    return Column(
      children: [
        // Lyrics controls strip
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 4),
          child: Row(
            children: [
              for (final (key, label) in providers)
                Padding(
                  padding: const EdgeInsets.only(right: 6),
                  child: ChoiceChip(
                    label: Text(label),
                    selected: widget.settings.preferredLyricsProvider == key,
                    showCheckmark: false,
                    visualDensity: VisualDensity.compact,
                    backgroundColor: Colors.black.withValues(alpha: 0.25),
                    selectedColor: widget.palette.pillBg,
                    side: BorderSide(
                      color: widget.settings.preferredLyricsProvider == key
                          ? widget.palette.pillBorder
                          : Colors.white.withValues(alpha: 0.08),
                    ),
                    labelStyle: TextStyle(
                      color: widget.settings.preferredLyricsProvider == key
                          ? widget.palette.accent
                          : VeluneColors.ink2,
                      fontSize: 11.5,
                    ),
                    onSelected: (_) => ref
                        .read(playerProvider.notifier)
                        .reloadLyrics(provider: key, forceRefresh: true),
                  ),
                ),
              const SizedBox(width: 4),
              FilterChip(
                label: const Text('Romaji'),
                selected: widget.settings.showRomanizedLyrics,
                showCheckmark: false,
                visualDensity: VisualDensity.compact,
                selectedColor: widget.palette.pillBg,
                labelStyle: TextStyle(
                  color: widget.settings.showRomanizedLyrics
                      ? widget.palette.accent
                      : VeluneColors.ink2,
                  fontSize: 11.5,
                ),
                onSelected: (v) => ref
                    .read(settingsProvider.notifier)
                    .update((s) => s.copyWith(showRomanizedLyrics: v)),
              ),
              const SizedBox(width: 6),
              _offsetChip(ref, -100, '-0.1s'),
              const SizedBox(width: 4),
              Text(
                '${widget.settings.lyricsOffsetMs}ms',
                style: veluneMonoStyle(fontSize: 10.5, color: VeluneColors.ink2),
              ),
              const SizedBox(width: 4),
              _offsetChip(ref, 100, '+0.1s'),
            ],
          ),
        ),
        const SizedBox(height: 6),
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
          border: Border.all(color: Colors.white.withValues(alpha: 0.08)),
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
      return ListView.builder(
        controller: _scrollCtrl,
        padding: const EdgeInsets.fromLTRB(24, 18, 24, 90),
        itemCount: widget.lyrics.lines.length + 1,
        itemBuilder: (_, i) {
          if (i == widget.lyrics.lines.length) {
            return Padding(
              padding: const EdgeInsets.only(top: 20),
              child: Text(
                'Source: ${widget.lyrics.provider} · Tap line to seek · Long press to share',
                style: const TextStyle(color: VeluneColors.ink3, fontSize: 11.5),
              ),
            );
          }
          final line = widget.lyrics.lines[i];
          final isActive = i == widget.activeIndex;
          final isPast = widget.activeIndex >= 0 && i < widget.activeIndex;

          return InkWell(
            onTap: () => ref
                .read(playerProvider.notifier)
                .seek(Duration(milliseconds: line.startMs)),
            onLongPress: () => showShareCardSheet(
              context,
              track: widget.track,
              lyricQuote: line.text,
              romanizedQuote:
                  widget.settings.showRomanizedLyrics ? line.romanized : null,
            ),
            borderRadius: BorderRadius.circular(12),
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 6),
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
                                : VeluneColors.ink1.withValues(alpha: 0.36),
                            fontSize: 22,
                            fontWeight: FontWeight.w700,
                            height: 1.3,
                          ),
                        );
                      }).toList(),
                    )
                  else
                    AnimatedDefaultTextStyle(
                      duration: const Duration(milliseconds: 180),
                      style: TextStyle(
                        color: isActive
                            ? VeluneColors.ink1
                            : (isPast
                                ? VeluneColors.ink1.withValues(alpha: 0.42)
                                : VeluneColors.ink1.withValues(alpha: 0.56)),
                        fontSize: isActive ? 22 : 18.5,
                        fontWeight:
                            isActive ? FontWeight.w700 : FontWeight.w600,
                        height: 1.3,
                      ),
                      child: Text(line.text),
                    ),
                  if (widget.settings.showRomanizedLyrics &&
                      line.romanized != null) ...[
                    const SizedBox(height: 3),
                    Text(
                      line.romanized!,
                      style: TextStyle(
                        color: isActive
                            ? widget.palette.accent
                            : VeluneColors.ink2.withValues(alpha: 0.65),
                        fontSize: isActive ? 13.5 : 12,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                  ],
                ],
              ),
            ),
          );
        },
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
