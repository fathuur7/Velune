import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

/// Onda editorial dark-paper palette with high-contrast serif/mono typography
/// and dynamic album-cover tonal accenting.
class VeluneColors {
  static const Color bgBase = Color(0xFF07090C);
  static const Color bgRail = Color(0xFF0A0D12);
  static const Color bgMain = Color(0xFF0C1016);
  static const Color bgDock = Color(0xFF10141B);
  static const Color bgSurface = Color(0xFF12171F);
  static const Color bgElevated = Color(0xFF1A212C);
  static const Color hairline = Color(0x18FFFFFF);

  static const Color ink1 = Color(0xFFF5F3EE);
  static const Color ink2 = Color(0xFF989FA9);
  static const Color ink3 = Color(0xFF5D6572);

  static const Color likePink = Color(0xFFF27D94);
  static const Color emerald = Color(0xFF34D399);
  static const Color danger = Color(0xFFFB7185);
}

/// Dynamic tonal palette extracted from current track artwork.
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

  /// Onda default warm copper-sand tonal scheme when idle or dynamic theme is off.
  static const TonalPalette defaultPalette = TonalPalette(
    accent: Color(0xFFE6A478),
    tonalHi: Color(0xFF261E1A),
    tonalMid: Color(0xFF141820),
    tonalLo: Color(0xFF07090C),
  );

  Color get pillBg => accent.withValues(alpha: 0.16);
  Color get pillBorder => accent.withValues(alpha: 0.28);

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
  final baseText =
      GoogleFonts.plusJakartaSansTextTheme(ThemeData.dark().textTheme).apply(
    bodyColor: VeluneColors.ink1,
    displayColor: VeluneColors.ink1,
  );
  final editorial = GoogleFonts.fraunces(color: VeluneColors.ink1);
  final displaySans = GoogleFonts.sora(color: VeluneColors.ink1);

  return ThemeData(
    useMaterial3: true,
    brightness: Brightness.dark,
    scaffoldBackgroundColor: VeluneColors.bgBase,
    colorScheme: ColorScheme.dark(
      primary: palette.accent,
      onPrimary: VeluneColors.bgBase,
      secondary: palette.accent.withValues(alpha: 0.82),
      surface: VeluneColors.bgSurface,
      onSurface: VeluneColors.ink1,
      error: VeluneColors.danger,
    ),
    textTheme: baseText.copyWith(
      displayLarge: editorial.copyWith(
        fontSize: 34,
        fontWeight: FontWeight.w600,
        letterSpacing: -0.9,
        height: 1.08,
      ),
      displayMedium: editorial.copyWith(
        fontSize: 28,
        fontWeight: FontWeight.w600,
        letterSpacing: -0.7,
        height: 1.12,
      ),
      headlineMedium: editorial.copyWith(
        fontSize: 24,
        fontWeight: FontWeight.w600,
        letterSpacing: -0.5,
        height: 1.16,
      ),
      headlineSmall: editorial.copyWith(
        fontSize: 21,
        fontWeight: FontWeight.w600,
        letterSpacing: -0.4,
        height: 1.18,
      ),
      titleLarge: displaySans.copyWith(
        fontSize: 17,
        fontWeight: FontWeight.w600,
        letterSpacing: -0.3,
      ),
      titleMedium: baseText.titleMedium?.copyWith(fontWeight: FontWeight.w600),
    ),
    appBarTheme: AppBarTheme(
      backgroundColor: Colors.transparent,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      scrolledUnderElevation: 0,
      titleTextStyle: editorial.copyWith(
        fontSize: 23,
        fontWeight: FontWeight.w600,
        letterSpacing: -0.5,
      ),
      iconTheme: const IconThemeData(color: VeluneColors.ink1),
    ),
    dividerColor: VeluneColors.hairline,
    cardColor: VeluneColors.bgSurface,
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: palette.accent,
        foregroundColor: VeluneColors.bgBase,
        textStyle: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13.5),
        shape: const StadiumBorder(),
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: VeluneColors.ink1,
        side: BorderSide(color: Colors.white.withValues(alpha: 0.16)),
        shape: const StadiumBorder(),
        padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 12),
      ),
    ),
    bottomSheetTheme: const BottomSheetThemeData(
      backgroundColor: VeluneColors.bgSurface,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
      ),
    ),
    snackBarTheme: SnackBarThemeData(
      backgroundColor: VeluneColors.bgElevated,
      contentTextStyle: const TextStyle(color: VeluneColors.ink1, fontSize: 13),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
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
      trackOutlineColor: WidgetStateProperty.all(Colors.transparent),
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

TextStyle ondaEditorialStyle({
  double fontSize = 24,
  Color color = VeluneColors.ink1,
  FontWeight fontWeight = FontWeight.w600,
  FontStyle fontStyle = FontStyle.normal,
  double letterSpacing = -0.5,
  double height = 1.15,
}) {
  return GoogleFonts.fraunces(
    fontSize: fontSize,
    color: color,
    fontWeight: fontWeight,
    fontStyle: fontStyle,
    letterSpacing: letterSpacing,
    height: height,
  );
}

TextStyle ondaMastheadStyle({
  double fontSize = 11,
  Color color = VeluneColors.ink2,
  FontWeight fontWeight = FontWeight.w700,
  double letterSpacing = 2.4,
}) {
  return GoogleFonts.sora(
    fontSize: fontSize,
    color: color,
    fontWeight: fontWeight,
    letterSpacing: letterSpacing,
  );
}
