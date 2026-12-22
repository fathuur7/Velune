import 'dart:convert';
import 'package:crypto/crypto.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import '../core/models/music_models.dart';

class StoredAuthSession {
  final String cookie;
  final String authUser;
  final AccountProfile profile;
  final int savedAt;

  const StoredAuthSession({
    required this.cookie,
    required this.authUser,
    required this.profile,
    required this.savedAt,
  });

  Map<String, dynamic> toJson() => {
        'cookie': cookie,
        'authUser': authUser,
        'profile': profile.toJson(),
        'savedAt': savedAt,
      };

  factory StoredAuthSession.fromJson(Map<String, dynamic> json) =>
      StoredAuthSession(
        cookie: (json['cookie'] as String?) ?? '',
        authUser: (json['authUser'] as String?) ?? '0',
        profile: AccountProfile.fromJson(
          (json['profile'] as Map<String, dynamic>?) ?? const {},
        ),
        savedAt: (json['savedAt'] as num?)?.toInt() ?? 0,
      );
}

/// Cleans a pasted or captured Cookie header string into a single `k=v; k2=v2` line.
String normalizeCookieHeader(String raw) {
  var trimmed = raw.trim();
  if (trimmed.length >= 7 &&
      trimmed.substring(0, 7).toLowerCase() == 'cookie:') {
    trimmed = trimmed.substring(7).trim();
  }
  return trimmed
      .split(RegExp(r'\r?\n'))
      .map((l) => l.trim())
      .where((l) => l.isNotEmpty)
      .join('; ');
}

/// Extracts Google's SAPISID token (or `__Secure-3PAPISID` / `__Secure-1PAPISID` fallback)
/// required to sign `Authorization: SAPISIDHASH` headers for YouTube Music InnerTube.
String? extractSapisid(String cookieHeader) {
  String? fallback3p;
  String? fallback1p;

  for (final part in cookieHeader.split(';')) {
    final idx = part.indexOf('=');
    if (idx <= 0) continue;
    final key = part.substring(0, idx).trim();
    final val = part.substring(idx + 1).trim();
    if (val.isEmpty) continue;
    if (key == 'SAPISID') {
      return val;
    } else if (key == '__Secure-3PAPISID') {
      fallback3p = val;
    } else if (key == '__Secure-1PAPISID') {
      fallback1p = val;
    }
  }
  return fallback3p ?? fallback1p;
}

/// Builds a fresh `SAPISIDHASH <unix_ts>_<sha1>` Authorization header for [origin].
String buildSapisidHash(String sapisid, String origin, {int? unixTs}) {
  final ts = unixTs ?? (DateTime.now().millisecondsSinceEpoch ~/ 1000);
  final payload = '$ts $sapisid $origin';
  final digest = sha1.convert(utf8.encode(payload)).toString();
  return 'SAPISIDHASH ${ts}_$digest';
}

/// Persists YouTube Music session cookies securely in Android Keystore / iOS Keychain.
class AuthStorageService {
  static const String _sessionKey = 'velune_ytm_auth_session_v1';

  final FlutterSecureStorage _storage;

  AuthStorageService({FlutterSecureStorage? storage})
      : _storage = storage ??
            const FlutterSecureStorage(
              aOptions: AndroidOptions(encryptedSharedPreferences: true),
              iOptions: IOSOptions(
                accessibility: KeychainAccessibility.first_unlock,
              ),
            );

  Future<void> saveSession(StoredAuthSession session) async {
    await _storage.write(
      key: _sessionKey,
      value: jsonEncode(session.toJson()),
    );
  }

  Future<StoredAuthSession?> loadSession() async {
    try {
      final raw = await _storage.read(key: _sessionKey);
      if (raw == null || raw.isEmpty) return null;
      final decoded = jsonDecode(raw);
      if (decoded is! Map<String, dynamic>) return null;
      final session = StoredAuthSession.fromJson(decoded);
      if (session.cookie.isEmpty) return null;
      return session;
    } catch (_) {
      return null;
    }
  }

  Future<void> clearSession() async {
    try {
      await _storage.delete(key: _sessionKey);
    } catch (_) {}
  }
}
