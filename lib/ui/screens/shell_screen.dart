import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../app.dart';
import '../../core/theme/velune_theme.dart';
import '../../providers/player_provider.dart';
import '../../providers/settings_provider.dart';
import '../widgets/mini_player_bar.dart';
import '../widgets/onda_icons.dart';
import 'explore_screen.dart';
import 'friends_screen.dart';
import 'home_screen.dart';
import 'library_screen.dart';
import 'search_screen.dart';

class ShellScreen extends ConsumerStatefulWidget {
  const ShellScreen({super.key});

  @override
  ConsumerState<ShellScreen> createState() => _ShellScreenState();
}

class _ShellScreenState extends ConsumerState<ShellScreen> {
  // 0: Home, 1: Explore, 2: Library, 3: Friends, 4: Search (detached orb)
  int _tabIndex = 0;

  static const List<Widget> _pages = [
    HomeScreen(),
    ExploreScreen(),
    LibraryScreen(),
    FriendsScreen(),
    SearchScreen(),
  ];

  static const List<({String label, OndaGlyph glyph})> _islandTabs = [
    (label: 'Home', glyph: OndaGlyph.home),
    (label: 'Explore', glyph: OndaGlyph.explore),
    (label: 'Library', glyph: OndaGlyph.library),
    (label: 'Friends', glyph: OndaGlyph.friends),
  ];

  @override
  Widget build(BuildContext context) {
    final palette = ref.watch(activePaletteProvider);
    final pad = MediaQuery.of(context).padding;
    final isSearchActive = _tabIndex == 4;

    ref.listen<String?>(
      playerProvider.select((s) => s.statusToast),
      (prev, next) {
        if (next != null && next.isNotEmpty && next != prev) {
          veluneScaffoldMessengerKey.currentState
            ?..hideCurrentSnackBar()
            ..showSnackBar(SnackBar(content: Text(next)));
        }
      },
    );
    ref.listen<String?>(
      playerProvider.select((s) => s.error),
      (prev, next) {
        if (next != null && next.isNotEmpty && next != prev) {
          veluneScaffoldMessengerKey.currentState
            ?..hideCurrentSnackBar()
            ..showSnackBar(
              SnackBar(
                content: Text(next),
                backgroundColor: VeluneColors.bgElevated,
              ),
            );
        }
      },
    );

    return Scaffold(
      backgroundColor: VeluneColors.bgBase,
      extendBody: true,
      body: Stack(
        children: [
          // Atmospheric top tonal wash driven by active artwork palette
          Positioned(
            top: -100,
            left: -80,
            right: -80,
            height: 400,
            child: IgnorePointer(
              child: AnimatedContainer(
                duration: const Duration(milliseconds: 700),
                decoration: BoxDecoration(
                  gradient: RadialGradient(
                    center: const Alignment(0.15, -0.55),
                    radius: 1.1,
                    colors: [
                      palette.tonalHi.withValues(alpha: 0.62),
                      palette.tonalMid.withValues(alpha: 0.18),
                      VeluneColors.bgBase.withValues(alpha: 0.0),
                    ],
                  ),
                ),
              ),
            ),
          ),

          // Active screen stack
          IndexedStack(
            index: _tabIndex,
            children: _pages,
          ),

          // Protective status-bar top fade so scrolled editorial titles never collide with clock
          Positioned(
            top: 0,
            left: 0,
            right: 0,
            height: pad.top + 32,
            child: IgnorePointer(
              child: DecoratedBox(
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment.topCenter,
                    end: Alignment.bottomCenter,
                    stops: const [0.0, 0.52, 0.78, 1.0],
                    colors: [
                      VeluneColors.bgBase,
                      VeluneColors.bgBase.withValues(alpha: 0.96),
                      VeluneColors.bgBase.withValues(alpha: 0.45),
                      VeluneColors.bgBase.withValues(alpha: 0.0),
                    ],
                  ),
                ),
              ),
            ),
          ),

          // Smooth bottom scrim beneath floating chrome
          Positioned(
            left: 0,
            right: 0,
            bottom: 0,
            height: 158 + pad.bottom,
            child: IgnorePointer(
              child: DecoratedBox(
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment.topCenter,
                    end: Alignment.bottomCenter,
                    stops: const [0.0, 0.48, 1.0],
                    colors: [
                      VeluneColors.bgBase.withValues(alpha: 0.0),
                      VeluneColors.bgBase.withValues(alpha: 0.85),
                      VeluneColors.bgBase,
                    ],
                  ),
                ),
              ),
            ),
          ),

          // Floating vinyl Mini Player + Split asymmetric bottom chrome (Expanding Pill Island + Search Orb)
          Positioned(
            left: 0,
            right: 0,
            bottom: pad.bottom + 10,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const MiniPlayerBar(),
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  child: Row(
                    children: [
                      Expanded(
                        child: Container(
                          height: 58,
                          padding: const EdgeInsets.all(5),
                          decoration: BoxDecoration(
                            color: const Color(0xFF151921).withValues(alpha: 0.95),
                            borderRadius: BorderRadius.circular(999),
                            boxShadow: [
                              BoxShadow(
                                color: Colors.black.withValues(alpha: 0.58),
                                blurRadius: 28,
                                offset: const Offset(0, 12),
                              ),
                            ],
                          ),
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              for (var i = 0; i < _islandTabs.length; i++)
                                _ExpandingNavChip(
                                  label: _islandTabs[i].label,
                                  glyph: _islandTabs[i].glyph,
                                  selected: _tabIndex == i,
                                  accent: palette.accent,
                                  onTap: () => setState(() => _tabIndex = i),
                                ),
                            ],
                          ),
                        ),
                      ),
                      const SizedBox(width: 10),
                      // Detached circular Search Orb (borderless floating surface)
                      Semantics(
                        button: true,
                        label: 'Search',
                        child: GestureDetector(
                          onTap: () => setState(() => _tabIndex = 4),
                          child: AnimatedContainer(
                            duration: const Duration(milliseconds: 220),
                            curve: Curves.easeOutCubic,
                            width: 58,
                            height: 58,
                            decoration: BoxDecoration(
                              color: isSearchActive
                                  ? palette.accent
                                  : const Color(0xFF151921)
                                      .withValues(alpha: 0.95),
                              shape: BoxShape.circle,
                              boxShadow: [
                                BoxShadow(
                                  color: isSearchActive
                                      ? palette.accent.withValues(alpha: 0.34)
                                      : Colors.black.withValues(alpha: 0.58),
                                  blurRadius: 26,
                                  offset: const Offset(0, 10),
                                ),
                              ],
                            ),
                            alignment: Alignment.center,
                            child: OndaIcon(
                              OndaGlyph.search,
                              size: 22,
                              active: isSearchActive,
                              color: isSearchActive
                                  ? VeluneColors.bgBase
                                  : VeluneColors.ink1,
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _ExpandingNavChip extends StatelessWidget {
  final String label;
  final OndaGlyph glyph;
  final bool selected;
  final Color accent;
  final VoidCallback onTap;

  const _ExpandingNavChip({
    required this.label,
    required this.glyph,
    required this.selected,
    required this.accent,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      selected: selected,
      label: label,
      child: GestureDetector(
        onTap: onTap,
        behavior: HitTestBehavior.opaque,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 240),
          curve: Curves.easeOutCubic,
          height: 48,
          padding: EdgeInsets.symmetric(
            horizontal: selected ? 16 : 14,
          ),
          decoration: BoxDecoration(
            color: selected ? accent : Colors.transparent,
            borderRadius: BorderRadius.circular(999),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              OndaIcon(
                glyph,
                size: 20,
                active: selected,
                color: selected
                    ? VeluneColors.bgBase
                    : Colors.white.withValues(alpha: 0.62),
              ),
              if (selected) ...[
                const SizedBox(width: 7),
                Text(
                  label,
                  maxLines: 1,
                  softWrap: false,
                  style: const TextStyle(
                    color: VeluneColors.bgBase,
                    fontSize: 12.5,
                    fontWeight: FontWeight.w700,
                    letterSpacing: -0.2,
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
