/// Removes Unicode emojis, pictographs, variation selectors, ZWJ joiners,
/// regional flag pairs, and keycap sequences while preserving Latin, Indonesian,
/// Hangul, Hiragana, Katakana, Kanji/CJK, Cyrillic, digits, and punctuation.
String stripEmojis(String input) {
  if (input.isEmpty) return '';

  final out = StringBuffer();
  final runes = input.runes.toList(growable: false);

  bool isEmojiRune(int cp) {
    // Zero-width joiner, variation selectors, keycap combining mark, tag chars
    if (cp == 0x200D ||
        cp == 0xFE0E ||
        cp == 0xFE0F ||
        cp == 0x20E3 ||
        (cp >= 0xE0020 && cp <= 0xE007F)) {
      return true;
    }
    // Regional indicator symbols (flags)
    if (cp >= 0x1F1E6 && cp <= 0x1F1FF) return true;
    // Mahjong, playing cards, enclosed alphanumerics/ideographs emoji blocks
    if (cp >= 0x1F000 && cp <= 0x1FAFF) return true;
    // Skin tone modifiers
    if (cp >= 0x1F3FB && cp <= 0x1F3FF) return true;
    // Misc symbols & Dingbats (hearts, stars, weather, musical emojis, etc.)
    if (cp >= 0x2600 && cp <= 0x27BF) return true;
    // Misc technical emoji symbols (watch, hourglass, media buttons, etc.)
    if ((cp >= 0x231A && cp <= 0x231B) ||
        (cp >= 0x23E9 && cp <= 0x23FA) ||
        cp == 0x2328 ||
        cp == 0x23CF) {
      return true;
    }
    // Geometric shapes & arrows used as emojis (keep standard math/bullets •)
    if (cp == 0x2B50 ||
        cp == 0x2B55 ||
        cp == 0x2934 ||
        cp == 0x2935 ||
        (cp >= 0x25AA && cp <= 0x25AB) ||
        cp == 0x25B6 ||
        cp == 0x25C0 ||
        (cp >= 0x25FB && cp <= 0x25FE) ||
        (cp >= 0x2B05 && cp <= 0x2B07) ||
        (cp >= 0x2B1B && cp <= 0x2B1C) ||
        cp == 0x3030 ||
        cp == 0x303D ||
        cp == 0x3297 ||
        cp == 0x3299) {
      return true;
    }
    return false;
  }

  for (var i = 0; i < runes.length; i++) {
    final cp = runes[i];
    // Skip digit/#/* immediately followed by variation selector + keycap (e.g. 1️⃣)
    if ((cp == 0x23 || cp == 0x2A || (cp >= 0x30 && cp <= 0x39)) &&
        ((i + 1 < runes.length && runes[i + 1] == 0x20E3) ||
            (i + 2 < runes.length &&
                runes[i + 1] == 0xFE0F &&
                runes[i + 2] == 0x20E3))) {
      continue;
    }
    if (isEmojiRune(cp)) {
      continue;
    }
    out.writeCharCode(cp);
  }

  // Collapse repeated whitespace and trim stray trailing separators left by stripped emojis
  var cleaned = out.toString().replaceAll(RegExp(r'\s{2,}'), ' ').trim();
  cleaned = cleaned.replaceAll(RegExp(r'^[•·|\s]+|[•·|\s]+$'), '').trim();
  return cleaned;
}
