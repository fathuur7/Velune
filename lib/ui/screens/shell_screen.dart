import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/theme/velune_theme.dart';
import '../../providers/player_provider.dart';
import '../../providers/settings_provider.dart';
import '../widgets/mini_player_bar.dart';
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
  int _tabIndex = 0;

  static const List<Widget> _pages = [
    HomeScreen(),
    ExploreScreen(),
    SearchScreen(),
    LibraryScreen(),
    FriendsScreen(),
  ];

  @override
  Widget build(BuildContext context) {
    final palette = ref.watch(activePaletteProvider);

    // Surface playback errors and status toasts cleanly
    ref.listen<String?>(
      playerProvider.select((s) => s.statusToast),
      (prev, next) {
        if (next != null && next.isNotEmpty && next != prev) {
          ScaffoldMessenger.of(context)
            ..hideCurrentSnackBar()
            ..showSnackBar(SnackBar(content: Text(next)));
        }
      },
    );
    ref.listen<String?>(
      playerProvider.select((s) => s.error),
      (prev, next) {
        if (next != null && next.isNotEmpty && next != prev) {
          ScaffoldMessenger.of(context)
            ..hideCurrentSnackBar()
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
      body: Stack(
        children: [
          // Subtle ambient tonal wash at the top matching Velune Desktop
          Positioned(
            top: 0,
            left: 0,
            right: 0,
            height: 260,
            child: IgnorePointer(
              child: AnimatedContainer(
                duration: const Duration(milliseconds: 600),
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment.topCenter,
                    end: Alignment.bottomCenter,
                    colors: [
                      palette.tonalHi.withValues(alpha: 0.34),
                      VeluneColors.bgBase.withValues(alpha: 0.0),
                    ],
                  ),
                ),
              ),
            ),
          ),
          IndexedStack(
            index: _tabIndex,
            children: _pages,
          ),
          const Positioned(
            left: 0,
            right: 0,
            bottom: 0,
            child: MiniPlayerBar(),
          ),
        ],
      ),
      bottomNavigationBar: Container(
        decoration: const BoxDecoration(
          color: VeluneColors.bgDock,
          border: Border(top: BorderSide(color: VeluneColors.hairline)),
        ),
        child: NavigationBar(
          height: 64,
          backgroundColor: VeluneColors.bgDock,
          surfaceTintColor: Colors.transparent,
          indicatorColor: palette.pillBg,
          labelBehavior: NavigationDestinationLabelBehavior.alwaysShow,
          selectedIndex: _tabIndex,
          onDestinationSelected: (i) => setState(() => _tabIndex = i),
          destinations: [
            NavigationDestination(
              icon: const Icon(Icons.home_outlined),
              selectedIcon: Icon(Icons.home_rounded, color: palette.accent),
              label: 'Home',
            ),
            NavigationDestination(
              icon: const Icon(Icons.explore_outlined),
              selectedIcon: Icon(Icons.explore_rounded, color: palette.accent),
              label: 'Explore',
            ),
            NavigationDestination(
              icon: const Icon(Icons.search_rounded),
              selectedIcon: Icon(Icons.search_rounded, color: palette.accent),
              label: 'Search',
            ),
            NavigationDestination(
              icon: const Icon(Icons.library_music_outlined),
              selectedIcon:
                  Icon(Icons.library_music_rounded, color: palette.accent),
              label: 'Library',
            ),
            NavigationDestination(
              icon: const Icon(Icons.people_outline_rounded),
              selectedIcon: Icon(Icons.people_rounded, color: palette.accent),
              label: 'Friends',
            ),
          ],
        ),
      ),
    );
  }
}
