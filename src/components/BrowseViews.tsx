import { useMemo, useRef } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Loader2,
  Mic2,
  Pause,
  Play,
  RefreshCw,
  Search as SearchIcon,
  Shuffle,
  ArrowUpRight,
} from "lucide-react";
import type {
  BrowseItem,
  HistoryEntry,
  HomePageData,
  LocalPlaylist,
  LocalPlaylistDetail,
  SearchPageData,
  ShelfSection,
  Track,
} from "../types/music";
import { artistNames, formatDuration } from "../api/tauri";
import { MediaCard } from "./MediaCard";
import { TrackRow } from "./TrackRow";
import { EqualizerBars } from "./CustomControls";

export interface TrackActionProps {
  currentVideoId: string | null;
  isPlaying: boolean;
  likedIds: Set<string>;
  cachedIds: Set<string>;
  pinnedIds: Set<string>;
  downloadingIds: Set<string>;
  localPlaylists: LocalPlaylist[];
  onPlayTrack: (track: Track, contextTracks?: Track[]) => void;
  onToggleLike: (track: Track) => void;
  onDownload: (track: Track) => void;
  onPlayNext: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onAddToPlaylist: (playlistId: string, track: Track) => void;
  onOpenAlbum: (browseId: string) => void;
  onOpenArtist: (browseId: string) => void;
  onOpenPlaylist: (browseId: string) => void;
}

export interface HomeSpotlightData {
  currentTrack: Track | null;
  isPlaying: boolean;
  queue: Track[];
  queueIndex: number;
  featuredPlaylist: LocalPlaylistDetail | null;
  likedTracks: Track[];
  history: HistoryEntry[];
  onTogglePlay: () => void;
  onOpenLyrics: () => void;
  onOpenLocalPlaylist: (playlistId: string) => void;
}

const MOOD_CHIPS = [
  "Relax",
  "Romance",
  "Feel good",
  "Sleep",
  "Focus",
  "Party",
  "Sad",
  "Energize",
] as const;

function SpotlightHero({
  spotlight,
  homeData,
  actions,
}: {
  spotlight: HomeSpotlightData;
  homeData: HomePageData | null;
  actions: TrackActionProps;
}) {
  const {
    currentTrack,
    isPlaying,
    queue,
    queueIndex,
    featuredPlaylist,
    likedTracks,
    history,
    onTogglePlay,
    onOpenLyrics,
    onOpenLocalPlaylist,
  } = spotlight;

  // Gather real playable songs from Home feed as fallback when user library is brand new
  const homeSongs = useMemo(() => {
    if (!homeData) return [] as Track[];
    const list: Track[] = [];
    const seen = new Set<string>();
    for (const sec of homeData.sections) {
      for (const item of sec.items) {
        if (item.kind === "song" && !seen.has(item.track.videoId)) {
          seen.add(item.track.videoId);
          list.push(item.track);
          if (list.length >= 12) return list;
        }
      }
    }
    return list;
  }, [homeData]);

  // First non-song hero item as last-resort visual centerpiece
  const firstHeroBrowseItem = useMemo(() => {
    if (!homeData) return null;
    for (const sec of homeData.sections) {
      for (const item of sec.items) {
        if (item.kind !== "artist") return item;
      }
    }
    return null;
  }, [homeData]);

  // Determine the Spotlight subject strictly from real observed state (zero fake data)
  const playlistTracks = featuredPlaylist?.tracks ?? [];
  const hasPlaylist = featuredPlaylist && playlistTracks.length > 0;

  // Deduplicated quick-pick tray tracks for right column (up to 4)
  const { trayHeading, trayTracks, trayContext } = useMemo(() => {
    if (currentTrack) {
      const upcoming = queueIndex >= 0 ? queue.slice(queueIndex + 1, queueIndex + 5) : [];
      if (upcoming.length > 0) {
        return { trayHeading: "Up next", trayTracks: upcoming, trayContext: queue };
      }
      if (hasPlaylist) {
        const picks = playlistTracks
          .filter((t) => t.videoId !== currentTrack.videoId)
          .slice(0, 4);
        return {
          trayHeading: featuredPlaylist.playlist.name,
          trayTracks: picks,
          trayContext: playlistTracks,
        };
      }
    }

    if (hasPlaylist) {
      return {
        trayHeading: "Quick picks from mix",
        trayTracks: playlistTracks.slice(0, 4),
        trayContext: playlistTracks,
      };
    }

    if (likedTracks.length > 0) {
      return {
        trayHeading: "Liked songs",
        trayTracks: likedTracks.slice(0, 4),
        trayContext: likedTracks,
      };
    }

    if (history.length > 0) {
      const dedup: Track[] = [];
      const seen = new Set<string>();
      for (const h of history) {
        if (!seen.has(h.track.videoId)) {
          seen.add(h.track.videoId);
          dedup.push(h.track);
          if (dedup.length >= 4) break;
        }
      }
      return { trayHeading: "Recently played", trayTracks: dedup, trayContext: dedup };
    }

    return {
      trayHeading: "Featured tracks",
      trayTracks: homeSongs.slice(0, 4),
      trayContext: homeSongs,
    };
  }, [currentTrack, queue, queueIndex, hasPlaylist, featuredPlaylist, playlistTracks, likedTracks, history, homeSongs]);

  // Compute unique top artist names from a playlist dynamically
  const playlistArtistSummary = useMemo(() => {
    if (!hasPlaylist) return "";
    const names: string[] = [];
    const seen = new Set<string>();
    for (const t of playlistTracks) {
      for (const a of t.artists) {
        const clean = a.name.trim();
        if (clean && !seen.has(clean.toLowerCase())) {
          seen.add(clean.toLowerCase());
          names.push(clean);
          if (names.length >= 4) return names.join(" · ");
        }
      }
    }
    return names.join(" · ");
  }, [hasPlaylist, playlistTracks]);

  // Nothing loaded yet at all
  if (!currentTrack && !hasPlaylist && !firstHeroBrowseItem && homeSongs.length === 0) {
    return null;
  }

  let eyebrow = "";
  let headline = "";
  let subtitle = "";
  let artwork = "";
  let primaryLabel = "Play";
  let onPrimary: () => void = () => {};
  let secondaryLabel: string | null = null;
  let onSecondary: (() => void) | null = null;
  let tertiaryLabel: string | null = null;
  let onTertiary: (() => void) | null = null;

  if (currentTrack) {
    eyebrow = isPlaying ? "Now playing" : "Continue listening";
    headline = currentTrack.title;
    subtitle = [
      artistNames(currentTrack),
      currentTrack.album?.name,
      currentTrack.durationSeconds ? formatDuration(currentTrack.durationSeconds) : null,
    ]
      .filter(Boolean)
      .join(" · ");
    artwork = currentTrack.thumbnail;
    primaryLabel = isPlaying ? "Pause" : "Resume";
    onPrimary = onTogglePlay;
    secondaryLabel = "Stage & Lyrics";
    onSecondary = onOpenLyrics;
  } else if (hasPlaylist) {
    eyebrow = `Your playlist · ${playlistTracks.length} tracks`;
    headline = featuredPlaylist.playlist.name;
    subtitle = playlistArtistSummary || `${playlistTracks.length} curated songs`;
    artwork =
      featuredPlaylist.playlist.coverThumbnail || playlistTracks[0]?.thumbnail || "";
    primaryLabel = "Play mix";
    onPrimary = () => actions.onPlayTrack(playlistTracks[0], playlistTracks);
    secondaryLabel = "Shuffle";
    onSecondary = () => {
      const shuffled = [...playlistTracks].sort(() => Math.random() - 0.5);
      actions.onPlayTrack(shuffled[0], shuffled);
    };
    tertiaryLabel = "Open";
    onTertiary = () => onOpenLocalPlaylist(featuredPlaylist.playlist.id);
  } else if (homeSongs.length > 0) {
    const lead = homeSongs[0];
    eyebrow = "Featured listening";
    headline = lead.title;
    subtitle = artistNames(lead);
    artwork = lead.thumbnail;
    primaryLabel = "Play now";
    onPrimary = () => actions.onPlayTrack(lead, homeSongs);
  } else if (firstHeroBrowseItem) {
    eyebrow =
      firstHeroBrowseItem.kind === "album"
        ? "Featured album"
        : firstHeroBrowseItem.kind === "playlist"
          ? "Featured playlist"
          : "Featured track";
    headline =
      firstHeroBrowseItem.kind === "song"
        ? firstHeroBrowseItem.track.title
        : firstHeroBrowseItem.title;
    subtitle =
      firstHeroBrowseItem.kind === "song"
        ? artistNames(firstHeroBrowseItem.track)
        : firstHeroBrowseItem.kind === "playlist"
          ? firstHeroBrowseItem.author
          : firstHeroBrowseItem.subtitle;
    artwork =
      firstHeroBrowseItem.kind === "song"
        ? firstHeroBrowseItem.track.thumbnail
        : firstHeroBrowseItem.thumbnail;
    primaryLabel = "Explore";
    onPrimary = () => {
      if (firstHeroBrowseItem.kind === "song") actions.onPlayTrack(firstHeroBrowseItem.track);
      else if (firstHeroBrowseItem.kind === "album")
        actions.onOpenAlbum(firstHeroBrowseItem.browseId);
      else actions.onOpenPlaylist(firstHeroBrowseItem.browseId);
    };
  }

  return (
    <section className="reveal-up velune-bezel">
      <div
        className="velune-bezel-inner relative overflow-hidden"
        style={{
          background:
            "radial-gradient(ellipse 68% 125% at 14% 18%, rgba(var(--accent-rgb), 0.22) 0%, rgba(var(--accent-rgb), 0.07) 42%, transparent 72%), linear-gradient(112deg, var(--tonal-bg) 0%, #141312 52%, #0e0e0d 100%)",
        }}
      >
        {/* Asymmetric widescreen grid */}
        <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-6 p-5 sm:p-6 items-center">
          {/* Left focal editorial card (7 cols) */}
          <div className="lg:col-span-7 flex flex-col sm:flex-row items-start sm:items-center gap-5 min-w-0">
            <div className="relative shrink-0 p-[3px] rounded-[22px] bg-white/[0.08] ring-1 ring-white/[0.12] shadow-[0_22px_48px_rgba(0,0,0,0.58)]">
              <div
                key={artwork || headline}
                className="track-swap w-[144px] h-[144px] xl:w-[164px] xl:h-[164px] rounded-[19px] overflow-hidden bg-[#1b1b1a]"
              >
                {artwork ? (
                  <img
                    src={artwork}
                    alt={headline}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-[#1e1e1c]" />
                )}
              </div>
            </div>

            <div className="min-w-0 flex-1 space-y-3">
              <div className="inline-flex items-center gap-2 text-[12px] font-medium text-[var(--accent)]">
                {currentTrack && isPlaying && <EqualizerBars playing={true} className="h-3" />}
                <span>{eyebrow}</span>
              </div>

              <div className="space-y-1">
                <h1 className="font-display text-[26px] xl:text-[31px] font-bold tracking-[-0.03em] leading-[1.12] text-[#fafaf9] line-clamp-2">
                  {headline}
                </h1>
                {subtitle && (
                  <p className="text-[13.5px] text-[#b4b0a8] truncate">{subtitle}</p>
                )}
              </div>

              {/* Tactile primary + secondary pill cluster */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={onPrimary}
                  className="pressable group inline-flex items-center gap-2.5 pl-5 pr-2 py-1.5 rounded-full bg-[#f5f5f4] text-[#0b0b0b] text-[13.5px] font-semibold shadow-[0_8px_24px_rgba(0,0,0,0.35)] hover:brightness-95"
                >
                  <span>{primaryLabel}</span>
                  <span className="w-7 h-7 rounded-full bg-black/10 flex items-center justify-center transition-transform duration-200 group-hover:scale-105">
                    {currentTrack && isPlaying ? (
                      <Pause className="w-3.5 h-3.5 fill-current" />
                    ) : (
                      <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                    )}
                  </span>
                </button>

                {secondaryLabel && onSecondary && (
                  <button
                    type="button"
                    onClick={onSecondary}
                    className="pressable velune-specular inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-[13px] font-medium text-[var(--accent)] hover:brightness-110"
                    style={{
                      background: "var(--pill-bg)",
                      border: "1px solid var(--pill-border)",
                    }}
                  >
                    {currentTrack ? (
                      <Mic2 className="w-3.5 h-3.5" />
                    ) : (
                      <Shuffle className="w-3.5 h-3.5" />
                    )}
                    {secondaryLabel}
                  </button>
                )}

                {tertiaryLabel && onTertiary && (
                  <button
                    type="button"
                    onClick={onTertiary}
                    className="pressable inline-flex items-center gap-1 px-3.5 py-2.5 rounded-full text-[13px] font-medium text-[#d6d3ce] bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.07]"
                  >
                    {tertiaryLabel}
                    <ArrowUpRight className="w-3.5 h-3.5 opacity-75" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Right recessed glass quick-play tray (5 cols) */}
          {trayTracks.length > 0 && (
            <div className="lg:col-span-5 rounded-[18px] bg-black/42 border border-white/[0.065] velune-specular p-3 space-y-1.5">
              <div className="flex items-center justify-between px-2 pb-1">
                <span className="text-[11.5px] font-medium text-[#9b9994] truncate">
                  {trayHeading}
                </span>
                <span className="font-num text-[11px] text-[#66635e]">
                  {trayTracks.length} tracks
                </span>
              </div>

              <div className="space-y-0.5">
                {trayTracks.map((track, idx) => {
                  const active = actions.currentVideoId === track.videoId;
                  return (
                    <button
                      key={`${track.videoId}-${idx}`}
                      type="button"
                      onClick={() => actions.onPlayTrack(track, trayContext)}
                      className={`pressable group w-full flex items-center gap-3 px-2 py-1.5 rounded-xl text-left ${
                        active
                          ? "bg-[var(--pill-bg)] ring-1 ring-[var(--pill-border)]"
                          : "hover:bg-white/[0.06]"
                      }`}
                    >
                      <div className="relative w-10 h-10 rounded-lg overflow-hidden bg-[#1e1e1c] shrink-0 ring-1 ring-white/[0.08]">
                        {track.thumbnail && (
                          <img
                            src={track.thumbnail}
                            alt={track.title}
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                        )}
                        <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity duration-150">
                          <Play className="w-3.5 h-3.5 text-white fill-white ml-0.5" />
                        </div>
                      </div>

                      <div className="min-w-0 flex-1">
                        <div
                          className={`text-[13px] font-medium truncate ${
                            active ? "text-[var(--accent)]" : "text-[#f5f5f4]"
                          }`}
                        >
                          {track.title}
                        </div>
                        <div className="text-[11.5px] text-[#9b9994] truncate">
                          {artistNames(track)}
                        </div>
                      </div>

                      {active && isPlaying ? (
                        <EqualizerBars playing={true} className="h-3 shrink-0 mr-1" />
                      ) : (
                        <span className="font-num text-[11px] text-[#66635e] shrink-0 pr-0.5">
                          {formatDuration(track.durationSeconds)}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function ShelfView({
  section,
  sectionIndex = 0,
  isHeroShelf = false,
  actions,
}: {
  section: ShelfSection;
  sectionIndex?: number;
  isHeroShelf?: boolean;
  actions: TrackActionProps;
}) {
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const songsOnly = section.items
    .filter((i): i is { kind: "song"; track: Track } => i.kind === "song")
    .map((i) => i.track);

  const scrollBy = (delta: number) => {
    scrollRef.current?.scrollBy({ left: delta, behavior: "smooth" });
  };

  const animDelay = `${Math.min(sectionIndex + 1, 6) * 55}ms`;

  // Hero full-bleed poster strip
  if (isHeroShelf) {
    return (
      <section className="shelf-section reveal-up space-y-4" style={{ animationDelay: animDelay }}>
        <div className="flex items-center justify-between">
          <h2 className="font-display text-[22px] font-semibold tracking-[-0.02em] text-[#f5f5f4]">
            {section.title}
          </h2>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => scrollBy(-520)}
              className="pressable w-8 h-8 rounded-full flex items-center justify-center text-[#9b9994] hover:text-[#f5f5f4] hover:bg-white/[0.06]"
              title="Scroll left"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => scrollBy(520)}
              className="pressable w-8 h-8 rounded-full flex items-center justify-center text-[#9b9994] hover:text-[#f5f5f4] hover:bg-white/[0.06]"
              title="Scroll right"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div
          ref={scrollRef}
          className="flex gap-4 overflow-x-auto pt-1 pb-3 no-scrollbar scroll-smooth"
        >
          {section.items.slice(0, 12).map((item, idx) => (
            <MediaCard
              key={`${item.kind}-${idx}`}
              item={item}
              variant="hero"
              onPlayTrack={(t) =>
                actions.onPlayTrack(t, songsOnly.length > 0 ? songsOnly : undefined)
              }
              onOpenAlbum={actions.onOpenAlbum}
              onOpenArtist={actions.onOpenArtist}
              onOpenPlaylist={actions.onOpenPlaylist}
            />
          ))}
        </div>
      </section>
    );
  }

  // Quick picks multi-column clean list
  if (section.layout === "quick_picks" && songsOnly.length >= 4) {
    return (
      <section className="shelf-section reveal-up space-y-3" style={{ animationDelay: animDelay }}>
        <div className="flex items-center justify-between gap-4">
          <h2 className="font-display text-[22px] font-semibold tracking-[-0.02em] text-[#f5f5f4]">
            {section.title}
          </h2>
          <button
            type="button"
            onClick={() => actions.onPlayTrack(songsOnly[0], songsOnly)}
            className="pressable velune-specular px-4 py-1.5 rounded-full text-xs font-medium bg-[var(--pill-bg)] border border-[var(--pill-border)] text-[var(--accent)] hover:brightness-110"
          >
            Play all
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-x-5 gap-y-0.5">
          {songsOnly.slice(0, 12).map((track) => (
            <TrackRow
              key={track.videoId}
              track={track}
              isCurrent={actions.currentVideoId === track.videoId}
              isPlaying={actions.isPlaying}
              isLiked={actions.likedIds.has(track.videoId)}
              isCached={actions.cachedIds.has(track.videoId)}
              isPinned={actions.pinnedIds.has(track.videoId)}
              isDownloading={actions.downloadingIds.has(track.videoId)}
              localPlaylists={actions.localPlaylists}
              onPlay={(t) => actions.onPlayTrack(t, songsOnly)}
              onToggleLike={actions.onToggleLike}
              onDownload={actions.onDownload}
              onPlayNext={actions.onPlayNext}
              onAddToQueue={actions.onAddToQueue}
              onAddToPlaylist={actions.onAddToPlaylist}
              onOpenArtist={actions.onOpenArtist}
              onOpenAlbum={actions.onOpenAlbum}
            />
          ))}
        </div>
      </section>
    );
  }

  if (section.layout === "list") {
    return (
      <section className="shelf-section reveal-up space-y-2.5" style={{ animationDelay: animDelay }}>
        <div className="flex items-center justify-between gap-4">
          <h2 className="font-display text-[20px] font-semibold tracking-[-0.02em] text-[#f5f5f4]">
            {section.title}
          </h2>
          {songsOnly.length > 1 && (
            <button
              type="button"
              onClick={() => actions.onPlayTrack(songsOnly[0], songsOnly)}
              className="pressable velune-specular px-3.5 py-1 rounded-full text-xs font-medium bg-[var(--pill-bg)] border border-[var(--pill-border)] text-[var(--accent)]"
            >
              Play all
            </button>
          )}
        </div>

        <div className="space-y-0.5">
          {section.items.map((item, idx) =>
            item.kind === "song" ? (
              <TrackRow
                key={`${item.track.videoId}-${idx}`}
                track={item.track}
                isCurrent={actions.currentVideoId === item.track.videoId}
                isPlaying={actions.isPlaying}
                isLiked={actions.likedIds.has(item.track.videoId)}
                isCached={actions.cachedIds.has(item.track.videoId)}
                isPinned={actions.pinnedIds.has(item.track.videoId)}
                isDownloading={actions.downloadingIds.has(item.track.videoId)}
                localPlaylists={actions.localPlaylists}
                onPlay={(t) => actions.onPlayTrack(t, songsOnly)}
                onToggleLike={actions.onToggleLike}
                onDownload={actions.onDownload}
                onPlayNext={actions.onPlayNext}
                onAddToQueue={actions.onAddToQueue}
                onAddToPlaylist={actions.onAddToPlaylist}
                onOpenArtist={actions.onOpenArtist}
                onOpenAlbum={actions.onOpenAlbum}
              />
            ) : (
              <BrowseRowItem
                key={`${item.kind}-${idx}`}
                item={item}
                onOpenAlbum={actions.onOpenAlbum}
                onOpenArtist={actions.onOpenArtist}
                onOpenPlaylist={actions.onOpenPlaylist}
              />
            )
          )}
        </div>
      </section>
    );
  }

  // Borderless Horizontal Carousel
  return (
    <section className="shelf-section reveal-up space-y-3.5" style={{ animationDelay: animDelay }}>
      <div className="flex items-center justify-between gap-4">
        <h2 className="font-display text-[22px] font-semibold tracking-[-0.02em] text-[#f5f5f4]">
          {section.title}
        </h2>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => scrollBy(-520)}
            className="pressable w-8 h-8 rounded-full flex items-center justify-center text-[#9b9994] hover:text-[#f5f5f4] hover:bg-white/[0.06]"
            title="Scroll left"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => scrollBy(520)}
            className="pressable w-8 h-8 rounded-full flex items-center justify-center text-[#9b9994] hover:text-[#f5f5f4] hover:bg-white/[0.06]"
            title="Scroll right"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div
        ref={scrollRef}
        className="flex gap-4 overflow-x-auto pt-1 pb-2 no-scrollbar scroll-smooth"
      >
        {section.items.map((item, idx) => (
          <MediaCard
            key={`${item.kind}-${idx}`}
            item={item}
            onPlayTrack={(t) =>
              actions.onPlayTrack(t, songsOnly.length > 0 ? songsOnly : undefined)
            }
            onOpenAlbum={actions.onOpenAlbum}
            onOpenArtist={actions.onOpenArtist}
            onOpenPlaylist={actions.onOpenPlaylist}
          />
        ))}
      </div>
    </section>
  );
}

function BrowseRowItem({
  item,
  onOpenAlbum,
  onOpenArtist,
  onOpenPlaylist,
}: {
  item: Exclude<BrowseItem, { kind: "song" }>;
  onOpenAlbum: (browseId: string) => void;
  onOpenArtist: (browseId: string) => void;
  onOpenPlaylist: (browseId: string) => void;
}) {
  const title = item.kind === "artist" ? item.name : item.title;
  const sub = item.kind === "playlist" ? item.author : item.subtitle;
  const open = () => {
    if (item.kind === "album") onOpenAlbum(item.browseId);
    else if (item.kind === "artist") onOpenArtist(item.browseId);
    else onOpenPlaylist(item.browseId);
  };

  return (
    <button
      type="button"
      onClick={open}
      className="pressable w-full flex items-center gap-3.5 px-2.5 py-2 rounded-xl hover:bg-white/[0.045] text-left"
    >
      <img
        src={item.thumbnail}
        alt={title}
        loading="lazy"
        className={`w-12 h-12 object-cover bg-[#1a1a19] ring-1 ring-white/[0.07] shrink-0 ${
          item.kind === "artist" ? "rounded-full" : "rounded-lg"
        }`}
      />
      <div className="min-w-0 flex-1">
        <div className="text-[14px] font-medium text-[#f5f5f4] truncate">{title}</div>
        <div className="text-[12.5px] text-[#9b9994] truncate mt-0.5">
          <span className="capitalize">{item.kind}</span>
          {sub ? ` · ${sub}` : ""}
        </div>
      </div>
    </button>
  );
}

export function FeedView({
  mode,
  activeMood,
  data,
  loading,
  loadingMore = false,
  error,
  spotlight,
  onSelectMood,
  onLoadMore,
  onRetry,
  actions,
}: {
  mode: "home" | "explore";
  activeMood?: string | null;
  data: HomePageData | null;
  loading: boolean;
  loadingMore?: boolean;
  error: string | null;
  spotlight?: HomeSpotlightData;
  onSelectMood?: (mood: string | null) => void;
  onLoadMore?: () => void;
  onRetry: () => void;
  actions: TrackActionProps;
}) {
  return (
    <div className="px-7 pt-2 pb-28 space-y-8 max-w-[1520px] mx-auto">
      {/* Velune Home Mood Chips strip */}
      {mode === "home" && onSelectMood ? (
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
            {MOOD_CHIPS.map((mood) => {
              const selected = activeMood === mood;
              return (
                <button
                  key={mood}
                  type="button"
                  onClick={() => onSelectMood(selected ? null : mood)}
                  className={`pressable px-4 py-1.5 rounded-full text-[13px] font-medium shrink-0 border ${
                    selected
                      ? "velune-specular bg-[var(--pill-bg)] border-[var(--pill-border)] text-[var(--accent)]"
                      : "bg-white/[0.04] border-white/[0.06] text-[#d6d3ce] hover:bg-white/[0.08] hover:border-white/[0.11]"
                  }`}
                >
                  {mood}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={onRetry}
            disabled={loading}
            className="pressable p-2 rounded-full text-[#9b9994] hover:text-[#f5f5f4] hover:bg-white/[0.07] shrink-0"
            title="Refresh"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      ) : (
        <div className="flex items-center justify-between pt-2">
          <h1 className="font-display text-3xl font-bold tracking-[-0.025em] text-[#f5f5f4]">
            Explore
          </h1>
          <button
            type="button"
            onClick={onRetry}
            disabled={loading}
            className="pressable p-2 rounded-full text-[#9b9994] hover:text-[#f5f5f4] hover:bg-white/[0.07]"
            title="Refresh"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      )}

      {/* Editorial Asymmetric Spotlight Centerpiece on Home */}
      {mode === "home" && !activeMood && spotlight && (
        <SpotlightHero spotlight={spotlight} homeData={data} actions={actions} />
      )}

      {loading && !data && <FeedSkeleton />}

      {error && !data && (
        <div className="p-6 rounded-2xl bg-[#141413] border border-white/[0.07] space-y-3 max-w-md">
          <div className="text-sm font-medium text-[#f5f5f4]">
            Couldn't load YouTube Music
          </div>
          <p className="text-xs text-[#9b9994]">{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="pressable px-4 py-2 rounded-full bg-[#f5f5f4] text-[#0b0b0b] text-xs font-semibold"
          >
            Retry
          </button>
        </div>
      )}

      {data &&
        data.sections.map((section, idx) => (
          <ShelfView
            key={`${section.title}-${idx}`}
            section={section}
            sectionIndex={idx}
            isHeroShelf={mode === "home" && !activeMood && idx === 0 && section.items.length >= 3}
            actions={actions}
          />
        ))}

      {data?.continuation && onLoadMore && !activeMood && (
        <div className="pt-2 flex justify-center">
          <button
            type="button"
            onClick={onLoadMore}
            disabled={loadingMore}
            className="pressable inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.08] text-xs font-medium text-[#d6d3ce] disabled:opacity-50"
          >
            {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {loadingMore ? "Loading more…" : "Load more"}
          </button>
        </div>
      )}
    </div>
  );
}

const SEARCH_FILTERS = [
  { id: "all", label: "All" },
  { id: "songs", label: "Songs" },
  { id: "videos", label: "Videos" },
  { id: "albums", label: "Albums" },
  { id: "artists", label: "Artists" },
  { id: "playlists", label: "Playlists" },
] as const;

export function SearchView({
  query,
  filter,
  data,
  loading,
  loadingMore = false,
  error,
  onChangeFilter,
  onQuickQuery,
  onLoadMore,
  actions,
}: {
  query: string;
  filter: string;
  data: SearchPageData | null;
  loading: boolean;
  loadingMore?: boolean;
  error: string | null;
  onChangeFilter: (filter: string) => void;
  onQuickQuery: (q: string) => void;
  onLoadMore?: () => void;
  actions: TrackActionProps;
}) {
  const suggestions = [
    "Nujabes",
    "City Pop",
    "Acoustic Indie",
    "Late Night Jazz",
    "Lo-fi Beats",
    "Ambient Electronic",
  ];

  if (!query.trim()) {
    return (
      <div className="px-7 py-16 max-w-2xl mx-auto space-y-6">
        <div className="space-y-2">
          <h1 className="font-display text-3xl font-bold tracking-[-0.025em] text-[#f5f5f4]">
            Search
          </h1>
          <p className="text-sm text-[#9b9994]">
            Find any song, album, artist, or playlist on YouTube Music. Press Ctrl+K anytime.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {suggestions.map((term) => (
            <button
              key={term}
              type="button"
              onClick={() => onQuickQuery(term)}
              className="pressable inline-flex items-center gap-2 px-4 py-2 rounded-full text-[13px] bg-white/[0.045] hover:bg-white/[0.09] border border-white/[0.07] text-[#d6d3ce]"
            >
              <SearchIcon className="w-3.5 h-3.5 text-[#66635e]" />
              {term}
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="px-7 pt-2 pb-28 space-y-6 max-w-[1440px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-display text-2xl font-bold tracking-[-0.02em] text-[#f5f5f4]">
          {query}
        </h1>
        <div className="flex flex-wrap items-center gap-1.5">
          {SEARCH_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => onChangeFilter(f.id)}
              className={`pressable px-3.5 py-1.5 rounded-full text-xs font-medium border ${
                filter === f.id
                  ? "velune-specular bg-[var(--pill-bg)] border-[var(--pill-border)] text-[var(--accent)]"
                  : "bg-white/[0.04] border-white/[0.06] text-[#9b9994] hover:text-[#f5f5f4]"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {loading && <FeedSkeleton />}

      {error && !loading && (
        <div className="p-5 rounded-2xl bg-[#151514] border border-white/[0.07] text-sm text-[#e98c8c]">
          Search failed: {error}
        </div>
      )}

      {!loading && data && data.sections.length === 0 && (
        <div className="py-12 text-sm text-[#9b9994]">
          No results found for “{query}”.
        </div>
      )}

      {!loading &&
        data &&
        data.sections.map((section, idx) => (
          <ShelfView
            key={`${section.title}-${idx}`}
            section={section}
            sectionIndex={idx}
            actions={actions}
          />
        ))}

      {!loading && data?.continuation && onLoadMore && (
        <div className="pt-2 flex justify-center">
          <button
            type="button"
            onClick={onLoadMore}
            disabled={loadingMore}
            className="pressable inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.08] text-xs font-medium text-[#d6d3ce] disabled:opacity-50"
          >
            {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {loadingMore ? "Loading more…" : "Load more results"}
          </button>
        </div>
      )}
    </div>
  );
}

function FeedSkeleton() {
  return (
    <div className="space-y-9 animate-pulse">
      <div className="h-[224px] rounded-[28px] bg-white/[0.04]" />
      <div className="flex gap-4 overflow-hidden">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="w-[232px] h-[278px] rounded-[28px] bg-white/[0.045] shrink-0" />
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-14 rounded-xl bg-white/[0.04]" />
        ))}
      </div>
    </div>
  );
}
