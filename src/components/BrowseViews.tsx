import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Disc3,
  Download,
  Heart,
  ListEnd,
  ListPlus,
  Loader2,
  MoreVertical,
  Pause,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Search as SearchIcon,
  User,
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
import { observeElementResize } from "../utils/canvasCompat";
import { MediaCard } from "./MediaCard";
import { TrackRow } from "./TrackRow";
import { EqualizerBars, HeartLikeButton } from "./CustomControls";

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
  onStartRadio: (track: Track) => void;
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

function useHorizontalScroll(itemCount: number) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  const syncEdges = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    setCanLeft(el.scrollLeft > 4);
    setCanRight(maxScroll - el.scrollLeft > 4);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    syncEdges();
    const onScroll = () => syncEdges();
    el.addEventListener("scroll", onScroll, { passive: true });
    const disconnectResize = observeElementResize(el, () => syncEdges());
    return () => {
      el.removeEventListener("scroll", onScroll);
      disconnectResize();
    };
  }, [syncEdges, itemCount]);

  const scrollByPage = useCallback((direction: -1 | 1) => {
    const el = scrollRef.current;
    if (!el) return;
    const step = Math.max(360, Math.round(el.clientWidth * 0.78));
    el.scrollBy({ left: direction * step, behavior: "smooth" });
  }, []);

  return { scrollRef, canLeft, canRight, scrollByPage };
}

function ScrollControls({
  canLeft,
  canRight,
  onLeft,
  onRight,
}: {
  canLeft: boolean;
  canRight: boolean;
  onLeft: () => void;
  onRight: () => void;
}) {
  if (!canLeft && !canRight) return null;
  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        onClick={onLeft}
        disabled={!canLeft}
        className="pressable w-8 h-8 rounded-full flex items-center justify-center bg-white/[0.045] text-[#c8c5bf] hover:text-[#f5f5f4] hover:bg-white/[0.1] disabled:opacity-25 disabled:hover:bg-white/[0.045] disabled:hover:text-[#c8c5bf] disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/60"
        title="Scroll left"
        aria-label="Scroll left"
      >
        <ChevronLeft className="w-4 h-4" />
      </button>
      <button
        type="button"
        onClick={onRight}
        disabled={!canRight}
        className="pressable w-8 h-8 rounded-full flex items-center justify-center bg-white/[0.045] text-[#c8c5bf] hover:text-[#f5f5f4] hover:bg-white/[0.1] disabled:opacity-25 disabled:hover:bg-white/[0.045] disabled:hover:text-[#c8c5bf] disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/60"
        title="Scroll right"
        aria-label="Scroll right"
      >
        <ChevronRight className="w-4 h-4" />
      </button>
    </div>
  );
}

/** Compact "Listen again" horizontal row sourced strictly from real local history / library tracks */
function ListenAgainRow({
  spotlight,
  hasFeedListenAgain,
  actions,
}: {
  spotlight: HomeSpotlightData;
  hasFeedListenAgain: boolean;
  actions: TrackActionProps;
}) {
  const { history, featuredPlaylist, likedTracks, isPlaying, onTogglePlay, onOpenLocalPlaylist } =
    spotlight;

  const tracks = useMemo(() => {
    const out: Track[] = [];
    const seen = new Set<string>();
    const pushUnique = (t: Track) => {
      if (out.length >= 12 || seen.has(t.videoId)) return;
      seen.add(t.videoId);
      out.push(t);
    };

    for (const h of history) pushUnique(h.track);
    if (featuredPlaylist) {
      for (const t of featuredPlaylist.tracks) pushUnique(t);
    }
    for (const t of likedTracks) pushUnique(t);
    return out;
  }, [history, featuredPlaylist, likedTracks]);

  const { scrollRef, canLeft, canRight, scrollByPage } = useHorizontalScroll(tracks.length);

  if (tracks.length === 0) return null;

  const heading = hasFeedListenAgain ? "Recently played" : "Listen again";
  const showPlaylistLink =
    history.length === 0 && featuredPlaylist !== null && featuredPlaylist.tracks.length > 0;

  return (
    <section className="shelf-section reveal-up space-y-3">
      <div className="flex items-end justify-between gap-4">
        <div className="min-w-0">
          <h2 className="font-display text-[20px] font-semibold tracking-[-0.02em] leading-tight text-[#f5f5f4]">
            {heading}
          </h2>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {showPlaylistLink && featuredPlaylist && (
            <button
              type="button"
              onClick={() => onOpenLocalPlaylist(featuredPlaylist.playlist.id)}
              className="pressable px-3 py-1.5 rounded-full text-[12px] font-medium text-[#b8b5af] bg-white/[0.05] hover:bg-white/[0.1] hover:text-[#f5f5f4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/60"
            >
              {featuredPlaylist.playlist.name}
            </button>
          )}
          <ScrollControls
            canLeft={canLeft}
            canRight={canRight}
            onLeft={() => scrollByPage(-1)}
            onRight={() => scrollByPage(1)}
          />
        </div>
      </div>

      <div
        ref={scrollRef}
        className="flex gap-4 overflow-x-auto pt-1 pb-1.5 no-scrollbar scroll-smooth"
      >
        {tracks.map((track) => {
          const isCurrent = actions.currentVideoId === track.videoId;
          const activePlaying = isCurrent && isPlaying;
          return (
            <button
              key={track.videoId}
              type="button"
              onClick={() => {
                if (isCurrent) onTogglePlay();
                else actions.onPlayTrack(track);
              }}
              className="pressable group w-[136px] shrink-0 text-left rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/60"
            >
              <div
                className="relative w-full aspect-square mb-2 transition-transform duration-300 group-hover:-translate-y-0.5"
                style={{ transitionTimingFunction: "var(--ease-out)" }}
              >
                <div className="relative w-full h-full rounded-xl overflow-hidden bg-[#171716] shadow-[0_6px_18px_rgba(0,0,0,0.34)] group-hover:shadow-[0_12px_26px_rgba(0,0,0,0.5)] transition-shadow duration-300">
                  {track.thumbnail ? (
                    <img
                      src={track.thumbnail}
                      alt={track.title}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.04]"
                    />
                  ) : (
                    <div className="w-full h-full bg-[#191918] flex items-center justify-center text-[#52504c]">
                      <Disc3 className="w-7 h-7" strokeWidth={1.5} />
                    </div>
                  )}

                  <div
                    className="absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-200 pointer-events-none"
                    aria-hidden="true"
                  />

                  {isCurrent && (
                    <div className="absolute left-2 bottom-2 px-2 py-1 rounded-full bg-black/72 backdrop-blur-sm flex items-center">
                      <EqualizerBars playing={activePlaying} className="h-2.5" />
                    </div>
                  )}
                </div>

                <div
                  className="absolute right-2 bottom-2 w-9 h-9 rounded-full bg-[#f5f5f4] text-[#0b0b0a] shadow-[0_8px_20px_rgba(0,0,0,0.52)] flex items-center justify-center opacity-0 translate-y-1.5 scale-95 group-hover:opacity-100 group-hover:translate-y-0 group-hover:scale-100 group-focus-visible:opacity-100 group-focus-visible:translate-y-0 group-focus-visible:scale-100 transition-[opacity,transform] duration-200 pointer-events-none"
                  style={{ transitionTimingFunction: "var(--ease-out)" }}
                  aria-hidden="true"
                >
                  {activePlaying ? (
                    <Pause className="w-3.5 h-3.5 fill-current" />
                  ) : (
                    <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                  )}
                </div>
              </div>

              <div className="space-y-0.5 px-0.5 text-left">
                <div
                  className={`text-[13px] font-medium leading-[1.35] truncate transition-colors duration-150 ${
                    isCurrent
                      ? "text-[var(--accent)]"
                      : "text-[#f5f5f4] group-hover:text-white"
                  }`}
                >
                  {track.title}
                </div>
                <div className="text-[11.5px] leading-[1.35] text-[#8f8c86] truncate">
                  {artistNames(track)}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** Compact YouTube Music Desktop Quick Pick track row with portal overflow menu */
const QuickPickRow = memo(function QuickPickRow({
  track,
  actions,
  onTogglePlay,
}: {
  track: Track;
  actions: TrackActionProps;
  onTogglePlay?: () => void;
}) {
  const isCurrent = actions.currentVideoId === track.videoId;
  const activePlaying = isCurrent && actions.isPlaying;
  const isLiked = actions.likedIds.has(track.videoId);
  const isPinned = actions.pinnedIds.has(track.videoId);
  const isCached = actions.cachedIds.has(track.videoId);
  const isDownloading = actions.downloadingIds.has(track.videoId);

  const [menuOpen, setMenuOpen] = useState(false);
  const [playlistMenuOpen, setPlaylistMenuOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    originClass: string;
  } | null>(null);

  const moreBtnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const closeMenu = useCallback(() => {
    setMenuOpen(false);
    setPlaylistMenuOpen(false);
  }, []);

  const toggleMenu = () => {
    if (menuOpen) {
      closeMenu();
      return;
    }
    const rect = moreBtnRef.current?.getBoundingClientRect();
    if (!rect) return;
    const menuWidth = 204;
    const approxHeight = 250;
    const left = Math.max(12, Math.min(window.innerWidth - menuWidth - 12, rect.right - menuWidth));
    const openUpward = rect.bottom + approxHeight > window.innerHeight - 16;

    setMenuPos(
      openUpward
        ? {
            bottom: window.innerHeight - rect.top + 6,
            left,
            originClass: "origin-bottom-right",
          }
        : {
            top: rect.bottom + 6,
            left,
            originClass: "origin-top-right",
          }
    );
    setMenuOpen(true);
    setPlaylistMenuOpen(false);
  };

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        menuRef.current &&
        !menuRef.current.contains(target) &&
        moreBtnRef.current &&
        !moreBtnRef.current.contains(target)
      ) {
        closeMenu();
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeMenu();
    };
    const handleResize = () => closeMenu();
    const handleScroll = (e: Event) => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) {
        return;
      }
      closeMenu();
    };

    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    window.addEventListener("resize", handleResize);
    window.addEventListener("scroll", handleScroll, true);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [menuOpen, closeMenu]);

  const handlePrimaryPlay = () => {
    if (isCurrent && onTogglePlay) {
      onTogglePlay();
    } else {
      actions.onPlayTrack(track);
    }
  };

  const primaryArtistBrowseId = track.artists.find((a) => a.browseId)?.browseId ?? null;
  const albumBrowseId = track.album?.browseId ?? null;

  return (
    <div
      onDoubleClick={handlePrimaryPlay}
      className={`group relative flex items-center gap-3 px-2 py-1.5 rounded-lg transition-colors duration-150 select-none ${
        isCurrent
          ? "bg-white/[0.06] hover:bg-white/[0.08]"
          : menuOpen
            ? "bg-white/[0.05]"
            : "hover:bg-white/[0.05]"
      }`}
    >
      {/* Crisp 48x48 rounded-lg artwork with active indicator & hover play overlay */}
      <button
        type="button"
        onClick={handlePrimaryPlay}
        className="pressable group/art relative w-12 h-12 rounded-lg overflow-hidden shrink-0 bg-[#1a1a19] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/60"
        title={activePlaying ? "Pause" : `Play ${track.title}`}
        aria-label={activePlaying ? `Pause ${track.title}` : `Play ${track.title}`}
      >
        {track.thumbnail ? (
          <img
            src={track.thumbnail}
            alt={track.title}
            loading="lazy"
            decoding="async"
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full bg-[#1f1f1d] flex items-center justify-center text-[#52504c]">
            <Disc3 className="w-5 h-5" strokeWidth={1.6} />
          </div>
        )}

        {/* Active playing indicator at rest */}
        {isCurrent && (
          <div className="absolute inset-0 bg-black/48 flex items-center justify-center group-hover:opacity-0 group-focus-visible/art:opacity-0 transition-opacity duration-150">
            <EqualizerBars playing={activePlaying} className="h-3.5" />
          </div>
        )}

        {/* Hover play / pause overlay */}
        <div className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 group-focus-visible/art:opacity-100 flex items-center justify-center transition-opacity duration-150">
          {activePlaying && onTogglePlay ? (
            <Pause className="w-4 h-4 text-white fill-white" />
          ) : (
            <Play className="w-4 h-4 text-white fill-white ml-0.5" />
          )}
        </div>
      </button>

      {/* Bold single-line title + muted artist & tabular duration */}
      <div className="min-w-0 flex-1 pr-1">
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            onClick={handlePrimaryPlay}
            className={`truncate text-[13.5px] font-semibold leading-[1.3] text-left focus-visible:outline-none focus-visible:underline ${
              isCurrent
                ? "text-[var(--accent)]"
                : "text-[#f5f5f4] group-hover:text-white"
            }`}
          >
            {track.title}
          </button>

          {track.isExplicit && (
            <span
              className="px-1 py-[1px] text-[9px] font-semibold leading-none rounded bg-white/[0.09] text-[#a09d97] shrink-0"
              aria-label="Explicit"
            >
              E
            </span>
          )}

          {isPinned && (
            <CheckCircle2
              className="w-3 h-3 text-[#8cc49e] shrink-0"
              aria-label="Downloaded offline"
            />
          )}

          {!isPinned && isCached && (
            <span
              className="w-1.5 h-1.5 rounded-full bg-white/30 shrink-0"
              title="Cached locally"
            />
          )}
        </div>

        <div className="flex items-center gap-1.5 text-[12px] leading-[1.35] text-[#94918b] mt-0.5 min-w-0">
          <span className="truncate min-w-0">
            {track.artists.length > 0 ? (
              track.artists.map((ar, idx) => (
                <span key={`${ar.name}-${idx}`}>
                  {idx > 0 && ", "}
                  {ar.browseId ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        actions.onOpenArtist(ar.browseId!);
                      }}
                      onDoubleClick={(e) => e.stopPropagation()}
                      className="hover:text-[#f5f5f4] hover:underline"
                    >
                      {ar.name}
                    </button>
                  ) : (
                    ar.name
                  )}
                </span>
              ))
            ) : (
              artistNames(track)
            )}
          </span>

          {track.durationSeconds != null && (
            <>
              <span className="text-[#5e5c57] shrink-0" aria-hidden="true">
                ·
              </span>
              <span className="font-num text-[#7e7b75] shrink-0">
                {formatDuration(track.durationSeconds)}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Subtle resting liked mark (hides cleanly when hover actions appear) */}
      {isLiked && !menuOpen && (
        <Heart
          className="w-3.5 h-3.5 text-[#e98c8c]/85 fill-current shrink-0 mr-1 group-hover:opacity-0 group-focus-within:opacity-0 transition-opacity duration-150 pointer-events-none"
          aria-hidden="true"
        />
      )}

      {/* Clean hover action bar (like / queue / more) */}
      <div
        onDoubleClick={(e) => e.stopPropagation()}
        className={`absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5 px-1 py-0.5 rounded-lg bg-[#1a1a19]/95 backdrop-blur-sm shadow-[0_6px_18px_rgba(0,0,0,0.45)] transition-opacity duration-150 ${
          menuOpen
            ? "opacity-100 pointer-events-auto"
            : "opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto group-focus-within:opacity-100 group-focus-within:pointer-events-auto"
        }`}
      >
        <HeartLikeButton
          isLiked={isLiked}
          onClick={() => actions.onToggleLike(track)}
          iconClassName="w-3.5 h-3.5"
          paddingClass="p-1.5"
          likedColorClass="text-[#e98c8c] hover:bg-white/[0.08]"
          unlikedColorClass="text-[#a09d97] hover:text-[#f5f5f4] hover:bg-white/[0.08]"
        />

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            actions.onAddToQueue(track);
          }}
          className="pressable p-1.5 rounded-full text-[#a09d97] hover:text-[#f5f5f4] hover:bg-white/[0.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/60"
          title="Add to queue"
          aria-label="Add to queue"
        >
          <ListPlus className="w-3.5 h-3.5" />
        </button>

        <button
          ref={moreBtnRef}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            toggleMenu();
          }}
          className={`pressable p-1.5 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/60 ${
            menuOpen
              ? "text-[#f5f5f4] bg-white/[0.1]"
              : "text-[#a09d97] hover:text-[#f5f5f4] hover:bg-white/[0.08]"
          }`}
          title="More options"
          aria-label="More options"
          aria-expanded={menuOpen}
        >
          <MoreVertical className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Portal overflow menu so horizontal scroll container never clips row 4 or edges */}
      {menuOpen &&
        menuPos &&
        createPortal(
          <div
            ref={menuRef}
            className={`popover-enter ${menuPos.originClass} fixed z-50 w-[204px] rounded-xl bg-[#1b1b1a] border border-white/[0.08] shadow-[0_20px_48px_rgba(0,0,0,0.75)] py-1.5 text-[12.5px]`}
            style={{
              left: `${menuPos.left}px`,
              top: menuPos.top !== undefined ? `${menuPos.top}px` : undefined,
              bottom: menuPos.bottom !== undefined ? `${menuPos.bottom}px` : undefined,
            }}
          >
            <button
              type="button"
              onClick={() => {
                actions.onStartRadio(track);
                closeMenu();
              }}
              className="w-full px-3.5 py-2 flex items-center gap-2.5 text-left hover:bg-white/[0.07] text-[#f5f5f4]"
            >
              <Radio className="w-4 h-4 text-[#94918b]" />
              Start radio
            </button>

            <button
              type="button"
              onClick={() => {
                actions.onPlayNext(track);
                closeMenu();
              }}
              className="w-full px-3.5 py-2 flex items-center gap-2.5 text-left hover:bg-white/[0.07] text-[#f5f5f4]"
            >
              <ListPlus className="w-4 h-4 text-[#94918b]" />
              Play next
            </button>

            <button
              type="button"
              onClick={() => {
                actions.onAddToQueue(track);
                closeMenu();
              }}
              className="w-full px-3.5 py-2 flex items-center gap-2.5 text-left hover:bg-white/[0.07] text-[#f5f5f4]"
            >
              <ListEnd className="w-4 h-4 text-[#94918b]" />
              Add to queue
            </button>

            {!isPinned && (
              <button
                type="button"
                disabled={isDownloading}
                onClick={() => {
                  actions.onDownload(track);
                  closeMenu();
                }}
                className="w-full px-3.5 py-2 flex items-center gap-2.5 text-left hover:bg-white/[0.07] text-[#f5f5f4] disabled:opacity-50"
              >
                {isDownloading ? (
                  <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" />
                ) : (
                  <Download className="w-4 h-4 text-[#94918b]" />
                )}
                {isDownloading ? "Downloading…" : "Download offline"}
              </button>
            )}

            <div className="border-t border-white/[0.06] my-1" />

            <button
              type="button"
              onClick={() => setPlaylistMenuOpen((v) => !v)}
              className="w-full px-3.5 py-2 flex items-center justify-between text-left hover:bg-white/[0.07] text-[#f5f5f4]"
            >
              <span className="flex items-center gap-2.5">
                <Plus className="w-4 h-4 text-[#94918b]" />
                Add to playlist
              </span>
              <span className="text-[#66635e]">{playlistMenuOpen ? "▾" : "▸"}</span>
            </button>

            {playlistMenuOpen && (
              <div className="max-h-36 overflow-y-auto bg-black/25 py-1">
                {actions.localPlaylists.length === 0 ? (
                  <div className="px-4 py-1.5 text-[#66635e]">No playlists</div>
                ) : (
                  actions.localPlaylists.map((pl) => (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => {
                        actions.onAddToPlaylist(pl.id, track);
                        closeMenu();
                      }}
                      className="w-full px-5 py-1.5 text-left truncate hover:bg-white/[0.07] text-[#f5f5f4]"
                    >
                      {pl.name}
                    </button>
                  ))
                )}
              </div>
            )}

            {(primaryArtistBrowseId || albumBrowseId) && (
              <>
                <div className="border-t border-white/[0.06] my-1" />
                {primaryArtistBrowseId && (
                  <button
                    type="button"
                    onClick={() => {
                      actions.onOpenArtist(primaryArtistBrowseId);
                      closeMenu();
                    }}
                    className="w-full px-3.5 py-2 flex items-center gap-2.5 text-left hover:bg-white/[0.07] text-[#f5f5f4]"
                  >
                    <User className="w-4 h-4 text-[#94918b]" />
                    Go to artist
                  </button>
                )}
                {albumBrowseId && (
                  <button
                    type="button"
                    onClick={() => {
                      actions.onOpenAlbum(albumBrowseId);
                      closeMenu();
                    }}
                    className="w-full px-3.5 py-2 flex items-center gap-2.5 text-left hover:bg-white/[0.07] text-[#f5f5f4]"
                  >
                    <Disc3 className="w-4 h-4 text-[#94918b]" />
                    Go to album
                  </button>
                )}
              </>
            )}
          </div>,
          document.body
        )}
    </div>
  );
});

/** Authentic YouTube Music Desktop 4-row dense multi-column horizontal Quick Picks grid */
const SHELF_EMOJI_RE = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\uFE0F\u200D\u20E3]+/gu;

function cleanShelfText(raw: string): string {
  const cleaned = raw
    .replace(SHELF_EMOJI_RE, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return cleaned || raw.trim();
}

function QuickPicksShelf({
  section,
  songs,
  animDelay,
  actions,
  onTogglePlay,
}: {
  section: ShelfSection;
  songs: Track[];
  animDelay: string;
  actions: TrackActionProps;
  onTogglePlay?: () => void;
}) {
  const visibleSongs = useMemo(() => songs.slice(0, 24), [songs]);
  const { scrollRef, canLeft, canRight, scrollByPage } = useHorizontalScroll(visibleSongs.length);
  const displayTitle = cleanShelfText(section.title);
  const displaySubtitle = section.subtitle ? cleanShelfText(section.subtitle) : null;

  const rowsClass =
    visibleSongs.length >= 4
      ? "grid-rows-4"
      : visibleSongs.length === 3
        ? "grid-rows-3"
        : visibleSongs.length === 2
          ? "grid-rows-2"
          : "grid-rows-1";

  return (
    <section className="shelf-section reveal-up space-y-3" style={{ animationDelay: animDelay }}>
      <div className="flex items-end justify-between gap-4">
        <div className="min-w-0">
          {displaySubtitle && (
            <div className="text-[11.5px] font-medium text-[#8a8781] mb-0.5 truncate">
              {displaySubtitle}
            </div>
          )}
          <h2 className="font-display text-[22px] font-semibold tracking-[-0.025em] leading-tight text-[#f5f5f4]">
            {displayTitle}
          </h2>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => actions.onPlayTrack(songs[0], songs)}
            className="pressable px-3.5 py-1.5 rounded-full text-[12px] font-medium text-[#d6d3ce] bg-white/[0.06] hover:bg-white/[0.11] hover:text-[#f5f5f4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/60"
          >
            Play all
          </button>
          <ScrollControls
            canLeft={canLeft}
            canRight={canRight}
            onLeft={() => scrollByPage(-1)}
            onRight={() => scrollByPage(1)}
          />
        </div>
      </div>

      <div
        ref={scrollRef}
        className={`grid ${rowsClass} grid-flow-col auto-cols-[minmax(300px,348px)] sm:auto-cols-[348px] xl:auto-cols-[372px] gap-x-5 gap-y-1 overflow-x-auto pb-1.5 no-scrollbar scroll-smooth`}
      >
        {visibleSongs.map((track, idx) => (
          <QuickPickRow
            key={`${track.videoId}-${idx}`}
            track={track}
            actions={actions}
            onTogglePlay={onTogglePlay}
          />
        ))}
      </div>
    </section>
  );
}

function ShelfView({
  section,
  sectionIndex = 0,
  actions,
  onTogglePlay,
}: {
  section: ShelfSection;
  sectionIndex?: number;
  actions: TrackActionProps;
  onTogglePlay?: () => void;
}) {
  const songsOnly = useMemo(
    () =>
      section.items
        .filter((i): i is { kind: "song"; track: Track } => i.kind === "song")
        .map((i) => i.track),
    [section.items]
  );

  const { scrollRef, canLeft, canRight, scrollByPage } = useHorizontalScroll(section.items.length);
  const animDelay = `${Math.min(sectionIndex + 1, 6) * 45}ms`;
  const displayTitle = cleanShelfText(section.title);
  const displaySubtitle = section.subtitle ? cleanShelfText(section.subtitle) : null;

  // Authentic YouTube Music Desktop 4-row dense multi-column Quick Picks grid
  if (section.layout === "quick_picks" && songsOnly.length > 0) {
    return (
      <QuickPicksShelf
        section={section}
        songs={songsOnly}
        animDelay={animDelay}
        actions={actions}
        onTogglePlay={onTogglePlay}
      />
    );
  }

  // Vertical list layout (Search results, Explore tracks)
  if (section.layout === "list") {
    return (
      <section className="shelf-section reveal-up space-y-2.5" style={{ animationDelay: animDelay }}>
        <div className="flex items-end justify-between gap-4">
          <div className="min-w-0">
            {displaySubtitle && (
              <div className="text-[11.5px] font-medium text-[#8a8781] mb-0.5 truncate">
                {displaySubtitle}
              </div>
            )}
            <h2 className="font-display text-[20px] font-semibold tracking-[-0.02em] leading-tight text-[#f5f5f4]">
              {displayTitle}
            </h2>
          </div>
          {songsOnly.length > 1 && (
            <button
              type="button"
              onClick={() => actions.onPlayTrack(songsOnly[0], songsOnly)}
              className="pressable px-3.5 py-1.5 rounded-full text-[12px] font-medium text-[#d6d3ce] bg-white/[0.06] hover:bg-white/[0.11] hover:text-[#f5f5f4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/60"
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

  // Borderless Horizontal MediaCard Carousel
  return (
    <section className="shelf-section reveal-up space-y-3.5" style={{ animationDelay: animDelay }}>
      <div className="flex items-end justify-between gap-4">
        <div className="min-w-0">
          {displaySubtitle && (
            <div className="text-[11.5px] font-medium text-[#8a8781] mb-0.5 truncate">
              {displaySubtitle}
            </div>
          )}
          <h2 className="font-display text-[22px] font-semibold tracking-[-0.025em] leading-tight text-[#f5f5f4]">
            {displayTitle}
          </h2>
        </div>

        <ScrollControls
          canLeft={canLeft}
          canRight={canRight}
          onLeft={() => scrollByPage(-1)}
          onRight={() => scrollByPage(1)}
        />
      </div>

      <div
        ref={scrollRef}
        className="flex gap-5 overflow-x-auto pt-1 pb-2 no-scrollbar scroll-smooth"
      >
        {section.items.map((item, idx) => (
          <MediaCard
            key={`${item.kind}-${idx}`}
            item={item}
            onPlayTrack={(t) => actions.onPlayTrack(t)}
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
      className="pressable w-full flex items-center gap-3.5 px-2.5 py-2 rounded-lg hover:bg-white/[0.05] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/60"
    >
      <div
        className={`w-12 h-12 overflow-hidden bg-[#191918] shrink-0 flex items-center justify-center text-[#52504c] ${
          item.kind === "artist" ? "rounded-full" : "rounded-lg"
        }`}
      >
        {item.thumbnail ? (
          <img
            src={item.thumbnail}
            alt={title}
            loading="lazy"
            decoding="async"
            className="w-full h-full object-cover"
          />
        ) : item.kind === "artist" ? (
          <User className="w-5 h-5" strokeWidth={1.6} />
        ) : (
          <Disc3 className="w-5 h-5" strokeWidth={1.6} />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-[14px] font-medium text-[#f5f5f4] truncate">{title}</div>
        <div className="font-num text-[12px] text-[#94918b] truncate mt-0.5">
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
  const hasFeedListenAgain = useMemo(
    () =>
      Boolean(
        data?.sections.some((sec) => sec.title.trim().toLowerCase() === "listen again")
      ),
    [data]
  );

  return (
    <div className="px-7 pt-3 pb-14 space-y-9 max-w-[1520px] mx-auto">
      {/* Music-first top strip: clean mood chips on Home, clean display title on Explore */}
      {mode === "home" && onSelectMood ? (
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5">
            {MOOD_CHIPS.map((mood) => {
              const selected = activeMood === mood;
              return (
                <button
                  key={mood}
                  type="button"
                  onClick={() => onSelectMood(selected ? null : mood)}
                  aria-pressed={selected}
                  className={`pressable px-3.5 py-1.5 rounded-lg text-[13px] shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/60 ${
                    selected
                      ? "bg-[#f5f5f4] text-[#0b0b0a] font-semibold"
                      : "bg-white/[0.055] text-[#c8c5bf] font-medium hover:bg-white/[0.1] hover:text-[#f5f5f4]"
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
            className="pressable w-8 h-8 rounded-full flex items-center justify-center text-[#8a8781] hover:text-[#f5f5f4] hover:bg-white/[0.07] disabled:opacity-40 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/60"
            title="Refresh feed"
            aria-label="Refresh feed"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      ) : (
        <div className="flex items-center justify-between pt-1">
          <h1 className="font-display text-[28px] font-bold tracking-[-0.03em] leading-tight text-[#f5f5f4]">
            Explore
          </h1>
          <button
            type="button"
            onClick={onRetry}
            disabled={loading}
            className="pressable w-8 h-8 rounded-full flex items-center justify-center text-[#8a8781] hover:text-[#f5f5f4] hover:bg-white/[0.07] disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/60"
            title="Refresh explore"
            aria-label="Refresh explore"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      )}

      {/* Optional compact "Listen again" row when recent history or library tracks exist */}
      {mode === "home" && !activeMood && spotlight && (
        <ListenAgainRow
          spotlight={spotlight}
          hasFeedListenAgain={hasFeedListenAgain}
          actions={actions}
        />
      )}

      {loading && !data && <FeedSkeleton compact={mode !== "home"} />}

      {error && !data && (
        <div className="p-5 rounded-xl bg-[#151514] space-y-3 max-w-md">
          <div className="text-sm font-medium text-[#f5f5f4]">
            Couldn't load YouTube Music
          </div>
          <p className="text-xs text-[#94918b] leading-relaxed">{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="pressable px-4 py-2 rounded-full bg-[#f5f5f4] text-[#0b0b0a] text-xs font-semibold hover:brightness-95"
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
            actions={actions}
            onTogglePlay={spotlight?.onTogglePlay}
          />
        ))}

      {data?.continuation && onLoadMore && !activeMood && (
        <div className="pt-1 flex justify-center">
          <button
            type="button"
            onClick={onLoadMore}
            disabled={loadingMore}
            className="pressable inline-flex items-center gap-2 px-5 py-2 rounded-full bg-white/[0.06] hover:bg-white/[0.11] text-xs font-medium text-[#d6d3ce] hover:text-[#f5f5f4] disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/60"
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
      <div className="px-7 py-14 max-w-2xl mx-auto space-y-6">
        <div className="space-y-1.5">
          <h1 className="font-display text-[28px] font-bold tracking-[-0.03em] text-[#f5f5f4]">
            Search
          </h1>
          <p className="text-[13.5px] text-[#94918b] leading-relaxed">
            Find any song, album, artist, or playlist on YouTube Music. Press{" "}
            <kbd className="px-1.5 py-0.5 rounded bg-white/[0.07] text-[11.5px] font-mono-num text-[#d6d3ce]">
              Ctrl+K
            </kbd>{" "}
            anytime.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {suggestions.map((term) => (
            <button
              key={term}
              type="button"
              onClick={() => onQuickQuery(term)}
              className="pressable inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-[13px] font-medium bg-white/[0.055] hover:bg-white/[0.1] text-[#d6d3ce] hover:text-[#f5f5f4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/60"
            >
              <SearchIcon className="w-3.5 h-3.5 text-[#78756f]" />
              {term}
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="px-7 pt-3 pb-14 space-y-7 max-w-[1440px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-display text-[24px] font-bold tracking-[-0.025em] text-[#f5f5f4] truncate">
          {query}
        </h1>
        <div className="flex flex-wrap items-center gap-1.5">
          {SEARCH_FILTERS.map((f) => {
            const selected = filter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => onChangeFilter(f.id)}
                aria-pressed={selected}
                className={`pressable px-3.5 py-1.5 rounded-lg text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/60 ${
                  selected
                    ? "bg-[#f5f5f4] text-[#0b0b0a] font-semibold"
                    : "bg-white/[0.055] text-[#a09d97] font-medium hover:bg-white/[0.1] hover:text-[#f5f5f4]"
                }`}
              >
                {f.label}
              </button>
            );
          })}
        </div>
      </div>

      {loading && <FeedSkeleton compact={true} />}

      {error && !loading && (
        <div className="p-5 rounded-xl bg-[#151514] text-sm text-[#e98c8c]">
          Search failed: {error}
        </div>
      )}

      {!loading && data && data.sections.length === 0 && (
        <div className="py-12 text-sm text-[#94918b]">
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
        <div className="pt-1 flex justify-center">
          <button
            type="button"
            onClick={onLoadMore}
            disabled={loadingMore}
            className="pressable inline-flex items-center gap-2 px-5 py-2 rounded-full bg-white/[0.06] hover:bg-white/[0.11] text-xs font-medium text-[#d6d3ce] hover:text-[#f5f5f4] disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/60"
          >
            {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {loadingMore ? "Loading more…" : "Load more results"}
          </button>
        </div>
      )}
    </div>
  );
}

function FeedSkeleton({ compact = false }: { compact?: boolean }) {
  return (
    <div className="space-y-9 animate-pulse">
      {!compact && (
        <div className="space-y-3">
          <div className="h-5 w-32 rounded-md bg-white/[0.06]" />
          <div className="grid grid-rows-4 grid-flow-col auto-cols-[348px] gap-x-5 gap-y-2 overflow-hidden">
            {Array.from({ length: 12 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3 px-2 py-1.5">
                <div className="w-12 h-12 rounded-lg bg-white/[0.05] shrink-0" />
                <div className="space-y-1.5 flex-1">
                  <div className="h-3.5 w-40 rounded bg-white/[0.06]" />
                  <div className="h-3 w-28 rounded bg-white/[0.04]" />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-3.5">
        <div className="h-5 w-40 rounded-md bg-white/[0.06]" />
        <div className="flex gap-5 overflow-hidden">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="w-[172px] shrink-0 space-y-2.5">
              <div className="w-full aspect-square rounded-xl bg-white/[0.05]" />
              <div className="space-y-1.5">
                <div className="h-3.5 w-32 rounded bg-white/[0.05]" />
                <div className="h-3 w-20 rounded bg-white/[0.035]" />
              </div>
            </div>
          ))}
        </div>
      </div>

      {compact && (
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-14 rounded-lg bg-white/[0.04]" />
          ))}
        </div>
      )}
    </div>
  );
}
