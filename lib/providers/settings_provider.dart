import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../core/models/music_models.dart';
import '../core/theme/velune_theme.dart';
import '../services/database_service.dart';
import 'service_providers.dart';

class SettingsNotifier extends StateNotifier<AppSettings> {
  final DatabaseService _db;

  SettingsNotifier(this._db) : super(const AppSettings()) {
    _load();
  }

  Future<void> _load() async {
    final loaded = await _db.loadSettings();
    state = loaded;
  }

  Future<void> update(AppSettings Function(AppSettings cur) transform) async {
    final next = transform(state);
    state = next;
    await _db.saveSettings(next);
  }
}

final settingsProvider =
    StateNotifierProvider<SettingsNotifier, AppSettings>((ref) {
  return SettingsNotifier(ref.watch(databaseProvider));
});

/// Current dynamic tonal palette extracted from artwork (or default obsidian stone-olive).
final tonalPaletteProvider = StateProvider<TonalPalette>(
  (ref) => TonalPalette.defaultPalette,
);

/// Effective tonal palette respecting `settings.dynamicTheme`.
final activePaletteProvider = Provider<TonalPalette>((ref) {
  final dynamicOn = ref.watch(settingsProvider.select((s) => s.dynamicTheme));
  if (!dynamicOn) return TonalPalette.defaultPalette;
  return ref.watch(tonalPaletteProvider);
});
