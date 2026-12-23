import 'package:flutter/material.dart';

/// Flagship machined vinyl-copper Onda emblem rendered from the master asset.
class OndaMark extends StatelessWidget {
  final double size;
  final Color accentColor;
  final Color? inkColor;
  final bool showContainer;

  const OndaMark({
    super.key,
    this.size = 32,
    this.accentColor = const Color(0xFFE6A478),
    this.inkColor,
    this.showContainer = true,
  });

  @override
  Widget build(BuildContext context) {
    final radius = size * 0.27;
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        color: const Color(0xFF080D10),
        borderRadius: BorderRadius.circular(radius),
        boxShadow: showContainer
            ? [
                BoxShadow(
                  color: Colors.black.withValues(alpha: 0.44),
                  blurRadius: size * 0.3,
                  offset: const Offset(0, 3),
                ),
              ]
            : null,
      ),
      clipBehavior: Clip.antiAlias,
      child: Transform.scale(
        scale: 1.28,
        child: Image.asset(
          'assets/icon/onda_icon.png',
          width: size,
          height: size,
          fit: BoxFit.cover,
          filterQuality: FilterQuality.high,
          errorBuilder: (_, __, ___) => Container(
            color: const Color(0xFF0A0D12),
            alignment: Alignment.center,
            child: Container(
              width: size * 0.42,
              height: size * 0.42,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: accentColor,
              ),
            ),
          ),
        ),
      ),
    );
  }
}
