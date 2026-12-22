import 'dart:math' as math;
import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import '../../core/theme/velune_theme.dart';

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
    this.radius = 10,
    this.circular = false,
    this.fallbackIcon = Icons.music_note_rounded,
  });

  @override
  Widget build(BuildContext context) {
    final shape = circular
        ? BoxDecoration(
            shape: BoxShape.circle,
            color: VeluneColors.bgElevated,
            border: Border.all(color: VeluneColors.hairline),
          )
        : BoxDecoration(
            borderRadius: BorderRadius.circular(radius),
            color: VeluneColors.bgElevated,
            border: Border.all(color: VeluneColors.hairline),
          );

    final image = (url != null && url!.isNotEmpty)
        ? CachedNetworkImage(
            imageUrl: url!,
            width: size,
            height: size,
            fit: BoxFit.cover,
            fadeInDuration: const Duration(milliseconds: 180),
            placeholder: (_, __) => _PlaceholderBox(size: size, icon: fallbackIcon),
            errorWidget: (_, __, ___) =>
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
