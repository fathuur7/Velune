use crate::auth::{build_sapisidhash, extract_sapisid, normalize_cookie_header};
use crate::models::{
    AccountProfile, AlbumDetail, AlbumRef, ArtistDetail, ArtistRef, BrowseItem, HomePageData,
    PlaylistContinuationData, PlaylistDetail, SearchPageData, SearchSuggestionsData, ShelfSection,
    Track, UpNextData,
};
use serde_json::{json, Value};
use std::collections::HashSet;
use std::sync::Arc;
use thiserror::Error;
use tokio::sync::RwLock;

// Verified constants from nikhilvishwakarma00/Velune (YouTubeClient.kt & YouTube.kt)
const API_BASE_YTM: &str = "https://music.youtube.com/youtubei/v1/";
const ORIGIN_YTM: &str = "https://music.youtube.com";
const REFERER_YTM: &str = "https://music.youtube.com/";
const USER_AGENT_WEB: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";

const WEB_REMIX_NAME: &str = "WEB_REMIX";
const WEB_REMIX_VERSION: &str = "1.20260114.01.00";
const WEB_REMIX_ID: &str = "67";

const ANDROID_VR_NAME: &str = "ANDROID_VR";
const ANDROID_VR_VERSION: &str = "1.61.48";
const ANDROID_VR_ID: &str = "28";
const ANDROID_VR_UA: &str = "com.google.android.apps.youtube.vr.oculus/1.61.48 (Linux; U; Android 12; en_US; Quest 3; Build/SQ3A.220605.009.A1; Cronet/132.0.6808.3)";

const IOS_NAME: &str = "IOS";
const IOS_VERSION: &str = "19.29.1";
const IOS_ID: &str = "5";
const IOS_UA: &str = "com.google.ios.youtube/19.29.1 (iPhone16,2; U; CPU iOS 17_5_1 like Mac OS X;)";

pub const FILTER_SONG: &str = "EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D";
pub const FILTER_VIDEO: &str = "EgWKAQIQAWoKEAkQChAFEAMQBA%3D%3D";
pub const FILTER_ALBUM: &str = "EgWKAQIYAWoKEAkQChAFEAMQBA%3D%3D";
pub const FILTER_ARTIST: &str = "EgWKAQIgAWoKEAkQChAFEAMQBA%3D%3D";
pub const FILTER_PLAYLIST: &str = "EgeKAQQoAEABagoQAxAEEAoQCRAF";

#[derive(Debug, Error)]
pub enum InnerTubeError {
    #[error("network request failed: {0}")]
    Http(#[from] reqwest::Error),
    #[error("HTTP {0} from YouTube Music API")]
    Status(u16),
    #[error("unexpected response shape: {0}")]
    Parse(String),
}

#[derive(Debug, Clone)]
pub struct DirectPlayerCandidate {
    pub url: String,
    pub mime_type: String,
    pub bitrate_kbps: Option<u32>,
    pub loudness_db: Option<f64>,
    pub duration_seconds: Option<u32>,
}

#[derive(Debug, Clone)]
pub struct PlayerMetadata {
    pub loudness_db: Option<f64>,
    pub duration_seconds: Option<u32>,
    pub direct_audio: Option<DirectPlayerCandidate>,
}

#[derive(Debug, Clone)]
pub struct DirectVideoCandidate {
    pub url: String,
    pub mime_type: String,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub fps: Option<u32>,
    pub bitrate_kbps: Option<u32>,
    pub duration_seconds: Option<u32>,
}

#[derive(Debug, Clone)]
pub struct VideoPlayerMetadata {
    pub is_art_track: bool,
    pub duration_seconds: Option<u32>,
    pub direct_video: Option<DirectVideoCandidate>,
}

#[derive(Debug, Clone)]
struct AuthHeadersState {
    cookie: String,
    sapisid: String,
    auth_user: String,
}

#[derive(Clone)]
pub struct InnerTubeClient {
    http: reqwest::Client,
    hl: String,
    gl: String,
    visitor_data: Arc<RwLock<Option<String>>>,
    auth_session: Arc<RwLock<Option<AuthHeadersState>>>,
}

impl InnerTubeClient {
    pub fn new(http: reqwest::Client) -> Self {
        Self {
            http,
            hl: "en".to_string(),
            gl: "US".to_string(),
            visitor_data: Arc::new(RwLock::new(None)),
            auth_session: Arc::new(RwLock::new(None)),
        }
    }

    pub async fn set_auth_cookie(&self, session: Option<(&str, &str)>) {
        let next = session.and_then(|(raw_cookie, auth_user)| {
            let norm = normalize_cookie_header(raw_cookie);
            let sapisid = extract_sapisid(&norm)?;
            let au = if auth_user.trim().is_empty() {
                "0".to_string()
            } else {
                auth_user.trim().to_string()
            };
            Some(AuthHeadersState {
                cookie: norm,
                sapisid,
                auth_user: au,
            })
        });
        *self.auth_session.write().await = next;
        // Reset visitorData so subsequent Home/Browse requests bind cleanly to the new auth state
        *self.visitor_data.write().await = None;
    }

    pub async fn is_authenticated(&self) -> bool {
        self.auth_session.read().await.is_some()
    }

    async fn get_visitor_data(&self) -> Option<String> {
        self.visitor_data.read().await.clone()
    }

    /// Ensures a valid YouTube Music `visitorData` token is cached before calling `/player`.
    /// Without `visitorData`, anonymous `VISIONOS`/`ANDROID_VR` `/player` calls return UNPLAYABLE.
    async fn ensure_visitor_data(&self) -> Option<String> {
        if let Some(existing) = self.get_visitor_data().await {
            return Some(existing);
        }
        let _ = self
            .post_web_remix("browse", json!({ "browseId": "FEmusic_home" }))
            .await;
        self.get_visitor_data().await
    }

    async fn capture_visitor_data(&self, val: &Value) {
        if let Some(vd) = val
            .pointer("/responseContext/visitorData")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
        {
            let mut guard = self.visitor_data.write().await;
            if guard.is_none() {
                *guard = Some(vd.to_string());
            }
        }
    }

    fn web_remix_context(&self, visitor_data: Option<&str>) -> Value {
        let mut client = json!({
            "clientName": WEB_REMIX_NAME,
            "clientVersion": WEB_REMIX_VERSION,
            "hl": self.hl,
            "gl": self.gl
        });
        if let Some(vd) = visitor_data {
            client["visitorData"] = json!(vd);
        }
        json!({ "client": client })
    }

    async fn post_web_remix(&self, endpoint: &str, mut body: Value) -> Result<Value, InnerTubeError> {
        let vd = self.get_visitor_data().await;
        let auth = self.auth_session.read().await.clone();
        if let Some(obj) = body.as_object_mut() {
            obj.insert("context".to_string(), self.web_remix_context(vd.as_deref()));
        }
        let url = format!("{API_BASE_YTM}{endpoint}?prettyPrint=false");
        let mut req = self
            .http
            .post(&url)
            .header("User-Agent", USER_AGENT_WEB)
            .header("Origin", ORIGIN_YTM)
            .header("Referer", REFERER_YTM)
            .header("X-Goog-Api-Format-Version", "1")
            .header("X-YouTube-Client-Name", WEB_REMIX_ID)
            .header("X-YouTube-Client-Version", WEB_REMIX_VERSION)
            .header("X-Origin", ORIGIN_YTM)
            .header("Accept-Language", "en-US,en;q=0.9");
        if let Some(ref v) = vd {
            req = req.header("X-Goog-Visitor-Id", v.as_str());
        }
        if let Some(ref a) = auth {
            let auth_hdr = build_sapisidhash(&a.sapisid, ORIGIN_YTM);
            req = req
                .header("Cookie", a.cookie.as_str())
                .header("Authorization", auth_hdr)
                .header("X-Goog-AuthUser", a.auth_user.as_str());
        }
        let resp = req.json(&body).send().await?;

        if !resp.status().is_success() {
            return Err(InnerTubeError::Status(resp.status().as_u16()));
        }
        let val = resp.json::<Value>().await?;
        self.capture_visitor_data(&val).await;
        Ok(val)
    }

    /// Validates a Google/YouTube Music session cookie against `account/account_menu`
    /// and returns the signed-in user's profile.
    pub async fn verify_account_cookie(
        &self,
        raw_cookie: &str,
        auth_user: &str,
    ) -> Result<AccountProfile, InnerTubeError> {
        let norm_cookie = normalize_cookie_header(raw_cookie);
        let sapisid = extract_sapisid(&norm_cookie).ok_or_else(|| {
            InnerTubeError::Parse(
                "Missing SAPISID / __Secure-3PAPISID cookie — sign in to YouTube Music first"
                    .to_string(),
            )
        })?;
        let au = if auth_user.trim().is_empty() {
            "0"
        } else {
            auth_user.trim()
        };
        let auth_hdr = build_sapisidhash(&sapisid, ORIGIN_YTM);

        let body = json!({
            "deviceTheme": "DEVICE_THEME_SUPPORTED",
            "userInterfaceTheme": "USER_INTERFACE_THEME_DARK",
            "context": self.web_remix_context(None),
        });

        let resp = self
            .http
            .post(format!("{API_BASE_YTM}account/account_menu?prettyPrint=false"))
            .header("User-Agent", USER_AGENT_WEB)
            .header("Origin", ORIGIN_YTM)
            .header("Referer", REFERER_YTM)
            .header("X-Goog-Api-Format-Version", "1")
            .header("X-YouTube-Client-Name", WEB_REMIX_ID)
            .header("X-YouTube-Client-Version", WEB_REMIX_VERSION)
            .header("X-Origin", ORIGIN_YTM)
            .header("Accept-Language", "en-US,en;q=0.9")
            .header("Cookie", norm_cookie.as_str())
            .header("Authorization", auth_hdr)
            .header("X-Goog-AuthUser", au)
            .json(&body)
            .send()
            .await?;

        if !resp.status().is_success() {
            return Err(InnerTubeError::Status(resp.status().as_u16()));
        }
        let val = resp.json::<Value>().await?;
        parse_account_menu_profile(&val).ok_or_else(|| {
            InnerTubeError::Parse(
                "Session is not signed in or cookie has expired".to_string(),
            )
        })
    }

    /// Syncs a Like / Unlike action back to the signed-in YouTube Music account.
    pub async fn set_like_status(&self, video_id: &str, liked: bool) -> Result<(), InnerTubeError> {
        if !self.is_authenticated().await {
            return Ok(());
        }
        let endpoint = if liked { "like/like" } else { "like/removelike" };
        let _ = self
            .post_web_remix(endpoint, json!({ "target": { "videoId": video_id } }))
            .await?;
        Ok(())
    }

    /// Fetches the signed-in user's YouTube Music Liked Songs playlist (`LM`), following
    /// up to `max_pages` continuation pages.
    pub async fn get_ytm_liked_tracks(&self, max_pages: usize) -> Result<Vec<Track>, InnerTubeError> {
        let mut detail = self.get_playlist("LM").await?;
        let mut tracks = std::mem::take(&mut detail.tracks);
        let mut next_cont = detail.continuation;
        let mut pages = 1usize;

        while pages < max_pages {
            let Some(token) = next_cont else {
                break;
            };
            let Ok(page) = self.get_playlist_continuation(&token).await else {
                break;
            };
            if page.tracks.is_empty() {
                break;
            }
            tracks.extend(page.tracks);
            next_cont = page.continuation;
            pages += 1;
        }

        let mut seen = HashSet::new();
        tracks.retain(|t| !t.video_id.is_empty() && seen.insert(t.video_id.clone()));
        Ok(tracks)
    }

    /// Fetches the signed-in user's YouTube Music Library playlists (`FEmusic_liked_playlists`).
    pub async fn get_ytm_library_playlists(&self) -> Result<Vec<BrowseItem>, InnerTubeError> {
        let val = self
            .post_web_remix("browse", json!({ "browseId": "FEmusic_liked_playlists" }))
            .await?;
        let sections = parse_browse_sections(&val);
        let mut out = Vec::new();
        for sec in sections {
            for item in sec.items {
                if let BrowseItem::Playlist { ref browse_id, .. } = item {
                    if !browse_id.is_empty() && browse_id != "VLLM" && browse_id != "LM" {
                        out.push(item);
                    }
                }
            }
        }
        Ok(dedupe_browse_items(out))
    }

    /// Fetches the signed-in user's saved albums (`FEmusic_liked_albums`).
    pub async fn get_ytm_saved_albums(&self) -> Result<Vec<BrowseItem>, InnerTubeError> {
        let val = self
            .post_web_remix("browse", json!({ "browseId": "FEmusic_liked_albums" }))
            .await?;
        let sections = parse_browse_sections(&val);
        let mut out = Vec::new();
        for sec in sections {
            for item in sec.items {
                if matches!(item, BrowseItem::Album { .. }) {
                    out.push(item);
                }
            }
        }
        Ok(dedupe_browse_items(out))
    }

    pub async fn get_home(&self) -> Result<HomePageData, InnerTubeError> {
        let val = self
            .post_web_remix("browse", json!({ "browseId": "FEmusic_home" }))
            .await?;
        let mut sections = parse_browse_sections(&val);
        let continuation = extract_continuation(&val);

        // Anonymous YouTube Music Home often returns only 2 shelves; enrich with Explore
        // so desktop widescreen opens with a full catalog (hero, quick picks, albums, charts).
        if sections.len() < 4 {
            if let Ok(explore) = self
                .post_web_remix("browse", json!({ "browseId": "FEmusic_explore" }))
                .await
            {
                for sec in parse_browse_sections(&explore) {
                    if !sec.items.is_empty()
                        && !sections.iter().any(|s| s.title.eq_ignore_ascii_case(&sec.title))
                    {
                        sections.push(sec);
                    }
                }
            }
        }

        Ok(HomePageData {
            sections,
            continuation,
        })
    }

    pub async fn get_home_continuation(
        &self,
        continuation: &str,
    ) -> Result<HomePageData, InnerTubeError> {
        let val = self
            .post_web_remix("browse", json!({ "continuation": continuation }))
            .await?;
        let sections = parse_browse_sections(&val);
        let next_cont = extract_continuation(&val);
        Ok(HomePageData {
            sections,
            continuation: next_cont,
        })
    }

    pub async fn get_explore(&self) -> Result<HomePageData, InnerTubeError> {
        let val = self
            .post_web_remix("browse", json!({ "browseId": "FEmusic_explore" }))
            .await?;
        let mut sections = parse_browse_sections(&val);
        let continuation = extract_continuation(&val);

        // Also try charts to enrich desktop Explore
        if let Ok(charts) = self
            .post_web_remix(
                "browse",
                json!({ "browseId": "FEmusic_charts", "params": "ggMGCgQIgAQ%3D" }),
            )
            .await
        {
            let chart_sections = parse_browse_sections(&charts);
            for sec in chart_sections {
                if !sec.items.is_empty()
                    && !sections.iter().any(|existing| existing.title == sec.title)
                {
                    sections.push(sec);
                }
            }
        }

        Ok(HomePageData {
            sections,
            continuation,
        })
    }

    pub async fn get_search_suggestions(
        &self,
        query: &str,
    ) -> Result<SearchSuggestionsData, InnerTubeError> {
        if query.trim().is_empty() {
            return Ok(SearchSuggestionsData {
                queries: vec![],
                items: vec![],
            });
        }
        let val = self
            .post_web_remix("music/get_search_suggestions", json!({ "input": query }))
            .await?;

        let mut queries = Vec::new();
        let mut items = Vec::new();

        if let Some(contents) = val.get("contents").and_then(|v| v.as_array()) {
            for section in contents {
                if let Some(section_contents) = section
                    .pointer("/searchSuggestionsSectionRenderer/contents")
                    .and_then(|v| v.as_array())
                {
                    for entry in section_contents {
                        if let Some(runs) =
                            entry.pointer("/searchSuggestionRenderer/suggestion/runs")
                        {
                            let q = runs_to_string(runs);
                            if !q.is_empty() {
                                queries.push(q);
                            }
                        } else if let Some(mrlir) = entry.get("musicResponsiveListItemRenderer") {
                            if let Some(item) = parse_responsive_list_item(mrlir) {
                                items.push(item);
                            }
                        }
                    }
                }
            }
        }

        Ok(SearchSuggestionsData { queries, items })
    }

    pub async fn search(
        &self,
        query: &str,
        filter: &str,
    ) -> Result<SearchPageData, InnerTubeError> {
        let params = match filter {
            "songs" => Some(FILTER_SONG),
            "videos" => Some(FILTER_VIDEO),
            "albums" => Some(FILTER_ALBUM),
            "artists" => Some(FILTER_ARTIST),
            "playlists" => Some(FILTER_PLAYLIST),
            _ => None,
        };

        let mut body = json!({ "query": query });
        if let Some(p) = params {
            body["params"] = json!(p);
        }

        let val = self.post_web_remix("search", body).await?;
        let sections = parse_search_sections(&val);
        let continuation = extract_continuation(&val);

        Ok(SearchPageData {
            query: query.to_string(),
            filter: filter.to_string(),
            sections,
            continuation,
        })
    }

    pub async fn search_continuation(
        &self,
        query: &str,
        filter: &str,
        continuation: &str,
    ) -> Result<SearchPageData, InnerTubeError> {
        let val = self
            .post_web_remix("search", json!({ "continuation": continuation }))
            .await?;
        let sections = parse_search_continuation_sections(&val);
        let next_cont = extract_continuation(&val);

        Ok(SearchPageData {
            query: query.to_string(),
            filter: filter.to_string(),
            sections,
            continuation: next_cont,
        })
    }

    pub async fn get_album(&self, browse_id: &str) -> Result<AlbumDetail, InnerTubeError> {
        let val = self
            .post_web_remix("browse", json!({ "browseId": browse_id }))
            .await?;

        let header = val
            .pointer("/contents/twoColumnBrowseResultsRenderer/tabs/0/tabRenderer/content/sectionListRenderer/contents/0/musicResponsiveHeaderRenderer")
            .or_else(|| val.pointer("/header/musicDetailHeaderRenderer"));

        let title = header
            .and_then(|h| h.get("title"))
            .map(runs_to_string)
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "Album".to_string());

        let thumbnail = header
            .and_then(|h| {
                h.pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails")
                    .or_else(|| h.pointer("/thumbnail/croppedSquareThumbnailRenderer/thumbnail/thumbnails"))
            })
            .and_then(best_thumbnail)
            .unwrap_or_default();

        let mut artists = Vec::new();
        if let Some(strapline) = header.and_then(|h| h.pointer("/straplineTextOne/runs")) {
            artists = extract_artists_from_runs(strapline);
        }
        if artists.is_empty() {
            if let Some(subtitle) = header.and_then(|h| h.pointer("/subtitle/runs")) {
                artists = extract_artists_from_runs(subtitle);
            }
        }

        let year = header
            .and_then(|h| h.pointer("/subtitle/runs"))
            .and_then(|r| r.as_array())
            .and_then(|arr| {
                arr.iter()
                    .filter_map(|x| x.get("text").and_then(|t| t.as_str()))
                    .find(|t| t.len() == 4 && t.chars().all(|c| c.is_ascii_digit()))
                    .map(|s| s.to_string())
            });

        let description = header
            .and_then(|h| {
                h.pointer("/description/musicDescriptionShelfRenderer/description")
                    .or_else(|| h.get("description"))
            })
            .map(runs_to_string)
            .filter(|s| !s.is_empty());

        let playlist_id = find_first_playlist_id(&val);

        let album_ref = Some(AlbumRef {
            name: title.clone(),
            browse_id: Some(browse_id.to_string()),
        });

        let mut tracks = Vec::new();
        let shelf_contents = val
            .pointer("/contents/twoColumnBrowseResultsRenderer/secondaryContents/sectionListRenderer/contents")
            .or_else(|| val.pointer("/contents/singleColumnBrowseResultsRenderer/tabs/0/tabRenderer/content/sectionListRenderer/contents"))
            .and_then(|v| v.as_array());

        if let Some(shelves) = shelf_contents {
            for shelf in shelves {
                let items = shelf
                    .pointer("/musicShelfRenderer/contents")
                    .or_else(|| shelf.pointer("/musicPlaylistShelfRenderer/contents"))
                    .and_then(|v| v.as_array());
                if let Some(items) = items {
                    for entry in items {
                        if let Some(mrlir) = entry.get("musicResponsiveListItemRenderer") {
                            if let Some(mut track) =
                                parse_track_from_mrlir(mrlir, Some(&thumbnail), album_ref.clone())
                            {
                                if track.artists.is_empty() {
                                    track.artists = artists.clone();
                                }
                                tracks.push(track);
                            }
                        }
                    }
                }
            }
        }

        Ok(AlbumDetail {
            browse_id: browse_id.to_string(),
            playlist_id,
            title,
            artists,
            year,
            description,
            thumbnail,
            tracks,
        })
    }

    pub async fn get_playlist(&self, browse_id: &str) -> Result<PlaylistDetail, InnerTubeError> {
        let normalized_id = if browse_id.starts_with("VL") || browse_id.starts_with("MPRE") {
            browse_id.to_string()
        } else {
            format!("VL{browse_id}")
        };

        let val = self
            .post_web_remix("browse", json!({ "browseId": normalized_id }))
            .await?;

        let header = val
            .pointer("/contents/twoColumnBrowseResultsRenderer/tabs/0/tabRenderer/content/sectionListRenderer/contents/0/musicResponsiveHeaderRenderer")
            .or_else(|| val.pointer("/contents/twoColumnBrowseResultsRenderer/tabs/0/tabRenderer/content/sectionListRenderer/contents/0/musicEditablePlaylistDetailHeaderRenderer/header/musicResponsiveHeaderRenderer"))
            .or_else(|| val.pointer("/header/musicDetailHeaderRenderer"));

        let title = header
            .and_then(|h| h.get("title"))
            .map(runs_to_string)
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "Playlist".to_string());

        let author = header
            .and_then(|h| h.pointer("/straplineTextOne"))
            .or_else(|| header.and_then(|h| h.get("subtitle")))
            .map(runs_to_string)
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "YouTube Music".to_string());

        let track_count_text = header
            .and_then(|h| h.get("secondSubtitle"))
            .map(runs_to_string)
            .filter(|s| !s.is_empty());

        let description = header
            .and_then(|h| {
                h.pointer("/description/musicDescriptionShelfRenderer/description")
                    .or_else(|| h.get("description"))
            })
            .map(runs_to_string)
            .filter(|s| !s.is_empty());

        let thumbnail = header
            .and_then(|h| {
                h.pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails")
                    .or_else(|| h.pointer("/thumbnail/croppedSquareThumbnailRenderer/thumbnail/thumbnails"))
            })
            .and_then(best_thumbnail)
            .unwrap_or_default();

        let mut tracks = Vec::new();
        let shelf_contents = val
            .pointer("/contents/twoColumnBrowseResultsRenderer/secondaryContents/sectionListRenderer/contents")
            .or_else(|| val.pointer("/contents/singleColumnBrowseResultsRenderer/tabs/0/tabRenderer/content/sectionListRenderer/contents"))
            .and_then(|v| v.as_array());

        if let Some(shelves) = shelf_contents {
            for shelf in shelves {
                let items = shelf
                    .pointer("/musicPlaylistShelfRenderer/contents")
                    .or_else(|| shelf.pointer("/musicShelfRenderer/contents"))
                    .and_then(|v| v.as_array());
                if let Some(items) = items {
                    for entry in items {
                        if let Some(mrlir) = entry.get("musicResponsiveListItemRenderer") {
                            if let Some(track) = parse_track_from_mrlir(mrlir, Some(&thumbnail), None) {
                                tracks.push(track);
                            }
                        }
                    }
                }
            }
        }

        let continuation = extract_continuation(&val);

        Ok(PlaylistDetail {
            browse_id: normalized_id,
            title,
            author,
            description,
            track_count_text,
            thumbnail,
            tracks,
            continuation,
        })
    }

    pub async fn get_playlist_continuation(
        &self,
        continuation: &str,
    ) -> Result<PlaylistContinuationData, InnerTubeError> {
        let val = self
            .post_web_remix("browse", json!({ "continuation": continuation }))
            .await?;
        let tracks = parse_playlist_continuation_tracks(&val);
        let next_cont = extract_continuation(&val);
        Ok(PlaylistContinuationData {
            tracks,
            continuation: next_cont,
        })
    }

    pub async fn get_artist(&self, browse_id: &str) -> Result<ArtistDetail, InnerTubeError> {
        let val = self
            .post_web_remix("browse", json!({ "browseId": browse_id }))
            .await?;

        let header = val
            .pointer("/header/musicImmersiveHeaderRenderer")
            .or_else(|| val.pointer("/header/musicVisualHeaderRenderer"))
            .or_else(|| val.pointer("/header/musicHeaderRenderer"));

        let name = header
            .and_then(|h| h.get("title"))
            .map(runs_to_string)
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "Artist".to_string());

        let description = header
            .and_then(|h| h.get("description"))
            .map(runs_to_string)
            .filter(|s| !s.is_empty());

        let subscribers = header
            .and_then(|h| {
                h.pointer("/subscriptionButton/subscribeButtonRenderer/subscriberCountText")
                    .or_else(|| h.pointer("/subscriptionButton/subscribeButtonRenderer/longSubscriberCountText"))
            })
            .map(runs_to_string)
            .filter(|s| !s.is_empty());

        let thumbnail = header
            .and_then(|h| {
                h.pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails")
                    .or_else(|| h.pointer("/foregroundThumbnail/musicThumbnailRenderer/thumbnail/thumbnails"))
            })
            .and_then(best_thumbnail)
            .unwrap_or_default();

        let all_sections = parse_browse_sections(&val);
        let mut top_songs = Vec::new();
        let mut sections = Vec::new();

        for sec in all_sections {
            if sec.title.eq_ignore_ascii_case("Songs") && top_songs.is_empty() {
                for item in sec.items {
                    if let BrowseItem::Song { track } = item {
                        top_songs.push(track);
                    }
                }
            } else if !sec.items.is_empty() {
                sections.push(sec);
            }
        }

        Ok(ArtistDetail {
            browse_id: browse_id.to_string(),
            name,
            description,
            subscribers,
            thumbnail,
            top_songs,
            sections,
        })
    }

    pub async fn get_up_next(
        &self,
        video_id: &str,
        playlist_id: Option<&str>,
    ) -> Result<UpNextData, InnerTubeError> {
        let primary_pid = playlist_id
            .map(str::to_string)
            .unwrap_or_else(|| format!("RDAMVM{video_id}"));

        let body = json!({
            "videoId": video_id,
            "isAudioOnly": true,
            "enablePersistentPlaylistPanel": true,
            "tunerSettingValue": "AUTOMIX_SETTING_NORMAL",
            "playlistId": primary_pid,
        });

        let val = self.post_web_remix("next", body).await?;
        let mut data = parse_up_next_response(&val);

        // Some Official Music Videos return no extra tracks under RDAMVM; fall back to YouTube's
        // general RD mix so radio & autoplay still populate smoothly.
        let has_recommendations = data.tracks.iter().any(|t| t.video_id != video_id);
        if playlist_id.is_none() && !has_recommendations {
            let fallback_body = json!({
                "videoId": video_id,
                "isAudioOnly": false,
                "enablePersistentPlaylistPanel": true,
                "tunerSettingValue": "AUTOMIX_SETTING_NORMAL",
                "playlistId": format!("RD{video_id}"),
            });
            if let Ok(fallback_val) = self.post_web_remix("next", fallback_body).await {
                let fallback = parse_up_next_response(&fallback_val);
                if fallback.tracks.iter().any(|t| t.video_id != video_id) {
                    data.tracks = fallback.tracks;
                }
                if data.lyrics_browse_id.is_none() {
                    data.lyrics_browse_id = fallback.lyrics_browse_id;
                }
            }
        }

        Ok(data)
    }

    pub async fn get_yt_lyrics(&self, lyrics_browse_id: &str) -> Result<Option<String>, InnerTubeError> {
        let val = self
            .post_web_remix("browse", json!({ "browseId": lyrics_browse_id }))
            .await?;

        let text = val
            .pointer("/contents/sectionListRenderer/contents/0/musicDescriptionShelfRenderer/description")
            .map(runs_to_string)
            .filter(|s| !s.trim().is_empty());

        Ok(text)
    }

    /// Looks up YouTube Music's official Song <-> Music Video counterpart via `/next`.
    pub async fn get_mv_counterpart(&self, video_id: &str) -> Option<String> {
        let body = json!({
            "videoId": video_id,
            "isAudioOnly": true,
            "enablePersistentPlaylistPanel": true,
            "tunerSettingValue": "AUTOMIX_SETTING_NORMAL",
            "playlistId": format!("RDAMVM{video_id}")
        });
        let val = self.post_web_remix("next", body).await.ok()?;
        extract_mv_counterpart(&val, video_id)
    }

    /// Queries InnerTube `/player` for a direct video stream (preferring H.264 MP4 <= `max_height`)
    /// and determines whether `video_id` is a static Art Track (ATV) or a real video (OMV/UGC).
    pub async fn fetch_video_player_metadata(
        &self,
        video_id: &str,
        max_height: u32,
    ) -> Result<VideoPlayerMetadata, InnerTubeError> {
        let vd = self.ensure_visitor_data().await;

        let clients = [
            (
                "VISIONOS",
                "0.1",
                "101",
                "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
                json!({
                    "clientName": "VISIONOS",
                    "clientVersion": "0.1",
                    "osName": "visionOS",
                    "osVersion": "1.3.21O771",
                    "deviceMake": "Apple",
                    "deviceModel": "RealityDevice14,1",
                    "hl": self.hl,
                    "gl": self.gl
                }),
            ),
            (
                "ANDROID_VR",
                "1.37",
                "28",
                "com.google.android.apps.youtube.vr.oculus/1.37 (Linux; U; Android 12; en_US; Quest 3; Build/SQ3A.220605.009.A1; Cronet/107.0.5284.2)",
                json!({
                    "clientName": "ANDROID_VR",
                    "clientVersion": "1.37",
                    "osName": "Android",
                    "osVersion": "12",
                    "deviceMake": "Oculus",
                    "deviceModel": "Quest 3",
                    "androidSdkVersion": "32",
                    "hl": self.hl,
                    "gl": self.gl
                }),
            ),
            (
                ANDROID_VR_NAME,
                ANDROID_VR_VERSION,
                ANDROID_VR_ID,
                ANDROID_VR_UA,
                json!({
                    "clientName": ANDROID_VR_NAME,
                    "clientVersion": ANDROID_VR_VERSION,
                    "osName": "Android",
                    "osVersion": "12",
                    "deviceMake": "Oculus",
                    "deviceModel": "Quest 3",
                    "androidSdkVersion": "32",
                    "hl": self.hl,
                    "gl": self.gl
                }),
            ),
            (
                "ANDROID_VR",
                "1.43.32",
                "28",
                "com.google.android.apps.youtube.vr.oculus/1.43.32 (Linux; U; Android 12; en_US; Quest 3; Build/SQ3A.220605.009.A1; Cronet/107.0.5284.2)",
                json!({
                    "clientName": "ANDROID_VR",
                    "clientVersion": "1.43.32",
                    "osName": "Android",
                    "osVersion": "12",
                    "deviceMake": "Oculus",
                    "deviceModel": "Quest 3",
                    "androidSdkVersion": "32",
                    "hl": self.hl,
                    "gl": self.gl
                }),
            ),
            (
                "ANDROID_MUSIC",
                "7.27.52",
                "21",
                "com.google.android.apps.youtube.music/7.27.52 (Linux; U; Android 15; en_US; Pixel 9 Pro; Build/AP4A.250205.002; Cronet/132.0.6834.79) gzip",
                json!({
                    "clientName": "ANDROID_MUSIC",
                    "clientVersion": "7.27.52",
                    "osName": "Android",
                    "osVersion": "15",
                    "deviceMake": "Google",
                    "deviceModel": "Pixel 9 Pro",
                    "androidSdkVersion": "35",
                    "hl": self.hl,
                    "gl": self.gl
                }),
            ),
            (
                "IOS_MUSIC",
                "7.27.0",
                "26",
                "com.google.ios.youtubemusic/7.27.0 (iPhone16,2; U; CPU iOS 17_5_1 like Mac OS X;)",
                json!({
                    "clientName": "IOS_MUSIC",
                    "clientVersion": "7.27.0",
                    "osName": "iOS",
                    "osVersion": "17.5.1.21F90",
                    "deviceMake": "Apple",
                    "deviceModel": "iPhone16,2",
                    "hl": self.hl,
                    "gl": self.gl
                }),
            ),
        ];

        let mut fallback_duration = None;
        let mut fallback_art_track = false;

        for (_name, version, id, ua, mut client_ctx) in clients {
            if let Some(ref v) = vd {
                client_ctx["visitorData"] = json!(v);
            }
            let body = json!({
                "videoId": video_id,
                "contentCheckOk": true,
                "racyCheckOk": true,
                "context": {
                    "client": client_ctx
                }
            });

            let mut req = self
                .http
                .post("https://music.youtube.com/youtubei/v1/player?prettyPrint=false")
                .header("User-Agent", ua)
                .header("X-Goog-Api-Format-Version", "1")
                .header("X-YouTube-Client-Name", id)
                .header("X-YouTube-Client-Version", version)
                .header("X-Origin", ORIGIN_YTM)
                .header("Referer", REFERER_YTM);
            if let Some(ref v) = vd {
                req = req.header("X-Goog-Visitor-Id", v.as_str());
            }

            let Ok(resp) = req.json(&body).send().await else {
                continue;
            };
            if !resp.status().is_success() {
                continue;
            }
            let Ok(val) = resp.json::<Value>().await else {
                continue;
            };

            let duration = val
                .pointer("/videoDetails/lengthSeconds")
                .and_then(|v| v.as_str())
                .and_then(|s| s.parse::<u32>().ok());
            if duration.is_some() {
                fallback_duration = duration;
            }

            // Detect Art Tracks (Topic channels / "Provided to YouTube by ...") even when
            // playabilityStatus != "OK" (e.g. VISIONOS returning UNPLAYABLE with full videoDetails),
            // so resolve_video_for_track still triggers Official MV counterpart lookup instead of
            // falling back to yt-dlp on a square album-cover stream.
            if detect_is_art_track(&val, None, None) {
                fallback_art_track = true;
            }

            let status = val
                .pointer("/playabilityStatus/status")
                .and_then(|v| v.as_str())
                .unwrap_or_default();
            if status != "OK" {
                if fallback_art_track {
                    return Ok(VideoPlayerMetadata {
                        is_art_track: true,
                        duration_seconds: duration.or(fallback_duration),
                        direct_video: None,
                    });
                }
                continue;
            }

            let mut combined: Vec<Value> = Vec::new();
            if let Some(arr) = val
                .pointer("/streamingData/adaptiveFormats")
                .and_then(|v| v.as_array())
            {
                combined.extend(arr.iter().cloned());
            }
            if let Some(arr) = val
                .pointer("/streamingData/formats")
                .and_then(|v| v.as_array())
            {
                combined.extend(arr.iter().cloned());
            }

            if let Some(best) = pick_best_direct_video_format(&combined, max_height, duration) {
                let is_art = fallback_art_track || detect_is_art_track(&val, best.width, best.height);
                return Ok(VideoPlayerMetadata {
                    is_art_track: is_art,
                    duration_seconds: duration.or(fallback_duration),
                    direct_video: Some(best),
                });
            }
        }

        Ok(VideoPlayerMetadata {
            is_art_track: fallback_art_track,
            duration_seconds: fallback_duration,
            direct_video: None,
        })
    }

    /// Queries InnerTube `/player` using Velune's verified client cascade
    /// (`VISIONOS` first for reliable unencrypted streams, then `ANDROID_VR`, `ANDROID_MUSIC`,
    /// `IOS_MUSIC`, `IOS`) on `music.youtube.com/youtubei/v1/player`.
    pub async fn fetch_player_metadata(
        &self,
        video_id: &str,
    ) -> Result<PlayerMetadata, InnerTubeError> {
        let vd = self.ensure_visitor_data().await;

        let clients = [
            (
                "VISIONOS",
                "0.1",
                "101",
                "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
                json!({
                    "clientName": "VISIONOS",
                    "clientVersion": "0.1",
                    "osName": "visionOS",
                    "osVersion": "1.3.21O771",
                    "deviceMake": "Apple",
                    "deviceModel": "RealityDevice14,1",
                    "hl": self.hl,
                    "gl": self.gl
                }),
            ),
            (
                "ANDROID_VR",
                "1.37",
                "28",
                "com.google.android.apps.youtube.vr.oculus/1.37 (Linux; U; Android 12; en_US; Quest 3; Build/SQ3A.220605.009.A1; Cronet/107.0.5284.2)",
                json!({
                    "clientName": "ANDROID_VR",
                    "clientVersion": "1.37",
                    "osName": "Android",
                    "osVersion": "12",
                    "deviceMake": "Oculus",
                    "deviceModel": "Quest 3",
                    "androidSdkVersion": "32",
                    "hl": self.hl,
                    "gl": self.gl
                }),
            ),
            (
                ANDROID_VR_NAME,
                ANDROID_VR_VERSION,
                ANDROID_VR_ID,
                ANDROID_VR_UA,
                json!({
                    "clientName": ANDROID_VR_NAME,
                    "clientVersion": ANDROID_VR_VERSION,
                    "osName": "Android",
                    "osVersion": "12",
                    "deviceMake": "Oculus",
                    "deviceModel": "Quest 3",
                    "androidSdkVersion": "32",
                    "hl": self.hl,
                    "gl": self.gl
                }),
            ),
            (
                "ANDROID_VR",
                "1.43.32",
                "28",
                "com.google.android.apps.youtube.vr.oculus/1.43.32 (Linux; U; Android 12; en_US; Quest 3; Build/SQ3A.220605.009.A1; Cronet/107.0.5284.2)",
                json!({
                    "clientName": "ANDROID_VR",
                    "clientVersion": "1.43.32",
                    "osName": "Android",
                    "osVersion": "12",
                    "deviceMake": "Oculus",
                    "deviceModel": "Quest 3",
                    "androidSdkVersion": "32",
                    "hl": self.hl,
                    "gl": self.gl
                }),
            ),
            (
                "ANDROID_MUSIC",
                "7.27.52",
                "21",
                "com.google.android.apps.youtube.music/7.27.52 (Linux; U; Android 15; en_US; Pixel 9 Pro; Build/AP4A.250205.002; Cronet/132.0.6834.79) gzip",
                json!({
                    "clientName": "ANDROID_MUSIC",
                    "clientVersion": "7.27.52",
                    "osName": "Android",
                    "osVersion": "15",
                    "deviceMake": "Google",
                    "deviceModel": "Pixel 9 Pro",
                    "androidSdkVersion": "35",
                    "hl": self.hl,
                    "gl": self.gl
                }),
            ),
            (
                "IOS_MUSIC",
                "7.27.0",
                "26",
                "com.google.ios.youtubemusic/7.27.0 (iPhone16,2; U; CPU iOS 17_5_1 like Mac OS X;)",
                json!({
                    "clientName": "IOS_MUSIC",
                    "clientVersion": "7.27.0",
                    "osName": "iOS",
                    "osVersion": "17.5.1.21F90",
                    "deviceMake": "Apple",
                    "deviceModel": "iPhone16,2",
                    "hl": self.hl,
                    "gl": self.gl
                }),
            ),
            (
                IOS_NAME,
                IOS_VERSION,
                IOS_ID,
                IOS_UA,
                json!({
                    "clientName": IOS_NAME,
                    "clientVersion": IOS_VERSION,
                    "osVersion": "17.5.1.21F90",
                    "hl": self.hl,
                    "gl": self.gl
                }),
            ),
        ];

        let mut fallback_loudness = None;
        let mut fallback_duration = None;

        for (_name, version, id, ua, mut client_ctx) in clients {
            if let Some(ref v) = vd {
                client_ctx["visitorData"] = json!(v);
            }
            let body = json!({
                "videoId": video_id,
                "contentCheckOk": true,
                "racyCheckOk": true,
                "context": {
                    "client": client_ctx
                }
            });

            let mut req = self
                .http
                .post("https://music.youtube.com/youtubei/v1/player?prettyPrint=false")
                .header("User-Agent", ua)
                .header("X-Goog-Api-Format-Version", "1")
                .header("X-YouTube-Client-Name", id)
                .header("X-YouTube-Client-Version", version)
                .header("X-Origin", ORIGIN_YTM)
                .header("Referer", REFERER_YTM);
            if let Some(ref v) = vd {
                req = req.header("X-Goog-Visitor-Id", v.as_str());
            }

            let resp = req.json(&body).send().await;

            let Ok(resp) = resp else { continue };
            if !resp.status().is_success() {
                continue;
            }
            let Ok(val) = resp.json::<Value>().await else { continue };

            let loudness = val
                .pointer("/playerConfig/audioConfig/loudnessDb")
                .and_then(|v| v.as_f64());
            let duration = val
                .pointer("/videoDetails/lengthSeconds")
                .and_then(|v| v.as_str())
                .and_then(|s| s.parse::<u32>().ok());

            if loudness.is_some() {
                fallback_loudness = loudness;
            }
            if duration.is_some() {
                fallback_duration = duration;
            }

            let status = val
                .pointer("/playabilityStatus/status")
                .and_then(|v| v.as_str())
                .unwrap_or_default();
            if status != "OK" {
                continue;
            }

            if let Some(formats) = val
                .pointer("/streamingData/adaptiveFormats")
                .and_then(|v| v.as_array())
            {
                if let Some(mut best) = pick_best_direct_audio_format(formats, loudness, duration) {
                    let mut final_loudness = loudness.or(fallback_loudness);
                    if final_loudness.is_none() {
                        if let Ok(web_val) = self
                            .post_web_remix(
                                "player",
                                json!({
                                    "videoId": video_id,
                                    "contentCheckOk": true,
                                    "racyCheckOk": true
                                }),
                            )
                            .await
                        {
                            final_loudness = web_val
                                .pointer("/playerConfig/audioConfig/loudnessDb")
                                .and_then(|v| v.as_f64());
                        }
                    }
                    best.loudness_db = final_loudness;
                    return Ok(PlayerMetadata {
                        loudness_db: final_loudness,
                        duration_seconds: duration.or(fallback_duration),
                        direct_audio: Some(best),
                    });
                }
            }
        }

        Ok(PlayerMetadata {
            loudness_db: fallback_loudness,
            duration_seconds: fallback_duration,
            direct_audio: None,
        })
    }
}

fn pick_best_direct_audio_format(
    formats: &[Value],
    loudness_db: Option<f64>,
    duration_seconds: Option<u32>,
) -> Option<DirectPlayerCandidate> {
    pick_best_direct_audio_format_for_platform(
        formats,
        loudness_db,
        duration_seconds,
        cfg!(target_os = "macos"),
    )
}

fn pick_best_direct_audio_format_for_platform(
    formats: &[Value],
    loudness_db: Option<f64>,
    duration_seconds: Option<u32>,
    prefer_aac: bool,
) -> Option<DirectPlayerCandidate> {
    let mut best: Option<(i64, DirectPlayerCandidate)> = None;

    for fmt in formats {
        let mime = fmt.get("mimeType").and_then(|v| v.as_str()).unwrap_or_default();
        if !mime.starts_with("audio/") {
            continue;
        }
        // Only use unencrypted direct URLs here; ciphered streams defer cleanly to yt-dlp
        let Some(url) = fmt.get("url").and_then(|v| v.as_str()) else {
            continue;
        };
        if !url.starts_with("https://") {
            continue;
        }

        let bitrate = fmt
            .get("averageBitrate")
            .or_else(|| fmt.get("bitrate"))
            .and_then(|v| v.as_u64())
            .unwrap_or(0);

        // On macOS, strongly prefer AAC (audio/mp4) because WKWebView on Catalina (10.15)
        // and early Big Sur lacks native WebM/Opus decoding and CoreAudio decodes AAC in hardware.
        // On Windows/Linux, prefer Opus (audio/webm) slightly over AAC at equivalent bitrates.
        let codec_bonus: i64 = if prefer_aac {
            if mime.contains("mp4") || mime.contains("m4a") {
                500_000
            } else if mime.contains("mpeg") {
                200_000
            } else {
                0
            }
        } else if mime.contains("opus") || mime.contains("webm") {
            25_000
        } else if mime.contains("mp4") {
            15_000
        } else {
            0
        };

        let score = bitrate as i64 + codec_bonus;
        let clean_mime = mime.split(';').next().unwrap_or("audio/webm").trim().to_string();

        let candidate = DirectPlayerCandidate {
            url: url.to_string(),
            mime_type: clean_mime,
            bitrate_kbps: if bitrate > 0 {
                Some((bitrate / 1000) as u32)
            } else {
                None
            },
            loudness_db,
            duration_seconds,
        };

        if best.as_ref().map(|(s, _)| score > *s).unwrap_or(true) {
            best = Some((score, candidate));
        }
    }

    best.map(|(_, c)| c)
}

fn detect_is_art_track(val: &Value, width: Option<u32>, height: Option<u32>) -> bool {
    let mvt = val
        .pointer("/videoDetails/musicVideoType")
        .and_then(|v| v.as_str())
        .unwrap_or_default();
    if mvt == "MUSIC_VIDEO_TYPE_ATV" {
        return true;
    }

    let author = val
        .pointer("/videoDetails/author")
        .and_then(|v| v.as_str())
        .unwrap_or_default();
    if author.ends_with(" - Topic") {
        return true;
    }

    let desc = val
        .pointer("/videoDetails/shortDescription")
        .and_then(|v| v.as_str())
        .unwrap_or_default();
    if desc.starts_with("Provided to YouTube by ")
        || desc.contains("Auto-generated by YouTube.")
    {
        return true;
    }

    match (width, height) {
        (Some(w), Some(h)) if w > 0 && h > 0 => (w as i32 - h as i32).abs() <= 16,
        _ => false,
    }
}

fn pick_best_direct_video_format(
    formats: &[Value],
    max_height: u32,
    duration_seconds: Option<u32>,
) -> Option<DirectVideoCandidate> {
    let mut best: Option<(i64, DirectVideoCandidate)> = None;

    for fmt in formats {
        let mime = fmt.get("mimeType").and_then(|v| v.as_str()).unwrap_or_default();
        if !mime.starts_with("video/") {
            continue;
        }
        let Some(url) = fmt.get("url").and_then(|v| v.as_str()) else {
            continue;
        };
        if !url.starts_with("https://") {
            continue;
        }

        let width = fmt.get("width").and_then(|v| v.as_u64()).map(|v| v as u32);
        let height = fmt.get("height").and_then(|v| v.as_u64()).map(|v| v as u32);
        let fps = fmt.get("fps").and_then(|v| v.as_u64()).map(|v| v as u32);
        let bitrate = fmt
            .get("averageBitrate")
            .or_else(|| fmt.get("bitrate"))
            .and_then(|v| v.as_u64())
            .unwrap_or(0);

        let h = height.unwrap_or(360);
        // Strongly prefer resolutions <= max_height (default 720p) for low CPU/VRAM hardware decode
        let res_score: i64 = if h <= max_height {
            10_000_000 + (h as i64) * 5_000
        } else {
            // Above cap: prefer closest above cap (e.g. 1080p over 2160p)
            5_000_000 - ((h - max_height) as i64) * 1_000
        };

        // Prefer hardware-friendly H.264 (avc1/mp4), then VP9, avoid AV1 software decode on laptops
        let codec_score: i64 = if mime.contains("avc1") {
            400_000
        } else if mime.contains("video/mp4") && !mime.contains("av01") {
            300_000
        } else if mime.contains("vp9") || mime.contains("vp09") {
            200_000
        } else if mime.contains("av01") {
            -200_000
        } else {
            50_000
        };

        // Prefer video-only adaptive streams slightly over muxed formats (less wasted bandwidth)
        let adaptive_bonus: i64 = if fmt.get("audioQuality").is_none() {
            40_000
        } else {
            0
        };

        let bitrate_bonus = ((bitrate / 1000) as i64).min(8_000);
        let score = res_score + codec_score + adaptive_bonus + bitrate_bonus;
        let clean_mime = mime.split(';').next().unwrap_or("video/mp4").trim().to_string();

        let candidate = DirectVideoCandidate {
            url: url.to_string(),
            mime_type: clean_mime,
            width,
            height,
            fps,
            bitrate_kbps: if bitrate > 0 {
                Some((bitrate / 1000) as u32)
            } else {
                None
            },
            duration_seconds,
        };

        if best.as_ref().map(|(s, _)| score > *s).unwrap_or(true) {
            best = Some((score, candidate));
        }
    }

    best.map(|(_, c)| c)
}

fn find_nested_object<'a>(val: &'a Value, target_key: &str) -> Option<&'a Value> {
    match val {
        Value::Object(map) => {
            if let Some(found) = map.get(target_key) {
                return Some(found);
            }
            for child in map.values() {
                if let Some(found) = find_nested_object(child, target_key) {
                    return Some(found);
                }
            }
            None
        }
        Value::Array(arr) => {
            for child in arr {
                if let Some(found) = find_nested_object(child, target_key) {
                    return Some(found);
                }
            }
            None
        }
        _ => None,
    }
}

fn parse_account_menu_profile(val: &Value) -> Option<AccountProfile> {
    let header = find_nested_object(val, "activeAccountHeaderRenderer")?;
    let name = header
        .get("accountName")
        .map(runs_to_string)
        .filter(|s| !s.is_empty())?;
    let handle = header
        .get("channelHandle")
        .map(runs_to_string)
        .filter(|s| !s.is_empty());
    let email = header
        .get("email")
        .map(runs_to_string)
        .filter(|s| !s.is_empty());
    let avatar_url = header
        .pointer("/accountPhoto/thumbnails")
        .and_then(best_thumbnail);
    let channel_id = find_nested_object(val, "browseEndpoint")
        .and_then(|ep| ep.get("browseId"))
        .and_then(|v| v.as_str())
        .filter(|id| id.starts_with("UC"))
        .map(|s| s.to_string());

    Some(AccountProfile {
        name,
        handle,
        email,
        avatar_url,
        channel_id,
    })
}

fn extract_mv_counterpart(val: &Value, video_id: &str) -> Option<String> {
    let tabs = val
        .pointer("/contents/singleColumnMusicWatchNextResultsRenderer/tabbedRenderer/watchNextTabbedResultsRenderer/tabs")
        .and_then(|v| v.as_array())?;

    for tab in tabs {
        let Some(entries) = tab
            .pointer("/tabRenderer/content/musicQueueRenderer/content/playlistPanelRenderer/contents")
            .and_then(|v| v.as_array())
        else {
            continue;
        };
        for entry in entries {
            let Some(wrapper) = entry.get("playlistPanelVideoWrapperRenderer") else {
                continue;
            };
            let primary_id = wrapper
                .pointer("/primaryRenderer/playlistPanelVideoRenderer/videoId")
                .and_then(|v| v.as_str())
                .unwrap_or_default();
            if primary_id != video_id {
                continue;
            }
            if let Some(counterparts) = wrapper.get("counterpart").and_then(|v| v.as_array()) {
                for cp in counterparts {
                    if let Some(cp_id) = cp
                        .pointer("/counterpartRenderer/playlistPanelVideoRenderer/videoId")
                        .and_then(|v| v.as_str())
                    {
                        if !cp_id.is_empty() && cp_id != video_id {
                            return Some(cp_id.to_string());
                        }
                    }
                }
            }
        }
    }
    None
}

fn parse_browse_sections(val: &Value) -> Vec<ShelfSection> {
    let mut sections = Vec::new();
    let contents = val
        .pointer("/contents/singleColumnBrowseResultsRenderer/tabs/0/tabRenderer/content/sectionListRenderer/contents")
        .or_else(|| val.pointer("/contents/sectionListRenderer/contents"))
        .or_else(|| val.pointer("/continuationContents/sectionListContinuation/contents"))
        .and_then(|v| v.as_array());

    let Some(contents) = contents else {
        return sections;
    };

    for entry in contents {
        if let Some(carousel) = entry.get("musicCarouselShelfRenderer") {
            let header = carousel.pointer("/header/musicCarouselShelfBasicHeaderRenderer");
            let title = header
                .and_then(|h| h.get("title"))
                .map(runs_to_string)
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "Featured".to_string());
            let subtitle = header
                .and_then(|h| h.get("strapline"))
                .map(runs_to_string)
                .filter(|s| !s.is_empty());

            let mut items = Vec::new();
            let mut has_responsive_items = false;

            if let Some(list) = carousel.get("contents").and_then(|v| v.as_array()) {
                for raw in list {
                    if let Some(mrlir) = raw.get("musicResponsiveListItemRenderer") {
                        has_responsive_items = true;
                        if let Some(item) = parse_responsive_list_item(mrlir) {
                            items.push(item);
                        }
                    } else if let Some(mtrir) = raw.get("musicTwoRowItemRenderer") {
                        if let Some(item) = parse_two_row_item(mtrir) {
                            items.push(item);
                        }
                    }
                }
            }

            if !items.is_empty() {
                sections.push(ShelfSection {
                    title,
                    subtitle,
                    layout: if has_responsive_items {
                        "quick_picks".to_string()
                    } else {
                        "carousel".to_string()
                    },
                    items: dedupe_browse_items(items),
                });
            }
        } else if let Some(shelf) = entry.get("musicShelfRenderer") {
            let title = shelf
                .get("title")
                .map(runs_to_string)
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "Songs".to_string());

            let mut items = Vec::new();
            if let Some(list) = shelf.get("contents").and_then(|v| v.as_array()) {
                for raw in list {
                    if let Some(mrlir) = raw.get("musicResponsiveListItemRenderer") {
                        if let Some(item) = parse_responsive_list_item(mrlir) {
                            items.push(item);
                        }
                    }
                }
            }

            if !items.is_empty() {
                sections.push(ShelfSection {
                    title,
                    subtitle: None,
                    layout: "list".to_string(),
                    items: dedupe_browse_items(items),
                });
            }
        } else if let Some(grid) = entry.get("gridRenderer") {
            let title = grid
                .pointer("/header/gridHeaderRenderer/title")
                .map(runs_to_string)
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "Browse".to_string());

            let mut items = Vec::new();
            if let Some(list) = grid.get("items").and_then(|v| v.as_array()) {
                for raw in list {
                    if let Some(mtrir) = raw.get("musicTwoRowItemRenderer") {
                        if let Some(item) = parse_two_row_item(mtrir) {
                            items.push(item);
                        }
                    }
                }
            }
            if !items.is_empty() {
                sections.push(ShelfSection {
                    title,
                    subtitle: None,
                    layout: "carousel".to_string(),
                    items: dedupe_browse_items(items),
                });
            }
        }
    }

    sections
}

fn parse_search_sections(val: &Value) -> Vec<ShelfSection> {
    let mut sections = Vec::new();
    let contents = val
        .pointer("/contents/tabbedSearchResultsRenderer/tabs/0/tabRenderer/content/sectionListRenderer/contents")
        .and_then(|v| v.as_array());

    let Some(contents) = contents else {
        return sections;
    };

    for entry in contents {
        if let Some(card) = entry.get("musicCardShelfRenderer") {
            let title = card
                .pointer("/header/musicCardShelfHeaderBasicRenderer/title")
                .map(runs_to_string)
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "Top result".to_string());

            let mut items = Vec::new();
            if let Some(top) = parse_card_shelf_top_item(card) {
                items.push(top);
            }
            if let Some(sub) = card.get("contents").and_then(|v| v.as_array()) {
                for raw in sub {
                    if let Some(mrlir) = raw.get("musicResponsiveListItemRenderer") {
                        if let Some(item) = parse_responsive_list_item(mrlir) {
                            items.push(item);
                        }
                    }
                }
            }
            if !items.is_empty() {
                sections.push(ShelfSection {
                    title,
                    subtitle: None,
                    layout: "list".to_string(),
                    items: dedupe_browse_items(items),
                });
            }
        } else if let Some(shelf) = entry.get("musicShelfRenderer") {
            let title = shelf
                .get("title")
                .map(runs_to_string)
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "Results".to_string());

            let mut items = Vec::new();
            if let Some(list) = shelf.get("contents").and_then(|v| v.as_array()) {
                for raw in list {
                    if let Some(mrlir) = raw.get("musicResponsiveListItemRenderer") {
                        if let Some(item) = parse_responsive_list_item(mrlir) {
                            items.push(item);
                        }
                    }
                }
            }
            if !items.is_empty() {
                sections.push(ShelfSection {
                    title,
                    subtitle: None,
                    layout: "list".to_string(),
                    items: dedupe_browse_items(items),
                });
            }
        } else if let Some(carousel) = entry.get("musicCarouselShelfRenderer") {
            let title = carousel
                .pointer("/header/musicCarouselShelfBasicHeaderRenderer/title")
                .map(runs_to_string)
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "More".to_string());

            let mut items = Vec::new();
            if let Some(list) = carousel.get("contents").and_then(|v| v.as_array()) {
                for raw in list {
                    if let Some(mtrir) = raw.get("musicTwoRowItemRenderer") {
                        if let Some(item) = parse_two_row_item(mtrir) {
                            items.push(item);
                        }
                    }
                }
            }
            if !items.is_empty() {
                sections.push(ShelfSection {
                    title,
                    subtitle: None,
                    layout: "carousel".to_string(),
                    items: dedupe_browse_items(items),
                });
            }
        }
    }

    sections
}

fn parse_search_continuation_sections(val: &Value) -> Vec<ShelfSection> {
    let mut items = Vec::new();
    let list = val
        .pointer("/continuationContents/musicShelfContinuation/contents")
        .or_else(|| val.pointer("/continuationContents/sectionListContinuation/contents"))
        .and_then(|v| v.as_array());

    if let Some(entries) = list {
        for raw in entries {
            if let Some(mrlir) = raw.get("musicResponsiveListItemRenderer") {
                if let Some(item) = parse_responsive_list_item(mrlir) {
                    items.push(item);
                }
            } else if let Some(shelf) = raw.get("musicShelfRenderer") {
                if let Some(sub) = shelf.get("contents").and_then(|v| v.as_array()) {
                    for entry in sub {
                        if let Some(mrlir) = entry.get("musicResponsiveListItemRenderer") {
                            if let Some(item) = parse_responsive_list_item(mrlir) {
                                items.push(item);
                            }
                        }
                    }
                }
            }
        }
    }

    if items.is_empty() {
        return Vec::new();
    }

    vec![ShelfSection {
        title: "More results".to_string(),
        subtitle: None,
        layout: "list".to_string(),
        items: dedupe_browse_items(items),
    }]
}

fn parse_playlist_continuation_tracks(val: &Value) -> Vec<Track> {
    let mut tracks = Vec::new();

    if let Some(list) = val
        .pointer("/continuationContents/musicPlaylistShelfContinuation/contents")
        .or_else(|| val.pointer("/continuationContents/musicShelfContinuation/contents"))
        .and_then(|v| v.as_array())
    {
        for entry in list {
            if let Some(mrlir) = entry.get("musicResponsiveListItemRenderer") {
                if let Some(track) = parse_track_from_mrlir(mrlir, None, None) {
                    tracks.push(track);
                }
            }
        }
    }

    if let Some(actions) = val
        .get("onResponseReceivedActions")
        .and_then(|v| v.as_array())
    {
        for action in actions {
            if let Some(items) = action
                .pointer("/appendContinuationItemsAction/continuationItems")
                .and_then(|v| v.as_array())
            {
                for entry in items {
                    if let Some(mrlir) = entry.get("musicResponsiveListItemRenderer") {
                        if let Some(track) = parse_track_from_mrlir(mrlir, None, None) {
                            tracks.push(track);
                        }
                    }
                }
            }
        }
    }

    tracks
}

/// Recursively locates InnerTube's next pagination token (`nextContinuationData.continuation`
/// or `continuationItemRenderer.continuationEndpoint.continuationCommand.token`).
pub fn extract_continuation(val: &Value) -> Option<String> {
    match val {
        Value::Object(map) => {
            if let Some(tok) = val
                .pointer("/nextContinuationData/continuation")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
            {
                return Some(tok.to_string());
            }
            if let Some(tok) = val
                .pointer("/continuationItemRenderer/continuationEndpoint/continuationCommand/token")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
            {
                return Some(tok.to_string());
            }
            for (k, v) in map {
                // Skip tab selectors or unrelated continuation chips
                if k == "chipCloudRenderer" || k == "header" {
                    continue;
                }
                if let Some(found) = extract_continuation(v) {
                    return Some(found);
                }
            }
            None
        }
        Value::Array(arr) => {
            for v in arr {
                if let Some(found) = extract_continuation(v) {
                    return Some(found);
                }
            }
            None
        }
        _ => None,
    }
}

fn parse_card_shelf_top_item(card: &Value) -> Option<BrowseItem> {
    let title = runs_to_string(card.get("title")?);
    let subtitle = card.get("subtitle").map(runs_to_string).unwrap_or_default();
    let thumbnail = card
        .pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails")
        .and_then(best_thumbnail)
        .unwrap_or_default();

    let nav = card.pointer("/title/runs/0/navigationEndpoint").or_else(|| card.get("onTap"));

    if let Some(video_id) = nav.and_then(|n| n.pointer("/watchEndpoint/videoId")).and_then(|v| v.as_str()) {
        let artists = card
            .pointer("/subtitle/runs")
            .map(extract_artists_from_runs)
            .unwrap_or_default();
        let duration_seconds = card
            .pointer("/subtitle/runs")
            .and_then(extract_duration_from_runs);
        return Some(BrowseItem::Song {
            track: Track {
                video_id: video_id.to_string(),
                title,
                artists,
                album: None,
                duration_seconds,
                thumbnail,
                is_explicit: has_explicit_badge(card),
            },
        });
    }

    if let Some(browse_id) = nav.and_then(|n| n.pointer("/browseEndpoint/browseId")).and_then(|v| v.as_str()) {
        let page_type = nav
            .and_then(|n| n.pointer("/browseEndpoint/browseEndpointContextSupportedConfigs/browseEndpointContextMusicConfig/pageType"))
            .and_then(|v| v.as_str())
            .unwrap_or_default();

        if page_type == "MUSIC_PAGE_TYPE_ARTIST" || browse_id.starts_with("UC") {
            return Some(BrowseItem::Artist {
                browse_id: browse_id.to_string(),
                name: title,
                subtitle,
                thumbnail,
            });
        } else if page_type == "MUSIC_PAGE_TYPE_ALBUM" || browse_id.starts_with("MPRE") {
            return Some(BrowseItem::Album {
                browse_id: browse_id.to_string(),
                playlist_id: None,
                title,
                subtitle,
                year: None,
                thumbnail,
                is_explicit: has_explicit_badge(card),
            });
        } else {
            return Some(BrowseItem::Playlist {
                browse_id: browse_id.to_string(),
                playlist_id: Some(browse_id.trim_start_matches("VL").to_string()),
                title,
                author: subtitle,
                thumbnail,
            });
        }
    }

    None
}

fn parse_responsive_list_item(mrlir: &Value) -> Option<BrowseItem> {
    // Check if this row is a song/video first
    if let Some(track) = parse_track_from_mrlir(mrlir, None, None) {
        return Some(BrowseItem::Song { track });
    }

    let browse_id = mrlir
        .pointer("/navigationEndpoint/browseEndpoint/browseId")
        .and_then(|v| v.as_str())?;
    let page_type = mrlir
        .pointer("/navigationEndpoint/browseEndpoint/browseEndpointContextSupportedConfigs/browseEndpointContextMusicConfig/pageType")
        .and_then(|v| v.as_str())
        .unwrap_or_default();

    let flex = mrlir.get("flexColumns").and_then(|v| v.as_array())?;
    let title = flex
        .first()
        .and_then(|c| c.pointer("/musicResponsiveListItemFlexColumnRenderer/text"))
        .map(runs_to_string)
        .filter(|s| !s.is_empty())?;
    let subtitle = flex
        .get(1)
        .and_then(|c| c.pointer("/musicResponsiveListItemFlexColumnRenderer/text"))
        .map(runs_to_string)
        .unwrap_or_default();
    let thumbnail = mrlir
        .pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails")
        .and_then(best_thumbnail)
        .unwrap_or_default();

    if page_type == "MUSIC_PAGE_TYPE_ARTIST" || browse_id.starts_with("UC") {
        Some(BrowseItem::Artist {
            browse_id: browse_id.to_string(),
            name: title,
            subtitle,
            thumbnail,
        })
    } else if page_type == "MUSIC_PAGE_TYPE_ALBUM" || browse_id.starts_with("MPRE") {
        let playlist_id = mrlir
            .pointer("/overlay/musicItemThumbnailOverlayRenderer/content/musicPlayButtonRenderer/playNavigationEndpoint/watchPlaylistEndpoint/playlistId")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());
        Some(BrowseItem::Album {
            browse_id: browse_id.to_string(),
            playlist_id,
            title,
            subtitle,
            year: extract_year_from_text(&flex.get(1).and_then(|c| c.pointer("/musicResponsiveListItemFlexColumnRenderer/text")).map(runs_to_string).unwrap_or_default()),
            thumbnail,
            is_explicit: has_explicit_badge(mrlir),
        })
    } else {
        let playlist_id = mrlir
            .pointer("/overlay/musicItemThumbnailOverlayRenderer/content/musicPlayButtonRenderer/playNavigationEndpoint/watchPlaylistEndpoint/playlistId")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string())
            .or_else(|| Some(browse_id.trim_start_matches("VL").to_string()));
        Some(BrowseItem::Playlist {
            browse_id: browse_id.to_string(),
            playlist_id,
            title,
            author: subtitle,
            thumbnail,
        })
    }
}

fn parse_track_from_mrlir(
    mrlir: &Value,
    fallback_thumbnail: Option<&str>,
    fallback_album: Option<AlbumRef>,
) -> Option<Track> {
    let video_id = mrlir
        .pointer("/playlistItemData/videoId")
        .or_else(|| mrlir.pointer("/overlay/musicItemThumbnailOverlayRenderer/content/musicPlayButtonRenderer/playNavigationEndpoint/watchEndpoint/videoId"))
        .or_else(|| mrlir.pointer("/flexColumns/0/musicResponsiveListItemFlexColumnRenderer/text/runs/0/navigationEndpoint/watchEndpoint/videoId"))
        .and_then(|v| v.as_str())?;

    if video_id.is_empty() {
        return None;
    }

    let flex = mrlir.get("flexColumns").and_then(|v| v.as_array())?;
    let title = flex
        .first()
        .and_then(|c| c.pointer("/musicResponsiveListItemFlexColumnRenderer/text"))
        .map(runs_to_string)
        .filter(|s| !s.is_empty())?;

    let mut artists = Vec::new();
    let mut album = fallback_album;
    let mut duration_seconds = None;

    for col in flex.iter().skip(1) {
        if let Some(runs) = col.pointer("/musicResponsiveListItemFlexColumnRenderer/text/runs") {
            let col_artists = extract_artists_from_runs(runs);
            if artists.is_empty() && !col_artists.is_empty() {
                artists = col_artists;
            }
            if album.is_none() {
                album = extract_album_from_runs(runs);
            }
            if duration_seconds.is_none() {
                duration_seconds = extract_duration_from_runs(runs);
            }
        }
    }

    if duration_seconds.is_none() {
        if let Some(fixed) = mrlir.get("fixedColumns").and_then(|v| v.as_array()) {
            for col in fixed {
                if let Some(runs) = col.pointer("/musicResponsiveListItemFixedColumnRenderer/text/runs") {
                    if let Some(d) = extract_duration_from_runs(runs) {
                        duration_seconds = Some(d);
                        break;
                    }
                }
            }
        }
    }

    // Fallback plain artist text from second flex column if runs didn't have browse endpoints
    if artists.is_empty() {
        if let Some(runs) = flex
            .get(1)
            .and_then(|c| c.pointer("/musicResponsiveListItemFlexColumnRenderer/text/runs"))
            .and_then(|v| v.as_array())
        {
            for r in runs {
                let txt = r.get("text").and_then(|t| t.as_str()).unwrap_or("").trim();
                if txt.is_empty()
                    || txt == "•"
                    || txt == ","
                    || txt == "&"
                    || txt.eq_ignore_ascii_case("Song")
                    || txt.eq_ignore_ascii_case("Video")
                    || txt.ends_with("plays")
                    || txt.ends_with("views")
                    || parse_duration_str(txt).is_some()
                {
                    continue;
                }
                artists.push(ArtistRef {
                    name: txt.to_string(),
                    browse_id: None,
                });
                break;
            }
        }
    }

    let thumbnail = mrlir
        .pointer("/thumbnail/musicThumbnailRenderer/thumbnail/thumbnails")
        .and_then(best_thumbnail)
        .or_else(|| fallback_thumbnail.map(|s| s.to_string()))
        .unwrap_or_else(|| format!("https://i.ytimg.com/vi/{video_id}/hqdefault.jpg"));

    Some(Track {
        video_id: video_id.to_string(),
        title,
        artists,
        album,
        duration_seconds,
        thumbnail,
        is_explicit: has_explicit_badge(mrlir),
    })
}

fn parse_two_row_item(mtrir: &Value) -> Option<BrowseItem> {
    let title = mtrir.get("title").map(runs_to_string).filter(|s| !s.is_empty())?;
    let subtitle = mtrir.get("subtitle").map(runs_to_string).unwrap_or_default();
    let thumbnail = mtrir
        .pointer("/thumbnailRenderer/musicThumbnailRenderer/thumbnail/thumbnails")
        .and_then(best_thumbnail)
        .unwrap_or_default();

    let nav = mtrir.get("navigationEndpoint")?;

    if let Some(video_id) = nav.pointer("/watchEndpoint/videoId").and_then(|v| v.as_str()) {
        let artists = mtrir
            .pointer("/subtitle/runs")
            .map(extract_artists_from_runs)
            .unwrap_or_default();
        return Some(BrowseItem::Song {
            track: Track {
                video_id: video_id.to_string(),
                title,
                artists,
                album: None,
                duration_seconds: None,
                thumbnail,
                is_explicit: has_explicit_badge(mtrir),
            },
        });
    }

    let browse_id = nav.pointer("/browseEndpoint/browseId").and_then(|v| v.as_str())?;
    let page_type = nav
        .pointer("/browseEndpoint/browseEndpointContextSupportedConfigs/browseEndpointContextMusicConfig/pageType")
        .and_then(|v| v.as_str())
        .unwrap_or_default();

    let playlist_id = mtrir
        .pointer("/thumbnailOverlay/musicItemThumbnailOverlayRenderer/content/musicPlayButtonRenderer/playNavigationEndpoint/watchPlaylistEndpoint/playlistId")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    if page_type == "MUSIC_PAGE_TYPE_ARTIST" || browse_id.starts_with("UC") {
        Some(BrowseItem::Artist {
            browse_id: browse_id.to_string(),
            name: title,
            subtitle,
            thumbnail,
        })
    } else if page_type == "MUSIC_PAGE_TYPE_ALBUM" || browse_id.starts_with("MPRE") {
        Some(BrowseItem::Album {
            browse_id: browse_id.to_string(),
            playlist_id,
            title,
            year: extract_year_from_text(&subtitle),
            subtitle,
            thumbnail,
            is_explicit: has_explicit_badge(mtrir),
        })
    } else {
        Some(BrowseItem::Playlist {
            browse_id: browse_id.to_string(),
            playlist_id: playlist_id.or_else(|| Some(browse_id.trim_start_matches("VL").to_string())),
            title,
            author: subtitle,
            thumbnail,
        })
    }
}

fn parse_up_next_response(val: &Value) -> UpNextData {
    let mut tracks = Vec::new();
    let mut seen = std::collections::HashSet::new();
    let mut lyrics_browse_id = None;

    let tabs = val
        .pointer("/contents/singleColumnMusicWatchNextResultsRenderer/tabbedRenderer/watchNextTabbedResultsRenderer/tabs")
        .and_then(|v| v.as_array());

    if let Some(tabs) = tabs {
        for tab in tabs {
            if let Some(renderer) = tab.get("tabRenderer") {
                let title = renderer
                    .get("title")
                    .and_then(|t| t.as_str())
                    .unwrap_or_default();
                let browse_id = renderer
                    .pointer("/endpoint/browseEndpoint/browseId")
                    .and_then(|v| v.as_str());
                if title.eq_ignore_ascii_case("Lyrics")
                    || browse_id.map(|id| id.starts_with("MPLYt")).unwrap_or(false)
                {
                    if let Some(id) = browse_id {
                        lyrics_browse_id = Some(id.to_string());
                    }
                }

                let queue_contents = renderer
                    .pointer("/content/musicQueueRenderer/content/playlistPanelRenderer/contents")
                    .and_then(|v| v.as_array());
                if let Some(entries) = queue_contents {
                    for entry in entries {
                        let panel = entry
                            .get("playlistPanelVideoRenderer")
                            .or_else(|| {
                                entry.pointer("/playlistPanelVideoWrapperRenderer/primaryRenderer/playlistPanelVideoRenderer")
                            });
                        if let Some(p) = panel {
                            if let Some(track) = parse_playlist_panel_video(p) {
                                if seen.insert(track.video_id.clone()) {
                                    tracks.push(track);
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    UpNextData {
        tracks,
        lyrics_browse_id,
    }
}

fn parse_playlist_panel_video(panel: &Value) -> Option<Track> {
    let video_id = panel.get("videoId").and_then(|v| v.as_str())?;
    let title = panel.get("title").map(runs_to_string).filter(|s| !s.is_empty())?;
    let mut artists = panel
        .pointer("/longBylineText/runs")
        .or_else(|| panel.pointer("/shortBylineText/runs"))
        .map(extract_artists_from_runs)
        .unwrap_or_default();
    if artists.is_empty() {
        let fallback_name = panel
            .get("shortBylineText")
            .map(runs_to_string)
            .unwrap_or_default();
        if !fallback_name.is_empty() {
            artists.push(ArtistRef {
                name: fallback_name,
                browse_id: None,
            });
        }
    }
    let album = panel
        .pointer("/longBylineText/runs")
        .and_then(extract_album_from_runs);
    let duration_seconds = panel
        .pointer("/lengthText/runs")
        .and_then(extract_duration_from_runs);
    let thumbnail = panel
        .pointer("/thumbnail/thumbnails")
        .and_then(best_thumbnail)
        .unwrap_or_else(|| format!("https://i.ytimg.com/vi/{video_id}/hqdefault.jpg"));

    Some(Track {
        video_id: video_id.to_string(),
        title,
        artists,
        album,
        duration_seconds,
        thumbnail,
        is_explicit: has_explicit_badge(panel),
    })
}

fn dedupe_browse_items(items: Vec<BrowseItem>) -> Vec<BrowseItem> {
    let mut seen = HashSet::new();
    let mut out = Vec::with_capacity(items.len());
    for item in items {
        let key = match &item {
            BrowseItem::Song { track } => format!("s:{}", track.video_id),
            BrowseItem::Album { browse_id, .. } => format!("al:{browse_id}"),
            BrowseItem::Artist { browse_id, .. } => format!("ar:{browse_id}"),
            BrowseItem::Playlist { browse_id, .. } => format!("pl:{browse_id}"),
        };
        if seen.insert(key) {
            out.push(item);
        }
    }
    out
}

fn find_first_playlist_id(val: &Value) -> Option<String> {
    match val {
        Value::Object(map) => {
            if let Some(pid) = map.get("playlistId").and_then(|v| v.as_str()) {
                if !pid.is_empty() {
                    return Some(pid.to_string());
                }
            }
            for v in map.values() {
                if let Some(found) = find_first_playlist_id(v) {
                    return Some(found);
                }
            }
            None
        }
        Value::Array(arr) => {
            for v in arr {
                if let Some(found) = find_first_playlist_id(v) {
                    return Some(found);
                }
            }
            None
        }
        _ => None,
    }
}

fn has_explicit_badge(node: &Value) -> bool {
    let badges = node
        .get("badges")
        .or_else(|| node.get("subtitleBadges"))
        .and_then(|v| v.as_array());
    let Some(badges) = badges else {
        return false;
    };
    badges.iter().any(|b| {
        b.pointer("/musicInlineBadgeRenderer/icon/iconType")
            .and_then(|v| v.as_str())
            == Some("MUSIC_EXPLICIT_BADGE")
    })
}

fn runs_to_string(node: &Value) -> String {
    if let Some(simple) = node.get("simpleText").and_then(|v| v.as_str()) {
        return simple.trim().to_string();
    }
    let arr = node.get("runs").and_then(|v| v.as_array()).or_else(|| node.as_array());
    let Some(arr) = arr else {
        return String::new();
    };
    arr.iter()
        .filter_map(|r| r.get("text").and_then(|t| t.as_str()))
        .collect::<String>()
        .trim()
        .to_string()
}

fn extract_artists_from_runs(runs: &Value) -> Vec<ArtistRef> {
    let Some(arr) = runs.as_array() else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for run in arr {
        let Some(text) = run.get("text").and_then(|t| t.as_str()) else {
            continue;
        };
        let browse_id = run
            .pointer("/navigationEndpoint/browseEndpoint/browseId")
            .and_then(|v| v.as_str());
        let page_type = run
            .pointer("/navigationEndpoint/browseEndpoint/browseEndpointContextSupportedConfigs/browseEndpointContextMusicConfig/pageType")
            .and_then(|v| v.as_str())
            .unwrap_or_default();

        if let Some(bid) = browse_id {
            if page_type == "MUSIC_PAGE_TYPE_ARTIST" || bid.starts_with("UC") {
                out.push(ArtistRef {
                    name: text.trim().to_string(),
                    browse_id: Some(bid.to_string()),
                });
            }
        }
    }
    out
}

fn extract_album_from_runs(runs: &Value) -> Option<AlbumRef> {
    let arr = runs.as_array()?;
    for run in arr {
        let text = run.get("text").and_then(|t| t.as_str())?;
        let browse_id = run
            .pointer("/navigationEndpoint/browseEndpoint/browseId")
            .and_then(|v| v.as_str());
        let page_type = run
            .pointer("/navigationEndpoint/browseEndpoint/browseEndpointContextSupportedConfigs/browseEndpointContextMusicConfig/pageType")
            .and_then(|v| v.as_str())
            .unwrap_or_default();

        if let Some(bid) = browse_id {
            if page_type == "MUSIC_PAGE_TYPE_ALBUM" || bid.starts_with("MPRE") {
                return Some(AlbumRef {
                    name: text.trim().to_string(),
                    browse_id: Some(bid.to_string()),
                });
            }
        }
    }
    None
}

fn extract_duration_from_runs(runs: &Value) -> Option<u32> {
    let arr = runs.as_array()?;
    for run in arr.iter().rev() {
        if let Some(txt) = run.get("text").and_then(|t| t.as_str()) {
            if let Some(sec) = parse_duration_str(txt.trim()) {
                return Some(sec);
            }
        }
    }
    None
}

pub fn parse_duration_str(s: &str) -> Option<u32> {
    if !s.contains(':') {
        return None;
    }
    let parts: Vec<&str> = s.split(':').collect();
    if parts.len() < 2 || parts.len() > 3 {
        return None;
    }
    let nums: Option<Vec<u32>> = parts.iter().map(|p| p.parse::<u32>().ok()).collect();
    let nums = nums?;
    match nums.as_slice() {
        [m, s] if *s < 60 => Some(m * 60 + s),
        [h, m, s] if *m < 60 && *s < 60 => Some(h * 3600 + m * 60 + s),
        _ => None,
    }
}

fn extract_year_from_text(s: &str) -> Option<String> {
    s.split(|c: char| !c.is_ascii_digit())
        .find(|tok| tok.len() == 4 && (tok.starts_with("19") || tok.starts_with("20")))
        .map(|t| t.to_string())
}

pub fn best_thumbnail(thumbnails: &Value) -> Option<String> {
    let arr = thumbnails.as_array()?;
    let url = arr
        .iter()
        .max_by_key(|t| t.get("width").and_then(|w| w.as_u64()).unwrap_or(0))
        .and_then(|t| t.get("url").and_then(|u| u.as_str()))?;
    Some(upscale_thumbnail_url(url))
}

pub fn upscale_thumbnail_url(url: &str) -> String {
    if url.contains("lh3.googleusercontent.com") {
        if let Some(idx) = url.rfind('=') {
            return format!("{}=w544-h544-l90-rj", &url[..idx]);
        }
    }
    url.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_durations_correctly() {
        assert_eq!(parse_duration_str("3:45"), Some(225));
        assert_eq!(parse_duration_str("0:09"), Some(9));
        assert_eq!(parse_duration_str("1:02:10"), Some(3730));
        assert_eq!(parse_duration_str("not-a-time"), None);
        assert_eq!(parse_duration_str("3:75"), None);
    }

    #[test]
    fn upscales_google_thumbnails() {
        let raw = "https://lh3.googleusercontent.com/abc123=w60-h60-l90-rj";
        assert_eq!(
            upscale_thumbnail_url(raw),
            "https://lh3.googleusercontent.com/abc123=w544-h544-l90-rj"
        );
        let yt = "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg";
        assert_eq!(upscale_thumbnail_url(yt), yt);
    }

    #[test]
    fn parses_mrlir_song_fixture() {
        let sample = json!({
            "playlistItemData": { "videoId": "abc123XYZ00" },
            "flexColumns": [
                {
                    "musicResponsiveListItemFlexColumnRenderer": {
                        "text": { "runs": [{ "text": "Midnight City" }] }
                    }
                },
                {
                    "musicResponsiveListItemFlexColumnRenderer": {
                        "text": {
                            "runs": [
                                {
                                    "text": "M83",
                                    "navigationEndpoint": {
                                        "browseEndpoint": {
                                            "browseId": "UC12345",
                                            "browseEndpointContextSupportedConfigs": {
                                                "browseEndpointContextMusicConfig": {
                                                    "pageType": "MUSIC_PAGE_TYPE_ARTIST"
                                                }
                                            }
                                        }
                                    }
                                },
                                { "text": " • " },
                                { "text": "4:03" }
                            ]
                        }
                    }
                }
            ],
            "thumbnail": {
                "musicThumbnailRenderer": {
                    "thumbnail": {
                        "thumbnails": [
                            { "url": "https://lh3.googleusercontent.com/cover=w120-h120-l90-rj", "width": 120 }
                        ]
                    }
                }
            }
        });

        let track = parse_track_from_mrlir(&sample, None, None).expect("should parse track");
        assert_eq!(track.video_id, "abc123XYZ00");
        assert_eq!(track.title, "Midnight City");
        assert_eq!(track.artists.len(), 1);
        assert_eq!(track.artists[0].name, "M83");
        assert_eq!(track.duration_seconds, Some(243));
        assert!(track.thumbnail.ends_with("=w544-h544-l90-rj"));
    }

    #[test]
    fn extracts_continuation_tokens_from_both_formats() {
        let legacy = json!({
            "continuations": [
                { "nextContinuationData": { "continuation": "4qmFsg_LEGACY_TOK" } }
            ]
        });
        assert_eq!(
            extract_continuation(&legacy),
            Some("4qmFsg_LEGACY_TOK".to_string())
        );

        let modern = json!({
            "contents": [
                {
                    "continuationItemRenderer": {
                        "continuationEndpoint": {
                            "continuationCommand": { "token": "EooD_MODERN_TOK" }
                        }
                    }
                }
            ]
        });
        assert_eq!(
            extract_continuation(&modern),
            Some("EooD_MODERN_TOK".to_string())
        );
    }

    #[test]
    fn picks_best_720p_h264_video_format() {
        let formats = vec![
            json!({
                "url": "https://cdn.example/1080av1.mp4",
                "mimeType": "video/mp4; codecs=\"av01.0.08M.08\"",
                "width": 1920,
                "height": 1080,
                "averageBitrate": 2_200_000
            }),
            json!({
                "url": "https://cdn.example/720vp9.webm",
                "mimeType": "video/webm; codecs=\"vp9\"",
                "width": 1280,
                "height": 720,
                "averageBitrate": 1_500_000
            }),
            json!({
                "url": "https://cdn.example/720h264.mp4",
                "mimeType": "video/mp4; codecs=\"avc1.64001f\"",
                "width": 1280,
                "height": 720,
                "fps": 30,
                "averageBitrate": 1_200_000
            }),
            json!({
                "url": "https://cdn.example/audio.webm",
                "mimeType": "audio/webm; codecs=\"opus\"",
                "averageBitrate": 160_000
            }),
        ];

        let best = pick_best_direct_video_format(&formats, 720, Some(180))
            .expect("should pick 720p H.264 video");
        assert_eq!(best.url, "https://cdn.example/720h264.mp4");
        assert_eq!(best.mime_type, "video/mp4");
        assert_eq!(best.height, Some(720));
        assert_eq!(best.width, Some(1280));
        assert_eq!(best.fps, Some(30));
    }

    #[test]
    fn picks_best_1080p_h264_video_format() {
        let formats = vec![
            json!({
                "url": "https://cdn.example/2160vp9.webm",
                "mimeType": "video/webm; codecs=\"vp9\"",
                "width": 3840,
                "height": 2160,
                "averageBitrate": 17_000_000
            }),
            json!({
                "url": "https://cdn.example/1080vp9.webm",
                "mimeType": "video/webm; codecs=\"vp9\"",
                "width": 1920,
                "height": 1080,
                "averageBitrate": 2_700_000
            }),
            json!({
                "url": "https://cdn.example/1080h264.mp4",
                "mimeType": "video/mp4; codecs=\"avc1.640028\"",
                "width": 1920,
                "height": 1080,
                "fps": 24,
                "averageBitrate": 4_300_000
            }),
            json!({
                "url": "https://cdn.example/720h264.mp4",
                "mimeType": "video/mp4; codecs=\"avc1.4D401F\"",
                "width": 1280,
                "height": 720,
                "averageBitrate": 2_300_000
            }),
        ];

        let best = pick_best_direct_video_format(&formats, 1080, Some(201))
            .expect("should pick 1080p H.264 video");
        assert_eq!(best.url, "https://cdn.example/1080h264.mp4");
        assert_eq!(best.height, Some(1080));
        assert_eq!(best.width, Some(1920));
    }

    #[test]
    fn extracts_mv_counterpart_from_next_wrapper() {
        let sample = json!({
            "contents": {
                "singleColumnMusicWatchNextResultsRenderer": {
                    "tabbedRenderer": {
                        "watchNextTabbedResultsRenderer": {
                            "tabs": [{
                                "tabRenderer": {
                                    "content": {
                                        "musicQueueRenderer": {
                                            "content": {
                                                "playlistPanelRenderer": {
                                                    "contents": [{
                                                        "playlistPanelVideoWrapperRenderer": {
                                                            "primaryRenderer": {
                                                                "playlistPanelVideoRenderer": {
                                                                    "videoId": "ATV_SONG_01"
                                                                }
                                                            },
                                                            "counterpart": [{
                                                                "counterpartRenderer": {
                                                                    "playlistPanelVideoRenderer": {
                                                                        "videoId": "OMV_VIDEO_99"
                                                                    }
                                                                }
                                                            }]
                                                        }
                                                    }]
                                                }
                                            }
                                        }
                                    }
                                }
                            }]
                        }
                    }
                }
            }
        });

        assert_eq!(
            extract_mv_counterpart(&sample, "ATV_SONG_01"),
            Some("OMV_VIDEO_99".to_string())
        );
        assert_eq!(extract_mv_counterpart(&sample, "OTHER_ID"), None);
    }

    #[test]
    fn detects_topic_and_provided_art_tracks() {
        let topic = json!({
            "videoDetails": {
                "author": "IVE - Topic",
                "shortDescription": "Provided to YouTube by The Orchard Enterprises"
            }
        });
        assert!(detect_is_art_track(&topic, Some(1280), Some(720)));

        let mv = json!({
            "videoDetails": {
                "author": "STARSHIP",
                "shortDescription": "IVE Official Music Video"
            }
        });
        assert!(!detect_is_art_track(&mv, Some(1280), Some(720)));
        assert!(detect_is_art_track(&mv, Some(720), Some(720)));
    }

    #[test]
    fn parses_account_menu_profile_fixture() {
        let sample = json!({
            "actions": [{
                "openPopupAction": {
                    "popup": {
                        "multiPageMenuRenderer": {
                            "header": {
                                "activeAccountHeaderRenderer": {
                                    "accountName": { "runs": [{ "text": "Fathur" }] },
                                    "email": { "runs": [{ "text": "fathur@example.com" }] },
                                    "channelHandle": { "runs": [{ "text": "@fathuur7" }] },
                                    "accountPhoto": {
                                        "thumbnails": [
                                            { "url": "https://yt3.googleusercontent.com/s88-c-k-c0x00ffffff-no-rj", "width": 88, "height": 88 }
                                        ]
                                    }
                                }
                            },
                            "sections": [{
                                "multiPageMenuSectionRenderer": {
                                    "items": [{
                                        "compactLinkRenderer": {
                                            "navigationEndpoint": {
                                                "browseEndpoint": { "browseId": "UCxyz123456789" }
                                            }
                                        }
                                    }]
                                }
                            }]
                        }
                    }
                }
            }]
        });

        let prof = parse_account_menu_profile(&sample).expect("expected profile");
        assert_eq!(prof.name, "Fathur");
        assert_eq!(prof.handle.as_deref(), Some("@fathuur7"));
        assert_eq!(prof.email.as_deref(), Some("fathur@example.com"));
        assert_eq!(prof.channel_id.as_deref(), Some("UCxyz123456789"));
        assert!(prof.avatar_url.unwrap().starts_with("https://yt3.googleusercontent.com/"));
    }

    #[test]
    fn parses_up_next_queue_deduplicated_and_lyrics_browse_id() {
        let sample = json!({
            "contents": {
                "singleColumnMusicWatchNextResultsRenderer": {
                    "tabbedRenderer": {
                        "watchNextTabbedResultsRenderer": {
                            "tabs": [
                                {
                                    "tabRenderer": {
                                        "title": "Up next",
                                        "content": {
                                            "musicQueueRenderer": {
                                                "content": {
                                                    "playlistPanelRenderer": {
                                                        "contents": [
                                                            {
                                                                "playlistPanelVideoRenderer": {
                                                                    "videoId": "seed01",
                                                                    "title": { "runs": [{ "text": "Bintang Yang Sempurna" }] },
                                                                    "shortBylineText": { "runs": [{ "text": "Artist A" }] },
                                                                    "lengthText": { "runs": [{ "text": "4:02" }] }
                                                                }
                                                            },
                                                            {
                                                                "playlistPanelVideoWrapperRenderer": {
                                                                    "primaryRenderer": {
                                                                        "playlistPanelVideoRenderer": {
                                                                            "videoId": "rec02",
                                                                            "title": { "runs": [{ "text": "Recommended Track" }] },
                                                                            "shortBylineText": { "runs": [{ "text": "Artist B" }] },
                                                                            "lengthText": { "runs": [{ "text": "3:30" }] }
                                                                        }
                                                                    }
                                                                }
                                                            },
                                                            {
                                                                "playlistPanelVideoRenderer": {
                                                                    "videoId": "rec02",
                                                                    "title": { "runs": [{ "text": "Duplicate Recommended Track" }] },
                                                                    "shortBylineText": { "runs": [{ "text": "Artist B" }] }
                                                                }
                                                            }
                                                        ]
                                                    }
                                                }
                                            }
                                        }
                                    }
                                },
                                {
                                    "tabRenderer": {
                                        "title": "Lirik",
                                        "endpoint": {
                                            "browseEndpoint": { "browseId": "MPLYt_123456" }
                                        }
                                    }
                                }
                            ]
                        }
                    }
                }
            }
        });

        let up = parse_up_next_response(&sample);
        assert_eq!(up.tracks.len(), 2);
        assert_eq!(up.tracks[0].video_id, "seed01");
        assert_eq!(up.tracks[1].video_id, "rec02");
        assert_eq!(up.lyrics_browse_id.as_deref(), Some("MPLYt_123456"));
    }

    #[test]
    fn prefers_aac_on_macos_and_opus_elsewhere() {
        let formats = vec![
            json!({
                "url": "https://cdn.example/audio.webm",
                "mimeType": "audio/webm; codecs=\"opus\"",
                "averageBitrate": 160_000
            }),
            json!({
                "url": "https://cdn.example/audio.m4a",
                "mimeType": "audio/mp4; codecs=\"mp4a.40.2\"",
                "averageBitrate": 129_000
            }),
        ];

        let mac_pick = pick_best_direct_audio_format_for_platform(&formats, None, Some(180), true)
            .expect("macOS should select AAC audio/mp4");
        assert_eq!(mac_pick.mime_type, "audio/mp4");
        assert_eq!(mac_pick.url, "https://cdn.example/audio.m4a");

        let other_pick =
            pick_best_direct_audio_format_for_platform(&formats, None, Some(180), false)
                .expect("non-macOS should select Opus audio/webm");
        assert_eq!(other_pick.mime_type, "audio/webm");
        assert_eq!(other_pick.url, "https://cdn.example/audio.webm");
    }
}
