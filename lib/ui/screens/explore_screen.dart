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
    final topPad = MediaQuery.of(context).padding.top;
    final visibleSections =
        feed.sections.where((s) => s.items.isNotEmpty).toList();

    return RefreshIndicator(
      color: palette.accent,
      backgroundColor: VeluneColors.bgElevated,
      onRefresh: () => ref.read(exploreFeedProvider.notifier).load(),
      child: CustomScrollView(
        slivers: [
          SliverToBoxAdapter(
            child: Padding(
              padding: EdgeInsets.fromLTRB(18, topPad + 16, 18, 18),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'DISCOVER & CHARTS',
                    style: ondaMastheadStyle(
                      fontSize: 10,
                      color: palette.accent,
                      letterSpacing: 2.2,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    'Explore',
                    style: ondaEditorialStyle(
                      fontSize: 32,
                      fontWeight: FontWeight.w600,
                      letterSpacing: -0.9,
                    ),
                  ),
                  const SizedBox(height: 14),
                  const Divider(
                    height: 1,
                    thickness: 1,
                    color: VeluneColors.hairline,
                  ),
                ],
              ),
            ),
          ),
          if (feed.loading && feed.sections.isEmpty)
            SliverFillRemaining(
              hasScrollBody: false,
              child: Center(
                child: CircularProgressIndicator(color: palette.accent),
              ),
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
                (_, i) => ShelfSectionView(
                  section: visibleSections[i],
                  sectionIndex: i,
                ),
                childCount: visibleSections.length,
              ),
            ),
            const SliverToBoxAdapter(child: SizedBox(height: 180)),
          ],
        ],
      ),
    );
  }
}
