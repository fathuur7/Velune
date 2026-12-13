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

    // 2. Otherwise stream through from upstream CDN with bounded 2 MB Range chunks
    let upstream = match state.resolver.resolve_upstream(&video_id, false).await {
        Ok(u) => u,
        Err(err) => {
            warn!("Audio proxy resolve failed for {video_id}: {err}");
            return (StatusCode::BAD_GATEWAY, format!("Stream resolve error: {err}"))
                .into_response();
        }
    };

    let effective_range = range_header
        .as_deref()
        .map(|r| bound_upstream_range(r, YOUTUBE_VIDEO_RANGE_CHUNK_BYTES));

    let resp = match send_media_request(&state.http, &upstream.url, &upstream.headers, effective_range.as_deref()).await {
        Ok(r) if r.status().is_success() || r.status() == StatusCode::PARTIAL_CONTENT => r,
        first_err => {
            warn!("Audio proxy first attempt failed for {video_id}: {:?}; refreshing URL", first_err.as_ref().map(|r| r.status()));
            let Ok(fresh) = state.resolver.resolve_upstream(&video_id, true).await else {
                return (StatusCode::BAD_GATEWAY, "Failed refreshing audio stream").into_response();
            };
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

    let status = resp.status();
    let content_type = resp
        .headers()
        .get(header::CONTENT_TYPE)
        .cloned()
        .unwrap_or_else(|| {
            HeaderValue::from_str(&upstream.mime_type)
                .unwrap_or_else(|_| HeaderValue::from_static("audio/webm"))
        });

    let mut builder = Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, content_type)
        .header(header::ACCEPT_RANGES, "bytes");

    if let Some(cl) = resp.headers().get(header::CONTENT_LENGTH) {
        builder = builder.header(header::CONTENT_LENGTH, cl);
    }
    if let Some(cr) = resp.headers().get(header::CONTENT_RANGE) {
        builder = builder.header(header::CONTENT_RANGE, cr);
    }

    let body = Body::from_stream(resp.bytes_stream());
    builder
        .body(body)
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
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
    let effective_range = range_header
        .as_deref()
        .map(|r| bound_upstream_range(r, chunk_cap));

    let resp = match send_media_request(&state.http, &upstream.url, &upstream.headers, effective_range.as_deref()).await {
        Ok(r) if r.status().is_success() || r.status() == StatusCode::PARTIAL_CONTENT => r,
        first_err => {
            warn!("Video proxy first attempt failed for {video_id}: {:?}; refreshing URL", first_err.as_ref().map(|r| r.status()));
            let Ok(fresh) = state.resolver.resolve_video_by_id(&video_id, max_height, true).await else {
                return (StatusCode::BAD_GATEWAY, "Failed refreshing video stream").into_response();
            };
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

    let status = resp.status();
    let content_type = resp
        .headers()
        .get(header::CONTENT_TYPE)
        .cloned()
        .unwrap_or_else(|| {
            HeaderValue::from_str(&upstream.mime_type)
                .unwrap_or_else(|_| HeaderValue::from_static("video/mp4"))
        });

    let mut builder = Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, content_type)
        .header(header::ACCEPT_RANGES, "bytes");

    if let Some(cl) = resp.headers().get(header::CONTENT_LENGTH) {
        builder = builder.header(header::CONTENT_LENGTH, cl);
    }
    if let Some(cr) = resp.headers().get(header::CONTENT_RANGE) {
        builder = builder.header(header::CONTENT_RANGE, cr);
    }

    let body = Body::from_stream(resp.bytes_stream());
    builder
        .body(body)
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

    if let Some(rng) = range_header {
        if let Some((start, end)) = parse_byte_range(rng, total_size) {
            let chunk_len = end - start + 1;
            if file.seek(SeekFrom::Start(start)).await.is_err() {
                return StatusCode::INTERNAL_SERVER_ERROR.into_response();
            }
            let limited = file.take(chunk_len);
            let stream = tokio_util_reader_stream(limited);
            return Response::builder()
                .status(StatusCode::PARTIAL_CONTENT)
                .header(header::CONTENT_TYPE, mime_type)
                .header(header::ACCEPT_RANGES, "bytes")
                .header(header::CONTENT_LENGTH, chunk_len.to_string())
                .header(
                    header::CONTENT_RANGE,
                    format!("bytes {start}-{end}/{total_size}"),
                )
                .body(Body::from_stream(stream))
                .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
        } else {
            return Response::builder()
                .status(StatusCode::RANGE_NOT_SATISFIABLE)
                .header(header::CONTENT_RANGE, format!("bytes */{total_size}"))
                .body(Body::empty())
                .unwrap_or_else(|_| StatusCode::RANGE_NOT_SATISFIABLE.into_response());
        }
    }

    let stream = tokio_util_reader_stream(file);
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, mime_type)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CONTENT_LENGTH, total_size.to_string())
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
}
