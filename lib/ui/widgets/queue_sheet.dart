import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/theme/velune_theme.dart';
import '../../providers/player_provider.dart';
import '../../providers/settings_provider.dart';
import 'velune_artwork.dart';

Future<void> showQueueSheet(BuildContext context) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    backgroundColor: VeluneColors.bgSurface,
    builder: (_) => const _QueueSheet(),
  );
}

class _QueueSheet extends ConsumerWidget {
  const _QueueSheet();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final player = ref.watch(playerProvider);
    final settings = ref.watch(settingsProvider);
    final palette = ref.watch(activePaletteProvider);

    return DraggableScrollableSheet(
      initialChildSize: 0.72,
      minChildSize: 0.4,
      maxChildSize: 0.92,
      expand: false,
      builder: (_, scrollCtrl) {
        return Column(
          children: [
            const SizedBox(height: 10),
            Container(
              width: 36,
              height: 4,
              decoration: BoxDecoration(
                color: VeluneColors.ink3.withValues(alpha: 0.4),
                borderRadius: BorderRadius.circular(2),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(18, 12, 12, 6),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          'Up Next',
                          style: TextStyle(
                            fontSize: 18,
                            fontWeight: FontWeight.w600,
                            color: VeluneColors.ink1,
                          ),
                        ),
                        Text(
                          '${player.queue.length} tracks · Drag handle to reorder',
                          style: const TextStyle(
                            fontSize: 12,
                            color: VeluneColors.ink2,
                          ),
                        ),
                      ],
                    ),
                  ),
                  if (player.radioLoading)
                    Padding(
                      padding: const EdgeInsets.only(right: 8),
                      child: SizedBox(
                        width: 16,
                        height: 16,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: palette.accent,
                        ),
                      ),
                    ),
                  TextButton(
                    onPressed: player.queue.length > 1
                        ? () => ref
                            .read(playerProvider.notifier)
                            .clearUpcomingQueue()
                        : null,
                    child: const Text('Clear'),
                  ),
                ],
              ),
            ),
            Container(
              margin: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
              decoration: BoxDecoration(
                color: VeluneColors.bgMain,
                borderRadius: BorderRadius.circular(18),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: const [
                        Text(
                          'Autoplay (YouTube Music Radio)',
                          style: TextStyle(
                            color: VeluneColors.ink1,
                            fontSize: 13.5,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        Text(
                          'Keep playing similar songs automatically',
                          style: TextStyle(
                            color: VeluneColors.ink2,
                            fontSize: 11.5,
                          ),
                        ),
                      ],
                    ),
                  ),
                  Switch(
                    value: settings.autoplayEnabled,
                    onChanged: (v) {
                      ref
                          .read(settingsProvider.notifier)
                          .update((s) => s.copyWith(autoplayEnabled: v));
                    },
                  ),
                ],
              ),
            ),
            const SizedBox(height: 4),
            Expanded(
              child: player.queue.isEmpty
                  ? const Center(
                      child: Text(
                        'Queue is empty',
                        style: TextStyle(color: VeluneColors.ink2),
                      ),
                    )
                  : ReorderableListView.builder(
                      scrollController: scrollCtrl,
                      padding: EdgeInsets.fromLTRB(
                        10,
                        4,
                        10,
                        28 + MediaQuery.of(context).padding.bottom,
                      ),
                      itemCount: player.queue.length,
                      onReorder: (oldIndex, newIndex) => ref
                          .read(playerProvider.notifier)
                          .reorderQueue(oldIndex, newIndex),
                      itemBuilder: (_, i) {
                        final t = player.queue[i];
                        final isCurrent = i == player.currentIndex;
                        return ListTile(
                          key: ValueKey('${t.videoId}_$i'),
                          contentPadding: const EdgeInsets.symmetric(
                            horizontal: 8,
                            vertical: 2,
                          ),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(12),
                          ),
                          tileColor: isCurrent ? palette.pillBg : null,
                          leading: VeluneArtwork(
                            url: t.thumbnail,
                            size: 44,
                            radius: 8,
                          ),
                          title: Text(
                            t.title,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              color: isCurrent
                                  ? palette.accent
                                  : VeluneColors.ink1,
                              fontWeight: FontWeight.w600,
                              fontSize: 14,
                            ),
                          ),
                          subtitle: Text(
                            t.artistDisplay,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              color: VeluneColors.ink2,
                              fontSize: 12,
                            ),
                          ),
                          trailing: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              if (!isCurrent)
                                IconButton(
                                  icon: const Icon(
                                    Icons.close_rounded,
                                    size: 18,
                                    color: VeluneColors.ink3,
                                  ),
                                  visualDensity: VisualDensity.compact,
                                  onPressed: () => ref
                                      .read(playerProvider.notifier)
                                      .removeFromQueue(i),
                                ),
                              ReorderableDragStartListener(
                                index: i,
                                child: const Padding(
                                  padding: EdgeInsets.all(6),
                                  child: Icon(
                                    Icons.drag_handle_rounded,
                                    size: 20,
                                    color: VeluneColors.ink3,
                                  ),
                                ),
                              ),
                            ],
                          ),
                          onTap: () => ref
                              .read(playerProvider.notifier)
                              .playQueueIndex(i),
                        );
                      },
                    ),
            ),
          ],
        );
      },
    );
  }
}
