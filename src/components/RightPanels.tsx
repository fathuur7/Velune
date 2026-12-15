import { useEffect, useState } from "react";
import {
  X,
  Trash2,
  ArrowUp,
  ArrowDown,
  Play,
  RotateCcw,
  Radio,
  GripVertical,
  Moon,
  Speaker,
  RefreshCw,
  Settings,
  ChevronRight,
} from "lucide-react";
import {
  EQ_FREQUENCIES,
  EQ_PRESETS,
  type AppSettings,
  type DiscordRpcStatus,
  type ResolvedStreamInfo,
  type SleepTimerMode,
  type Track,
} from "../types/music";
import type { DualDeckAudioEngine } from "../audio/AudioEngine";
import { artistNames, formatDuration } from "../api/tauri";
import { SpectrumCanvas } from "./SpectrumCanvas";
import { EqualizerBars, VeluneSlider, VeluneVerticalFader } from "./CustomControls";

export function QueuePanel({
  queue,
  queueIndex,
  isPlaying,
  radioLoading,
  autoplayEnabled,
  onToggleAutoplay,
  onClose,
  onSelectIndex,
  onMoveItem,
  onRemoveIndex,
  onClearUpcoming,
  onRefreshRadio,
}: {
  queue: Track[];
  queueIndex: number;
  isPlaying: boolean;
  radioLoading: boolean;
  autoplayEnabled: boolean;
  onToggleAutoplay: (enabled: boolean) => void;
  onClose: () => void;
  onSelectIndex: (idx: number) => void;
  onMoveItem: (from: number, to: number) => void;
  onRemoveIndex: (idx: number) => void;
  onClearUpcoming: () => void;
  onRefreshRadio: () => void;
}) {
  const [dragFromIdx, setDragFromIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  const current = queueIndex >= 0 ? queue[queueIndex] : null;
  const upcoming = queueIndex >= 0 ? queue.slice(queueIndex + 1) : queue;

  return (
    <aside className="drawer-enter w-[344px] shrink-0 h-full flex flex-col bg-[#0f0f0e] border-l border-white/[0.06] z-30">
      <div className="px-5 py-4 border-b border-white/[0.05] flex items-center justify-between shrink-0">
        <div>
          <h2 className="font-display font-semibold text-base tracking-[-0.015em] text-[#f5f5f4]">
            Up next
          </h2>
          <p className="text-xs text-[#8a8782] font-num">
            {queue.length} {queue.length === 1 ? "track" : "tracks"} · Drag to reorder
          </p>
        </div>
        <div className="flex items-center gap-1">
          {current && (
            <button
              type="button"
              onClick={onRefreshRadio}
              disabled={radioLoading}
              aria-label="Add similar songs"
              className="pressable p-2 rounded-full text-[#9b9994] hover:text-[#f5f5f4] hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pill-border)]"
              title="Add similar songs"
            >
              <Radio className={`w-4 h-4 ${radioLoading ? "animate-pulse text-[var(--accent)]" : ""}`} />
            </button>
          )}
          {upcoming.length > 0 && (
            <button
              type="button"
              onClick={onClearUpcoming}
              aria-label="Clear upcoming"
              className="pressable p-2 rounded-full text-[#9b9994] hover:text-[#e98c8c] hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pill-border)]"
              title="Clear upcoming"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close queue"
            className="pressable p-2 rounded-full text-[#9b9994] hover:text-[#f5f5f4] hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pill-border)]"
            title="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="px-5 py-3 border-b border-white/[0.05] bg-white/[0.02] flex items-center justify-between gap-3 shrink-0">
        <div className="min-w-0">
          <div className="text-[12.5px] font-medium text-[#f5f5f4]">Autoplay</div>
          <div className="text-[11px] text-[#8a8782] truncate">
            Keep playing similar songs from YouTube Music
          </div>
        </div>
        <ToggleSwitch
          checked={autoplayEnabled}
          label="Autoplay similar songs"
          onChange={onToggleAutoplay}
        />
      </div>

      <div className="flex-1 overflow-y-auto px-3 pt-4 pb-6 space-y-5">
        {current && (
          <div className="space-y-1.5">
            <div className="px-2.5 text-xs font-medium text-[#8a8782]">Playing</div>
            <div className="flex items-center gap-3 p-2.5 rounded-xl bg-[var(--pill-bg)]">
              <img
                src={current.thumbnail}
                alt={current.title}
                className="w-11 h-11 rounded-lg object-cover shrink-0"
              />
              <div className="min-w-0 flex-1">
                <div className="text-[13.5px] font-medium text-[var(--accent)] truncate">
                  {current.title}
                </div>
                <div className="text-xs text-[#a09d97] truncate">{artistNames(current)}</div>
              </div>
              {isPlaying && (
                <div className="pr-1 shrink-0">
                  <EqualizerBars playing={true} className="h-3.5" />
                </div>
              )}
            </div>
          </div>
        )}

        <div className="space-y-1">
          <div className="px-2.5 flex items-center justify-between text-xs font-medium text-[#8a8782] font-num">
            <span>Next ({upcoming.length})</span>
            {radioLoading && (
              <span className="text-[11px] text-[var(--accent)] animate-pulse">
                Loading radio…
              </span>
            )}
          </div>
          {upcoming.length === 0 ? (
            <p className="px-3 py-8 text-xs text-[#8a8782] text-center leading-relaxed">
              Queue is empty. Play a song or tap Radio above to keep listening.
            </p>
          ) : (
            upcoming.map((track, offset) => {
              const absIdx = queueIndex >= 0 ? queueIndex + 1 + offset : offset;
              const isDragging = dragFromIdx === absIdx;
              const isDropTarget =
                dragOverIdx === absIdx && dragFromIdx !== null && dragFromIdx !== absIdx;
              return (
                <div
                  key={`${track.videoId}-${absIdx}`}
                  draggable
                  onDragStart={(e) => {
                    setDragFromIdx(absIdx);
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", String(absIdx));
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                    if (dragOverIdx !== absIdx) setDragOverIdx(absIdx);
                  }}
                  onDragLeave={() => {
                    if (dragOverIdx === absIdx) setDragOverIdx(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragFromIdx !== null && dragFromIdx !== absIdx) {
                      onMoveItem(dragFromIdx, absIdx);
                    }
                    setDragFromIdx(null);
                    setDragOverIdx(null);
                  }}
                  onDragEnd={() => {
                    setDragFromIdx(null);
                    setDragOverIdx(null);
                  }}
                  className={`relative group flex items-center gap-2 p-2 rounded-xl hover:bg-white/[0.045] transition-colors cursor-grab active:cursor-grabbing ${
                    isDragging ? "opacity-40" : ""
                  } ${isDropTarget ? "bg-white/[0.055]" : ""}`}
                >
                  {isDropTarget && (
                    <span
                      className="pointer-events-none absolute inset-x-2.5 -top-0.5 h-[2px] rounded-full bg-[var(--accent)]"
                      aria-hidden="true"
                    />
                  )}
                  <GripVertical className="w-3.5 h-3.5 text-[#5c5a55] group-hover:text-[#9b9994] shrink-0" />

                  <button
                    type="button"
                    onClick={() => onSelectIndex(absIdx)}
                    aria-label={`Play ${track.title}`}
                    className="relative w-10 h-10 rounded-lg overflow-hidden bg-[#1d1d1c] shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pill-border)]"
                  >
                    <img
                      src={track.thumbnail}
                      alt={track.title}
                      className="w-full h-full object-cover pointer-events-none"
                    />
                    <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                      <Play className="w-3.5 h-3.5 text-white fill-white" />
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onSelectIndex(absIdx)}
                    className="min-w-0 flex-1 text-left focus-visible:outline-none"
                  >
                    <div className="text-[13px] font-medium text-[#f5f5f4] truncate">
                      {track.title}
                    </div>
                    <div className="text-[11.5px] text-[#9b9994] truncate font-num">
                      {artistNames(track)} · {formatDuration(track.durationSeconds)}
                    </div>
                  </button>

                  <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0">
                    {offset > 0 && (
                      <button
                        type="button"
                        onClick={() => onMoveItem(absIdx, absIdx - 1)}
                        aria-label={`Move ${track.title} up`}
                        className="p-1 rounded-full hover:bg-white/10 text-[#9b9994] hover:text-white"
                        title="Move up"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {absIdx < queue.length - 1 && (
                      <button
                        type="button"
                        onClick={() => onMoveItem(absIdx, absIdx + 1)}
                        aria-label={`Move ${track.title} down`}
                        className="p-1 rounded-full hover:bg-white/10 text-[#9b9994] hover:text-white"
                        title="Move down"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onRemoveIndex(absIdx)}
                      aria-label={`Remove ${track.title}`}
                      className="p-1 rounded-full hover:bg-white/10 text-[#9b9994] hover:text-[#e98c8c]"
                      title="Remove"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </aside>
  );
}

function ToggleSwitch({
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
      className={`pressable relative w-10 h-6 rounded-full shrink-0 transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0f0f0e] ${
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

interface OutputDeviceItem {
  deviceId: string;
  label: string;
}

const SLEEP_PRESET_MINUTES = [15, 30, 45, 60] as const;

export interface AudioStudioPanelProps {
  engine: DualDeckAudioEngine;
  isPlaying: boolean;
  streamInfo: ResolvedStreamInfo | null;
  settings: AppSettings;
  sleepTimer: SleepTimerMode;
  sleepTimerLabel: string | null;
  discordStatus?: DiscordRpcStatus | null;
  checkingUpdates?: boolean;
  onSetSleepTimer: (mode: SleepTimerMode) => void;
  onCheckUpdatesNow?: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onOpenSettings?: () => void;
  onClose: () => void;
}

export function AudioStudioPanel({
  engine,
  isPlaying,
  streamInfo,
  settings,
  sleepTimer,
  sleepTimerLabel,
  onSetSleepTimer,
  onUpdateSettings,
  onOpenSettings,
  onClose,
}: AudioStudioPanelProps) {
  const [outputDevices, setOutputDevices] = useState<OutputDeviceItem[]>([]);
  const [devicesSupported, setDevicesSupported] = useState(true);
  const [selectedSleepMins, setSelectedSleepMins] = useState<number | null>(null);

  useEffect(() => {
    if (sleepTimer.kind !== "minutes") {
      setSelectedSleepMins(null);
    }
  }, [sleepTimer.kind]);

  const loadAudioDevices = async () => {
    if (!navigator.mediaDevices?.enumerateDevices) {
      setDevicesSupported(false);
      return;
    }
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const outputs = devices
        .filter((d) => d.kind === "audiooutput")
        .map((d, i) => ({
          deviceId: d.deviceId,
          label: d.label || (d.deviceId === "default" ? "System Default" : `Output Device ${i + 1}`),
        }));
      setOutputDevices(outputs);
    } catch {
      setDevicesSupported(false);
    }
  };

  useEffect(() => {
    void loadAudioDevices();
  }, []);

  const formatFreq = (hz: number) => (hz >= 1000 ? `${hz / 1000}k` : `${hz}`);

  const handleBandChange = (idx: number, val: number) => {
    const next = [...settings.eqBands];
    next[idx] = val;
    onUpdateSettings({ eqBands: next, eqPreset: "Custom", eqEnabled: true });
  };

  const applyPreset = (name: string) => {
    const bands = EQ_PRESETS[name] ?? EQ_PRESETS.Flat;
    onUpdateSettings({
      eqPreset: name,
      eqBands: [...bands],
      eqEnabled: name !== "Flat" ? true : settings.eqEnabled,
    });
  };

  const formatStreamSubtitle = () => {
    if (!streamInfo) return "Equalizer & audio output";
    const codec = streamInfo.mimeType.replace("audio/", "").split(";")[0].toUpperCase();
    return `${codec}${streamInfo.bitrateKbps ? ` · ${streamInfo.bitrateKbps} kbps` : ""}${
      streamInfo.source === "cache" ? " · Offline" : ""
    }`;
  };

  return (
    <aside className="drawer-enter w-[364px] shrink-0 h-full flex flex-col bg-[#0f0f0e] border-l border-white/[0.06] z-30">
      <div className="px-5 py-3.5 border-b border-white/[0.05] flex items-center justify-between shrink-0">
        <div className="min-w-0">
          <h2 className="font-display font-semibold text-base tracking-[-0.015em] text-[#f5f5f4]">
            Sound
          </h2>
          <p className="text-xs text-[#8a8782] font-num truncate">{formatStreamSubtitle()}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close sound panel"
          className="pressable p-2 rounded-full text-[#9b9994] hover:text-[#f5f5f4] hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pill-border)]"
          title="Close"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
        {/* Live Spectrum Monitor */}
        <div className="px-3.5 py-2.5 rounded-2xl bg-[#161615]">
          <SpectrumCanvas engine={engine} isPlaying={isPlaying} height={44} barCount={32} />
        </div>

        {/* 10-Band Graphic Equalizer */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[13.5px] font-medium text-[#f5f5f4]">Equalizer</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => applyPreset("Flat")}
                aria-label="Reset equalizer to Flat"
                className="pressable p-1.5 rounded-full text-[#8a8782] hover:text-[#f5f5f4] hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pill-border)]"
                title="Reset flat"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              <ToggleSwitch
                checked={settings.eqEnabled}
                label="Enable equalizer"
                onChange={(v) => onUpdateSettings({ eqEnabled: v })}
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {Object.keys(EQ_PRESETS).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => applyPreset(preset)}
                className={`pressable px-2.5 py-1 rounded-full text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pill-border)] ${
                  settings.eqPreset === preset
                    ? "bg-[var(--pill-bg)] text-[var(--accent)]"
                    : "bg-[#181817] text-[#a09d97] hover:text-[#f5f5f4] hover:bg-[#1f1f1d]"
                }`}
              >
                {preset}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-10 gap-0.5 px-2 py-3 rounded-2xl bg-[#161615]">
            {EQ_FREQUENCIES.map((freq, idx) => (
              <VeluneVerticalFader
                key={freq}
                value={settings.eqBands[idx] ?? 0}
                label={formatFreq(freq)}
                disabled={!settings.eqEnabled}
                onChange={(v) => handleBandChange(idx, v)}
              />
            ))}
          </div>
          <p className="text-[11px] text-[#7c7973]">
            Double-click any band to reset to 0 dB.
          </p>
        </div>

        {/* Crossfade */}
        <div className="space-y-1.5 pt-3.5 border-t border-white/[0.055]">
          <div className="flex items-center justify-between text-[13px]">
            <span className="font-medium text-[#f5f5f4]">Crossfade</span>
            <span className="font-num text-xs text-[var(--accent)]">
              {settings.crossfadeSeconds === 0
                ? "Off"
                : `${settings.crossfadeSeconds.toFixed(1)}s`}
            </span>
          </div>
          <VeluneSlider
            value={settings.crossfadeSeconds}
            min={0}
            max={10}
            step={0.5}
            onChange={(v) => onUpdateSettings({ crossfadeSeconds: v })}
            ariaLabel="Crossfade duration"
          />
        </div>

        {/* Playback Speed & Pitch */}
        <div className="space-y-1.5 pt-3.5 border-t border-white/[0.055]">
          <div className="flex items-center justify-between text-[13px]">
            <span className="font-medium text-[#f5f5f4]">Playback speed</span>
            <div className="flex items-center gap-2">
              <span className="font-num text-xs text-[var(--accent)]">
                {settings.playbackSpeed.toFixed(2)}×
              </span>
              {settings.playbackSpeed !== 1.0 && (
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ playbackSpeed: 1.0 })}
                  className="text-[11px] text-[#a09d97] hover:text-[#f5f5f4] underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pill-border)] rounded"
                >
                  Reset
                </button>
              )}
            </div>
          </div>
          <VeluneSlider
            value={settings.playbackSpeed}
            min={0.5}
            max={2.0}
            step={0.05}
            onChange={(v) => onUpdateSettings({ playbackSpeed: v })}
            ariaLabel="Playback speed"
          />
          <div className="flex items-center justify-between pt-0.5">
            <span className="text-xs text-[#a09d97]">Preserve vocal pitch</span>
            <ToggleSwitch
              checked={settings.preservePitch}
              label="Preserve vocal pitch"
              onChange={(v) => onUpdateSettings({ preservePitch: v })}
            />
          </div>
        </div>

        {/* Sleep Timer */}
        <div className="space-y-2 pt-3.5 border-t border-white/[0.055]">
          <div className="flex items-center justify-between text-[13px]">
            <span className="inline-flex items-center gap-1.5 font-medium text-[#f5f5f4]">
              <Moon className="w-3.5 h-3.5 text-[#9b9994]" />
              Sleep timer
            </span>
            <span className="font-num text-xs text-[var(--accent)]">
              {sleepTimerLabel ?? "Off"}
            </span>
          </div>
          <div className="flex flex-wrap gap-1">
            <button
              type="button"
              onClick={() => {
                setSelectedSleepMins(null);
                onSetSleepTimer({ kind: "off" });
              }}
              className={`pressable px-2 py-1 rounded-full text-[11.5px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pill-border)] ${
                sleepTimer.kind === "off"
                  ? "bg-[var(--pill-bg)] text-[var(--accent)]"
                  : "bg-[#181817] text-[#a09d97] hover:text-[#f5f5f4] hover:bg-[#1f1f1d]"
              }`}
            >
              Off
            </button>

            {SLEEP_PRESET_MINUTES.map((mins) => {
              const active = sleepTimer.kind === "minutes" && selectedSleepMins === mins;
              return (
                <button
                  key={mins}
                  type="button"
                  onClick={() => {
                    setSelectedSleepMins(mins);
                    onSetSleepTimer({
                      kind: "minutes",
                      endsAtMs: Date.now() + mins * 60_000,
                    });
                  }}
                  className={`pressable px-2 py-1 rounded-full font-num text-[11.5px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pill-border)] ${
                    active
                      ? "bg-[var(--pill-bg)] text-[var(--accent)]"
                      : "bg-[#181817] text-[#a09d97] hover:text-[#f5f5f4] hover:bg-[#1f1f1d]"
                  }`}
                >
                  {mins}m
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => {
                setSelectedSleepMins(null);
                onSetSleepTimer({ kind: "end_of_track" });
              }}
              className={`pressable px-2 py-1 rounded-full text-[11.5px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pill-border)] ${
                sleepTimer.kind === "end_of_track"
                  ? "bg-[var(--pill-bg)] text-[var(--accent)]"
                  : "bg-[#181817] text-[#a09d97] hover:text-[#f5f5f4] hover:bg-[#1f1f1d]"
              }`}
            >
              End of track
            </button>
          </div>
          <p className="text-[11px] text-[#7c7973]">
            Fades volume out during the final 8 seconds before pausing.
          </p>
        </div>

        {/* Audio Output Device Picker */}
        {devicesSupported && (
          <div className="space-y-2 pt-3.5 border-t border-white/[0.055]">
            <div className="flex items-center justify-between text-[13px]">
              <span className="inline-flex items-center gap-1.5 font-medium text-[#f5f5f4]">
                <Speaker className="w-3.5 h-3.5 text-[#9b9994]" />
                Output device
              </span>
              <button
                type="button"
                onClick={() => void loadAudioDevices()}
                aria-label="Refresh audio output devices"
                className="pressable p-1 rounded-full text-[#8a8782] hover:text-[#f5f5f4] hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pill-border)]"
                title="Refresh audio devices"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>
            <select
              aria-label="Audio output device"
              value={settings.audioOutputDeviceId}
              onChange={(e) => onUpdateSettings({ audioOutputDeviceId: e.target.value })}
              style={{ colorScheme: "dark" }}
              className="w-full px-3 py-2 rounded-xl bg-[#161615] hover:bg-[#1b1b19] text-xs text-[#f5f5f4] outline-none ring-1 ring-white/[0.06] focus:ring-[var(--pill-border)] transition-colors"
            >
              <option value="" className="bg-[#161615] text-[#f5f5f4]">
                System Default
              </option>
              {outputDevices
                .filter((d) => d.deviceId && d.deviceId !== "default")
                .map((d) => (
                  <option
                    key={d.deviceId}
                    value={d.deviceId}
                    className="bg-[#161615] text-[#f5f5f4]"
                  >
                    {d.label}
                  </option>
                ))}
            </select>
          </div>
        )}
      </div>

      {/* Quiet footer link to full Settings modal */}
      <div className="shrink-0 px-5 py-2.5 border-t border-white/[0.055] bg-[#0f0f0e]">
        <button
          type="button"
          onClick={() => onOpenSettings?.()}
          disabled={!onOpenSettings}
          className="pressable w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-white/[0.03] hover:bg-white/[0.065] text-[12.5px] font-medium text-[#c2bfb9] hover:text-[#f5f5f4] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pill-border)]"
        >
          <span className="inline-flex items-center gap-2">
            <Settings className="w-3.5 h-3.5 text-[#8a8782]" />
            <span>All settings…</span>
          </span>
          <ChevronRight className="w-3.5 h-3.5 text-[#7c7973]" />
        </button>
      </div>
    </aside>
  );
}
