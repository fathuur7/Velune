//! Pure-Rust local Discord Rich Presence IPC client (zero external crates).
//!
//! Talks directly to the user's running desktop Discord client over its local IPC pipe
//! (`\\.\pipe\discord-ipc-0..9` on Windows, Unix domain socket on macOS/Linux).
//! Runs 100% client-side with zero idle CPU usage and no external server.

use crate::models::{DiscordRpcStatus, Track};
use serde_json::{json, Value};
use std::io::{Read, Write};
use std::sync::Arc;
use tokio::sync::Mutex;
use tracing::{debug, warn};

const OP_HANDSHAKE: u32 = 0;
const OP_FRAME: u32 = 1;
const OP_CLOSE: u32 = 2;

/// Optional public Discord Application ID for Velune Desktop.
/// Unset (`None`) until an official Discord Developer Portal app ID is registered and supplied.
pub const DEFAULT_DISCORD_CLIENT_ID: Option<&str> = None;

#[derive(Debug, Clone)]
pub struct DiscordPresenceOptions {
    pub display_mode: String, // "app" | "artist" | "title"
    pub show_paused: bool,
    pub show_button: bool,
}

impl Default for DiscordPresenceOptions {
    fn default() -> Self {
        Self {
            display_mode: "artist".to_string(),
            show_paused: false,
            show_button: true,
        }
    }
}

/// Maps Velune's display mode setting to Discord's `status_display_type` enum:
/// `0` = App name, `1` = State (artist), `2` = Details (track title).
pub fn parse_status_display_type(mode: &str) -> u8 {
    match mode.trim().to_ascii_lowercase().as_str() {
        "artist" | "state" => 1,
        "title" | "details" | "track" => 2,
        _ => 0,
    }
}

/// Resolves the effective Discord Application ID from user config or built-in default.
pub fn effective_client_id(custom: &str) -> Option<String> {
    let trimmed = custom.trim();
    if is_valid_discord_client_id(trimmed) {
        return Some(trimmed.to_string());
    }
    DEFAULT_DISCORD_CLIENT_ID
        .map(str::trim)
        .filter(|id| is_valid_discord_client_id(id))
        .map(str::to_string)
}

/// Validates a Discord Application snowflake ID (17-20 ASCII digits).
pub fn is_valid_discord_client_id(raw: &str) -> bool {
    let trimmed = raw.trim();
    (17..=20).contains(&trimmed.len()) && trimmed.bytes().all(|b| b.is_ascii_digit())
}

/// Clamps a string to Discord's 2..128 byte Rich Presence field requirements.
pub fn clamp_rpc_text(input: &str, fallback: &str) -> String {
    let trimmed = input.trim();
    let src = if trimmed.chars().count() < 2 {
        fallback
    } else {
        trimmed
    };
    let mut out = String::new();
    for ch in src.chars() {
        if out.len() + ch.len_utf8() > 125 {
            out.push_str("...");
            break;
        }
        out.push(ch);
    }
    if out.len() < 2 {
        fallback.to_string()
    } else {
        out
    }
}

/// Encodes a Discord IPC binary packet: `[opcode: u32 LE][len: u32 LE][utf8 json]`.
pub fn encode_ipc_frame(opcode: u32, payload: &Value) -> Result<Vec<u8>, String> {
    let body = serde_json::to_vec(payload).map_err(|e| e.to_string())?;
    let mut buf = Vec::with_capacity(8 + body.len());
    buf.extend_from_slice(&opcode.to_le_bytes());
    buf.extend_from_slice(&(body.len() as u32).to_le_bytes());
    buf.extend_from_slice(&body);
    Ok(buf)
}

/// Decodes a single Discord IPC frame from any `Read` stream.
pub fn read_ipc_frame<R: Read>(reader: &mut R) -> Result<(u32, Value), String> {
    let mut hdr = [0u8; 8];
    reader
        .read_exact(&mut hdr)
        .map_err(|e| format!("IPC header read failed: {e}"))?;
    let opcode = u32::from_le_bytes([hdr[0], hdr[1], hdr[2], hdr[3]]);
    let len = u32::from_le_bytes([hdr[4], hdr[5], hdr[6], hdr[7]]) as usize;
    if len > 256 * 1024 {
        return Err(format!("IPC payload too large: {len} bytes"));
    }
    let mut body = vec![0u8; len];
    reader
        .read_exact(&mut body)
        .map_err(|e| format!("IPC payload read failed: {e}"))?;
    let val: Value =
        serde_json::from_slice(&body).map_err(|e| format!("IPC JSON parse failed: {e}"))?;
    Ok((opcode, val))
}

/// Builds the Discord `SET_ACTIVITY` JSON frame payload for a track (or clears it when `track` is `None`).
pub fn build_activity_command(
    pid: u32,
    nonce: &str,
    track: Option<&Track>,
    is_playing: bool,
    position_seconds: f64,
    duration_seconds: f64,
    options: &DiscordPresenceOptions,
) -> Value {
    let activity = match track {
        Some(t) if is_playing || options.show_paused => {
            let details = clamp_rpc_text(&t.title, "Playing music");
            let artist_str = t.artist_display();
            let state = if is_playing {
                clamp_rpc_text(&artist_str, "YouTube Music")
            } else {
                clamp_rpc_text(&format!("Paused · {artist_str}"), "Paused")
            };
            let large_text = clamp_rpc_text(
                t.album
                    .as_ref()
                    .map(|a| a.name.as_str())
                    .unwrap_or("Velune Desktop"),
                "Velune Desktop",
            );

            let status_display_type = parse_status_display_type(&options.display_mode);

            let mut act = json!({
                "type": 2, // ActivityType::Listening
                "status_display_type": status_display_type,
                "details": details,
                "state": state,
                "instance": false,
            });

            if is_playing {
                let now_ms = chrono::Utc::now().timestamp_millis();
                let pos_ms = (position_seconds.max(0.0) * 1000.0) as i64;
                let start_ms = now_ms.saturating_sub(pos_ms);
                let dur_sec = if duration_seconds.is_finite() && duration_seconds > 1.0 {
                    duration_seconds
                } else {
                    t.duration_seconds.unwrap_or(0) as f64
                };

                if dur_sec > 1.0 {
                    let end_ms = start_ms + (dur_sec * 1000.0) as i64;
                    act["timestamps"] = json!({
                        "start": start_ms / 1000,
                        "end": end_ms / 1000,
                    });
                } else {
                    act["timestamps"] = json!({ "start": start_ms / 1000 });
                }
            }

            if t.thumbnail.starts_with("https://") {
                act["assets"] = json!({
                    "large_image": t.thumbnail,
                    "large_text": large_text,
                });
            }

            if options.show_button
                && !t.video_id.is_empty()
                && t.video_id
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
            {
                act["buttons"] = json!([
                    {
                        "label": "Listen on YouTube Music",
                        "url": format!("https://music.youtube.com/watch?v={}", t.video_id),
                    }
                ]);
            }

            act
        }
        _ => Value::Null,
    };

    json!({
        "cmd": "SET_ACTIVITY",
        "args": {
            "pid": pid,
            "activity": activity,
        },
        "nonce": nonce,
    })
}

#[cfg(target_os = "windows")]
type IpcStream = std::fs::File;

#[cfg(unix)]
type IpcStream = std::os::unix::net::UnixStream;

#[cfg(target_os = "windows")]
fn open_discord_pipe() -> Result<IpcStream, String> {
    use std::fs::OpenOptions;
    for i in 0..10 {
        let path = format!(r"\\.\pipe\discord-ipc-{i}");
        if let Ok(file) = OpenOptions::new().read(true).write(true).open(&path) {
            return Ok(file);
        }
    }
    Err("Discord desktop client not detected".to_string())
}

#[cfg(unix)]
fn open_discord_pipe() -> Result<IpcStream, String> {
    use std::os::unix::net::UnixStream;
    use std::path::PathBuf;
    let mut dirs = Vec::new();
    for var in ["XDG_RUNTIME_DIR", "TMPDIR", "TMP", "TEMP"] {
        if let Ok(val) = std::env::var(var) {
            if !val.is_empty() {
                dirs.push(PathBuf::from(val));
            }
        }
    }
    dirs.push(PathBuf::from("/tmp"));

    for dir in &dirs {
        for i in 0..10 {
            let candidates = [
                dir.join(format!("discord-ipc-{i}")),
                dir.join(format!("app/com.discordapp.Discord/discord-ipc-{i}")),
                dir.join(format!("snap.discord/discord-ipc-{i}")),
            ];
            for path in candidates {
                if let Ok(stream) = UnixStream::connect(&path) {
                    let _ = stream.set_read_timeout(Some(std::time::Duration::from_secs(2)));
                    let _ = stream.set_write_timeout(Some(std::time::Duration::from_secs(2)));
                    return Ok(stream);
                }
            }
        }
    }
    Err("Discord desktop client not detected".to_string())
}

struct InnerConn {
    stream: IpcStream,
    client_id: String,
}

#[derive(Clone)]
pub struct DiscordRpcManager {
    inner: Arc<Mutex<Option<InnerConn>>>,
    last_status: Arc<Mutex<DiscordRpcStatus>>,
}

impl DiscordRpcManager {
    pub fn new() -> Self {
        Self {
            inner: Arc::new(Mutex::new(None)),
            last_status: Arc::new(Mutex::new(DiscordRpcStatus {
                connected: false,
                message: "Disabled".to_string(),
            })),
        }
    }

    pub async fn status(&self) -> DiscordRpcStatus {
        self.last_status.lock().await.clone()
    }

    /// Updates or clears Discord Rich Presence. Never returns an error to callers so playback is unaffected.
    pub async fn update_presence(
        &self,
        enabled: bool,
        client_id: String,
        track: Option<Track>,
        is_playing: bool,
        position_seconds: f64,
        duration_seconds: f64,
        options: DiscordPresenceOptions,
    ) -> DiscordRpcStatus {
        if !enabled {
            self.disconnect().await;
            let st = DiscordRpcStatus {
                connected: false,
                message: "Disabled".to_string(),
            };
            *self.last_status.lock().await = st.clone();
            return st;
        }

        let Some(clean_id) = effective_client_id(&client_id) else {
            self.disconnect().await;
            let st = DiscordRpcStatus {
                connected: false,
                message: "Set a valid Discord Application ID (17–20 digits)".to_string(),
            };
            *self.last_status.lock().await = st.clone();
            return st;
        };

        let existing = self.inner.lock().await.take();
        let pid = std::process::id();
        let nonce = uuid::Uuid::new_v4().to_string();
        let cmd_payload = build_activity_command(
            pid,
            &nonce,
            track.as_ref(),
            is_playing,
            position_seconds,
            duration_seconds,
            &options,
        );

        let res = tokio::task::spawn_blocking(move || -> Result<InnerConn, String> {
            let mut conn = match existing {
                Some(c) if c.client_id == clean_id => c,
                _ => {
                    let mut stream = open_discord_pipe()?;
                    let handshake = encode_ipc_frame(
                        OP_HANDSHAKE,
                        &json!({ "v": 1, "client_id": clean_id }),
                    )?;
                    stream
                        .write_all(&handshake)
                        .map_err(|e| format!("Handshake write failed: {e}"))?;
                    let _ = stream.flush();
                    let (op, resp) = read_ipc_frame(&mut stream)?;
                    if op == OP_CLOSE {
                        return Err(format!("Discord rejected client ID: {resp}"));
                    }
                    debug!("Discord RPC connected (op={op})");
                    InnerConn {
                        stream,
                        client_id: clean_id,
                    }
                }
            };

            let frame = encode_ipc_frame(OP_FRAME, &cmd_payload)?;
            conn.stream
                .write_all(&frame)
                .map_err(|e| format!("Presence write failed: {e}"))?;
            let _ = conn.stream.flush();
            let (op, resp) = read_ipc_frame(&mut conn.stream)?;
            if op == OP_CLOSE {
                return Err(format!("Discord closed IPC: {resp}"));
            }
            Ok(conn)
        })
        .await;

        let st = match res {
            Ok(Ok(conn)) => {
                *self.inner.lock().await = Some(conn);
                DiscordRpcStatus {
                    connected: true,
                    message: if track.is_some() && is_playing {
                        "Connected — showing active track".to_string()
                    } else if track.is_some() && options.show_paused {
                        "Connected — showing paused track".to_string()
                    } else {
                        "Connected — idle".to_string()
                    },
                }
            }
            Ok(Err(msg)) => {
                warn!("Discord RPC: {msg}");
                DiscordRpcStatus {
                    connected: false,
                    message: msg,
                }
            }
            Err(e) => DiscordRpcStatus {
                connected: false,
                message: format!("Discord worker error: {e}"),
            },
        };

        *self.last_status.lock().await = st.clone();
        st
    }

    pub async fn disconnect(&self) {
        if let Some(mut conn) = self.inner.lock().await.take() {
            let _ = tokio::task::spawn_blocking(move || {
                if let Ok(close_frame) = encode_ipc_frame(OP_CLOSE, &json!({})) {
                    let _ = conn.stream.write_all(&close_frame);
                    let _ = conn.stream.flush();
                }
            })
            .await;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{AlbumRef, ArtistRef};
    use std::io::Cursor;

    #[test]
    fn validates_discord_snowflake_ids() {
        assert!(is_valid_discord_client_id("123456789012345678"));
        assert!(is_valid_discord_client_id(" 1234567890123456789 "));
        assert!(!is_valid_discord_client_id(""));
        assert!(!is_valid_discord_client_id("12345"));
        assert!(!is_valid_discord_client_id("12345678901234567a"));
    }

    #[test]
    fn ipc_frame_roundtrip() {
        let payload = json!({"v": 1, "client_id": "123456789012345678"});
        let encoded = encode_ipc_frame(OP_HANDSHAKE, &payload).unwrap();
        let mut cursor = Cursor::new(encoded);
        let (op, decoded) = read_ipc_frame(&mut cursor).unwrap();
        assert_eq!(op, OP_HANDSHAKE);
        assert_eq!(decoded, payload);
    }

    #[test]
    fn clamps_short_and_long_fields() {
        assert_eq!(clamp_rpc_text("A", "Fallback"), "Fallback");
        let long = "x".repeat(200);
        let clamped = clamp_rpc_text(&long, "Fallback");
        assert!(clamped.len() <= 128);
        assert!(clamped.ends_with("..."));
    }

    #[test]
    fn builds_listening_activity_and_clear_payload() {
        let track = Track {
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
        };

        let opts = DiscordPresenceOptions::default();
        let playing = build_activity_command(42, "n1", Some(&track), true, 30.0, 179.0, &opts);
        assert_eq!(playing["cmd"], "SET_ACTIVITY");
        assert_eq!(playing["args"]["activity"]["type"], 2);
        assert_eq!(playing["args"]["activity"]["status_display_type"], 1);
        assert_eq!(playing["args"]["activity"]["details"], "ELEVEN");
        assert_eq!(playing["args"]["activity"]["state"], "IVE");
        assert_eq!(
            playing["args"]["activity"]["buttons"][0]["url"],
            "https://music.youtube.com/watch?v=0EK_M2taRIM"
        );

        let paused_clear = build_activity_command(42, "n2", Some(&track), false, 30.0, 179.0, &opts);
        assert!(paused_clear["args"]["activity"].is_null());

        let paused_opts = DiscordPresenceOptions {
            display_mode: "title".to_string(),
            show_paused: true,
            show_button: false,
        };
        let paused_shown =
            build_activity_command(42, "n3", Some(&track), false, 30.0, 179.0, &paused_opts);
        assert_eq!(paused_shown["args"]["activity"]["status_display_type"], 2);
        assert_eq!(paused_shown["args"]["activity"]["state"], "Paused · IVE");
        assert!(paused_shown["args"]["activity"].get("timestamps").is_none());
        assert!(paused_shown["args"]["activity"].get("buttons").is_none());

        assert_eq!(parse_status_display_type("app"), 0);
        assert_eq!(parse_status_display_type("artist"), 1);
        assert_eq!(parse_status_display_type("title"), 2);
    }
}
