/// Utilities for upgrading YouTube Music and Google CDN artwork URLs to crisp
/// high-resolution variants with safe automatic fallback chains.

final RegExp _ytThumbVideoIdRe =
    RegExp(r'/(?:vi|vi_webp)/([A-Za-z0-9_-]{11})/');

bool _isGoogleImageHost(String url) {
  return url.contains('lh3.googleusercontent.com') ||
      url.contains('yt3.googleusercontent.com') ||
      url.contains('yt3.ggpht.com');
}

bool _isYtImgHost(String url) {
  return url.contains('i.ytimg.com') ||
      url.contains('i9.ytimg.com') ||
      url.contains('img.youtube.com');
}

/// Extracts the 11-char YouTube video ID from a `ytimg` thumbnail URL, if any.
String? extractYtThumbVideoId(String url) {
  if (!_isYtImgHost(url)) return null;
  return _ytThumbVideoIdRe.firstMatch(url)?.group(1);
}

/// Returns true when [url] is a 4:3 YouTube fallback thumbnail (`sddefault.jpg`
/// or `hqdefault.jpg`) that typically carries black letterbox bars on 16:9 MVs.
bool isLetterboxedYtThumb(String url) {
  final clean = url.split('?').first.toLowerCase();
  return clean.endsWith('/sddefault.jpg') || clean.endsWith('/hqdefault.jpg');
}

/// Upgrades a single thumbnail URL to a reliable high-resolution variant that
/// will not 404 for single-URL consumers (MediaSession, notifications, lists).
String upgradeArtworkUrl(String url, {int googleSize = 1200}) {
  if (url.isEmpty) return url;
  if (_isGoogleImageHost(url)) {
    final lastSlash = url.lastIndexOf('/');
    final eqIdx = url.lastIndexOf('=');
    if (eqIdx > lastSlash) {
      return '${url.substring(0, eqIdx)}=w$googleSize-h$googleSize-l90-rj';
    }
    return '$url=w$googleSize-h$googleSize-l90-rj';
  }
  final ytId = extractYtThumbVideoId(url);
  if (ytId != null) {
    // Strip tiny `?sqp=` downscale params from InnerTube MRLIR entries (e.g. 120x68)
    // and normalize to reliable 480x360 hqdefault; HD widgets try maxresdefault first.
    return 'https://i.ytimg.com/vi/$ytId/hqdefault.jpg';
  }
  return url;
}

/// Returns an ordered list of artwork URLs from sharpest HD down to universal
/// fallback so widgets can load 1280x720 / 1200x1200 crisp art without 404 gaps.
List<String> highResArtworkCandidates(String url, {int googleSize = 1200}) {
  final trimmed = url.trim();
  if (trimmed.isEmpty) return const [];

  final result = <String>[];
  void addUnique(String candidate) {
    if (candidate.isNotEmpty && !result.contains(candidate)) {
      result.add(candidate);
    }
  }

  if (_isGoogleImageHost(trimmed)) {
    addUnique(upgradeArtworkUrl(trimmed, googleSize: googleSize));
    addUnique(trimmed);
    return result;
  }

  final ytId = extractYtThumbVideoId(trimmed);
  if (ytId != null) {
    addUnique('https://i.ytimg.com/vi/$ytId/maxresdefault.jpg');
    addUnique('https://i.ytimg.com/vi/$ytId/sddefault.jpg');
    addUnique('https://i.ytimg.com/vi/$ytId/hqdefault.jpg');
    addUnique(trimmed);
    return result;
  }

  addUnique(trimmed);
  return result;
}
