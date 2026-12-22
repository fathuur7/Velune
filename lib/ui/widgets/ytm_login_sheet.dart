import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:webview_flutter/webview_flutter.dart';
import '../../core/theme/velune_theme.dart';
import '../../providers/library_provider.dart';
import '../../providers/settings_provider.dart';
import '../../services/auth_service.dart';

Future<void> showYtmAccountSheet(BuildContext context) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    backgroundColor: VeluneColors.bgSurface,
    builder: (_) => const _YtmAccountSheet(),
  );
}

class _YtmAccountSheet extends ConsumerStatefulWidget {
  const _YtmAccountSheet();

  @override
  ConsumerState<_YtmAccountSheet> createState() => _YtmAccountSheetState();
}

class _YtmAccountSheetState extends ConsumerState<_YtmAccountSheet> {
  final TextEditingController _cookieCtrl = TextEditingController();
  final TextEditingController _authUserCtrl = TextEditingController(text: '0');
  bool _verifying = false;
  String? _error;

  @override
  void dispose() {
    _cookieCtrl.dispose();
    _authUserCtrl.dispose();
    super.dispose();
  }

  Future<void> _submitCookie(String rawCookie) async {
    setState(() {
      _verifying = true;
      _error = null;
    });
    try {
      final prof = await ref.read(libraryProvider.notifier).signInWithCookie(
            rawCookie,
            authUser: _authUserCtrl.text.trim(),
          );
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Signed in as ${prof.name}')),
        );
      }
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _verifying = false);
    }
  }

  Future<void> _openWebViewLogin() async {
    final captured = await Navigator.of(context).push<String>(
      MaterialPageRoute(builder: (_) => const _YtmWebViewLoginScreen()),
    );
    if (captured != null && captured.isNotEmpty && mounted) {
      await _submitCookie(captured);
    }
  }

  @override
  Widget build(BuildContext context) {
    final lib = ref.watch(libraryProvider);
    final palette = ref.watch(activePaletteProvider);
    final account = lib.account;

    return Padding(
      padding: EdgeInsets.only(
        bottom: MediaQuery.of(context).viewInsets.bottom,
      ),
      child: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(18, 12, 18, 24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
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
              const Text(
                'YouTube Music Account',
                style: TextStyle(
                  fontSize: 18,
                  fontWeight: FontWeight.w600,
                  color: VeluneColors.ink1,
                ),
              ),
              const SizedBox(height: 6),
              const Text(
                'Optional. Sync your Liked Songs, saved albums, and YouTube Music playlists. Credentials stay encrypted on your device.',
                style: TextStyle(color: VeluneColors.ink2, fontSize: 12.5),
              ),
              const SizedBox(height: 16),
              if (account != null) ...[
                Container(
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: VeluneColors.bgMain,
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(color: palette.pillBorder),
                  ),
                  child: Row(
                    children: [
                      CircleAvatar(
                        radius: 22,
                        backgroundColor: VeluneColors.bgElevated,
                        backgroundImage: account.avatarUrl != null
                            ? NetworkImage(account.avatarUrl!)
                            : null,
                        child: account.avatarUrl == null
                            ? const Icon(Icons.person_rounded)
                            : null,
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              account.name,
                              style: const TextStyle(
                                color: VeluneColors.ink1,
                                fontSize: 15,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                            if (account.handle != null || account.email != null)
                              Text(
                                account.handle ?? account.email!,
                                style: const TextStyle(
                                  color: VeluneColors.ink2,
                                  fontSize: 12,
                                ),
                              ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 14),
                Row(
                  children: [
                    Expanded(
                      child: FilledButton.icon(
                        onPressed: lib.isSyncingYtm
                            ? null
                            : () async {
                                try {
                                  final res = await ref
                                      .read(libraryProvider.notifier)
                                      .syncYtmLibrary();
                                  if (context.mounted) {
                                    ScaffoldMessenger.of(context).showSnackBar(
                                      SnackBar(
                                        content: Text(
                                          'Synced ${res.likedSynced} new likes, ${res.playlistsFound} playlists, ${res.albumsFound} albums',
                                        ),
                                      ),
                                    );
                                  }
                                } catch (e) {
                                  if (context.mounted) {
                                    ScaffoldMessenger.of(context).showSnackBar(
                                      SnackBar(content: Text('Sync failed: $e')),
                                    );
                                  }
                                }
                              },
                        icon: lib.isSyncingYtm
                            ? const SizedBox(
                                width: 15,
                                height: 15,
                                child: CircularProgressIndicator(strokeWidth: 2),
                              )
                            : const Icon(Icons.sync_rounded, size: 18),
                        label: Text(lib.isSyncingYtm ? 'Syncing...' : 'Sync Library'),
                      ),
                    ),
                    const SizedBox(width: 10),
                    OutlinedButton(
                      onPressed: () =>
                          ref.read(libraryProvider.notifier).signOutYtm(),
                      child: const Text('Sign Out'),
                    ),
                  ],
                ),
              ] else ...[
                SizedBox(
                  width: double.infinity,
                  child: FilledButton.icon(
                    onPressed: _verifying ? null : _openWebViewLogin,
                    icon: const Icon(Icons.login_rounded, size: 18),
                    label: const Text('Sign In with YouTube Music WebView'),
                  ),
                ),
                const SizedBox(height: 16),
                const Text(
                  'Or paste Cookie header manually (must contain SAPISID)',
                  style: TextStyle(
                    color: VeluneColors.ink2,
                    fontSize: 12.5,
                    fontWeight: FontWeight.w500,
                  ),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: _cookieCtrl,
                  minLines: 2,
                  maxLines: 4,
                  style: const TextStyle(fontSize: 12.5),
                  decoration: InputDecoration(
                    hintText: 'SAPISID=...; SID=...; __Secure-3PAPISID=...',
                    filled: true,
                    fillColor: VeluneColors.bgMain,
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(12),
                      borderSide: const BorderSide(color: VeluneColors.hairline),
                    ),
                  ),
                ),
                const SizedBox(height: 10),
                Row(
                  children: [
                    SizedBox(
                      width: 100,
                      child: TextField(
                        controller: _authUserCtrl,
                        decoration: InputDecoration(
                          labelText: 'AuthUser',
                          isDense: true,
                          filled: true,
                          fillColor: VeluneColors.bgMain,
                          border: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(10),
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: OutlinedButton(
                        onPressed: _verifying
                            ? null
                            : () => _submitCookie(_cookieCtrl.text),
                        child: Text(
                          _verifying ? 'Verifying...' : 'Verify Cookie',
                        ),
                      ),
                    ),
                  ],
                ),
                if (_error != null) ...[
                  const SizedBox(height: 10),
                  Text(
                    _error!,
                    style: const TextStyle(
                      color: VeluneColors.danger,
                      fontSize: 12.5,
                    ),
                  ),
                ],
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class _YtmWebViewLoginScreen extends StatefulWidget {
  const _YtmWebViewLoginScreen();

  @override
  State<_YtmWebViewLoginScreen> createState() => _YtmWebViewLoginScreenState();
}

class _YtmWebViewLoginScreenState extends State<_YtmWebViewLoginScreen> {
  late final WebViewController _ctrl;
  bool _checking = false;

  @override
  void initState() {
    super.initState();
    _ctrl = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setNavigationDelegate(
        NavigationDelegate(
          onPageFinished: (url) async {
            if (url.startsWith('https://music.youtube.com')) {
              await _tryCaptureCookies(autoClose: true);
            }
          },
        ),
      )
      ..loadRequest(
        Uri.parse(
          'https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fmusic.youtube.com%2F',
        ),
      );
  }

  Future<void> _tryCaptureCookies({bool autoClose = false}) async {
    if (_checking) return;
    setState(() => _checking = true);
    try {
      final raw = await _ctrl.runJavaScriptReturningResult('document.cookie');
      var cookieStr = raw.toString();
      if (cookieStr.startsWith('"') && cookieStr.endsWith('"')) {
        cookieStr = cookieStr.substring(1, cookieStr.length - 1);
      }
      cookieStr = cookieStr.replaceAll(r'\"', '"');
      if (extractSapisid(cookieStr) != null && mounted) {
        Navigator.of(context).pop(cookieStr);
      } else if (!autoClose && mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text(
              'Finish signing in until music.youtube.com loads, then tap Done.',
            ),
          ),
        );
      }
    } catch (_) {
    } finally {
      if (mounted) setState(() => _checking = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Sign in to YouTube Music'),
        actions: [
          TextButton(
            onPressed: _checking ? null : () => _tryCaptureCookies(autoClose: false),
            child: const Text('Done'),
          ),
        ],
      ),
      body: WebViewWidget(controller: _ctrl),
    );
  }
}
