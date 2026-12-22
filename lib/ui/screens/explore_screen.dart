import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/theme/velune_theme.dart';
import '../../providers/browse_provider.dart';
import '../../providers/settings_provider.dart';
import '../widgets/media_card.dart';

class ExploreScreen extends ConsumerWidget {
  const ExploreScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final feed = ref.watch(exploreFeedProvider);
    final palette = ref.watch(activePaletteProvider);

    return RefreshIndicator(
      color: palette.accent,
      backgroundColor: VeluneColors.bgElevated,
      onRefresh: () => ref.read(exploreFeedProvider.notifier).load(),
      child: CustomScrollView(
        slivers: [
          SliverAppBar(
            floating: true,
            snap: true,
            backgroundColor: VeluneColors.bgBase.withValues(alpha: 0.92),
            title: const Text('Explore & Charts'),
          ),
          if (feed.loading && feed.sections.isEmpty)
            const SliverFillRemaining(
              hasScrollBody: false,
              child: Center(child: CircularProgressIndicator()),
            )
          else if (feed.error != null && feed.sections.isEmpty)
            SliverFillRemaining(
              hasScrollBody: false,
              child: Center(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Text(
                      'Could not load Explore feed',
                      style: TextStyle(color: VeluneColors.ink1, fontSize: 15),
                    ),
                    const SizedBox(height: 10),
                    FilledButton(
                      onPressed: () =>
                          ref.read(exploreFeedProvider.notifier).load(),
                      child: const Text('Retry'),
                    ),
                  ],
                ),
              ),
            )
          else ...[
            SliverList(
              delegate: SliverChildBuilderDelegate(
                (_, i) => ShelfSectionView(section: feed.sections[i]),
                childCount: feed.sections.length,
              ),
            ),
            const SliverToBoxAdapter(child: SizedBox(height: 110)),
          ],
        ],
      ),
    );
  }
}
