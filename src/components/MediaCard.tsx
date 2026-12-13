import { memo } from "react";
import { Disc3, ListMusic, Play, User } from "lucide-react";
import type { BrowseItem, Track } from "../types/music";
import { artistNames } from "../api/tauri";

interface MediaCardProps {
  item: BrowseItem;
  variant?: "default" | "hero";
  onPlayTrack: (track: Track) => void;
  onOpenAlbum: (browseId: string) => void;
  onOpenArtist: (browseId: string) => void;
  onOpenPlaylist: (browseId: string) => void;
}

function formatCardSubtitle(item: BrowseItem): string {
  if (item.kind === "song") {
    return artistNames(item.track);
  }
  if (item.kind === "playlist") {
    return item.author || "Playlist";
  }
  if (item.kind === "artist") {
    return item.subtitle || "Artist";
  }
  const base = item.subtitle.trim();
  if (item.year && base && !base.includes(item.year)) {
    return `${base} · ${item.year}`;
  }
  return base || item.year || "Album";
}

function FallbackArt({ kind }: { kind: BrowseItem["kind"] }) {
  return (
    <div className="w-full h-full bg-[#191918] flex items-center justify-center text-[#52504c]">
      {kind === "artist" ? (
        <User className="w-10 h-10" strokeWidth={1.5} />
      ) : kind === "playlist" ? (
        <ListMusic className="w-9 h-9" strokeWidth={1.5} />
      ) : (
        <Disc3 className="w-9 h-9" strokeWidth={1.5} />
      )}
    </div>
  );
}

export const MediaCard = memo(function MediaCard({
  item,
  variant = "default",
  onPlayTrack,
  onOpenAlbum,
  onOpenArtist,
  onOpenPlaylist,
}: MediaCardProps) {
  const isArtist = item.kind === "artist";
  const isExplicit =
    (item.kind === "album" && item.isExplicit) ||
    (item.kind === "song" && item.track.isExplicit);

  const title =
    item.kind === "song"
      ? item.track.title
      : item.kind === "artist"
        ? item.name
        : item.title;

  const subtitle = formatCardSubtitle(item);
  const thumbnail = item.kind === "song" ? item.track.thumbnail : item.thumbnail;

  const handleClick = () => {
    if (item.kind === "song") onPlayTrack(item.track);
    else if (item.kind === "album") onOpenAlbum(item.browseId);
    else if (item.kind === "artist") onOpenArtist(item.browseId);
    else onOpenPlaylist(item.browseId);
  };

  // Editorial featured card — clean borderless housing with soft hover lift
  if (variant === "hero" && !isArtist) {
    return (
      <button
        type="button"
        onClick={handleClick}
        className="pressable group relative w-[228px] h-[264px] pt-1 shrink-0 text-left rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/60"
      >
        <div
          className="relative w-full h-full rounded-2xl overflow-hidden bg-[#171716] shadow-[0_10px_28px_rgba(0,0,0,0.4)] group-hover:shadow-[0_18px_40px_rgba(0,0,0,0.56)] group-hover:-translate-y-0.5 transition-[transform,box-shadow] duration-300"
          style={{ transitionTimingFunction: "var(--ease-out)" }}
        >
          {thumbnail ? (
            <img
              src={thumbnail}
              alt={title}
              loading="lazy"
              decoding="async"
              className="w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.035]"
            />
          ) : (
            <FallbackArt kind={item.kind} />
          )}

          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                "linear-gradient(180deg, rgba(10,10,9,0.03) 0%, rgba(10,10,9,0.14) 46%, rgba(10,10,9,0.82) 84%, rgba(10,10,9,0.94) 100%)",
            }}
          />

          <div
            className="absolute right-3 bottom-3 w-10 h-10 rounded-full bg-[#f5f5f4] text-[#0b0b0a] shadow-[0_8px_22px_rgba(0,0,0,0.52)] flex items-center justify-center opacity-0 translate-y-1.5 scale-95 group-hover:opacity-100 group-hover:translate-y-0 group-hover:scale-100 group-focus-visible:opacity-100 group-focus-visible:translate-y-0 group-focus-visible:scale-100 transition-[opacity,transform] duration-200 pointer-events-none"
            style={{ transitionTimingFunction: "var(--ease-out)" }}
            aria-hidden="true"
          >
            <Play className="w-4 h-4 fill-current ml-0.5" />
          </div>

          <div className="absolute inset-x-3.5 bottom-3.5 pr-11 text-left">
            <div className="font-display font-semibold text-[15.5px] leading-[1.24] tracking-[-0.015em] text-[#fafaf9] line-clamp-2">
              {title}
            </div>
            <div className="font-num text-[12px] text-white/70 truncate mt-1">
              {subtitle}
            </div>
          </div>
        </div>
      </button>
    );
  }

  // Borderless artwork-first desktop card: crisp rounded-xl (rounded-full for artists)
  return (
    <button
      type="button"
      onClick={handleClick}
      className="pressable group w-[172px] pt-1 shrink-0 text-left rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/60"
    >
      <div
        className="relative w-full aspect-square mb-2.5 transition-transform duration-300 group-hover:-translate-y-0.5"
        style={{ transitionTimingFunction: "var(--ease-out)" }}
      >
        <div
          className={`relative w-full h-full overflow-hidden bg-[#171716] shadow-[0_8px_22px_rgba(0,0,0,0.34)] group-hover:shadow-[0_16px_32px_rgba(0,0,0,0.52)] transition-shadow duration-300 ${
            isArtist ? "rounded-full" : "rounded-xl"
          }`}
        >
          {thumbnail ? (
            <img
              src={thumbnail}
              alt={title}
              loading="lazy"
              decoding="async"
              className="w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.035]"
            />
          ) : (
            <FallbackArt kind={item.kind} />
          )}

          <div
            className="absolute inset-0 bg-gradient-to-t from-black/45 via-black/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-200 pointer-events-none"
            aria-hidden="true"
          />
        </div>

        {/* Bottom-right floating play pill — anchored outside overflow-hidden so artist circles never clip it */}
        <div
          className={`absolute w-10 h-10 rounded-full bg-[#f5f5f4] text-[#0b0b0a] shadow-[0_8px_22px_rgba(0,0,0,0.52)] flex items-center justify-center opacity-0 translate-y-1.5 scale-95 group-hover:opacity-100 group-hover:translate-y-0 group-hover:scale-100 group-focus-visible:opacity-100 group-focus-visible:translate-y-0 group-focus-visible:scale-100 transition-[opacity,transform] duration-200 pointer-events-none ${
            isArtist ? "right-1.5 bottom-1.5" : "right-2.5 bottom-2.5"
          }`}
          style={{ transitionTimingFunction: "var(--ease-out)" }}
          aria-hidden="true"
        >
          <Play className="w-4 h-4 fill-current ml-0.5" />
        </div>
      </div>

      <div className="space-y-0.5 px-0.5 text-left">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-[13.5px] font-medium leading-[1.35] text-[#f5f5f4] group-hover:text-white truncate transition-colors duration-150">
            {title}
          </span>
          {isExplicit && (
            <span
              className="px-1 py-[1px] text-[9px] font-semibold leading-none rounded bg-white/[0.09] text-[#a09d97] shrink-0"
              aria-label="Explicit"
            >
              E
            </span>
          )}
        </div>
        <div className="font-num text-[12px] leading-[1.35] text-[#94918b] truncate">
          {subtitle}
        </div>
      </div>
    </button>
  );
});
