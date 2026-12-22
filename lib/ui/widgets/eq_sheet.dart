import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/models/music_models.dart';
import '../../core/theme/velune_theme.dart';
import '../../core/utils/formatters.dart';
import '../../providers/player_provider.dart';
import '../../providers/settings_provider.dart';

Future<void> showAudioStudioSheet(BuildContext context) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    backgroundColor: VeluneColors.bgSurface,
    builder: (_) => const _AudioStudioSheet(),
  );
}

class _AudioStudioSheet extends ConsumerWidget {
  const _AudioStudioSheet();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final settings = ref.watch(settingsProvider);
    final palette = ref.watch(activePaletteProvider);
    final sleepTimer = ref.watch(playerProvider.select((s) => s.sleepTimer));
    final playerCtrl = ref.read(playerProvider.notifier);

    return DraggableScrollableSheet(
      initialChildSize: 0.78,
      minChildSize: 0.45,
      maxChildSize: 0.92,
      expand: false,
      builder: (_, scrollCtrl) {
        return ListView(
          controller: scrollCtrl,
          padding: const EdgeInsets.fromLTRB(18, 12, 18, 28),
          children: [
            Center(
              child: Container(
                width: 36,
                height: 4,
                margin: const EdgeInsets.only(bottom: 14),
                decoration: BoxDecoration(
                  color: VeluneColors.ink3.withValues(alpha: 0.4),
                  borderRadius: BorderRadius.circular(2),
                ),
              ),
            ),
            Row(
              children: [
                const Expanded(
                  child: Text(
                    'Audio Studio & 10-Band EQ',
                    style: TextStyle(
                      fontSize: 18,
                      fontWeight: FontWeight.w600,
                      color: VeluneColors.ink1,
                    ),
                  ),
                ),
                Switch(
                  value: settings.eqEnabled,
                  onChanged: (v) => playerCtrl.setEqualizer(enabled: v),
                ),
              ],
            ),
            if (Platform.isIOS)
              Container(
                margin: const EdgeInsets.only(top: 6, bottom: 10),
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: VeluneColors.bgElevated,
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: VeluneColors.hairline),
                ),
                child: const Text(
                  'On iOS, AVPlayer does not expose hardware EQ bands to just_audio; your preset curve is saved and synced, while live hardware EQ runs natively on Android.',
                  style: TextStyle(color: VeluneColors.ink2, fontSize: 11.5),
                ),
              ),
            const SizedBox(height: 8),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: eqPresets.keys.map((preset) {
                  final selected = settings.eqPreset == preset;
                  return Padding(
                    padding: const EdgeInsets.only(right: 8),
                    child: ChoiceChip(
                      label: Text(preset),
                      selected: selected,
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
                        playerCtrl.setEqualizer(
                          enabled: true,
                          preset: preset,
                          bands: List<double>.from(eqPresets[preset]!),
                        );
                      },
                    ),
                  );
                }).toList(),
              ),
            ),
            const SizedBox(height: 16),
            // 10-band vertical EQ rack
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 14),
              decoration: BoxDecoration(
                color: VeluneColors.bgMain,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: VeluneColors.hairline),
              ),
              child: Opacity(
                opacity: settings.eqEnabled ? 1.0 : 0.45,
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: List.generate(10, (i) {
                    final db = settings.eqBands[i];
                    return Expanded(
                      child: Column(
                        children: [
                          Text(
                            db >= 0
                                ? '+${db.toStringAsFixed(0)}'
                                : db.toStringAsFixed(0),
                            style: veluneMonoStyle(
                              fontSize: 9.5,
                              color: VeluneColors.ink2,
                            ),
                          ),
                          SizedBox(
                            height: 140,
                            child: RotatedBox(
                              quarterTurns: 3,
                              child: Slider(
                                value: db.clamp(-12.0, 12.0),
                                min: -12.0,
                                max: 12.0,
                                divisions: 48,
                                onChanged: (val) {
                                  final next = List<double>.from(settings.eqBands);
                                  next[i] = val;
                                  playerCtrl.setEqualizer(
                                    enabled: true,
                                    preset: 'Custom',
                                    bands: next,
                                  );
                                },
                              ),
                            ),
                          ),
                          Text(
                            formatFreqLabel(eqFrequencies[i]),
                            style: veluneMonoStyle(
                              fontSize: 9.5,
                              color: VeluneColors.ink3,
                            ),
                          ),
                        ],
                      ),
                    );
                  }),
                ),
              ),
            ),
            const SizedBox(height: 18),
            // Playback speed
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                const Text(
                  'Playback Speed',
                  style: TextStyle(
                    color: VeluneColors.ink1,
                    fontSize: 14.5,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                Text(
                  '${settings.playbackSpeed.toStringAsFixed(2)}x',
                  style: veluneMonoStyle(fontSize: 13, color: palette.accent),
                ),
              ],
            ),
            Slider(
              value: settings.playbackSpeed,
              min: 0.5,
              max: 2.0,
              divisions: 30,
              onChanged: (v) => playerCtrl.setSpeed(v),
            ),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              title: const Text('Loudness Normalization'),
              subtitle: const Text(
                'Keep volume balanced across loud and quiet masters',
                style: TextStyle(color: VeluneColors.ink2, fontSize: 12),
              ),
              value: settings.loudnessNormalization,
              onChanged: (v) => playerCtrl.setLoudnessNormalization(v),
            ),
            const Divider(height: 24, color: VeluneColors.hairline),
            const Text(
              'Sleep Timer',
              style: TextStyle(
                color: VeluneColors.ink1,
                fontSize: 14.5,
                fontWeight: FontWeight.w600,
              ),
            ),
            const SizedBox(height: 10),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                _sleepChip(
                  label: 'Off',
                  active: sleepTimer is SleepTimerOff,
                  palette: palette,
                  onTap: () => playerCtrl.setSleepTimer(const SleepTimerOff()),
                ),
                _sleepChip(
                  label: 'End of track',
                  active: sleepTimer is SleepTimerEndOfTrack,
                  palette: palette,
                  onTap: () =>
                      playerCtrl.setSleepTimer(const SleepTimerEndOfTrack()),
                ),
                for (final mins in const [15, 30, 45, 60])
                  _sleepChip(
                    label: '$mins min',
                    active: sleepTimer is SleepTimerMinutes &&
                        ((sleepTimer.endsAtMs -
                                    DateTime.now().millisecondsSinceEpoch) /
                                60000)
                            .ceil() ==
                            mins,
                    palette: palette,
                    onTap: () => playerCtrl.setSleepTimer(
                      SleepTimerMinutes(
                        DateTime.now().millisecondsSinceEpoch + mins * 60000,
                      ),
                    ),
                  ),
              ],
            ),
          ],
        );
      },
    );
  }

  Widget _sleepChip({
    required String label,
    required bool active,
    required TonalPalette palette,
    required VoidCallback onTap,
  }) {
    return ChoiceChip(
      label: Text(label),
      selected: active,
      selectedColor: palette.pillBg,
      side: BorderSide(color: active ? palette.pillBorder : VeluneColors.hairline),
      labelStyle: TextStyle(
        color: active ? palette.accent : VeluneColors.ink2,
        fontSize: 12.5,
      ),
      onSelected: (_) => onTap(),
    );
  }
}
