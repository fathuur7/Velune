import { useState, useEffect, useRef } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Search,
  X,
  SlidersHorizontal,
  User,
  ArrowUpCircle,
} from "lucide-react";
import { api, proxyImageUrl } from "../api/tauri";
import type {
  AccountProfile,
  BrowseItem,
  SearchSuggestionsData,
  Track,
  UpdateCheckResult,
} from "../types/music";

interface TopBarProps {
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  initialQuery: string;
  canGoBack: boolean;
  canGoForward: boolean;
  eqEnabled: boolean;
  studioOpen: boolean;
  account: AccountProfile | null;
  updateInfo: UpdateCheckResult | null;
  serverPort: number;
  serverToken: string;
  onBack: () => void;
  onForward: () => void;
  onSubmitSearch: (query: string) => void;
  onToggleStudio: () => void;
  onOpenAccount: () => void;
  onOpenUpdate: () => void;
  onDismissUpdate: () => void;
  onPlayTrack: (track: Track) => void;
  onOpenAlbum: (browseId: string) => void;
  onOpenArtist: (browseId: string) => void;
  onOpenPlaylist: (browseId: string) => void;
}

export function TopBar({
  searchInputRef,
  initialQuery,
  canGoBack,
  canGoForward,
  eqEnabled,
  studioOpen,
  account,
  updateInfo,
  serverPort,
  serverToken,
  onBack,
  onForward,
  onSubmitSearch,
  onToggleStudio,
  onOpenAccount,
  onOpenUpdate,
  onDismissUpdate,
  onPlayTrack,
  onOpenAlbum,
  onOpenArtist,
  onOpenPlaylist,
}: TopBarProps) {
  const [query, setQuery] = useState(initialQuery);
  const [focused, setFocused] = useState(false);
  const [suggestions, setSuggestions] = useState<SearchSuggestionsData | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setQuery(initialQuery);
  }, [initialQuery]);

  useEffect(() => {
    if (!focused || !query.trim()) {
      setSuggestions(null);
      return;
    }
    const timer = window.setTimeout(async () => {
      try {
        const res = await api.getSearchSuggestions(query.trim());
        setSuggestions(res);
      } catch {
        setSuggestions(null);
      }
    }, 200);
    return () => window.clearTimeout(timer);
  }, [query, focused]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setFocused(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setFocused(false);
    onSubmitSearch(query.trim());
  };

  const handleSuggestionItem = (item: BrowseItem) => {
    setFocused(false);
    if (item.kind === "song") onPlayTrack(item.track);
    else if (item.kind === "album") onOpenAlbum(item.browseId);
    else if (item.kind === "artist") onOpenArtist(item.browseId);
    else onOpenPlaylist(item.browseId);
  };

  const hasDropdown =
    focused &&
    suggestions &&
    (suggestions.queries.length > 0 || suggestions.items.length > 0);

  return (
    <header className="h-16 px-7 flex items-center justify-between gap-4 bg-gradient-to-b from-[#070707]/96 via-[#070707]/84 to-transparent shrink-0 z-30">
      {/* Quiet Back / Forward */}
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={onBack}
          disabled={!canGoBack}
          className="pressable w-8 h-8 rounded-full flex items-center justify-center text-[#a09d97] hover:text-[#f5f5f4] hover:bg-white/[0.07] disabled:opacity-25 disabled:pointer-events-none"
          title="Back"
        >
          <ChevronLeft className="w-[18px] h-[18px]" />
        </button>
        <button
          type="button"
          onClick={onForward}
          disabled={!canGoForward}
          className="pressable w-8 h-8 rounded-full flex items-center justify-center text-[#a09d97] hover:text-[#f5f5f4] hover:bg-white/[0.07] disabled:opacity-25 disabled:pointer-events-none"
          title="Forward"
        >
          <ChevronRight className="w-[18px] h-[18px]" />
        </button>
      </div>

      {/* Sleek translucent pill search bar */}
      <div className="relative flex-1 max-w-lg" ref={containerRef}>
        <form onSubmit={handleSubmit} className="relative flex items-center">
          <Search className="w-4 h-4 text-[#7c7973] absolute left-4 pointer-events-none" />
          <input
            ref={searchInputRef}
            type="text"
            value={query}
            onFocus={() => setFocused(true)}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search songs, artists, albums"
            className="velune-specular w-full pl-11 pr-14 py-2 rounded-full bg-[#141413]/95 hover:bg-[#191918] focus:bg-[#1c1c1b] text-[13.5px] text-[#f5f5f4] placeholder-[#7c7973] outline-none ring-1 ring-white/[0.08] focus:ring-[var(--pill-border)] transition-[background-color,box-shadow] duration-150"
          />
          {query ? (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setSuggestions(null);
                searchInputRef.current?.focus();
              }}
              className="absolute right-3 p-1 text-[#a09d97] hover:text-white"
              title="Clear"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          ) : (
            !focused && (
              <kbd className="pointer-events-none absolute right-3.5 px-1.5 py-0.5 rounded-md bg-white/[0.055] border border-white/[0.07] font-mono-num text-[10px] text-[#66635e]">
                Ctrl K
              </kbd>
            )
          )}
        </form>

        {hasDropdown && (
          <div className="popover-enter origin-top absolute left-0 right-0 top-12 rounded-2xl bg-[#161615] border border-white/[0.08] shadow-[0_24px_60px_rgba(0,0,0,0.75)] overflow-hidden z-50">
            {suggestions.queries.length > 0 && (
              <div className="py-1.5">
                {suggestions.queries.slice(0, 5).map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => {
                      setQuery(q);
                      setFocused(false);
                      onSubmitSearch(q);
                    }}
                    className="w-full px-4 py-2 flex items-center gap-3 text-[13.5px] text-left hover:bg-white/[0.06] text-[#f5f5f4]"
                  >
                    <Search className="w-3.5 h-3.5 text-[#63615c]" />
                    <span className="truncate">{q}</span>
                  </button>
                ))}
              </div>
            )}

            {suggestions.items.length > 0 && (
              <div className="border-t border-white/[0.06] py-1.5">
                {suggestions.items.slice(0, 4).map((item, idx) => {
                  const thumb = item.kind === "song" ? item.track.thumbnail : item.thumbnail;
                  const title =
                    item.kind === "song"
                      ? item.track.title
                      : item.kind === "artist"
                        ? item.name
                        : item.title;
                  return (
                    <button
                      key={`${item.kind}-${idx}`}
                      type="button"
                      onClick={() => handleSuggestionItem(item)}
                      className="w-full px-4 py-2 flex items-center gap-3 text-left hover:bg-white/[0.06]"
                    >
                      <img
                        src={thumb}
                        alt={title}
                        className={`w-9 h-9 object-cover bg-[#20201f] shrink-0 ${
                          item.kind === "artist" ? "rounded-full" : "rounded-lg"
                        }`}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-[13.5px] text-[#f5f5f4] truncate">{title}</div>
                        <div className="text-xs text-[#9b9994] capitalize">{item.kind}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Update Pill + Audio Studio + YouTube Music Account controls */}
      <div className="flex items-center gap-2">
        {updateInfo?.hasUpdate && (
          <div className="inline-flex items-center gap-1 pl-2.5 pr-1 py-1 rounded-full bg-[var(--pill-bg)] border border-[var(--pill-border)] text-[11.5px] font-medium text-[var(--accent)]">
            <button
              type="button"
              onClick={onOpenUpdate}
              className="inline-flex items-center gap-1.5 hover:underline"
              title={`Open Velune Desktop v${updateInfo.latestVersion} release page`}
            >
              <ArrowUpCircle className="w-3.5 h-3.5 shrink-0" />
              <span>v{updateInfo.latestVersion}</span>
            </button>
            <button
              type="button"
              onClick={onDismissUpdate}
              className="p-0.5 rounded-full hover:bg-white/10 text-[var(--accent)]/75 hover:text-[var(--accent)]"
              title="Dismiss update notice"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={onToggleStudio}
          className={`pressable relative w-9 h-9 rounded-full flex items-center justify-center ${
            studioOpen
              ? "bg-[var(--pill-bg)] text-[var(--accent)]"
              : "text-[#9b9994] hover:text-[#f5f5f4] hover:bg-white/[0.06]"
          }`}
          title="Equalizer & Audio Settings (E)"
        >
          <SlidersHorizontal className="w-[17px] h-[17px]" />
          {eqEnabled && (
            <span className="absolute top-2 right-2 w-1.5 h-1.5 rounded-full bg-[var(--accent)]" />
          )}
        </button>

        {account ? (
          <button
            type="button"
            onClick={onOpenAccount}
            className="pressable w-9 h-9 rounded-full overflow-hidden ring-1 ring-[var(--pill-border)] hover:ring-[var(--accent)] bg-[var(--pill-bg)] flex items-center justify-center shrink-0"
            title={`${account.name} — YouTube Music Account`}
          >
            {account.avatarUrl ? (
              <img
                src={proxyImageUrl(serverPort, serverToken, account.avatarUrl)}
                alt={account.name}
                className="w-full h-full object-cover"
              />
            ) : (
              <span className="text-xs font-display font-bold text-[var(--accent)]">
                {account.name.slice(0, 1).toUpperCase()}
              </span>
            )}
          </button>
        ) : (
          <button
            type="button"
            onClick={onOpenAccount}
            className="pressable inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/[0.055] hover:bg-white/[0.1] border border-white/[0.08] text-xs font-medium text-[#e7e5e4]"
            title="Sign in to YouTube Music"
          >
            <User className="w-3.5 h-3.5 text-[#a09d97]" />
            <span>Sign in</span>
          </button>
        )}
      </div>
    </header>
  );
}
