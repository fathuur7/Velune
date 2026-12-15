import { useState } from "react";
import {
  Heart,
  ArrowDownCircle,
  TrendingUp,
  RefreshCw,
  Play,
  Shuffle,
  Trash2,
  Search,
  ListMusic,
  Share2,
} from "lucide-react";
import type {
  CacheSummary,
  HistoryEntry,
  ListeningStats,
  LocalPlaylist,
  Track,
} from "../types/music";
import { artistNames, formatBytes, formatRelativeTime } from "../api/tauri";
import { TrackRow } from "./TrackRow";
import type { TrackActionProps } from "./BrowseViews";

interface LibraryViewProps {
  tab: "liked" | "playlists" | "cache" | "history";
  likedTracks: Track[];
  localPlaylists: LocalPlaylist[];
  cacheSummary: CacheSummary | null;
  history: HistoryEntry[];
  stats: ListeningStats | null;
  statsRangeDays: 7 | 30 | null;
  actions: TrackActionProps;
  onChangeTab: (tab: "liked" | "playlists" | "cache" | "history") => void;
  onChangeStatsRange: (days: 7 | 30 | null) => void;
  onShareRecap: () => void;
  onOpenLocalPlaylist: (playlistId: string) => void;
  onClearUnpinnedCache: () => Promise<void>;
  onRemoveCachedTrack: (videoId: string) => Promise<void>;
  onClearHistory: () => Promise<void>;
}

export function LibraryView({
  tab,
  likedTracks,
  localPlaylists,
  cacheSummary,
  history,
  stats,
  statsRangeDays,
  actions,
  onChangeTab,
  onChangeStatsRange,
  onShareRecap,
  onOpenLocalPlaylist,
  onClearUnpinnedCache,
  onRemoveCachedTrack,
  onClearHistory,
}: LibraryViewProps) {
  const [filterText, setFilterText] = useState("");

  const filteredLiked = filterText.trim()
    ? likedTracks.filter(
        (t) =>
          t.title.toLowerCase().includes(filterText.toLowerCase()) ||
          t.artists.some((a) => a.name.toLowerCase().includes(filterText.toLowerCase()))
      )
    : likedTracks;

  // --- STATS VIEW (modeled directly on Velune Stats.png) ---
  if (tab === "history") {
    const favSong = stats?.topTracks[0] ?? null;
    const topArtistStat = stats?.topArtists?.[0] ?? null;
    const favArtistName = topArtistStat?.artistName ?? favSong?.track.artists[0]?.name ?? null;
    const favArtistBrowseId =
      topArtistStat?.browseId ?? favSong?.track.artists[0]?.browseId ?? null;
    const favArtistThumb = topArtistStat?.thumbnail || favSong?.track.thumbnail || "";
    const favArtistPlays = topArtistStat?.playCount ?? favSong?.playCount ?? 0;
    const collageThumbs = (stats?.topTracks ?? [])
      .map((t) => t.track.thumbnail)
      .filter(Boolean)
      .slice(0, 4);

    const mins = stats?.estimatedMinutes ?? 0;
    const formattedTotal =
      mins >= 60
        ? `${Math.floor(mins / 60)}h ${mins % 60}m`
        : `${mins} min`;

    return (
      <div className="px-7 pt-2 pb-16 max-w-[1100px] mx-auto space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="font-display text-3xl font-bold tracking-[-0.025em] text-[#f5f5f4]">
            Stats
          </h1>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex items-center gap-0.5 p-1 rounded-full bg-[#151514]">
              {(
                [
                  { days: 7 as const, label: "7 Days" },
                  { days: 30 as const, label: "30 Days" },
                  { days: null, label: "All Time" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => onChangeStatsRange(opt.days)}
                  className={`pressable px-3 py-1 rounded-full text-xs font-medium ${
                    statsRangeDays === opt.days
                      ? "bg-[var(--pill-bg)] text-[var(--accent)]"
                      : "text-[#9b9994] hover:text-[#f5f5f4]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {stats && stats.totalPlays > 0 && (
              <button
                type="button"
                onClick={onShareRecap}
                className="pressable inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#f5f5f4] hover:brightness-95 text-[#0b0b0a] text-xs font-semibold"
              >
                <Share2 className="w-3.5 h-3.5" />
                Share Recap
              </button>
            )}
          </div>
        </div>

        {!stats || stats.totalPlays === 0 ? (
          <p className="text-sm text-[#9b9994] py-8">
            Play a few tracks to build your listening stats.
          </p>
        ) : (
          <>
            {/* Velune Stats.png top favorite cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {favArtistName && (
                <button
                  type="button"
                  onClick={() => favArtistBrowseId && actions.onOpenArtist(favArtistBrowseId)}
                  className="pressable velune-specular flex items-center gap-4 p-4 rounded-2xl bg-[#141413]/90 hover:bg-[#1c1c1a] text-left"
                >
                  <img
                    src={favArtistThumb}
                    alt={favArtistName}
                    className="w-16 h-16 rounded-full object-cover shrink-0 bg-[#222220]"
                  />
                  <div className="min-w-0">
                    <div className="text-xs text-[#9b9994]">Your favourite artist</div>
                    <div className="font-display text-xl font-bold text-[#f5f5f4] truncate mt-0.5">
                      {favArtistName}
                    </div>
                    <div className="text-xs text-[#63615c] mt-0.5 font-num">
                      {favArtistPlays} plays · {stats.uniqueTracks} unique tracks
                    </div>
                  </div>
                </button>
              )}

              {favSong && (
                <button
                  type="button"
                  onClick={() => actions.onPlayTrack(favSong.track)}
                  className="pressable velune-specular flex items-center gap-4 p-4 rounded-2xl bg-[#141413]/90 border border-white/[0.065] hover:bg-[#1c1c1a] hover:border-white/[0.12] text-left"
                >
                  <img
                    src={favSong.track.thumbnail}
                    alt={favSong.track.title}
                    className="w-16 h-16 rounded-xl object-cover shrink-0 bg-[#222220]"
                  />
                  <div className="min-w-0">
                    <div className="text-xs text-[#9b9994]">Your favourite song</div>
                    <div className="font-display text-xl font-bold text-[#f5f5f4] truncate mt-0.5">
                      {favSong.track.title}
                    </div>
                    <div className="text-xs text-[#63615c] mt-0.5 font-num">
                      {favSong.playCount} plays · {artistNames(favSong.track)}
                    </div>
                  </div>
                </button>
              )}
            </div>

            {/* Velune Stats.png circular collage + Total Time Listened */}
            <div className="flex items-center gap-8 py-4">
              <div className="w-36 h-36 rounded-full overflow-hidden grid grid-cols-2 grid-rows-2 bg-[#1a1a19] shrink-0 shadow-[0_16px_40px_rgba(0,0,0,0.55)]">
                {collageThumbs.length > 0 ? (
                  Array.from({ length: 4 }).map((_, i) => (
                    <img
                      key={i}
                      src={collageThumbs[i % collageThumbs.length]}
                      alt=""
                      className="w-full h-full object-cover"
                    />
                  ))
                ) : (
                  <div className="col-span-2 row-span-2 flex items-center justify-center">
                    <TrendingUp className="w-10 h-10 text-[#63615c]" />
                  </div>
                )}
              </div>
              <div>
                <div className="text-sm text-[#9b9994]">Total time listened</div>
                <div className="font-display font-bold text-5xl tracking-[-0.03em] text-[var(--accent)] font-num mt-1">
                  {formattedTotal}
                </div>
                <div className="text-xs text-[#63615c] mt-1.5 font-num">
                  {stats.totalPlays} total plays across {stats.uniqueTracks} songs
                </div>
              </div>
            </div>

            {/* Numbered Top Songs */}
            <section className="space-y-2.5">
              <h2 className="font-display text-xl font-semibold text-[#f5f5f4]">
                {stats.topTracks.length} Songs
              </h2>
              <div className="space-y-0.5">
                {stats.topTracks.map((entry, idx) => (
                  <div key={entry.track.videoId} className="flex items-center gap-2">
                    <div className="flex-1 min-w-0">
                      <TrackRow
                        track={entry.track}
                        index={idx}
                        isCurrent={actions.currentVideoId === entry.track.videoId}
                        isPlaying={actions.isPlaying}
                        isLiked={actions.likedIds.has(entry.track.videoId)}
                        isCached={actions.cachedIds.has(entry.track.videoId)}
                        isPinned={actions.pinnedIds.has(entry.track.videoId)}
                        isDownloading={actions.downloadingIds.has(entry.track.videoId)}
                        localPlaylists={actions.localPlaylists}
                        onPlay={(t) =>
                          actions.onPlayTrack(
                            t,
                            stats.topTracks.map((x) => x.track)
                          )
                        }
                        onToggleLike={actions.onToggleLike}
                        onDownload={actions.onDownload}
                        onPlayNext={actions.onPlayNext}
                        onAddToQueue={actions.onAddToQueue}
                        onStartRadio={actions.onStartRadio}
                        onAddToPlaylist={actions.onAddToPlaylist}
                        onOpenArtist={actions.onOpenArtist}
                        onOpenAlbum={actions.onOpenAlbum}
                      />
                    </div>
                    <span className="font-num text-xs text-[#63615c] w-16 text-right shrink-0">
                      {entry.playCount} {entry.playCount === 1 ? "play" : "plays"}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}
      </div>
    );
  }

  // --- RECENTLY PLAYED HISTORY VIEW ---
  if (tab === "playlists") {
    return (
      <div className="px-7 pt-2 pb-28 max-w-[1200px] mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <h1 className="font-display text-3xl font-bold tracking-[-0.025em] text-[#f5f5f4]">
            History
          </h1>
          {history.length > 0 && (
            <button
              type="button"
              onClick={onClearHistory}
              className="pressable px-3.5 py-1.5 rounded-full text-xs font-medium text-[#e98c8c] bg-[#161615] hover:bg-white/[0.08]"
            >
              Clear history
            </button>
          )}
        </div>

        {history.length === 0 ? (
          <p className="text-sm text-[#9b9994] py-8">
            Tracks you play will show up here.
          </p>
        ) : (
          <div className="space-y-0.5">
            {history.map((entry) => (
              <div key={entry.id} className="flex items-center gap-2">
                <div className="flex-1 min-w-0">
                  <TrackRow
                    track={entry.track}
                    isCurrent={actions.currentVideoId === entry.track.videoId}
                    isPlaying={actions.isPlaying}
                    isLiked={actions.likedIds.has(entry.track.videoId)}
                    isCached={actions.cachedIds.has(entry.track.videoId)}
                    isPinned={actions.pinnedIds.has(entry.track.videoId)}
                    isDownloading={actions.downloadingIds.has(entry.track.videoId)}
                    localPlaylists={actions.localPlaylists}
                    onPlay={(t) => actions.onPlayTrack(t)}
                    onToggleLike={actions.onToggleLike}
                    onDownload={actions.onDownload}
                    onPlayNext={actions.onPlayNext}
                    onAddToQueue={actions.onAddToQueue}
                    onStartRadio={actions.onStartRadio}
                    onAddToPlaylist={actions.onAddToPlaylist}
                    onOpenArtist={actions.onOpenArtist}
                    onOpenAlbum={actions.onOpenAlbum}
                  />
                </div>
                <span className="hidden md:block w-20 text-right font-num text-[11.5px] text-[#63615c] shrink-0">
                  {formatRelativeTime(entry.playedAt)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // --- DOWNLOADS & OFFLINE CACHE VIEW ---
  if (tab === "cache") {
    return (
      <div className="px-7 pt-2 pb-28 max-w-[1200px] mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="font-display text-3xl font-bold tracking-[-0.025em] text-[#f5f5f4]">
            Downloads & Cache
          </h1>
          <div className="flex items-center gap-2">
            {cacheSummary && cacheSummary.tracks.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const tracks = cacheSummary.tracks.map((c) => c.track);
                  actions.onPlayTrack(tracks[0], tracks);
                }}
                className="pressable inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#f5f5f4] text-[#0b0b0b] text-xs font-semibold"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Play offline
              </button>
            )}
            <button
              type="button"
              onClick={onClearUnpinnedCache}
              className="pressable inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#161615] hover:bg-[#20201e] text-xs font-medium text-[#d6d3ce]"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear cache
            </button>
          </div>
        </div>

        {cacheSummary && (
          <div className="p-4 rounded-2xl bg-[#141413] space-y-2.5 max-w-xl">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#9b9994]">
                {cacheSummary.pinnedCount} downloaded ·{" "}
                {cacheSummary.cachedCount - cacheSummary.pinnedCount} cached
              </span>
              <span className="font-num text-[#f5f5f4]">
                {formatBytes(cacheSummary.totalBytes)} / {cacheSummary.maxCacheMb} MB
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
              <div
                className="h-full bg-[var(--accent)] rounded-full transition-all"
                style={{
                  width: `${Math.min(
                    100,
                    (cacheSummary.totalBytes /
                      (Math.max(1, cacheSummary.maxCacheMb) * 1024 * 1024)) *
                      100
                  )}%`,
                }}
              />
            </div>
          </div>
        )}

        {!cacheSummary || cacheSummary.tracks.length === 0 ? (
          <p className="text-sm text-[#9b9994] py-8">
            No offline audio saved yet. Songs auto-cache as you listen, or tap Download on any track to keep it permanently.
          </p>
        ) : (
          <div className="space-y-0.5">
            {cacheSummary.tracks.map((entry, idx) => (
              <div key={entry.track.videoId} className="flex items-center gap-2">
                <div className="flex-1 min-w-0">
                  <TrackRow
                    track={entry.track}
                    index={idx}
                    isCurrent={actions.currentVideoId === entry.track.videoId}
                    isPlaying={actions.isPlaying}
                    isLiked={actions.likedIds.has(entry.track.videoId)}
                    isCached={true}
                    isPinned={entry.isPinned}
                    localPlaylists={actions.localPlaylists}
                    onPlay={(t) =>
                      actions.onPlayTrack(
                        t,
                        cacheSummary.tracks.map((c) => c.track)
                      )
                    }
                    onToggleLike={actions.onToggleLike}
                    onDownload={actions.onDownload}
                    onPlayNext={actions.onPlayNext}
                    onAddToQueue={actions.onAddToQueue}
                    onStartRadio={actions.onStartRadio}
                    onAddToPlaylist={actions.onAddToPlaylist}
                    onOpenArtist={actions.onOpenArtist}
                    onOpenAlbum={actions.onOpenAlbum}
                    onRemoveAction={() => onRemoveCachedTrack(entry.track.videoId)}
                    removeLabel="Delete offline file"
                  />
                </div>
                <span className="hidden md:block w-20 text-right font-num text-xs text-[#63615c] shrink-0">
                  {formatBytes(entry.sizeBytes)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // --- LIBRARY VIEW (modeled directly on Velune Library.png) ---
  return (
    <div className="px-7 pt-2 pb-28 max-w-[1280px] mx-auto space-y-8">
      <h1 className="font-display text-3xl font-bold tracking-[-0.025em] text-[#f5f5f4]">
        Library
      </h1>

      {/* Velune Library.png smart collection tiles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() =>
            likedTracks.length > 0 && actions.onPlayTrack(likedTracks[0], likedTracks)
          }
          className="pressable velune-specular flex items-center gap-3.5 p-3.5 rounded-2xl bg-[#141413]/90 border border-white/[0.065] hover:bg-[#1c1c1a] hover:border-white/[0.12] text-left"
        >
          <div className="w-12 h-12 rounded-xl bg-[#1f1f1d] flex items-center justify-center text-[#f5f5f4] shrink-0">
            <Heart className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-medium text-[#f5f5f4]">Liked</div>
            <div className="text-xs text-[#63615c] font-num">{likedTracks.length} songs</div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onChangeTab("cache")}
          className="pressable velune-specular flex items-center gap-3.5 p-3.5 rounded-2xl bg-[#141413]/90 border border-white/[0.065] hover:bg-[#1c1c1a] hover:border-white/[0.12] text-left"
        >
          <div className="w-12 h-12 rounded-xl bg-[#1f1f1d] flex items-center justify-center text-[#f5f5f4] shrink-0">
            <ArrowDownCircle className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-medium text-[#f5f5f4]">Downloaded</div>
            <div className="text-xs text-[#63615c] font-num">
              {cacheSummary?.pinnedCount ?? 0} songs
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onChangeTab("history")}
          className="pressable velune-specular flex items-center gap-3.5 p-3.5 rounded-2xl bg-[#141413]/90 border border-white/[0.065] hover:bg-[#1c1c1a] hover:border-white/[0.12] text-left"
        >
          <div className="w-12 h-12 rounded-xl bg-[#1f1f1d] flex items-center justify-center text-[#f5f5f4] shrink-0">
            <TrendingUp className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-medium text-[#f5f5f4]">My top tracks</div>
            <div className="text-xs text-[#63615c] font-num">
              {stats?.uniqueTracks ?? 0} played
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onChangeTab("cache")}
          className="pressable velune-specular flex items-center gap-3.5 p-3.5 rounded-2xl bg-[#141413]/90 border border-white/[0.065] hover:bg-[#1c1c1a] hover:border-white/[0.12] text-left"
        >
          <div className="w-12 h-12 rounded-xl bg-[#1f1f1d] flex items-center justify-center text-[#f5f5f4] shrink-0">
            <RefreshCw className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-medium text-[#f5f5f4]">Cached</div>
            <div className="text-xs text-[#63615c] font-num">
              {cacheSummary ? formatBytes(cacheSummary.totalBytes) : "0 B"}
            </div>
          </div>
        </button>
      </div>

      {/* Playlists row if any exist */}
      {localPlaylists.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-lg font-semibold text-[#f5f5f4]">
            Your playlists
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {localPlaylists.map((pl) => (
              <button
                key={pl.id}
                type="button"
                onClick={() => onOpenLocalPlaylist(pl.id)}
                className="pressable flex items-center gap-3.5 p-2.5 rounded-xl hover:bg-white/[0.045] text-left"
              >
                <div className="w-12 h-12 rounded-lg overflow-hidden bg-[#1a1a19] flex items-center justify-center shrink-0">
                  {pl.coverThumbnail ? (
                    <img
                      src={pl.coverThumbnail}
                      alt={pl.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <ListMusic className="w-5 h-5 text-[#63615c]" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-medium text-[#f5f5f4] truncate">{pl.name}</div>
                  <div className="text-xs text-[#63615c] font-num">{pl.trackCount} songs</div>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Liked Songs list */}
      <section className="space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h2 className="font-display text-xl font-semibold text-[#f5f5f4]">
              Liked songs
            </h2>
            {filteredLiked.length > 0 && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => actions.onPlayTrack(filteredLiked[0], filteredLiked)}
                  className="pressable inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#f5f5f4] text-[#0b0b0b] text-xs font-semibold"
                >
                  <Play className="w-3 h-3 fill-current" />
                  Play
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const s = [...filteredLiked].sort(() => Math.random() - 0.5);
                    actions.onPlayTrack(s[0], s);
                  }}
                  className="pressable inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--pill-bg)] text-[var(--accent)] text-xs font-medium"
                >
                  <Shuffle className="w-3 h-3" />
                  Shuffle
                </button>
              </div>
            )}
          </div>

          <div className="relative w-56">
            <Search className="w-3.5 h-3.5 text-[#63615c] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Filter liked"
              className="w-full pl-8 pr-3 py-1.5 rounded-full bg-[#151514] text-xs text-[#f5f5f4] placeholder-[#63615c] outline-none ring-1 ring-white/[0.06] focus:ring-[var(--pill-border)]"
            />
          </div>
        </div>

        {filteredLiked.length === 0 ? (
          <p className="text-sm text-[#63615c] py-6">
            Tap the heart on any track to save it here.
          </p>
        ) : (
          <div className="space-y-0.5">
            {filteredLiked.map((track, idx) => (
              <TrackRow
                key={track.videoId}
                track={track}
                index={idx}
                isCurrent={actions.currentVideoId === track.videoId}
                isPlaying={actions.isPlaying}
                isLiked={actions.likedIds.has(track.videoId)}
                isCached={actions.cachedIds.has(track.videoId)}
                isPinned={actions.pinnedIds.has(track.videoId)}
                isDownloading={actions.downloadingIds.has(track.videoId)}
                localPlaylists={actions.localPlaylists}
                onPlay={(t) => actions.onPlayTrack(t, filteredLiked)}
                onToggleLike={actions.onToggleLike}
                onDownload={actions.onDownload}
                onPlayNext={actions.onPlayNext}
                onAddToQueue={actions.onAddToQueue}
                onStartRadio={actions.onStartRadio}
                onAddToPlaylist={actions.onAddToPlaylist}
                onOpenArtist={actions.onOpenArtist}
                onOpenAlbum={actions.onOpenAlbum}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
