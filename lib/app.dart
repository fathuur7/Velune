import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'core/theme/velune_theme.dart';
import 'providers/settings_provider.dart';
import 'ui/screens/shell_screen.dart';

final GlobalKey<ScaffoldMessengerState> veluneScaffoldMessengerKey =
    GlobalKey<ScaffoldMessengerState>();

class VeluneApp extends ConsumerWidget {
  const VeluneApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final palette = ref.watch(activePaletteProvider);

    return MaterialApp(
      title: 'Onda',
      scaffoldMessengerKey: veluneScaffoldMessengerKey,
      debugShowCheckedModeBanner: false,
      themeMode: ThemeMode.dark,
      darkTheme: buildVeluneTheme(palette),
      theme: buildVeluneTheme(palette),
      home: const ShellScreen(),
    );
  }
}
