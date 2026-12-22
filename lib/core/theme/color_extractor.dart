import 'dart:math' as math;
import 'dart:typed_data';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:image/image.dart' as img;
import 'velune_theme.dart';

class _HueBucket {
  double weight = 0;
  double hSum = 0;
  double sSum = 0;
  double lSum = 0;
  int count = 0;
}

/// Pure-Dart 24-hue bucket Material-You tonal palette extractor matching
/// Velune Desktop (`src/utils/colorExtract.ts`).
TonalPalette extractTonalPaletteFromBytes(Uint8List bytes) {
  if (bytes.isEmpty) return TonalPalette.defaultPalette;
  try {
    final decoded = img.decodeImage(bytes);
    if (decoded == null) return TonalPalette.defaultPalette;
    final scaled = img.copyResize(decoded, width: 28, height: 28);

    final buckets = List.generate(24, (_) => _HueBucket());

    for (int y = 0; y < scaled.height; y++) {
      for (int x = 0; x < scaled.width; x++) {
        final px = scaled.getPixel(x, y);
        if (px.a.toInt() < 200) continue;

        final hsl = _rgbToHsl(px.r.toInt(), px.g.toInt(), px.b.toInt());
        final h = hsl.$1;
        final s = hsl.$2;
        final l = hsl.$3;
        if (l < 0.08 || l > 0.92) continue;

        final idx = math.min(23, (h * 24).floor());
        final weight = 0.25 + s * 2.4 * (1.0 - (l - 0.5).abs());
        final b = buckets[idx];
        b.weight += weight;
        b.hSum += h * weight;
        b.sSum += s * weight;
        b.lSum += l * weight;
        b.count += 1;
      }
    }

    buckets.sort((a, b) => b.weight.compareTo(a.weight));
    final top = buckets.first;
    if (top.weight <= 0.1) return TonalPalette.defaultPalette;

    final hue = top.hSum / top.weight;
    final avgSat = top.sSum / top.weight;

    // Clamped saturation: cohesive, never neon
    final accentSat = math.min(0.62, math.max(0.18, avgSat * 0.85));
    final washSat = math.min(0.54, math.max(0.14, avgSat * 0.78));

    return TonalPalette(
      accent: _hslToColor(hue, accentSat, 0.76),
      tonalHi: _hslToColor(hue, washSat, 0.23),
      tonalMid: _hslToColor(hue, washSat * 0.92, 0.15),
      tonalLo: _hslToColor(hue, washSat * 0.85, 0.08),
    );
  } catch (_) {
    return TonalPalette.defaultPalette;
  }
}

/// Runs palette extraction off the main UI isolate.
Future<TonalPalette> extractTonalPaletteAsync(Uint8List bytes) {
  return compute(extractTonalPaletteFromBytes, bytes);
}

(double, double, double) _rgbToHsl(int r, int g, int b) {
  final rn = r / 255.0;
  final gn = g / 255.0;
  final bn = b / 255.0;
  final maxC = math.max(rn, math.max(gn, bn));
  final minC = math.min(rn, math.min(gn, bn));
  double h = 0.0;
  double s = 0.0;
  final l = (maxC + minC) / 2.0;

  if (maxC != minC) {
    final d = maxC - minC;
    s = l > 0.5 ? d / (2.0 - maxC - minC) : d / (maxC + minC);
    if (maxC == rn) {
      h = (gn - bn) / d + (gn < bn ? 6.0 : 0.0);
    } else if (maxC == gn) {
      h = (bn - rn) / d + 2.0;
    } else {
      h = (rn - gn) / d + 4.0;
    }
    h /= 6.0;
  }
  return (h, s, l);
}

Color _hslToColor(double h, double s, double l) {
  if (s == 0.0) {
    final v = (l * 255).round().clamp(0, 255);
    return Color.fromARGB(255, v, v, v);
  }
  double hue2rgb(double p, double q, double t) {
    var tt = t;
    if (tt < 0) tt += 1.0;
    if (tt > 1) tt -= 1.0;
    if (tt < 1.0 / 6.0) return p + (q - p) * 6.0 * tt;
    if (tt < 0.5) return q;
    if (tt < 2.0 / 3.0) return p + (q - p) * (2.0 / 3.0 - tt) * 6.0;
    return p;
  }

  final q = l < 0.5 ? l * (1.0 + s) : l + s - l * s;
  final p = 2.0 * l - q;
  final r = (hue2rgb(p, q, h + 1.0 / 3.0) * 255).round().clamp(0, 255);
  final g = (hue2rgb(p, q, h) * 255).round().clamp(0, 255);
  final b = (hue2rgb(p, q, h - 1.0 / 3.0) * 255).round().clamp(0, 255);
  return Color.fromARGB(255, r, g, b);
}
