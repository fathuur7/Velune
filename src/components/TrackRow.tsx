import { memo, useState, useRef, useEffect } from "react";
import {
  Play,
  Download,
  CheckCircle2,
  MoreVertical,
  ListPlus,
  ListEnd,
  Plus,
  Trash2,
  Loader2,
} from "lucide-react";
import type { LocalPlaylist, Track } from "../types/music";
import { artistNames, formatDuration } from "../api/tauri";
import { EqualizerBars, HeartLikeButton } from "./CustomControls";

interface TrackRowProps {
  track: Track;
  index?: number;
  isCurrent: boolean;
  isPlaying: boolean;
  isLiked: boolean;
  isCached: boolean;
  isPinned: boolean;
  isDownloading?: boolean;
  localPlaylists: LocalPlaylist[];
  onPlay: (track: Track) => void;
  onToggleLike: (track: Track) => void;
  onDownload: (track: Track) => void;
  onPlayNext: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onAddToPlaylist: (playlistId: string, track: Track) => void;
  onOpenArtist?: (browseId: string) => void;
  onOpenAlbum?: (browseId: string) => void;
  onRemoveAction?: () => void;
  removeLabel?: string;
}

export const TrackRow = memo(function TrackRow({
  track,
  index,
  isCurrent,
  isPlaying,
  isLiked,
  isCached,
  isPinned,
  isDownloading = false,
  localPlaylists,
  onPlay,
  onToggleLike,
  onDownload,
  onPlayNext,
  onAddToQueue,
  onAddToPlaylist,
  onOpenArtist,
  onOpenAlbum,
  onRemoveAction,
  removeLabel = "Remove",
}: TrackRowProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [playlistMenuOpen, setPlaylistMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
        setPlaylistMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [menuOpen]);

  return (
    <div
      onDoubleClick={() => onPlay(track)}
      className={`track-row-item group relative flex items-center gap-3.5 px-2.5 py-2 rounded-xl transition-[background-color,box-shadow] duration-150 ${
        isCurrent
          ? "bg-[var(--pill-bg)] ring-1 ring-[var(--pill-border)]"
          : "hover:bg-white/[0.045]"
      }`}
    >
      {index !== undefined && (
        <div className="w-6 text-center shrink-0">
          {isCurrent && isPlaying ? (
            <div className="inline-flex justify-center group-hover:hidden">
              <EqualizerBars playing={true} className="h-3.5" />
            </div>
          ) : (
            <span className="font-num text-xs text-[#66635e] group-hover:hidden">
              {index + 1}
            </span>
          )}
          <button
            type="button"
            onClick={() => onPlay(track)}
            className="hidden group-hover:inline-flex items-center justify-center text-[#f5f5f4]"
            title="Play"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
          </button>
        </div>
      )}

      {/* Crisp rounded-lg cover */}
      <button
        type="button"
        onClick={() => onPlay(track)}
        className="pressable relative w-11 h-11 rounded-lg overflow-hidden shrink-0 bg-[#1a1a19] ring-1 ring-white/[0.07]"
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
          <div className="w-full h-full bg-white/[0.04]" />
        )}
        <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity duration-150">
          <Play className="w-4 h-4 text-white fill-white" />
        </div>
      </button>

      {/* Title & Artist */}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            onClick={() => onPlay(track)}
            className={`truncate text-[14px] font-medium text-left hover:underline ${
              isCurrent ? "text-[var(--accent)]" : "text-[#f5f5f4]"
            }`}
          >
            {track.title}
          </button>
          {track.isExplicit && (
            <span className="px-1 text-[9.5px] font-semibold rounded bg-white/10 text-[#9b9994] shrink-0">
              E
            </span>
          )}
          {isPinned && (
            <CheckCircle2
              className="w-3.5 h-3.5 text-[#8cc49e] shrink-0"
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

        <div className="flex items-center gap-1 text-[12.5px] text-[#9b9994] truncate mt-0.5">
          {track.artists.length > 0 ? (
            track.artists.map((ar, idx) => (
              <span key={`${ar.name}-${idx}`} className="inline-flex items-center">
                {idx > 0 && <span className="mr-1">,</span>}
                {ar.browseId && onOpenArtist ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenArtist(ar.browseId!);
                    }}
                    className="hover:text-[#f5f5f4] hover:underline truncate"
                  >
                    {ar.name}
                  </button>
                ) : (
                  <span>{ar.name}</span>
                )}
              </span>
            ))
          ) : (
            <span>{artistNames(track)}</span>
          )}
        </div>
      </div>

      {/* Album on wide displays */}
      {track.album && (
        <div className="hidden xl:block w-48 truncate text-[12.5px] text-[#63615c]">
          {track.album.browseId && onOpenAlbum ? (
            <button
              type="button"
              onClick={() => onOpenAlbum(track.album!.browseId!)}
              className="hover:text-[#f5f5f4] hover:underline truncate max-w-full"
            >
              {track.album.name}
            </button>
          ) : (
            <span className="truncate">{track.album.name}</span>
          )}
        </div>
      )}

      {/* Actions */}
      <div className="flex items-center gap-0.5 shrink-0">
        <HeartLikeButton
          isLiked={isLiked}
          onClick={() => onToggleLike(track)}
          paddingClass="p-1.5"
          likedColorClass="text-[#e98c8c]"
          unlikedColorClass="text-[#9b9994] opacity-0 group-hover:opacity-100 hover:text-[#f5f5f4]"
        />

        <button
          type="button"
          onClick={() => onDownload(track)}
          disabled={isDownloading || isPinned}
          className={`pressable p-1.5 rounded-full ${
            isPinned
              ? "hidden"
              : "text-[#9b9994] opacity-0 group-hover:opacity-100 hover:text-[#f5f5f4]"
          }`}
          title="Download offline"
        >
          {isDownloading ? (
            <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" />
          ) : (
            <Download className="w-4 h-4" />
          )}
        </button>

        <span className="w-10 text-right font-num text-xs text-[#63615c]">
          {formatDuration(track.durationSeconds)}
        </span>

        {/* Origin-aware overflow menu */}
        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => {
              setMenuOpen((v) => !v);
              setPlaylistMenuOpen(false);
            }}
            className="pressable p-1.5 rounded-full text-[#63615c] hover:text-[#f5f5f4] hover:bg-white/[0.06]"
            title="More"
          >
            <MoreVertical className="w-4 h-4" />
          </button>

          {menuOpen && (
            <div className="popover-enter origin-top-right absolute right-0 top-9 z-40 w-48 rounded-2xl bg-[#1b1b1a] border border-white/[0.08] shadow-[0_18px_48px_rgba(0,0,0,0.75)] py-1.5 text-[12.5px]">
              <button
                type="button"
                onClick={() => {
                  onPlayNext(track);
                  setMenuOpen(false);
                }}
                className="w-full px-3.5 py-2 flex items-center gap-2.5 text-left hover:bg-white/[0.07] text-[#f5f5f4]"
              >
                <ListPlus className="w-4 h-4 text-[#9b9994]" />
                Play next
              </button>
              <button
                type="button"
                onClick={() => {
                  onAddToQueue(track);
                  setMenuOpen(false);
                }}
                className="w-full px-3.5 py-2 flex items-center gap-2.5 text-left hover:bg-white/[0.07] text-[#f5f5f4]"
              >
                <ListEnd className="w-4 h-4 text-[#9b9994]" />
                Add to queue
              </button>

              <div className="border-t border-white/[0.06] my-1" />

              <button
                type="button"
                onClick={() => setPlaylistMenuOpen((v) => !v)}
                className="w-full px-3.5 py-2 flex items-center justify-between text-left hover:bg-white/[0.07] text-[#f5f5f4]"
              >
                <span className="flex items-center gap-2.5">
                  <Plus className="w-4 h-4 text-[#9b9994]" />
                  Add to playlist
                </span>
                <span className="text-[#63615c]">{playlistMenuOpen ? "▾" : "▸"}</span>
              </button>

              {playlistMenuOpen && (
                <div className="max-h-36 overflow-y-auto bg-black/25 py-1">
                  {localPlaylists.length === 0 ? (
                    <div className="px-4 py-1.5 text-[#63615c]">No playlists</div>
                  ) : (
                    localPlaylists.map((pl) => (
                      <button
                        key={pl.id}
                        type="button"
                        onClick={() => {
                          onAddToPlaylist(pl.id, track);
                          setMenuOpen(false);
                          setPlaylistMenuOpen(false);
                        }}
                        className="w-full px-5 py-1.5 text-left truncate hover:bg-white/[0.07] text-[#f5f5f4]"
                      >
                        {pl.name}
                      </button>
                    ))
                  )}
                </div>
              )}

              {onRemoveAction && (
                <>
                  <div className="border-t border-white/[0.06] my-1" />
                  <button
                    type="button"
                    onClick={() => {
                      onRemoveAction();
                      setMenuOpen(false);
                    }}
                    className="w-full px-3.5 py-2 flex items-center gap-2.5 text-left hover:bg-white/[0.07] text-[#e98c8c]"
                  >
                    <Trash2 className="w-4 h-4" />
                    {removeLabel}
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
});
