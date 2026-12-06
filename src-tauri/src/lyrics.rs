use crate::db::Database;
use crate::innertube::InnerTubeClient;
use crate::models::{LyricLine, LyricWord, LyricsData};
use quick_xml::events::Event;
use quick_xml::Reader;
use regex::Regex;
use serde::Deserialize;
use std::sync::OnceLock;
use tracing::warn;

// Verified endpoints from nikhilvishwakarma00/Velune (BetterLyrics.kt & LrcLib.kt)
const BETTER_LYRICS_URL: &str = "https://lyrics-api.boidu.dev/getLyrics";
const LRCLIB_SEARCH_URL: &str = "https://lrclib.net/api/search";

#[derive(Debug, Deserialize)]
struct BetterLyricsResponse {
    #[serde(default)]
    ttml: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LrcLibTrack {
    #[serde(default)]
    track_name: String,
    #[serde(default)]
    artist_name: String,
    #[serde(default)]
    duration: f64,
    #[serde(default)]
    instrumental: bool,
    synced_lyrics: Option<String>,
    plain_lyrics: Option<String>,
}

#[derive(Clone)]
pub struct LyricsService {
    http: reqwest::Client,
    innertube: InnerTubeClient,
    db: Database,
}

impl LyricsService {
    pub fn new(http: reqwest::Client, innertube: InnerTubeClient, db: Database) -> Self {
        Self {
            http,
            innertube,
            db,
        }
    }

    pub async fn get_lyrics(
        &self,
        video_id: &str,
        title: &str,
        artist: &str,
        album: Option<&str>,
        duration_seconds: Option<u32>,
        preferred_provider: &str,
        lyrics_browse_id: Option<&str>,
    ) -> LyricsData {
        let cache_key = if preferred_provider.is_empty() {
            "auto"
        } else {
            preferred_provider
        };

        if let Ok(Some(mut cached)) = self.db.get_cached_lyrics(video_id, cache_key) {
            crate::romanize::annotate_lyrics(&mut cached);
            return cached;
        }

        let order: Vec<&str> = match cache_key {
            "betterlyrics" => vec!["betterlyrics", "lrclib", "ytmusic"],
            "lrclib" => vec!["lrclib", "betterlyrics", "ytmusic"],
            "ytmusic" => vec!["ytmusic", "lrclib", "betterlyrics"],
            _ => vec!["betterlyrics", "lrclib", "ytmusic"],
        };

        let mut plain_fallback: Option<LyricsData> = None;

        for provider in order {
            let candidate = match provider {
                "betterlyrics" => {
                    self.fetch_better_lyrics(title, artist, album, duration_seconds)
                        .await
                }
                "lrclib" => {
                    self.fetch_lrclib(title, artist, album, duration_seconds)
                        .await
                }
                "ytmusic" => self.fetch_yt_music_lyrics(video_id, lyrics_browse_id).await,
                _ => None,
            };

            if let Some(mut data) = candidate {
                crate::romanize::annotate_lyrics(&mut data);
                // Honor explicit provider selection (e.g. user clicked the YouTube tab) immediately
                if cache_key == provider || data.synced || data.instrumental {
                    let _ = self.db.save_cached_lyrics(video_id, cache_key, &data);
                    return data;
                }
                if plain_fallback.is_none() {
                    plain_fallback = Some(data);
                }
            }
        }

        if let Some(plain) = plain_fallback {
            let _ = self.db.save_cached_lyrics(video_id, cache_key, &plain);
            return plain;
        }

        LyricsData {
            provider: "none".to_string(),
            synced: false,
            instrumental: false,
            lines: vec![],
            plain: None,
        }
    }

    async fn fetch_better_lyrics(
        &self,
        title: &str,
        artist: &str,
        album: Option<&str>,
        duration_seconds: Option<u32>,
    ) -> Option<LyricsData> {
        let clean_title = clean_song_title(title);
        let clean_artist = artist.trim();
        if clean_title.is_empty() || clean_artist.is_empty() {
            return None;
        }

        let mut params = vec![
            ("s", clean_title.clone()),
            ("a", clean_artist.to_string()),
        ];
        if let Some(al) = album.map(str::trim).filter(|s| !s.is_empty()) {
            params.push(("al", al.to_string()));
        }
        if let Some(dur) = duration_seconds.filter(|&d| d > 0) {
            params.push(("d", dur.to_string()));
        }

        let resp = self
            .http
            .get(BETTER_LYRICS_URL)
            .query(&params)
            .send()
            .await
            .ok()?;
        if !resp.status().is_success() {
            return None;
        }
        let parsed: BetterLyricsResponse = resp.json().await.ok()?;
        if parsed.ttml.trim().is_empty() {
            return None;
        }

        let lines = parse_ttml(&parsed.ttml);
        if lines.is_empty() {
            return None;
        }

        let plain = lines
            .iter()
            .map(|l| l.text.as_str())
            .collect::<Vec<_>>()
            .join("\n");

        Some(LyricsData {
            provider: "BetterLyrics".to_string(),
            synced: true,
            instrumental: false,
            lines,
            plain: Some(plain),
        })
    }

    async fn fetch_lrclib(
        &self,
        title: &str,
        artist: &str,
        album: Option<&str>,
        duration_seconds: Option<u32>,
    ) -> Option<LyricsData> {
        let clean_title = clean_song_title(title);
        let clean_artist = artist.trim();
        if clean_title.is_empty() {
            return None;
        }

        let mut params = vec![("track_name", clean_title.clone())];
        if !clean_artist.is_empty() {
            params.push(("artist_name", clean_artist.to_string()));
        }
        if let Some(al) = album.map(str::trim).filter(|s| !s.is_empty()) {
            params.push(("album_name", al.to_string()));
        }

        let resp = self
            .http
            .get(LRCLIB_SEARCH_URL)
            .header("User-Agent", "VeluneDesktop/0.1.0 (https://github.com/nikhilvishwakarma00/Velune)")
            .query(&params)
            .send()
            .await
            .ok()?;

        if !resp.status().is_success() {
            return None;
        }

        let mut tracks: Vec<LrcLibTrack> = resp.json().await.ok()?;
        if tracks.is_empty() && album.is_some() {
            // Retry without album constraint if strict album query returned empty
            let fallback_params = vec![
                ("track_name", clean_title.clone()),
                ("artist_name", clean_artist.to_string()),
            ];
            if let Ok(r2) = self
                .http
                .get(LRCLIB_SEARCH_URL)
                .header("User-Agent", "VeluneDesktop/0.1.0")
                .query(&fallback_params)
                .send()
                .await
            {
                if r2.status().is_success() {
                    if let Ok(t2) = r2.json::<Vec<LrcLibTrack>>().await {
                        tracks = t2;
                    }
                }
            }
        }

        if tracks.is_empty() {
            return None;
        }

        // Rank candidates: prefer synced lyrics, closest duration, highest string match
        tracks.sort_by(|a, b| {
            let sa = score_lrclib_candidate(a, &clean_title, clean_artist, duration_seconds);
            let sb = score_lrclib_candidate(b, &clean_title, clean_artist, duration_seconds);
            sb.partial_cmp(&sa).unwrap_or(std::cmp::Ordering::Equal)
        });

        let best = tracks.into_iter().next()?;

        if best.instrumental && best.synced_lyrics.is_none() && best.plain_lyrics.is_none() {
            return Some(LyricsData {
                provider: "LRCLIB".to_string(),
                synced: false,
                instrumental: true,
                lines: vec![],
                plain: Some("Instrumental".to_string()),
            });
        }

        if let Some(synced) = best.synced_lyrics.filter(|s| !s.trim().is_empty()) {
            let lines = parse_lrc(&synced);
            if !lines.is_empty() {
                return Some(LyricsData {
                    provider: "LRCLIB".to_string(),
                    synced: true,
                    instrumental: false,
                    lines,
                    plain: best.plain_lyrics,
                });
            }
        }

        best.plain_lyrics
            .filter(|s| !s.trim().is_empty())
            .map(|plain| LyricsData {
                provider: "LRCLIB".to_string(),
                synced: false,
                instrumental: false,
                lines: vec![],
                plain: Some(plain),
            })
    }

    async fn fetch_yt_music_lyrics(
        &self,
        video_id: &str,
        lyrics_browse_id: Option<&str>,
    ) -> Option<LyricsData> {
        let browse_id = match lyrics_browse_id {
            Some(id) if !id.is_empty() => id.to_string(),
            _ => match self.innertube.get_up_next(video_id, None).await {
                Ok(up) => up.lyrics_browse_id?,
                Err(err) => {
                    warn!("Failed looking up YT Music lyrics browseId for {video_id}: {err}");
                    return None;
                }
            },
        };

        let text = self.innertube.get_yt_lyrics(&browse_id).await.ok()??;
        Some(LyricsData {
            provider: "YouTube Music".to_string(),
            synced: false,
            instrumental: false,
            lines: vec![],
            plain: Some(text),
        })
    }
}

fn score_lrclib_candidate(
    cand: &LrcLibTrack,
    title: &str,
    artist: &str,
    duration_seconds: Option<u32>,
) -> f64 {
    let mut score = 0.0;
    if cand.synced_lyrics.as_deref().map(|s| !s.trim().is_empty()).unwrap_or(false) {
        score += 3.0;
    } else if cand.plain_lyrics.as_deref().map(|s| !s.trim().is_empty()).unwrap_or(false) {
        score += 1.0;
    }

    if let Some(dur) = duration_seconds {
        let delta = (cand.duration - dur as f64).abs();
        if delta <= 2.0 {
            score += 2.5;
        } else if delta <= 5.0 {
            score += 1.5;
        } else if delta <= 10.0 {
            score += 0.5;
        } else {
            score -= (delta / 30.0).min(3.0);
        }
    }

    score += token_similarity(title, &cand.track_name) * 2.0;
    if !artist.is_empty() {
        score += token_similarity(artist, &cand.artist_name) * 1.5;
    }
    score
}

fn token_similarity(a: &str, b: &str) -> f64 {
    let norm = |s: &str| -> Vec<String> {
        s.to_lowercase()
            .split(|c: char| !c.is_alphanumeric())
            .filter(|w| !w.is_empty())
            .map(|w| w.to_string())
            .collect()
    };
    let ta = norm(a);
    let tb = norm(b);
    if ta.is_empty() || tb.is_empty() {
        return 0.0;
    }
    let matches = ta.iter().filter(|w| tb.contains(w)).count();
    (2.0 * matches as f64) / (ta.len() + tb.len()) as f64
}

pub fn clean_song_title(title: &str) -> String {
    static RE_PARENS: OnceLock<Regex> = OnceLock::new();
    let re = RE_PARENS.get_or_init(|| {
        Regex::new(r"(?i)\s*[\(\[](official\s+(music\s+)?video|official\s+audio|lyrics?|visualizer|hd|4k|audio)[\)\]]").unwrap()
    });
    re.replace_all(title, "").trim().to_string()
}

/// Parses standard LRC (`[mm:ss.xx] Line`) and Enhanced LRC (`[mm:ss.xx] <mm:ss.xx>Word ...`).
pub fn parse_lrc(lrc: &str) -> Vec<LyricLine> {
    static RE_LINE_TAG: OnceLock<Regex> = OnceLock::new();
    static RE_WORD_TAG: OnceLock<Regex> = OnceLock::new();

    let re_line = RE_LINE_TAG.get_or_init(|| {
        Regex::new(r"\[(\d{1,3}):(\d{2})(?:[\.:](\d{1,3}))?\]").unwrap()
    });
    let re_word = RE_WORD_TAG.get_or_init(|| {
        Regex::new(r"<(\d{1,3}):(\d{2})(?:[\.:](\d{1,3}))?>([^<]*)").unwrap()
    });

    let mut lines: Vec<LyricLine> = Vec::new();

    for raw_line in lrc.lines() {
        let trimmed = raw_line.trim();
        if trimmed.is_empty() {
            continue;
        }

        let mut timestamps = Vec::new();
        let mut last_tag_end = 0usize;

        for caps in re_line.captures_iter(trimmed) {
            let m = caps.get(0).unwrap();
            // Only treat leading tags as line timestamps
            if m.start() != last_tag_end && !trimmed[last_tag_end..m.start()].trim().is_empty() {
                break;
            }
            if let Some(ms) = parse_mm_ss_frac(&caps[1], &caps[2], caps.get(3).map(|x| x.as_str())) {
                timestamps.push(ms);
                last_tag_end = m.end();
            }
        }

        if timestamps.is_empty() {
            continue;
        }

        let body = trimmed[last_tag_end..].trim();
        let mut words = Vec::new();
        let clean_text = if body.contains('<') && re_word.is_match(body) {
            let mut joined = String::new();
            let captures: Vec<_> = re_word.captures_iter(body).collect();
            for (idx, caps) in captures.iter().enumerate() {
                let start_ms = parse_mm_ss_frac(&caps[1], &caps[2], caps.get(3).map(|x| x.as_str()))
                    .unwrap_or(0);
                let seg = caps[4].to_string();
                let end_ms = captures
                    .get(idx + 1)
                    .and_then(|next| {
                        parse_mm_ss_frac(&next[1], &next[2], next.get(3).map(|x| x.as_str()))
                    })
                    .unwrap_or(start_ms + 600);
                joined.push_str(&seg);
                if !seg.trim().is_empty() {
                    words.push(LyricWord {
                        start_ms,
                        end_ms: end_ms.max(start_ms + 50),
                        text: seg,
                    });
                }
            }
            joined.trim().to_string()
        } else {
            body.to_string()
        };

        for ts in timestamps {
            lines.push(LyricLine {
                start_ms: ts,
                end_ms: None,
                text: clean_text.clone(),
                words: words.clone(),
                romanized: None,
            });
        }
    }

    lines.sort_by_key(|l| l.start_ms);

    // Fill end_ms from subsequent line starts
    for i in 0..lines.len() {
        if lines[i].end_ms.is_none() {
            lines[i].end_ms = lines
                .get(i + 1)
                .map(|next| next.start_ms)
                .or(Some(lines[i].start_ms + 5000));
        }
    }

    lines
}

/// Parses BetterLyrics TTML (`<p begin="..." end="...">` with optional word-level `<span>`).
pub fn parse_ttml(xml: &str) -> Vec<LyricLine> {
    let mut reader = Reader::from_str(xml);
    reader.config_mut().trim_text(false);

    let mut lines = Vec::new();
    let mut in_p = false;
    let mut p_begin: Option<u64> = None;
    let mut p_end: Option<u64> = None;
    let mut p_text = String::new();
    let mut p_words: Vec<LyricWord> = Vec::new();

    let mut in_span = false;
    let mut span_begin: Option<u64> = None;
    let mut span_end: Option<u64> = None;
    let mut span_text = String::new();

    let mut buf = Vec::new();

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(ref e)) => {
                let qname = e.name();
                let name = local_tag_name(qname.as_ref());
                if name == b"p" {
                    in_p = true;
                    p_begin = attr_str(e, b"begin").and_then(|v| parse_ttml_time(&v));
                    p_end = attr_str(e, b"end").and_then(|v| parse_ttml_time(&v));
                    p_text.clear();
                    p_words.clear();
                } else if in_p && name == b"span" {
                    let b = attr_str(e, b"begin").and_then(|v| parse_ttml_time(&v));
                    let en = attr_str(e, b"end").and_then(|v| parse_ttml_time(&v));
                    if b.is_some() {
                        in_span = true;
                        span_begin = b;
                        span_end = en;
                        span_text.clear();
                    }
                }
            }
            Ok(Event::Text(e)) => {
                let txt = e.unescape().unwrap_or_default();
                if in_span {
                    span_text.push_str(&txt);
                } else if in_p {
                    p_text.push_str(&txt);
                    if let Some(last) = p_words.last_mut() {
                        if txt.chars().all(|c| c.is_whitespace()) {
                            if !last.text.ends_with(' ') {
                                last.text.push(' ');
                            }
                        } else {
                            last.text.push_str(&txt);
                        }
                    }
                }
            }
            Ok(Event::End(ref e)) => {
                let qname = e.name();
                let name = local_tag_name(qname.as_ref());
                if name == b"span" && in_span {
                    if let Some(sb) = span_begin {
                        let se = span_end.unwrap_or(sb + 400);
                        if !span_text.is_empty() {
                            p_text.push_str(&span_text);
                            p_words.push(LyricWord {
                                start_ms: sb,
                                end_ms: se.max(sb + 50),
                                text: span_text.clone(),
                            });
                        }
                    }
                    in_span = false;
                    span_begin = None;
                    span_end = None;
                    span_text.clear();
                } else if name == b"p" && in_p {
                    let text_clean = normalize_whitespace(&p_text);
                    if let Some(last) = p_words.last_mut() {
                        last.text = last.text.trim_end().to_string();
                    }
                    if !text_clean.is_empty() {
                        let start_ms = p_begin
                            .or_else(|| p_words.first().map(|w| w.start_ms))
                            .unwrap_or(0);
                        let end_ms = p_end
                            .or_else(|| p_words.last().map(|w| w.end_ms));
                        lines.push(LyricLine {
                            start_ms,
                            end_ms,
                            text: text_clean,
                            words: p_words.clone(),
                            romanized: None,
                        });
                    }
                    in_p = false;
                }
            }
            Ok(Event::Eof) | Err(_) => break,
            _ => {}
        }
        buf.clear();
    }

    lines.sort_by_key(|l| l.start_ms);
    for i in 0..lines.len() {
        if lines[i].end_ms.is_none() {
            lines[i].end_ms = lines
                .get(i + 1)
                .map(|n| n.start_ms)
                .or(Some(lines[i].start_ms + 4000));
        }
    }
    lines
}

fn local_tag_name(raw: &[u8]) -> &[u8] {
    match raw.iter().rposition(|&b| b == b':') {
        Some(pos) => &raw[pos + 1..],
        None => raw,
    }
}

fn attr_str(e: &quick_xml::events::BytesStart<'_>, key: &[u8]) -> Option<String> {
    for attr in e.attributes().flatten() {
        if local_tag_name(attr.key.as_ref()) == key {
            return String::from_utf8(attr.value.into_owned()).ok();
        }
    }
    None
}

fn normalize_whitespace(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn parse_mm_ss_frac(m_str: &str, s_str: &str, frac_str: Option<&str>) -> Option<u64> {
    let mins: u64 = m_str.parse().ok()?;
    let secs: u64 = s_str.parse().ok()?;
    let ms: u64 = match frac_str {
        None => 0,
        Some(f) if f.len() == 1 => f.parse::<u64>().ok()? * 100,
        Some(f) if f.len() == 2 => f.parse::<u64>().ok()? * 10,
        Some(f) => f[..3.min(f.len())].parse::<u64>().ok()?,
    };
    Some((mins * 60 + secs) * 1000 + ms)
}

pub fn parse_ttml_time(raw: &str) -> Option<u64> {
    let s = raw.trim();
    if let Some(stripped) = s.strip_suffix("ms") {
        return stripped.parse::<f64>().ok().map(|v| v.round() as u64);
    }
    if let Some(stripped) = s.strip_suffix('s') {
        return stripped.parse::<f64>().ok().map(|v| (v * 1000.0).round() as u64);
    }
    let parts: Vec<&str> = s.split(':').collect();
    match parts.as_slice() {
        [sec] => sec.parse::<f64>().ok().map(|v| (v * 1000.0).round() as u64),
        [min, sec] => {
            let m: f64 = min.parse().ok()?;
            let sc: f64 = sec.parse().ok()?;
            Some(((m * 60.0 + sc) * 1000.0).round() as u64)
        }
        [hr, min, sec] => {
            let h: f64 = hr.parse().ok()?;
            let m: f64 = min.parse().ok()?;
            let sc: f64 = sec.parse().ok()?;
            Some(((h * 3600.0 + m * 60.0 + sc) * 1000.0).round() as u64)
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_standard_and_enhanced_lrc() {
        let lrc = "\
[ti:Test Song]
[00:12.50]First line here
[00:16.200]<00:16.200>Hello <00:16.700>world
[00:20.00][01:00.00]Repeated chorus";

        let lines = parse_lrc(lrc);
        assert_eq!(lines.len(), 4);
        assert_eq!(lines[0].start_ms, 12_500);
        assert_eq!(lines[0].text, "First line here");
        assert_eq!(lines[1].start_ms, 16_200);
        assert_eq!(lines[1].text, "Hello world");
        assert_eq!(lines[1].words.len(), 2);
        assert_eq!(lines[1].words[0].start_ms, 16_200);
        assert_eq!(lines[1].words[0].end_ms, 16_700);
        assert_eq!(lines[2].start_ms, 20_000);
        assert_eq!(lines[3].start_ms, 60_000);
        assert_eq!(lines[3].text, "Repeated chorus");
    }

    #[test]
    fn parses_betterlyrics_ttml_with_word_timings() {
        let ttml = r#"<?xml version="1.0" encoding="utf-8"?>
<tt xmlns="http://www.w3.org/ns/ttml">
  <body>
    <div>
      <p begin="00:10.500" end="00:14.000">
        <span begin="00:10.500" end="00:11.200">Night </span>
        <span begin="00:11.200" end="00:12.500">lights</span>
      </p>
      <p begin="00:14.100" end="00:15.100"><span begin="00:14.100" end="00:14.500">I'm</span> <span begin="00:14.500" end="00:14.800">on</span> <span begin="00:14.800" end="00:15.100">my</span></p>
      <p begin="15.25s" end="18.0s">Simple line</p>
    </div>
  </body>
</tt>"#;

        let lines = parse_ttml(ttml);
        assert_eq!(lines.len(), 3);
        assert_eq!(lines[0].start_ms, 10_500);
        assert_eq!(lines[0].end_ms, Some(14_000));
        assert_eq!(lines[0].text, "Night lights");
        assert_eq!(lines[0].words.len(), 2);
        assert_eq!(lines[1].text, "I'm on my");
        assert_eq!(
            lines[1].words.iter().map(|w| w.text.as_str()).collect::<String>(),
            "I'm on my"
        );
        assert_eq!(lines[2].start_ms, 15_250);
        assert_eq!(lines[2].text, "Simple line");
    }

    #[test]
    fn cleans_video_noise_from_titles() {
        assert_eq!(
            clean_song_title("Midnight City (Official Music Video)"),
            "Midnight City"
        );
        assert_eq!(clean_song_title("Nujabes - Feather [Official Audio]"), "Nujabes - Feather");
    }
}
