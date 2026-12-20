use crate::innertube::InnerTubeClient;
use crate::lyrics::clean_song_title;
use crate::models::{BrowseItem, Track};
use serde_json::Value;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, Instant};
use thiserror::Error;
use tokio::process::Command;
use tokio::sync::RwLock;
use tracing::{info, warn};

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

#[derive(Debug, Error)]
pub enum StreamResolveError {
    #[error("no playable audio stream could be resolved for {0}: {1}")]
    Unavailable(String, String),
}

#[derive(Debug, Clone)]
pub struct UpstreamStream {
    pub url: String,
    pub mime_type: String,
    pub bitrate_kbps: Option<u32>,
    pub loudness_db: Option<f64>,
    pub duration_seconds: Option<u32>,
    pub source: String, // "innertube" | "yt-dlp"
    pub headers: HashMap<String, String>,
    pub resolved_at: Instant,
}

#[derive(Debug, Clone)]
pub struct UpstreamVideoStream {
    pub video_id: String,
    pub url: String,
    pub mime_type: String,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub fps: Option<u32>,
    pub bitrate_kbps: Option<u32>,
    pub duration_seconds: Option<u32>,
    pub source: String, // "innertube" | "yt-dlp"
    pub headers: HashMap<String, String>,
    pub resolved_at: Instant,
}

#[derive(Clone)]
pub struct StreamResolver {
    innertube: InnerTubeClient,
    http: reqwest::Client,
    yt_dlp_path: Option<PathBuf>,
    memory_cache: Arc<RwLock<HashMap<String, UpstreamStream>>>,
    video_memory_cache: Arc<RwLock<HashMap<String, UpstreamVideoStream>>>,
    counterpart_cache: Arc<RwLock<HashMap<String, (String, bool)>>>,
}

impl StreamResolver {
    pub fn new(innertube: InnerTubeClient, http: reqwest::Client) -> Self {
        let yt_dlp_path = detect_yt_dlp();
        info!("yt-dlp detected path: {:?}", yt_dlp_path);
        Self {
            innertube,
            http,
            yt_dlp_path,
            memory_cache: Arc::new(RwLock::new(HashMap::new())),
            video_memory_cache: Arc::new(RwLock::new(HashMap::new())),
            counterpart_cache: Arc::new(RwLock::new(HashMap::new())),
        }
    }

    pub fn yt_dlp_path_string(&self) -> Option<String> {
        self.yt_dlp_path.as_ref().map(|p| p.display().to_string())
    }

    pub async fn resolve_upstream(
        &self,
        video_id: &str,
        force_refresh: bool,
    ) -> Result<UpstreamStream, StreamResolveError> {
        if !force_refresh {
            let guard = self.memory_cache.read().await;
            if let Some(entry) = guard.get(video_id) {
                if entry.resolved_at.elapsed() < Duration::from_secs(45 * 60) {
                    return Ok(entry.clone());
                }
            }
        }

        let mut loudness_db = None;
        let mut duration_seconds = None;
        let mut last_error: String;

        // Tier 1: Fast direct InnerTube /player resolution
        match self.innertube.fetch_player_metadata(video_id).await {
            Ok(meta) => {
                loudness_db = meta.loudness_db;
                duration_seconds = meta.duration_seconds;

                if let Some(direct) = meta.direct_audio {
                    if self.probe_stream_url(&direct.url, &HashMap::new()).await {
                        let stream = UpstreamStream {
                            url: direct.url,
                            mime_type: direct.mime_type,
                            bitrate_kbps: direct.bitrate_kbps,
                            loudness_db: direct.loudness_db.or(loudness_db),
                            duration_seconds: direct.duration_seconds.or(duration_seconds),
                            source: "innertube".to_string(),
                            headers: HashMap::new(),
                            resolved_at: Instant::now(),
                        };
                        self.memory_cache
                            .write()
                            .await
                            .insert(video_id.to_string(), stream.clone());
                        return Ok(stream);
                    } else {
                        last_error = "InnerTube direct stream probe rejected by CDN".to_string();
                    }
                } else {
                    last_error = "InnerTube returned ciphered or empty formats".to_string();
                }
            }
            Err(err) => {
                last_error = format!("InnerTube player error: {err}");
            }
        }

        // Tier 2: yt-dlp fallback for signature cipher / throttling / PoToken resilience
        if let Some(yt_dlp) = &self.yt_dlp_path {
            match self
                .resolve_via_yt_dlp(yt_dlp, video_id, loudness_db, duration_seconds)
                .await
            {
                Ok(stream) => {
                    self.memory_cache
                        .write()
                        .await
                        .insert(video_id.to_string(), stream.clone());
                    return Ok(stream);
                }
                Err(err) => {
                    warn!("yt-dlp fallback failed for {video_id}: {err}");
                    last_error = format!("{last_error}; yt-dlp: {err}");
                }
            }
        } else {
            last_error = format!("{last_error}; yt-dlp not found on PATH");
        }

        Err(StreamResolveError::Unavailable(
            video_id.to_string(),
            last_error,
        ))
    }

    pub fn video_cache_key(video_id: &str, max_height: u32) -> String {
        format!("{video_id}@{max_height}")
    }

    /// Resolves a playable YouTube video stream for `track`.
    /// - If `track.video_id` is already a real video (OMV/UGC, non-square), uses it directly for exact lip-sync.
    /// - If `track.video_id` is a static Art Track (ATV), resolves YouTube Music's official MV counterpart
    ///   via `/next`, falling back to a YouTube Music `videos` search.
    pub async fn resolve_video_for_track(
        &self,
        track: &Track,
        max_height: u32,
    ) -> Result<(UpstreamVideoStream, bool), StreamResolveError> {
        // Fast path: previously mapped track -> video_id
        if let Some((mapped_id, is_counterpart)) = self
            .counterpart_cache
            .read()
            .await
            .get(&track.video_id)
            .cloned()
        {
            if let Ok(stream) = self.resolve_video_by_id(&mapped_id, max_height, false).await {
                return Ok((stream, is_counterpart));
            }
        }

        // Step 1: Check whether `track.video_id` itself is a real video (not a square ATV cover)
        let mut is_art_track = false;
        if let Ok(meta) = self
            .innertube
            .fetch_video_player_metadata(&track.video_id, max_height)
            .await
        {
            is_art_track = meta.is_art_track;
            if !meta.is_art_track {
                if let Some(direct) = meta.direct_video {
                    if !is_square_art_video(direct.width, direct.height)
                        && self.probe_stream_url(&direct.url, &HashMap::new()).await
                    {
                        let stream = UpstreamVideoStream {
                            video_id: track.video_id.clone(),
                            url: direct.url,
                            mime_type: direct.mime_type,
                            width: direct.width,
                            height: direct.height,
                            fps: direct.fps,
                            bitrate_kbps: direct.bitrate_kbps,
                            duration_seconds: direct.duration_seconds.or(meta.duration_seconds),
                            source: "innertube".to_string(),
                            headers: HashMap::new(),
                            resolved_at: Instant::now(),
                        };
                        self.video_memory_cache
                            .write()
                            .await
                            .insert(Self::video_cache_key(&track.video_id, max_height), stream.clone());
                        self.counterpart_cache
                            .write()
                            .await
                            .insert(track.video_id.clone(), (track.video_id.clone(), false));
                        return Ok((stream, false));
                    } else if is_square_art_video(direct.width, direct.height) {
                        is_art_track = true;
                    }
                }
            }
        }

        // Step 2: Art Track -> look up official MV counterpart (/next + ranked videos search in parallel)
        if is_art_track {
            return self.resolve_mv_counterpart(track, max_height).await;
        }

        // Step 3: Non-ATV video whose direct InnerTube URL was ciphered (or metadata unavailable) -> yt-dlp
        let stream = self
            .resolve_video_by_id(&track.video_id, max_height, false)
            .await?;

        // Defense in depth: if yt-dlp returned a square static Art Track video (e.g. 480x480),
        // treat it as an Art Track and resolve the real widescreen Official MV counterpart instead.
        if is_square_art_video(stream.width, stream.height) {
            info!(
                "Track {} resolved to square {:?}x{:?} Art Track video; searching official MV counterpart",
                track.video_id, stream.width, stream.height
            );
            return self.resolve_mv_counterpart(track, max_height).await;
        }

        self.counterpart_cache
            .write()
            .await
            .insert(track.video_id.clone(), (track.video_id.clone(), false));
        Ok((stream, false))
    }

    async fn resolve_mv_counterpart(
        &self,
        track: &Track,
        max_height: u32,
    ) -> Result<(UpstreamVideoStream, bool), StreamResolveError> {
        let (cp_id, searched_ids) = tokio::join!(
            self.innertube.get_mv_counterpart(&track.video_id),
            self.search_official_mv_candidates(track)
        );
        let mut candidates: Vec<String> = Vec::new();
        if let Some(id) = cp_id {
            candidates.push(id);
        }
        for id in searched_ids {
            if !candidates.contains(&id) {
                candidates.push(id);
            }
        }

        let mut last_err: Option<StreamResolveError> = None;
        for mv_id in candidates.into_iter().take(4) {
            match self.resolve_video_by_id(&mv_id, max_height, false).await {
                Ok(stream) => {
                    if is_square_art_video(stream.width, stream.height) {
                        warn!(
                            "Skipping square {:?}x{:?} MV candidate {mv_id} for {}",
                            stream.width, stream.height, track.video_id
                        );
                        continue;
                    }
                    self.counterpart_cache
                        .write()
                        .await
                        .insert(track.video_id.clone(), (mv_id, true));
                    return Ok((stream, true));
                }
                Err(err) => {
                    warn!("MV candidate {mv_id} for {} failed: {err}", track.video_id);
                    last_err = Some(err);
                }
            }
        }

        Err(last_err.unwrap_or_else(|| {
            StreamResolveError::Unavailable(
                track.video_id.clone(),
                "No music video available for this track".to_string(),
            )
        }))
    }

    pub async fn resolve_video_by_id(
        &self,
        video_id: &str,
        max_height: u32,
        force_refresh: bool,
    ) -> Result<UpstreamVideoStream, StreamResolveError> {
        let cache_key = Self::video_cache_key(video_id, max_height);
        if !force_refresh {
            let guard = self.video_memory_cache.read().await;
            if let Some(entry) = guard.get(&cache_key) {
                if entry.resolved_at.elapsed() < Duration::from_secs(45 * 60) {
                    return Ok(entry.clone());
                }
            }
        }

        let mut last_error: String;

        // Tier 1: Direct InnerTube /player video format
        match self
            .innertube
            .fetch_video_player_metadata(video_id, max_height)
            .await
        {
            Ok(meta) => {
                if let Some(direct) = meta.direct_video {
                    if self.probe_stream_url(&direct.url, &HashMap::new()).await {
                        let stream = UpstreamVideoStream {
                            video_id: video_id.to_string(),
                            url: direct.url,
                            mime_type: direct.mime_type,
                            width: direct.width,
                            height: direct.height,
                            fps: direct.fps,
                            bitrate_kbps: direct.bitrate_kbps,
                            duration_seconds: direct.duration_seconds.or(meta.duration_seconds),
                            source: "innertube".to_string(),
                            headers: HashMap::new(),
                            resolved_at: Instant::now(),
                        };
                        self.video_memory_cache
                            .write()
                            .await
                            .insert(cache_key.clone(), stream.clone());
                        return Ok(stream);
                    } else {
                        last_error = "InnerTube video stream probe rejected by CDN".to_string();
                    }
                } else {
                    last_error = "InnerTube returned no direct video formats".to_string();
                }
            }
            Err(err) => {
                last_error = format!("InnerTube video player error: {err}");
            }
        }

        // Tier 2: yt-dlp video fallback
        if let Some(yt_dlp) = &self.yt_dlp_path {
            match self
                .resolve_video_via_yt_dlp(yt_dlp, video_id, max_height)
                .await
            {
                Ok(stream) => {
                    self.video_memory_cache
                        .write()
                        .await
                        .insert(cache_key, stream.clone());
                    return Ok(stream);
                }
                Err(err) => {
                    warn!("yt-dlp video fallback failed for {video_id}: {err}");
                    last_error = format!("{last_error}; yt-dlp: {err}");
                }
            }
        } else {
            last_error = format!("{last_error}; yt-dlp not found on PATH");
        }

        Err(StreamResolveError::Unavailable(
            video_id.to_string(),
            last_error,
        ))
    }

    async fn search_official_mv_candidates(&self, track: &Track) -> Vec<String> {
        let clean = clean_song_title(&track.title);
        let artist = track.artist_display();
        let primary_query = format!("{artist} {clean} MV").trim().to_string();
        let fallback_query = format!("{artist} {clean}").trim().to_string();

        let (primary_scored, fallback_scored) = if !fallback_query.is_empty() && fallback_query != primary_query {
            tokio::join!(
                self.search_mv_candidates_for_query(track, &primary_query),
                self.search_mv_candidates_for_query(track, &fallback_query)
            )
        } else {
            (
                self.search_mv_candidates_for_query(track, &primary_query).await,
                Vec::new(),
            )
        };

        let mut best_by_id: HashMap<String, (i32, usize)> = HashMap::new();
        for (score, rank, id) in primary_scored.into_iter().chain(fallback_scored) {
            best_by_id
                .entry(id)
                .and_modify(|e| {
                    if score > e.0 || (score == e.0 && rank < e.1) {
                        *e = (score, rank);
                    }
                })
                .or_insert((score, rank));
        }

        let mut merged: Vec<(i32, usize, String)> = best_by_id
            .into_iter()
            .map(|(id, (score, rank))| (score, rank, id))
            .collect();
        merged.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
        merged.into_iter().map(|(_, _, id)| id).collect()
    }

    async fn search_mv_candidates_for_query(
        &self,
        track: &Track,
        query: &str,
    ) -> Vec<(i32, usize, String)> {
        let Ok(res) = self.innertube.search(query, "videos").await else {
            return Vec::new();
        };

        let artist_lower = track
            .artists
            .first()
            .map(|a| a.name.to_lowercase())
            .unwrap_or_default();

        let mut scored: Vec<(i32, usize, String)> = Vec::new();
        let mut rank: usize = 0;

        for sec in &res.sections {
            for item in &sec.items {
                if let BrowseItem::Song { track: cand } = item {
                    if cand.video_id.is_empty() || cand.video_id == track.video_id {
                        continue;
                    }
                    let current_rank = rank;
                    rank += 1;

                    let t_low = cand.title.to_lowercase();
                    let a_low = cand.artist_display().to_lowercase();
                    let Some(title_score) = title_matches_track(&cand.title, &track.title) else {
                        continue;
                    };
                    let mut score: i32 = title_score;

                    if !artist_lower.is_empty() {
                        if a_low == artist_lower {
                            score += 6;
                        } else if a_low.contains(&artist_lower) {
                            score += 4;
                        } else if t_low.contains(&artist_lower) {
                            score += 2;
                        }
                    }

                    // Favor top YouTube Music relevance ranking
                    if current_rank == 0 {
                        score += 4;
                    } else if current_rank == 1 {
                        score += 2;
                    }

                    if t_low.contains("official music video") || t_low.contains("official mv") {
                        score += 2;
                    } else if t_low.contains("mv") || t_low.contains("m/v") || t_low.contains("music video") {
                        score += 1;
                    }

                    if let (Some(want_dur), Some(cand_dur)) =
                        (track.duration_seconds, cand.duration_seconds)
                    {
                        if cand_dur < 60 && want_dur >= 90 {
                            score -= 12; // Reject short teasers/trailers
                        } else {
                            let diff = (want_dur as i32 - cand_dur as i32).abs();
                            if diff <= 30 {
                                score += 4;
                            } else if diff > 90 {
                                score -= 4;
                            }
                        }
                    }

                    if t_low.contains("cover")
                        || t_low.contains("reaction")
                        || t_low.contains("karaoke")
                        || t_low.contains("lyrics")
                        || t_low.contains("teaser")
                        || t_low.contains("instrumental")
                        || t_low.contains("fancam")
                        || t_low.contains("concert")
                        || t_low.contains("tour in ")
                        || t_low.contains("remix")
                        || t_low.contains("pixel")
                        || t_low.contains("but only")
                        || t_low.contains("432hz")
                        || t_low.contains("slowed")
                        || t_low.contains("sped up")
                        || t_low.contains("nightcore")
                        || t_low.contains("8d audio")
                    {
                        score -= 10;
                    }

                    if score >= 6 {
                        scored.push((score, current_rank, cand.video_id.clone()));
                    }
                }
            }
        }

        scored
    }

    async fn resolve_video_via_yt_dlp(
        &self,
        yt_dlp: &PathBuf,
        video_id: &str,
        max_height: u32,
    ) -> Result<UpstreamVideoStream, String> {
        let target_url = format!("https://www.youtube.com/watch?v={video_id}");
        let fmt_selector = format!(
            "bestvideo[height<={max_height}][vcodec^=avc1][ext=mp4]/bestvideo[height<={max_height}][ext=mp4]/bestvideo[height<={max_height}]/best[height<={max_height}][ext=mp4]/best"
        );
        let mut cmd = Command::new(yt_dlp);
        cmd.args([
            "-f",
            &fmt_selector,
            "--no-playlist",
            "--no-warnings",
            "--dump-single-json",
            &target_url,
        ]);

        #[cfg(target_os = "windows")]
        {
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        let output = cmd
            .output()
            .await
            .map_err(|e| format!("failed spawning yt-dlp: {e}"))?;

        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            return Err(stderr.trim().to_string());
        }

        let json: Value = serde_json::from_slice(&output.stdout)
            .map_err(|e| format!("invalid yt-dlp JSON: {e}"))?;

        let url = json
            .get("url")
            .and_then(|v| v.as_str())
            .filter(|s| s.starts_with("https://") || s.starts_with("http://"))
            .ok_or_else(|| "yt-dlp output missing playable video url".to_string())?
            .to_string();

        let ext = json.get("ext").and_then(|v| v.as_str()).unwrap_or("mp4");
        let mime_type = match ext {
            "webm" => "video/webm".to_string(),
            _ => "video/mp4".to_string(),
        };

        let width = json.get("width").and_then(|v| v.as_u64()).map(|v| v as u32);
        let height = json.get("height").and_then(|v| v.as_u64()).map(|v| v as u32);
        let fps = json
            .get("fps")
            .and_then(|v| v.as_f64())
            .map(|v| v.round() as u32);
        let bitrate_kbps = json
            .get("vbr")
            .or_else(|| json.get("tbr"))
            .and_then(|v| v.as_f64())
            .map(|b| b.round() as u32);
        let duration_seconds = json
            .get("duration")
            .and_then(|v| v.as_f64())
            .map(|d| d.round() as u32);

        let mut headers = HashMap::new();
        if let Some(hdr_map) = json.get("http_headers").and_then(|v| v.as_object()) {
            for (k, v) in hdr_map {
                if let Some(val_str) = v.as_str() {
                    headers.insert(k.clone(), val_str.to_string());
                }
            }
        }

        Ok(UpstreamVideoStream {
            video_id: video_id.to_string(),
            url,
            mime_type,
            width,
            height,
            fps,
            bitrate_kbps,
            duration_seconds,
            source: "yt-dlp".to_string(),
            headers,
            resolved_at: Instant::now(),
        })
    }

    async fn probe_stream_url(&self, url: &str, headers: &HashMap<String, String>) -> bool {
        let mut req = self.http.get(url).header("Range", "bytes=0-1");
        for (k, v) in headers {
            req = req.header(k.as_str(), v.as_str());
        }
        match req.send().await {
            Ok(resp) => resp.status().is_success() || resp.status().as_u16() == 206,
            Err(_) => false,
        }
    }

    async fn resolve_via_yt_dlp(
        &self,
        yt_dlp: &PathBuf,
        video_id: &str,
        loudness_db: Option<f64>,
        fallback_duration: Option<u32>,
    ) -> Result<UpstreamStream, String> {
        let target_url = format!("https://music.youtube.com/watch?v={video_id}");
        let mut cmd = Command::new(yt_dlp);
        #[cfg(target_os = "macos")]
        const AUDIO_FMT_SELECTOR: &str = "bestaudio[ext=m4a]/bestaudio[acodec^=mp4a]/bestaudio";
        #[cfg(not(target_os = "macos"))]
        const AUDIO_FMT_SELECTOR: &str = "bestaudio[ext=webm]/bestaudio[ext=m4a]/bestaudio";

        cmd.args([
            "-f",
            AUDIO_FMT_SELECTOR,
            "--no-playlist",
            "--no-warnings",
            "--dump-single-json",
            &target_url,
        ]);

        #[cfg(target_os = "windows")]
        {
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        let output = cmd
            .output()
            .await
            .map_err(|e| format!("failed spawning yt-dlp: {e}"))?;

        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            return Err(stderr.trim().to_string());
        }

        let json: Value = serde_json::from_slice(&output.stdout)
            .map_err(|e| format!("invalid yt-dlp JSON: {e}"))?;

        let url = json
            .get("url")
            .and_then(|v| v.as_str())
            .filter(|s| s.starts_with("https://") || s.starts_with("http://"))
            .ok_or_else(|| "yt-dlp output missing playable audio url".to_string())?
            .to_string();

        let ext = json.get("ext").and_then(|v| v.as_str()).unwrap_or("webm");
        let mime_type = match ext {
            "m4a" | "mp4" => "audio/mp4".to_string(),
            "mp3" => "audio/mpeg".to_string(),
            "ogg" | "opus" => "audio/ogg".to_string(),
            _ => "audio/webm".to_string(),
        };

        let bitrate_kbps = json
            .get("abr")
            .or_else(|| json.get("tbr"))
            .and_then(|v| v.as_f64())
            .map(|b| b.round() as u32);

        let duration_seconds = json
            .get("duration")
            .and_then(|v| v.as_f64())
            .map(|d| d.round() as u32)
            .or(fallback_duration);

        let mut headers = HashMap::new();
        if let Some(hdr_map) = json.get("http_headers").and_then(|v| v.as_object()) {
            for (k, v) in hdr_map {
                if let Some(val_str) = v.as_str() {
                    headers.insert(k.clone(), val_str.to_string());
                }
            }
        }

        Ok(UpstreamStream {
            url,
            mime_type,
            bitrate_kbps,
            loudness_db,
            duration_seconds,
            source: "yt-dlp".to_string(),
            headers,
            resolved_at: Instant::now(),
        })
    }
}

pub fn detect_yt_dlp() -> Option<PathBuf> {
    let exe_name = if cfg!(target_os = "windows") {
        "yt-dlp.exe"
    } else {
        "yt-dlp"
    };

    if let Ok(path_var) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path_var) {
            let candidate = dir.join(exe_name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }

    #[cfg(target_os = "windows")]
    {
        if let Some(home) = dirs::home_dir() {
            let candidates = [
                home.join("scoop").join("shims").join("yt-dlp.exe"),
                home.join("AppData")
                    .join("Local")
                    .join("Programs")
                    .join("Python")
                    .join("Python311")
                    .join("Scripts")
                    .join("yt-dlp.exe"),
                home.join("AppData")
                    .join("Local")
                    .join("Programs")
                    .join("Python")
                    .join("Python312")
                    .join("Scripts")
                    .join("yt-dlp.exe"),
            ];
            for c in candidates {
                if c.is_file() {
                    return Some(c);
                }
            }
        }
    }

    None
}

fn is_square_art_video(width: Option<u32>, height: Option<u32>) -> bool {
    match (width, height) {
        (Some(w), Some(h)) if w > 0 && h > 0 => (w as i32 - h as i32).abs() <= 16,
        _ => false,
    }
}

fn strip_all_parentheticals(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut depth_paren = 0usize;
    let mut depth_brack = 0usize;
    for ch in s.chars() {
        match ch {
            '(' => depth_paren += 1,
            ')' => depth_paren = depth_paren.saturating_sub(1),
            '[' => depth_brack += 1,
            ']' => depth_brack = depth_brack.saturating_sub(1),
            _ if depth_paren == 0 && depth_brack == 0 => out.push(ch),
            _ => {}
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn contains_token_word(haystack: &str, needle: &str) -> bool {
    if needle.is_empty() {
        return false;
    }
    haystack
        .split(|c: char| !c.is_alphanumeric())
        .any(|tok| tok == needle)
}

/// Returns a positive title relevance score if `cand_title` refers to the same song as
/// `track_title`, or `None` when the candidate is a different song (prevents matching
/// unrelated songs by the same artist).
fn title_matches_track(cand_title: &str, track_title: &str) -> Option<i32> {
    let want_clean = clean_song_title(track_title).to_lowercase();
    let cand_clean = clean_song_title(cand_title).to_lowercase();
    let cand_low = cand_title.to_lowercase();
    if want_clean.is_empty() {
        return None;
    }
    if cand_clean == want_clean {
        return Some(9);
    }
    if want_clean.chars().count() >= 3 && cand_low.contains(&want_clean) {
        return Some(6);
    }
    let want_core = strip_all_parentheticals(&want_clean);
    if want_core.chars().count() >= 3 {
        if strip_all_parentheticals(&cand_clean) == want_core {
            return Some(7);
        }
        if cand_low.contains(&want_core) {
            return Some(5);
        }
    } else if !want_core.is_empty() && contains_token_word(&cand_low, &want_core) {
        return Some(5);
    }
    None
}

#[cfg(test)]
mod tests {
    use super::{is_square_art_video, title_matches_track, StreamResolver};
    use crate::innertube::InnerTubeClient;
    use crate::models::{ArtistRef, Track};

    #[test]
    fn detects_square_art_track_videos_and_allows_widescreen_mvs() {
        assert!(is_square_art_video(Some(480), Some(480)));
        assert!(is_square_art_video(Some(720), Some(720)));
        assert!(is_square_art_video(Some(1080), Some(1080)));
        assert!(!is_square_art_video(Some(854), Some(480)));
        assert!(!is_square_art_video(Some(1280), Some(720)));
        assert!(!is_square_art_video(Some(1920), Some(1080)));
        assert!(!is_square_art_video(None, Some(480)));
    }

    #[test]
    fn mv_title_matcher_accepts_same_song_and_rejects_unrelated_artist_tracks() {
        assert_eq!(title_matches_track("Unreal (LIZ Solo)", "Unreal (LIZ Solo)"), Some(9));
        assert!(title_matches_track("IVE 아이브 LIZ 리즈 'Unreal' Special Clip", "Unreal (LIZ Solo)").is_some());
        assert_eq!(title_matches_track("TKO", "Unreal (LIZ Solo)"), None);
        assert_eq!(title_matches_track("BANG BANG", "Unreal (LIZ Solo)"), None);
        assert_eq!(title_matches_track("[8K] Fancam", "8"), None);
        assert!(title_matches_track("IVE (WONYOUNG) '8' MV", "8").is_some());
    }

    #[tokio::test]
    #[ignore]
    async fn live_art_track_resolves_widescreen_mv_counterpart() {
        let http = reqwest::Client::builder().build().unwrap();
        let innertube = InnerTubeClient::new(http.clone());
        let resolver = StreamResolver::new(innertube, http);
        let track = Track {
            video_id: "Db_frcpWtvE".to_string(),
            title: "Unreal (LIZ Solo)".to_string(),
            artists: vec![ArtistRef {
                name: "IVE".to_string(),
                browse_id: None,
            }],
            album: None,
            duration_seconds: Some(162),
            thumbnail: String::new(),
            is_explicit: false,
        };
        let cands = resolver.search_official_mv_candidates(&track).await;
        println!("LIVE_CANDS: {:?}", cands);
        assert!(!cands.contains(&"SA9NQBLALlo".to_string()), "must reject unrelated TKO video");
        assert!(!cands.contains(&"_Y5f5I8-vN8".to_string()), "must reject unrelated BANG BANG video");
        let (stream, is_counterpart) = resolver
            .resolve_video_for_track(&track, 480)
            .await
            .expect("should resolve official MV counterpart for Db_frcpWtvE");
        println!(
            "LIVE_MV_FIX: id={} is_counterpart={} dims={:?}x{:?} source={}",
            stream.video_id, is_counterpart, stream.width, stream.height, stream.source
        );
        assert!(is_counterpart, "expected Official MV counterpart");
        assert_ne!(stream.video_id, "Db_frcpWtvE");
        assert!(
            !is_square_art_video(stream.width, stream.height),
            "expected widescreen MV, got {:?}x{:?}",
            stream.width,
            stream.height
        );
    }
}
