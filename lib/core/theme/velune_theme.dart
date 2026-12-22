import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

/// Warm obsidian palette matching Velune Desktop (`src/index.css`).
class VeluneColors {
  static const Color bgBase = Color(0xFF0B0B0A);
  static const Color bgRail = Color(0xFF0A0A0A);
  static const Color bgMain = Color(0xFF0E0E0D);
  static const Color bgDock = Color(0xFF10100F);
  static const Color bgSurface = Color(0xFF151513);
  static const Color bgElevated = Color(0xFF1D1D1A);
  static const Color hairline = Color(0x0FFFFFFF); // rgba(255,255,255,0.06)

  static const Color ink1 = Color(0xFFF5F5F4);
  static const Color ink2 = Color(0xFFA3A099);
  static const Color ink3 = Color(0xFF6C6963);

  static const Color likePink = Color(0xFFF48EA6);
  static const Color emerald = Color(0xFF00D492);
  static const Color danger = Color(0xFFFF637E);
}

/// Dynamic Material-You-style tonal palette extracted from current track artwork.
class TonalPalette {
  final Color accent;
  final Color tonalHi;
  final Color tonalMid;
  final Color tonalLo;

  const TonalPalette({
    required this.accent,
    required this.tonalHi,
    required this.tonalMid,
    required this.tonalLo,
  });

  /// Velune default warm stone-olive tonal scheme when idle or dynamic theme is off.
  static const TonalPalette defaultPalette = TonalPalette(
    accent: Color(0xFFD8D1BE),
    tonalHi: Color(0xFF2B2720),
    tonalMid: Color(0xFF1E1B16),
    tonalLo: Color(0xFF100E0C),
  );

  Color get pillBg => accent.withValues(alpha: 0.15);
  Color get pillBorder => accent.withValues(alpha: 0.26);

  static TonalPalette lerp(TonalPalette a, TonalPalette b, double t) {
    return TonalPalette(
      accent: Color.lerp(a.accent, b.accent, t) ?? b.accent,
      tonalHi: Color.lerp(a.tonalHi, b.tonalHi, t) ?? b.tonalHi,
      tonalMid: Color.lerp(a.tonalMid, b.tonalMid, t) ?? b.tonalMid,
      tonalLo: Color.lerp(a.tonalLo, b.tonalLo, t) ?? b.tonalLo,
    );
  }

  @override
  bool operator ==(Object other) =>
      other is TonalPalette &&
      accent == other.accent &&
      tonalHi == other.tonalHi &&
      tonalMid == other.tonalMid &&
      tonalLo == other.tonalLo;

  @override
  int get hashCode => Object.hash(accent, tonalHi, tonalMid, tonalLo);
}

ThemeData buildVeluneTheme(TonalPalette palette) {
  final baseText = GoogleFonts.dmSansTextTheme(ThemeData.dark().textTheme).apply(
    bodyColor: VeluneColors.ink1,
    displayColor: VeluneColors.ink1,
  );
  final displayStyle = GoogleFonts.outfit(color: VeluneColors.ink1);

  return ThemeData(
    useMaterial3: true,
    brightness: Brightness.dark,
    scaffoldBackgroundColor: VeluneColors.bgBase,
    colorScheme: ColorScheme.dark(
      primary: palette.accent,
      onPrimary: VeluneColors.bgBase,
      secondary: palette.accent.withValues(alpha: 0.8),
      surface: VeluneColors.bgSurface,
      onSurface: VeluneColors.ink1,
      error: VeluneColors.danger,
    ),
    textTheme: baseText.copyWith(
      displayLarge: displayStyle.copyWith(fontSize: 32, fontWeight: FontWeight.w700),
      displayMedium: displayStyle.copyWith(fontSize: 26, fontWeight: FontWeight.w700),
      headlineMedium: displayStyle.copyWith(fontSize: 22, fontWeight: FontWeight.w600),
      headlineSmall: displayStyle.copyWith(fontSize: 19, fontWeight: FontWeight.w600),
      titleLarge: displayStyle.copyWith(fontSize: 17, fontWeight: FontWeight.w600),
      titleMedium: baseText.titleMedium?.copyWith(fontWeight: FontWeight.w600),
    ),
    appBarTheme: AppBarTheme(
      backgroundColor: Colors.transparent,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      scrolledUnderElevation: 0,
      titleTextStyle: displayStyle.copyWith(
        fontSize: 20,
        fontWeight: FontWeight.w600,
        letterSpacing: -0.3,
      ),
      iconTheme: const IconThemeData(color: VeluneColors.ink1),
    ),
    dividerColor: VeluneColors.hairline,
    cardColor: VeluneColors.bgSurface,
    bottomSheetTheme: const BottomSheetThemeData(
      backgroundColor: VeluneColors.bgSurface,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
    ),
    snackBarTheme: SnackBarThemeData(
      backgroundColor: VeluneColors.bgElevated,
      contentTextStyle: const TextStyle(color: VeluneColors.ink1, fontSize: 13),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(14),
        side: const BorderSide(color: VeluneColors.hairline),
      ),
      behavior: SnackBarBehavior.floating,
    ),
    sliderTheme: SliderThemeData(
      activeTrackColor: palette.accent,
      inactiveTrackColor: Colors.white.withValues(alpha: 0.14),
      thumbColor: palette.accent,
      overlayColor: palette.accent.withValues(alpha: 0.16),
      trackHeight: 3,
      thumbShape: const RoundSliderThumbShape(enabledThumbRadius: 6),
    ),
    switchTheme: SwitchThemeData(
      thumbColor: WidgetStateProperty.resolveWith((states) {
        return states.contains(WidgetState.selected)
            ? VeluneColors.bgBase
            : VeluneColors.ink2;
      }),
      trackColor: WidgetStateProperty.resolveWith((states) {
        return states.contains(WidgetState.selected)
            ? palette.accent
            : VeluneColors.bgElevated;
      }),
      trackOutlineColor: WidgetStateProperty.all(VeluneColors.hairline),
    ),
  );
}

TextStyle veluneMonoStyle({
  double fontSize = 12,
  Color color = VeluneColors.ink2,
  FontWeight fontWeight = FontWeight.w500,
}) {
  return GoogleFonts.jetBrainsMono(
    fontSize: fontSize,
    color: color,
    fontWeight: fontWeight,
    fontFeatures: const [FontFeature.tabularFigures()],
  );
}
