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
  Settings,
  Users,
} from "lucide-react";
import type { AppRoute, LocalPlaylist } from "../types/music";
import { VeluneMark } from "./CustomControls";

interface SidebarProps {
  route: AppRoute;
  playlists: LocalPlaylist[];
  likedCount: number;
  cachedCount: number;
  friendsLiveCount?: number;
  settingsOpen?: boolean;
  onNavigate: (route: AppRoute) => void;
  onCreatePlaylist: (name: string) => Promise<void>;
  onOpenSettings: () => void;
  onOpenAbout: () => void;
}

export function Sidebar({
  route,
  playlists,
  likedCount,
  cachedCount,
  friendsLiveCount = 0,
  settingsOpen = false,
  onNavigate,
  onCreatePlaylist,
  onOpenSettings,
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
    `pressable relative w-full h-9 flex items-center justify-between px-3 rounded-lg text-[13.5px] font-medium ${
      active
        ? "bg-[rgba(var(--accent-rgb),0.11)] text-[#f5f5f4]"
        : "text-[#9a9790] hover:text-[#f5f5f4] hover:bg-white/[0.04]"
    }`;

  const activeBar = (
    <span
      className="absolute left-0 top-1/2 -translate-y-1/2 w-[2.5px] h-4 rounded-r-full bg-[var(--accent)]"
      aria-hidden="true"
    />
  );

  return (
    <aside
      className="relative w-[228px] shrink-0 h-full flex flex-col bg-[#0a0a0a] border-r border-white/[0.05] select-none overflow-hidden"
      style={{
        backgroundImage:
          "linear-gradient(180deg, rgba(var(--accent-rgb), 0.045) 0%, rgba(10,10,10,0) 190px)",
      }}
    >
      {/* Minimal Velune brand header */}
      <button
        type="button"
        onClick={() => onNavigate({ view: "home" })}
        className="px-4 pt-4 pb-3.5 flex items-center gap-2.5 text-left text-[#f5f5f4] hover:opacity-90 transition-opacity"
      >
        <div className="w-7 h-7 rounded-lg bg-[rgba(var(--accent-rgb),0.13)] flex items-center justify-center shrink-0">
          <VeluneMark className="w-[16px] h-[16px] text-[var(--accent)]" />
        </div>
        <span className="font-display font-semibold text-[18px] tracking-[-0.025em]">
          Velune
        </span>
      </button>

      {/* Primary navigation */}
      <nav aria-label="Primary" className="px-2.5 space-y-0.5">
        <button
          type="button"
          onClick={() => onNavigate({ view: "home" })}
          aria-current={route.view === "home" ? "page" : undefined}
          className={navClass(route.view === "home")}
        >
          {route.view === "home" && activeBar}
          <span className="flex items-center gap-3">
            <Home
              className={`w-[16.5px] h-[16.5px] ${
                route.view === "home" ? "text-[var(--accent)]" : ""
              }`}
              strokeWidth={1.85}
            />
            Home
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate({ view: "explore" })}
          aria-current={route.view === "explore" ? "page" : undefined}
          className={navClass(route.view === "explore")}
        >
          {route.view === "explore" && activeBar}
          <span className="flex items-center gap-3">
            <Compass
              className={`w-[16.5px] h-[16.5px] ${
                route.view === "explore" ? "text-[var(--accent)]" : ""
              }`}
              strokeWidth={1.85}
            />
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
          aria-current={route.view === "search" ? "page" : undefined}
          className={navClass(route.view === "search")}
        >
          {route.view === "search" && activeBar}
          <span className="flex items-center gap-3">
            <Search
              className={`w-[16.5px] h-[16.5px] ${
                route.view === "search" ? "text-[var(--accent)]" : ""
              }`}
              strokeWidth={1.85}
            />
            Search
          </span>
        </button>
      </nav>

      {/* Personal collection */}
      <div className="mt-5 px-2.5">
        <div className="px-3 mb-1.5 text-[11px] font-medium tracking-[0.02em] text-[#63605b]">
          Your music
        </div>
        <nav aria-label="Library" className="space-y-0.5">
          <button
            type="button"
            onClick={() => onNavigate({ view: "library", tab: "liked" })}
            aria-current={route.view === "library" && route.tab === "liked" ? "page" : undefined}
            className={navClass(route.view === "library" && route.tab === "liked")}
          >
            {route.view === "library" && route.tab === "liked" && activeBar}
            <span className="flex items-center gap-3">
              <Library
                className={`w-[16.5px] h-[16.5px] ${
                  route.view === "library" && route.tab === "liked" ? "text-[var(--accent)]" : ""
                }`}
                strokeWidth={1.85}
              />
              Library
            </span>
            {likedCount > 0 && (
              <span className="font-num text-[11px] text-[#75726c]">{likedCount}</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => onNavigate({ view: "library", tab: "cache" })}
            aria-current={route.view === "library" && route.tab === "cache" ? "page" : undefined}
            className={navClass(route.view === "library" && route.tab === "cache")}
          >
            {route.view === "library" && route.tab === "cache" && activeBar}
            <span className="flex items-center gap-3">
              <ArrowDownCircle
                className={`w-[16.5px] h-[16.5px] ${
                  route.view === "library" && route.tab === "cache" ? "text-[var(--accent)]" : ""
                }`}
                strokeWidth={1.85}
              />
              Downloads
            </span>
            {cachedCount > 0 && (
              <span className="font-num text-[11px] text-[#75726c]">{cachedCount}</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => onNavigate({ view: "library", tab: "history" })}
            aria-current={route.view === "library" && route.tab === "history" ? "page" : undefined}
            className={navClass(route.view === "library" && route.tab === "history")}
          >
            {route.view === "library" && route.tab === "history" && activeBar}
            <span className="flex items-center gap-3">
              <TrendingUp
                className={`w-[16.5px] h-[16.5px] ${
                  route.view === "library" && route.tab === "history" ? "text-[var(--accent)]" : ""
                }`}
                strokeWidth={1.85}
              />
              Stats
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate({ view: "library", tab: "playlists" })}
            aria-current={
              route.view === "library" && route.tab === "playlists" ? "page" : undefined
            }
            className={navClass(route.view === "library" && route.tab === "playlists")}
          >
            {route.view === "library" && route.tab === "playlists" && activeBar}
            <span className="flex items-center gap-3">
              <Clock
                className={`w-[16.5px] h-[16.5px] ${
                  route.view === "library" && route.tab === "playlists"
                    ? "text-[var(--accent)]"
                    : ""
                }`}
                strokeWidth={1.85}
              />
              History
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate({ view: "friends" })}
            aria-current={route.view === "friends" ? "page" : undefined}
            className={navClass(route.view === "friends")}
          >
            {route.view === "friends" && activeBar}
            <span className="flex items-center gap-3">
              <Users
                className={`w-[16.5px] h-[16.5px] ${
                  route.view === "friends" ? "text-[var(--accent)]" : ""
                }`}
                strokeWidth={1.85}
              />
              Friends
            </span>
            {friendsLiveCount > 0 && (
              <span className="inline-flex items-center gap-1 font-num text-[11px] text-emerald-400">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                {friendsLiveCount}
              </span>
            )}
          </button>
        </nav>
      </div>

      {/* Playlists divider & list */}
      <div className="mx-3.5 mt-4 mb-1.5 pt-3.5 border-t border-white/[0.05] flex items-center justify-between">
        <span className="px-2 text-[11px] font-medium tracking-[0.02em] text-[#63605b]">
          Playlists
        </span>
        <button
          type="button"
          onClick={() => setCreating((v) => !v)}
          aria-label="New playlist"
          className="pressable w-6 h-6 rounded-md flex items-center justify-center text-[#8f8c85] hover:text-[#f5f5f4] hover:bg-white/[0.06]"
          title="New playlist"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>

      {creating && (
        <form onSubmit={submitPlaylist} className="px-2.5 mb-2 flex items-center gap-1">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Name your playlist"
            autoFocus
            className="flex-1 min-w-0 px-2.5 py-1.5 text-xs rounded-lg bg-[#161614] text-[#f5f5f4] placeholder-[#6c6963] outline-none focus:ring-1 focus:ring-[rgba(var(--accent-rgb),0.45)]"
          />
          <button
            type="submit"
            aria-label="Create playlist"
            className="pressable w-7 h-7 rounded-lg flex items-center justify-center bg-[var(--pill-bg)] text-[var(--accent)]"
            title="Create"
          >
            <Check className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label="Cancel"
            onClick={() => {
              setCreating(false);
              setNewName("");
            }}
            className="pressable w-7 h-7 rounded-lg flex items-center justify-center text-[#9a9790] hover:text-white hover:bg-white/[0.06]"
            title="Cancel"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </form>
      )}

      <div className="flex-1 min-h-0 overflow-y-auto px-2.5 pb-3 space-y-0.5">
        {playlists.length === 0 ? (
          <p className="px-3 py-1.5 text-xs text-[#63605b]">No playlists yet</p>
        ) : (
          playlists.map((pl) => {
            const active = route.view === "local_playlist" && route.playlistId === pl.id;
            return (
              <button
                key={pl.id}
                type="button"
                onClick={() => onNavigate({ view: "local_playlist", playlistId: pl.id })}
                aria-current={active ? "page" : undefined}
                className={`pressable relative w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] ${
                  active
                    ? "bg-[rgba(var(--accent-rgb),0.11)] text-[#f5f5f4] font-medium"
                    : "text-[#9a9790] hover:text-[#f5f5f4] hover:bg-white/[0.04]"
                }`}
              >
                {active && activeBar}
                {pl.coverThumbnail ? (
                  <img
                    src={pl.coverThumbnail}
                    alt={pl.name}
                    className="w-7 h-7 rounded-md object-cover bg-[#181816] shrink-0"
                  />
                ) : (
                  <div className="w-7 h-7 rounded-md bg-white/[0.045] flex items-center justify-center shrink-0">
                    <ListMusic
                      className={`w-3.5 h-3.5 ${active ? "text-[var(--accent)]" : "text-[#7c7973]"}`}
                    />
                  </div>
                )}
                <span className="truncate flex-1 text-left">{pl.name}</span>
                <span className="font-num text-[11px] text-[#6c6963]">{pl.trackCount}</span>
              </button>
            );
          })
        )}
      </div>

      {/* Quiet pinned Settings & About footer */}
      <div className="px-2.5 py-2.5 border-t border-white/[0.05] space-y-0.5">
        <button
          type="button"
          onClick={onOpenSettings}
          className={`pressable w-full flex items-center justify-between px-3 py-1.5 rounded-lg text-[12.5px] ${
            settingsOpen
              ? "bg-[rgba(var(--accent-rgb),0.11)] text-[#f5f5f4] font-medium"
              : "text-[#8e8b85] hover:text-[#f5f5f4] hover:bg-white/[0.04]"
          }`}
          title="Settings (Ctrl+,)"
        >
          <span className="flex items-center gap-2.5">
            <Settings
              className={`w-3.5 h-3.5 ${settingsOpen ? "text-[var(--accent)]" : ""}`}
              strokeWidth={1.85}
            />
            Settings
          </span>
          <span className="font-mono-num text-[10px] text-[#5e5b56]">Ctrl ,</span>
        </button>

        <button
          type="button"
          onClick={onOpenAbout}
          className="pressable w-full flex items-center justify-between px-3 py-1.5 rounded-lg text-[12px] text-[#75726c] hover:text-[#f5f5f4] hover:bg-white/[0.04]"
        >
          <span className="flex items-center gap-2.5">
            <Info className="w-3.5 h-3.5" strokeWidth={1.85} />
            About & Credits
          </span>
          <span className="font-mono-num text-[10px] text-[#5e5b56]">GPL-3.0</span>
        </button>
      </div>
    </aside>
  );
}
