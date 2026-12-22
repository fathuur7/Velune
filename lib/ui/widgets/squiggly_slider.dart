import 'dart:math' as math;
import 'package:flutter/material.dart';

/// Velune's signature squiggly waveform progress slider.
/// Gently undulates on the played portion while playing and flattens smoothly when paused.
class SquigglySlider extends StatefulWidget {
  final double value; // 0.0 .. 1.0
  final double buffered; // 0.0 .. 1.0
  final bool isPlaying;
  final Color activeColor;
  final Color inactiveColor;
  final Color bufferedColor;
  final ValueChanged<double>? onChanged;
  final ValueChanged<double>? onChangeEnd;

  const SquigglySlider({
    super.key,
    required this.value,
    this.buffered = 0.0,
    required this.isPlaying,
    required this.activeColor,
    required this.inactiveColor,
    required this.bufferedColor,
    this.onChanged,
    this.onChangeEnd,
  });

  @override
  State<SquigglySlider> createState() => _SquigglySliderState();
}

class _SquigglySliderState extends State<SquigglySlider>
    with TickerProviderStateMixin {
  late final AnimationController _phaseCtrl;
  late final AnimationController _ampCtrl;
  double? _dragValue;

  @override
  void initState() {
    super.initState();
    _phaseCtrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 1400),
    );
    _ampCtrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 260),
      value: widget.isPlaying ? 1.0 : 0.0,
    );
    if (widget.isPlaying) _phaseCtrl.repeat();
  }

  @override
  void didUpdateWidget(covariant SquigglySlider oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.isPlaying != oldWidget.isPlaying) {
      if (widget.isPlaying) {
        _phaseCtrl.repeat();
        _ampCtrl.forward();
      } else {
        _ampCtrl.reverse().then((_) {
          if (mounted && !widget.isPlaying) _phaseCtrl.stop();
        });
      }
    }
  }

  @override
  void dispose() {
    _phaseCtrl.dispose();
    _ampCtrl.dispose();
    super.dispose();
  }

  double _localDxToValue(double dx, double width) {
    if (width <= 0) return 0.0;
    return (dx / width).clamp(0.0, 1.0);
  }

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, constraints) {
        final w = constraints.maxWidth;
        final displayValue = (_dragValue ?? widget.value).clamp(0.0, 1.0);
        return GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTapDown: (d) {
            final v = _localDxToValue(d.localPosition.dx, w);
            widget.onChanged?.call(v);
            widget.onChangeEnd?.call(v);
          },
          onHorizontalDragStart: (d) {
            final v = _localDxToValue(d.localPosition.dx, w);
            setState(() => _dragValue = v);
            widget.onChanged?.call(v);
          },
          onHorizontalDragUpdate: (d) {
            final v = _localDxToValue(d.localPosition.dx, w);
            setState(() => _dragValue = v);
            widget.onChanged?.call(v);
          },
          onHorizontalDragEnd: (_) {
            final v = _dragValue ?? widget.value;
            setState(() => _dragValue = null);
            widget.onChangeEnd?.call(v);
          },
          onHorizontalDragCancel: () {
            setState(() => _dragValue = null);
          },
          child: SizedBox(
            height: 30,
            width: double.infinity,
            child: AnimatedBuilder(
              animation: Listenable.merge([_phaseCtrl, _ampCtrl]),
              builder: (_, __) {
                return CustomPaint(
                  painter: _SquigglyPainter(
                    value: displayValue,
                    buffered: widget.buffered.clamp(0.0, 1.0),
                    phase: _phaseCtrl.value * math.pi * 2,
                    amplitude: 3.1 * _ampCtrl.value,
                    dragging: _dragValue != null,
                    activeColor: widget.activeColor,
                    inactiveColor: widget.inactiveColor,
                    bufferedColor: widget.bufferedColor,
                  ),
                );
              },
            ),
          ),
        );
      },
    );
  }
}

class _SquigglyPainter extends CustomPainter {
  final double value;
  final double buffered;
  final double phase;
  final double amplitude;
  final bool dragging;
  final Color activeColor;
  final Color inactiveColor;
  final Color bufferedColor;

  _SquigglyPainter({
    required this.value,
    required this.buffered,
    required this.phase,
    required this.amplitude,
    required this.dragging,
    required this.activeColor,
    required this.inactiveColor,
    required this.bufferedColor,
  });

  @override
  void paint(Canvas canvas, Size size) {
    final cy = size.height / 2;
    const padX = 7.0;
    final trackW = math.max(1.0, size.width - padX * 2);
    final thumbX = padX + trackW * value;
    final bufX = padX + trackW * buffered;

    // 1. Inactive base track
    final inactivePaint = Paint()
      ..color = inactiveColor
      ..strokeWidth = 2.6
      ..strokeCap = StrokeCap.round
      ..style = PaintingStyle.stroke;
    canvas.drawLine(
      Offset(thumbX, cy),
      Offset(padX + trackW, cy),
      inactivePaint,
    );

    // 2. Buffered overlay
    if (bufX > thumbX) {
      final bufPaint = Paint()
        ..color = bufferedColor
        ..strokeWidth = 2.6
        ..strokeCap = StrokeCap.round
        ..style = PaintingStyle.stroke;
      canvas.drawLine(Offset(thumbX, cy), Offset(bufX, cy), bufPaint);
    }

    // 3. Active squiggly wave
    final activePaint = Paint()
      ..color = activeColor
      ..strokeWidth = 2.8
      ..strokeCap = StrokeCap.round
      ..style = PaintingStyle.stroke;

    final activeLen = thumbX - padX;
    if (activeLen > 1.0) {
      final path = Path();
      const wavelength = 22.0;
      const step = 2.0;
      path.moveTo(padX, cy);
      for (double dx = 0; dx <= activeLen; dx += step) {
        final x = padX + dx;
        // Fade wave smoothly near both start and thumb endpoints
        final edgeFade =
            math.min(1.0, math.min(dx / 10.0, (activeLen - dx) / 10.0));
        final y = cy +
            math.sin((dx / wavelength) * math.pi * 2 - phase) *
                amplitude *
                edgeFade.clamp(0.0, 1.0);
        path.lineTo(x, y);
      }
      path.lineTo(thumbX, cy);
      canvas.drawPath(path, activePaint);
    }

    // 4. Pill thumb indicator
    final thumbPaint = Paint()..color = activeColor;
    final thumbH = dragging ? 16.0 : 12.0;
    final thumbW = dragging ? 5.0 : 3.6;
    canvas.drawRRect(
      RRect.fromRectAndRadius(
        Rect.fromCenter(
          center: Offset(thumbX, cy),
          width: thumbW,
          height: thumbH,
        ),
        const Radius.circular(4),
      ),
      thumbPaint,
    );
  }

  @override
  bool shouldRepaint(covariant _SquigglyPainter old) =>
      old.value != value ||
      old.buffered != buffered ||
      old.phase != phase ||
      old.amplitude != amplitude ||
      old.dragging != dragging ||
      old.activeColor != activeColor;
}
