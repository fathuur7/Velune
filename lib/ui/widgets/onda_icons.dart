import 'dart:math' as math;
import 'package:flutter/material.dart';

/// Bespoke editorial thin-stroke vector iconography for Onda.
/// Replaces thick generic Material icons across navigation chrome, headers,
/// and player controls with precision architectural geometry.
enum OndaGlyph {
  home,
  explore,
  library,
  friends,
  search,
  settings,
  account,
  play,
  pause,
  prev,
  next,
  shuffle,
  repeat,
  repeatOne,
  equalizer,
  radio,
  share,
  queue,
  fullscreen,
  fullscreenExit,
  heart,
  heartFilled,
  download,
  offlineDone,
  arrowUpRight,
  refresh,
  plus,
  moreHoriz,
}

class OndaIcon extends StatelessWidget {
  final OndaGlyph glyph;
  final double size;
  final Color color;
  final bool active;
  final double? strokeWidth;

  const OndaIcon(
    this.glyph, {
    super.key,
    this.size = 22,
    required this.color,
    this.active = false,
    this.strokeWidth,
  });

  @override
  Widget build(BuildContext context) {
    return CustomPaint(
      size: Size.square(size),
      painter: _OndaGlyphPainter(
        glyph: glyph,
        color: color,
        active: active,
        strokeWidth: strokeWidth ?? (active ? 2.0 : 1.75),
      ),
    );
  }
}

class _OndaGlyphPainter extends CustomPainter {
  final OndaGlyph glyph;
  final Color color;
  final bool active;
  final double strokeWidth;

  _OndaGlyphPainter({
    required this.glyph,
    required this.color,
    required this.active,
    required this.strokeWidth,
  });

  @override
  void paint(Canvas canvas, Size size) {
    final s = size.width;
    final stroke = Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = strokeWidth * (s / 24.0)
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;

    final fill = Paint()
      ..color = color
      ..style = PaintingStyle.fill;

    double px(double v) => v * s / 24.0;

    switch (glyph) {
      case OndaGlyph.home:
        // Clean sculptural house silhouette with rounded base and subtle doorway bar
        final house = Path()
          ..moveTo(px(4.2), px(10.6))
          ..lineTo(px(11.1), px(4.7))
          ..quadraticBezierTo(px(12.0), px(3.9), px(12.9), px(4.7))
          ..lineTo(px(19.8), px(10.6))
          ..lineTo(px(19.8), px(17.8))
          ..quadraticBezierTo(px(19.8), px(19.6), px(18.0), px(19.6))
          ..lineTo(px(6.0), px(19.6))
          ..quadraticBezierTo(px(4.2), px(19.6), px(4.2), px(17.8))
          ..close();
        if (active) {
          canvas.drawPath(house, stroke);
          final door = RRect.fromRectAndRadius(
            Rect.fromLTWH(px(10.1), px(13.6), px(3.8), px(6.0)),
            Radius.circular(px(1.9)),
          );
          canvas.drawRRect(door, fill);
        } else {
          canvas.drawPath(house, stroke);
          canvas.drawLine(
            Offset(px(10.2), px(16.0)),
            Offset(px(13.8), px(16.0)),
            stroke,
          );
        }

      case OndaGlyph.explore:
        // Precision vinyl-inspired compass disc with 4-point diamond needle
        canvas.drawCircle(Offset(px(12), px(12)), px(8.4), stroke);
        final star = Path()
          ..moveTo(px(15.6), px(8.4))
          ..lineTo(px(13.5), px(13.5))
          ..lineTo(px(8.4), px(15.6))
          ..lineTo(px(10.5), px(10.5))
          ..close();
        if (active) {
          canvas.drawPath(star, fill);
        } else {
          canvas.drawPath(star, stroke);
        }

      case OndaGlyph.library:
        // Architectural 3-spine record & album collection shelf (two upright + one leaned)
        canvas.drawLine(
          Offset(px(5.2), px(5.4)),
          Offset(px(5.2), px(18.8)),
          stroke,
        );
        canvas.drawLine(
          Offset(px(9.6), px(5.4)),
          Offset(px(9.6), px(18.8)),
          stroke,
        );
        final leaned = Path()
          ..moveTo(px(13.6), px(6.2))
          ..lineTo(px(18.4), px(18.6));
        canvas.drawPath(leaned, stroke);
        if (active) {
          canvas.drawRRect(
            RRect.fromRectAndRadius(
              Rect.fromLTWH(px(4.4), px(5.2), px(2.2), px(13.6)),
              Radius.circular(px(1.1)),
            ),
            fill,
          );
          canvas.drawRRect(
            RRect.fromRectAndRadius(
              Rect.fromLTWH(px(8.8), px(5.2), px(2.2), px(13.6)),
              Radius.circular(px(1.1)),
            ),
            fill,
          );
        }
        canvas.drawLine(
          Offset(px(3.6), px(19.0)),
          Offset(px(20.4), px(19.0)),
          stroke,
        );

      case OndaGlyph.friends:
        // Balanced dual listener silhouettes with crisp spacing
        canvas.drawCircle(
          Offset(px(8.8), px(8.4)),
          px(2.9),
          active ? fill : stroke,
        );
        final body1 = Path()
          ..moveTo(px(3.6), px(18.8))
          ..quadraticBezierTo(px(3.6), px(14.0), px(8.8), px(14.0))
          ..quadraticBezierTo(px(14.0), px(14.0), px(14.0), px(18.8));
        canvas.drawPath(body1, stroke);
        canvas.drawCircle(Offset(px(16.4), px(9.4)), px(2.2), stroke);
        final body2 = Path()
          ..moveTo(px(16.0), px(14.4))
          ..quadraticBezierTo(px(20.2), px(14.7), px(20.4), px(18.8));
        canvas.drawPath(body2, stroke);

      case OndaGlyph.search:
        // Precision optical lens + clean diagonal stem
        canvas.drawCircle(Offset(px(10.8), px(10.8)), px(6.4), stroke);
        canvas.drawLine(
          Offset(px(15.6), px(15.6)),
          Offset(px(19.8), px(19.8)),
          stroke,
        );

      case OndaGlyph.settings:
        // Precision studio mixer faders (3 vertical tracks with offset caps)
        final xs = [6.5, 12.0, 17.5];
        final knobs = [9.0, 15.2, 10.6];
        for (var i = 0; i < 3; i++) {
          canvas.drawLine(
            Offset(px(xs[i]), px(4.5)),
            Offset(px(xs[i]), px(knobs[i] - 2.4)),
            stroke,
          );
          canvas.drawLine(
            Offset(px(xs[i]), px(knobs[i] + 2.4)),
            Offset(px(xs[i]), px(19.5)),
            stroke,
          );
          canvas.drawCircle(Offset(px(xs[i]), px(knobs[i])), px(1.9), stroke);
        }

      case OndaGlyph.account:
        canvas.drawCircle(Offset(px(12), px(8.4)), px(3.4), stroke);
        final arc = Path()
          ..moveTo(px(5.2), px(19.4))
          ..quadraticBezierTo(px(5.2), px(14.2), px(12), px(14.2))
          ..quadraticBezierTo(px(18.8), px(14.2), px(18.8), px(19.4));
        canvas.drawPath(arc, stroke);

      case OndaGlyph.play:
        // Sculpted slightly-rounded editorial triangle
        final tri = Path()
          ..moveTo(px(7.4), px(5.6))
          ..quadraticBezierTo(px(7.4), px(4.2), px(8.8), px(4.9))
          ..lineTo(px(18.8), px(10.9))
          ..quadraticBezierTo(px(20.0), px(11.6), px(18.8), px(12.5))
          ..lineTo(px(8.8), px(18.9))
          ..quadraticBezierTo(px(7.4), px(19.6), px(7.4), px(18.2))
          ..close();
        canvas.drawPath(tri, fill);

      case OndaGlyph.pause:
        canvas.drawRRect(
          RRect.fromRectAndRadius(
            Rect.fromLTWH(px(6.6), px(5.2), px(3.8), px(13.6)),
            Radius.circular(px(1.9)),
          ),
          fill,
        );
        canvas.drawRRect(
          RRect.fromRectAndRadius(
            Rect.fromLTWH(px(13.6), px(5.2), px(3.8), px(13.6)),
            Radius.circular(px(1.9)),
          ),
          fill,
        );

      case OndaGlyph.prev:
        canvas.drawLine(
          Offset(px(5.8), px(6.2)),
          Offset(px(5.8), px(17.8)),
          stroke..strokeWidth = px(2.0),
        );
        final p = Path()
          ..moveTo(px(18.0), px(6.4))
          ..lineTo(px(9.4), px(12.0))
          ..lineTo(px(18.0), px(17.6))
          ..close();
        canvas.drawPath(p, fill);

      case OndaGlyph.next:
        canvas.drawLine(
          Offset(px(18.2), px(6.2)),
          Offset(px(18.2), px(17.8)),
          stroke..strokeWidth = px(2.0),
        );
        final p = Path()
          ..moveTo(px(6.0), px(6.4))
          ..lineTo(px(14.6), px(12.0))
          ..lineTo(px(6.0), px(17.6))
          ..close();
        canvas.drawPath(p, fill);

      case OndaGlyph.shuffle:
        final p = Path()
          ..moveTo(px(4.2), px(7.2))
          ..lineTo(px(8.6), px(7.2))
          ..lineTo(px(14.8), px(16.8))
          ..lineTo(px(19.4), px(16.8))
          ..moveTo(px(17.2), px(14.5))
          ..lineTo(px(19.6), px(16.8))
          ..lineTo(px(17.2), px(19.1))
          ..moveTo(px(4.2), px(16.8))
          ..lineTo(px(8.6), px(16.8))
          ..lineTo(px(10.6), px(13.8))
          ..moveTo(px(13.0), px(10.0))
          ..lineTo(px(14.8), px(7.2))
          ..lineTo(px(19.4), px(7.2))
          ..moveTo(px(17.2), px(4.9))
          ..lineTo(px(19.6), px(7.2))
          ..lineTo(px(17.2), px(9.5));
        canvas.drawPath(p, stroke);

      case OndaGlyph.repeat:
      case OndaGlyph.repeatOne:
        final p = Path()
          ..moveTo(px(17.2), px(4.6))
          ..lineTo(px(19.8), px(7.2))
          ..lineTo(px(17.2), px(9.8))
          ..moveTo(px(4.8), px(11.6))
          ..lineTo(px(4.8), px(9.6))
          ..quadraticBezierTo(px(4.8), px(7.2), px(7.4), px(7.2))
          ..lineTo(px(19.4), px(7.2))
          ..moveTo(px(6.8), px(19.4))
          ..lineTo(px(4.2), px(16.8))
          ..lineTo(px(6.8), px(14.2))
          ..moveTo(px(19.2), px(12.4))
          ..lineTo(px(19.2), px(14.4))
          ..quadraticBezierTo(px(19.2), px(16.8), px(16.6), px(16.8))
          ..lineTo(px(4.6), px(16.8));
        canvas.drawPath(p, stroke);
        if (glyph == OndaGlyph.repeatOne) {
          canvas.drawCircle(Offset(px(12), px(12)), px(1.5), fill);
        }

      case OndaGlyph.equalizer:
        // Precision harmonic 4-bar waveform glyph
        final bars = [
          (6.0, 10.2, 17.8),
          (10.0, 5.8, 17.8),
          (14.0, 8.6, 17.8),
          (18.0, 11.8, 17.8),
        ];
        for (final (x, y0, y1) in bars) {
          canvas.drawLine(Offset(px(x), px(y0)), Offset(px(x), px(y1)), stroke);
        }

      case OndaGlyph.radio:
        // Concentric acoustic broadcast arcs
        canvas.drawCircle(Offset(px(12), px(12)), px(1.8), fill);
        for (final r in [5.2, 8.6]) {
          canvas.drawArc(
            Rect.fromCircle(center: Offset(px(12), px(12)), radius: px(r)),
            -math.pi * 0.32,
            math.pi * 0.64,
            false,
            stroke,
          );
          canvas.drawArc(
            Rect.fromCircle(center: Offset(px(12), px(12)), radius: px(r)),
            math.pi * 0.68,
            math.pi * 0.64,
            false,
            stroke,
          );
        }

      case OndaGlyph.share:
        // Minimal editorial upward share arrow + open tray
        final p = Path()
          ..moveTo(px(12), px(15.2))
          ..lineTo(px(12), px(4.8))
          ..moveTo(px(8.2), px(8.4))
          ..lineTo(px(12), px(4.6))
          ..lineTo(px(15.8), px(8.4))
          ..moveTo(px(5.2), px(13.8))
          ..lineTo(px(5.2), px(18.2))
          ..quadraticBezierTo(px(5.2), px(19.4), px(6.4), px(19.4))
          ..lineTo(px(17.6), px(19.4))
          ..quadraticBezierTo(px(18.8), px(19.4), px(18.8), px(18.2))
          ..lineTo(px(18.8), px(13.8));
        canvas.drawPath(p, stroke);

      case OndaGlyph.queue:
        // Precision liner-note stack + small play wedge
        canvas.drawLine(Offset(px(4.5), px(7.0)), Offset(px(19.5), px(7.0)), stroke);
        canvas.drawLine(Offset(px(4.5), px(12.0)), Offset(px(14.5), px(12.0)), stroke);
        canvas.drawLine(Offset(px(4.5), px(17.0)), Offset(px(12.5), px(17.0)), stroke);
        final wedge = Path()
          ..moveTo(px(16.2), px(13.2))
          ..lineTo(px(20.0), px(15.6))
          ..lineTo(px(16.2), px(18.0))
          ..close();
        canvas.drawPath(wedge, fill);

      case OndaGlyph.fullscreen:
        // Architectural 4-corner frame brackets
        final p = Path()
          ..moveTo(px(4.8), px(9.2))
          ..lineTo(px(4.8), px(4.8))
          ..lineTo(px(9.2), px(4.8))
          ..moveTo(px(14.8), px(4.8))
          ..lineTo(px(19.2), px(4.8))
          ..lineTo(px(19.2), px(9.2))
          ..moveTo(px(19.2), px(14.8))
          ..lineTo(px(19.2), px(19.2))
          ..lineTo(px(14.8), px(19.2))
          ..moveTo(px(9.2), px(19.2))
          ..lineTo(px(4.8), px(19.2))
          ..lineTo(px(4.8), px(14.8));
        canvas.drawPath(p, stroke);

      case OndaGlyph.fullscreenExit:
        final p = Path()
          ..moveTo(px(9.2), px(4.8))
          ..lineTo(px(9.2), px(9.2))
          ..lineTo(px(4.8), px(9.2))
          ..moveTo(px(19.2), px(9.2))
          ..lineTo(px(14.8), px(9.2))
          ..lineTo(px(14.8), px(4.8))
          ..moveTo(px(14.8), px(19.2))
          ..lineTo(px(14.8), px(14.8))
          ..lineTo(px(19.2), px(14.8))
          ..moveTo(px(4.8), px(14.8))
          ..lineTo(px(9.2), px(14.8))
          ..lineTo(px(9.2), px(19.2));
        canvas.drawPath(p, stroke);

      case OndaGlyph.heart:
      case OndaGlyph.heartFilled:
        final p = Path()
          ..moveTo(px(12), px(19.4))
          ..cubicTo(px(6.2), px(15.2), px(3.8), px(11.6), px(3.8), px(8.5))
          ..cubicTo(px(3.8), px(5.8), px(5.9), px(4.2), px(8.3), px(4.2))
          ..cubicTo(px(10.0), px(4.2), px(11.3), px(5.1), px(12.0), px(6.4))
          ..cubicTo(px(12.7), px(5.1), px(14.0), px(4.2), px(15.7), px(4.2))
          ..cubicTo(px(18.1), px(4.2), px(20.2), px(5.8), px(20.2), px(8.5))
          ..cubicTo(px(20.2), px(11.6), px(17.8), px(15.2), px(12), px(19.4))
          ..close();
        canvas.drawPath(
          p,
          glyph == OndaGlyph.heartFilled ? fill : stroke,
        );

      case OndaGlyph.download:
        final p = Path()
          ..moveTo(px(12), px(4.6))
          ..lineTo(px(12), px(14.8))
          ..moveTo(px(8.2), px(11.2))
          ..lineTo(px(12), px(15.0))
          ..lineTo(px(15.8), px(11.2))
          ..moveTo(px(5.2), px(18.8))
          ..lineTo(px(18.8), px(18.8));
        canvas.drawPath(p, stroke);

      case OndaGlyph.offlineDone:
        canvas.drawCircle(Offset(px(12), px(12)), px(8.2), stroke);
        final check = Path()
          ..moveTo(px(8.4), px(12.2))
          ..lineTo(px(10.9), px(14.6))
          ..lineTo(px(15.8), px(9.4));
        canvas.drawPath(check, stroke);

      case OndaGlyph.arrowUpRight:
        final p = Path()
          ..moveTo(px(7.2), px(16.8))
          ..lineTo(px(16.8), px(7.2))
          ..moveTo(px(9.4), px(7.2))
          ..lineTo(px(16.8), px(7.2))
          ..lineTo(px(16.8), px(14.6));
        canvas.drawPath(p, stroke);

      case OndaGlyph.refresh:
        // Precision open circular arc + crisp directional arrowhead
        canvas.drawArc(
          Rect.fromCircle(center: Offset(px(12), px(12)), radius: px(7.2)),
          -math.pi * 0.25,
          math.pi * 1.58,
          false,
          stroke,
        );
        final head = Path()
          ..moveTo(px(14.4), px(5.6))
          ..lineTo(px(17.8), px(6.4))
          ..lineTo(px(17.0), px(9.8));
        canvas.drawPath(head, stroke);

      case OndaGlyph.plus:
        canvas.drawLine(
          Offset(px(12), px(5.4)),
          Offset(px(12), px(18.6)),
          stroke,
        );
        canvas.drawLine(
          Offset(px(5.4), px(12)),
          Offset(px(18.6), px(12)),
          stroke,
        );

      case OndaGlyph.moreHoriz:
        for (final x in [6.2, 12.0, 17.8]) {
          canvas.drawCircle(Offset(px(x), px(12)), px(1.35), fill);
        }
    }
  }

  @override
  bool shouldRepaint(covariant _OndaGlyphPainter old) =>
      old.glyph != glyph ||
      old.color != color ||
      old.active != active ||
      old.strokeWidth != strokeWidth;
}
