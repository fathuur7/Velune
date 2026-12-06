import { useEffect, useState } from "react";
import {
  X,
  LogIn,
  LogOut,
  RefreshCw,
  ShieldCheck,
  KeyRound,
  ListMusic,
  Disc3,
  Loader2,
  ExternalLink,
  CheckCircle2,
} from "lucide-react";
import { api, proxyImageUrl } from "../api/tauri";
import type { AccountProfile, YtmSyncResult } from "../types/music";

interface AccountModalProps {
  open: boolean;
  account: AccountProfile | null;
  serverPort: number;
  serverToken: string;
  syncData: YtmSyncResult | null;
  syncing: boolean;
  onClose: () => void;
  onSyncNow: () => Promise<void>;
  onSignedOut: () => void;
  onOpenPlaylist: (browseId: string) => void;
  onOpenAlbum: (browseId: string) => void;
}

export function AccountModal({
  open,
  account,
  serverPort,
  serverToken,
  syncData,
  syncing,
  onClose,
  onSyncNow,
  onSignedOut,
  onOpenPlaylist,
  onOpenAlbum,
}: AccountModalProps) {
  const [tab, setTab] = useState<"browser" | "cookie">("browser");
  const [loginWindowOpened, setLoginWindowOpened] = useState(false);
  const [cookieInput, setCookieInput] = useState("");
  const [authUserInput, setAuthUserInput] = useState("0");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setError(null);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (account) {
      setLoginWindowOpened(false);
      setCookieInput("");
      setError(null);
    }
  }, [account]);

  if (!open) return null;

  const avatarSrc =
    account?.avatarUrl && serverPort && serverToken
      ? proxyImageUrl(serverPort, serverToken, account.avatarUrl)
      : account?.avatarUrl ?? null;

  const handleOpenBrowserLogin = async () => {
    setError(null);
    setBusy(true);
    try {
      await api.openYtmLoginWindow();
      setLoginWindowOpened(true);
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleManualCapture = async () => {
    setError(null);
    setBusy(true);
    try {
      await api.completeYtmLoginFromWindow();
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCookieSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cookieInput.trim()) return;
    setError(null);
    setBusy(true);
    try {
      await api.loginYtmWithCookie(cookieInput.trim(), authUserInput.trim() || "0");
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    setError(null);
    setBusy(true);
    try {
      await api.logoutYtm();
      onSignedOut();
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-6 bg-black/78"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="YouTube Music Account"
    >
      <div className="modal-enter velune-bezel w-full max-w-[540px]">
        <div
          className="velune-bezel-inner relative overflow-hidden p-6 sm:p-7 space-y-5 max-h-[85vh] overflow-y-auto"
          style={{
            background:
              "radial-gradient(ellipse 65% 55% at 12% 0%, rgba(var(--accent-rgb), 0.16) 0%, transparent 65%), #121211",
          }}
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="font-display text-xl font-bold tracking-[-0.02em] text-[#f5f5f4]">
                YouTube Music Account
              </h2>
              <p className="text-xs text-[#a09d97] mt-0.5">
                {account
                  ? "Connected locally — Personalized Home, Likes & Library sync active"
                  : "Sign in locally to sync your Home feed, Liked Songs, and Playlists"}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="pressable p-2 rounded-full text-[#a09d97] hover:text-[#f5f5f4] hover:bg-white/[0.07]"
              title="Close (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {account ? (
            <div className="space-y-5">
              {/* Signed-in Profile Card */}
              <div className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-white/[0.03] border border-white/[0.07]">
                <div className="flex items-center gap-3.5 min-w-0">
                  {avatarSrc ? (
                    <img
                      src={avatarSrc}
                      alt={account.name}
                      className="w-12 h-12 rounded-full object-cover ring-2 ring-[var(--pill-border)] shrink-0"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-full bg-[var(--pill-bg)] border border-[var(--pill-border)] text-[var(--accent)] font-display font-bold text-lg flex items-center justify-center shrink-0">
                      {account.name.slice(0, 1).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="text-[15px] font-semibold text-[#f5f5f4] truncate">
                      {account.name}
                    </div>
                    <div className="text-xs text-[#a09d97] truncate">
                      {account.handle || account.email || "YouTube Music account"}
                    </div>
                    <div className="inline-flex items-center gap-1.5 mt-1 text-[11px] text-emerald-400/90">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>Encrypted locally · No external server</span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleLogout()}
                  className="pressable inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/[0.06] hover:bg-[#3a1a1a] text-xs font-medium text-[#e7e5e4] hover:text-[#fca5a5] border border-white/[0.08] shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out
                </button>
              </div>

              {/* Sync Controls */}
              <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-white/[0.025] border border-white/[0.06]">
                <div className="text-xs text-[#a09d97]">
                  {syncData ? (
                    <span className="inline-flex items-center gap-1.5 text-[#e7e5e4]">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      Synced {syncData.likedSynced} liked · {syncData.playlistsFound} playlists ·{" "}
                      {syncData.albumsFound} albums
                    </span>
                  ) : (
                    <span>Sync your YouTube Music Liked Songs, Playlists & Saved Albums</span>
                  )}
                </div>
                <button
                  type="button"
                  disabled={syncing}
                  onClick={() => void onSyncNow()}
                  className="pressable inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--pill-bg)] border border-[var(--pill-border)] text-[var(--accent)] text-xs font-semibold shrink-0 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncing ? "animate-spin" : ""}`} />
                  {syncing ? "Syncing…" : "Sync Now"}
                </button>
              </div>

              {/* Synced YouTube Music Playlists */}
              {syncData && syncData.accountPlaylists.length > 0 && (
                <section className="space-y-2">
                  <div className="flex items-center gap-2 text-xs font-medium text-[#a09d97]">
                    <ListMusic className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>Your YouTube Music Playlists</span>
                  </div>
                  <div className="max-h-48 overflow-y-auto rounded-2xl bg-white/[0.025] border border-white/[0.06] divide-y divide-white/[0.05]">
                    {syncData.accountPlaylists.map((item) => {
                      if (item.kind !== "playlist") return null;
                      return (
                        <button
                          key={item.browseId}
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenPlaylist(item.browseId);
                          }}
                          className="w-full px-3.5 py-2.5 flex items-center gap-3 text-left hover:bg-white/[0.05] transition-colors"
                        >
                          <img
                            src={item.thumbnail}
                            alt={item.title}
                            className="w-9 h-9 rounded-lg object-cover bg-[#1d1d1c] shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="text-[13px] font-medium text-[#f5f5f4] truncate">
                              {item.title}
                            </div>
                            <div className="text-[11.5px] text-[#8a8782] truncate">
                              {item.author}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Synced Saved Albums */}
              {syncData && syncData.savedAlbums.length > 0 && (
                <section className="space-y-2">
                  <div className="flex items-center gap-2 text-xs font-medium text-[#a09d97]">
                    <Disc3 className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>Saved Albums</span>
                  </div>
                  <div className="max-h-40 overflow-y-auto rounded-2xl bg-white/[0.025] border border-white/[0.06] divide-y divide-white/[0.05]">
                    {syncData.savedAlbums.map((item) => {
                      if (item.kind !== "album") return null;
                      return (
                        <button
                          key={item.browseId}
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenAlbum(item.browseId);
                          }}
                          className="w-full px-3.5 py-2.5 flex items-center gap-3 text-left hover:bg-white/[0.05] transition-colors"
                        >
                          <img
                            src={item.thumbnail}
                            alt={item.title}
                            className="w-9 h-9 rounded-lg object-cover bg-[#1d1d1c] shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="text-[13px] font-medium text-[#f5f5f4] truncate">
                              {item.title}
                            </div>
                            <div className="text-[11.5px] text-[#8a8782] truncate">
                              {item.subtitle}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {/* Method Switcher */}
              <div className="inline-flex items-center p-1 rounded-full bg-white/[0.04] border border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => {
                    setTab("browser");
                    setError(null);
                  }}
                  className={`pressable inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium ${
                    tab === "browser"
                      ? "bg-[var(--pill-bg)] text-[var(--accent)] border border-[var(--pill-border)]"
                      : "text-[#a09d97] hover:text-white border border-transparent"
                  }`}
                >
                  <LogIn className="w-3.5 h-3.5" />
                  Browser Sign-in
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab("cookie");
                    setError(null);
                  }}
                  className={`pressable inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium ${
                    tab === "cookie"
                      ? "bg-[var(--pill-bg)] text-[var(--accent)] border border-[var(--pill-border)]"
                      : "text-[#a09d97] hover:text-white border border-transparent"
                  }`}
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  Paste Cookie
                </button>
              </div>

              {tab === "browser" ? (
                <div className="space-y-3.5">
                  <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/[0.07] space-y-3">
                    <p className="text-[13px] text-[#d6d3d1] leading-relaxed">
                      Opens an isolated YouTube Music sign-in window. Once you finish signing in
                      and reach <span className="font-mono-num text-white">music.youtube.com</span>,
                      Velune captures your session cookie automatically and closes the window.
                    </p>

                    <div className="flex flex-wrap items-center gap-2.5 pt-1">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleOpenBrowserLogin()}
                        className="pressable inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#f5f5f4] hover:bg-white text-[#0b0b0b] text-xs font-semibold disabled:opacity-50"
                      >
                        {busy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <ExternalLink className="w-3.5 h-3.5" />
                        )}
                        {loginWindowOpened ? "Focus Sign-in Window" : "Sign in with Google"}
                      </button>

                      {loginWindowOpened && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleManualCapture()}
                          className="pressable inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-[var(--pill-bg)] border border-[var(--pill-border)] text-[var(--accent)] text-xs font-semibold disabled:opacity-50"
                        >
                          Capture Session Now
                        </button>
                      )}
                    </div>

                    {loginWindowOpened && (
                      <div className="flex items-center gap-2 text-xs text-[#a09d97]">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)] shrink-0" />
                        <span>
                          Waiting for sign-in to complete in the popup window… If Google blocks
                          embedded sign-in on your account, switch to the{" "}
                          <button
                            type="button"
                            onClick={() => setTab("cookie")}
                            className="underline text-[#f5f5f4]"
                          >
                            Paste Cookie
                          </button>{" "}
                          tab.
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <form onSubmit={handleCookieSubmit} className="space-y-3">
                  <div className="p-3.5 rounded-2xl bg-white/[0.025] border border-white/[0.06] text-xs text-[#a09d97] space-y-1">
                    <div className="font-medium text-[#e7e5e4]">How to copy your Cookie header:</div>
                    <div>1. Open <span className="font-mono-num text-[#e7e5e4]">music.youtube.com</span> in Chrome/Brave/Edge while signed in.</div>
                    <div>2. Press <kbd className="px-1.5 py-0.5 rounded bg-white/[0.07] text-[#f5f5f4] font-mono-num text-[10px]">F12</kbd> → <strong>Network</strong> → click any <span className="font-mono-num text-[#e7e5e4]">browse</span> request.</div>
                    <div>3. Copy the full <strong>Cookie</strong> request header (must include <span className="font-mono-num text-[#e7e5e4]">SAPISID</span>) and paste below.</div>
                  </div>

                  <textarea
                    value={cookieInput}
                    onChange={(e) => setCookieInput(e.target.value)}
                    rows={4}
                    placeholder="Paste Cookie header here (e.g. HSID=...; SAPISID=...; SID=...)"
                    className="w-full p-3 rounded-2xl bg-[#0e0e0d] border border-white/[0.09] focus:border-[var(--pill-border)] text-xs font-mono-num text-[#f5f5f4] placeholder-[#66635e] outline-none resize-none"
                  />

                  <div className="flex items-center justify-between gap-3">
                    <label className="flex items-center gap-2 text-xs text-[#a09d97]">
                      <span>AuthUser index:</span>
                      <input
                        type="text"
                        value={authUserInput}
                        onChange={(e) => setAuthUserInput(e.target.value)}
                        className="w-12 px-2 py-1 rounded-lg bg-[#0e0e0d] border border-white/[0.09] text-xs font-mono-num text-[#f5f5f4] text-center outline-none"
                      />
                    </label>
                    <button
                      type="submit"
                      disabled={busy || !cookieInput.trim()}
                      className="pressable inline-flex items-center gap-2 px-5 py-2 rounded-full bg-[#f5f5f4] hover:bg-white text-[#0b0b0b] text-xs font-semibold disabled:opacity-45"
                    >
                      {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      Verify & Sign in
                    </button>
                  </div>
                </form>
              )}

              {error && (
                <div className="p-3 rounded-xl bg-[#2a1515] border border-[#e98c8c]/30 text-xs text-[#f5c2c2]">
                  {error}
                </div>
              )}

              {/* Privacy footer */}
              <div className="pt-3 border-t border-white/[0.06] flex items-center gap-2 text-[11.5px] text-[#8a8782]">
                <ShieldCheck className="w-4 h-4 text-[var(--accent)] shrink-0" />
                <span>
                  100% client-side — connects directly to YouTube Music with no third-party server.
                  Credentials are encrypted locally with Windows DPAPI.
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
