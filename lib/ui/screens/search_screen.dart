import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/models/music_models.dart';
import '../../core/theme/velune_theme.dart';
import '../../providers/browse_provider.dart';
import '../../providers/settings_provider.dart';
import '../widgets/media_card.dart';
import '../widgets/onda_icons.dart';

const List<(String, String)> _searchFilters = [
  ('all', 'All'),
  ('songs', 'Songs'),
  ('videos', 'Videos'),
  ('albums', 'Albums'),
  ('artists', 'Artists'),
  ('playlists', 'Playlists'),
];

class SearchScreen extends ConsumerStatefulWidget {
  const SearchScreen({super.key});

  @override
  ConsumerState<SearchScreen> createState() => _SearchScreenState();
}

class _SearchScreenState extends ConsumerState<SearchScreen> {
  final TextEditingController _ctrl = TextEditingController();
  final ScrollController _scrollCtrl = ScrollController();
  Timer? _debounce;

  @override
  void initState() {
    super.initState();
    _scrollCtrl.addListener(_onScroll);
  }

  void _onScroll() {
    if (_scrollCtrl.position.pixels >=
        _scrollCtrl.position.maxScrollExtent - 450) {
      ref.read(searchProvider.notifier).loadMore();
    }
  }

  void _onChanged(String val) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 280), () {
      ref.read(searchProvider.notifier).fetchSuggestions(val);
    });
  }

  void _submit(String val) {
    _debounce?.cancel();
    FocusScope.of(context).unfocus();
    ref.read(searchProvider.notifier).runSearch(val);
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _ctrl.dispose();
    _scrollCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final search = ref.watch(searchProvider);
    final palette = ref.watch(activePaletteProvider);

    return SafeArea(
      bottom: false,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(18, 12, 18, 6),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'CATALOGUE LOOKUP',
                  style: ondaMastheadStyle(
                    fontSize: 9.5,
                    color: palette.accent,
                    letterSpacing: 2.2,
                  ),
                ),
                const SizedBox(height: 6),
                TextField(
                  controller: _ctrl,
                  textInputAction: TextInputAction.search,
                  style: ondaEditorialStyle(
                    fontSize: 22,
                    fontWeight: FontWeight.w500,
                    letterSpacing: -0.3,
                  ),
                  onChanged: (v) {
                    setState(() {});
                    _onChanged(v);
                  },
                  onSubmitted: _submit,
                  decoration: InputDecoration(
                    hintText: 'Tracks, artists, albums...',
                    hintStyle: ondaEditorialStyle(
                      fontSize: 22,
                      color: VeluneColors.ink3,
                      fontWeight: FontWeight.w500,
                      fontStyle: FontStyle.italic,
                    ),
                    suffixIcon: _ctrl.text.isNotEmpty
                        ? IconButton(
                            icon: const Icon(
                              Icons.close_rounded,
                              size: 20,
                              color: VeluneColors.ink2,
                            ),
                            onPressed: () {
                              _ctrl.clear();
                              setState(() {});
                              ref.read(searchProvider.notifier).clear();
                            },
                          )
                        : const Padding(
                            padding: EdgeInsets.all(12),
                            child: OndaIcon(
                              OndaGlyph.search,
                              color: VeluneColors.ink3,
                              size: 20,
                            ),
                          ),
                    filled: false,
                    contentPadding: const EdgeInsets.symmetric(vertical: 10),
                    border: const UnderlineInputBorder(
                      borderSide: BorderSide(color: VeluneColors.hairline),
                    ),
                    enabledBorder: const UnderlineInputBorder(
                      borderSide: BorderSide(color: VeluneColors.hairline),
                    ),
                    focusedBorder: UnderlineInputBorder(
                      borderSide: BorderSide(color: palette.accent, width: 1.5),
                    ),
                  ),
                ),
              ],
            ),
          ),
          // Editorial underline filter bar (matches Home mood strip)
          SizedBox(
            height: 44,
            child: ListView.separated(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 18),
              itemCount: _searchFilters.length,
              separatorBuilder: (_, __) => const SizedBox(width: 22),
              itemBuilder: (_, i) {
                final (key, label) = _searchFilters[i];
                final active = search.filter == key;
                return GestureDetector(
                  onTap: () => ref.read(searchProvider.notifier).setFilter(key),
                  behavior: HitTestBehavior.opaque,
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Text(
                        label,
                        style: active
                            ? ondaEditorialStyle(
                                fontSize: 15,
                                color: VeluneColors.ink1,
                                fontStyle: FontStyle.italic,
                              )
                            : const TextStyle(
                                color: VeluneColors.ink3,
                                fontSize: 13,
                                fontWeight: FontWeight.w500,
                              ),
                      ),
                      const SizedBox(height: 3),
                      AnimatedContainer(
                        duration: const Duration(milliseconds: 200),
                        width: active ? 16 : 0,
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
          const SizedBox(height: 8),
          Expanded(
            child: _buildBody(context, search, palette),
          ),
        ],
      ),
    );
  }

  Widget _buildBody(
    BuildContext context,
    SearchState search,
    TonalPalette palette,
  ) {
    if (search.loading) {
      return Center(child: CircularProgressIndicator(color: palette.accent));
    }

    if (search.suggestions.queries.isNotEmpty ||
        search.suggestions.items.isNotEmpty) {
      return ListView(
        padding: const EdgeInsets.fromLTRB(12, 4, 12, 180),
        children: [
          for (final q in search.suggestions.queries)
            ListTile(
              dense: true,
              leading: const Icon(
                Icons.search_rounded,
                size: 18,
                color: VeluneColors.ink3,
              ),
              title: Text(q, style: const TextStyle(color: VeluneColors.ink1)),
              trailing: IconButton(
                icon: const Icon(
                  Icons.north_west_rounded,
                  size: 17,
                  color: VeluneColors.ink3,
                ),
                onPressed: () {
                  _ctrl.text = q;
                  _ctrl.selection = TextSelection.collapsed(offset: q.length);
                  _onChanged(q);
                },
              ),
              onTap: () {
                _ctrl.text = q;
                _submit(q);
              },
            ),
          if (search.suggestions.items.isNotEmpty) ...[
            const Divider(color: VeluneColors.hairline),
            ShelfSectionView(
              section: ShelfSection(
                title: 'Quick Matches',
                layout: 'list',
                items: search.suggestions.items,
              ),
            ),
          ],
        ],
      );
    }

    if (search.error != null) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Text(
            search.error!,
            textAlign: TextAlign.center,
            style: const TextStyle(color: VeluneColors.ink2),
          ),
        ),
      );
    }

    if (search.sections.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(32),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                'Find your next record',
                style: ondaEditorialStyle(
                  fontSize: 24,
                  fontStyle: FontStyle.italic,
                ),
              ),
              const SizedBox(height: 8),
              const Text(
                'Tapping any song automatically queues similar tracks via Auto-Radio.',
                textAlign: TextAlign.center,
                style: TextStyle(color: VeluneColors.ink2, fontSize: 13),
              ),
            ],
          ),
        ),
      );
    }

    return ListView.builder(
      controller: _scrollCtrl,
      padding: const EdgeInsets.only(top: 6, bottom: 180),
      itemCount: search.sections.length + (search.loadingMore ? 1 : 0),
      itemBuilder: (_, idx) {
        if (idx >= search.sections.length) {
          return Padding(
            padding: const EdgeInsets.symmetric(vertical: 18),
            child: Center(
              child: CircularProgressIndicator(
                strokeWidth: 2,
                color: palette.accent,
              ),
            ),
          );
        }
        return ShelfSectionView(section: search.sections[idx]);
      },
    );
  }
}
