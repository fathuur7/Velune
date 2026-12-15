use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtistRef {
    pub name: String,
    pub browse_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AlbumRef {
    pub name: String,
    pub browse_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Track {
    pub video_id: String,
    pub title: String,
    pub artists: Vec<ArtistRef>,
    pub album: Option<AlbumRef>,
    pub duration_seconds: Option<u32>,
    pub thumbnail: String,
    pub is_explicit: bool,
}

impl Track {
    pub fn artist_display(&self) -> String {
        if self.artists.is_empty() {
            "Unknown Artist".to_string()
        } else {
            self.artists
                .iter()
                .map(|a| a.name.as_str())
                .collect::<Vec<_>>()
                .join(", ")
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum BrowseItem {
    Song {
        track: Track,
    },
    Album {
        #[serde(rename = "browseId")]
        browse_id: String,
        #[serde(rename = "playlistId")]
        playlist_id: Option<String>,
        title: String,
        subtitle: String,
        year: Option<String>,
        thumbnail: String,
        #[serde(rename = "isExplicit")]
        is_explicit: bool,
    },
    Artist {
        #[serde(rename = "browseId")]
        browse_id: String,
        name: String,
        subtitle: String,
        thumbnail: String,
    },
    Playlist {
        #[serde(rename = "browseId")]
        browse_id: String,
        #[serde(rename = "playlistId")]
        playlist_id: Option<String>,
        title: String,
        author: String,
        thumbnail: String,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShelfSection {
    pub title: String,
    pub subtitle: Option<String>,
    pub layout: String, // "quick_picks" | "carousel" | "list"
    pub items: Vec<BrowseItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HomePageData {
    pub sections: Vec<ShelfSection>,
    pub continuation: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchSuggestionsData {
    pub queries: Vec<String>,
    pub items: Vec<BrowseItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchPageData {
    pub query: String,
    pub filter: String,
    pub sections: Vec<ShelfSection>,
    pub continuation: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AlbumDetail {
    pub browse_id: String,
    pub playlist_id: Option<String>,
    pub title: String,
    pub artists: Vec<ArtistRef>,
    pub year: Option<String>,
    pub description: Option<String>,
    pub thumbnail: String,
    pub tracks: Vec<Track>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaylistDetail {
    pub browse_id: String,
    pub title: String,
    pub author: String,
    pub description: Option<String>,
    pub track_count_text: Option<String>,
    pub thumbnail: String,
    pub tracks: Vec<Track>,
    pub continuation: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaylistContinuationData {
    pub tracks: Vec<Track>,
    pub continuation: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtistDetail {
    pub browse_id: String,
    pub name: String,
    pub description: Option<String>,
    pub subscribers: Option<String>,
    pub thumbnail: String,
    pub top_songs: Vec<Track>,
    pub sections: Vec<ShelfSection>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpNextData {
    pub tracks: Vec<Track>,
    pub lyrics_browse_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedStreamInfo {
    pub video_id: String,
    pub stream_url: String,
    pub mime_type: String,
    pub bitrate_kbps: Option<u32>,
    pub loudness_db: Option<f64>,
    pub duration_seconds: Option<u32>,
    pub source: String, // "cache" | "innertube" | "yt-dlp"
    pub is_cached: bool,
    pub is_pinned: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedVideoInfo {
    pub video_id: String,
    pub track_video_id: String,
    pub stream_url: String,
    pub mime_type: String,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub fps: Option<u32>,
    pub bitrate_kbps: Option<u32>,
    pub duration_seconds: Option<u32>,
    pub source: String, // "innertube" | "yt-dlp"
    pub is_counterpart: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricWord {
    pub start_ms: u64,
    pub end_ms: u64,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricLine {
    pub start_ms: u64,
    pub end_ms: Option<u64>,
    pub text: String,
    pub words: Vec<LyricWord>,
    #[serde(default)]
    pub romanized: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricsData {
    pub provider: String,
    pub synced: bool,
    pub instrumental: bool,
    pub lines: Vec<LyricLine>,
    pub plain: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalPlaylist {
    pub id: String,
    pub name: String,
    pub created_at: i64,
    pub updated_at: i64,
    pub track_count: u32,
    pub cover_thumbnail: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalPlaylistDetail {
    pub playlist: LocalPlaylist,
    pub tracks: Vec<Track>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryEntry {
    pub id: i64,
    pub track: Track,
    pub played_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TopTrackStat {
    pub track: Track,
    pub play_count: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TopArtistStat {
    pub artist_name: String,
    pub browse_id: Option<String>,
    pub play_count: u32,
    pub thumbnail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListeningStats {
    pub total_plays: u64,
    pub unique_tracks: u64,
    pub estimated_minutes: u64,
    pub top_tracks: Vec<TopTrackStat>,
    #[serde(default)]
    pub top_artists: Vec<TopArtistStat>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CachedTrackInfo {
    pub track: Track,
    pub size_bytes: u64,
    pub mime_type: String,
    pub bitrate_kbps: Option<u32>,
    pub loudness_db: Option<f64>,
    pub is_pinned: bool,
    pub last_accessed: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CacheSummary {
    pub total_bytes: u64,
    pub cached_count: u64,
    pub pinned_count: u64,
    pub max_cache_mb: u64,
    pub tracks: Vec<CachedTrackInfo>,
}

fn default_true() -> bool {
    true
}

fn default_video_quality() -> u32 {
    1080
}

fn default_discord_display_mode() -> String {
    "artist".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub volume: f64,
    pub crossfade_seconds: f64,
    pub loudness_normalization: bool,
    pub playback_speed: f64,
    pub preserve_pitch: bool,
    pub eq_enabled: bool,
    pub eq_preset: String,
    pub eq_bands: Vec<f64>, // 10 bands in dB (-12.0..+12.0)
    pub max_cache_mb: u64,
    pub auto_cache: bool,
    pub preferred_lyrics_provider: String, // "auto" | "betterlyrics" | "lrclib" | "ytmusic"
    pub lyrics_offset_ms: i64,
    pub dynamic_theme: bool,
    #[serde(default = "default_true")]
    pub minimize_to_tray: bool,
    #[serde(default = "default_true")]
    pub show_romanized_lyrics: bool,
    #[serde(default = "default_true")]
    pub sponsor_block_enabled: bool,
    #[serde(default)]
    pub discord_rpc_enabled: bool,
    #[serde(default)]
    pub discord_client_id: String,
    #[serde(default = "default_discord_display_mode")]
    pub discord_display_mode: String, // "app" | "artist" | "title"
    #[serde(default)]
    pub discord_show_paused: bool,
    #[serde(default = "default_true")]
    pub discord_show_button: bool,
    #[serde(default)]
    pub listenbrainz_enabled: bool,
    #[serde(default)]
    pub listenbrainz_token: String,
    #[serde(default)]
    pub listenbrainz_username: String,
    #[serde(default = "default_true")]
    pub global_hotkeys_enabled: bool,
    #[serde(default = "default_true")]
    pub check_updates: bool,
    #[serde(default)]
    pub audio_output_device_id: String,
    #[serde(default = "default_video_quality")]
    pub video_quality: u32,
    #[serde(default = "default_true")]
    pub autoplay_enabled: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            volume: 0.85,
            crossfade_seconds: 3.0,
            loudness_normalization: true,
            playback_speed: 1.0,
            preserve_pitch: true,
            eq_enabled: false,
            eq_preset: "Flat".to_string(),
            eq_bands: vec![0.0; 10],
            max_cache_mb: 1024,
            auto_cache: true,
            preferred_lyrics_provider: "auto".to_string(),
            lyrics_offset_ms: 0,
            dynamic_theme: true,
            minimize_to_tray: true,
            show_romanized_lyrics: true,
            sponsor_block_enabled: true,
            discord_rpc_enabled: false,
            discord_client_id: String::new(),
            discord_display_mode: default_discord_display_mode(),
            discord_show_paused: false,
            discord_show_button: true,
            listenbrainz_enabled: false,
            listenbrainz_token: String::new(),
            listenbrainz_username: String::new(),
            global_hotkeys_enabled: true,
            check_updates: true,
            audio_output_device_id: String::new(),
            video_quality: 1080,
            autoplay_enabled: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersistedQueue {
    pub tracks: Vec<Track>,
    pub current_index: i32,
    pub position_seconds: f64,
    pub shuffle: bool,
    pub repeat: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountProfile {
    pub name: String,
    pub handle: Option<String>,
    pub email: Option<String>,
    pub avatar_url: Option<String>,
    pub channel_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct YtmSyncResult {
    pub liked_synced: usize,
    pub playlists_found: usize,
    pub albums_found: usize,
    pub account_playlists: Vec<BrowseItem>,
    pub saved_albums: Vec<BrowseItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SponsorSegment {
    pub start_sec: f64,
    pub end_sec: f64,
    pub category: String,
    pub uuid: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscordRpcStatus {
    pub connected: bool,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListenBrainzValidation {
    pub valid: bool,
    pub username: Option<String>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FriendListenItem {
    pub id: String,
    pub username: String,
    pub track_name: String,
    pub artist_name: String,
    pub release_name: Option<String>,
    pub listened_at: Option<i64>,
    pub is_playing_now: bool,
    pub origin_url: Option<String>,
    pub media_player: Option<String>,
    pub cover_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FriendsActivityFeed {
    pub username: String,
    pub following_count: usize,
    pub following: Vec<String>,
    pub items: Vec<FriendListenItem>,
    pub fetched_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: String,
    pub tag_name: String,
    pub has_update: bool,
    pub release_url: String,
    pub can_self_update: bool,
    pub download_url: Option<String>,
    pub checksum_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgressEvent {
    pub stage: String, // "checking" | "downloading" | "verifying" | "installing" | "restarting" | "error"
    pub downloaded_bytes: u64,
    pub total_bytes: Option<u64>,
    pub percent: Option<u8>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackendBootstrap {
    pub server_port: u16,
    pub server_token: String,
    pub yt_dlp_available: bool,
    pub yt_dlp_path: Option<String>,
    pub settings: AppSettings,
    pub saved_queue: Option<PersistedQueue>,
    pub liked_ids: Vec<String>,
    pub cached_ids: Vec<String>,
    pub pinned_ids: Vec<String>,
    pub account: Option<AccountProfile>,
}
