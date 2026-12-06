//! Lightweight SponsorBlock (`music_offtopic`) client with SQLite caching.
//!
//! Fetches non-music intro/outro/intermission skip segments for YouTube Music tracks and
//! Official Music Videos so playback flows seamlessly without awkward silent skits.

use crate::db::Database;
use crate::models::SponsorSegment;
use reqwest::Client;
use serde::Deserialize;
use std::time::Duration;
use tracing::debug;

const SPONSORBLOCK_API: &str = "https://sponsor.ajay.app/api/skipSegments";
const CACHE_TTL_SECS: i64 = 7 * 24 * 3600;

#[derive(Debug, Deserialize)]
struct RawSegment {
    segment: Vec<f64>,
    #[serde(default)]
    category: String,
    #[serde(rename = "UUID", default)]
    uuid: String,
}

/// Parses, validates, sorts, and merges overlapping SponsorBlock skip segments.
pub fn parse_and_normalize_segments(body: &str) -> Vec<SponsorSegment> {
    let raw: Vec<RawSegment> = match serde_json::from_str(body) {
        Ok(v) => v,
        Err(_) => return Vec::new(),
    };

    let mut clean: Vec<SponsorSegment> = raw
        .into_iter()
        .filter_map(|item| {
            if item.segment.len() < 2 {
                return None;
            }
            let start = item.segment[0];
            let end = item.segment[1];
            if !start.is_finite() || !end.is_finite() || start < 0.0 || end <= start + 0.5 {
                return None;
            }
            Some(SponsorSegment {
                start_sec: start,
                end_sec: end,
                category: if item.category.is_empty() {
                    "music_offtopic".to_string()
                } else {
                    item.category
                },
                uuid: item.uuid,
            })
        })
        .collect();

    clean.sort_by(|a, b| {
        a.start_sec
            .partial_cmp(&b.start_sec)
            .unwrap_or(std::cmp::Ordering::Equal)
    });

    // Merge overlapping or adjacent intervals (< 0.4s gap)
    let mut merged: Vec<SponsorSegment> = Vec::with_capacity(clean.len());
    for seg in clean {
        if let Some(last) = merged.last_mut() {
            if seg.start_sec <= last.end_sec + 0.4 {
                if seg.end_sec > last.end_sec {
                    last.end_sec = seg.end_sec;
                }
                continue;
            }
        }
        merged.push(seg);
    }
    merged
}

pub async fn get_sponsor_segments(
    http: &Client,
    db: &Database,
    video_id: &str,
) -> Vec<SponsorSegment> {
    let vid = video_id.trim();
    if vid.len() < 8
        || vid.len() > 20
        || !vid
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Vec::new();
    }

    if let Ok(Some(cached)) = db.get_cached_sponsor_segments(vid, CACHE_TTL_SECS) {
        return cached;
    }

    let url = format!(
        "{SPONSORBLOCK_API}?videoID={}&categories=%5B%22music_offtopic%22%5D",
        urlencoding::encode(vid)
    );

    let resp = match http
        .get(&url)
        .timeout(Duration::from_secs(6))
        .header("User-Agent", "VeluneDesktop/0.1")
        .send()
        .await
    {
        Ok(r) => r,
        Err(err) => {
            debug!("SponsorBlock request failed for {vid}: {err}");
            return Vec::new();
        }
    };

    let segments = if resp.status().as_u16() == 404 {
        Vec::new()
    } else if resp.status().is_success() {
        let text = resp.text().await.unwrap_or_default();
        parse_and_normalize_segments(&text)
    } else {
        // Don't cache transient 5xx/429 failures
        return Vec::new();
    };

    let _ = db.put_cached_sponsor_segments(vid, &segments);
    segments
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_filters_and_merges_segments() {
        let json = r#"[
            {"segment": [165.0, 192.5], "category": "music_offtopic", "UUID": "u3"},
            {"segment": [0.0, 14.2], "category": "music_offtopic", "UUID": "u1"},
            {"segment": [14.0, 18.8], "category": "music_offtopic", "UUID": "u2"},
            {"segment": [30.0, 30.2], "category": "music_offtopic", "UUID": "too_short"},
            {"segment": [-2.0, 5.0], "category": "music_offtopic", "UUID": "negative"}
        ]"#;
        let segs = parse_and_normalize_segments(json);
        assert_eq!(segs.len(), 2);
        assert!((segs[0].start_sec - 0.0).abs() < 1e-6);
        assert!((segs[0].end_sec - 18.8).abs() < 1e-6);
        assert!((segs[1].start_sec - 165.0).abs() < 1e-6);
        assert!((segs[1].end_sec - 192.5).abs() < 1e-6);
    }

    #[test]
    fn handles_malformed_json_gracefully() {
        assert!(parse_and_normalize_segments("not json").is_empty());
        assert!(parse_and_normalize_segments("[]").is_empty());
    }
}
