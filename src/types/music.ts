export interface ArtistRef {
  name: string;
  browseId: string | null;
}

export interface AlbumRef {
  name: string;
  browseId: string | null;
}

export interface Track {
  videoId: string;
  title: string;
  artists: ArtistRef[];
  album: AlbumRef | null;
  durationSeconds: number | null;
  thumbnail: string;
  isExplicit: boolean;
}

export type BrowseItem =
  | { kind: "song"; track: Track }
  | {
      kind: "album";
      browseId: string;
      playlistId: string | null;
      title: string;
      subtitle: string;
      year: string | null;
      thumbnail: string;
      isExplicit: boolean;
    }
  | {
      kind: "artist";
      browseId: string;
      name: string;
      subtitle: string;
      thumbnail: string;
    }
  | {
      kind: "playlist";
      browseId: string;
      playlistId: string | null;
      title: string;
      author: string;
      thumbnail: string;
    };

export interface ShelfSection {
  title: string;
  subtitle: string | null;
  layout: "quick_picks" | "carousel" | "list" | string;
  items: BrowseItem[];
}

export interface HomePageData {
  sections: ShelfSection[];
  continuation: string | null;
}

export interface SearchSuggestionsData {
  queries: string[];
  items: BrowseItem[];
}

export interface SearchPageData {
  query: string;
  filter: string;
  sections: ShelfSection[];
  continuation: string | null;
}

export interface AlbumDetail {
  browseId: string;
  playlistId: string | null;
  title: string;
  artists: ArtistRef[];
  year: string | null;
  description: string | null;
  thumbnail: string;
  tracks: Track[];
}

export interface PlaylistDetail {
  browseId: string;
  title: string;
  author: string;
  description: string | null;
  trackCountText: string | null;
  thumbnail: string;
  tracks: Track[];
  continuation: string | null;
}

export interface PlaylistContinuationData {
  tracks: Track[];
  continuation: string | null;
}

export interface ArtistDetail {
  browseId: string;
  name: string;
  description: string | null;
  subscribers: string | null;
  thumbnail: string;
  topSongs: Track[];
  sections: ShelfSection[];
}

export interface UpNextData {
  tracks: Track[];
  lyricsBrowseId: string | null;
}

export interface ResolvedStreamInfo {
  videoId: string;
  streamUrl: string;
  mimeType: string;
  bitrateKbps: number | null;
  loudnessDb: number | null;
  durationSeconds: number | null;
  source: "cache" | "innertube" | "yt-dlp" | string;
  isCached: boolean;
  isPinned: boolean;
}

export interface ResolvedVideoInfo {
  videoId: string;
  trackVideoId: string;
  streamUrl: string;
  mimeType: string;
  width: number | null;
  height: number | null;
  fps: number | null;
  bitrateKbps: number | null;
  durationSeconds: number | null;
  source: "innertube" | "yt-dlp" | string;
  isCounterpart: boolean;
}

export interface LyricWord {
  startMs: number;
  endMs: number;
  text: string;
}

export interface LyricLine {
  startMs: number;
  endMs: number | null;
  text: string;
  words: LyricWord[];
  romanized?: string | null;
}

export interface LyricsData {
  provider: string;
  synced: boolean;
  instrumental: boolean;
  lines: LyricLine[];
  plain: string | null;
}

export interface LocalPlaylist {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  trackCount: number;
  coverThumbnail: string | null;
}

export interface LocalPlaylistDetail {
  playlist: LocalPlaylist;
  tracks: Track[];
}

export interface HistoryEntry {
  id: number;
  track: Track;
  playedAt: number;
}

export interface TopTrackStat {
  track: Track;
  playCount: number;
}

export interface TopArtistStat {
  artistName: string;
  browseId: string | null;
  playCount: number;
  thumbnail: string;
}

export interface ListeningStats {
  totalPlays: number;
  uniqueTracks: number;
  estimatedMinutes: number;
  topTracks: TopTrackStat[];
  topArtists: TopArtistStat[];
}

export interface CachedTrackInfo {
  track: Track;
  sizeBytes: number;
  mimeType: string;
  bitrateKbps: number | null;
  loudnessDb: number | null;
  isPinned: boolean;
  lastAccessed: number;
}

export interface CacheSummary {
  totalBytes: number;
  cachedCount: number;
  pinnedCount: number;
  maxCacheMb: number;
  tracks: CachedTrackInfo[];
}

export type DiscordDisplayMode = "app" | "artist" | "title";

export interface AppSettings {
  volume: number;
  crossfadeSeconds: number;
  loudnessNormalization: boolean;
  playbackSpeed: number;
  preservePitch: boolean;
  eqEnabled: boolean;
  eqPreset: string;
  eqBands: number[];
  maxCacheMb: number;
  autoCache: boolean;
  preferredLyricsProvider: string;
  lyricsOffsetMs: number;
  dynamicTheme: boolean;
  minimizeToTray: boolean;
  showRomanizedLyrics: boolean;
  sponsorBlockEnabled: boolean;
  discordRpcEnabled: boolean;
  discordClientId: string;
  discordDisplayMode: DiscordDisplayMode;
  discordShowPaused: boolean;
  discordShowButton: boolean;
  listenbrainzEnabled: boolean;
  listenbrainzToken: string;
  listenbrainzUsername: string;
  globalHotkeysEnabled: boolean;
  checkUpdates: boolean;
  audioOutputDeviceId: string;
  videoQuality: 480 | 720 | 1080;
  autoplayEnabled: boolean;
}

export interface SponsorSegment {
  startSec: number;
  endSec: number;
  category: string;
  uuid: string;
}

export interface DiscordRpcStatus {
  connected: boolean;
  message: string;
}

export interface ListenBrainzValidation {
  valid: boolean;
  username: string | null;
  message: string;
}

export interface FriendListenItem {
  id: string;
  username: string;
  trackName: string;
  artistName: string;
  releaseName: string | null;
  listenedAt: number | null;
  isPlayingNow: boolean;
  originUrl: string | null;
  mediaPlayer: string | null;
  coverUrl: string | null;
}

export interface FriendsActivityFeed {
  username: string;
  followingCount: number;
  following: string[];
  items: FriendListenItem[];
  fetchedAt: number;
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  tagName: string;
  hasUpdate: boolean;
  releaseUrl: string;
  canSelfUpdate: boolean;
  downloadUrl: string | null;
  checksumUrl: string | null;
}

export interface UpdateProgressEvent {
  stage: "checking" | "downloading" | "verifying" | "installing" | "restarting" | "error" | string;
  downloadedBytes: number;
  totalBytes: number | null;
  percent: number | null;
  message: string;
}

export interface MiniPlayerPayload {
  track: Track | null;
  isPlaying: boolean;
  isLiked: boolean;
  currentTime: number;
  duration: number;
  playbackSpeed?: number;
  emittedAtMs?: number;
  activeLyric: string | null;
  activeRomanized: string | null;
  accentRgb: string;
}

export type SleepTimerMode =
  | { kind: "off" }
  | { kind: "end_of_track" }
  | { kind: "minutes"; endsAtMs: number };

export interface PersistedQueue {
  tracks: Track[];
  currentIndex: number;
  positionSeconds: number;
  shuffle: boolean;
  repeat: RepeatMode;
}

export interface AccountProfile {
  name: string;
  handle: string | null;
  email: string | null;
  avatarUrl: string | null;
  channelId: string | null;
}

export interface YtmSyncResult {
  likedSynced: number;
  playlistsFound: number;
  albumsFound: number;
  accountPlaylists: BrowseItem[];
  savedAlbums: BrowseItem[];
}

export interface BackendBootstrap {
  serverPort: number;
  serverToken: string;
  ytDlpAvailable: boolean;
  ytDlpPath: string | null;
  settings: AppSettings;
  savedQueue: PersistedQueue | null;
  likedIds: string[];
  cachedIds: string[];
  pinnedIds: string[];
  account: AccountProfile | null;
}

export type RepeatMode = "off" | "all" | "one";

export type AppRoute =
  | { view: "home" }
  | { view: "explore" }
  | { view: "search"; query: string; filter: string }
  | { view: "album"; browseId: string }
  | { view: "playlist"; browseId: string }
  | { view: "artist"; browseId: string }
  | { view: "library"; tab: "liked" | "playlists" | "cache" | "history" }
  | { view: "friends" }
  | { view: "local_playlist"; playlistId: string };

export const EQ_FREQUENCIES = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;

export const EQ_PRESETS: Record<string, number[]> = {
  Flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  "Bass Boost": [6.5, 5.0, 3.5, 1.5, 0, 0, 0, 0.5, 1.0, 1.5],
  "Vocal Clarity": [-2.0, -1.5, -0.5, 1.5, 3.5, 4.5, 3.5, 2.0, 0.5, -0.5],
  Electronic: [5.0, 4.0, 1.5, 0, -1.5, 1.0, 2.5, 3.5, 4.5, 4.0],
  Acoustic: [2.5, 2.0, 1.0, 0.5, 1.5, 2.0, 2.5, 3.0, 2.5, 1.5],
  Rock: [4.0, 3.0, 1.5, -1.0, -1.5, 0.5, 2.5, 3.5, 4.0, 3.5],
  "Late Night": [3.0, 2.0, 0.5, -1.0, -1.5, -1.0, 0.5, 1.5, 1.0, 0],
};

export const DEFAULT_SETTINGS: AppSettings = {
  volume: 0.85,
  crossfadeSeconds: 3.0,
  loudnessNormalization: true,
  playbackSpeed: 1.0,
  preservePitch: true,
  eqEnabled: false,
  eqPreset: "Flat",
  eqBands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  maxCacheMb: 1024,
  autoCache: true,
  preferredLyricsProvider: "auto",
  lyricsOffsetMs: 0,
  dynamicTheme: true,
  minimizeToTray: true,
  showRomanizedLyrics: true,
  sponsorBlockEnabled: true,
  discordRpcEnabled: false,
  discordClientId: "",
  discordDisplayMode: "artist",
  discordShowPaused: false,
  discordShowButton: true,
  listenbrainzEnabled: false,
  listenbrainzToken: "",
  listenbrainzUsername: "",
  globalHotkeysEnabled: true,
  checkUpdates: true,
  audioOutputDeviceId: "",
  videoQuality: 1080,
  autoplayEnabled: true,
};
