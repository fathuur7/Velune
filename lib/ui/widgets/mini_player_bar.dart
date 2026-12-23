import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/theme/velune_theme.dart';
import '../../providers/player_provider.dart';
import '../../providers/settings_provider.dart';
import '../screens/now_playing_screen.dart';
import 'onda_icons.dart';
import 'velune_artwork.dart';

class MiniPlayerBar extends ConsumerStatefulWidget {
  const MiniPlayerBar({super.key});

  @override
  ConsumerState<MiniPlayerBar> createState() => _MiniPlayerBarState();
}

class _MiniPlayerBarState extends ConsumerState<MiniPlayerBar>
    with SingleTickerProviderStateMixin {
  late final AnimationController _spinCtrl;

  @override
  void initState() {
    super.initState();
    _spinCtrl = AnimationController(
      vsync: this,
      duration: const Duration(seconds: 16),
    );
  }

  @override
  void dispose() {
    _spinCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final player = ref.watch(playerProvider);
    final track = player.currentTrack;
    if (track == null) {
      if (_spinCtrl.isAnimating) _spinCtrl.stop();
      return const SizedBox.shrink();
    }

    if (player.isPlaying && !_spinCtrl.isAnimating) {
      _spinCtrl.repeat();
    } else if (!player.isPlaying && _spinCtrl.isAnimating) {
      _spinCtrl.stop();
    }

    final palette = ref.watch(activePaletteProvider);
    final progress = player.duration.inMilliseconds > 0
        ? (player.position.inMilliseconds / player.duration.inMilliseconds)
            .clamp(0.0, 1.0)
        : 0.0;

    return GestureDetector(
      onTap: () => openNowPlayingScreen(context),
      onVerticalDragEnd: (details) {
        if ((details.primaryVelocity ?? 0) < -180) {
          openNowPlayingScreen(context);
        }
      },
      onHorizontalDragEnd: (details) {
        final v = details.primaryVelocity ?? 0;
        if (v < -280) {
          ref.read(playerProvider.notifier).skipToNext();
        } else if (v > 280) {
          ref.read(playerProvider.notifier).skipToPrevious();
        }
      },
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 300),
        margin: const EdgeInsets.fromLTRB(16, 0, 16, 9),
        decoration: BoxDecoration(
          gradient: LinearGradient(
            begin: Alignment.centerLeft,
            end: Alignment.centerRight,
            colors: [
              Color.alphaBlend(
                palette.tonalHi.withValues(alpha: 0.78),
                VeluneColors.bgSurface,
              ),
              Color.alphaBlend(
                palette.tonalMid.withValues(alpha: 0.58),
                VeluneColors.bgDock,
              ),
            ],
          ),
          borderRadius: BorderRadius.circular(999),
          boxShadow: [
            BoxShadow(
              color: Colors.black.withValues(alpha: 0.52),
              blurRadius: 24,
              offset: const Offset(0, 8),
            ),
          ],
        ),
        clipBehavior: Clip.antiAlias,
        child: Stack(
          children: [
            // Thin top-edge progress filament
            Positioned(
              top: 0,
              left: 22,
              right: 22,
              child: ClipRRect(
                borderRadius: BorderRadius.circular(2),
                child: LinearProgressIndicator(
                  value: progress,
                  minHeight: 2.0,
                  backgroundColor: Colors.white.withValues(alpha: 0.06),
                  valueColor: AlwaysStoppedAnimation<Color>(palette.accent),
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(7, 7, 8, 7),
              child: Row(
                children: [
                  // Rotating vinyl-disc artwork with center spindle dot
                  Hero(
                    tag: 'onda_now_playing_art',
                    child: AnimatedBuilder(
                      animation: _spinCtrl,
                      builder: (_, child) => Transform.rotate(
                        angle: _spinCtrl.value * math.pi * 2,
                        child: child,
                      ),
                      child: Stack(
                        alignment: Alignment.center,
                        children: [
                          Container(
                            padding: const EdgeInsets.all(2),
                            decoration: BoxDecoration(
                              shape: BoxShape.circle,
                              border: Border.all(
                                color: palette.accent.withValues(alpha: 0.45),
                                width: 1.2,
                              ),
                            ),
                            child: VeluneArtwork(
                              url: track.thumbnail,
                              size: 40,
                              circular: true,
                            ),
                          ),
                          Container(
                            width: 9,
                            height: 9,
                            decoration: BoxDecoration(
                              color: VeluneColors.bgBase,
                              shape: BoxShape.circle,
                              border: Border.all(
                                color: Colors.white.withValues(alpha: 0.35),
                                width: 1,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(width: 11),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          track.title,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(
                            color: VeluneColors.ink1,
                            fontSize: 13.5,
                            fontWeight: FontWeight.w700,
                            letterSpacing: -0.2,
                          ),
                        ),
                        const SizedBox(height: 1),
                        Text(
                          track.artistDisplay,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            color: palette.accent.withValues(alpha: 0.85),
                            fontSize: 11.5,
                            fontWeight: FontWeight.w500,
                          ),
                        ),
                      ],
                    ),
                  ),
                  if (player.isLoadingTrack || player.isBuffering)
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 10),
                      child: SizedBox(
                        width: 20,
                        height: 20,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: palette.accent,
                        ),
                      ),
                    )
                  else
                    GestureDetector(
                      onTap: () =>
                          ref.read(playerProvider.notifier).togglePlayPause(),
                      child: Container(
                        width: 38,
                        height: 38,
                        decoration: BoxDecoration(
                          color: palette.accent,
                          shape: BoxShape.circle,
                        ),
                        alignment: Alignment.center,
                        child: OndaIcon(
                          player.isPlaying ? OndaGlyph.pause : OndaGlyph.play,
                          size: 19,
                          color: VeluneColors.bgBase,
                        ),
                      ),
                    ),
                  IconButton(
                    icon: const OndaIcon(
                      OndaGlyph.next,
                      size: 19,
                      color: VeluneColors.ink1,
                    ),
                    visualDensity: VisualDensity.compact,
                    onPressed: () =>
                        ref.read(playerProvider.notifier).skipToNext(),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
