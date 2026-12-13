//! Pure-Rust ListenBrainz API v1 client for scrobbling (`playing_now` & `single`)
//! and fetching friends' real-time & recent listening activity.

use crate::models::{FriendListenItem, FriendsActivityFeed, ListenBrainzValidation, Track};
use chrono::Utc;
use futures_util::stream::{self, StreamExt};
use serde_json::{json, Value};
use std::collections::HashSet;
use std::time::Duration;
use tracing::warn;

const LB_API_BASE: &str = "https://api.listenbrainz.org/1";
const MAX_PLAYING_NOW_PROBES: usize = 12;
const MAX_FEED_ITEMS: usize = 50;

/// Checks basic sanity of a ListenBrainz User Token (UUID-like ASCII token, no whitespace).
pub fn is_plausible_token(raw: &str) -> bool {
    let t = raw.trim();
    (16..=128).contains(&t.len())
        && t.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// Parses `GET /1/validate-token` JSON response.
pub fn parse_validate_token_response(val: &Value) -> ListenBrainzValidation {
    let valid = val.get("valid").and_then(Value::as_bool).unwrap_or(false);
    let username = val
        .get("user_name")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let message = val
        .get("message")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| {
            if valid {
                "Token verified".to_string()
            } else {
                "Invalid ListenBrainz user token".to_string()
            }
        });
    ListenBrainzValidation {
        valid: valid && username.is_some(),
        username,
        message,
    }
}

/// Builds a ListenBrainz `POST /1/submit-listens` payload (`playing_now` or `single`).
pub fn build_submit_listen_payload(
    track: &Track,
    playing_now: bool,
    listened_at: Option<i64>,
) -> Value {
    let artist_name = track.artist_display();
    let mut additional_info = serde_json::Map::new();
    additional_info.insert("media_player".to_string(), json!("Velune Desktop"));
    additional_info.insert("submission_client".to_string(), json!("Velune Desktop"));
    additional_info.insert(
        "submission_client_version".to_string(),
        json!(env!("CARGO_PKG_VERSION")),
    );
    if let Some(dur) = track.duration_seconds {
        if dur > 0 {
            additional_info.insert("duration_ms".to_string(), json!(dur.saturating_mul(1000)));
        }
    }
    if !track.video_id.is_empty()
        && track
            .video_id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        additional_info.insert(
            "origin_url".to_string(),
            json!(format!("https://music.youtube.com/watch?v={}", track.video_id)),
        );
    }

    let mut track_meta = serde_json::Map::new();
    track_meta.insert("artist_name".to_string(), json!(artist_name));
    track_meta.insert("track_name".to_string(), json!(track.title.trim()));
    if let Some(album) = &track.album {
        let name = album.name.trim();
        if !name.is_empty() {
            track_meta.insert("release_name".to_string(), json!(name));
        }
    }
    track_meta.insert("additional_info".to_string(), Value::Object(additional_info));

    let mut item = serde_json::Map::new();
    if !playing_now {
        item.insert(
            "listened_at".to_string(),
            json!(listened_at.unwrap_or_else(|| Utc::now().timestamp())),
        );
    }
    item.insert("track_metadata".to_string(), Value::Object(track_meta));

    json!({
        "listen_type": if playing_now { "playing_now" } else { "single" },
        "payload": [Value::Object(item)],
    })
}

fn extract_cover_url(track_meta: &Value) -> Option<String> {
    let mapping = track_meta.get("mbid_mapping")?;
    let caa_release_mbid = mapping
        .get("caa_release_mbid")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty());
    let caa_id = mapping.get("caa_id").and_then(Value::as_i64);
    if let (Some(release_mbid), Some(_)) = (caa_release_mbid, caa_id) {
        if release_mbid
            .bytes()
            .all(|b| b.is_ascii_hexdigit() || b == b'-')
        {
            return Some(format!(
                "https://coverartarchive.org/release/{release_mbid}/front-250"
            ));
        }
    }
    None
}

fn parse_track_fields(
    track_meta: &Value,
) -> Option<(String, String, Option<String>, Option<String>, Option<String>, Option<String>)> {
    let track_name = track_meta
        .get("track_name")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())?
        .to_string();
    let artist_name = track_meta
        .get("artist_name")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Unknown Artist")
        .to_string();
    let release_name = track_meta
        .get("release_name")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let additional = track_meta.get("additional_info");
    let origin_url = additional
        .and_then(|a| a.get("origin_url"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| s.starts_with("https://"))
        .map(str::to_string);
    let media_player = additional
        .and_then(|a| a.get("media_player").or_else(|| a.get("submission_client")))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let cover_url = extract_cover_url(track_meta);
    Some((
        track_name,
        artist_name,
        release_name,
        origin_url,
        media_player,
        cover_url,
    ))
}

/// Parses `GET /1/user/{user_name}/following`.
pub fn parse_following_response(val: &Value) -> Vec<String> {
    val.get("following")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default()
}

/// Parses `GET /1/user/{user_name}/playing-now`.
pub fn parse_playing_now_response(username: &str, val: &Value) -> Option<FriendListenItem> {
    let payload = val.get("payload")?;
    let listens = payload.get("listens").and_then(Value::as_array)?;
    let first = listens.first()?;
    let track_meta = first.get("track_metadata")?;
    let (track_name, artist_name, release_name, origin_url, media_player, cover_url) =
        parse_track_fields(track_meta)?;
    let inserted_at = first.get("inserted_at").and_then(Value::as_i64);
    Some(FriendListenItem {
        id: format!("now:{username}:{artist_name}:{track_name}"),
        username: username.to_string(),
        track_name,
        artist_name,
        release_name,
        listened_at: inserted_at,
        is_playing_now: true,
        origin_url,
        media_player,
        cover_url,
    })
}

/// Parses `GET /1/user/{user_name}/feed/events/listens/following`.
pub fn parse_following_feed_response(val: &Value) -> Vec<FriendListenItem> {
    let Some(events) = val
        .get("payload")
        .and_then(|p| p.get("events"))
        .and_then(Value::as_array)
    else {
        return Vec::new();
    };

    let mut out = Vec::new();
    for (idx, ev) in events.iter().enumerate() {
        let meta = ev.get("metadata").unwrap_or(ev);
        let Some(track_meta) = meta.get("track_metadata") else {
            continue;
        };
        let Some((track_name, artist_name, release_name, origin_url, media_player, cover_url)) =
            parse_track_fields(track_meta)
        else {
            continue;
        };
        let username = ev
            .get("user_name")
            .or_else(|| meta.get("user_name"))
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("friend")
            .to_string();
        let listened_at = meta
            .get("listened_at")
            .or_else(|| ev.get("created"))
            .and_then(Value::as_i64);
        let ev_id = ev
            .get("id")
            .and_then(Value::as_i64)
            .map(|n| n.to_string())
            .unwrap_or_else(|| format!("{username}:{}:{idx}", listened_at.unwrap_or(0)));
        out.push(FriendListenItem {
            id: format!("ev:{ev_id}"),
            username,
            track_name,
            artist_name,
            release_name,
            listened_at,
            is_playing_now: false,
            origin_url,
            media_player,
            cover_url,
        });
    }
    out
}

pub async fn validate_token(
    http: &reqwest::Client,
    token: &str,
) -> Result<ListenBrainzValidation, String> {
    let clean = token.trim();
    if !is_plausible_token(clean) {
        return Ok(ListenBrainzValidation {
            valid: false,
            username: None,
            message: "Paste your ListenBrainz User Token from listenbrainz.org/settings".to_string(),
        });
    }

    let resp = http
        .get(format!("{LB_API_BASE}/validate-token"))
        .header("Authorization", format!("Token {clean}"))
        .timeout(Duration::from_secs(8))
        .send()
        .await
        .map_err(|e| format!("Could not reach ListenBrainz: {e}"))?;

    let status = resp.status();
    let val: Value = resp
        .json()
        .await
        .map_err(|e| format!("Invalid ListenBrainz response (HTTP {status}): {e}"))?;
    Ok(parse_validate_token_response(&val))
}

pub async fn submit_listen(
    http: &reqwest::Client,
    token: &str,
    track: &Track,
    playing_now: bool,
    listened_at: Option<i64>,
) -> Result<(), String> {
    let clean = token.trim();
    if !is_plausible_token(clean) || track.title.trim().is_empty() {
        return Ok(());
    }

    let body = build_submit_listen_payload(track, playing_now, listened_at);
    let resp = http
        .post(format!("{LB_API_BASE}/submit-listens"))
        .header("Authorization", format!("Token {clean}"))
        .json(&body)
        .timeout(Duration::from_secs(8))
        .send()
        .await
        .map_err(|e| format!("ListenBrainz submit failed: {e}"))?;

    if !resp.status().is_success() {
        let code = resp.status();
        let detail = resp.text().await.unwrap_or_default();
        return Err(format!("ListenBrainz rejected listen (HTTP {code}): {detail}"));
    }
    Ok(())
}

pub async fn fetch_friends_activity(
    http: &reqwest::Client,
    token: &str,
    username: &str,
) -> Result<FriendsActivityFeed, String> {
    let clean_token = token.trim();
    let clean_user = username.trim();
    if !is_plausible_token(clean_token) || clean_user.is_empty() {
        return Err("Connect your ListenBrainz token in Settings first".to_string());
    }

    let encoded_user = urlencoding::encode(clean_user);

    // 1. Fetch followed users list and recent following feed in parallel
    let following_req = http
        .get(format!("{LB_API_BASE}/user/{encoded_user}/following"))
        .header("Authorization", format!("Token {clean_token}"))
        .timeout(Duration::from_secs(8))
        .send();

    let feed_req = http
        .get(format!(
            "{LB_API_BASE}/user/{encoded_user}/feed/events/listens/following?count=40"
        ))
        .header("Authorization", format!("Token {clean_token}"))
        .timeout(Duration::from_secs(10))
        .send();

    let (following_res, feed_res) = tokio::join!(following_req, feed_req);

    let following: Vec<String> = match following_res {
        Ok(resp) if resp.status().is_success() => resp
            .json::<Value>()
            .await
            .map(|v| parse_following_response(&v))
            .unwrap_or_default(),
        Ok(resp) => {
            warn!("ListenBrainz following returned HTTP {}", resp.status());
            Vec::new()
        }
        Err(err) => {
            warn!("ListenBrainz following fetch error: {err}");
            Vec::new()
        }
    };

    let feed_items: Vec<FriendListenItem> = match feed_res {
        Ok(resp) if resp.status().is_success() => resp
            .json::<Value>()
            .await
            .map(|v| parse_following_feed_response(&v))
            .unwrap_or_default(),
        Ok(resp) => {
            let status = resp.status();
            if status.as_u16() == 401 || status.as_u16() == 403 {
                return Err("ListenBrainz token rejected — please re-verify in Settings".to_string());
            }
            warn!("ListenBrainz feed returned HTTP {status}");
            Vec::new()
        }
        Err(err) => {
            return Err(format!("Could not fetch ListenBrainz feed: {err}"));
        }
    };

    // 2. Probe live `playing-now` for up to 12 followed friends concurrently
    let probe_targets: Vec<String> = following
        .iter()
        .take(MAX_PLAYING_NOW_PROBES)
        .cloned()
        .collect();

    let playing_now_items: Vec<FriendListenItem> = stream::iter(probe_targets)
        .map(|friend| {
            let client = http.clone();
            async move {
                let enc = urlencoding::encode(&friend);
                let resp = client
                    .get(format!("{LB_API_BASE}/user/{enc}/playing-now"))
                    .timeout(Duration::from_secs(4))
                    .send()
                    .await
                    .ok()?;
                if !resp.status().is_success() {
                    return None;
                }
                let val = resp.json::<Value>().await.ok()?;
                parse_playing_now_response(&friend, &val)
            }
        })
        .buffer_unordered(6)
        .filter_map(|opt| async move { opt })
        .collect()
        .await;

    // 3. Merge live playing-now items at top, avoiding duplicate (user, track) from recent feed
    let mut live_keys: HashSet<String> = HashSet::new();
    let mut merged = Vec::with_capacity(playing_now_items.len() + feed_items.len());
    for item in playing_now_items {
        let key = format!(
            "{}::{}::{}",
            item.username.to_lowercase(),
            item.artist_name.to_lowercase(),
            item.track_name.to_lowercase()
        );
        live_keys.insert(key);
        merged.push(item);
    }

    let mut recent = feed_items;
    recent.sort_by(|a, b| b.listened_at.unwrap_or(0).cmp(&a.listened_at.unwrap_or(0)));
    for item in recent {
        let key = format!(
            "{}::{}::{}",
            item.username.to_lowercase(),
            item.artist_name.to_lowercase(),
            item.track_name.to_lowercase()
        );
        if !live_keys.contains(&key) {
            merged.push(item);
        }
        if merged.len() >= MAX_FEED_ITEMS {
            break;
        }
    }

    Ok(FriendsActivityFeed {
        username: clean_user.to_string(),
        following_count: following.len(),
        following,
        items: merged,
        fetched_at: Utc::now().timestamp(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{AlbumRef, ArtistRef};

    fn sample_track() -> Track {
        Track {
            video_id: "0EK_M2taRIM".to_string(),
            title: "ELEVEN".to_string(),
            artists: vec![ArtistRef {
                name: "IVE".to_string(),
                browse_id: None,
            }],
            album: Some(AlbumRef {
                name: "ELEVEN".to_string(),
                browse_id: None,
            }),
            duration_seconds: Some(179),
            thumbnail: "https://lh3.googleusercontent.com/sample".to_string(),
            is_explicit: false,
        }
    }

    #[test]
    fn validates_token_response_shape() {
        let ok = json!({
            "code": 200,
            "message": "Token is valid.",
            "valid": true,
            "user_name": "velune_listener"
        });
        let parsed = parse_validate_token_response(&ok);
        assert!(parsed.valid);
        assert_eq!(parsed.username.as_deref(), Some("velune_listener"));

        let bad = json!({ "code": 200, "valid": false, "message": "Token invalid." });
        let parsed_bad = parse_validate_token_response(&bad);
        assert!(!parsed_bad.valid);
        assert!(parsed_bad.username.is_none());
    }

    #[test]
    fn builds_playing_now_and_single_scrobble_payloads() {
        let t = sample_track();
        let now = build_submit_listen_payload(&t, true, None);
        assert_eq!(now["listen_type"], "playing_now");
        assert!(now["payload"][0].get("listened_at").is_none());
        assert_eq!(now["payload"][0]["track_metadata"]["artist_name"], "IVE");
        assert_eq!(now["payload"][0]["track_metadata"]["track_name"], "ELEVEN");
        assert_eq!(
            now["payload"][0]["track_metadata"]["additional_info"]["duration_ms"],
            179_000
        );

        let single = build_submit_listen_payload(&t, false, Some(1_734_000_000));
        assert_eq!(single["listen_type"], "single");
        assert_eq!(single["payload"][0]["listened_at"], 1_734_000_000);
        assert_eq!(
            single["payload"][0]["track_metadata"]["additional_info"]["origin_url"],
            "https://music.youtube.com/watch?v=0EK_M2taRIM"
        );
    }

    #[test]
    fn parses_playing_now_and_following_feed() {
        let following_json = json!({
            "user": "me",
            "following": ["alice", "bob"]
        });
        assert_eq!(parse_following_response(&following_json), vec!["alice", "bob"]);

        let playing_now_json = json!({
            "payload": {
                "count": 1,
                "playing_now": true,
                "listens": [
                    {
                        "inserted_at": 1734000100,
                        "track_metadata": {
                            "artist_name": "NewJeans",
                            "track_name": "Hype Boy",
                            "release_name": "New Jeans",
                            "additional_info": {
                                "media_player": "Velune Desktop",
                                "origin_url": "https://music.youtube.com/watch?v=11cta61wi0g"
                            },
                            "mbid_mapping": {
                                "caa_id": 123456,
                                "caa_release_mbid": "abcdef12-3456-7890-abcd-ef1234567890"
                            }
                        }
                    }
                ]
            }
        });
        let live = parse_playing_now_response("alice", &playing_now_json).unwrap();
        assert!(live.is_playing_now);
        assert_eq!(live.username, "alice");
        assert_eq!(live.track_name, "Hype Boy");
        assert_eq!(
            live.cover_url.as_deref(),
            Some("https://coverartarchive.org/release/abcdef12-3456-7890-abcd-ef1234567890/front-250")
        );

        let feed_json = json!({
            "payload": {
                "events": [
                    {
                        "id": 999,
                        "event_type": "listen",
                        "user_name": "bob",
                        "created": 1734000000,
                        "metadata": {
                            "user_name": "bob",
                            "listened_at": 1733999950,
                            "track_metadata": {
                                "artist_name": "Nujabes",
                                "track_name": "Feather",
                                "release_name": "Modal Soul"
                            }
                        }
                    }
                ]
            }
        });
        let items = parse_following_feed_response(&feed_json);
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].username, "bob");
        assert_eq!(items[0].artist_name, "Nujabes");
        assert_eq!(items[0].listened_at, Some(1733999950));
        assert!(!items[0].is_playing_now);
    }
}
