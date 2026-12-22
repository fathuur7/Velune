import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/models/music_models.dart';
import '../../core/theme/velune_theme.dart';
import '../../providers/browse_provider.dart';
import '../../providers/settings_provider.dart';
import '../widgets/media_card.dart';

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
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 10, 16, 8),
            child: TextField(
              controller: _ctrl,
              textInputAction: TextInputAction.search,
              onChanged: (v) {
                setState(() {});
                _onChanged(v);
              },
              onSubmitted: _submit,
              decoration: InputDecoration(
                hintText: 'Search songs, artists, albums, MV...',
                hintStyle: const TextStyle(color: VeluneColors.ink3),
                prefixIcon: const Icon(
                  Icons.search_rounded,
                  color: VeluneColors.ink2,
                ),
                suffixIcon: _ctrl.text.isNotEmpty
                    ? IconButton(
                        icon: const Icon(
                          Icons.close_rounded,
                          size: 19,
                          color: VeluneColors.ink2,
                        ),
                        onPressed: () {
                          _ctrl.clear();
                          setState(() {});
                          ref.read(searchProvider.notifier).clear();
                        },
                      )
                    : null,
                filled: true,
                fillColor: VeluneColors.bgSurface,
                contentPadding: const EdgeInsets.symmetric(vertical: 12),
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(14),
                  borderSide: const BorderSide(color: VeluneColors.hairline),
                ),
                enabledBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(14),
                  borderSide: const BorderSide(color: VeluneColors.hairline),
                ),
                focusedBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(14),
                  borderSide: BorderSide(color: palette.pillBorder),
                ),
              ),
            ),
          ),
          SizedBox(
            height: 44,
            child: ListView.separated(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
              itemCount: _searchFilters.length,
              separatorBuilder: (_, __) => const SizedBox(width: 8),
              itemBuilder: (_, i) {
                final (key, label) = _searchFilters[i];
                final active = search.filter == key;
                return ChoiceChip(
                  label: Text(label),
                  selected: active,
                  showCheckmark: false,
                  backgroundColor: VeluneColors.bgSurface,
                  selectedColor: palette.pillBg,
                  side: BorderSide(
                    color: active ? palette.pillBorder : VeluneColors.hairline,
                  ),
                  labelStyle: TextStyle(
                    color: active ? palette.accent : VeluneColors.ink2,
                    fontSize: 12.5,
                    fontWeight: FontWeight.w600,
                  ),
                  onSelected: (_) =>
                      ref.read(searchProvider.notifier).setFilter(key),
                );
              },
            ),
          ),
          const SizedBox(height: 6),
          Expanded(
            child: _buildBody(context, search),
          ),
        ],
      ),
    );
  }

  Widget _buildBody(BuildContext context, SearchState search) {
    if (search.loading) {
      return const Center(child: CircularProgressIndicator());
    }

    // Live suggestions while typing
    if (search.suggestions.queries.isNotEmpty ||
        search.suggestions.items.isNotEmpty) {
      return ListView(
        padding: const EdgeInsets.fromLTRB(12, 4, 12, 110),
        children: [
          for (final q in search.suggestions.queries)
            ListTile(
              dense: true,
              leading: const Icon(
                Icons.search_rounded,
                size: 19,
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
            children: const [
              Icon(Icons.graphic_eq_rounded, size: 42, color: VeluneColors.ink3),
              SizedBox(height: 12),
              Text(
                'Search YouTube Music',
                style: TextStyle(
                  color: VeluneColors.ink1,
                  fontSize: 16,
                  fontWeight: FontWeight.w600,
                ),
              ),
              SizedBox(height: 6),
              Text(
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
      padding: const EdgeInsets.only(top: 6, bottom: 110),
      itemCount: search.sections.length + (search.loadingMore ? 1 : 0),
      itemBuilder: (_, idx) {
        if (idx >= search.sections.length) {
          return const Padding(
            padding: EdgeInsets.symmetric(vertical: 18),
            child: Center(child: CircularProgressIndicator(strokeWidth: 2)),
          );
        }
        return ShelfSectionView(section: search.sections[idx]);
      },
    );
  }
}
