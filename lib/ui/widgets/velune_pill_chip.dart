import 'package:flutter/material.dart';
import '../../core/theme/velune_theme.dart';

/// Borderless high-contrast stadium pill chip designed for Onda.
class VelunePillChip extends StatelessWidget {
  final String label;
  final bool selected;
  final TonalPalette palette;
  final VoidCallback onTap;
  final bool compact;
  final Color? unselectedBackground;

  const VelunePillChip({
    super.key,
    required this.label,
    required this.selected,
    required this.palette,
    required this.onTap,
    this.compact = false,
    this.unselectedBackground,
  });

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      onTap: onTap,
      behavior: HitTestBehavior.opaque,
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 180),
        curve: Curves.easeOutCubic,
        padding: EdgeInsets.symmetric(
          horizontal: compact ? 13 : 16,
          vertical: compact ? 7 : 9,
        ),
        decoration: BoxDecoration(
          color: selected
              ? palette.accent
              : (unselectedBackground ?? VeluneColors.bgSurface),
          borderRadius: BorderRadius.circular(999),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Text(
              label,
              maxLines: 1,
              softWrap: false,
              style: TextStyle(
                color: selected ? VeluneColors.bgBase : VeluneColors.ink2,
                fontSize: compact ? 11.5 : 12.5,
                fontWeight: selected ? FontWeight.w700 : FontWeight.w600,
                height: 1.15,
                letterSpacing: -0.1,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
