import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/models/music_models.dart';
import '../../core/theme/velune_theme.dart';
import '../../providers/browse_provider.dart';
import '../../providers/library_provider.dart';
import '../../providers/settings_provider.dart';
import '../widgets/media_card.dart';
import '../widgets/onda_icons.dart';
import '../widgets/onda_mark.dart';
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
    final topPad = MediaQuery.of(context).padding.top;

    // Pick a dramatic poster hero from the first non-list section when viewing main feed
    BrowseItem? heroItem;
    var heroSectionIndex = -1;
    if (feed.activeMood == null && feed.sections.isNotEmpty) {
      for (var i = 0; i < feed.sections.length; i++) {
        final sec = feed.sections[i];
        if (sec.items.isNotEmpty && sec.layout != 'list') {
          heroItem = sec.items.first;
          heroSectionIndex = i;
          break;
        }
      }
    }

    return RefreshIndicator(
      color: palette.accent,
      backgroundColor: VeluneColors.bgElevated,
      onRefresh: () => ref.read(homeFeedProvider.notifier).load(),
      child: CustomScrollView(
        controller: _scrollCtrl,
        slivers: [
          // Editorial Magazine Masthead (replaces generic AppBar)
          SliverToBoxAdapter(
            child: Padding(
              padding: EdgeInsets.fromLTRB(18, topPad + 14, 18, 0),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      OndaMark(size: 36, accentColor: palette.accent),
                      const SizedBox(width: 11),
                      Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'ONDA',
                            style: ondaMastheadStyle(
                              fontSize: 13.5,
                              color: VeluneColors.ink1,
                              letterSpacing: 3.4,
                            ),
                          ),
                          Text(
                            feed.activeMood == null
                                ? 'EDITORIAL AUDIO STREAM'
                                : 'MOOD · ${feed.activeMood!.toUpperCase()}',
                            style: veluneMonoStyle(
                              fontSize: 9.5,
                              color: VeluneColors.ink3,
                            ),
                          ),
                        ],
                      ),
                      const Spacer(),
                      Tooltip(
                        message: account != null
                            ? account.name
                            : 'YouTube Music Account',
                        child: GestureDetector(
                          onTap: () => showYtmAccountSheet(context),
                          child: Container(
                            width: 36,
                            height: 36,
                            decoration: BoxDecoration(
                              color: VeluneColors.bgSurface.withValues(alpha: 0.78),
                              shape: BoxShape.circle,
                            ),
                            alignment: Alignment.center,
                            child: account?.avatarUrl != null
                                ? CircleAvatar(
                                    radius: 14,
                                    backgroundImage:
                                        NetworkImage(account!.avatarUrl!),
                                  )
                                : const OndaIcon(
                                    OndaGlyph.account,
                                    size: 18,
                                    color: VeluneColors.ink1,
                                  ),
                          ),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Tooltip(
                        message: 'Settings',
                        child: GestureDetector(
                          onTap: () {
                            Navigator.of(context).push(
                              MaterialPageRoute(
                                builder: (_) => const SettingsScreen(),
                              ),
                            );
                          },
                          child: Container(
                            width: 36,
                            height: 36,
                            decoration: BoxDecoration(
                              color: VeluneColors.bgSurface.withValues(alpha: 0.78),
                              shape: BoxShape.circle,
                            ),
                            alignment: Alignment.center,
                            child: const OndaIcon(
                              OndaGlyph.settings,
                              size: 18,
                              color: VeluneColors.ink1,
                            ),
                          ),
                        ),
                      ),
                    ],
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

          // Editorial Underline Mood Index Strip (replaces boxed filter pills)
          SliverToBoxAdapter(
            child: SizedBox(
              height: 48,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                padding: const EdgeInsets.symmetric(horizontal: 18),
                itemCount: _moods.length,
                separatorBuilder: (_, __) => const SizedBox(width: 22),
                itemBuilder: (_, i) {
                  final mood = _moods[i];
                  final selected = (mood == 'All' && feed.activeMood == null) ||
                      feed.activeMood == mood;
                  return GestureDetector(
                    onTap: () {
                      if (mood == 'All') {
                        ref.read(homeFeedProvider.notifier).load(clearMood: true);
                      } else {
                        ref.read(homeFeedProvider.notifier).load(mood: mood);
                      }
                    },
                    behavior: HitTestBehavior.opaque,
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Text(
                          mood,
                          style: selected
                              ? ondaEditorialStyle(
                                  fontSize: 15.5,
                                  color: VeluneColors.ink1,
                                  fontWeight: FontWeight.w600,
                                  fontStyle: FontStyle.italic,
                                  letterSpacing: -0.2,
                                )
                              : const TextStyle(
                                  color: VeluneColors.ink3,
                                  fontSize: 13.5,
                                  fontWeight: FontWeight.w500,
                                ),
                        ),
                        const SizedBox(height: 4),
                        AnimatedContainer(
                          duration: const Duration(milliseconds: 220),
                          width: selected ? 18 : 0,
                          height: 2,
                          decoration: BoxDecoration(
                            color: palette.accent,
                            borderRadius: BorderRadius.circular(2),
                          ),
                        ),
                      ],
                    ),
                  );
                },
              ),
            ),
          ),

          const SliverToBoxAdapter(child: SizedBox(height: 8)),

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
                        'Could not load Home feed',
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
                      const SizedBox(height: 16),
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
            if (heroItem != null)
              SliverToBoxAdapter(
                child: EditorialHeroPoster(item: heroItem),
              ),
            SliverList(
              delegate: SliverChildBuilderDelegate(
                (_, idx) => ShelfSectionView(
                  section: feed.sections[idx],
                  sectionIndex: idx,
                  skipFirstItem: idx == heroSectionIndex,
                ),
                childCount: feed.sections.length,
              ),
            ),
            if (feed.loadingMore)
              SliverToBoxAdapter(
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 20),
                  child: Center(
                    child: CircularProgressIndicator(
                      strokeWidth: 2,
                      color: palette.accent,
                    ),
                  ),
                ),
              ),
            const SliverToBoxAdapter(child: SizedBox(height: 180)),
          ],
        ],
      ),
    );
  }
}
