import { memo } from "react";
import { Play } from "lucide-react";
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

export const MediaCard = memo(function MediaCard({
  item,
  variant = "default",
  onPlayTrack,
  onOpenAlbum,
  onOpenArtist,
  onOpenPlaylist,
}: MediaCardProps) {
  const isArtist = item.kind === "artist";

  const title =
    item.kind === "song"
      ? item.track.title
      : item.kind === "artist"
        ? item.name
        : item.title;

  const subtitle =
    item.kind === "song"
      ? artistNames(item.track)
      : item.kind === "playlist"
        ? item.author
        : item.subtitle;

  const thumbnail = item.kind === "song" ? item.track.thumbnail : item.thumbnail;

  const handleClick = () => {
    if (item.kind === "song") onPlayTrack(item.track);
    else if (item.kind === "album") onOpenAlbum(item.browseId);
    else if (item.kind === "artist") onOpenArtist(item.browseId);
    else onOpenPlaylist(item.browseId);
  };

  // Velune tall editorial poster card with architectural double-bezel housing
  if (variant === "hero" && !isArtist) {
    return (
      <button
        type="button"
        onClick={handleClick}
        className="pressable group relative w-[232px] h-[278px] shrink-0 p-[4px] rounded-[28px] bg-white/[0.045] border border-white/[0.08] hover:border-white/[0.16] text-left shadow-[0_18px_40px_rgba(0,0,0,0.48)] hover:-translate-y-1 hover:shadow-[0_24px_48px_rgba(0,0,0,0.62)] transition-[transform,border-color,box-shadow] duration-300"
        style={{ transitionTimingFunction: "var(--ease-out)" }}
      >
        <div className="relative w-full h-full rounded-[24px] overflow-hidden bg-[#151514]">
          {thumbnail && (
            <img
              src={thumbnail}
              alt={title}
              loading="lazy"
              decoding="async"
              className="w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.05]"
            />
          )}

          {/* Deep multi-stop scrim keeps typography crisp over busy album graphics */}
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                "linear-gradient(180deg, rgba(0,0,0,0.06) 0%, rgba(0,0,0,0.16) 44%, rgba(0,0,0,0.82) 82%, rgba(0,0,0,0.95) 100%)",
            }}
          />

          {/* Subtle top specular rim */}
          <div
            className="absolute inset-0 rounded-[24px] pointer-events-none"
            style={{ boxShadow: "inset 0 1px 0 rgba(255,255,255,0.14)" }}
          />

          {/* Hover play pill */}
          <div
            className="absolute right-3.5 bottom-3.5 w-11 h-11 rounded-full bg-[#f5f5f4] text-[#0b0b0b] shadow-[0_10px_24px_rgba(0,0,0,0.55)] flex items-center justify-center opacity-0 translate-y-2 scale-95 group-hover:opacity-100 group-hover:translate-y-0 group-hover:scale-100 transition-[opacity,transform] duration-200"
            style={{ transitionTimingFunction: "var(--ease-out)" }}
          >
            <Play className="w-4 h-4 fill-current ml-0.5" />
          </div>

          <div className="absolute inset-x-4 bottom-4 pr-12">
            <div className="font-display font-semibold text-[16px] leading-[1.22] tracking-[-0.015em] text-white line-clamp-2 drop-shadow-[0_1px_8px_rgba(0,0,0,0.6)]">
              {title}
            </div>
            <div className="text-[12px] text-white/72 truncate mt-1">
              {subtitle || item.kind}
            </div>
          </div>
        </div>
      </button>
    );
  }

  // Artwork-first tactile card with subtle hover elevation — zero heavy box frame
  return (
    <button
      type="button"
      onClick={handleClick}
      className="pressable group w-[170px] shrink-0 text-left focus:outline-none"
    >
      <div
        className={`relative w-full aspect-square overflow-hidden bg-[#151514] mb-2.5 ring-1 ring-white/[0.07] group-hover:ring-white/[0.17] shadow-[0_10px_24px_rgba(0,0,0,0.34)] group-hover:shadow-[0_18px_36px_rgba(0,0,0,0.56)] group-hover:-translate-y-1 transition-[transform,box-shadow] duration-300 ${
          isArtist ? "rounded-full" : "rounded-2xl"
        }`}
        style={{ transitionTimingFunction: "var(--ease-out)" }}
      >
        {thumbnail ? (
          <img
            src={thumbnail}
            alt={title}
            loading="lazy"
            decoding="async"
            className="w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.05]"
          />
        ) : (
          <div className="w-full h-full bg-[#1a1a19]" />
        )}

        <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-200" />

        <div
          className="absolute right-2.5 bottom-2.5 w-10 h-10 rounded-full bg-[#f5f5f4] text-[#0b0b0b] shadow-[0_10px_22px_rgba(0,0,0,0.55)] flex items-center justify-center opacity-0 translate-y-1.5 scale-95 group-hover:opacity-100 group-hover:translate-y-0 group-hover:scale-100 transition-[opacity,transform] duration-200"
          style={{ transitionTimingFunction: "var(--ease-out)" }}
        >
          <Play className="w-4 h-4 fill-current ml-0.5" />
        </div>
      </div>

      <div
        className={`truncate text-[13.5px] font-medium text-[#f5f5f4] group-hover:text-white transition-colors ${
          isArtist ? "text-center" : ""
        }`}
      >
        {title}
      </div>
      <div
        className={`truncate text-[12px] text-[#9b9994] mt-0.5 ${
          isArtist ? "text-center" : ""
        }`}
      >
        {subtitle || item.kind}
      </div>
    </button>
  );
});
