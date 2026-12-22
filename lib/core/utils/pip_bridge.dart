import 'dart:io';
import 'package:flutter/services.dart';

/// Native Android Picture-in-Picture bridge (no-op on iOS/other platforms).
class PipBridge {
  static const MethodChannel _channel =
      MethodChannel('dev.velune.velune_mobile/pip');

  static void setOnPipChanged(void Function(bool isInPip) listener) {
    _channel.setMethodCallHandler((call) async {
      if (call.method == 'onPipChanged') {
        listener(call.arguments == true);
      }
    });
  }

  static Future<bool> isSupported() async {
    if (!Platform.isAndroid) return false;
    try {
      final res = await _channel.invokeMethod<bool>('isSupported');
      return res == true;
    } catch (_) {
      return false;
    }
  }

  static Future<bool> enterPip({int numerator = 16, int denominator = 9}) async {
    if (!Platform.isAndroid) return false;
    try {
      final res = await _channel.invokeMethod<bool>('enterPip', {
        'numerator': numerator,
        'denominator': denominator,
      });
      return res == true;
    } catch (_) {
      return false;
    }
  }
}
