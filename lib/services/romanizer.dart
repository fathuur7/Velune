import '../core/models/music_models.dart';

/// Pure-Dart offline lyrics romanizer for Korean (Hangul — Revised Romanization
/// with vowel liaison) and Japanese (Hiragana & Katakana — Modified Hepburn).
/// Exact 1:1 port of `velune-desktop/src-tauri/src/romanize.rs`.
class OfflineRomanizer {
  static const int _hangulBase = 0xAC00;
  static const int _hangulEnd = 0xD7A3;

  static const List<String> _initials = [
    'g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's', 'ss', '', 'j', 'jj',
    'ch', 'k', 't', 'p', 'h',
  ];

  static const List<String> _medials = [
    'a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa', 'wae', 'oe',
    'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i',
  ];

  static const List<String> _finals = [
    '', 'k', 'k', 'k', 'n', 'n', 'n', 't', 'l', 'k', 'm', 'p', 'l', 'l', 'p',
    'l', 'm', 'p', 'p', 't', 't', 'ng', 't', 't', 'k', 't', 'p', 't',
  ];

  static const List<String> _finalLiaison = [
    '', 'g', 'kk', 'ks', 'n', 'nj', 'nh', 'd', 'r', 'lg', 'lm', 'lb', 'ls',
    'lt', 'lp', 'lh', 'm', 'b', 'bs', 's', 'ss', 'ng', 'j', 'ch', 'k', 't',
    'p', 'h',
  ];

  static const Map<String, String> _kanaDigraphs = {
    'きゃ': 'kya', 'きゅ': 'kyu', 'きょ': 'kyo',
    'しゃ': 'sha', 'しゅ': 'shu', 'しょ': 'sho',
    'ちゃ': 'cha', 'ちゅ': 'chu', 'ちょ': 'cho',
    'にゃ': 'nya', 'にゅ': 'nyu', 'にょ': 'nyo',
    'ひゃ': 'hya', 'ひゅ': 'hyu', 'ひょ': 'hyo',
    'みゃ': 'mya', 'みゅ': 'myu', 'みょ': 'myo',
    'りゃ': 'rya', 'りゅ': 'ryu', 'りょ': 'ryo',
    'ぎゃ': 'gya', 'ぎゅ': 'gyu', 'ぎょ': 'gyo',
    'じゃ': 'ja', 'じゅ': 'ju', 'じょ': 'jo',
    'びゃ': 'bya', 'びゅ': 'byu', 'びょ': 'byo',
    'ぴゃ': 'pya', 'ぴゅ': 'pyu', 'ぴょ': 'pyo',
    'ふぁ': 'fa', 'ふぃ': 'fi', 'ふぇ': 'fe', 'ふぉ': 'fo',
    'てぃ': 'ti', 'でぃ': 'di',
    'しぇ': 'she', 'じぇ': 'je', 'ちぇ': 'che',
    'うぃ': 'wi', 'うぇ': 'we', 'うぉ': 'wo',
    'ゔぁ': 'va', 'ゔぃ': 'vi', 'ゔぇ': 've', 'ゔぉ': 'vo',
  };

  static const Map<String, String> _kanaSingles = {
    'あ': 'a', 'い': 'i', 'う': 'u', 'え': 'e', 'お': 'o',
    'か': 'ka', 'き': 'ki', 'く': 'ku', 'け': 'ke', 'こ': 'ko',
    'さ': 'sa', 'し': 'shi', 'す': 'su', 'せ': 'se', 'そ': 'so',
    'た': 'ta', 'ち': 'chi', 'つ': 'tsu', 'て': 'te', 'と': 'to',
    'な': 'na', 'に': 'ni', 'ぬ': 'nu', 'ね': 'ne', 'の': 'no',
    'は': 'ha', 'ひ': 'hi', 'ふ': 'fu', 'へ': 'he', 'ほ': 'ho',
    'ま': 'ma', 'み': 'mi', 'む': 'mu', 'め': 'me', 'も': 'mo',
    'や': 'ya', 'ゆ': 'yu', 'よ': 'yo',
    'ら': 'ra', 'り': 'ri', 'る': 'ru', 'れ': 're', 'ろ': 'ro',
    'わ': 'wa', 'ゐ': 'wi', 'ゑ': 'we', 'を': 'o', 'ん': 'n',
    'が': 'ga', 'ぎ': 'gi', 'ぐ': 'gu', 'げ': 'ge', 'ご': 'go',
    'ざ': 'za', 'じ': 'ji', 'ず': 'zu', 'ぜ': 'ze', 'ぞ': 'zo',
    'だ': 'da', 'ぢ': 'ji', 'づ': 'zu', 'で': 'de', 'ど': 'do',
    'ば': 'ba', 'び': 'bi', 'ぶ': 'bu', 'べ': 'be', 'ぼ': 'bo',
    'ぱ': 'pa', 'ぴ': 'pi', 'ぷ': 'pu', 'ぺ': 'pe', 'ぽ': 'po',
    'ゔ': 'vu',
    'ぁ': 'a', 'ぃ': 'i', 'ぅ': 'u', 'ぇ': 'e', 'ぉ': 'o',
    'ゃ': 'ya', 'ゅ': 'yu', 'ょ': 'yo',
  };

  static bool _isHangulSyllable(int cp) =>
      cp >= _hangulBase && cp <= _hangulEnd;

  static bool _isKana(int cp) =>
      (cp >= 0x3041 && cp <= 0x3096) || (cp >= 0x30A1 && cp <= 0x30FA);

  static bool hasRomanizableScript(String text) {
    for (final cp in text.runes) {
      if (_isHangulSyllable(cp) || _isKana(cp)) return true;
    }
    return false;
  }

  static (int, int, int)? _decomposeHangul(int cp) {
    if (!_isHangulSyllable(cp)) return null;
    final idx = cp - _hangulBase;
    final initial = idx ~/ (21 * 28);
    final medial = (idx % (21 * 28)) ~/ 28;
    final finalC = idx % 28;
    return (initial, medial, finalC);
  }

  static String _toHiragana(int cp) {
    if (cp >= 0x30A1 && cp <= 0x30F6) {
      return String.fromCharCode(cp - 0x60);
    }
    return String.fromCharCode(cp);
  }

  static String? romanizeLine(String text) {
    if (!hasRomanizableScript(text)) return null;

    final runes = text.runes.toList();
    final len = runes.length;
    final out = StringBuffer();
    var i = 0;
    var doubleNextConsonant = false;
    var prevFinalCarried = false;

    while (i < len) {
      final cp = runes[i];

      // 1. Korean Hangul syllable
      final hangul = _decomposeHangul(cp);
      if (hangul != null) {
        final (ini, med, fin) = hangul;
        if (!prevFinalCarried) {
          out.write(_initials[ini]);
        }
        prevFinalCarried = false;
        out.write(_medials[med]);

        if (fin != 0) {
          final nextHangul = i + 1 < len ? _decomposeHangul(runes[i + 1]) : null;
          if (nextHangul != null) {
            final (nextIni, _, _) = nextHangul;
            if (nextIni == 11 && fin != 21) {
              out.write(_finalLiaison[fin]);
              prevFinalCarried = true;
            } else if (fin == 8 && nextIni == 5) {
              out.write('l');
            } else {
              out.write(_finals[fin]);
            }
          } else {
            out.write(_finals[fin]);
          }
        }
        i += 1;
        continue;
      }
      prevFinalCarried = false;

      // 2. Japanese prolonged sound mark (ー)
      if (cp == 0x30FC) {
        final current = out.toString();
        for (var j = current.length - 1; j >= 0; j--) {
          final c = current[j];
          if (c == 'a' || c == 'e' || c == 'i' || c == 'o' || c == 'u') {
            out.write(c);
            break;
          }
        }
        i += 1;
        continue;
      }

      // 3. Japanese Kana (Hiragana & Katakana)
      if (_isKana(cp)) {
        final h = _toHiragana(cp);
        if (h == 'っ') {
          doubleNextConsonant = true;
          i += 1;
          continue;
        }

        String? syllable;
        var advance = 1;

        if (i + 1 < len && _isKana(runes[i + 1])) {
          final nextH = _toHiragana(runes[i + 1]);
          final dg = _kanaDigraphs['$h$nextH'];
          if (dg != null) {
            syllable = dg;
            advance = 2;
          }
        }
        syllable ??= _kanaSingles[h];

        if (syllable != null) {
          if (doubleNextConsonant) {
            doubleNextConsonant = false;
            if (syllable.startsWith('ch')) {
              out.write('t');
            } else if (syllable.isNotEmpty) {
              final fc = syllable.codeUnitAt(0);
              final isAlpha = (fc >= 65 && fc <= 90) || (fc >= 97 && fc <= 122);
              if (isAlpha) {
                out.write(syllable[0]);
              }
            }
          }
          if (h == 'ん' && i + 1 < len && _isKana(runes[i + 1])) {
            final nextH = _toHiragana(runes[i + 1]);
            final ns = _kanaSingles[nextH];
            if (ns != null &&
                ns.isNotEmpty &&
                'aiueoy'.contains(ns[0])) {
              out.write("n'");
              i += advance;
              continue;
            }
          }
          out.write(syllable);
          i += advance;
          continue;
        }
      }

      doubleNextConsonant = false;
      out.writeCharCode(cp);
      i += 1;
    }

    final trimmed = out.toString().trim();
    if (trimmed.isEmpty || trimmed == text.trim()) return null;
    return trimmed;
  }

  static LyricsData annotateLyrics(LyricsData lyrics) {
    if (lyrics.lines.isEmpty) return lyrics;
    final annotated = lyrics.lines.map((line) {
      if (line.romanized != null) return line;
      final rom = romanizeLine(line.text);
      return rom != null ? line.copyWith(romanized: rom) : line;
    }).toList();
    return lyrics.copyWith(lines: annotated);
  }
}
