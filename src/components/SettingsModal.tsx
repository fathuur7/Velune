import { useEffect, useState } from "react";
import {
  ArrowUpCircle,
  Check,
  ExternalLink,
  Eye,
  EyeOff,
  HardDrive,
  Loader2,
  Monitor,
  RefreshCw,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { api, formatBytes } from "../api/tauri";
import type {
  AppSettings,
  DiscordDisplayMode,
  DiscordRpcStatus,
  UpdateCheckResult,
  UpdateProgressEvent,
} from "../types/music";

export type SettingsTabId = "playback" | "storage" | "desktop";

export interface SettingsModalProps {
  open: boolean;
  initialTab?: SettingsTabId;
  settings: AppSettings;
  discordStatus: DiscordRpcStatus | null;
  updateInfo: UpdateCheckResult | null;
  updateProgress: UpdateProgressEvent | null;
  installingUpdate: boolean;
  checkingUpdates: boolean;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onCheckUpdatesNow: () => void;
  onInstallUpdate: () => void;
  onClose: () => void;
}

const SETTINGS_TABS: ReadonlyArray<{
  id: SettingsTabId;
  label: string;
  description: string;
  icon: typeof SlidersHorizontal;
}> = [
  {
    id: "playback",
    label: "Playback & Video",
    description: "Video resolution, lyrics reading, loudness, and dynamic artwork theming.",
    icon: SlidersHorizontal,
  },
  {
    id: "storage",
    label: "Storage & Cache",
    description: "Local audio caching and disk storage budget.",
    icon: HardDrive,
  },
  {
    id: "desktop",
    label: "Desktop & Integrations",
    description: "System tray behavior, Discord Rich Presence, hotkeys, and updates.",
    icon: Monitor,
  },
];

const GLOBAL_HOTKEY_HINTS = [
  { keys: "Ctrl+Alt+Space", label: "Play / Pause" },
  { keys: "Left / Right", label: "Prev / Next" },
  { keys: "L", label: "Like" },
  { keys: "M", label: "Mini" },
] as const;

function SettingsToggle({
  checked,
  label,
  onChange,
}: {
  checked: boolean;
  label: string;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`pressable relative w-10 h-6 rounded-full shrink-0 transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[#121211] ${
        checked ? "bg-[var(--accent)]" : "bg-white/[0.14] hover:bg-white/[0.19]"
      }`}
    >
      <span
        className={`absolute top-1 left-1 w-4 h-4 rounded-full transition-transform duration-200 ${
          checked ? "translate-x-4 bg-[#0b0b0a]" : "translate-x-0 bg-[#d6d3ce]"
        }`}
      />
    </button>
  );
}

export function SettingsModal({
  open,
  initialTab = "playback",
  settings,
  discordStatus,
  updateInfo,
  updateProgress,
  installingUpdate,
  checkingUpdates,
  onUpdateSettings,
  onCheckUpdatesNow,
  onInstallUpdate,
  onClose,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTabId>(initialTab);
  const [discordIdDraft, setDiscordIdDraft] = useState(settings.discordClientId);
  const [savedFeedback, setSavedFeedback] = useState(false);
  const [lbTokenDraft, setLbTokenDraft] = useState(settings.listenbrainzToken);
  const [showLbToken, setShowLbToken] = useState(false);
  const [lbVerifying, setLbVerifying] = useState(false);
  const [lbFeedback, setLbFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
    }
  }, [open, initialTab]);

  useEffect(() => {
    setDiscordIdDraft(settings.discordClientId);
  }, [settings.discordClientId]);

  useEffect(() => {
    setLbTokenDraft(settings.listenbrainzToken);
  }, [settings.listenbrainzToken]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!savedFeedback) return;
    const timer = window.setTimeout(() => setSavedFeedback(false), 1600);
    return () => window.clearTimeout(timer);
  }, [savedFeedback]);

  if (!open) return null;

  const activeMeta = SETTINGS_TABS.find((t) => t.id === activeTab) ?? SETTINGS_TABS[0];
  const discordDirty = discordIdDraft.trim() !== settings.discordClientId;

  const commitDiscordId = () => {
    const trimmed = discordIdDraft.trim();
    if (trimmed !== settings.discordClientId) {
      onUpdateSettings({ discordClientId: trimmed });
      setSavedFeedback(true);
    }
  };

  const verifyAndSaveListenBrainz = async () => {
    const trimmed = lbTokenDraft.trim();
    if (!trimmed) {
      onUpdateSettings({
        listenbrainzEnabled: false,
        listenbrainzToken: "",
        listenbrainzUsername: "",
      });
      setLbFeedback({ ok: true, text: "Token cleared" });
      return;
    }
    setLbVerifying(true);
    setLbFeedback(null);
    try {
      const res = await api.validateListenBrainzToken(trimmed);
      if (res.valid && res.username) {
        onUpdateSettings({
          listenbrainzEnabled: true,
          listenbrainzToken: trimmed,
          listenbrainzUsername: res.username,
        });
        setLbFeedback({ ok: true, text: `Connected as @${res.username}` });
      } else {
        setLbFeedback({ ok: false, text: res.message || "Invalid ListenBrainz token" });
      }
    } catch (err) {
      setLbFeedback({
        ok: false,
        text: err instanceof Error ? err.message : "Could not verify token",
      });
    } finally {
      setLbVerifying(false);
    }
  };

  const handleTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const nextIdx =
        e.key === "ArrowDown"
          ? (idx + 1) % SETTINGS_TABS.length
          : (idx - 1 + SETTINGS_TABS.length) % SETTINGS_TABS.length;
      const nextTab = SETTINGS_TABS[nextIdx].id;
      setActiveTab(nextTab);
      document.getElementById(`settings-tab-${nextTab}`)?.focus();
    }
  };

  const rpcConnected = settings.discordRpcEnabled && Boolean(discordStatus?.connected);
  const rpcStatusText = !settings.discordRpcEnabled
    ? "Rich Presence is off"
    : discordStatus?.message ?? "Waiting for playback…";

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-6 bg-black/75"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
    >
      <div
        className="modal-enter w-full max-w-[780px] h-[610px] max-h-[86vh] flex overflow-hidden rounded-[20px] bg-[#121211] border border-white/[0.075] shadow-[0_32px_80px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.06)]"
        style={{
          backgroundImage:
            "radial-gradient(ellipse 55% 45% at 0% 0%, rgba(var(--accent-rgb), 0.08) 0%, transparent 65%)",
        }}
      >
        {/* Left Vertical Tab Rail */}
        <aside className="w-[244px] shrink-0 bg-[#0e0e0d]/95 border-r border-white/[0.055] flex flex-col justify-between p-4 select-none">
          <div className="space-y-4">
            <div className="px-2.5 pt-1">
              <h2 className="font-display text-[17px] font-semibold tracking-[-0.02em] text-[#f5f5f4]">
                Settings
              </h2>
            </div>

            <nav
              role="tablist"
              aria-label="Settings categories"
              aria-orientation="vertical"
              className="space-y-1"
            >
              {SETTINGS_TABS.map((tab, idx) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    id={`settings-tab-${tab.id}`}
                    aria-selected={active}
                    aria-controls={`settings-panel-${tab.id}`}
                    onClick={() => setActiveTab(tab.id)}
                    onKeyDown={(e) => handleTabKeyDown(e, idx)}
                    className={`pressable w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left text-[13px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pill-border)] ${
                      active
                        ? "bg-[var(--pill-bg)] text-[var(--accent)]"
                        : "text-[#a09d97] hover:text-[#f5f5f4] hover:bg-white/[0.045]"
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" strokeWidth={1.85} />
                    <span className="truncate">{tab.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="px-2.5 pt-3 border-t border-white/[0.05] flex items-center justify-between text-[11px] text-[#6e6b66]">
            <span>Velune Desktop</span>
            <span className="font-mono-num">v0.2.3</span>
          </div>
        </aside>

        {/* Right Content Pane */}
        <div className="flex-1 min-w-0 flex flex-col bg-[#121211]">
          <header className="px-7 pt-5 pb-4 flex items-start justify-between gap-4 border-b border-white/[0.055] shrink-0">
            <div className="min-w-0">
              <h3 className="font-display text-[18px] font-semibold tracking-[-0.015em] text-[#f5f5f4]">
                {activeMeta.label}
              </h3>
              <p className="text-xs text-[#8a8782] mt-0.5 leading-snug">
                {activeMeta.description}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close settings"
              title="Close (Esc)"
              className="pressable p-2 -mr-1.5 -mt-0.5 rounded-full text-[#9b9994] hover:text-[#f5f5f4] hover:bg-white/[0.07] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pill-border)] shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </header>

          <div
            role="tabpanel"
            id={`settings-panel-${activeTab}`}
            aria-labelledby={`settings-tab-${activeTab}`}
            className="flex-1 overflow-y-auto px-7 py-4"
          >
            {activeTab === "playback" && (
              <div className="divide-y divide-white/[0.055]">
                {/* Music video quality */}
                <div className="py-4 first:pt-1 flex items-center justify-between gap-6">
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-medium text-[#f5f5f4]">
                      Music video quality
                    </div>
                    <p className="text-xs text-[#8a8782] mt-0.5 leading-relaxed">
                      Maximum resolution used in Video mode.
                    </p>
                  </div>
                  <div
                    role="radiogroup"
                    aria-label="Music video quality"
                    className="inline-flex items-center gap-1 p-1 rounded-full bg-[#1a1a18] shrink-0"
                  >
                    {([480, 720, 1080] as const).map((q) => {
                      const selected = settings.videoQuality === q;
                      return (
                        <button
                          key={q}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          onClick={() => onUpdateSettings({ videoQuality: q })}
                          className={`pressable px-3 py-1 rounded-full font-num text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pill-border)] ${
                            selected
                              ? "bg-[var(--pill-bg)] text-[var(--accent)]"
                              : "text-[#a09d97] hover:text-[#f5f5f4]"
                          }`}
                        >
                          {q}p
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* SponsorBlock */}
                <div className="py-4 flex items-center justify-between gap-6">
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-medium text-[#f5f5f4]">
                      Skip non-music MV intros
                    </div>
                    <p className="text-xs text-[#8a8782] mt-0.5 leading-relaxed">
                      Skip intros, outros, and pauses via SponsorBlock (cached locally).
                    </p>
                  </div>
                  <SettingsToggle
                    checked={settings.sponsorBlockEnabled}
                    label="Skip non-music MV intros"
                    onChange={(v) => onUpdateSettings({ sponsorBlockEnabled: v })}
                  />
                </div>

                {/* Romanized lyrics */}
                <div className="py-4 flex items-center justify-between gap-6">
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-medium text-[#f5f5f4]">
                      Romanized lyrics
                    </div>
                    <p className="text-xs text-[#8a8782] mt-0.5 leading-relaxed">
                      Show offline Latin pronunciation under Korean (Hangul) and Japanese (Kana) lines.
                    </p>
                  </div>
                  <SettingsToggle
                    checked={settings.showRomanizedLyrics}
                    label="Romanized lyrics"
                    onChange={(v) => onUpdateSettings({ showRomanizedLyrics: v })}
                  />
                </div>

                {/* Loudness normalization */}
                <div className="py-4 flex items-center justify-between gap-6">
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-medium text-[#f5f5f4]">
                      Loudness normalization
                    </div>
                    <p className="text-xs text-[#8a8782] mt-0.5 leading-relaxed">
                      Keep perceived volume steady across different albums and releases.
                    </p>
                  </div>
                  <SettingsToggle
                    checked={settings.loudnessNormalization}
                    label="Loudness normalization"
                    onChange={(v) => onUpdateSettings({ loudnessNormalization: v })}
                  />
                </div>

                {/* Dynamic cover theme */}
                <div className="py-4 last:pb-1 flex items-center justify-between gap-6">
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-medium text-[#f5f5f4]">
                      Dynamic cover theme
                    </div>
                    <p className="text-xs text-[#8a8782] mt-0.5 leading-relaxed">
                      Tint highlights and ambient surfaces subtly from the active track artwork.
                    </p>
                  </div>
                  <SettingsToggle
                    checked={settings.dynamicTheme}
                    label="Dynamic cover theme"
                    onChange={(v) => onUpdateSettings({ dynamicTheme: v })}
                  />
                </div>
              </div>
            )}

            {activeTab === "storage" && (
              <div className="space-y-5">
                <div className="divide-y divide-white/[0.055]">
                  {/* Auto-cache */}
                  <div className="py-4 first:pt-1 flex items-center justify-between gap-6">
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-medium text-[#f5f5f4]">
                        Auto-cache played tracks
                      </div>
                      <p className="text-xs text-[#8a8782] mt-0.5 leading-relaxed">
                        Save recently played audio streams on disk for instant replay and offline listening.
                      </p>
                    </div>
                    <SettingsToggle
                      checked={settings.autoCache}
                      label="Auto-cache played tracks"
                      onChange={(v) => onUpdateSettings({ autoCache: v })}
                    />
                  </div>

                  {/* Max cache limit info */}
                  <div className="py-4 last:pb-1 flex items-center justify-between gap-6">
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-medium text-[#f5f5f4]">
                        Maximum cache limit
                      </div>
                      <p className="text-xs text-[#8a8782] mt-0.5 leading-relaxed">
                        Older unpinned streams rotate out automatically once this budget is reached.
                      </p>
                    </div>
                    <span className="font-mono-num text-[13px] font-medium text-[#f5f5f4] px-3 py-1.5 rounded-lg bg-[#1a1a18] shrink-0">
                      {settings.maxCacheMb} MB
                    </span>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-[#171716] flex items-start gap-3">
                  <HardDrive className="w-4 h-4 text-[#8a8782] shrink-0 mt-0.5" strokeWidth={1.85} />
                  <p className="text-xs text-[#9b9994] leading-relaxed">
                    Pinned offline downloads do not rotate out automatically. View disk usage,
                    remove saved tracks, or clear unpinned cache files from{" "}
                    <span className="text-[#f5f5f4] font-medium">Downloads</span> in the sidebar.
                  </p>
                </div>
              </div>
            )}

            {activeTab === "desktop" && (
              <div className="divide-y divide-white/[0.055]">
                {/* System Tray */}
                <div className="py-4 first:pt-1 flex items-center justify-between gap-6">
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-medium text-[#f5f5f4]">
                      Keep playing in System Tray when closed
                    </div>
                    <p className="text-xs text-[#8a8782] mt-0.5 leading-relaxed">
                      Hide the window to the System Tray on close; quit anytime from the tray menu.
                    </p>
                  </div>
                  <SettingsToggle
                    checked={settings.minimizeToTray}
                    label="Keep playing in System Tray when closed"
                    onChange={(v) => onUpdateSettings({ minimizeToTray: v })}
                  />
                </div>

                {/* Discord Rich Presence */}
                <div className="py-4 space-y-3">
                  <div className="flex items-center justify-between gap-6">
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-medium text-[#f5f5f4]">
                        Discord Rich Presence
                      </div>
                      <p className="text-xs text-[#8a8782] mt-0.5 leading-relaxed">
                        Broadcast current playback via local Discord IPC with zero external servers.
                      </p>
                    </div>
                    <SettingsToggle
                      checked={settings.discordRpcEnabled}
                      label="Discord Rich Presence"
                      onChange={(v) => onUpdateSettings({ discordRpcEnabled: v })}
                    />
                  </div>

                  <div className="p-3.5 rounded-xl bg-[#171716] space-y-2.5">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={discordIdDraft}
                        onChange={(e) => {
                          setDiscordIdDraft(e.target.value);
                          if (savedFeedback) setSavedFeedback(false);
                        }}
                        onBlur={commitDiscordId}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") commitDiscordId();
                        }}
                        aria-label="Discord Application ID"
                        placeholder="Discord Application ID (17–20 digits)"
                        className="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-[#0f0f0e] text-xs font-mono-num text-[#f5f5f4] placeholder-[#66635e] outline-none ring-1 ring-white/[0.06] focus:ring-[var(--pill-border)] transition-shadow"
                      />
                      <button
                        type="button"
                        onClick={commitDiscordId}
                        className={`pressable inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pill-border)] ${
                          discordDirty
                            ? "bg-[var(--pill-bg)] text-[var(--accent)]"
                            : "bg-white/[0.08] hover:bg-white/[0.13] text-[#e7e5e4]"
                        }`}
                      >
                        {savedFeedback && <Check className="w-3.5 h-3.5 text-emerald-400" />}
                        <span>{savedFeedback ? "Saved" : "Save"}</span>
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-3 text-[11.5px]">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            rpcConnected
                              ? "bg-emerald-400"
                              : settings.discordRpcEnabled
                                ? "bg-[var(--accent)]/70"
                                : "bg-[#5c5a55]"
                          }`}
                          aria-hidden="true"
                        />
                        <span
                          className={`truncate ${
                            rpcConnected ? "text-emerald-400" : "text-[#9b9994]"
                          }`}
                        >
                          {rpcStatusText}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void api
                            .openExternalUrl("https://discord.com/developers/applications")
                            .catch(() => {})
                        }
                        className="pressable inline-flex items-center gap-1 text-[var(--accent)] hover:underline shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pill-border)] rounded"
                      >
                        <span>Developer Portal</span>
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    </div>

                    {/* Discord status display format & behavior toggles */}
                    <div className="pt-2 border-t border-white/[0.05] space-y-2.5">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[11.5px] text-[#9b9994]">
                          Member list header
                        </span>
                        <div className="inline-flex items-center gap-0.5 p-0.5 rounded-full bg-[#10100f]">
                          {(
                            [
                              { id: "artist" as DiscordDisplayMode, label: "Artist" },
                              { id: "title" as DiscordDisplayMode, label: "Track" },
                              { id: "app" as DiscordDisplayMode, label: "App" },
                            ] as const
                          ).map((mode) => (
                            <button
                              key={mode.id}
                              type="button"
                              onClick={() =>
                                onUpdateSettings({ discordDisplayMode: mode.id })
                              }
                              className={`pressable px-2.5 py-1 rounded-full text-[11px] font-medium ${
                                settings.discordDisplayMode === mode.id
                                  ? "bg-[var(--pill-bg)] text-[var(--accent)]"
                                  : "text-[#8a8782] hover:text-[#f5f5f4]"
                              }`}
                            >
                              {mode.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <label className="inline-flex items-center gap-2 text-[11.5px] text-[#b8b4ad] cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={settings.discordShowPaused}
                            onChange={(e) =>
                              onUpdateSettings({ discordShowPaused: e.target.checked })
                            }
                            className="accent-[var(--accent)] rounded"
                          />
                          <span>Keep status visible while paused</span>
                        </label>

                        <label className="inline-flex items-center gap-2 text-[11.5px] text-[#b8b4ad] cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={settings.discordShowButton}
                            onChange={(e) =>
                              onUpdateSettings({ discordShowButton: e.target.checked })
                            }
                            className="accent-[var(--accent)] rounded"
                          />
                          <span>Show YouTube Music button</span>
                        </label>
                      </div>
                    </div>
                  </div>
                </div>

                {/* ListenBrainz Scrobbling & Friends Feed */}
                <div className="py-4 space-y-3">
                  <div className="flex items-center justify-between gap-6">
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-medium text-[#f5f5f4]">
                        ListenBrainz & Friends Activity
                      </div>
                      <p className="text-xs text-[#8a8782] mt-0.5 leading-relaxed">
                        Scrobble plays automatically and view friends' live listens in the Friends tab.
                      </p>
                    </div>
                    <SettingsToggle
                      checked={settings.listenbrainzEnabled}
                      label="ListenBrainz scrobbling"
                      onChange={(v) => onUpdateSettings({ listenbrainzEnabled: v })}
                    />
                  </div>

                  <div className="p-3.5 rounded-xl bg-[#171716] space-y-2.5">
                    <div className="flex items-center gap-2">
                      <div className="relative flex-1 min-w-0">
                        <input
                          type={showLbToken ? "text" : "password"}
                          value={lbTokenDraft}
                          onChange={(e) => {
                            setLbTokenDraft(e.target.value);
                            if (lbFeedback) setLbFeedback(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") void verifyAndSaveListenBrainz();
                          }}
                          aria-label="ListenBrainz User Token"
                          placeholder="Paste ListenBrainz User Token"
                          className="w-full pl-3 pr-9 py-1.5 rounded-lg bg-[#0f0f0e] text-xs font-mono-num text-[#f5f5f4] placeholder-[#66635e] outline-none ring-1 ring-white/[0.06] focus:ring-[var(--pill-border)] transition-shadow"
                        />
                        <button
                          type="button"
                          onClick={() => setShowLbToken((v) => !v)}
                          aria-label={showLbToken ? "Hide token" : "Show token"}
                          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#75726c] hover:text-[#f5f5f4]"
                        >
                          {showLbToken ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                      <button
                        type="button"
                        disabled={lbVerifying}
                        onClick={() => void verifyAndSaveListenBrainz()}
                        className="pressable inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium shrink-0 bg-[var(--pill-bg)] text-[var(--accent)] hover:brightness-110 disabled:opacity-50"
                      >
                        {lbVerifying && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        <span>{lbVerifying ? "Checking…" : "Verify & Save"}</span>
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-3 text-[11.5px]">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            lbFeedback
                              ? lbFeedback.ok
                                ? "bg-emerald-400"
                                : "bg-rose-400"
                              : settings.listenbrainzEnabled && settings.listenbrainzUsername
                                ? "bg-emerald-400"
                                : "bg-[#5c5a55]"
                          }`}
                          aria-hidden="true"
                        />
                        <span
                          className={`truncate ${
                            lbFeedback
                              ? lbFeedback.ok
                                ? "text-emerald-400"
                                : "text-rose-400"
                              : settings.listenbrainzEnabled && settings.listenbrainzUsername
                                ? "text-emerald-400"
                                : "text-[#9b9994]"
                          }`}
                        >
                          {lbFeedback
                            ? lbFeedback.text
                            : settings.listenbrainzEnabled && settings.listenbrainzUsername
                              ? `Connected as @${settings.listenbrainzUsername}`
                              : "Not connected"}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void api
                            .openExternalUrl("https://listenbrainz.org/settings/")
                            .catch(() => {})
                        }
                        className="pressable inline-flex items-center gap-1 text-[var(--accent)] hover:underline shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pill-border)] rounded"
                      >
                        <span>Get User Token</span>
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Global media hotkeys */}
                <div className="py-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-6">
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-medium text-[#f5f5f4]">
                        Global media hotkeys
                      </div>
                      <p className="text-xs text-[#8a8782] mt-0.5 leading-relaxed">
                        Control playback from any window using system-wide shortcuts.
                      </p>
                    </div>
                    <SettingsToggle
                      checked={settings.globalHotkeysEnabled}
                      label="Global media hotkeys"
                      onChange={(v) => onUpdateSettings({ globalHotkeysEnabled: v })}
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-0.5">
                    {GLOBAL_HOTKEY_HINTS.map((item) => (
                      <span
                        key={item.keys}
                        className="inline-flex items-center gap-1.5 text-[11px] text-[#8a8782]"
                      >
                        <kbd className="px-1.5 py-0.5 rounded bg-white/[0.06] font-mono-num text-[10.5px] text-[#d6d3ce]">
                          {item.keys}
                        </kbd>
                        <span>{item.label}</span>
                      </span>
                    ))}
                  </div>
                </div>

                {/* Check for updates & In-App Self-Updater */}
                <div className="py-4 last:pb-1 space-y-3">
                  <div className="flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-medium text-[#f5f5f4]">
                        Check for updates on startup
                      </div>
                      <p className="text-xs text-[#8a8782] mt-0.5 leading-relaxed">
                        Verify new GitHub releases with SHA-256 and update directly in-app on Windows.
                      </p>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <button
                        type="button"
                        disabled={checkingUpdates || installingUpdate}
                        onClick={onCheckUpdatesNow}
                        className="pressable inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/[0.07] hover:bg-white/[0.12] text-xs font-medium text-[#e7e5e4] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pill-border)]"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${checkingUpdates ? "animate-spin" : ""}`}
                        />
                        <span>{checkingUpdates ? "Checking…" : "Check"}</span>
                      </button>
                      <SettingsToggle
                        checked={settings.checkUpdates}
                        label="Check for updates on startup"
                        onChange={(v) => onUpdateSettings({ checkUpdates: v })}
                      />
                    </div>
                  </div>

                  {updateInfo?.hasUpdate && (
                    <div className="p-3.5 rounded-xl bg-[#171716] space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-xs font-semibold text-[#f5f5f4]">
                            <ArrowUpCircle className="w-4 h-4 text-[var(--accent)] shrink-0" />
                            <span>
                              Velune Desktop v{updateInfo.latestVersion} is available
                            </span>
                          </div>
                          <p className="text-[11.5px] text-[#8a8782] mt-0.5">
                            {updateInfo.canSelfUpdate
                              ? `Current v${updateInfo.currentVersion} · Downloads portable build, verifies SHA-256, and restarts automatically.`
                              : `Current v${updateInfo.currentVersion} · Download the latest build from GitHub Releases.`}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {updateInfo.canSelfUpdate ? (
                            <button
                              type="button"
                              disabled={installingUpdate}
                              onClick={onInstallUpdate}
                              className="pressable inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#f5f5f4] hover:brightness-95 text-[#0b0b0a] text-xs font-semibold disabled:opacity-60"
                            >
                              {installingUpdate ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <ArrowUpCircle className="w-3.5 h-3.5" />
                              )}
                              <span>
                                {installingUpdate ? "Updating…" : "Update & Restart"}
                              </span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                void api.openExternalUrl(updateInfo.releaseUrl).catch(() => {})
                              }
                              className="pressable inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#f5f5f4] hover:brightness-95 text-[#0b0b0a] text-xs font-semibold"
                            >
                              <span>Download</span>
                              <ExternalLink className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>

                      {updateProgress && (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-[11px]">
                            <span
                              className={
                                updateProgress.stage === "error"
                                  ? "text-rose-400"
                                  : "text-[#c8c5be]"
                              }
                            >
                              {updateProgress.message}
                            </span>
                            {updateProgress.totalBytes ? (
                              <span className="font-mono-num text-[#8a8782] shrink-0">
                                {formatBytes(updateProgress.downloadedBytes)} /{" "}
                                {formatBytes(updateProgress.totalBytes)}
                                {updateProgress.percent != null
                                  ? ` (${updateProgress.percent}%)`
                                  : ""}
                              </span>
                            ) : updateProgress.downloadedBytes > 0 ? (
                              <span className="font-mono-num text-[#8a8782] shrink-0">
                                {formatBytes(updateProgress.downloadedBytes)}
                              </span>
                            ) : null}
                          </div>

                          {updateProgress.stage !== "error" && (
                            <div className="h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                              <div
                                className="h-full bg-[var(--accent)] rounded-full transition-[width] duration-150"
                                style={{
                                  width: `${
                                    updateProgress.percent != null
                                      ? Math.max(4, updateProgress.percent)
                                      : updateProgress.stage === "checking"
                                        ? 10
                                        : 100
                                  }%`,
                                }}
                              />
                            </div>
                          )}
                        </div>
                      )}

                      <div className="flex items-center justify-end">
                        <button
                          type="button"
                          onClick={() =>
                            void api.openExternalUrl(updateInfo.releaseUrl).catch(() => {})
                          }
                          className="pressable inline-flex items-center gap-1 text-[11px] text-[#9b9994] hover:text-[#f5f5f4]"
                        >
                          <span>View release notes on GitHub</span>
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
