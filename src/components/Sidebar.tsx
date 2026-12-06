import { useState } from "react";
import {
  Compass,
  Home,
  Search,
  Library,
  TrendingUp,
  Clock,
  ArrowDownCircle,
  Plus,
  Check,
  X,
  ListMusic,
  Info,
} from "lucide-react";
import type { AppRoute, LocalPlaylist } from "../types/music";
import type { DualDeckAudioEngine } from "../audio/AudioEngine";
import { VeluneMark } from "./CustomControls";
import { PixelCompanion } from "./PixelCompanion";

interface SidebarProps {
  route: AppRoute;
  playlists: LocalPlaylist[];
  likedCount: number;
  cachedCount: number;
  engine: DualDeckAudioEngine | null;
  isPlaying: boolean;
  trackTitle?: string | null;
  showPixelCompanion: boolean;
  onNavigate: (route: AppRoute) => void;
  onCreatePlaylist: (name: string) => Promise<void>;
  onOpenAbout: () => void;
}

export function Sidebar({
  route,
  playlists,
  likedCount,
  cachedCount,
  engine,
  isPlaying,
  trackTitle,
  showPixelCompanion,
  onNavigate,
  onCreatePlaylist,
  onOpenAbout,
}: SidebarProps) {
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");

  const submitPlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    await onCreatePlaylist(newName.trim());
    setNewName("");
    setCreating(false);
  };

  const navClass = (active: boolean) =>
    `pressable w-full flex items-center justify-between px-3.5 py-2.5 rounded-full text-[13.5px] font-medium border ${
      active
        ? "velune-specular bg-[var(--pill-bg)] border-[var(--pill-border)] text-[var(--accent)]"
        : "border-transparent text-[#a09d97] hover:text-[#f5f5f4] hover:bg-white/[0.045]"
    }`;

  return (
    <aside
      className="relative w-[228px] shrink-0 h-full flex flex-col bg-[#0a0a0a] border-r border-white/[0.055] select-none overflow-hidden"
      style={{
        backgroundImage:
          "linear-gradient(180deg, rgba(var(--accent-rgb), 0.065) 0%, rgba(10,10,10,0) 210px)",
      }}
    >
      {/* Authentic minimal Velune brand header */}
      <button
        type="button"
        onClick={() => onNavigate({ view: "home" })}
        className="px-5 pt-5 pb-5 flex items-center gap-2.5 text-left text-[#f5f5f4] hover:opacity-90 transition-opacity"
      >
        <div
          className="w-8 h-8 rounded-xl flex items-center justify-center velune-specular shrink-0"
          style={{
            background: "var(--pill-bg)",
            border: "1px solid var(--pill-border)",
          }}
        >
          <VeluneMark className="w-[18px] h-[18px] text-[var(--accent)]" />
        </div>
        <span className="font-display font-semibold text-[19px] tracking-[-0.025em]">
          Velune
        </span>
      </button>

      {/* Primary nav — directly echoes Velune's Home / Explore / Search */}
      <nav className="px-3 space-y-1">
        <button
          type="button"
          onClick={() => onNavigate({ view: "home" })}
          className={navClass(route.view === "home")}
        >
          <span className="flex items-center gap-3">
            <Home className="w-[17px] h-[17px]" strokeWidth={1.9} />
            Home
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate({ view: "explore" })}
          className={navClass(route.view === "explore")}
        >
          <span className="flex items-center gap-3">
            <Compass className="w-[17px] h-[17px]" strokeWidth={1.9} />
            Explore
          </span>
        </button>

        <button
          type="button"
          onClick={() =>
            onNavigate({
              view: "search",
              query: route.view === "search" ? route.query : "",
              filter: route.view === "search" ? route.filter : "all",
            })
          }
          className={navClass(route.view === "search")}
        >
          <span className="flex items-center gap-3">
            <Search className="w-[17px] h-[17px]" strokeWidth={1.9} />
            Search
          </span>
        </button>
      </nav>

      {/* Personal collection */}
      <div className="mt-5 px-3 space-y-1">
        <button
          type="button"
          onClick={() => onNavigate({ view: "library", tab: "liked" })}
          className={navClass(route.view === "library" && route.tab === "liked")}
        >
          <span className="flex items-center gap-3">
            <Library className="w-[17px] h-[17px]" strokeWidth={1.9} />
            Library
          </span>
          {likedCount > 0 && (
            <span className="font-num text-[11.5px] opacity-65">{likedCount}</span>
          )}
        </button>

        <button
          type="button"
          onClick={() => onNavigate({ view: "library", tab: "cache" })}
          className={navClass(route.view === "library" && route.tab === "cache")}
        >
          <span className="flex items-center gap-3">
            <ArrowDownCircle className="w-[17px] h-[17px]" strokeWidth={1.9} />
            Downloads
          </span>
          {cachedCount > 0 && (
            <span className="font-num text-[11.5px] opacity-65">{cachedCount}</span>
          )}
        </button>

        <button
          type="button"
          onClick={() => onNavigate({ view: "library", tab: "history" })}
          className={navClass(route.view === "library" && route.tab === "history")}
        >
          <span className="flex items-center gap-3">
            <TrendingUp className="w-[17px] h-[17px]" strokeWidth={1.9} />
            Stats
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate({ view: "library", tab: "playlists" })}
          className={navClass(route.view === "library" && route.tab === "playlists")}
        >
          <span className="flex items-center gap-3">
            <Clock className="w-[17px] h-[17px]" strokeWidth={1.9} />
            History
          </span>
        </button>
      </div>

      {/* Playlists divider & list */}
      <div className="mx-5 mt-5 mb-2 pt-4 border-t border-white/[0.06] flex items-center justify-between">
        <span className="text-[11.5px] font-medium tracking-[0.02em] text-[#66635e]">
          Playlists
        </span>
        <button
          type="button"
          onClick={() => setCreating((v) => !v)}
          className="pressable p-1 rounded-full text-[#a09d97] hover:text-[#f5f5f4] hover:bg-white/[0.08]"
          title="New playlist"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>

      {creating && (
        <form onSubmit={submitPlaylist} className="px-3 mb-2 flex items-center gap-1">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Name your playlist"
            autoFocus
            className="flex-1 min-w-0 px-3 py-1.5 text-xs rounded-full bg-[#191918] text-[#f5f5f4] placeholder-[#66635e] outline-none ring-1 ring-white/10 focus:ring-[var(--accent)]"
          />
          <button
            type="submit"
            className="pressable p-1.5 rounded-full bg-[var(--pill-bg)] text-[var(--accent)]"
            title="Create"
          >
            <Check className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setCreating(false);
              setNewName("");
            }}
            className="pressable p-1.5 rounded-full text-[#a09d97] hover:text-white"
            title="Cancel"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </form>
      )}

      <div className="flex-1 overflow-y-auto px-3 pb-4 space-y-1">
        {playlists.length === 0 ? (
          <p className="px-2.5 py-1.5 text-xs text-[#66635e]">No playlists yet</p>
        ) : (
          playlists.map((pl) => {
            const active = route.view === "local_playlist" && route.playlistId === pl.id;
            return (
              <button
                key={pl.id}
                type="button"
                onClick={() => onNavigate({ view: "local_playlist", playlistId: pl.id })}
                className={`pressable w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-[13px] border ${
                  active
                    ? "velune-specular bg-[var(--pill-bg)] border-[var(--pill-border)] text-[var(--accent)] font-medium"
                    : "border-transparent text-[#a09d97] hover:text-[#f5f5f4] hover:bg-white/[0.045]"
                }`}
              >
                {pl.coverThumbnail ? (
                  <img
                    src={pl.coverThumbnail}
                    alt={pl.name}
                    className="w-8 h-8 rounded-lg object-cover ring-1 ring-white/[0.08] shrink-0"
                  />
                ) : (
                  <div className="w-8 h-8 rounded-lg bg-white/[0.05] ring-1 ring-white/[0.07] flex items-center justify-center shrink-0">
                    <ListMusic className="w-3.5 h-3.5" />
                  </div>
                )}
                <span className="truncate flex-1 text-left">{pl.name}</span>
                <span className="font-num text-[11px] opacity-60">{pl.trackCount}</span>
              </button>
            );
          })
        )}
      </div>

      {/* Signature Desktop 2D Pixel Art Companion */}
      {showPixelCompanion && (
        <PixelCompanion engine={engine} isPlaying={isPlaying} trackTitle={trackTitle} />
      )}

      {/* Quiet pinned About & Credits footer */}
      <div className="px-3 py-3 border-t border-white/[0.055]">
        <button
          type="button"
          onClick={onOpenAbout}
          className="pressable w-full flex items-center justify-between px-3 py-2 rounded-xl text-[12px] text-[#7c7973] hover:text-[#f5f5f4] hover:bg-white/[0.045]"
        >
          <span className="flex items-center gap-2">
            <Info className="w-3.5 h-3.5" />
            About & Credits
          </span>
          <span className="font-mono-num text-[10px] opacity-60">GPL-3.0</span>
        </button>
      </div>
    </aside>
  );
}
