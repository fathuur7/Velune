import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/theme/velune_theme.dart';
import '../../providers/browse_provider.dart';
import '../../providers/library_provider.dart';
import '../../providers/settings_provider.dart';
import '../widgets/media_card.dart';
import '../widgets/ytm_login_sheet.dart';
import 'settings_screen.dart';

const List<String> _moods = [
  'All',
  'Relax',
  'Romance',
  'Feel good',
  'Sleep',
  'Focus',
  'Party',
  'Sad',
  'Energize',
];

class HomeScreen extends ConsumerStatefulWidget {
  const HomeScreen({super.key});

  @override
  ConsumerState<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends ConsumerState<HomeScreen> {
  final ScrollController _scrollCtrl = ScrollController();

  @override
  void initState() {
    super.initState();
    _scrollCtrl.addListener(_onScroll);
  }

  void _onScroll() {
    if (_scrollCtrl.position.pixels >=
        _scrollCtrl.position.maxScrollExtent - 500) {
      ref.read(homeFeedProvider.notifier).loadMore();
    }
  }

  @override
  void dispose() {
    _scrollCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final feed = ref.watch(homeFeedProvider);
    final palette = ref.watch(activePaletteProvider);
    final account = ref.watch(libraryProvider.select((l) => l.account));

    return RefreshIndicator(
      color: palette.accent,
      backgroundColor: VeluneColors.bgElevated,
      onRefresh: () => ref.read(homeFeedProvider.notifier).load(),
      child: CustomScrollView(
        controller: _scrollCtrl,
        slivers: [
          SliverAppBar(
            floating: true,
            snap: true,
            backgroundColor: VeluneColors.bgBase.withValues(alpha: 0.92),
            title: Row(
              children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(8),
                  child: Image.asset(
                    'assets/icon/velune_icon.png',
                    width: 28,
                    height: 28,
                  ),
                ),
                const SizedBox(width: 10),
                const Text('Velune'),
              ],
            ),
            actions: [
              IconButton(
                tooltip: account != null ? account.name : 'YouTube Music Account',
                icon: account?.avatarUrl != null
                    ? CircleAvatar(
                        radius: 13,
                        backgroundImage: NetworkImage(account!.avatarUrl!),
                      )
                    : const Icon(Icons.account_circle_outlined, size: 24),
                onPressed: () => showYtmAccountSheet(context),
              ),
              IconButton(
                tooltip: 'Settings',
                icon: const Icon(Icons.tune_rounded, size: 22),
                onPressed: () {
                  Navigator.of(context).push(
                    MaterialPageRoute(builder: (_) => const SettingsScreen()),
                  );
                },
              ),
              const SizedBox(width: 4),
            ],
          ),
          SliverToBoxAdapter(
            child: SizedBox(
              height: 48,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
                itemCount: _moods.length,
                separatorBuilder: (_, __) => const SizedBox(width: 8),
                itemBuilder: (_, i) {
                  final mood = _moods[i];
                  final selected = (mood == 'All' && feed.activeMood == null) ||
                      feed.activeMood == mood;
                  return ChoiceChip(
                    label: Text(mood),
                    selected: selected,
                    showCheckmark: false,
                    backgroundColor: VeluneColors.bgSurface,
                    selectedColor: palette.pillBg,
                    side: BorderSide(
                      color:
                          selected ? palette.pillBorder : VeluneColors.hairline,
                    ),
                    labelStyle: TextStyle(
                      color: selected ? palette.accent : VeluneColors.ink2,
                      fontSize: 12.5,
                      fontWeight: FontWeight.w600,
                    ),
                    onSelected: (_) {
                      if (mood == 'All') {
                        ref.read(homeFeedProvider.notifier).load(clearMood: true);
                      } else {
                        ref.read(homeFeedProvider.notifier).load(mood: mood);
                      }
                    },
                  );
                },
              ),
            ),
          ),
          const SliverToBoxAdapter(child: SizedBox(height: 10)),
          if (feed.loading && feed.sections.isEmpty)
            const SliverFillRemaining(
              hasScrollBody: false,
              child: Center(child: CircularProgressIndicator()),
            )
          else if (feed.error != null && feed.sections.isEmpty)
            SliverFillRemaining(
              hasScrollBody: false,
              child: Center(
                child: Padding(
                  padding: const EdgeInsets.all(24),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(
                        Icons.wifi_off_rounded,
                        size: 40,
                        color: VeluneColors.ink3,
                      ),
                      const SizedBox(height: 12),
                      Text(
                        'Could not load YouTube Music Home',
                        style: Theme.of(context).textTheme.titleMedium,
                      ),
                      const SizedBox(height: 6),
                      Text(
                        feed.error!,
                        textAlign: TextAlign.center,
                        style: const TextStyle(
                          color: VeluneColors.ink2,
                          fontSize: 12.5,
                        ),
                      ),
                      const SizedBox(height: 14),
                      FilledButton(
                        onPressed: () =>
                            ref.read(homeFeedProvider.notifier).load(),
                        child: const Text('Retry'),
                      ),
                    ],
                  ),
                ),
              ),
            )
          else ...[
            SliverList(
              delegate: SliverChildBuilderDelegate(
                (_, idx) => ShelfSectionView(section: feed.sections[idx]),
                childCount: feed.sections.length,
              ),
            ),
            if (feed.loadingMore)
              const SliverToBoxAdapter(
                child: Padding(
                  padding: EdgeInsets.symmetric(vertical: 20),
                  child: Center(child: CircularProgressIndicator(strokeWidth: 2)),
                ),
              ),
            const SliverToBoxAdapter(child: SizedBox(height: 110)),
          ],
        ],
      ),
    );
  }
}
