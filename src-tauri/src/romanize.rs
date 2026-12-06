//! Pure-Rust offline lyrics romanizer for Korean (Hangul — Revised Romanization)
//! and Japanese (Hiragana & Katakana — Modified Hepburn).
//!
//! Designed to annotate non-Latin karaoke lines without external API latency or keys.

const HANGUL_BASE: u32 = 0xAC00;
const HANGUL_END: u32 = 0xD7A3;

/// Initial consonants (Choseong, 19 entries)
const INITIALS: [&str; 19] = [
    "g", "kk", "n", "d", "tt", "r", "m", "b", "pp", "s", "ss", "", "j", "jj", "ch", "k", "t", "p",
    "h",
];

/// Medial vowels (Jungseong, 21 entries)
const MEDIALS: [&str; 21] = [
    "a", "ae", "ya", "yae", "eo", "e", "yeo", "ye", "o", "wa", "wae", "oe", "yo", "u", "wo", "we",
    "wi", "yu", "eu", "ui", "i",
];

/// Final consonants (Jongseong, 28 entries; index 0 = none)
const FINALS: [&str; 28] = [
    "", "k", "k", "k", "n", "n", "n", "t", "l", "k", "m", "p", "l", "l", "p", "l", "m", "p", "p",
    "t", "t", "ng", "t", "t", "k", "t", "p", "t",
];

/// Liaison sound when a final consonant carries over into a vowel-initial syllable (`ㅇ`).
const FINAL_LIAISON: [&str; 28] = [
    "", "g", "kk", "ks", "n", "nj", "nh", "d", "r", "lg", "lm", "lb", "ls", "lt", "lp", "lh", "m",
    "b", "bs", "s", "ss", "ng", "j", "ch", "k", "t", "p", "h",
];

fn is_hangul_syllable(c: char) -> bool {
    let cp = c as u32;
    (HANGUL_BASE..=HANGUL_END).contains(&cp)
}

fn is_kana(c: char) -> bool {
    let cp = c as u32;
    (0x3041..=0x3096).contains(&cp) || (0x30A1..=0x30FA).contains(&cp)
}

/// Returns true if the string contains Korean Hangul or Japanese Kana that benefits from romanization.
pub fn has_romanizable_script(text: &str) -> bool {
    text.chars().any(|c| is_hangul_syllable(c) || is_kana(c))
}

fn decompose_hangul(c: char) -> Option<(usize, usize, usize)> {
    let cp = c as u32;
    if !(HANGUL_BASE..=HANGUL_END).contains(&cp) {
        return None;
    }
    let idx = (cp - HANGUL_BASE) as usize;
    let initial = idx / (21 * 28);
    let medial = (idx % (21 * 28)) / 28;
    let final_c = idx % 28;
    Some((initial, medial, final_c))
}

/// Normalizes katakana (`U+30A1..U+30F6`) to equivalent hiragana (`U+3041..U+3096`) for shared table lookup.
fn to_hiragana(c: char) -> char {
    let cp = c as u32;
    if (0x30A1..=0x30F6).contains(&cp) {
        char::from_u32(cp - 0x60).unwrap_or(c)
    } else {
        c
    }
}

fn kana_digraph(a: char, b: char) -> Option<&'static str> {
    match (a, b) {
        ('き', 'ゃ') => Some("kya"),
        ('き', 'ゅ') => Some("kyu"),
        ('き', 'ょ') => Some("kyo"),
        ('し', 'ゃ') => Some("sha"),
        ('し', 'ゅ') => Some("shu"),
        ('し', 'ょ') => Some("sho"),
        ('ち', 'ゃ') => Some("cha"),
        ('ち', 'ゅ') => Some("chu"),
        ('ち', 'ょ') => Some("cho"),
        ('に', 'ゃ') => Some("nya"),
        ('に', 'ゅ') => Some("nyu"),
        ('に', 'ょ') => Some("nyo"),
        ('ひ', 'ゃ') => Some("hya"),
        ('ひ', 'ゅ') => Some("hyu"),
        ('ひ', 'ょ') => Some("hyo"),
        ('み', 'ゃ') => Some("mya"),
        ('み', 'ゅ') => Some("myu"),
        ('み', 'ょ') => Some("myo"),
        ('り', 'ゃ') => Some("rya"),
        ('り', 'ゅ') => Some("ryu"),
        ('り', 'ょ') => Some("ryo"),
        ('ぎ', 'ゃ') => Some("gya"),
        ('ぎ', 'ゅ') => Some("gyu"),
        ('ぎ', 'ょ') => Some("gyo"),
        ('じ', 'ゃ') => Some("ja"),
        ('じ', 'ゅ') => Some("ju"),
        ('じ', 'ょ') => Some("jo"),
        ('び', 'ゃ') => Some("bya"),
        ('び', 'ゅ') => Some("byu"),
        ('び', 'ょ') => Some("byo"),
        ('ぴ', 'ゃ') => Some("pya"),
        ('ぴ', 'ゅ') => Some("pyu"),
        ('ぴ', 'ょ') => Some("pyo"),
        // Extended katakana-style combinations (normalized to hiragana)
        ('ふ', 'ぁ') => Some("fa"),
        ('ふ', 'ぃ') => Some("fi"),
        ('ふ', 'ぇ') => Some("fe"),
        ('ふ', 'ぉ') => Some("fo"),
        ('て', 'ぃ') => Some("ti"),
        ('で', 'ぃ') => Some("di"),
        ('し', 'ぇ') => Some("she"),
        ('じ', 'ぇ') => Some("je"),
        ('ち', 'ぇ') => Some("che"),
        ('う', 'ぃ') => Some("wi"),
        ('う', 'ぇ') => Some("we"),
        ('う', 'ぉ') => Some("wo"),
        ('ゔ', 'ぁ') => Some("va"),
        ('ゔ', 'ぃ') => Some("vi"),
        ('ゔ', 'ぇ') => Some("ve"),
        ('ゔ', 'ぉ') => Some("vo"),
        _ => None,
    }
}

fn kana_single(c: char) -> Option<&'static str> {
    match c {
        'あ' => Some("a"),
        'い' => Some("i"),
        'う' => Some("u"),
        'え' => Some("e"),
        'お' => Some("o"),
        'か' => Some("ka"),
        'き' => Some("ki"),
        'く' => Some("ku"),
        'け' => Some("ke"),
        'こ' => Some("ko"),
        'さ' => Some("sa"),
        'し' => Some("shi"),
        'す' => Some("su"),
        'せ' => Some("se"),
        'そ' => Some("so"),
        'た' => Some("ta"),
        'ち' => Some("chi"),
        'つ' => Some("tsu"),
        'て' => Some("te"),
        'と' => Some("to"),
        'な' => Some("na"),
        'に' => Some("ni"),
        'ぬ' => Some("nu"),
        'ね' => Some("ne"),
        'の' => Some("no"),
        'は' => Some("ha"),
        'ひ' => Some("hi"),
        'ふ' => Some("fu"),
        'へ' => Some("he"),
        'ほ' => Some("ho"),
        'ま' => Some("ma"),
        'み' => Some("mi"),
        'む' => Some("mu"),
        'め' => Some("me"),
        'も' => Some("mo"),
        'や' => Some("ya"),
        'ゆ' => Some("yu"),
        'よ' => Some("yo"),
        'ら' => Some("ra"),
        'り' => Some("ri"),
        'る' => Some("ru"),
        'れ' => Some("re"),
        'ろ' => Some("ro"),
        'わ' => Some("wa"),
        'ゐ' => Some("wi"),
        'ゑ' => Some("we"),
        'を' => Some("o"),
        'ん' => Some("n"),
        'が' => Some("ga"),
        'ぎ' => Some("gi"),
        'ぐ' => Some("gu"),
        'げ' => Some("ge"),
        'ご' => Some("go"),
        'ざ' => Some("za"),
        'じ' => Some("ji"),
        'ず' => Some("zu"),
        'ぜ' => Some("ze"),
        'ぞ' => Some("zo"),
        'だ' => Some("da"),
        'ぢ' => Some("ji"),
        'づ' => Some("zu"),
        'で' => Some("de"),
        'ど' => Some("do"),
        'ば' => Some("ba"),
        'び' => Some("bi"),
        'ぶ' => Some("bu"),
        'べ' => Some("be"),
        'ぼ' => Some("bo"),
        'ぱ' => Some("pa"),
        'ぴ' => Some("pi"),
        'ぷ' => Some("pu"),
        'ぺ' => Some("pe"),
        'ぽ' => Some("po"),
        'ゔ' => Some("vu"),
        'ぁ' => Some("a"),
        'ぃ' => Some("i"),
        'ぅ' => Some("u"),
        'ぇ' => Some("e"),
        'ぉ' => Some("o"),
        'ゃ' => Some("ya"),
        'ゅ' => Some("yu"),
        'ょ' => Some("yo"),
        _ => None,
    }
}

/// Romanizes a line of text if it contains Hangul or Japanese Kana.
/// Returns `None` for already-Latin lines so English lyrics stay clean without redundant subtitles.
pub fn romanize_line(text: &str) -> Option<String> {
    if !has_romanizable_script(text) {
        return None;
    }

    let chars: Vec<char> = text.chars().collect();
    let len = chars.len();
    let mut out = String::with_capacity(text.len() * 2);
    let mut i = 0usize;
    let mut double_next_consonant = false;
    let mut prev_final_carried = false;

    while i < len {
        let ch = chars[i];

        // 1. Korean Hangul syllable
        if let Some((ini, med, fin)) = decompose_hangul(ch) {
            if !prev_final_carried {
                // Standard initial consonant (note: index 11 is silent ㅇ)
                out.push_str(INITIALS[ini]);
            }
            prev_final_carried = false;

            out.push_str(MEDIALS[med]);

            if fin != 0 {
                // Check next syllable for natural vowel liaison (next initial == 11, i.e. ㅇ)
                let next_hangul = if i + 1 < len {
                    decompose_hangul(chars[i + 1])
                } else {
                    None
                };

                if let Some((next_ini, _, _)) = next_hangul {
                    if next_ini == 11 && fin != 21 {
                        // Carry final consonant into the following vowel syllable (except ㅇ/ng which stays ng)
                        out.push_str(FINAL_LIAISON[fin]);
                        prev_final_carried = true;
                    } else if fin == 8 && next_ini == 5 {
                        // ㄹ + ㄹ -> ll
                        out.push('l');
                    } else {
                        out.push_str(FINALS[fin]);
                    }
                } else {
                    out.push_str(FINALS[fin]);
                }
            }
            i += 1;
            continue;
        }
        prev_final_carried = false;

        // 2. Japanese prolonged sound mark (ー)
        if ch == 'ー' {
            if let Some(last_v) = out.chars().rev().find(|c| matches!(c, 'a' | 'e' | 'i' | 'o' | 'u')) {
                out.push(last_v);
            }
            i += 1;
            continue;
        }

        // 3. Japanese Kana (Hiragana & Katakana)
        if is_kana(ch) {
            let h = to_hiragana(ch);
            // Small tsu (っ / ッ) doubles the following consonant
            if h == 'っ' {
                double_next_consonant = true;
                i += 1;
                continue;
            }

            let mut syllable: Option<&'static str> = None;
            let mut advance = 1usize;

            if i + 1 < len && is_kana(chars[i + 1]) {
                let next_h = to_hiragana(chars[i + 1]);
                if let Some(dg) = kana_digraph(h, next_h) {
                    syllable = Some(dg);
                    advance = 2;
                }
            }
            if syllable.is_none() {
                syllable = kana_single(h);
            }

            if let Some(syl) = syllable {
                if double_next_consonant {
                    double_next_consonant = false;
                    if let Some(first_c) = syl.chars().next() {
                        if first_c == 'c' && syl.starts_with("ch") {
                            out.push('t');
                        } else if first_c.is_ascii_alphabetic() {
                            out.push(first_c);
                        }
                    }
                }
                // Insert apostrophe after 'n' before vowel or 'y' for readability (e.g. shin'ai)
                if h == 'ん' && i + 1 < len && is_kana(chars[i + 1]) {
                    let next_h = to_hiragana(chars[i + 1]);
                    if let Some(ns) = kana_single(next_h) {
                        if ns.starts_with(['a', 'i', 'u', 'e', 'o', 'y']) {
                            out.push_str("n'");
                            i += advance;
                            continue;
                        }
                    }
                }
                out.push_str(syl);
                i += advance;
                continue;
            }
        }

        double_next_consonant = false;
        out.push(ch);
        i += 1;
    }

    let trimmed = out.trim();
    if trimmed.is_empty() || trimmed == text.trim() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

/// Annotates every line of a `LyricsData` payload with offline romanization in-place.
pub fn annotate_lyrics(lyrics: &mut crate::models::LyricsData) {
    for line in &mut lyrics.lines {
        if line.romanized.is_none() {
            line.romanized = romanize_line(&line.text);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn skips_pure_latin_lines() {
        assert_eq!(romanize_line("You make me feel like ELEVEN"), None);
        assert_eq!(romanize_line("1, 2, 3, 4, 5, 6, 7"), None);
    }

    #[test]
    fn romanizes_korean_hangul_with_liaison() {
        assert_eq!(romanize_line("사랑해").as_deref(), Some("saranghae"));
        assert_eq!(romanize_line("잘 봐").as_deref(), Some("jal bwa"));
        // Mixed Korean + English preserves English cleanly
        assert_eq!(
            romanize_line("잘 봐 One, two, three").as_deref(),
            Some("jal bwa One, two, three")
        );
        // Vowel liaison (들여다보다 -> deuryeodaboda)
        let r = romanize_line("가만히 들여다보다").unwrap();
        assert!(r.contains("gamanhi"));
        assert!(r.contains("deuryeodaboda"));
    }

    #[test]
    fn romanizes_japanese_hiragana_katakana_sokuon_and_long_vowel() {
        assert_eq!(romanize_line("ありがとう").as_deref(), Some("arigatou"));
        assert_eq!(romanize_line("しゃしん").as_deref(), Some("shashin"));
        assert_eq!(romanize_line("カップ").as_deref(), Some("kappu"));
        assert_eq!(romanize_line("パーティー").as_deref(), Some("paatii"));
        assert_eq!(romanize_line("まっちゃ").as_deref(), Some("matcha"));
    }
}
