import 'package:flutter/material.dart';
import '../theme.dart';

/// Architectural elevation drawn at the actual device resolution.
class StudioArt extends CustomPainter {
  const StudioArt();
  @override
  void paint(Canvas c, Size s) {
    c.save();
    c.clipRect(Offset.zero & s);
    c.scale(s.width / 180, s.height / 180);
    void line(double x, double y, double a, double b,
            [Color color = const Color(0x4497D2BC)]) =>
        c.drawLine(
            Offset(x, y),
            Offset(a, b),
            Paint()
              ..color = color
              ..strokeWidth = .7);
    for (double i = 8; i < 180; i += 18) {
      line(i, 0, i, 180, const Color(0x1163D8BF));
      line(0, i, 180, i, const Color(0x1163D8BF));
    }
    c.drawCircle(
        const Offset(137, 53), 32, Paint()..color = BrandColors.accent);
    void wall(
        double x, double y, double w, double rise, double height, Color color) {
      final path = Path()
        ..moveTo(x, y)
        ..relativeLineTo(w, rise)
        ..relativeLineTo(0, height)
        ..relativeLineTo(-w, -rise)
        ..close();
      c.drawPath(path, Paint()..color = color);
      c.drawPath(
          path,
          Paint()
            ..color = const Color(0xFFA1D8C1)
            ..style = PaintingStyle.stroke
            ..strokeWidth = .8);
    }

    for (int i = 0; i < 4; i++) {
      final y = 43.0 + i * 34;
      final x = i.isEven ? 91.0 : 75.0;
      wall(x, y, -56, 24, 34, const Color(0xff19493F));
      wall(x, y, 128, 42, 34, const Color(0xff10342E));
      for (double j = 7; j < 56; j += 7) {
        line(x - j, y + j * 24 / 56, x - j, y + 34 + j * 24 / 56);
      }
      for (double j = 9; j < 110; j += 9) {
        line(x + j, y + j * 42 / 128, x + j, y + 34 + j * 42 / 128);
      }
      wall(x, y, -56, 24, 6, const Color(0xffBCD7BB));
      wall(x, y, 128, 42, 6, const Color(0xff619C87));
    }
    line(91, 12, 91, 180);
    line(0, 82, 147, 19);
    c.restore();
  }

  @override
  bool shouldRepaint(StudioArt oldDelegate) => false;
}
