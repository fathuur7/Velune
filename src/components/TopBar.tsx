import { useState, useEffect, useRef } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Search,
  X,
  SlidersHorizontal,
  Settings,
  User,
  ArrowUpCircle,
  Loader2,
} from "lucide-react";
import { api, proxyImageUrl } from "../api/tauri";
import type {
  AccountProfile,
  BrowseItem,
  SearchSuggestionsData,
  Track,
  UpdateCheckResult,
  UpdateProgressEvent,
} from "../types/music";

interface TopBarProps {
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  initialQuery: string;
  canGoBack: boolean;
  canGoForward: boolean;
  eqEnabled: boolean;
  studioOpen: boolean;
  settingsOpen?: boolean;
  account: AccountProfile | null;
  updateInfo: UpdateCheckResult | null;
  updateProgress: UpdateProgressEvent | null;
  installingUpdate: boolean;
  serverPort: number;
  serverToken: string;
  onBack: () => void;
  onForward: () => void;
  onSubmitSearch: (query: string) => void;
  onToggleStudio: () => void;
  onOpenSettings: () => void;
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
  settingsOpen = false,
  account,
  updateInfo,
  updateProgress,
  installingUpdate,
  serverPort,
  serverToken,
  onBack,
  onForward,
  onSubmitSearch,
  onToggleStudio,
  onOpenSettings,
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
    <header className="relative h-[58px] px-7 flex items-center justify-between gap-4 shrink-0 z-30">
      {/* Quiet Back / Forward */}
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={onBack}
          disabled={!canGoBack}
          aria-label="Go back"
          className="pressable w-8 h-8 rounded-lg flex items-center justify-center text-[#9a9790] hover:text-[#f5f5f4] hover:bg-white/[0.06] disabled:opacity-25 disabled:pointer-events-none"
          title="Back"
        >
          <ChevronLeft className="w-[18px] h-[18px]" />
        </button>
        <button
          type="button"
          onClick={onForward}
          disabled={!canGoForward}
          aria-label="Go forward"
          className="pressable w-8 h-8 rounded-lg flex items-center justify-center text-[#9a9790] hover:text-[#f5f5f4] hover:bg-white/[0.06] disabled:opacity-25 disabled:pointer-events-none"
          title="Forward"
        >
          <ChevronRight className="w-[18px] h-[18px]" />
        </button>
      </div>

      {/* Calm tonal desktop search field */}
      <div className="relative flex-1 max-w-lg" ref={containerRef}>
        <form onSubmit={handleSubmit} className="relative flex items-center">
          <Search className="w-4 h-4 text-[#75726c] absolute left-3.5 pointer-events-none" />
          <input
            ref={searchInputRef}
            type="text"
            value={query}
            onFocus={() => setFocused(true)}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search songs, artists, albums"
            aria-label="Search songs, artists, albums"
            className="w-full h-9 pl-10 pr-14 rounded-xl bg-[#161614]/95 hover:bg-[#1a1a18] focus:bg-[#1d1d1b] text-[13.5px] text-[#f5f5f4] placeholder-[#75726c] outline-none focus:ring-1 focus:ring-[rgba(var(--accent-rgb),0.36)] transition-[background-color,box-shadow] duration-150"
          />
          {query ? (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setSuggestions(null);
                searchInputRef.current?.focus();
              }}
              aria-label="Clear search"
              className="absolute right-2.5 p-1 rounded-md text-[#9a9790] hover:text-white hover:bg-white/[0.06]"
              title="Clear"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          ) : (
            !focused && (
              <kbd className="pointer-events-none absolute right-2.5 px-1.5 py-0.5 rounded-md bg-white/[0.05] font-mono-num text-[10px] text-[#726f69]">
                Ctrl K
              </kbd>
            )
          )}
        </form>

        {hasDropdown && (
          <div className="popover-enter origin-top absolute left-0 right-0 top-11 rounded-xl bg-[#161614] ring-1 ring-white/[0.07] shadow-[0_20px_50px_rgba(0,0,0,0.68)] overflow-hidden z-50">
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
                    className="w-full px-3.5 py-2 flex items-center gap-3 text-[13.5px] text-left hover:bg-white/[0.055] text-[#f5f5f4]"
                  >
                    <Search className="w-3.5 h-3.5 text-[#6c6963] shrink-0" />
                    <span className="truncate">{q}</span>
                  </button>
                ))}
              </div>
            )}

            {suggestions.items.length > 0 && (
              <div className="border-t border-white/[0.055] py-1.5">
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
                      className="w-full px-3.5 py-2 flex items-center gap-3 text-left hover:bg-white/[0.055]"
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
                        <div className="text-xs text-[#9a9790] capitalize">{item.kind}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Update Chip + Sound + Settings + Account */}
      <div className="flex items-center gap-1.5">
        {installingUpdate && updateProgress && (
          <button
            type="button"
            onClick={onOpenUpdate}
            className="inline-flex items-center gap-1.5 px-2.5 h-7 rounded-lg bg-[var(--pill-bg)] text-[11.5px] font-medium text-[var(--accent)] mr-0.5"
            title={updateProgress.message}
          >
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span className="font-num">
              {updateProgress.stage === "downloading" && updateProgress.percent != null
                ? `Updating ${updateProgress.percent}%`
                : updateProgress.stage === "verifying"
                  ? "Verifying…"
                  : updateProgress.stage === "installing" || updateProgress.stage === "restarting"
                    ? "Restarting…"
                    : "Updating…"}
            </span>
          </button>
        )}

        {!installingUpdate && updateInfo?.hasUpdate && (
          <div className="inline-flex items-center gap-1 pl-2.5 pr-1 h-7 rounded-lg bg-[var(--pill-bg)] text-[11.5px] font-medium text-[var(--accent)] mr-0.5">
            <button
              type="button"
              onClick={onOpenUpdate}
              className="inline-flex items-center gap-1.5 hover:underline"
              title={`Velune Desktop v${updateInfo.latestVersion} available — open update controls`}
            >
              <ArrowUpCircle className="w-3.5 h-3.5 shrink-0" />
              <span className="font-num">Update v{updateInfo.latestVersion}</span>
            </button>
            <button
              type="button"
              onClick={onDismissUpdate}
              aria-label="Dismiss update notice"
              className="p-0.5 rounded-md hover:bg-white/10 text-[var(--accent)]/75 hover:text-[var(--accent)]"
              title="Dismiss update notice"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={onToggleStudio}
          aria-label="Sound & Equalizer"
          aria-pressed={studioOpen}
          className={`pressable relative w-8 h-8 rounded-lg flex items-center justify-center ${
            studioOpen
              ? "bg-[var(--pill-bg)] text-[var(--accent)]"
              : "text-[#9a9790] hover:text-[#f5f5f4] hover:bg-white/[0.06]"
          }`}
          title="Sound & Equalizer (E)"
        >
          <SlidersHorizontal className="w-[16.5px] h-[16.5px]" />
          {eqEnabled && (
            <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[var(--accent)]" />
          )}
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Settings"
          aria-pressed={settingsOpen}
          className={`pressable w-8 h-8 rounded-lg flex items-center justify-center ${
            settingsOpen
              ? "bg-[var(--pill-bg)] text-[var(--accent)]"
              : "text-[#9a9790] hover:text-[#f5f5f4] hover:bg-white/[0.06]"
          }`}
          title="Settings (Ctrl+,)"
        >
          <Settings className="w-[16.5px] h-[16.5px]" />
        </button>

        {account ? (
          <button
            type="button"
            onClick={onOpenAccount}
            aria-label={`${account.name} — YouTube Music Account`}
            className="pressable w-8 h-8 ml-0.5 rounded-full overflow-hidden ring-1 ring-white/[0.12] hover:ring-[var(--accent)] bg-[var(--pill-bg)] flex items-center justify-center shrink-0"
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
            className="pressable ml-0.5 inline-flex items-center gap-1.5 px-3 h-8 rounded-lg bg-[#191917] hover:bg-[#232320] text-[12.5px] font-medium text-[#e7e5e4]"
            title="Sign in to YouTube Music"
          >
            <User className="w-3.5 h-3.5 text-[#9a9790]" />
            <span>Sign in</span>
          </button>
        )}
      </div>
    </header>
  );
}
