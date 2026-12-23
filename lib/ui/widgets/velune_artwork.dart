import 'dart:math' as math;
import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import '../../core/theme/velune_theme.dart';
import '../../core/utils/artwork_url.dart';

/// High-resolution artwork loader that cascades through HD URL candidates
/// (`w1200` for Google CDN, `maxresdefault` -> `sddefault` -> `hqdefault` for YouTube)
/// and renders with high-quality filtering so large cards stay sharp.
class OndaHdArtwork extends StatefulWidget {
  final String? url;
  final BoxFit fit;
  final int googleSize;
  final bool cropLetterboxOnFallback;
  final WidgetBuilder? placeholderBuilder;
  final WidgetBuilder? errorBuilder;

  const OndaHdArtwork({
    super.key,
    required this.url,
    this.fit = BoxFit.cover,
    this.googleSize = 1200,
    this.cropLetterboxOnFallback = false,
    this.placeholderBuilder,
    this.errorBuilder,
  });

  @override
  State<OndaHdArtwork> createState() => _OndaHdArtworkState();
}

class _OndaHdArtworkState extends State<OndaHdArtwork> {
  late List<String> _candidates;
  int _index = 0;

  @override
  void initState() {
    super.initState();
    _candidates = highResArtworkCandidates(
      widget.url ?? '',
      googleSize: widget.googleSize,
    );
  }

  @override
  void didUpdateWidget(covariant OndaHdArtwork oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.url != widget.url ||
        oldWidget.googleSize != widget.googleSize) {
      _candidates = highResArtworkCandidates(
        widget.url ?? '',
        googleSize: widget.googleSize,
      );
      _index = 0;
    }
  }

  void _advanceCandidate(int failedIndex) {
    if (!mounted || failedIndex != _index) return;
    if (_index + 1 < _candidates.length) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted && _index == failedIndex && _index + 1 < _candidates.length) {
          setState(() => _index = failedIndex + 1);
        }
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_candidates.isEmpty || _index >= _candidates.length) {
      return widget.errorBuilder?.call(context) ??
          Container(color: VeluneColors.bgElevated);
    }

    final currentUrl = _candidates[_index];
    final currentIdx = _index;
    final hasNext = currentIdx + 1 < _candidates.length;
    final needsCrop =
        widget.cropLetterboxOnFallback && isLetterboxedYtThumb(currentUrl);

    Widget img = CachedNetworkImage(
      key: ValueKey(currentUrl),
      imageUrl: currentUrl,
      fit: widget.fit,
      filterQuality: FilterQuality.high,
      fadeInDuration: const Duration(milliseconds: 200),
      placeholder: (ctx, _) =>
          widget.placeholderBuilder?.call(ctx) ??
          Container(color: VeluneColors.bgElevated),
      errorWidget: (ctx, _, __) {
        if (hasNext) {
          _advanceCandidate(currentIdx);
          return widget.placeholderBuilder?.call(ctx) ??
              Container(color: VeluneColors.bgElevated);
        }
        return widget.errorBuilder?.call(ctx) ??
            Container(color: VeluneColors.bgElevated);
      },
    );

    if (needsCrop) {
      img = ClipRect(
        child: Transform.scale(scale: 1.35, child: img),
      );
    }
    return img;
  }
}

class VeluneArtwork extends StatelessWidget {
  final String? url;
  final double size;
  final double radius;
  final bool circular;
  final IconData fallbackIcon;

  const VeluneArtwork({
    super.key,
    required this.url,
    required this.size,
    this.radius = 12,
    this.circular = false,
    this.fallbackIcon = Icons.music_note_rounded,
  });

  @override
  Widget build(BuildContext context) {
    final shape = circular
        ? const BoxDecoration(
            shape: BoxShape.circle,
            color: VeluneColors.bgElevated,
          )
        : BoxDecoration(
            borderRadius: BorderRadius.circular(radius),
            color: VeluneColors.bgElevated,
          );

    final googleSize = size > 160 ? 1200 : 544;
    final image = (url != null && url!.isNotEmpty)
        ? OndaHdArtwork(
            url: url,
            googleSize: googleSize,
            cropLetterboxOnFallback: true,
            placeholderBuilder: (_) =>
                _PlaceholderBox(size: size, icon: fallbackIcon),
            errorBuilder: (_) =>
                _PlaceholderBox(size: size, icon: fallbackIcon),
          )
        : _PlaceholderBox(size: size, icon: fallbackIcon);

    return Container(
      width: size,
      height: size,
      decoration: shape,
      clipBehavior: Clip.antiAlias,
      child: image,
    );
  }
}

class _PlaceholderBox extends StatelessWidget {
  final double size;
  final IconData icon;
  const _PlaceholderBox({required this.size, required this.icon});

  @override
  Widget build(BuildContext context) {
    return Container(
      width: size,
      height: size,
      color: VeluneColors.bgElevated,
      alignment: Alignment.center,
      child: Icon(
        icon,
        size: math.min(size * 0.42, 36),
        color: VeluneColors.ink3,
      ),
    );
  }
}

/// Animated 3-bar equalizer pulse shown on the active playing track.
class PlayingBarsIndicator extends StatefulWidget {
  final Color color;
  final bool animate;
  final double size;

  const PlayingBarsIndicator({
    super.key,
    required this.color,
    required this.animate,
    this.size = 16,
  });

  @override
  State<PlayingBarsIndicator> createState() => _PlayingBarsIndicatorState();
}

class _PlayingBarsIndicatorState extends State<PlayingBarsIndicator>
    with SingleTickerProviderStateMixin {
  late final AnimationController _ctrl;

  @override
  void initState() {
    super.initState();
    _ctrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 900),
    );
    if (widget.animate) _ctrl.repeat();
  }

  @override
  void didUpdateWidget(covariant PlayingBarsIndicator oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.animate && !_ctrl.isAnimating) {
      _ctrl.repeat();
    } else if (!widget.animate && _ctrl.isAnimating) {
      _ctrl.stop();
    }
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _ctrl,
      builder: (_, __) {
        final t = _ctrl.value * math.pi * 2;
        final h1 = widget.animate ? 0.35 + 0.65 * (0.5 + 0.5 * math.sin(t)) : 0.4;
        final h2 =
            widget.animate ? 0.35 + 0.65 * (0.5 + 0.5 * math.sin(t + 2.1)) : 0.7;
        final h3 =
            widget.animate ? 0.35 + 0.65 * (0.5 + 0.5 * math.sin(t + 4.2)) : 0.5;
        final barW = widget.size * 0.2;
        return SizedBox(
          width: widget.size,
          height: widget.size,
          child: Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              _bar(barW, widget.size * h1),
              _bar(barW, widget.size * h2),
              _bar(barW, widget.size * h3),
            ],
          ),
        );
      },
    );
  }

  Widget _bar(double w, double h) {
    return Container(
      width: w,
      height: h.clamp(3.0, widget.size),
      decoration: BoxDecoration(
        color: widget.color,
        borderRadius: BorderRadius.circular(2),
      ),
    );
  }
}
