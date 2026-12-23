import 'dart:io';
import 'dart:ui' as ui;
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import 'package:share_plus/share_plus.dart';
import '../../core/models/music_models.dart';
import '../../core/theme/velune_theme.dart';
import '../../providers/settings_provider.dart';
import 'onda_mark.dart';
import 'velune_artwork.dart';
import 'velune_pill_chip.dart';

Future<void> showShareCardSheet(
  BuildContext context, {
  required Track track,
  String? lyricQuote,
  String? romanizedQuote,
}) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    backgroundColor: VeluneColors.bgSurface,
    builder: (_) => _ShareCardSheet(
      track: track,
      lyricQuote: lyricQuote,
      romanizedQuote: romanizedQuote,
    ),
  );
}

class _ShareCardSheet extends ConsumerStatefulWidget {
  final Track track;
  final String? lyricQuote;
  final String? romanizedQuote;

  const _ShareCardSheet({
    required this.track,
    this.lyricQuote,
    this.romanizedQuote,
  });

  @override
  ConsumerState<_ShareCardSheet> createState() => _ShareCardSheetState();
}

class _ShareCardSheetState extends ConsumerState<_ShareCardSheet> {
  final GlobalKey _cardKey = GlobalKey();
  bool _exporting = false;
  bool _includeLyric = true;
  bool _darkObsidian = false;

  Future<void> _exportAndShare() async {
    if (_exporting) return;
    setState(() => _exporting = true);
    try {
      final boundary =
          _cardKey.currentContext?.findRenderObject() as RenderRepaintBoundary?;
      if (boundary == null) return;
      final image = await boundary.toImage(pixelRatio: 3.0);
      final byteData = await image.toByteData(format: ui.ImageByteFormat.png);
      if (byteData == null) return;

      final dir = await getTemporaryDirectory();
      final outPath = p.join(
        dir.path,
        'onda_share_${widget.track.videoId}_${DateTime.now().millisecondsSinceEpoch}.png',
      );
      final file = File(outPath);
      await file.writeAsBytes(byteData.buffer.asUint8List());

      await Share.shareXFiles(
        [XFile(file.path)],
        text:
            '${widget.track.title} - ${widget.track.artistDisplay}\nhttps://music.youtube.com/watch?v=${widget.track.videoId}',
      );
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Could not export share card: $e')),
        );
      }
    } finally {
      if (mounted) setState(() => _exporting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final palette = ref.watch(activePaletteProvider);
    final hasLyric =
        widget.lyricQuote != null && widget.lyricQuote!.trim().isNotEmpty;

    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 12, 20, 20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 36,
              height: 4,
              margin: const EdgeInsets.only(bottom: 14),
              decoration: BoxDecoration(
                color: VeluneColors.ink3.withValues(alpha: 0.4),
                borderRadius: BorderRadius.circular(2),
              ),
            ),
            Row(
              children: [
                const Expanded(
                  child: Text(
                    'Share Card',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 17,
                      fontWeight: FontWeight.w600,
                      color: VeluneColors.ink1,
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                VelunePillChip(
                  label: 'Noir',
                  selected: _darkObsidian,
                  palette: palette,
                  compact: true,
                  unselectedBackground: VeluneColors.bgElevated,
                  onTap: () => setState(() => _darkObsidian = !_darkObsidian),
                ),
                if (hasLyric) ...[
                  const SizedBox(width: 6),
                  VelunePillChip(
                    label: 'Lyric',
                    selected: _includeLyric,
                    palette: palette,
                    compact: true,
                    unselectedBackground: VeluneColors.bgElevated,
                    onTap: () => setState(() => _includeLyric = !_includeLyric),
                  ),
                ],
              ],
            ),
            const SizedBox(height: 16),
            RepaintBoundary(
              key: _cardKey,
              child: Container(
                width: double.infinity,
                padding: const EdgeInsets.all(22),
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment.topLeft,
                    end: Alignment.bottomRight,
                    colors: _darkObsidian
                        ? const [Color(0xFF141922), Color(0xFF080A0E)]
                        : [palette.tonalHi, palette.tonalMid, palette.tonalLo],
                  ),
                  borderRadius: BorderRadius.circular(26),
                  border: Border.all(
                    color: Colors.white.withValues(alpha: 0.1),
                  ),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        VeluneArtwork(
                          url: widget.track.thumbnail,
                          size: 64,
                          radius: 12,
                        ),
                        const SizedBox(width: 14),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                widget.track.title,
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  color: VeluneColors.ink1,
                                  fontSize: 18,
                                  fontWeight: FontWeight.w700,
                                  height: 1.2,
                                ),
                              ),
                              const SizedBox(height: 4),
                              Text(
                                widget.track.artistDisplay,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(
                                  color: VeluneColors.ink2,
                                  fontSize: 13.5,
                                  fontWeight: FontWeight.w500,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                    if (hasLyric && _includeLyric) ...[
                      const SizedBox(height: 22),
                      Text(
                        widget.lyricQuote!.trim(),
                        style: const TextStyle(
                          color: VeluneColors.ink1,
                          fontSize: 21,
                          fontWeight: FontWeight.w700,
                          height: 1.32,
                        ),
                      ),
                      if (widget.romanizedQuote != null &&
                          widget.romanizedQuote!.trim().isNotEmpty) ...[
                        const SizedBox(height: 6),
                        Text(
                          widget.romanizedQuote!.trim(),
                          style: TextStyle(
                            color: palette.accent.withValues(alpha: 0.9),
                            fontSize: 13.5,
                            fontWeight: FontWeight.w500,
                          ),
                        ),
                      ],
                    ],
                    const SizedBox(height: 22),
                    Row(
                      children: [
                        OndaMark(size: 24, accentColor: palette.accent),
                        const SizedBox(width: 9),
                        Text(
                          'ONDA',
                          style: TextStyle(
                            color: palette.accent,
                            fontSize: 11.5,
                            fontWeight: FontWeight.w800,
                            letterSpacing: 2.8,
                          ),
                        ),
                        const Spacer(),
                        Flexible(
                          child: Text(
                            widget.track.album?.name ?? 'YouTube Music',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              color: VeluneColors.ink3,
                              fontSize: 11,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 18),
            SizedBox(
              width: double.infinity,
              child: FilledButton.icon(
                onPressed: _exporting ? null : _exportAndShare,
                icon: _exporting
                    ? const SizedBox(
                        width: 16,
                        height: 16,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Icon(Icons.ios_share_rounded, size: 18),
                label: Text(_exporting ? 'Rendering PNG...' : 'Share Card'),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
