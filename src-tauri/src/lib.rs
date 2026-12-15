mod auth;
mod cache_server;
mod db;
mod discord_rpc;
mod hotkeys;
mod http_client;
mod innertube;
mod listenbrainz;
mod lyrics;
mod models;
mod romanize;
mod sponsorblock;
mod stream_resolver;
mod updater;

use crate::auth::{clear_session, extract_sapisid, load_session, normalize_cookie_header, save_session, StoredAuthSession};
use crate::cache_server::{
    download_and_pin_track, generate_session_token, prepare_track_stream, prepare_track_video,
    start_media_server, MediaServerState,
};
use crate::db::Database;
use crate::discord_rpc::{DiscordPresenceOptions, DiscordRpcManager};
use crate::hotkeys::GlobalHotkeyManager;
use crate::http_client::build_http_client;
use crate::innertube::InnerTubeClient;
use crate::lyrics::LyricsService;
use crate::models::{
    AccountProfile, AlbumDetail, AppSettings, ArtistDetail, BackendBootstrap, CacheSummary,
    CachedTrackInfo, DiscordRpcStatus, FriendsActivityFeed, HistoryEntry, HomePageData,
    ListenBrainzValidation, ListeningStats, LocalPlaylist, LocalPlaylistDetail, LyricsData,
    PersistedQueue, PlaylistContinuationData, PlaylistDetail, ResolvedStreamInfo,
    ResolvedVideoInfo, SearchPageData, SearchSuggestionsData, SponsorSegment, Track, UpNextData,
    UpdateCheckResult, YtmSyncResult,
};
use crate::stream_resolver::StreamResolver;
use chrono::Utc;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::menu::{MenuBuilder, MenuItemBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{
    AppHandle, Emitter, Manager, State, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    WindowEvent,
};
use tokio::sync::{Mutex, RwLock};
use tracing::{error, info, warn};
use tracing_appender::non_blocking::WorkerGuard;
use tracing_appender::rolling::Rotation;
use tracing_subscriber::EnvFilter;

const TRAY_ID: &str = "velune-tray";
const MINI_PLAYER_WINDOW_LABEL: &str = "mini-player";
const MINI_COMPACT_WIDTH: f64 = 368.0;
const MINI_COMPACT_HEIGHT: f64 = 132.0;
const MINI_COMPACT_MIN_WIDTH: f64 = 320.0;
const MINI_COMPACT_MAX_WIDTH: f64 = 640.0;
const MINI_VIDEO_WIDTH: f64 = 384.0;
const MINI_VIDEO_HEIGHT: f64 = 310.0;
const MINI_VIDEO_MIN_WIDTH: f64 = 320.0;
const MINI_VIDEO_MIN_HEIGHT: f64 = 274.0;
const MINI_VIDEO_MAX_WIDTH: f64 = 1280.0;
const MINI_VIDEO_MAX_HEIGHT: f64 = 814.0;
const YTM_LOGIN_WINDOW_LABEL: &str = "ytm-login";
const YTM_LOGIN_URL: &str = "https://accounts.google.com/ServiceLogin?service=youtube&uilel=3&passive=true&continue=https%3A%2F%2Fmusic.youtube.com%2F&hl=en";
const YTM_COOKIE_ORIGIN: &str = "https://music.youtube.com/";
const YTM_LOGIN_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";

pub struct AppState {
    pub http: reqwest::Client,
    pub innertube: InnerTubeClient,
    pub db: Database,
    pub lyrics: LyricsService,
    pub media_state: MediaServerState,
    pub media_port: u16,
    pub data_dir: PathBuf,
    pub account: Arc<RwLock<Option<AccountProfile>>>,
    pub discord_rpc: DiscordRpcManager,
    pub hotkeys: GlobalHotkeyManager,
    pub is_quitting: Arc<AtomicBool>,
    pub is_updating: Arc<AtomicBool>,
}

fn resolve_data_dir() -> PathBuf {
    dirs::data_local_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("velune-desktop")
}

/// Initializes a daily rolling file logger in `%LOCALAPPDATA%\velune-desktop\logs\`
/// (keeping up to 7 days of logs) and installs a panic hook so crashes never disappear silently.
fn init_logging(data_dir: &Path) -> Option<WorkerGuard> {
    let log_dir = data_dir.join("logs");
    let _ = std::fs::create_dir_all(&log_dir);

    let guard = match tracing_appender::rolling::Builder::new()
        .rotation(Rotation::DAILY)
        .filename_prefix("velune")
        .filename_suffix("log")
        .max_log_files(7)
        .build(&log_dir)
    {
        Ok(appender) => {
            let (non_blocking, guard) = tracing_appender::non_blocking(appender);
            let _ = tracing_subscriber::fmt()
                .with_env_filter(
                    EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
                )
                .with_ansi(false)
                .with_writer(non_blocking)
                .try_init();
            Some(guard)
        }
        Err(_) => {
            let _ = tracing_subscriber::fmt()
                .with_env_filter(
                    EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
                )
                .try_init();
            None
        }
    };

    std::panic::set_hook(Box::new(|panic_info| {
        let loc = panic_info
            .location()
            .map(|l| format!("{}:{}:{}", l.file(), l.line(), l.column()))
            .unwrap_or_else(|| "unknown location".to_string());
        let msg = if let Some(s) = panic_info.payload().downcast_ref::<&str>() {
            (*s).to_string()
        } else if let Some(s) = panic_info.payload().downcast_ref::<String>() {
            s.clone()
        } else {
            "non-string panic payload".to_string()
        };
        error!("PANIC at {loc}: {msg}");
    }));

    guard
}

#[cfg(target_os = "windows")]
fn show_fatal_error_dialog(title: &str, message: &str) {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;

    extern "system" {
        fn MessageBoxW(
            hwnd: *mut std::ffi::c_void,
            text: *const u16,
            caption: *const u16,
            utype: u32,
        ) -> i32;
    }

    let wide_text: Vec<u16> = OsStr::new(message).encode_wide().chain(Some(0)).collect();
    let wide_title: Vec<u16> = OsStr::new(title).encode_wide().chain(Some(0)).collect();
    const MB_ICONERROR: u32 = 0x0000_0010;
    const MB_OK: u32 = 0x0000_0000;
    unsafe {
        MessageBoxW(
            std::ptr::null_mut(),
            wide_text.as_ptr(),
            wide_title.as_ptr(),
            MB_OK | MB_ICONERROR,
        );
    }
}

#[cfg(not(target_os = "windows"))]
fn show_fatal_error_dialog(title: &str, message: &str) {
    eprintln!("{title}: {message}");
}

#[tauri::command]
async fn get_bootstrap(state: State<'_, AppState>) -> Result<BackendBootstrap, String> {
    let settings = state.db.load_settings().map_err(|e| e.to_string())?;
    let saved_queue = state.db.load_queue_state().map_err(|e| e.to_string())?;
    let liked_ids = state.db.get_liked_ids().map_err(|e| e.to_string())?;
    let (cached_ids, pinned_ids) = state.db.get_cached_ids().map_err(|e| e.to_string())?;
    let yt_dlp_path = state.media_state.resolver.yt_dlp_path_string();
    let account = state.account.read().await.clone();

    Ok(BackendBootstrap {
        server_port: state.media_port,
        server_token: state.media_state.session_token.clone(),
        yt_dlp_available: yt_dlp_path.is_some(),
        yt_dlp_path,
        settings,
        saved_queue,
        liked_ids,
        cached_ids,
        pinned_ids,
        account,
    })
}

#[tauri::command]
async fn get_home(state: State<'_, AppState>) -> Result<HomePageData, String> {
    state.innertube.get_home().await.map_err(|e| {
        warn!("get_home failed: {e}");
        e.to_string()
    })
}

#[tauri::command]
async fn get_home_continuation(
    state: State<'_, AppState>,
    continuation: String,
) -> Result<HomePageData, String> {
    state
        .innertube
        .get_home_continuation(&continuation)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_explore(state: State<'_, AppState>) -> Result<HomePageData, String> {
    state
        .innertube
        .get_explore()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_search_suggestions(
    state: State<'_, AppState>,
    query: String,
) -> Result<SearchSuggestionsData, String> {
    state
        .innertube
        .get_search_suggestions(&query)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn search_music(
    state: State<'_, AppState>,
    query: String,
    filter: String,
) -> Result<SearchPageData, String> {
    state
        .innertube
        .search(&query, &filter)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn search_music_continuation(
    state: State<'_, AppState>,
    query: String,
    filter: String,
    continuation: String,
) -> Result<SearchPageData, String> {
    state
        .innertube
        .search_continuation(&query, &filter, &continuation)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_album(state: State<'_, AppState>, browse_id: String) -> Result<AlbumDetail, String> {
    state
        .innertube
        .get_album(&browse_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_playlist(
    state: State<'_, AppState>,
    browse_id: String,
) -> Result<PlaylistDetail, String> {
    state
        .innertube
        .get_playlist(&browse_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_playlist_continuation(
    state: State<'_, AppState>,
    continuation: String,
) -> Result<PlaylistContinuationData, String> {
    state
        .innertube
        .get_playlist_continuation(&continuation)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_artist(state: State<'_, AppState>, browse_id: String) -> Result<ArtistDetail, String> {
    state
        .innertube
        .get_artist(&browse_id)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_up_next(
    state: State<'_, AppState>,
    video_id: String,
    playlist_id: Option<String>,
) -> Result<UpNextData, String> {
    state
        .innertube
        .get_up_next(&video_id, playlist_id.as_deref())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn resolve_track_stream(
    state: State<'_, AppState>,
    track: Track,
) -> Result<ResolvedStreamInfo, String> {
    prepare_track_stream(&state.media_state, state.media_port, &track)
        .await
        .map_err(|e| {
            warn!("resolve_track_stream failed for {}: {e}", track.video_id);
            e
        })
}

#[tauri::command]
async fn resolve_track_video(
    state: State<'_, AppState>,
    track: Track,
    max_height: Option<u32>,
) -> Result<ResolvedVideoInfo, String> {
    let cap = max_height.unwrap_or(720).clamp(360, 1080);
    prepare_track_video(&state.media_state, state.media_port, &track, cap)
        .await
        .map_err(|e| {
            warn!("resolve_track_video failed for {}: {e}", track.video_id);
            e
        })
}

#[tauri::command]
async fn download_track_offline(
    state: State<'_, AppState>,
    track: Track,
) -> Result<CachedTrackInfo, String> {
    let row = download_and_pin_track(&state.media_state, &track).await?;
    Ok(CachedTrackInfo {
        track,
        size_bytes: row.size_bytes,
        mime_type: row.mime_type,
        bitrate_kbps: row.bitrate_kbps,
        loudness_db: row.loudness_db,
        is_pinned: row.is_pinned,
        last_accessed: row.last_accessed,
    })
}

#[tauri::command]
async fn remove_cached_track(
    state: State<'_, AppState>,
    video_id: String,
) -> Result<CacheSummary, String> {
    if let Some(path) = state
        .db
        .remove_cached_audio(&video_id)
        .map_err(|e| e.to_string())?
    {
        let _ = tokio::fs::remove_file(&path).await;
    }
    let max_mb = state
        .db
        .load_settings()
        .map(|s| s.max_cache_mb)
        .unwrap_or(1024);
    state
        .db
        .get_cache_summary(max_mb)
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_cache_summary(state: State<'_, AppState>) -> Result<CacheSummary, String> {
    let max_mb = state
        .db
        .load_settings()
        .map(|s| s.max_cache_mb)
        .unwrap_or(1024);
    state
        .db
        .get_cache_summary(max_mb)
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn clear_unpinned_cache(state: State<'_, AppState>) -> Result<CacheSummary, String> {
    let paths = state
        .db
        .clear_unpinned_cache()
        .map_err(|e| e.to_string())?;
    for p in paths {
        let _ = tokio::fs::remove_file(&p).await;
    }
    let max_mb = state
        .db
        .load_settings()
        .map(|s| s.max_cache_mb)
        .unwrap_or(1024);
    state
        .db
        .get_cache_summary(max_mb)
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_lyrics(
    state: State<'_, AppState>,
    video_id: String,
    title: String,
    artist: String,
    album: Option<String>,
    duration_seconds: Option<u32>,
    preferred_provider: Option<String>,
    lyrics_browse_id: Option<String>,
) -> Result<LyricsData, String> {
    let pref = preferred_provider.unwrap_or_else(|| "auto".to_string());
    Ok(state
        .lyrics
        .get_lyrics(
            &video_id,
            &title,
            &artist,
            album.as_deref(),
            duration_seconds,
            &pref,
            lyrics_browse_id.as_deref(),
        )
        .await)
}

#[tauri::command]
async fn toggle_like(state: State<'_, AppState>, track: Track) -> Result<bool, String> {
    let liked = state.db.toggle_like(&track).map_err(|e| e.to_string())?;
    if state.innertube.is_authenticated().await {
        let innertube = state.innertube.clone();
        let vid = track.video_id.clone();
        tokio::spawn(async move {
            if let Err(err) = innertube.set_like_status(&vid, liked).await {
                warn!("Failed syncing like status ({liked}) for {vid} to YouTube Music: {err}");
            }
        });
    }
    Ok(liked)
}

fn session_file_path(data_dir: &Path) -> PathBuf {
    data_dir.join("ytm_session.bin")
}

/// Reads all cookies for `https://music.youtube.com/` from a WebView window on a dedicated
/// blocking thread so Windows WebView2 never deadlocks the UI thread.
async fn read_ytm_cookie_header_from_window(win: WebviewWindow) -> Result<(String, String), String> {
    tokio::task::spawn_blocking(move || {
        let current_url = win
            .url()
            .map(|u| u.to_string())
            .unwrap_or_default();
        let ytm_url = Url::parse(YTM_COOKIE_ORIGIN).map_err(|e| e.to_string())?;
        let cookies = win
            .cookies_for_url(ytm_url)
            .map_err(|e| format!("failed reading WebView cookies: {e}"))?;

        let mut dedup: HashMap<String, String> = HashMap::new();
        for c in cookies {
            dedup.insert(c.name().to_string(), c.value().to_string());
        }
        let header = dedup
            .into_iter()
            .map(|(k, v)| format!("{k}={v}"))
            .collect::<Vec<_>>()
            .join("; ");
        Ok((current_url, header))
    })
    .await
    .map_err(|e| format!("cookie capture task failed: {e}"))?
}

async fn apply_verified_ytm_session(
    app: &AppHandle,
    state: &AppState,
    raw_cookie: &str,
    auth_user: &str,
) -> Result<AccountProfile, String> {
    let norm_cookie = normalize_cookie_header(raw_cookie);
    let au = if auth_user.trim().is_empty() {
        "0"
    } else {
        auth_user.trim()
    };
    let profile = state
        .innertube
        .verify_account_cookie(&norm_cookie, au)
        .await
        .map_err(|e| e.to_string())?;

    let stored = StoredAuthSession {
        cookie: norm_cookie.clone(),
        auth_user: au.to_string(),
        profile: profile.clone(),
        saved_at: Utc::now().timestamp(),
    };
    save_session(&session_file_path(&state.data_dir), &stored)?;
    state.innertube.set_auth_cookie(Some((&norm_cookie, au))).await;
    *state.account.write().await = Some(profile.clone());

    let _ = app.emit("ytm-auth-changed", Some(profile.clone()));
    info!("Signed in to YouTube Music account: {}", profile.name);
    Ok(profile)
}

#[tauri::command]
async fn open_ytm_login_window(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    if let Some(existing) = app.get_webview_window(YTM_LOGIN_WINDOW_LABEL) {
        let _ = existing.unminimize();
        let _ = existing.show();
        let _ = existing.set_focus();
        return Ok(());
    }

    let login_url = Url::parse(YTM_LOGIN_URL).map_err(|e| e.to_string())?;
    let profile_dir = state.data_dir.join("ytm_login_webview");
    let _ = std::fs::create_dir_all(&profile_dir);

    WebviewWindowBuilder::new(&app, YTM_LOGIN_WINDOW_LABEL, WebviewUrl::External(login_url))
        .title("Sign in to YouTube Music — Velune")
        .inner_size(520.0, 720.0)
        .min_inner_size(420.0, 560.0)
        .resizable(true)
        .center()
        .user_agent(YTM_LOGIN_UA)
        .data_directory(profile_dir)
        .build()
        .map_err(|e| format!("Failed opening login window: {e}"))?;

    // Background watcher: polls safely off the UI thread until user finishes Google Sign-In
    // and lands on music.youtube.com, then captures & verifies cookies automatically.
    let app_handle = app.clone();
    tokio::spawn(async move {
        let mut last_cookie_len = 0usize;
        for _ in 0..500 {
            tokio::time::sleep(std::time::Duration::from_millis(1200)).await;
            let Some(win) = app_handle.get_webview_window(YTM_LOGIN_WINDOW_LABEL) else {
                return;
            };
            let Ok((cur_url, cookie_header)) = read_ytm_cookie_header_from_window(win.clone()).await else {
                continue;
            };
            let on_ytm = cur_url.starts_with("https://music.youtube.com");
            if !on_ytm || extract_sapisid(&cookie_header).is_none() {
                continue;
            }
            if cookie_header.len() == last_cookie_len {
                continue;
            }
            last_cookie_len = cookie_header.len();

            let state = app_handle.state::<AppState>();
            match apply_verified_ytm_session(&app_handle, &state, &cookie_header, "0").await {
                Ok(_) => {
                    let _ = win.close();
                    return;
                }
                Err(err) => {
                    warn!("Auto-capture YTM login not ready yet: {err}");
                }
            }
        }
    });

    Ok(())
}

#[tauri::command]
async fn complete_ytm_login_from_window(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<AccountProfile, String> {
    let Some(win) = app.get_webview_window(YTM_LOGIN_WINDOW_LABEL) else {
        return Err("Login window is not open. Click 'Sign in with Google' first.".to_string());
    };
    let (_cur_url, cookie_header) = read_ytm_cookie_header_from_window(win.clone()).await?;
    let profile = apply_verified_ytm_session(&app, &state, &cookie_header, "0").await?;
    let _ = win.close();
    Ok(profile)
}

#[tauri::command]
async fn login_ytm_with_cookie(
    app: AppHandle,
    state: State<'_, AppState>,
    cookie: String,
    auth_user: Option<String>,
) -> Result<AccountProfile, String> {
    let au = auth_user.unwrap_or_else(|| "0".to_string());
    let profile = apply_verified_ytm_session(&app, &state, &cookie, &au).await?;
    if let Some(win) = app.get_webview_window(YTM_LOGIN_WINDOW_LABEL) {
        let _ = win.close();
    }
    Ok(profile)
}

#[tauri::command]
async fn logout_ytm(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    state.innertube.set_auth_cookie(None).await;
    *state.account.write().await = None;
    clear_session(&session_file_path(&state.data_dir));

    if let Some(win) = app.get_webview_window(YTM_LOGIN_WINDOW_LABEL) {
        let _ = win.clear_all_browsing_data();
        let _ = win.close();
    }
    let _ = std::fs::remove_dir_all(state.data_dir.join("ytm_login_webview"));
    let _ = app.emit("ytm-auth-changed", Option::<AccountProfile>::None);
    info!("Signed out of YouTube Music account");
    Ok(())
}

#[tauri::command]
async fn get_ytm_account(state: State<'_, AppState>) -> Result<Option<AccountProfile>, String> {
    Ok(state.account.read().await.clone())
}

#[tauri::command]
async fn sync_ytm_library(state: State<'_, AppState>) -> Result<YtmSyncResult, String> {
    if !state.innertube.is_authenticated().await {
        return Err("Not signed in to YouTube Music".to_string());
    }

    let (liked_res, playlists_res, albums_res) = tokio::join!(
        state.innertube.get_ytm_liked_tracks(3),
        state.innertube.get_ytm_library_playlists(),
        state.innertube.get_ytm_saved_albums()
    );

    let liked_tracks = liked_res.unwrap_or_else(|e| {
        warn!("sync_ytm_library liked tracks fetch failed: {e}");
        Vec::new()
    });
    let account_playlists = playlists_res.unwrap_or_else(|e| {
        warn!("sync_ytm_library playlists fetch failed: {e}");
        Vec::new()
    });
    let saved_albums = albums_res.unwrap_or_else(|e| {
        warn!("sync_ytm_library saved albums fetch failed: {e}");
        Vec::new()
    });

    if !liked_tracks.is_empty() {
        let _ = state.db.upsert_liked_tracks_bulk(&liked_tracks);
    }

    Ok(YtmSyncResult {
        liked_synced: liked_tracks.len(),
        playlists_found: account_playlists.len(),
        albums_found: saved_albums.len(),
        account_playlists,
        saved_albums,
    })
}

#[tauri::command]
async fn get_liked_tracks(state: State<'_, AppState>) -> Result<Vec<Track>, String> {
    state.db.get_liked_tracks().map_err(|e| e.to_string())
}

#[tauri::command]
async fn list_playlists(state: State<'_, AppState>) -> Result<Vec<LocalPlaylist>, String> {
    state.db.list_playlists().map_err(|e| e.to_string())
}

#[tauri::command]
async fn create_playlist(state: State<'_, AppState>, name: String) -> Result<LocalPlaylist, String> {
    state.db.create_playlist(&name).map_err(|e| e.to_string())
}

#[tauri::command]
async fn rename_playlist(
    state: State<'_, AppState>,
    playlist_id: String,
    name: String,
) -> Result<(), String> {
    state
        .db
        .rename_playlist(&playlist_id, &name)
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn delete_playlist(state: State<'_, AppState>, playlist_id: String) -> Result<(), String> {
    state
        .db
        .delete_playlist(&playlist_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_local_playlist_detail(
    state: State<'_, AppState>,
    playlist_id: String,
) -> Result<Option<LocalPlaylistDetail>, String> {
    state
        .db
        .get_playlist_detail(&playlist_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn add_track_to_playlist(
    state: State<'_, AppState>,
    playlist_id: String,
    track: Track,
) -> Result<(), String> {
    state
        .db
        .add_track_to_playlist(&playlist_id, &track)
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn remove_track_from_playlist(
    state: State<'_, AppState>,
    playlist_id: String,
    video_id: String,
) -> Result<(), String> {
    state
        .db
        .remove_track_from_playlist(&playlist_id, &video_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn record_play(state: State<'_, AppState>, track: Track) -> Result<(), String> {
    state.db.record_play(&track).map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_history(state: State<'_, AppState>, limit: Option<u32>) -> Result<Vec<HistoryEntry>, String> {
    state
        .db
        .get_history(limit.unwrap_or(100))
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn clear_history(state: State<'_, AppState>) -> Result<(), String> {
    state.db.clear_history().map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_listening_stats(
    state: State<'_, AppState>,
    days: Option<u32>,
) -> Result<ListeningStats, String> {
    state
        .db
        .get_listening_stats_range(days)
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn save_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<(), String> {
    state.db.save_settings(&settings).map_err(|e| e.to_string())?;
    state.hotkeys.set_enabled(&app, settings.global_hotkeys_enabled);
    if !settings.discord_rpc_enabled {
        state.discord_rpc.disconnect().await;
    }
    Ok(())
}

#[tauri::command]
async fn reorder_playlist_track(
    state: State<'_, AppState>,
    playlist_id: String,
    from_index: usize,
    to_index: usize,
) -> Result<Option<LocalPlaylistDetail>, String> {
    state
        .db
        .reorder_playlist_track(&playlist_id, from_index, to_index)
        .map_err(|e| e.to_string())?;
    state
        .db
        .get_playlist_detail(&playlist_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_sponsor_segments(
    state: State<'_, AppState>,
    video_id: String,
) -> Result<Vec<SponsorSegment>, String> {
    Ok(sponsorblock::get_sponsor_segments(&state.http, &state.db, &video_id).await)
}

#[tauri::command]
async fn update_discord_presence(
    state: State<'_, AppState>,
    track: Option<Track>,
    is_playing: bool,
    position_seconds: f64,
    duration_seconds: f64,
) -> Result<DiscordRpcStatus, String> {
    let settings = state.db.load_settings().unwrap_or_default();
    let options = DiscordPresenceOptions {
        display_mode: settings.discord_display_mode,
        show_paused: settings.discord_show_paused,
        show_button: settings.discord_show_button,
    };
    Ok(state
        .discord_rpc
        .update_presence(
            settings.discord_rpc_enabled,
            settings.discord_client_id,
            track,
            is_playing,
            position_seconds,
            duration_seconds,
            options,
        )
        .await)
}

#[tauri::command]
async fn get_discord_rpc_status(state: State<'_, AppState>) -> Result<DiscordRpcStatus, String> {
    Ok(state.discord_rpc.status().await)
}

#[tauri::command]
async fn validate_listenbrainz_token(
    state: State<'_, AppState>,
    token: String,
) -> Result<ListenBrainzValidation, String> {
    listenbrainz::validate_token(&state.http, &token).await
}

#[tauri::command]
async fn submit_listenbrainz_listen(
    state: State<'_, AppState>,
    track: Track,
    playing_now: bool,
    listened_at: Option<i64>,
) -> Result<(), String> {
    let settings = state.db.load_settings().unwrap_or_default();
    if !settings.listenbrainz_enabled || settings.listenbrainz_token.trim().is_empty() {
        return Ok(());
    }
    listenbrainz::submit_listen(
        &state.http,
        &settings.listenbrainz_token,
        &track,
        playing_now,
        listened_at,
    )
    .await
}

#[tauri::command]
async fn get_listenbrainz_friends_feed(
    state: State<'_, AppState>,
) -> Result<FriendsActivityFeed, String> {
    let settings = state.db.load_settings().unwrap_or_default();
    if !settings.listenbrainz_enabled || settings.listenbrainz_token.trim().is_empty() {
        return Err("Connect your ListenBrainz token in Settings first".to_string());
    }
    let mut username = settings.listenbrainz_username.trim().to_string();
    if username.is_empty() {
        let check = listenbrainz::validate_token(&state.http, &settings.listenbrainz_token).await?;
        if !check.valid {
            return Err(check.message);
        }
        username = check.username.unwrap_or_default();
        if !username.is_empty() {
            let mut updated = settings.clone();
            updated.listenbrainz_username = username.clone();
            let _ = state.db.save_settings(&updated);
        }
    }
    listenbrainz::fetch_friends_activity(&state.http, &settings.listenbrainz_token, &username).await
}

fn decode_base64_standard(input: &str) -> Result<Vec<u8>, String> {
    let clean: Vec<u8> = input
        .bytes()
        .filter(|b| !b.is_ascii_whitespace())
        .collect();
    if clean.is_empty() || clean.len() % 4 != 0 {
        return Err("Invalid base64 payload length".to_string());
    }
    let val = |b: u8| -> Result<u8, String> {
        match b {
            b'A'..=b'Z' => Ok(b - b'A'),
            b'a'..=b'z' => Ok(b - b'a' + 26),
            b'0'..=b'9' => Ok(b - b'0' + 52),
            b'+' => Ok(62),
            b'/' => Ok(63),
            _ => Err("Invalid base64 character".to_string()),
        }
    };
    let mut out = Vec::with_capacity((clean.len() / 4) * 3);
    for chunk in clean.chunks_exact(4) {
        let a = val(chunk[0])?;
        let b = val(chunk[1])?;
        out.push((a << 2) | (b >> 4));
        if chunk[2] != b'=' {
            let c = val(chunk[2])?;
            out.push((b << 4) | (c >> 2));
            if chunk[3] != b'=' {
                let d = val(chunk[3])?;
                out.push((c << 6) | d);
            }
        }
    }
    Ok(out)
}

#[tauri::command]
async fn save_share_card_png(filename: String, png_base64: String) -> Result<String, String> {
    const MAX_PNG_BYTES: usize = 16 * 1024 * 1024;
    let stripped = png_base64
        .trim()
        .strip_prefix("data:image/png;base64,")
        .unwrap_or(png_base64.trim());
    let bytes = decode_base64_standard(stripped)?;
    if bytes.len() < 8 || bytes.len() > MAX_PNG_BYTES {
        return Err("PNG image size out of bounds".to_string());
    }
    if &bytes[..8] != b"\x89PNG\r\n\x1a\n" {
        return Err("Payload is not a valid PNG image".to_string());
    }

    let safe_stem: String = filename
        .trim()
        .strip_suffix(".png")
        .unwrap_or(filename.trim())
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '-'
            }
        })
        .take(64)
        .collect();
    let final_stem = if safe_stem.trim_matches('-').is_empty() {
        format!("velune-card-{}", Utc::now().timestamp())
    } else {
        safe_stem.trim_matches('-').to_string()
    };

    let base_dir = dirs::picture_dir()
        .or_else(dirs::download_dir)
        .or_else(dirs::home_dir)
        .ok_or_else(|| "Could not locate Pictures or Downloads folder".to_string())?;
    let target_dir = base_dir.join("Velune");
    std::fs::create_dir_all(&target_dir)
        .map_err(|e| format!("Failed to create folder {}: {e}", target_dir.display()))?;

    let mut path = target_dir.join(format!("{final_stem}.png"));
    if path.exists() {
        path = target_dir.join(format!("{final_stem}-{}.png", Utc::now().timestamp()));
    }
    std::fs::write(&path, &bytes)
        .map_err(|e| format!("Failed to write PNG {}: {e}", path.display()))?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
async fn check_for_updates(state: State<'_, AppState>) -> Result<UpdateCheckResult, String> {
    updater::check_for_updates(&state.http).await
}

#[tauri::command]
async fn install_update(
    app: AppHandle,
    state: State<'_, AppState>,
    tag_name: String,
) -> Result<(), String> {
    if state
        .is_updating
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err("An update is already in progress".to_string());
    }

    let app_for_progress = app.clone();
    let result = updater::download_and_install_update(&state.http, &tag_name, move |ev| {
        let _ = app_for_progress.emit("update-progress", &ev);
    })
    .await;

    match result {
        Ok(new_exe) => {
            state.is_quitting.store(true, Ordering::SeqCst);
            state.hotkeys.shutdown();
            state.discord_rpc.disconnect().await;
            if let Some(mini) = app.get_webview_window(MINI_PLAYER_WINDOW_LABEL) {
                let _ = mini.close();
            }

            let pid = std::process::id().to_string();
            if let Err(err) = std::process::Command::new(&new_exe)
                .arg("--wait-pid")
                .arg(&pid)
                .spawn()
            {
                state.is_updating.store(false, Ordering::SeqCst);
                state.is_quitting.store(false, Ordering::SeqCst);
                return Err(format!("Updated executable installed, but relaunch failed: {err}"));
            }

            // Brief delay so the final "restarting" event reaches the frontend before exit
            let app_to_exit = app.clone();
            tokio::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_millis(250)).await;
                app_to_exit.exit(0);
            });
            Ok(())
        }
        Err(err) => {
            state.is_updating.store(false, Ordering::SeqCst);
            let _ = app.emit(
                "update-progress",
                crate::models::UpdateProgressEvent {
                    stage: "error".to_string(),
                    downloaded_bytes: 0,
                    total_bytes: None,
                    percent: None,
                    message: err.clone(),
                },
            );
            Err(err)
        }
    }
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    let trimmed = url.trim();
    let allowed = trimmed.starts_with("https://github.com/fathuur7/Velune")
        || trimmed.starts_with("https://discord.com/developers/applications")
        || trimmed.starts_with("https://listenbrainz.org/");
    if !allowed || trimmed.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return Err("URL is not in Velune's allowed external destinations".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        use std::ffi::OsStr;
        use std::os::windows::ffi::OsStrExt;

        #[link(name = "shell32")]
        extern "system" {
            fn ShellExecuteW(
                hwnd: *mut std::ffi::c_void,
                op: *const u16,
                file: *const u16,
                params: *const u16,
                dir: *const u16,
                show_cmd: i32,
            ) -> isize;
        }
        let op: Vec<u16> = OsStr::new("open").encode_wide().chain(Some(0)).collect();
        let file: Vec<u16> = OsStr::new(trimmed).encode_wide().chain(Some(0)).collect();
        let rc = unsafe {
            ShellExecuteW(
                std::ptr::null_mut(),
                op.as_ptr(),
                file.as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                1,
            )
        };
        if rc <= 32 {
            return Err(format!("Could not open URL in default browser (code {rc})"));
        }
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(trimmed)
            .spawn()
            .map_err(|e| e.to_string())?;
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(trimmed)
            .spawn()
            .map_err(|e| e.to_string())?;
    }

    Ok(())
}

fn toggle_mini_player_window(app: &AppHandle) -> Result<bool, String> {
    if let Some(existing) = app.get_webview_window(MINI_PLAYER_WINDOW_LABEL) {
        let _ = existing.close();
        let _ = app.emit("mini-player-visibility", false);
        return Ok(false);
    }

    let width = MINI_COMPACT_WIDTH;
    let height = MINI_COMPACT_HEIGHT;

    let target_pos = if let Ok(Some(monitor)) = app.primary_monitor() {
        let scale = monitor.scale_factor();
        let size = monitor.size();
        let pos = monitor.position();
        let logical_w = size.width as f64 / scale;
        let logical_h = size.height as f64 / scale;
        let logical_x = pos.x as f64 / scale;
        let logical_y = pos.y as f64 / scale;
        let x = (logical_x + logical_w - width - 24.0).max(logical_x + 16.0);
        let y = (logical_y + logical_h - height - 72.0).max(logical_y + 16.0);
        Some((x, y))
    } else {
        None
    };

    // WebView2 requires matching `additional_browser_args` when sharing the default
    // userDataFolder with the main window; otherwise CreateCoreWebView2Environment
    // fails with HRESULT(0x8007139F) (ERROR_INVALID_STATE).
    let main_browser_args: Option<String> = app
        .config()
        .app
        .windows
        .first()
        .and_then(|w| w.additional_browser_args.clone());

    let build_mini = |isolated_dir: Option<PathBuf>| -> tauri::Result<tauri::WebviewWindow> {
        let mut builder = WebviewWindowBuilder::new(
            app,
            MINI_PLAYER_WINDOW_LABEL,
            WebviewUrl::App("index.html".into()),
        )
        .title("Velune Mini")
        .inner_size(width, height)
        .min_inner_size(MINI_COMPACT_MIN_WIDTH, MINI_COMPACT_HEIGHT)
        .max_inner_size(MINI_COMPACT_MAX_WIDTH, MINI_COMPACT_HEIGHT)
        .resizable(true)
        .maximizable(false)
        .minimizable(false)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .background_color(tauri::window::Color(13, 13, 12, 255))
        .initialization_script("window.__VELUNE_MINI__ = true;")
        .theme(Some(tauri::Theme::Dark));

        if let Some(ref args) = main_browser_args {
            builder = builder.additional_browser_args(args);
        }
        if let Some(dir) = isolated_dir {
            let _ = std::fs::create_dir_all(&dir);
            builder = builder.data_directory(dir);
        }
        if let Some((x, y)) = target_pos {
            builder = builder.position(x, y);
        }
        builder.build()
    };

    let win = match build_mini(None) {
        Ok(w) => w,
        Err(first_err) => {
            warn!("Mini Player shared WebView2 env failed ({first_err}); retrying with isolated profile dir");
            let isolated_dir = app
                .try_state::<AppState>()
                .map(|s| s.data_dir.join("mini_player_webview"))
                .unwrap_or_else(|| resolve_data_dir().join("mini_player_webview"));
            build_mini(Some(isolated_dir))
                .map_err(|e| format!("Failed to open Mini Player window: {e}"))?
        }
    };

    let app_for_close = app.clone();
    win.on_window_event(move |ev| {
        if let WindowEvent::Destroyed = ev {
            let _ = app_for_close.emit("mini-player-visibility", false);
        }
    });
    let _ = win.set_focus();
    let _ = app.emit("mini-player-visibility", true);
    Ok(true)
}

#[tauri::command]
async fn toggle_mini_player(app: AppHandle) -> Result<bool, String> {
    tokio::task::spawn_blocking(move || toggle_mini_player_window(&app))
        .await
        .map_err(|e| format!("Mini Player task failed: {e}"))?
}

#[tauri::command]
fn is_mini_player_open(app: AppHandle) -> bool {
    app.get_webview_window(MINI_PLAYER_WINDOW_LABEL).is_some()
}

fn compute_mini_player_bounds(
    video_mode: bool,
    requested_width: Option<f64>,
    requested_height: Option<f64>,
    monitor_logical_size: Option<(f64, f64)>,
) -> ((f64, f64), (f64, f64), (f64, f64)) {
    let (default_w, default_h, min_w, min_h, base_max_w, base_max_h) = if video_mode {
        (
            MINI_VIDEO_WIDTH,
            MINI_VIDEO_HEIGHT,
            MINI_VIDEO_MIN_WIDTH,
            MINI_VIDEO_MIN_HEIGHT,
            MINI_VIDEO_MAX_WIDTH,
            MINI_VIDEO_MAX_HEIGHT,
        )
    } else {
        (
            MINI_COMPACT_WIDTH,
            MINI_COMPACT_HEIGHT,
            MINI_COMPACT_MIN_WIDTH,
            MINI_COMPACT_HEIGHT,
            MINI_COMPACT_MAX_WIDTH,
            MINI_COMPACT_HEIGHT,
        )
    };

    let (max_w, max_h) = match monitor_logical_size {
        Some((mw, mh)) if mw.is_finite() && mh.is_finite() && mw > 0.0 && mh > 0.0 => {
            let avail_w = (mw - 32.0).max(min_w);
            let avail_h = (mh - 64.0).max(min_h);
            (
                base_max_w.min(avail_w).max(min_w),
                base_max_h.min(avail_h).max(min_h),
            )
        }
        _ => (base_max_w, base_max_h),
    };

    let target_w = requested_width
        .filter(|w| w.is_finite() && *w > 0.0)
        .unwrap_or(default_w)
        .clamp(min_w, max_w);
    let target_h = if video_mode {
        requested_height
            .filter(|h| h.is_finite() && *h > 0.0)
            .unwrap_or(default_h)
            .clamp(min_h, max_h)
    } else {
        MINI_COMPACT_HEIGHT
    };

    ((target_w, target_h), (min_w, min_h), (max_w, max_h))
}

#[tauri::command]
fn set_mini_player_mode(
    app: AppHandle,
    video_mode: bool,
    width: Option<f64>,
    height: Option<f64>,
) -> Result<(), String> {
    let Some(win) = app.get_webview_window(MINI_PLAYER_WINDOW_LABEL) else {
        return Ok(());
    };

    let scale = win.scale_factor().unwrap_or(1.0).max(0.5);
    let cur_pos = win.outer_position().ok();
    let cur_size = win.outer_size().ok();
    let monitor = win
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| app.primary_monitor().ok().flatten());

    let monitor_logical_size = monitor.as_ref().map(|m| {
        let m_scale = m.scale_factor().max(0.5);
        let m_size = m.size();
        (
            m_size.width as f64 / m_scale,
            m_size.height as f64 / m_scale,
        )
    });

    let ((target_w, target_h), (min_w, min_h), (max_w, max_h)) =
        compute_mini_player_bounds(video_mode, width, height, monitor_logical_size);

    let next_pos = if let (Some(pos), Some(size)) = (cur_pos, cur_size) {
        let cur_x = pos.x as f64 / scale;
        let cur_y = pos.y as f64 / scale;
        let cur_w = size.width as f64 / scale;
        let cur_h = size.height as f64 / scale;

        // Anchor bottom-right corner so expanding upward into MV mode stays clear of the taskbar
        let mut x = cur_x + (cur_w - target_w);
        let mut y = cur_y + (cur_h - target_h);

        if let Some(m) = monitor {
            let m_scale = m.scale_factor().max(0.5);
            let m_pos = m.position();
            let m_size = m.size();
            let min_x = m_pos.x as f64 / m_scale + 12.0;
            let min_y = m_pos.y as f64 / m_scale + 12.0;
            let max_x = (m_pos.x as f64 + m_size.width as f64) / m_scale - target_w - 12.0;
            let max_y = (m_pos.y as f64 + m_size.height as f64) / m_scale - target_h - 48.0;
            if max_x >= min_x {
                x = x.clamp(min_x, max_x);
            }
            if max_y >= min_y {
                y = y.clamp(min_y, max_y);
            }
        }
        Some((x, y))
    } else {
        None
    };

    // Clear old size constraints before resizing so Windows doesn't clamp to the previous mode's bounds
    let _ = win.set_min_size(None::<tauri::Size>);
    let _ = win.set_max_size(None::<tauri::Size>);
    let _ = win.set_resizable(true);

    win.set_size(tauri::LogicalSize::new(target_w, target_h))
        .map_err(|e| format!("Failed resizing Mini Player: {e}"))?;
    if let Some((x, y)) = next_pos {
        let _ = win.set_position(tauri::LogicalPosition::new(x, y));
    }

    let _ = win.set_min_size(Some(tauri::Size::Logical(tauri::LogicalSize::new(
        min_w, min_h,
    ))));
    let _ = win.set_max_size(Some(tauri::Size::Logical(tauri::LogicalSize::new(
        max_w, max_h,
    ))));
    Ok(())
}

#[tauri::command]
fn focus_main_window(app: AppHandle) -> Result<(), String> {
    show_main_window(&app);
    Ok(())
}

#[tauri::command]
async fn save_queue_state(
    state: State<'_, AppState>,
    queue: PersistedQueue,
) -> Result<(), String> {
    state
        .db
        .save_queue_state(&queue)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn set_tray_tooltip(app: AppHandle, tooltip: String) -> Result<(), String> {
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        tray.set_tooltip(Some(tooltip))
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn show_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
        let _ = app.emit("window-visibility", true);
    }
}

pub fn wait_for_updater_parent_exit() {
    updater::wait_for_parent_pid_exit();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    updater::cleanup_stale_update_files();
    let data_dir = resolve_data_dir();
    let _log_guard = init_logging(&data_dir);
    info!("Starting Velune Desktop (data_dir={})", data_dir.display());

    let db_path = data_dir.join("velune.db");
    let cache_dir = data_dir.join("audio_cache");

    let db = match Database::open(&db_path) {
        Ok(db) => db,
        Err(err) => {
            let msg = format!(
                "Velune failed to open its local database at:\n{}\n\nError: {err}\n\nCheck logs in {}\\logs",
                db_path.display(),
                data_dir.display()
            );
            error!("{msg}");
            show_fatal_error_dialog("Velune — Startup Error", &msg);
            return;
        }
    };

    let http = build_http_client();
    let innertube = InnerTubeClient::new(http.clone());

    // Restore DPAPI-encrypted YouTube Music session on startup if available
    let restored_account = match load_session(&session_file_path(&data_dir)) {
        Ok(Some(stored)) => {
            tauri::async_runtime::block_on(
                innertube.set_auth_cookie(Some((&stored.cookie, &stored.auth_user))),
            );
            info!("Restored YouTube Music session for {}", stored.profile.name);
            Some(stored.profile)
        }
        Ok(None) => None,
        Err(err) => {
            warn!("Could not restore saved YouTube Music session: {err}");
            None
        }
    };

    let resolver = StreamResolver::new(innertube.clone(), http.clone());
    let lyrics = LyricsService::new(http.clone(), innertube.clone(), db.clone());
    let session_token = generate_session_token();

    let media_state = MediaServerState {
        http: http.clone(),
        db: db.clone(),
        resolver,
        cache_dir,
        session_token,
        in_flight_downloads: Arc::new(Mutex::new(HashSet::new())),
    };

    let media_port = match tauri::async_runtime::block_on(start_media_server(media_state.clone())) {
        Ok(port) => port,
        Err(err) => {
            let msg = format!(
                "Velune could not start its local audio cache server on 127.0.0.1.\n\nError: {err}\n\nCheck firewall/antivirus or logs in {}\\logs",
                data_dir.display()
            );
            error!("{msg}");
            show_fatal_error_dialog("Velune — Startup Error", &msg);
            return;
        }
    };

    let initial_hotkeys_enabled = db
        .load_settings()
        .map(|s| s.global_hotkeys_enabled)
        .unwrap_or(true);
    let discord_rpc = DiscordRpcManager::new();
    let hotkeys = GlobalHotkeyManager::new();
    let is_quitting = Arc::new(AtomicBool::new(false));
    let is_updating = Arc::new(AtomicBool::new(false));
    let app_state = AppState {
        http,
        innertube,
        db,
        lyrics,
        media_state,
        media_port,
        data_dir: data_dir.clone(),
        account: Arc::new(RwLock::new(restored_account)),
        discord_rpc,
        hotkeys,
        is_quitting: is_quitting.clone(),
        is_updating,
    };

    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            info!("Secondary launch detected — focusing existing Velune window");
            show_main_window(app);
        }))
        .manage(app_state)
        .setup(move |app| {
            let state = app.state::<AppState>();
            state
                .hotkeys
                .set_enabled(app.handle(), initial_hotkeys_enabled);

            let show_item = MenuItemBuilder::with_id("show", "Open Velune").build(app)?;
            let mini_item =
                MenuItemBuilder::with_id("mini_player", "Toggle Mini Player").build(app)?;
            let play_pause_item =
                MenuItemBuilder::with_id("play_pause", "Play / Pause").build(app)?;
            let prev_item = MenuItemBuilder::with_id("prev", "Previous").build(app)?;
            let next_item = MenuItemBuilder::with_id("next", "Next").build(app)?;
            let quit_item = MenuItemBuilder::with_id("quit", "Quit Velune").build(app)?;

            let menu = MenuBuilder::new(app)
                .item(&show_item)
                .item(&mini_item)
                .separator()
                .item(&play_pause_item)
                .item(&prev_item)
                .item(&next_item)
                .separator()
                .item(&quit_item)
                .build()?;

            let mut tray_builder = TrayIconBuilder::with_id(TRAY_ID)
                .menu(&menu)
                .tooltip("Velune")
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "show" => show_main_window(app),
                    "mini_player" => {
                        let handle = app.clone();
                        std::thread::spawn(move || {
                            let _ = toggle_mini_player_window(&handle);
                        });
                    }
                    "play_pause" => {
                        let _ = app.emit("tray-media", "toggle");
                    }
                    "prev" => {
                        let _ = app.emit("tray-media", "prev");
                    }
                    "next" => {
                        let _ = app.emit("tray-media", "next");
                    }
                    "quit" => {
                        let state = app.state::<AppState>();
                        state.is_quitting.store(true, Ordering::SeqCst);
                        state.hotkeys.shutdown();
                        let rpc = state.discord_rpc.clone();
                        tauri::async_runtime::spawn(async move {
                            rpc.disconnect().await;
                        });
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon);
            }

            tray_builder.build(app)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == MINI_PLAYER_WINDOW_LABEL {
                if let WindowEvent::Destroyed = event {
                    let _ = window.app_handle().emit("mini-player-visibility", false);
                }
                return;
            }
            if window.label() != "main" {
                return;
            }
            match event {
                WindowEvent::CloseRequested { api, .. } => {
                    let state = window.state::<AppState>();
                    if state.is_quitting.load(Ordering::SeqCst) {
                        return;
                    }
                    let keep_in_tray = state
                        .db
                        .load_settings()
                        .map(|s| s.minimize_to_tray)
                        .unwrap_or(true);
                    if keep_in_tray {
                        api.prevent_close();
                        let _ = window.hide();
                        let _ = window.app_handle().emit("window-visibility", false);
                    } else {
                        state.hotkeys.shutdown();
                        let rpc = state.discord_rpc.clone();
                        tauri::async_runtime::spawn(async move {
                            rpc.disconnect().await;
                        });
                        if let Some(mini) = window.app_handle().get_webview_window(MINI_PLAYER_WINDOW_LABEL) {
                            let _ = mini.close();
                        }
                    }
                }
                WindowEvent::Resized(size) => {
                    let visible =
                        size.width > 0 && size.height > 0 && window.is_visible().unwrap_or(true);
                    let _ = window.app_handle().emit("window-visibility", visible);
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_bootstrap,
            get_home,
            get_home_continuation,
            get_explore,
            get_search_suggestions,
            search_music,
            search_music_continuation,
            get_album,
            get_playlist,
            get_playlist_continuation,
            get_artist,
            get_up_next,
            resolve_track_stream,
            resolve_track_video,
            download_track_offline,
            remove_cached_track,
            get_cache_summary,
            clear_unpinned_cache,
            get_lyrics,
            toggle_like,
            get_liked_tracks,
            list_playlists,
            create_playlist,
            rename_playlist,
            delete_playlist,
            get_local_playlist_detail,
            add_track_to_playlist,
            remove_track_from_playlist,
            reorder_playlist_track,
            record_play,
            get_history,
            clear_history,
            get_listening_stats,
            save_settings,
            save_queue_state,
            set_tray_tooltip,
            get_sponsor_segments,
            update_discord_presence,
            get_discord_rpc_status,
            validate_listenbrainz_token,
            submit_listenbrainz_listen,
            get_listenbrainz_friends_feed,
            save_share_card_png,
            check_for_updates,
            install_update,
            open_external_url,
            toggle_mini_player,
            is_mini_player_open,
            set_mini_player_mode,
            focus_main_window,
            open_ytm_login_window,
            complete_ytm_login_from_window,
            login_ytm_with_cookie,
            logout_ytm,
            get_ytm_account,
            sync_ytm_library,
        ]);

    if let Err(err) = builder.run(tauri::generate_context!()) {
        let msg = format!(
            "Velune encountered a runtime error:\n{err}\n\nCheck logs in {}\\logs",
            data_dir.display()
        );
        error!("{msg}");
        show_fatal_error_dialog("Velune — Runtime Error", &msg);
    }
}

#[cfg(test)]
mod share_card_tests {
    use super::*;

    #[test]
    fn decodes_valid_base64_png_header_and_rejects_invalid() {
        // 8-byte PNG signature encoded in standard base64
        let decoded = decode_base64_standard("iVBORw0KGgo=").unwrap();
        assert_eq!(&decoded, b"\x89PNG\r\n\x1a\n");
        assert!(decode_base64_standard("not-valid!").is_err());
        assert!(decode_base64_standard("").is_err());
    }
}

#[cfg(test)]
mod live_tests {
    use super::*;

    #[tokio::test]
    #[ignore]
    async fn live_smoke_innertube_stream_and_lyrics() {
        let http = build_http_client();
        let innertube = InnerTubeClient::new(http.clone());

        let home = innertube.get_home().await.expect("get_home failed");
        println!(
            "HOME sections: {} | continuation={:?}",
            home.sections.len(),
            home.continuation.is_some()
        );
        assert!(!home.sections.is_empty(), "expected non-empty home sections");

        let search = innertube
            .search("Nujabes Feather", "songs")
            .await
            .expect("search failed");
        println!(
            "SEARCH sections: {} | continuation={:?}",
            search.sections.len(),
            search.continuation.is_some()
        );
        if let Some(ref cont) = search.continuation {
            let page2 = innertube
                .search_continuation("Nujabes Feather", "songs", cont)
                .await
                .expect("search_continuation failed");
            println!("SEARCH PAGE 2 sections: {}", page2.sections.len());
        }

        let first_track = search
            .sections
            .iter()
            .flat_map(|s| s.items.iter())
            .find_map(|item| match item {
                crate::models::BrowseItem::Song { track } => Some(track.clone()),
                _ => None,
            })
            .expect("expected at least one song from search");
        println!(
            "SEARCH hit: {} - {} ({})",
            first_track.video_id,
            first_track.title,
            first_track.artist_display()
        );

        let resolver = StreamResolver::new(innertube.clone(), http.clone());
        let stream = resolver
            .resolve_upstream(&first_track.video_id, false)
            .await
            .expect("stream resolution failed");
        println!(
            "STREAM resolved via {} | mime={} | kbps={:?} | loudness_db={:?}",
            stream.source, stream.mime_type, stream.bitrate_kbps, stream.loudness_db
        );

        // Test direct MV resolution (IVE - I AM Official MV)
        let mv_track = Track {
            video_id: "6ZUIwj3FgUY".to_string(),
            title: "I AM".to_string(),
            artists: vec![crate::models::ArtistRef {
                name: "IVE".to_string(),
                browse_id: None,
            }],
            album: None,
            duration_seconds: Some(184),
            thumbnail: String::new(),
            is_explicit: false,
        };
        let (mv_vid, mv_cp) = resolver
            .resolve_video_for_track(&mv_track, 720)
            .await
            .expect("direct MV video resolution failed");
        println!(
            "VIDEO(MV) resolved via {} | id={} | counterpart={} | {}x{} | mime={}",
            mv_vid.source,
            mv_vid.video_id,
            mv_cp,
            mv_vid.width.unwrap_or(0),
            mv_vid.height.unwrap_or(0),
            mv_vid.mime_type
        );
        assert!(!mv_cp, "Direct MV should not be marked as counterpart");

        // Test Art Track -> Official MV counterpart lookup (IVE - I AM Topic Art Track)
        let atv_track = Track {
            video_id: "a0LmdjshiAQ".to_string(),
            title: "I AM".to_string(),
            artists: vec![crate::models::ArtistRef {
                name: "IVE".to_string(),
                browse_id: None,
            }],
            album: None,
            duration_seconds: Some(184),
            thumbnail: String::new(),
            is_explicit: false,
        };
        let (vid, is_cp) = resolver
            .resolve_video_for_track(&atv_track, 720)
            .await
            .expect("art-track counterpart video resolution failed");
        println!(
            "VIDEO(ATV->MV) resolved via {} | id={} | counterpart={} | {}x{} | mime={}",
            vid.source,
            vid.video_id,
            is_cp,
            vid.width.unwrap_or(0),
            vid.height.unwrap_or(0),
            vid.mime_type
        );
        assert!(is_cp, "Art Track should resolve via MV counterpart");
        assert_ne!(vid.video_id, atv_track.video_id);

        // Regression test: IVE - ELEVEN (0EK_M2taRIM) & Hearts2Hearts - STYLE (D3tUvbqOAAY)
        // Must pick playable official MVs rather than unavailable third-party collab MVs.
        let eleven_track = Track {
            video_id: "0EK_M2taRIM".to_string(),
            title: "ELEVEN".to_string(),
            artists: vec![crate::models::ArtistRef {
                name: "IVE".to_string(),
                browse_id: None,
            }],
            album: None,
            duration_seconds: Some(179),
            thumbnail: String::new(),
            is_explicit: false,
        };
        let (eleven_vid, eleven_cp) = resolver
            .resolve_video_for_track(&eleven_track, 720)
            .await
            .expect("IVE ELEVEN video resolution failed");
        println!(
            "VIDEO(ELEVEN) resolved via {} | id={} | counterpart={} | {}x{}",
            eleven_vid.source,
            eleven_vid.video_id,
            eleven_cp,
            eleven_vid.width.unwrap_or(0),
            eleven_vid.height.unwrap_or(0)
        );
        assert!(eleven_cp);
        assert_eq!(eleven_vid.video_id, "--FmExEAsM8");

        let style_track = Track {
            video_id: "D3tUvbqOAAY".to_string(),
            title: "STYLE".to_string(),
            artists: vec![crate::models::ArtistRef {
                name: "Hearts2Hearts".to_string(),
                browse_id: None,
            }],
            album: None,
            duration_seconds: Some(210),
            thumbnail: String::new(),
            is_explicit: false,
        };
        let (style_vid, style_cp) = resolver
            .resolve_video_for_track(&style_track, 720)
            .await
            .expect("Hearts2Hearts STYLE video resolution failed");
        println!(
            "VIDEO(STYLE) resolved via {} | id={} | counterpart={} | {}x{}",
            style_vid.source,
            style_vid.video_id,
            style_cp,
            style_vid.width.unwrap_or(0),
            style_vid.height.unwrap_or(0)
        );
        assert!(style_cp);
        assert_eq!(style_vid.video_id, "n7kFRxFIPrI");

        let db = Database::open_in_memory().unwrap();

        // Test cold-start visitorData auto-bootstrap on a fresh InnerTubeClient (no prior Home/Search)
        let cold_innertube = InnerTubeClient::new(http.clone());
        let cold_meta = cold_innertube
            .fetch_player_metadata(&first_track.video_id)
            .await
            .expect("cold-start player metadata failed");
        assert!(
            cold_meta.direct_audio.is_some(),
            "cold-start player resolution should obtain visitorData and return direct audio"
        );
        println!(
            "COLD_START_PLAYER ok | mime={}",
            cold_meta.direct_audio.as_ref().unwrap().mime_type
        );

        // Test full 2 MB chunked background cache download & local HTTP video/audio Range proxy
        let tmp_cache = std::env::temp_dir().join(format!(
            "velune_live_cache_{}",
            uuid::Uuid::new_v4().simple()
        ));
        let media_state = MediaServerState {
            http: http.clone(),
            db: db.clone(),
            resolver: resolver.clone(),
            cache_dir: tmp_cache.clone(),
            session_token: cache_server::generate_session_token(),
            in_flight_downloads: Arc::new(tokio::sync::Mutex::new(HashSet::new())),
        };
        let port = cache_server::start_media_server(media_state.clone())
            .await
            .expect("media server start failed");

        let t0 = std::time::Instant::now();
        let cached_row = cache_server::download_and_pin_track(&media_state, &first_track)
            .await
            .expect("chunked audio download failed");
        println!(
            "CHUNKED_DOWNLOAD ok | {} bytes in {:.2}s | mime={}",
            cached_row.size_bytes,
            t0.elapsed().as_secs_f64(),
            cached_row.mime_type
        );
        assert!(cached_row.size_bytes > 100_000);

        // Verify local /video/{id} proxy serves bounded 206 Partial Content quickly
        // Use a no_proxy client for loopback 127.0.0.1 just like WebView2 does.
        let local_http = reqwest::Client::builder()
            .no_proxy()
            .build()
            .expect("local loopback http client failed");
        let t1 = std::time::Instant::now();
        let vid_proxy_url = format!(
            "http://127.0.0.1:{port}/video/{}?token={}",
            mv_vid.video_id, media_state.session_token
        );
        let vid_resp = local_http
            .get(&vid_proxy_url)
            .header("Range", "bytes=0-")
            .send()
            .await
            .expect("local video proxy request failed");
        let vid_status = vid_resp.status().as_u16();
        let vid_cr = vid_resp
            .headers()
            .get("content-range")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_string();
        let vid_bytes = vid_resp.bytes().await.expect("local video proxy body failed");
        println!(
            "VIDEO_PROXY | HTTP {} | {} bytes in {:.2}s | Content-Range={}",
            vid_status,
            vid_bytes.len(),
            t1.elapsed().as_secs_f64(),
            vid_cr
        );
        if vid_status != 206 {
            println!("VIDEO_PROXY body: {}", String::from_utf8_lossy(&vid_bytes));
        }
        assert_eq!(vid_status, 206);
        assert_eq!(vid_bytes.len(), 6 * 1024 * 1024);

        let _ = std::fs::remove_dir_all(&tmp_cache);

        let lyrics_svc = LyricsService::new(http, innertube, db);
        let lyr = lyrics_svc
            .get_lyrics(
                &first_track.video_id,
                &first_track.title,
                &first_track.artist_display(),
                first_track.album.as_ref().map(|a| a.name.as_str()),
                first_track.duration_seconds,
                "auto",
                None,
            )
            .await;
        println!(
            "LYRICS provider={} | synced={} | lines={}",
            lyr.provider,
            lyr.synced,
            lyr.lines.len()
        );

        let yt_lyr = lyrics_svc
            .get_lyrics(
                &first_track.video_id,
                &first_track.title,
                &first_track.artist_display(),
                first_track.album.as_ref().map(|a| a.name.as_str()),
                first_track.duration_seconds,
                "ytmusic",
                None,
            )
            .await;
        println!(
            "LYRICS(ytmusic) provider={} | synced={} | lines={} | has_plain={}",
            yt_lyr.provider,
            yt_lyr.synced,
            yt_lyr.lines.len(),
            yt_lyr.plain.is_some()
        );
    }

    #[test]
    fn mini_player_bounds_clamp_modes_and_small_monitors() {
        let (mv_def, mv_min, mv_max) =
            compute_mini_player_bounds(true, None, None, Some((1920.0, 1080.0)));
        assert_eq!(mv_def, (MINI_VIDEO_WIDTH, MINI_VIDEO_HEIGHT));
        assert_eq!(mv_min, (MINI_VIDEO_MIN_WIDTH, MINI_VIDEO_MIN_HEIGHT));
        assert_eq!(mv_max, (MINI_VIDEO_MAX_WIDTH, MINI_VIDEO_MAX_HEIGHT));

        let (mv_clamped, _, mv_small_max) = compute_mini_player_bounds(
            true,
            Some(2000.0),
            Some(1200.0),
            Some((1024.0, 600.0)),
        );
        assert_eq!(mv_small_max, (992.0, 536.0));
        assert_eq!(mv_clamped, (992.0, 536.0));

        let (mv_bad, _, _) = compute_mini_player_bounds(
            true,
            Some(f64::NAN),
            Some(-10.0),
            Some((1920.0, 1080.0)),
        );
        assert_eq!(mv_bad, (MINI_VIDEO_WIDTH, MINI_VIDEO_HEIGHT));

        let (compact_custom, compact_min, compact_max) = compute_mini_player_bounds(
            false,
            Some(500.0),
            Some(400.0),
            Some((1920.0, 1080.0)),
        );
        assert_eq!(compact_custom, (500.0, MINI_COMPACT_HEIGHT));
        assert_eq!(compact_min, (MINI_COMPACT_MIN_WIDTH, MINI_COMPACT_HEIGHT));
        assert_eq!(compact_max, (MINI_COMPACT_MAX_WIDTH, MINI_COMPACT_HEIGHT));
    }
}
