import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/theme/velune_theme.dart';
import '../../providers/browse_provider.dart';
import '../../providers/library_provider.dart';
import '../../providers/player_provider.dart';
import '../../providers/service_providers.dart';
import '../../providers/settings_provider.dart';
import '../widgets/eq_sheet.dart';
import '../widgets/onda_mark.dart';
import '../widgets/ytm_login_sheet.dart';

class SettingsScreen extends ConsumerStatefulWidget {
  const SettingsScreen({super.key});

  @override
  ConsumerState<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends ConsumerState<SettingsScreen> {
  final TextEditingController _lbTokenCtrl = TextEditingController();
  bool _validatingLb = false;
  String? _lbStatus;

  @override
  void initState() {
    super.initState();
    _lbTokenCtrl.text = ref.read(settingsProvider).listenbrainzToken;
  }

  @override
  void dispose() {
    _lbTokenCtrl.dispose();
    super.dispose();
  }

  Future<void> _validateListenBrainz() async {
    setState(() {
      _validatingLb = true;
      _lbStatus = null;
    });
    final res = await ref
        .read(listenBrainzProvider)
        .validateToken(_lbTokenCtrl.text);
    if (!mounted) return;
    if (res.valid && res.username != null) {
      await ref.read(settingsProvider.notifier).update(
            (s) => s.copyWith(
              listenbrainzEnabled: true,
              listenbrainzToken: _lbTokenCtrl.text.trim(),
              listenbrainzUsername: res.username!,
            ),
          );
      ref.invalidate(friendsFeedProvider);
    }
    setState(() {
      _validatingLb = false;
      _lbStatus = res.valid
          ? 'Connected as ${res.username}'
          : res.message;
    });
  }

  @override
  Widget build(BuildContext context) {
    final settings = ref.watch(settingsProvider);
    final account = ref.watch(libraryProvider.select((l) => l.account));
    final palette = ref.watch(activePaletteProvider);

    return Scaffold(
      appBar: AppBar(title: const Text('Settings')),
      body: ListView(
        padding: EdgeInsets.fromLTRB(
          16,
          8,
          16,
          44 + MediaQuery.of(context).padding.bottom,
        ),
        children: [
          _SectionTitle('Playback & Audio'),
          _SettingsCard(
            children: [
              ListTile(
                title: const Text('Audio Studio & 10-Band EQ'),
                subtitle: Text(
                  settings.eqEnabled
                      ? 'Active · ${settings.eqPreset} · ${settings.playbackSpeed.toStringAsFixed(2)}x'
                      : 'Flat · ${settings.playbackSpeed.toStringAsFixed(2)}x',
                  style: const TextStyle(color: VeluneColors.ink2, fontSize: 12),
                ),
                trailing: const Icon(Icons.chevron_right_rounded),
                onTap: () => showAudioStudioSheet(context),
              ),
              const Divider(height: 1, color: VeluneColors.hairline),
              SwitchListTile(
                title: const Text('Autoplay (YouTube Music Radio)'),
                subtitle: const Text(
                  'Automatically queue similar songs when a track ends',
                  style: TextStyle(color: VeluneColors.ink2, fontSize: 12),
                ),
                value: settings.autoplayEnabled,
                onChanged: (v) => ref
                    .read(settingsProvider.notifier)
                    .update((s) => s.copyWith(autoplayEnabled: v)),
              ),
              const Divider(height: 1, color: VeluneColors.hairline),
              SwitchListTile(
                title: const Text('Loudness Normalization'),
                value: settings.loudnessNormalization,
                onChanged: (v) => ref
                    .read(playerProvider.notifier)
                    .setLoudnessNormalization(v),
              ),
              const Divider(height: 1, color: VeluneColors.hairline),
              SwitchListTile(
                title: const Text('SponsorBlock Auto-Skip'),
                subtitle: const Text(
                  'Skip non-music intros, skits, and intermissions on MVs',
                  style: TextStyle(color: VeluneColors.ink2, fontSize: 12),
                ),
                value: settings.sponsorBlockEnabled,
                onChanged: (v) => ref
                    .read(settingsProvider.notifier)
                    .update((s) => s.copyWith(sponsorBlockEnabled: v)),
              ),
              const Divider(height: 1, color: VeluneColors.hairline),
              ListTile(
                title: const Text('Music Video Quality Cap'),
                trailing: DropdownButton<int>(
                  value: settings.videoQuality,
                  dropdownColor: VeluneColors.bgElevated,
                  underline: const SizedBox.shrink(),
                  items: const [
                    DropdownMenuItem(value: 480, child: Text('480p')),
                    DropdownMenuItem(value: 720, child: Text('720p')),
                    DropdownMenuItem(value: 1080, child: Text('1080p')),
                  ],
                  onChanged: (v) {
                    if (v != null) {
                      ref.read(playerProvider.notifier).setVideoQuality(v);
                    }
                  },
                ),
              ),
            ],
          ),

          _SectionTitle('Lyrics & Appearance'),
          _SettingsCard(
            children: [
              SwitchListTile(
                title: const Text('Dynamic Album Color Theme'),
                subtitle: const Text(
                  'Tint Onda surfaces from the currently playing cover art',
                  style: TextStyle(color: VeluneColors.ink2, fontSize: 12),
                ),
                value: settings.dynamicTheme,
                onChanged: (v) => ref
                    .read(settingsProvider.notifier)
                    .update((s) => s.copyWith(dynamicTheme: v)),
              ),
              const Divider(height: 1, color: VeluneColors.hairline),
              SwitchListTile(
                title: const Text('Offline Hangul & Kana Romanization'),
                subtitle: const Text(
                  'Annotate Korean and Japanese lyrics without external APIs',
                  style: TextStyle(color: VeluneColors.ink2, fontSize: 12),
                ),
                value: settings.showRomanizedLyrics,
                onChanged: (v) => ref
                    .read(settingsProvider.notifier)
                    .update((s) => s.copyWith(showRomanizedLyrics: v)),
              ),
              const Divider(height: 1, color: VeluneColors.hairline),
              ListTile(
                title: const Text('Preferred Lyrics Provider'),
                trailing: DropdownButton<String>(
                  value: settings.preferredLyricsProvider,
                  dropdownColor: VeluneColors.bgElevated,
                  underline: const SizedBox.shrink(),
                  items: const [
                    DropdownMenuItem(value: 'auto', child: Text('Auto')),
                    DropdownMenuItem(
                      value: 'betterlyrics',
                      child: Text('BetterLyrics'),
                    ),
                    DropdownMenuItem(value: 'lrclib', child: Text('LRCLIB')),
                    DropdownMenuItem(
                      value: 'ytmusic',
                      child: Text('YouTube Music'),
                    ),
                  ],
                  onChanged: (v) {
                    if (v != null) {
                      ref.read(settingsProvider.notifier).update(
                            (s) => s.copyWith(preferredLyricsProvider: v),
                          );
                    }
                  },
                ),
              ),
            ],
          ),

          _SectionTitle('Offline Cache & Storage'),
          _SettingsCard(
            children: [
              SwitchListTile(
                title: const Text('Auto-Cache Played Tracks'),
                subtitle: const Text(
                  'Keep recently played songs locally for instant replay',
                  style: TextStyle(color: VeluneColors.ink2, fontSize: 12),
                ),
                value: settings.autoCache,
                onChanged: (v) => ref
                    .read(settingsProvider.notifier)
                    .update((s) => s.copyWith(autoCache: v)),
              ),
              const Divider(height: 1, color: VeluneColors.hairline),
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        const Text('Max Cache Budget'),
                        Text(
                          '${settings.maxCacheMb} MB',
                          style: veluneMonoStyle(
                            fontSize: 12.5,
                            color: palette.accent,
                          ),
                        ),
                      ],
                    ),
                    Slider(
                      value: settings.maxCacheMb.toDouble().clamp(256, 4096),
                      min: 256,
                      max: 4096,
                      divisions: 15,
                      onChanged: (v) => ref
                          .read(settingsProvider.notifier)
                          .update((s) => s.copyWith(maxCacheMb: v.round())),
                    ),
                  ],
                ),
              ),
            ],
          ),

          _SectionTitle('Accounts & Social'),
          _SettingsCard(
            children: [
              ListTile(
                leading: const Icon(Icons.account_circle_outlined),
                title: const Text('YouTube Music Account'),
                subtitle: Text(
                  account != null
                      ? 'Signed in as ${account.name}'
                      : 'Not connected · Tap to sign in & sync',
                  style: const TextStyle(color: VeluneColors.ink2, fontSize: 12),
                ),
                trailing: const Icon(Icons.chevron_right_rounded),
                onTap: () => showYtmAccountSheet(context),
              ),
              const Divider(height: 1, color: VeluneColors.hairline),
              SwitchListTile(
                title: const Text('ListenBrainz Scrobbling & Friends'),
                subtitle: Text(
                  settings.listenbrainzUsername.isNotEmpty
                      ? 'Connected as ${settings.listenbrainzUsername}'
                      : 'Connect your ListenBrainz user token below',
                  style: const TextStyle(color: VeluneColors.ink2, fontSize: 12),
                ),
                value: settings.listenbrainzEnabled,
                onChanged: (v) => ref
                    .read(settingsProvider.notifier)
                    .update((s) => s.copyWith(listenbrainzEnabled: v)),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 0, 16, 14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: _lbTokenCtrl,
                            obscureText: true,
                            decoration: InputDecoration(
                              hintText: 'ListenBrainz User Token',
                              isDense: true,
                              filled: true,
                              fillColor: VeluneColors.bgMain,
                              border: OutlineInputBorder(
                                borderRadius: BorderRadius.circular(10),
                              ),
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        FilledButton(
                          onPressed:
                              _validatingLb ? null : _validateListenBrainz,
                          child: Text(_validatingLb ? '...' : 'Verify'),
                        ),
                      ],
                    ),
                    if (_lbStatus != null) ...[
                      const SizedBox(height: 6),
                      Text(
                        _lbStatus!,
                        style: const TextStyle(
                          color: VeluneColors.ink2,
                          fontSize: 12,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ],
          ),

          _SectionTitle('About Onda'),
          _SettingsCard(
            children: [
              ListTile(
                leading: OndaMark(size: 38, accentColor: palette.accent),
                title: const Text('Onda'),
                subtitle: const Text(
                  'v0.1.0 · Cross-platform Android & iOS music client built with Flutter, InnerTube, MediaSession, fullscreen MV, and offline Hangul/Kana romanization.',
                  style: TextStyle(color: VeluneColors.ink2, fontSize: 12),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _SectionTitle extends StatelessWidget {
  final String text;
  const _SectionTitle(this.text);

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(4, 16, 4, 8),
      child: Text(
        text.toUpperCase(),
        style: const TextStyle(
          color: VeluneColors.ink3,
          fontSize: 11,
          fontWeight: FontWeight.w700,
          letterSpacing: 1.1,
        ),
      ),
    );
  }
}

class _SettingsCard extends StatelessWidget {
  final List<Widget> children;
  const _SettingsCard({required this.children});

  @override
  Widget build(BuildContext context) {
    return Container(
      decoration: BoxDecoration(
        color: VeluneColors.bgSurface,
        borderRadius: BorderRadius.circular(20),
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(children: children),
    );
  }
}
