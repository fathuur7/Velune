import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/theme/velune_theme.dart';
import '../../providers/library_provider.dart';
import '../../providers/player_provider.dart';
import '../../providers/settings_provider.dart';
import '../screens/now_playing_screen.dart';
import 'velune_artwork.dart';

class MiniPlayerBar extends ConsumerWidget {
  const MiniPlayerBar({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final player = ref.watch(playerProvider);
    final track = player.currentTrack;
    if (track == null) return const SizedBox.shrink();

    final palette = ref.watch(activePaletteProvider);
    final isLiked = ref.watch(
      libraryProvider.select((l) => l.likedIds.contains(track.videoId)),
    );
    final progress = player.duration.inMilliseconds > 0
        ? (player.position.inMilliseconds / player.duration.inMilliseconds)
            .clamp(0.0, 1.0)
        : 0.0;

    return GestureDetector(
      onTap: () => openNowPlayingScreen(context),
      onVerticalDragEnd: (details) {
        if ((details.primaryVelocity ?? 0) < -220) {
          openNowPlayingScreen(context);
        }
      },
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 280),
        margin: const EdgeInsets.fromLTRB(10, 0, 10, 8),
        decoration: BoxDecoration(
          gradient: LinearGradient(
            begin: Alignment.centerLeft,
            end: Alignment.centerRight,
            colors: [
              Color.alphaBlend(
                palette.tonalMid.withValues(alpha: 0.55),
                VeluneColors.bgSurface,
              ),
              VeluneColors.bgSurface,
            ],
          ),
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: palette.pillBorder),
          boxShadow: [
            BoxShadow(
              color: Colors.black.withValues(alpha: 0.45),
              blurRadius: 18,
              offset: const Offset(0, 6),
            ),
          ],
        ),
        clipBehavior: Clip.antiAlias,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(10, 8, 6, 8),
              child: Row(
                children: [
                  Hero(
                    tag: 'velune_now_playing_art',
                    child: VeluneArtwork(
                      url: track.thumbnail,
                      size: 44,
                      radius: 9,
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
                            fontSize: 14,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        const SizedBox(height: 1),
                        Text(
                          track.artistDisplay,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(
                            color: VeluneColors.ink2,
                            fontSize: 12,
                          ),
                        ),
                      ],
                    ),
                  ),
                  IconButton(
                    icon: Icon(
                      isLiked
                          ? Icons.favorite_rounded
                          : Icons.favorite_border_rounded,
                      size: 20,
                      color: isLiked ? VeluneColors.likePink : VeluneColors.ink2,
                    ),
                    visualDensity: VisualDensity.compact,
                    onPressed: () =>
                        ref.read(libraryProvider.notifier).toggleLike(track),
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
                    IconButton(
                      icon: Icon(
                        player.isPlaying
                            ? Icons.pause_rounded
                            : Icons.play_arrow_rounded,
                        size: 28,
                        color: VeluneColors.ink1,
                      ),
                      visualDensity: VisualDensity.compact,
                      onPressed: () =>
                          ref.read(playerProvider.notifier).togglePlayPause(),
                    ),
                  IconButton(
                    icon: const Icon(
                      Icons.skip_next_rounded,
                      size: 24,
                      color: VeluneColors.ink2,
                    ),
                    visualDensity: VisualDensity.compact,
                    onPressed: () =>
                        ref.read(playerProvider.notifier).skipToNext(),
                  ),
                ],
              ),
            ),
            // Slim progress rail at bottom edge
            LinearProgressIndicator(
              value: progress,
              minHeight: 2.2,
              backgroundColor: Colors.white.withValues(alpha: 0.06),
              valueColor: AlwaysStoppedAnimation<Color>(palette.accent),
            ),
          ],
        ),
      ),
    );
  }
}
