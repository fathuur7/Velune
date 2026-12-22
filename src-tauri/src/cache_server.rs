use crate::db::{CachedAudioRow, Database};
use crate::models::{ResolvedStreamInfo, ResolvedVideoInfo, Track};
use crate::stream_resolver::{StreamResolver, UpstreamStream};
use axum::body::Body;
use axum::extract::{Path as AxumPath, Query, State};
use axum::http::{header, HeaderMap, HeaderValue, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::Router;
use chrono::Utc;
use futures_util::StreamExt;
use serde::Deserialize;
use std::collections::HashSet;
use std::io::SeekFrom;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tokio::fs::File;
use tokio::io::{AsyncReadExt, AsyncSeekExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::Mutex;
use tower_http::cors::{AllowOrigin, CorsLayer};
use tracing::{info, warn};
use uuid::Uuid;

const YOUTUBE_RANGE_CHUNK_BYTES: u64 = 2 * 1024 * 1024; // 2 MB audio chunk avoids YouTube CDN open-range throttling
const YOUTUBE_VIDEO_RANGE_CHUNK_BYTES: u64 = 6 * 1024 * 1024; // 6 MB chunk for <=720p video
const YOUTUBE_VIDEO_HD_RANGE_CHUNK_BYTES: u64 = 8 * 1024 * 1024; // 8 MB chunk for 1080p video (~16-24s per request)
const DEFAULT_MEDIA_UA: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";

#[derive(Clone)]
pub struct MediaServerState {
    pub http: reqwest::Client,
    pub db: Database,
    pub resolver: StreamResolver,
    pub cache_dir: PathBuf,
    pub session_token: String,
    pub in_flight_downloads: Arc<Mutex<HashSet<String>>>,
}

#[derive(Deserialize)]
struct StreamAuthQuery {
    token: Option<String>,
    max_height: Option<u32>,
}

#[derive(Deserialize)]
struct ImageProxyQuery {
    url: String,
    token: Option<String>,
}

pub fn generate_session_token() -> String {
    format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple())
}

pub fn constant_time_eq(a: &str, b: &str) -> bool {
    let ab = a.as_bytes();
    let bb = b.as_bytes();
    if ab.len() != bb.len() {
        return false;
    }
    let mut diff: u8 = 0;
    for (x, y) in ab.iter().zip(bb.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

/// Removes leftover `.part` files left behind if the app was force-terminated mid-download.
pub fn cleanup_orphan_part_files(cache_dir: &Path) -> usize {
    let Ok(entries) = std::fs::read_dir(cache_dir) else {
        return 0;
    };
    let mut removed = 0usize;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_file() {
            if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
                if ext.eq_ignore_ascii_case("part") && std::fs::remove_file(&path).is_ok() {
                    removed += 1;
                }
            }
        }
    }
    if removed > 0 {
        info!("Cleaned up {removed} orphaned partial cache file(s) in {}", cache_dir.display());
    }
    removed
}

fn allowed_cors_origins() -> Vec<HeaderValue> {
    #[cfg(debug_assertions)]
    const ORIGINS: &[&str] = &[
        "http://tauri.localhost",
        "https://tauri.localhost",
        "tauri://localhost",
        "http://localhost:1420",
        "http://127.0.0.1:1420",
    ];
    #[cfg(not(debug_assertions))]
    const ORIGINS: &[&str] = &[
        "http://tauri.localhost",
        "https://tauri.localhost",
        "tauri://localhost",
    ];
    ORIGINS
        .iter()
        .filter_map(|origin| HeaderValue::from_str(origin).ok())
        .collect()
}

pub async fn start_media_server(state: MediaServerState) -> Result<u16, std::io::Error> {
    std::fs::create_dir_all(&state.cache_dir)?;
    cleanup_orphan_part_files(&state.cache_dir);

    let cors = CorsLayer::new()
        .allow_origin(AllowOrigin::list(allowed_cors_origins()))
        .allow_methods([Method::GET, Method::HEAD, Method::OPTIONS])
        .allow_headers([header::RANGE, header::ACCEPT, header::CONTENT_TYPE])
        .expose_headers([
            header::CONTENT_LENGTH,
            header::CONTENT_RANGE,
            header::ACCEPT_RANGES,
            header::CONTENT_TYPE,
        ]);

    let app = Router::new()
        .route("/stream/{video_id}", get(handle_stream))
        .route("/video/{video_id}", get(handle_video_stream))
        .route("/image", get(handle_image_proxy))
        .with_state(state)
        .layer(cors);

    let listener = TcpListener::bind("127.0.0.1:0").await?;
    let port = listener.local_addr()?.port();
    info!("Velune local media/cache HTTP server listening on http://127.0.0.1:{port} (token-protected)");

    tokio::spawn(async move {
        if let Err(err) = axum::serve(listener, app).await {
            warn!("Local media server exited: {err}");
        }
    });

    Ok(port)
}

pub async fn prepare_track_stream(
    state: &MediaServerState,
    port: u16,
    track: &Track,
) -> Result<ResolvedStreamInfo, String> {
    let _ = state.db.upsert_track(track);
    let local_url = format!(
        "http://127.0.0.1:{port}/stream/{}?token={}",
        track.video_id, state.session_token
    );

    // 1. Check local disk cache first for instant offline playback
    if let Ok(Some(cached)) = state.db.get_cached_audio(&track.video_id) {
        let file_path = Path::new(&cached.file_path);
        if file_path.is_file() && cached.size_bytes > 0 {
            let _ = state.db.touch_cached_audio(&track.video_id);
            return Ok(ResolvedStreamInfo {
                video_id: track.video_id.clone(),
                stream_url: local_url,
                mime_type: cached.mime_type,
                bitrate_kbps: cached.bitrate_kbps,
                loudness_db: cached.loudness_db,
                duration_seconds: track.duration_seconds,
                source: "cache".to_string(),
                is_cached: true,
                is_pinned: cached.is_pinned,
            });
        } else {
            let _ = state.db.remove_cached_audio(&track.video_id);
        }
    }

    // 2. Resolve upstream URL (InnerTube direct -> yt-dlp fallback)
    let upstream = state
        .resolver
        .resolve_upstream(&track.video_id, false)
        .await
        .map_err(|e| e.to_string())?;

    // 3. Trigger non-blocking background caching if enabled in settings
    if let Ok(settings) = state.db.load_settings() {
        if settings.auto_cache {
            spawn_cache_download(
                state.clone(),
                track.video_id.clone(),
                upstream.clone(),
                false,
                settings.max_cache_mb,
            );
        }
    }

    Ok(ResolvedStreamInfo {
        video_id: track.video_id.clone(),
        stream_url: local_url,
        mime_type: upstream.mime_type,
        bitrate_kbps: upstream.bitrate_kbps,
        loudness_db: upstream.loudness_db,
        duration_seconds: upstream.duration_seconds.or(track.duration_seconds),
        source: upstream.source,
        is_cached: false,
        is_pinned: false,
    })
}

pub async fn prepare_track_video(
    state: &MediaServerState,
    port: u16,
    track: &Track,
    max_height: u32,
) -> Result<ResolvedVideoInfo, String> {
    let (upstream, is_counterpart) = state
        .resolver
        .resolve_video_for_track(track, max_height)
        .await
        .map_err(|e| e.to_string())?;

    let local_url = format!(
        "http://127.0.0.1:{port}/video/{}?token={}&max_height={max_height}",
        upstream.video_id, state.session_token
    );

    Ok(ResolvedVideoInfo {
        video_id: upstream.video_id,
        track_video_id: track.video_id.clone(),
        stream_url: local_url,
        mime_type: upstream.mime_type,
        width: upstream.width,
        height: upstream.height,
        fps: upstream.fps,
        bitrate_kbps: upstream.bitrate_kbps,
        duration_seconds: upstream.duration_seconds,
        source: upstream.source,
        is_counterpart,
    })
}

pub async fn download_and_pin_track(
    state: &MediaServerState,
    track: &Track,
) -> Result<CachedAudioRow, String> {
    let _ = state.db.upsert_track(track);

    if let Ok(Some(mut existing)) = state.db.get_cached_audio(&track.video_id) {
        if Path::new(&existing.file_path).is_file() && existing.size_bytes > 0 {
            let _ = state.db.set_cached_pinned(&track.video_id, true);
            existing.is_pinned = true;
            return Ok(existing);
        }
    }

    let upstream = state
        .resolver
        .resolve_upstream(&track.video_id, false)
        .await
        .map_err(|e| e.to_string())?;

    let max_mb = state
        .db
        .load_settings()
        .map(|s| s.max_cache_mb)
        .unwrap_or(1024);

    download_to_cache_sync(state, &track.video_id, &upstream, true, max_mb).await
}

fn spawn_cache_download(
    state: MediaServerState,
    video_id: String,
    upstream: UpstreamStream,
    pinned: bool,
    max_cache_mb: u64,
) {
    tokio::spawn(async move {
        if let Err(err) =
            download_to_cache_sync(&state, &video_id, &upstream, pinned, max_cache_mb).await
        {
            warn!("Background cache download failed for {video_id}: {err}");
        }
    });
}

async fn download_to_cache_sync(
    state: &MediaServerState,
    video_id: &str,
    upstream: &UpstreamStream,
    pinned: bool,
    max_cache_mb: u64,
) -> Result<CachedAudioRow, String> {
    {
        let mut inflight = state.in_flight_downloads.lock().await;
        if !inflight.insert(video_id.to_string()) {
            return Err("download already in progress".to_string());
        }
    }

    let result = do_download(state, video_id, upstream, pinned, max_cache_mb).await;

    state.in_flight_downloads.lock().await.remove(video_id);
    result
}

async fn do_download(
    state: &MediaServerState,
    video_id: &str,
    upstream: &UpstreamStream,
    pinned: bool,
    max_cache_mb: u64,
) -> Result<CachedAudioRow, String> {
    let safe_id: String = video_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    if safe_id.is_empty() {
        return Err("invalid video_id".to_string());
    }

    let ext = mime_to_ext(&upstream.mime_type);
    let final_path = state.cache_dir.join(format!("{safe_id}.{ext}"));
    let part_path = state.cache_dir.join(format!("{safe_id}.{ext}.part"));

    let mut file = File::create(&part_path)
        .await
        .map_err(|e| format!("create cache file failed: {e}"))?;

    // Download in bounded 2 MB Range chunks so googlevideo.com serves full unthrottled speed
    // instead of throttling open-ended GET downloads down to ~100 KB/s.
    let download_result: Result<u64, String> = async {
        let mut offset: u64 = 0;
        let mut total_expected: Option<u64> = None;
        let mut written: u64 = 0;

        loop {
            let end = match total_expected {
                Some(total) => offset
                    .saturating_add(YOUTUBE_RANGE_CHUNK_BYTES - 1)
                    .min(total.saturating_sub(1)),
                None => offset.saturating_add(YOUTUBE_RANGE_CHUNK_BYTES - 1),
            };
            let range_val = format!("bytes={offset}-{end}");

            let resp = send_media_request(&state.http, &upstream.url, &upstream.headers, Some(&range_val))
                .await
                .map_err(|e| format!("upstream download failed: {e}"))?;

            let status = resp.status();
            if !status.is_success() && status != StatusCode::PARTIAL_CONTENT {
                return Err(format!("upstream HTTP {}", status.as_u16()));
            }

            if let Some(cr) = resp
                .headers()
                .get(header::CONTENT_RANGE)
                .and_then(|v| v.to_str().ok())
            {
                if let Some((_, _, total)) = parse_content_range(cr) {
                    total_expected = Some(total);
                }
            }

            let mut stream = resp.bytes_stream();
            let mut chunk_written: u64 = 0;
            while let Some(chunk) = stream.next().await {
                let bytes = chunk.map_err(|e| format!("stream chunk error: {e}"))?;
                file.write_all(&bytes)
                    .await
                    .map_err(|e| format!("write cache file failed: {e}"))?;
                chunk_written += bytes.len() as u64;
            }

            written += chunk_written;
            offset += chunk_written;

            if status == StatusCode::OK || chunk_written == 0 {
                break;
            }
            if let Some(total) = total_expected {
                if offset >= total {
                    break;
                }
            } else if chunk_written < YOUTUBE_RANGE_CHUNK_BYTES {
                break;
            }
        }

        file.flush()
            .await
            .map_err(|e| format!("flush cache file failed: {e}"))?;
        Ok(written)
    }
    .await;

    // Close the file handle before removing or renaming on Windows (avoids ERROR_SHARING_VIOLATION)
    drop(file);

    let written = match download_result {
        Ok(n) if n > 0 => n,
        Ok(_) => {
            let _ = tokio::fs::remove_file(&part_path).await;
            return Err("downloaded empty audio file".to_string());
        }
        Err(err) => {
            let _ = tokio::fs::remove_file(&part_path).await;
            return Err(err);
        }
    };

    // Normalize YouTube DASH fMP4 `moov` header durations in-place (exact byte length preserved)
    // so Apple AVFoundation on macOS Catalina does not double song duration with a silent 2nd half.
    if ext == "m4a" || ext == "mp4" {
        let _ = patch_local_fmp4_file_in_place(&part_path).await;
    }

    tokio::fs::rename(&part_path, &final_path)
        .await
        .map_err(|e| format!("finalize cache file failed: {e}"))?;

    let row = CachedAudioRow {
        video_id: video_id.to_string(),
        file_path: final_path.display().to_string(),
        mime_type: upstream.mime_type.clone(),
        size_bytes: written,
        bitrate_kbps: upstream.bitrate_kbps,
        loudness_db: upstream.loudness_db,
        is_pinned: pinned,
        last_accessed: Utc::now().timestamp(),
    };
    state
        .db
        .upsert_cached_audio(&row)
        .map_err(|e| e.to_string())?;

    let max_bytes = max_cache_mb.max(64) * 1024 * 1024;
    if let Ok(evicted) = state.db.evict_lru_unpinned(max_bytes) {
        for p in evicted {
            let _ = tokio::fs::remove_file(&p).await;
        }
    }

    Ok(row)
}

fn verify_token(provided: Option<&str>, expected: &str) -> bool {
    match provided {
        Some(tok) => constant_time_eq(tok, expected),
        None => false,
    }
}

async fn handle_stream(
    State(state): State<MediaServerState>,
    AxumPath(video_id): AxumPath<String>,
    Query(auth): Query<StreamAuthQuery>,
    headers: HeaderMap,
) -> Response {
    if !verify_token(auth.token.as_deref(), &state.session_token) {
        return (StatusCode::UNAUTHORIZED, "Invalid or missing session token").into_response();
    }

    let range_header = headers
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());

    // 1. Serve from local disk cache when available
    if let Ok(Some(cached)) = state.db.get_cached_audio(&video_id) {
        let path = PathBuf::from(&cached.file_path);
        if path.is_file() {
            let _ = state.db.touch_cached_audio(&video_id);
            return serve_local_file(&path, &cached.mime_type, range_header.as_deref()).await;
        }
    }

    // 2. Otherwise stream through from upstream CDN with bounded Range chunks
    let upstream = match state.resolver.resolve_upstream(&video_id, false).await {
        Ok(u) => u,
        Err(err) => {
            warn!("Audio proxy resolve failed for {video_id}: {err}");
            return (StatusCode::BAD_GATEWAY, format!("Stream resolve error: {err}"))
                .into_response();
        }
    };

    let mut effective_mime = upstream.mime_type.clone();
    let is_mp4 = effective_mime.to_ascii_lowercase().contains("mp4");
    let (effective_range, drop_prefix) =
        compute_upstream_range_for_fmp4(range_header.as_deref(), YOUTUBE_VIDEO_RANGE_CHUNK_BYTES, is_mp4);

    let resp = match send_media_request(&state.http, &upstream.url, &upstream.headers, effective_range.as_deref()).await {
        Ok(r) if r.status().is_success() || r.status() == StatusCode::PARTIAL_CONTENT => r,
        first_err => {
            warn!("Audio proxy first attempt failed for {video_id}: {:?}; refreshing URL", first_err.as_ref().map(|r| r.status()));
            let Ok(fresh) = state.resolver.resolve_upstream(&video_id, true).await else {
                return (StatusCode::BAD_GATEWAY, "Failed refreshing audio stream").into_response();
            };
            effective_mime = fresh.mime_type.clone();
            match send_media_request(&state.http, &fresh.url, &fresh.headers, effective_range.as_deref()).await {
                Ok(r2) => {
                    if !r2.status().is_success() && r2.status() != StatusCode::PARTIAL_CONTENT {
                        warn!("Audio proxy retry returned HTTP {} for {video_id}", r2.status().as_u16());
                    }
                    r2
                }
                Err(e) => {
                    warn!("Audio proxy retry failed for {video_id}: {e}");
                    return (StatusCode::BAD_GATEWAY, format!("Upstream error: {e}"))
                        .into_response();
                }
            }
        }
    };

    let should_patch = effective_mime.to_ascii_lowercase().contains("mp4")
        && should_patch_fmp4_range(range_header.as_deref());
    proxy_upstream_media_response(resp, &effective_mime, "audio/webm", drop_prefix, should_patch).await
}

async fn handle_video_stream(
    State(state): State<MediaServerState>,
    AxumPath(video_id): AxumPath<String>,
    Query(auth): Query<StreamAuthQuery>,
    headers: HeaderMap,
) -> Response {
    if !verify_token(auth.token.as_deref(), &state.session_token) {
        return (StatusCode::UNAUTHORIZED, "Invalid or missing session token").into_response();
    }

    let range_header = headers
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());

    let max_height = auth.max_height.unwrap_or(720).clamp(360, 1080);

    let upstream = match state
        .resolver
        .resolve_video_by_id(&video_id, max_height, false)
        .await
    {
        Ok(u) => u,
        Err(err) => {
            warn!("Video proxy resolve failed for {video_id} ({max_height}p): {err}");
            return (StatusCode::BAD_GATEWAY, format!("Video resolve error: {err}"))
                .into_response();
        }
    };

    let chunk_cap = if max_height >= 1080 {
        YOUTUBE_VIDEO_HD_RANGE_CHUNK_BYTES
    } else {
        YOUTUBE_VIDEO_RANGE_CHUNK_BYTES
    };
    let mut effective_mime = upstream.mime_type.clone();
    let is_mp4 = effective_mime.to_ascii_lowercase().contains("mp4");
    let (effective_range, drop_prefix) =
        compute_upstream_range_for_fmp4(range_header.as_deref(), chunk_cap, is_mp4);

    let resp = match send_media_request(&state.http, &upstream.url, &upstream.headers, effective_range.as_deref()).await {
        Ok(r) if r.status().is_success() || r.status() == StatusCode::PARTIAL_CONTENT => r,
        first_err => {
            warn!("Video proxy first attempt failed for {video_id}: {:?}; refreshing URL", first_err.as_ref().map(|r| r.status()));
            let Ok(fresh) = state.resolver.resolve_video_by_id(&video_id, max_height, true).await else {
                return (StatusCode::BAD_GATEWAY, "Failed refreshing video stream").into_response();
            };
            effective_mime = fresh.mime_type.clone();
            match send_media_request(&state.http, &fresh.url, &fresh.headers, effective_range.as_deref()).await {
                Ok(r2) => {
                    if !r2.status().is_success() && r2.status() != StatusCode::PARTIAL_CONTENT {
                        warn!("Video proxy retry returned HTTP {} for {video_id}", r2.status().as_u16());
                    }
                    r2
                }
                Err(e) => {
                    warn!("Video proxy retry failed for {video_id}: {e}");
                    return (StatusCode::BAD_GATEWAY, format!("Upstream video error: {e}"))
                        .into_response();
                }
            }
        }
    };

    let should_patch = effective_mime.to_ascii_lowercase().contains("mp4")
        && should_patch_fmp4_range(range_header.as_deref());
    proxy_upstream_media_response(resp, &effective_mime, "video/mp4", drop_prefix, should_patch).await
}

async fn proxy_upstream_media_response(
    resp: reqwest::Response,
    upstream_mime: &str,
    default_mime: &'static str,
    drop_prefix: usize,
    should_patch_fmp4: bool,
) -> Response {
    let status = resp.status();
    let content_type = resp
        .headers()
        .get(header::CONTENT_TYPE)
        .cloned()
        .unwrap_or_else(|| {
            HeaderValue::from_str(upstream_mime)
                .unwrap_or_else(|_| HeaderValue::from_static(default_mime))
        });

    let orig_cl = resp
        .headers()
        .get(header::CONTENT_LENGTH)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.parse::<u64>().ok());
    let orig_cr = resp
        .headers()
        .get(header::CONTENT_RANGE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());

    if !should_patch_fmp4 || (!status.is_success() && status != StatusCode::PARTIAL_CONTENT) {
        let mut builder = Response::builder()
            .status(status)
            .header(header::CONTENT_TYPE, content_type)
            .header(header::ACCEPT_RANGES, "bytes");
        if let Some(cl) = orig_cl {
            builder = builder.header(header::CONTENT_LENGTH, cl.to_string());
        }
        if let Some(cr) = orig_cr {
            builder = builder.header(header::CONTENT_RANGE, cr);
        }
        return builder
            .body(Body::from_stream(resp.bytes_stream()))
            .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
    }

    // Buffer only the tiny fMP4 header prefix (typically ~723 bytes on YouTube itag 140),
    // patch `moov` durations in-place without changing byte length, then stream the rest.
    const MAX_PREFIX_BUF: usize = 64 * 1024;
    let mut upstream_stream = resp.bytes_stream();
    let mut prefix: Vec<u8> = Vec::with_capacity(4096);
    while prefix.len() < MAX_PREFIX_BUF {
        match scan_and_patch_fmp4_moov(&mut prefix) {
            MoovPatchStatus::NotMp4 | MoovPatchStatus::Done { .. } => break,
            MoovPatchStatus::NeedMoreBytes(_) => match upstream_stream.next().await {
                Some(Ok(chunk)) => prefix.extend_from_slice(&chunk),
                Some(Err(err)) => {
                    warn!("Upstream fMP4 prefix read failed: {err}");
                    return StatusCode::BAD_GATEWAY.into_response();
                }
                None => {
                    let _ = scan_and_patch_fmp4_moov(&mut prefix);
                    break;
                }
            },
        }
    }

    // When the upstream Range was shifted back to byte 0 (`drop_prefix > 0`), ensure we
    // consume at least `drop_prefix` bytes even if `moov` ended earlier in a small chunk.
    while drop_prefix > 0 && prefix.len() < drop_prefix && prefix.len() < MAX_PREFIX_BUF {
        match upstream_stream.next().await {
            Some(Ok(chunk)) => prefix.extend_from_slice(&chunk),
            Some(Err(err)) => {
                warn!("Upstream fMP4 drop_prefix drain failed: {err}");
                return StatusCode::BAD_GATEWAY.into_response();
            }
            None => break,
        }
    }

    let trimmed_prefix = if drop_prefix > 0 {
        if drop_prefix < prefix.len() {
            prefix.split_off(drop_prefix)
        } else {
            Vec::new()
        }
    } else {
        prefix
    };

    let mut builder = Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, content_type)
        .header(header::ACCEPT_RANGES, "bytes");

    if drop_prefix > 0 {
        let drop_u64 = drop_prefix as u64;
        if let Some(ref cr_str) = orig_cr {
            if let Some((orig_start, orig_end, total)) = parse_content_range(cr_str) {
                let adj_start = orig_start.saturating_add(drop_u64).min(orig_end);
                let adj_len = orig_end.saturating_sub(adj_start) + 1;
                builder = builder
                    .header(header::CONTENT_LENGTH, adj_len.to_string())
                    .header(
                        header::CONTENT_RANGE,
                        format!("bytes {adj_start}-{orig_end}/{total}"),
                    );
            }
        } else if let Some(cl) = orig_cl {
            let adj_len = cl.saturating_sub(drop_u64);
            builder = builder.header(header::CONTENT_LENGTH, adj_len.to_string());
        }
    } else {
        if let Some(cl) = orig_cl {
            builder = builder.header(header::CONTENT_LENGTH, cl.to_string());
        }
        if let Some(cr) = orig_cr {
            builder = builder.header(header::CONTENT_RANGE, cr);
        }
    }

    let head = futures_util::stream::once(async move {
        Ok::<bytes::Bytes, reqwest::Error>(bytes::Bytes::from(trimmed_prefix))
    });
    let combined = head.chain(upstream_stream);
    builder
        .body(Body::from_stream(combined))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

async fn serve_local_file(path: &Path, mime_type: &str, range_header: Option<&str>) -> Response {
    let Ok(mut file) = File::open(path).await else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let Ok(meta) = file.metadata().await else {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    };
    let total_size = meta.len();
    if total_size == 0 {
        return StatusCode::NOT_FOUND.into_response();
    }

    // Read and patch fMP4 `moov` header on-the-fly for existing cached `.m4a` files
    // whenever the requested byte window overlaps the file's header region (< 64 KB).
    let is_mp4 = mime_type.to_ascii_lowercase().contains("mp4");
    let (start, end, is_partial) = if let Some(rng) = range_header {
        if let Some((s, e)) = parse_byte_range(rng, total_size) {
            (s, e, true)
        } else {
            return Response::builder()
                .status(StatusCode::RANGE_NOT_SATISFIABLE)
                .header(header::CONTENT_RANGE, format!("bytes */{total_size}"))
                .body(Body::empty())
                .unwrap_or_else(|_| StatusCode::RANGE_NOT_SATISFIABLE.into_response());
        }
    } else {
        (0, total_size - 1, false)
    };

    let chunk_len = end - start + 1;
    let mut patched_head: Option<Vec<u8>> = None;
    let mut tail_seek = start;
    let mut tail_len = chunk_len;

    if is_mp4 && start < 65536 && end >= 8 {
        let head_cap = (total_size as usize).min(64 * 1024);
        let mut head_buf = vec![0u8; head_cap];
        let mut read_total = 0usize;
        while read_total < head_cap {
            match file.read(&mut head_buf[read_total..]).await {
                Ok(0) => break,
                Ok(n) => read_total += n,
                Err(_) => break,
            }
        }
        head_buf.truncate(read_total);
        if let MoovPatchStatus::Done { patched: true, .. } =
            scan_and_patch_fmp4_moov(&mut head_buf)
        {
            let s_usize = start as usize;
            let e_excl = ((end + 1) as usize).min(head_buf.len());
            if s_usize < e_excl {
                let slice = head_buf[s_usize..e_excl].to_vec();
                let served = slice.len() as u64;
                patched_head = Some(slice);
                tail_seek = start + served;
                tail_len = chunk_len.saturating_sub(served);
            }
        }
    }

    let mut builder = Response::builder()
        .status(if is_partial {
            StatusCode::PARTIAL_CONTENT
        } else {
            StatusCode::OK
        })
        .header(header::CONTENT_TYPE, mime_type)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CONTENT_LENGTH, chunk_len.to_string());
    if is_partial {
        builder = builder.header(
            header::CONTENT_RANGE,
            format!("bytes {start}-{end}/{total_size}"),
        );
    }

    if let Some(head_bytes) = patched_head {
        if tail_len == 0 {
            return builder
                .body(Body::from(head_bytes))
                .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
        }
        if file.seek(SeekFrom::Start(tail_seek)).await.is_err() {
            return StatusCode::INTERNAL_SERVER_ERROR.into_response();
        }
        let head_stream = futures_util::stream::once(async move {
            Ok::<bytes::Bytes, std::io::Error>(bytes::Bytes::from(head_bytes))
        });
        let tail_stream = tokio_util_reader_stream(file.take(tail_len));
        return builder
            .body(Body::from_stream(head_stream.chain(tail_stream)))
            .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
    }

    if file.seek(SeekFrom::Start(start)).await.is_err() {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }
    let stream = tokio_util_reader_stream(file.take(chunk_len));
    builder
        .body(Body::from_stream(stream))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

fn tokio_util_reader_stream<R: tokio::io::AsyncRead + Unpin + Send + 'static>(
    reader: R,
) -> impl futures_util::Stream<Item = Result<bytes::Bytes, std::io::Error>> + Send {
    futures_util::stream::unfold(reader, |mut r| async move {
        let mut buf = vec![0u8; 64 * 1024];
        match r.read(&mut buf).await {
            Ok(0) => None,
            Ok(n) => {
                buf.truncate(n);
                Some((Ok(bytes::Bytes::from(buf)), r))
            }
            Err(e) => Some((Err(e), r)),
        }
    })
}

pub fn parse_byte_range(header_val: &str, total_size: u64) -> Option<(u64, u64)> {
    let spec = header_val.strip_prefix("bytes=")?.split(',').next()?.trim();
    let (start_s, end_s) = spec.split_once('-')?;

    if start_s.is_empty() {
        let suffix: u64 = end_s.parse().ok()?;
        if suffix == 0 {
            return None;
        }
        let start = total_size.saturating_sub(suffix);
        return Some((start, total_size - 1));
    }

    let start: u64 = start_s.parse().ok()?;
    if start >= total_size {
        return None;
    }
    let end = if end_s.is_empty() {
        total_size - 1
    } else {
        end_s.parse::<u64>().ok()?.min(total_size - 1)
    };
    if end < start {
        return None;
    }
    Some((start, end))
}

async fn handle_image_proxy(
    State(state): State<MediaServerState>,
    Query(q): Query<ImageProxyQuery>,
) -> Response {
    if !verify_token(q.token.as_deref(), &state.session_token) {
        return (StatusCode::UNAUTHORIZED, "Invalid or missing session token").into_response();
    }

    // Restrict strictly to YouTube / Google album art, account avatars, and Cover Art Archive
    let allowed = [
        "https://lh3.googleusercontent.com/",
        "https://yt3.googleusercontent.com/",
        "https://i.ytimg.com/",
        "https://yt3.ggpht.com/",
        "https://music.youtube.com/",
        "https://coverartarchive.org/",
    ];
    if !allowed.iter().any(|prefix| q.url.starts_with(prefix)) {
        return (StatusCode::FORBIDDEN, "Image host not permitted").into_response();
    }

    let Ok(resp) = state.http.get(&q.url).send().await else {
        return StatusCode::BAD_GATEWAY.into_response();
    };
    if !resp.status().is_success() {
        return StatusCode::BAD_GATEWAY.into_response();
    }
    let content_type = resp
        .headers()
        .get(header::CONTENT_TYPE)
        .cloned()
        .unwrap_or_else(|| HeaderValue::from_static("image/jpeg"));

    let Ok(bytes) = resp.bytes().await else {
        return StatusCode::BAD_GATEWAY.into_response();
    };

    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, content_type)
        .header(header::CACHE_CONTROL, "public, max-age=86400")
        .body(Body::from(bytes))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

fn mime_to_ext(mime: &str) -> &'static str {
    if mime.contains("mp4") || mime.contains("m4a") {
        "m4a"
    } else if mime.contains("mpeg") {
        "mp3"
    } else if mime.contains("ogg") {
        "ogg"
    } else {
        "webm"
    }
}

async fn send_media_request(
    http: &reqwest::Client,
    url: &str,
    headers: &std::collections::HashMap<String, String>,
    range: Option<&str>,
) -> Result<reqwest::Response, reqwest::Error> {
    let mut req = http.get(url);
    let mut has_ua = false;
    for (k, v) in headers {
        if k.eq_ignore_ascii_case("user-agent") {
            has_ua = true;
        }
        req = req.header(k.as_str(), v.as_str());
    }
    if !has_ua {
        req = req.header(header::USER_AGENT, DEFAULT_MEDIA_UA);
    }
    if let Some(rng) = range {
        req = req.header(header::RANGE, rng);
    }
    req.send().await
}

/// Bounds open-ended or huge `Range: bytes=start-` requests into fixed `chunk_bytes` windows
/// so YouTube's `googlevideo.com` CDN serves unthrottled 206 chunks.
pub fn bound_upstream_range(range_header: &str, chunk_bytes: u64) -> String {
    let max_span = chunk_bytes.max(64 * 1024);
    let Some(spec) = range_header.strip_prefix("bytes=") else {
        return range_header.to_string();
    };
    let first = spec.split(',').next().unwrap_or("").trim();
    let Some((start_s, end_s)) = first.split_once('-') else {
        return range_header.to_string();
    };
    if start_s.is_empty() {
        // Suffix range like bytes=-500
        return range_header.to_string();
    }
    let Ok(start) = start_s.parse::<u64>() else {
        return range_header.to_string();
    };
    let capped_end = if end_s.is_empty() {
        start.saturating_add(max_span - 1)
    } else if let Ok(end) = end_s.parse::<u64>() {
        if end < start {
            return range_header.to_string();
        }
        end.min(start.saturating_add(max_span - 1))
    } else {
        return range_header.to_string();
    };
    format!("bytes={start}-{capped_end}")
}

/// Parses `Content-Range: bytes start-end/total` into `(start, end, total)`.
pub fn parse_content_range(header_val: &str) -> Option<(u64, u64, u64)> {
    let rest = header_val.strip_prefix("bytes ")?.trim();
    let (range_part, total_part) = rest.split_once('/')?;
    let (start_s, end_s) = range_part.split_once('-')?;
    let start = start_s.parse::<u64>().ok()?;
    let end = end_s.parse::<u64>().ok()?;
    let total = total_part.parse::<u64>().ok()?;
    Some((start, end, total))
}

/// Outcome of scanning an MP4 stream prefix for YouTube's non-standard fMP4 `moov` durations.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MoovPatchStatus {
    /// Not an ISO BMFF / MP4 stream (e.g. WebM/Opus).
    NotMp4,
    /// Valid MP4 header seen, but the full `moov` box is not buffered yet.
    NeedMoreBytes(usize),
    /// `moov` box was inspected (and patched in-place if fragmented with empty `stbl`).
    Done { patched: bool, moov_end: usize },
}

fn read_mp4_box_header(buf: &[u8], pos: usize) -> Option<(usize, usize, [u8; 4])> {
    if pos + 8 > buf.len() {
        return None;
    }
    let raw_sz = u32::from_be_bytes([buf[pos], buf[pos + 1], buf[pos + 2], buf[pos + 3]]) as u64;
    let typ = [buf[pos + 4], buf[pos + 5], buf[pos + 6], buf[pos + 7]];
    if raw_sz == 1 {
        if pos + 16 > buf.len() {
            return None;
        }
        let ext_sz = u64::from_be_bytes([
            buf[pos + 8],
            buf[pos + 9],
            buf[pos + 10],
            buf[pos + 11],
            buf[pos + 12],
            buf[pos + 13],
            buf[pos + 14],
            buf[pos + 15],
        ]);
        if ext_sz < 16 {
            return None;
        }
        Some((usize::try_from(ext_sz).ok()?, 16, typ))
    } else if raw_sz >= 8 {
        Some((raw_sz as usize, 8, typ))
    } else {
        None
    }
}

fn trak_has_empty_sample_table(trak_body: &[u8]) -> bool {
    let mut pos = 0;
    while let Some((sz, hdr, typ)) = read_mp4_box_header(trak_body, pos) {
        if pos + sz > trak_body.len() {
            break;
        }
        if &typ == b"mdia" {
            let mdia = &trak_body[pos + hdr..pos + sz];
            let mut mpos = 0;
            while let Some((msz, mhdr, mtyp)) = read_mp4_box_header(mdia, mpos) {
                if mpos + msz > mdia.len() {
                    break;
                }
                if &mtyp == b"minf" {
                    let minf = &mdia[mpos + mhdr..mpos + msz];
                    let mut ipos = 0;
                    while let Some((isz, ihdr, ityp)) = read_mp4_box_header(minf, ipos) {
                        if ipos + isz > minf.len() {
                            break;
                        }
                        if &ityp == b"stbl" {
                            let stbl = &minf[ipos + ihdr..ipos + isz];
                            let mut spos = 0;
                            let mut saw_stsz = false;
                            let mut empty_stsz = false;
                            let mut saw_stts = false;
                            let mut empty_stts = false;
                            while let Some((ssz, shdr, styp)) = read_mp4_box_header(stbl, spos) {
                                if spos + ssz > stbl.len() {
                                    break;
                                }
                                let body = &stbl[spos + shdr..spos + ssz];
                                if &styp == b"stsz" && body.len() >= 12 {
                                    saw_stsz = true;
                                    let count = u32::from_be_bytes([
                                        body[8], body[9], body[10], body[11],
                                    ]);
                                    empty_stsz = count == 0;
                                } else if &styp == b"stts" && body.len() >= 8 {
                                    saw_stts = true;
                                    let entries = u32::from_be_bytes([
                                        body[4], body[5], body[6], body[7],
                                    ]);
                                    empty_stts = entries == 0;
                                }
                                spos += ssz;
                            }
                            return (saw_stsz && empty_stsz) || (!saw_stsz && saw_stts && empty_stts);
                        }
                        ipos += isz;
                    }
                }
                mpos += msz;
            }
        }
        pos += sz;
    }
    false
}

fn zero_fullbox_duration(body: &mut [u8], v0_off: usize, v1_off: usize) -> bool {
    if body.is_empty() {
        return false;
    }
    let version = body[0];
    if version == 0 && body.len() >= v0_off + 4 {
        let slice = &mut body[v0_off..v0_off + 4];
        if slice.iter().any(|&b| b != 0) {
            slice.fill(0);
            return true;
        }
    } else if version == 1 && body.len() >= v1_off + 8 {
        let slice = &mut body[v1_off..v1_off + 8];
        if slice.iter().any(|&b| b != 0) {
            slice.fill(0);
            return true;
        }
    }
    false
}

/// Fixes YouTube DASH fragmented MP4 (`itag 140` AAC / `itag 13x` H.264) streams in-place.
///
/// YouTube writes the full song duration into `moov -> mvhd/tkhd/mdhd` even though `stbl`
/// contains zero samples and all media lives in `moof`/`mdat` fragments (`mvex` present).
/// Apple AVFoundation on macOS Catalina (10.15) adds `moov` duration + `moof` fragment
/// duration, making tracks report 2.0x length with the second half completely silent.
/// Zeroing `mvhd`/`tkhd`/`mdhd` durations per ISO/IEC 14496-12 preserves exact byte length
/// and restores exact track duration without touching progressive non-fragmented MP4 files.
pub fn scan_and_patch_fmp4_moov(buf: &mut [u8]) -> MoovPatchStatus {
    if buf.len() < 8 {
        return MoovPatchStatus::NeedMoreBytes(8);
    }
    let Some((first_sz, _, first_typ)) = read_mp4_box_header(buf, 0) else {
        return MoovPatchStatus::NotMp4;
    };
    if &first_typ != b"ftyp" || first_sz > 1024 {
        return MoovPatchStatus::NotMp4;
    }

    let mut pos = 0usize;
    while pos < buf.len() {
        if pos + 8 > buf.len() {
            return MoovPatchStatus::NeedMoreBytes(pos + 8);
        }
        let Some((sz, hdr, typ)) = read_mp4_box_header(buf, pos) else {
            return MoovPatchStatus::NotMp4;
        };
        let box_end = match pos.checked_add(sz) {
            Some(e) => e,
            None => return MoovPatchStatus::NotMp4,
        };

        if &typ == b"moov" {
            if box_end > buf.len() {
                if box_end > 256 * 1024 {
                    return MoovPatchStatus::Done {
                        patched: false,
                        moov_end: buf.len(),
                    };
                }
                return MoovPatchStatus::NeedMoreBytes(box_end);
            }

            let moov_body = &mut buf[pos + hdr..box_end];
            // First pass: confirm this is a fragmented MP4 (`mvex` present, every `trak` has 0 samples in `stbl`)
            let mut has_mvex = false;
            let mut trak_count = 0usize;
            let mut all_traks_empty = true;
            let mut cpos = 0usize;
            while let Some((csz, chdr, ctyp)) = read_mp4_box_header(moov_body, cpos) {
                if cpos + csz > moov_body.len() {
                    break;
                }
                if &ctyp == b"mvex" {
                    has_mvex = true;
                } else if &ctyp == b"trak" {
                    trak_count += 1;
                    if !trak_has_empty_sample_table(&moov_body[cpos + chdr..cpos + csz]) {
                        all_traks_empty = false;
                    }
                }
                cpos += csz;
            }

            if !(has_mvex && trak_count > 0 && all_traks_empty) {
                return MoovPatchStatus::Done {
                    patched: false,
                    moov_end: box_end,
                };
            }

            // Second pass: zero `mvhd`, `tkhd`, `mdhd`, and single-entry `elst` durations in-place
            let mut patched = false;
            let mut p = 0usize;
            while let Some((csz, chdr, ctyp)) = read_mp4_box_header(moov_body, p) {
                if p + csz > moov_body.len() {
                    break;
                }
                let child = &mut moov_body[p + chdr..p + csz];
                if &ctyp == b"mvhd" {
                    patched |= zero_fullbox_duration(child, 16, 24);
                } else if &ctyp == b"trak" {
                    let mut tp = 0usize;
                    while let Some((tsz, thdr, ttyp)) = read_mp4_box_header(child, tp) {
                        if tp + tsz > child.len() {
                            break;
                        }
                        let tchild = &mut child[tp + thdr..tp + tsz];
                        if &ttyp == b"tkhd" {
                            patched |= zero_fullbox_duration(tchild, 20, 28);
                        } else if &ttyp == b"mdia" {
                            let mut mp = 0usize;
                            while let Some((msz, mhdr, mtyp)) = read_mp4_box_header(tchild, mp) {
                                if mp + msz > tchild.len() {
                                    break;
                                }
                                if &mtyp == b"mdhd" {
                                    patched |= zero_fullbox_duration(
                                        &mut tchild[mp + mhdr..mp + msz],
                                        16,
                                        24,
                                    );
                                }
                                mp += msz;
                            }
                        } else if &ttyp == b"edts" {
                            let mut ep = 0usize;
                            while let Some((esz, ehdr, etyp)) = read_mp4_box_header(tchild, ep) {
                                if ep + esz > tchild.len() {
                                    break;
                                }
                                if &etyp == b"elst" {
                                    let ebody = &mut tchild[ep + ehdr..ep + esz];
                                    if ebody.len() >= 8 {
                                        let entries = u32::from_be_bytes([
                                            ebody[4], ebody[5], ebody[6], ebody[7],
                                        ]);
                                        if entries == 1 {
                                            patched |= zero_fullbox_duration(ebody, 8, 8);
                                        }
                                    }
                                }
                                ep += esz;
                            }
                        }
                        tp += tsz;
                    }
                }
                p += csz;
            }

            return MoovPatchStatus::Done {
                patched,
                moov_end: box_end,
            };
        }

        if &typ == b"mdat" || &typ == b"moof" {
            return MoovPatchStatus::Done {
                patched: false,
                moov_end: pos,
            };
        }

        pos = box_end;
    }

    MoovPatchStatus::NeedMoreBytes(pos + 8)
}

async fn patch_local_fmp4_file_in_place(path: &Path) -> Result<bool, std::io::Error> {
    let mut file = tokio::fs::OpenOptions::new()
        .read(true)
        .write(true)
        .open(path)
        .await?;
    let total = file.metadata().await?.len();
    if total < 24 {
        return Ok(false);
    }
    let cap = (total as usize).min(64 * 1024);
    let mut buf = vec![0u8; cap];
    let mut n_read = 0usize;
    while n_read < cap {
        let n = file.read(&mut buf[n_read..]).await?;
        if n == 0 {
            break;
        }
        n_read += n;
    }
    buf.truncate(n_read);

    if let MoovPatchStatus::Done {
        patched: true,
        moov_end,
    } = scan_and_patch_fmp4_moov(&mut buf)
    {
        file.seek(SeekFrom::Start(0)).await?;
        file.write_all(&buf[..moov_end]).await?;
        file.flush().await?;
        return Ok(true);
    }
    Ok(false)
}

fn should_patch_fmp4_range(range_header: Option<&str>) -> bool {
    let Some(hdr) = range_header else {
        return true;
    };
    let Some(spec) = hdr.strip_prefix("bytes=") else {
        return true;
    };
    let first = spec.split(',').next().unwrap_or("").trim();
    let Some((start_s, end_s)) = first.split_once('-') else {
        return false;
    };
    if start_s.is_empty() {
        return false; // Suffix range (`bytes=-500`) never touches `moov`
    }
    let Ok(start) = start_s.parse::<u64>() else {
        return false;
    };
    if start >= 4096 {
        return false;
    }
    // Skip Safari's tiny 2-byte `bytes=0-1` probe (touches only bytes 0..=1 of `ftyp`)
    if let Ok(end) = end_s.parse::<u64>() {
        if end < 8 {
            return false;
        }
    }
    true
}

/// Computes the upstream Range header and how many leading bytes to drop if a client
/// requested a mid-`moov` byte range (`0 < start < 4096`), so the proxy can patch `moov`
/// starting from byte 0 and still return the exact requested byte slice.
pub fn compute_upstream_range_for_fmp4(
    range_header: Option<&str>,
    chunk_bytes: u64,
    is_mp4: bool,
) -> (Option<String>, usize) {
    let Some(rng) = range_header else {
        return (None, 0);
    };
    if is_mp4 {
        if let Some(spec) = rng.strip_prefix("bytes=") {
            let first = spec.split(',').next().unwrap_or("").trim();
            if let Some((start_s, end_s)) = first.split_once('-') {
                if let Ok(start) = start_s.parse::<u64>() {
                    if start > 0 && start < 4096 {
                        let rewritten = if end_s.is_empty() {
                            format!("bytes=0-{}", chunk_bytes.max(64 * 1024) - 1)
                        } else if let Ok(end) = end_s.parse::<u64>() {
                            let capped = end.min(chunk_bytes.max(64 * 1024) - 1);
                            format!("bytes=0-{capped}")
                        } else {
                            bound_upstream_range(rng, chunk_bytes)
                        };
                        return (Some(rewritten), start as usize);
                    }
                }
            }
        }
    }
    (Some(bound_upstream_range(rng, chunk_bytes)), 0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_http_byte_ranges_safely() {
        assert_eq!(parse_byte_range("bytes=0-1023", 5000), Some((0, 1023)));
        assert_eq!(parse_byte_range("bytes=1000-", 5000), Some((1000, 4999)));
        assert_eq!(parse_byte_range("bytes=0-99999", 5000), Some((0, 4999)));
        assert_eq!(parse_byte_range("bytes=-500", 5000), Some((4500, 4999)));
        assert_eq!(parse_byte_range("bytes=5000-5010", 5000), None);
        assert_eq!(parse_byte_range("bytes=200-100", 5000), None);
    }

    #[test]
    fn verifies_session_tokens_in_constant_time() {
        let tok = generate_session_token();
        assert_eq!(tok.len(), 64);
        assert!(verify_token(Some(&tok), &tok));
        assert!(!verify_token(None, &tok));
        assert!(!verify_token(Some(""), &tok));
        let mut wrong = tok.clone();
        wrong.pop();
        wrong.push(if tok.ends_with('a') { 'b' } else { 'a' });
        assert!(!verify_token(Some(&wrong), &tok));
    }

    #[test]
    fn cleans_up_orphan_part_files_only() {
        let tmp = std::env::temp_dir().join(format!("velune_part_test_{}", Uuid::new_v4()));
        std::fs::create_dir_all(&tmp).unwrap();
        std::fs::write(tmp.join("a.webm.part"), b"partial").unwrap();
        std::fs::write(tmp.join("b.m4a"), b"complete").unwrap();

        let removed = cleanup_orphan_part_files(&tmp);
        assert_eq!(removed, 1);
        assert!(!tmp.join("a.webm.part").exists());
        assert!(tmp.join("b.m4a").exists());

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn bounds_open_ended_ranges_to_chunk_size() {
        let two_mb = 2 * 1024 * 1024;
        assert_eq!(bound_upstream_range("bytes=0-", two_mb), "bytes=0-2097151");
        assert_eq!(
            bound_upstream_range("bytes=2097152-", two_mb),
            "bytes=2097152-4194303"
        );
        assert_eq!(bound_upstream_range("bytes=0-65535", two_mb), "bytes=0-65535");
        assert_eq!(
            bound_upstream_range("bytes=0-50000000", two_mb),
            "bytes=0-2097151"
        );
        assert_eq!(bound_upstream_range("bytes=-500", two_mb), "bytes=-500");
        assert_eq!(
            parse_content_range("bytes 0-2097151/27410789"),
            Some((0, 2097151, 27410789))
        );
    }

    #[test]
    fn cors_origins_gate_dev_ports_to_debug_builds() {
        let origins: Vec<String> = allowed_cors_origins()
            .into_iter()
            .filter_map(|v| v.to_str().ok().map(|s| s.to_string()))
            .collect();
        assert!(origins.iter().any(|o| o == "http://tauri.localhost"));
        assert!(origins.iter().any(|o| o == "https://tauri.localhost"));
        assert!(origins.iter().any(|o| o == "tauri://localhost"));
        let has_vite = origins.iter().any(|o| o.contains(":1420"));
        if cfg!(debug_assertions) {
            assert!(has_vite, "debug builds should allow Vite dev origin");
        } else {
            assert!(!has_vite, "release builds must not allow localhost:1420");
        }
    }

    fn mp4_box(typ: &[u8; 4], body: &[u8]) -> Vec<u8> {
        let mut out = Vec::with_capacity(8 + body.len());
        out.extend_from_slice(&((8 + body.len()) as u32).to_be_bytes());
        out.extend_from_slice(typ);
        out.extend_from_slice(body);
        out
    }

    fn build_synthetic_mp4(with_mvex: bool, stsz_samples: u32, dur_v0: u32) -> Vec<u8> {
        let ftyp = mp4_box(b"ftyp", b"dash\0\0\0\0iso6mp41");

        let mut mvhd_body = vec![0u8; 100];
        mvhd_body[12..16].copy_from_slice(&44100u32.to_be_bytes());
        mvhd_body[16..20].copy_from_slice(&dur_v0.to_be_bytes());
        let mvhd = mp4_box(b"mvhd", &mvhd_body);

        let mut tkhd_body = vec![0u8; 84];
        tkhd_body[20..24].copy_from_slice(&dur_v0.to_be_bytes());
        let tkhd = mp4_box(b"tkhd", &tkhd_body);

        let mut mdhd_body = vec![0u8; 24];
        mdhd_body[12..16].copy_from_slice(&44100u32.to_be_bytes());
        mdhd_body[16..20].copy_from_slice(&dur_v0.to_be_bytes());
        let mdhd = mp4_box(b"mdhd", &mdhd_body);

        let mut stsz_body = vec![0u8; 12];
        stsz_body[8..12].copy_from_slice(&stsz_samples.to_be_bytes());
        let stsz = mp4_box(b"stsz", &stsz_body);
        let stts = mp4_box(b"stts", &[0u8; 8]);
        let stbl = mp4_box(b"stbl", &[stts, stsz].concat());
        let minf = mp4_box(b"minf", &stbl);
        let mdia = mp4_box(b"mdia", &[mdhd, minf].concat());
        let trak = mp4_box(b"trak", &[tkhd, mdia].concat());

        let mut moov_children = Vec::new();
        moov_children.extend_from_slice(&mvhd);
        if with_mvex {
            let trex = mp4_box(b"trex", &[0u8; 24]);
            moov_children.extend_from_slice(&mp4_box(b"mvex", &trex));
        }
        moov_children.extend_from_slice(&trak);
        let moov = mp4_box(b"moov", &moov_children);
        let sidx = mp4_box(b"sidx", &[0u8; 32]);

        [ftyp, moov, sidx].concat()
    }

    #[test]
    fn patches_youtube_fmp4_moov_durations_without_changing_size() {
        let dur: u32 = 12_920_832; // Thunderstruck 292.989s @ 44100 Hz
        let orig = build_synthetic_mp4(true, 0, dur);
        let mut buf = orig.clone();

        let status = scan_and_patch_fmp4_moov(&mut buf);
        assert!(matches!(status, MoovPatchStatus::Done { patched: true, .. }));
        assert_eq!(buf.len(), orig.len(), "byte length must remain identical");

        // Verify all 3 non-zero duration fields were zeroed, leaving zero occurrences of `dur`
        let needle = dur.to_be_bytes();
        assert!(orig.windows(4).any(|w| w == needle));
        assert!(
            !buf.windows(4).any(|w| w == needle),
            "all moov mvhd/tkhd/mdhd durations must be zeroed in fragmented MP4"
        );

        // Idempotent on second scan
        assert!(matches!(
            scan_and_patch_fmp4_moov(&mut buf),
            MoovPatchStatus::Done { patched: false, .. }
        ));
    }

    #[test]
    fn leaves_progressive_mp4_and_webm_untouched() {
        let dur: u32 = 12_920_832;
        let orig_prog = build_synthetic_mp4(false, 12618, dur);
        let mut prog = orig_prog.clone();
        assert!(matches!(
            scan_and_patch_fmp4_moov(&mut prog),
            MoovPatchStatus::Done { patched: false, .. }
        ));
        assert_eq!(prog, orig_prog);

        let mut webm = vec![0x1A, 0x45, 0xDF, 0xA3, 0x9F, 0x42, 0x86, 0x81, 0x01];
        assert_eq!(scan_and_patch_fmp4_moov(&mut webm), MoovPatchStatus::NotMp4);

        let mut partial = build_synthetic_mp4(true, 0, dur);
        partial.truncate(40);
        assert!(matches!(
            scan_and_patch_fmp4_moov(&mut partial),
            MoovPatchStatus::NeedMoreBytes(_)
        ));
    }

    #[test]
    fn rewrites_mid_moov_range_requests_to_start_at_zero() {
        let two_mb = 2 * 1024 * 1024;
        assert_eq!(
            compute_upstream_range_for_fmp4(Some("bytes=24-1023"), two_mb, true),
            (Some("bytes=0-1023".to_string()), 24)
        );
        assert_eq!(
            compute_upstream_range_for_fmp4(Some("bytes=0-65535"), two_mb, true),
            (Some("bytes=0-65535".to_string()), 0)
        );
        assert_eq!(
            compute_upstream_range_for_fmp4(Some("bytes=8192-"), two_mb, true),
            (Some("bytes=8192-2105343".to_string()), 0)
        );
    }

    #[test]
    fn patches_version1_64bit_durations_and_single_entry_elst() {
        let ftyp = mp4_box(b"ftyp", b"dash\0\0\0\0iso6mp41");
        let dur_u64: u64 = 12_920_832;

        let mut mvhd_v1 = vec![0u8; 112];
        mvhd_v1[0] = 1;
        mvhd_v1[20..24].copy_from_slice(&44100u32.to_be_bytes());
        mvhd_v1[24..32].copy_from_slice(&dur_u64.to_be_bytes());
        let mvhd = mp4_box(b"mvhd", &mvhd_v1);

        let mut tkhd_v1 = vec![0u8; 96];
        tkhd_v1[0] = 1;
        tkhd_v1[28..36].copy_from_slice(&dur_u64.to_be_bytes());
        let tkhd = mp4_box(b"tkhd", &tkhd_v1);

        let mut mdhd_v1 = vec![0u8; 36];
        mdhd_v1[0] = 1;
        mdhd_v1[20..24].copy_from_slice(&44100u32.to_be_bytes());
        mdhd_v1[24..32].copy_from_slice(&dur_u64.to_be_bytes());
        let mdhd = mp4_box(b"mdhd", &mdhd_v1);

        let mut elst_v0 = vec![0u8; 20];
        elst_v0[4..8].copy_from_slice(&1u32.to_be_bytes());
        elst_v0[8..12].copy_from_slice(&(dur_u64 as u32).to_be_bytes());
        let edts = mp4_box(b"edts", &mp4_box(b"elst", &elst_v0));

        let stbl = mp4_box(b"stbl", &[mp4_box(b"stts", &[0u8; 8]), mp4_box(b"stsz", &[0u8; 12])].concat());
        let mdia = mp4_box(b"mdia", &[mdhd, mp4_box(b"minf", &stbl)].concat());
        let trak = mp4_box(b"trak", &[tkhd, edts, mdia].concat());
        let mvex = mp4_box(b"mvex", &mp4_box(b"trex", &[0u8; 24]));
        let moov = mp4_box(b"moov", &[mvhd, mvex, trak].concat());

        let mut buf = [ftyp, moov, mp4_box(b"sidx", &[0u8; 32])].concat();
        let orig_len = buf.len();
        assert!(matches!(
            scan_and_patch_fmp4_moov(&mut buf),
            MoovPatchStatus::Done { patched: true, .. }
        ));
        assert_eq!(buf.len(), orig_len);
        assert!(!buf.windows(8).any(|w| w == dur_u64.to_be_bytes()));
        assert!(!buf.windows(4).any(|w| w == (dur_u64 as u32).to_be_bytes()));
    }
}
