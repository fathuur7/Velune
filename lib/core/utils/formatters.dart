String formatDurationSeconds(int? seconds) {
  if (seconds == null || seconds < 0) return '0:00';
  final h = seconds ~/ 3600;
  final m = (seconds % 3600) ~/ 60;
  final s = seconds % 60;
  final sStr = s.toString().padLeft(2, '0');
  if (h > 0) {
    return '$h:${m.toString().padLeft(2, '0')}:$sStr';
  }
  return '$m:$sStr';
}

String formatDuration(Duration d) {
  if (d.isNegative) return '0:00';
  return formatDurationSeconds(d.inSeconds);
}

String formatBytes(int bytes) {
  if (bytes <= 0) return '0 B';
  if (bytes < 1024) return '$bytes B';
  if (bytes < 1024 * 1024) return '${(bytes / 1024).toStringAsFixed(1)} KB';
  if (bytes < 1024 * 1024 * 1024) {
    return '${(bytes / (1024 * 1024)).toStringAsFixed(1)} MB';
  }
  return '${(bytes / (1024 * 1024 * 1024)).toStringAsFixed(2)} GB';
}

String formatRelativeTime(int? unixSeconds) {
  if (unixSeconds == null || unixSeconds <= 0) return '';
  final now = DateTime.now().millisecondsSinceEpoch ~/ 1000;
  final diff = now - unixSeconds;
  if (diff < 60) return 'just now';
  if (diff < 3600) return '${diff ~/ 60}m ago';
  if (diff < 86400) return '${diff ~/ 3600}h ago';
  if (diff < 86400 * 7) return '${diff ~/ 86400}d ago';
  final dt = DateTime.fromMillisecondsSinceEpoch(unixSeconds * 1000);
  return '${dt.year}-${dt.month.toString().padLeft(2, '0')}-${dt.day.toString().padLeft(2, '0')}';
}

bool isValidVideoId(String raw) {
  final v = raw.trim();
  if (v.length < 8 || v.length > 20) return false;
  for (final code in v.codeUnits) {
    final isDigit = code >= 48 && code <= 57;
    final isUpper = code >= 65 && code <= 90;
    final isLower = code >= 97 && code <= 122;
    if (!isDigit && !isUpper && !isLower && code != 45 && code != 95) {
      return false;
    }
  }
  return true;
}

String formatFreqLabel(int hz) {
  if (hz >= 1000) {
    final k = hz / 1000.0;
    return k == k.roundToDouble() ? '${k.toInt()}k' : '${k.toStringAsFixed(1)}k';
  }
  return '$hz';
}
