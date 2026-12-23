import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/models/music_models.dart';
import '../../core/theme/velune_theme.dart';
import '../../core/utils/formatters.dart';
import '../../providers/browse_provider.dart';
import '../../providers/player_provider.dart';
import '../../providers/service_providers.dart';
import '../../providers/settings_provider.dart';
import '../widgets/onda_icons.dart';
import '../widgets/velune_artwork.dart';
import 'settings_screen.dart';

class FriendsScreen extends ConsumerWidget {
  const FriendsScreen({super.key});

  Future<void> _playFriendItem(
    BuildContext context,
    WidgetRef ref,
    FriendListenItem item,
  ) async {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text('Finding "${item.trackName}" on YouTube Music...')),
    );
    try {
      final res = await ref
          .read(innerTubeProvider)
          .search('${item.trackName} ${item.artistName}', 'songs');
      for (final sec in res.sections) {
        for (final bi in sec.items) {
          if (bi is SongBrowseItem) {
            await ref
                .read(playerProvider.notifier)
                .playTrack(bi.track, autoRadio: true);
            return;
          }
        }
      }
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('No matching track found')),
        );
      }
    } catch (e) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Lookup failed: $e')),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final asyncFeed = ref.watch(friendsFeedProvider);
    final palette = ref.watch(activePaletteProvider);

    return Scaffold(
      backgroundColor: Colors.transparent,
      appBar: AppBar(
        toolbarHeight: 68,
        titleSpacing: 18,
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'LISTENBRAINZ LIVE',
              style: ondaMastheadStyle(
                fontSize: 9.5,
                color: palette.accent,
                letterSpacing: 2.2,
              ),
            ),
            Text(
              'Friends',
              style: ondaEditorialStyle(fontSize: 27, letterSpacing: -0.6),
            ),
          ],
        ),
        actions: [
          Tooltip(
            message: 'Refresh',
            child: GestureDetector(
              onTap: () => ref.invalidate(friendsFeedProvider),
              child: Container(
                width: 36,
                height: 36,
                decoration: BoxDecoration(
                  color: VeluneColors.bgSurface.withValues(alpha: 0.78),
                  shape: BoxShape.circle,
                ),
                alignment: Alignment.center,
                child: const OndaIcon(
                  OndaGlyph.refresh,
                  size: 18,
                  color: VeluneColors.ink1,
                ),
              ),
            ),
          ),
          const SizedBox(width: 16),
        ],
      ),
      body: asyncFeed.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (err, _) => Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  '$err',
                  textAlign: TextAlign.center,
                  style: const TextStyle(color: VeluneColors.ink2),
                ),
                const SizedBox(height: 12),
                FilledButton(
                  onPressed: () => ref.invalidate(friendsFeedProvider),
                  child: const Text('Retry'),
                ),
              ],
            ),
          ),
        ),
        data: (feed) {
          if (feed == null) {
            return Center(
              child: Padding(
                padding: const EdgeInsets.all(28),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const OndaIcon(
                      OndaGlyph.friends,
                      size: 42,
                      color: VeluneColors.ink3,
                    ),
                    const SizedBox(height: 12),
                    const Text(
                      'Connect ListenBrainz',
                      style: TextStyle(
                        color: VeluneColors.ink1,
                        fontSize: 17,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(height: 6),
                    const Text(
                      'See what friends are listening to live and scrobble your plays automatically from Onda.',
                      textAlign: TextAlign.center,
                      style: TextStyle(color: VeluneColors.ink2, fontSize: 13),
                    ),
                    const SizedBox(height: 16),
                    FilledButton(
                      onPressed: () {
                        Navigator.of(context).push(
                          MaterialPageRoute(
                            builder: (_) => const SettingsScreen(),
                          ),
                        );
                      },
                      child: const Text('Open ListenBrainz Settings'),
                    ),
                  ],
                ),
              ),
            );
          }

          if (feed.items.isEmpty) {
            return Center(
              child: Text(
                'Signed in as ${feed.username} (${feed.followingCount} following).\nNo recent friend listens yet.',
                textAlign: TextAlign.center,
                style: const TextStyle(color: VeluneColors.ink2),
              ),
            );
          }

          return RefreshIndicator(
            color: palette.accent,
            onRefresh: () async => ref.invalidate(friendsFeedProvider),
            child: ListView.separated(
              padding: const EdgeInsets.fromLTRB(16, 10, 16, 175),
              itemCount: feed.items.length,
              separatorBuilder: (_, __) => const SizedBox(height: 10),
              itemBuilder: (_, i) {
                final item = feed.items[i];
                return InkWell(
                  onTap: () => _playFriendItem(context, ref, item),
                  borderRadius: BorderRadius.circular(20),
                  child: Container(
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(
                      color: VeluneColors.bgSurface,
                      borderRadius: BorderRadius.circular(20),
                      border: item.isPlayingNow
                          ? Border.all(color: palette.pillBorder)
                          : null,
                    ),
                    child: Row(
                      children: [
                        VeluneArtwork(
                          url: item.coverUrl,
                          size: 52,
                          radius: 10,
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  Text(
                                    item.username,
                                    style: TextStyle(
                                      color: item.isPlayingNow
                                          ? palette.accent
                                          : VeluneColors.ink2,
                                      fontSize: 12,
                                      fontWeight: FontWeight.w600,
                                    ),
                                  ),
                                  const SizedBox(width: 8),
                                  if (item.isPlayingNow)
                                    Container(
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 6,
                                        vertical: 2,
                                      ),
                                      decoration: BoxDecoration(
                                        color: VeluneColors.emerald
                                            .withValues(alpha: 0.16),
                                        borderRadius: BorderRadius.circular(99),
                                      ),
                                      child: const Text(
                                        'LIVE',
                                        style: TextStyle(
                                          color: VeluneColors.emerald,
                                          fontSize: 9.5,
                                          fontWeight: FontWeight.w700,
                                          letterSpacing: 0.8,
                                        ),
                                      ),
                                    )
                                  else
                                    Text(
                                      formatRelativeTime(item.listenedAt),
                                      style: const TextStyle(
                                        color: VeluneColors.ink3,
                                        fontSize: 11,
                                      ),
                                    ),
                                ],
                              ),
                              const SizedBox(height: 3),
                              Text(
                                item.trackName,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  color: VeluneColors.ink1,
                                  fontSize: 14.5,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                              Text(
                                item.artistName,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  color: VeluneColors.ink2,
                                  fontSize: 12.5,
                                ),
                              ),
                            ],
                          ),
                        ),
                        const Icon(
                          Icons.play_circle_outline_rounded,
                          color: VeluneColors.ink2,
                          size: 26,
                        ),
                      ],
                    ),
                  ),
                );
              },
            ),
          );
        },
      ),
    );
  }
}
