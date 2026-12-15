import { invoke } from "@tauri-apps/api/core";
import type {
  AccountProfile,
  AlbumDetail,
  AppSettings,
  ArtistDetail,
  BackendBootstrap,
  CachedTrackInfo,
  CacheSummary,
  DiscordRpcStatus,
  FriendsActivityFeed,
  HistoryEntry,
  HomePageData,
  ListenBrainzValidation,
  ListeningStats,
  LocalPlaylist,
  LocalPlaylistDetail,
  LyricsData,
  PersistedQueue,
  PlaylistContinuationData,
  PlaylistDetail,
  ResolvedStreamInfo,
  ResolvedVideoInfo,
  SearchPageData,
  SearchSuggestionsData,
  SponsorSegment,
  Track,
  UpdateCheckResult,
  UpNextData,
  YtmSyncResult,
} from "../types/music";

export const api = {
  getBootstrap: () => invoke<BackendBootstrap>("get_bootstrap"),
  getHome: () => invoke<HomePageData>("get_home"),
  getHomeContinuation: (continuation: string) =>
    invoke<HomePageData>("get_home_continuation", { continuation }),
  getExplore: () => invoke<HomePageData>("get_explore"),
  getSearchSuggestions: (query: string) =>
    invoke<SearchSuggestionsData>("get_search_suggestions", { query }),
  searchMusic: (query: string, filter: string) =>
    invoke<SearchPageData>("search_music", { query, filter }),
  searchMusicContinuation: (query: string, filter: string, continuation: string) =>
    invoke<SearchPageData>("search_music_continuation", { query, filter, continuation }),
  getAlbum: (browseId: string) => invoke<AlbumDetail>("get_album", { browseId }),
  getPlaylist: (browseId: string) => invoke<PlaylistDetail>("get_playlist", { browseId }),
  getPlaylistContinuation: (continuation: string) =>
    invoke<PlaylistContinuationData>("get_playlist_continuation", { continuation }),
  getArtist: (browseId: string) => invoke<ArtistDetail>("get_artist", { browseId }),
  getUpNext: (videoId: string, playlistId?: string | null) =>
    invoke<UpNextData>("get_up_next", { videoId, playlistId: playlistId ?? null }),

  resolveTrackStream: (track: Track) =>
    invoke<ResolvedStreamInfo>("resolve_track_stream", { track }),
  resolveTrackVideo: (track: Track, maxHeight = 720) =>
    invoke<ResolvedVideoInfo>("resolve_track_video", { track, maxHeight }),
  downloadTrackOffline: (track: Track) =>
    invoke<CachedTrackInfo>("download_track_offline", { track }),
  removeCachedTrack: (videoId: string) =>
    invoke<CacheSummary>("remove_cached_track", { videoId }),
  getCacheSummary: () => invoke<CacheSummary>("get_cache_summary"),
  clearUnpinnedCache: () => invoke<CacheSummary>("clear_unpinned_cache"),

  getLyrics: (params: {
    videoId: string;
    title: string;
    artist: string;
    album?: string | null;
    durationSeconds?: number | null;
    preferredProvider?: string;
    lyricsBrowseId?: string | null;
  }) =>
    invoke<LyricsData>("get_lyrics", {
      videoId: params.videoId,
      title: params.title,
      artist: params.artist,
      album: params.album ?? null,
      durationSeconds: params.durationSeconds ?? null,
      preferredProvider: params.preferredProvider ?? "auto",
      lyricsBrowseId: params.lyricsBrowseId ?? null,
    }),

  toggleLike: (track: Track) => invoke<boolean>("toggle_like", { track }),
  getLikedTracks: () => invoke<Track[]>("get_liked_tracks"),
  listPlaylists: () => invoke<LocalPlaylist[]>("list_playlists"),
  createPlaylist: (name: string) => invoke<LocalPlaylist>("create_playlist", { name }),
  renamePlaylist: (playlistId: string, name: string) =>
    invoke<void>("rename_playlist", { playlistId, name }),
  deletePlaylist: (playlistId: string) => invoke<void>("delete_playlist", { playlistId }),
  getLocalPlaylistDetail: (playlistId: string) =>
    invoke<LocalPlaylistDetail | null>("get_local_playlist_detail", { playlistId }),
  addTrackToPlaylist: (playlistId: string, track: Track) =>
    invoke<void>("add_track_to_playlist", { playlistId, track }),
  removeTrackFromPlaylist: (playlistId: string, videoId: string) =>
    invoke<void>("remove_track_from_playlist", { playlistId, videoId }),
  reorderPlaylistTrack: (playlistId: string, fromIndex: number, toIndex: number) =>
    invoke<LocalPlaylistDetail | null>("reorder_playlist_track", {
      playlistId,
      fromIndex,
      toIndex,
    }),

  recordPlay: (track: Track) => invoke<void>("record_play", { track }),
  getHistory: (limit = 100) => invoke<HistoryEntry[]>("get_history", { limit }),
  clearHistory: () => invoke<void>("clear_history"),
  getListeningStats: (days?: number | null) =>
    invoke<ListeningStats>("get_listening_stats", { days: days ?? null }),
  saveSettings: (settings: AppSettings) => invoke<void>("save_settings", { settings }),
  saveQueueState: (queue: PersistedQueue) => invoke<void>("save_queue_state", { queue }),
  setTrayTooltip: (tooltip: string) => invoke<void>("set_tray_tooltip", { tooltip }),

  getSponsorSegments: (videoId: string) =>
    invoke<SponsorSegment[]>("get_sponsor_segments", { videoId }),
  updateDiscordPresence: (params: {
    track: Track | null;
    isPlaying: boolean;
    positionSeconds: number;
    durationSeconds: number;
  }) => invoke<DiscordRpcStatus>("update_discord_presence", params),
  getDiscordRpcStatus: () => invoke<DiscordRpcStatus>("get_discord_rpc_status"),
  validateListenBrainzToken: (token: string) =>
    invoke<ListenBrainzValidation>("validate_listenbrainz_token", { token }),
  submitListenBrainzListen: (params: {
    track: Track;
    playingNow: boolean;
    listenedAt?: number | null;
  }) =>
    invoke<void>("submit_listenbrainz_listen", {
      track: params.track,
      playingNow: params.playingNow,
      listenedAt: params.listenedAt ?? null,
    }),
  getListenBrainzFriendsFeed: () =>
    invoke<FriendsActivityFeed>("get_listenbrainz_friends_feed"),
  saveShareCardPng: (filename: string, pngBase64: string) =>
    invoke<string>("save_share_card_png", { filename, pngBase64 }),
  checkForUpdates: () => invoke<UpdateCheckResult>("check_for_updates"),
  installUpdate: (tagName: string) => invoke<void>("install_update", { tagName }),
  openExternalUrl: (url: string) => invoke<void>("open_external_url", { url }),
  toggleMiniPlayer: () => invoke<boolean>("toggle_mini_player"),
  isMiniPlayerOpen: () => invoke<boolean>("is_mini_player_open"),
  setMiniPlayerMode: (videoMode: boolean, width?: number, height?: number) =>
    invoke<void>("set_mini_player_mode", { videoMode, width, height }),
  focusMainWindow: () => invoke<void>("focus_main_window"),

  openYtmLoginWindow: () => invoke<void>("open_ytm_login_window"),
  completeYtmLoginFromWindow: () =>
    invoke<AccountProfile>("complete_ytm_login_from_window"),
  loginYtmWithCookie: (cookie: string, authUser = "0") =>
    invoke<AccountProfile>("login_ytm_with_cookie", { cookie, authUser }),
  logoutYtm: () => invoke<void>("logout_ytm"),
  getYtmAccount: () => invoke<AccountProfile | null>("get_ytm_account"),
  syncYtmLibrary: () => invoke<YtmSyncResult>("sync_ytm_library"),
};

export function proxyImageUrl(serverPort: number, serverToken: string, url: string): string {
  if (!serverPort || !serverToken || !url) return url;
  return `http://127.0.0.1:${serverPort}/image?url=${encodeURIComponent(url)}&token=${encodeURIComponent(serverToken)}`;
}

export function artistNames(track: Track): string {
  if (!track.artists || track.artists.length === 0) return "Unknown Artist";
  return track.artists.map((a) => a.name).join(", ");
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return "--:--";
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function formatRelativeTime(unixSec: number): string {
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - unixSec);
  if (diff < 60) return "Just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)}d ago`;
  return new Date(unixSec * 1000).toLocaleDateString();
}
