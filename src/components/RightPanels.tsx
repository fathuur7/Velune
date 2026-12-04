import {
  X,
  Trash2,
  ArrowUp,
  ArrowDown,
  Play,
  RotateCcw,
  Radio,
} from "lucide-react";
import {
  EQ_FREQUENCIES,
  EQ_PRESETS,
  type AppSettings,
  type ResolvedStreamInfo,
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
  onClose: () => void;
  onSelectIndex: (idx: number) => void;
  onMoveItem: (from: number, to: number) => void;
  onRemoveIndex: (idx: number) => void;
  onClearUpcoming: () => void;
  onRefreshRadio: () => void;
}) {
  const current = queueIndex >= 0 ? queue[queueIndex] : null;
  const upcoming = queueIndex >= 0 ? queue.slice(queueIndex + 1) : queue;

  return (
    <aside className="drawer-enter w-[344px] shrink-0 h-full flex flex-col bg-[#0f0f0e] border-l border-white/[0.06] z-30">
      <div className="px-5 py-4 flex items-center justify-between">
        <div>
          <h2 className="font-display font-semibold text-base text-[#f5f5f4]">
            Up next
          </h2>
          <p className="text-xs text-[#63615c]">{queue.length} tracks</p>
        </div>
        <div className="flex items-center gap-1">
          {current && (
            <button
              type="button"
              onClick={onRefreshRadio}
              disabled={radioLoading}
              className="pressable p-2 rounded-full text-[#9b9994] hover:text-[#f5f5f4] hover:bg-white/[0.06]"
              title="Add similar songs"
            >
              <Radio className={`w-4 h-4 ${radioLoading ? "animate-pulse text-[var(--accent)]" : ""}`} />
            </button>
          )}
          {upcoming.length > 0 && (
            <button
              type="button"
              onClick={onClearUpcoming}
              className="pressable p-2 rounded-full text-[#9b9994] hover:text-[#e98c8c] hover:bg-white/[0.06]"
              title="Clear upcoming"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="pressable p-2 rounded-full text-[#9b9994] hover:text-[#f5f5f4] hover:bg-white/[0.06]"
            title="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-3 pb-28 space-y-5">
        {current && (
          <div className="space-y-1.5">
            <div className="px-2.5 text-xs text-[#63615c]">Playing</div>
            <div className="flex items-center gap-3 p-2.5 rounded-2xl bg-[var(--pill-bg)]">
              <img
                src={current.thumbnail}
                alt={current.title}
                className="w-11 h-11 rounded-lg object-cover shrink-0"
              />
              <div className="min-w-0 flex-1">
                <div className="text-[13.5px] font-medium text-[var(--accent)] truncate">
                  {current.title}
                </div>
                <div className="text-xs text-[#9b9994] truncate">{artistNames(current)}</div>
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
          <div className="px-2.5 text-xs text-[#63615c]">
            Next ({upcoming.length})
          </div>
          {upcoming.length === 0 ? (
            <p className="px-2.5 py-6 text-xs text-[#63615c] text-center">
              Queue is empty. Play a song or tap Radio above to keep listening.
            </p>
          ) : (
            upcoming.map((track, offset) => {
              const absIdx = queueIndex >= 0 ? queueIndex + 1 + offset : offset;
              return (
                <div
                  key={`${track.videoId}-${absIdx}`}
                  className="group flex items-center gap-2.5 p-2 rounded-xl hover:bg-white/[0.045] transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => onSelectIndex(absIdx)}
                    className="relative w-10 h-10 rounded-lg overflow-hidden bg-[#1d1d1c] shrink-0"
                  >
                    <img
                      src={track.thumbnail}
                      alt={track.title}
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                      <Play className="w-3.5 h-3.5 text-white fill-white" />
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onSelectIndex(absIdx)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="text-[13px] font-medium text-[#f5f5f4] truncate">
                      {track.title}
                    </div>
                    <div className="text-[11.5px] text-[#9b9994] truncate font-num">
                      {artistNames(track)} · {formatDuration(track.durationSeconds)}
                    </div>
                  </button>

                  <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                    {offset > 0 && (
                      <button
                        type="button"
                        onClick={() => onMoveItem(absIdx, absIdx - 1)}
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
                        className="p-1 rounded-full hover:bg-white/10 text-[#9b9994] hover:text-white"
                        title="Move down"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onRemoveIndex(absIdx)}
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
  onChange,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`pressable relative w-10 h-6 rounded-full shrink-0 transition-colors duration-200 ${
        checked ? "bg-[var(--accent)]" : "bg-white/[0.14]"
      }`}
    >
      <span
        className={`absolute top-1 left-1 w-4 h-4 rounded-full transition-transform duration-200 ${
          checked ? "translate-x-4 bg-[#0b0b0b]" : "translate-x-0 bg-[#d6d3ce]"
        }`}
      />
    </button>
  );
}

export function AudioStudioPanel({
  engine,
  isPlaying,
  streamInfo,
  settings,
  onUpdateSettings,
  onClose,
}: {
  engine: DualDeckAudioEngine;
  isPlaying: boolean;
  streamInfo: ResolvedStreamInfo | null;
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onClose: () => void;
}) {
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

  return (
    <aside className="drawer-enter w-[372px] shrink-0 h-full flex flex-col bg-[#0f0f0e] border-l border-white/[0.06] z-30">
      <div className="px-5 py-4 flex items-center justify-between">
        <div>
          <h2 className="font-display font-semibold text-base text-[#f5f5f4]">
            Sound
          </h2>
          <p className="text-xs text-[#63615c]">
            {streamInfo
              ? `${streamInfo.mimeType.replace("audio/", "").toUpperCase()}${
                  streamInfo.bitrateKbps ? ` · ${streamInfo.bitrateKbps} kbps` : ""
                }${streamInfo.source === "cache" ? " · Offline" : ""}`
              : "Equalizer & playback"}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="pressable p-2 rounded-full text-[#9b9994] hover:text-[#f5f5f4] hover:bg-white/[0.06]"
          title="Close"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-5 pb-28 space-y-7">
        {/* Clean spectrum monitor */}
        <div className="p-3.5 rounded-2xl bg-[#161615]">
          <SpectrumCanvas engine={engine} isPlaying={isPlaying} height={52} barCount={32} />
        </div>

        {/* 10-Band Custom Fader Equalizer */}
        <div className="space-y-3.5">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-[#f5f5f4]">Equalizer</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => applyPreset("Flat")}
                className="pressable p-1.5 rounded-full text-[#63615c] hover:text-[#f5f5f4] hover:bg-white/[0.06]"
                title="Reset flat"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              <ToggleSwitch
                checked={settings.eqEnabled}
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
                className={`pressable px-3 py-1 rounded-full text-xs font-medium ${
                  settings.eqPreset === preset
                    ? "bg-[var(--pill-bg)] text-[var(--accent)]"
                    : "bg-[#181817] text-[#9b9994] hover:text-[#f5f5f4]"
                }`}
              >
                {preset}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-10 gap-0.5 px-2 py-4 rounded-2xl bg-[#161615]">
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
          <p className="text-[11px] text-[#63615c]">
            Double-click any band to reset to 0 dB.
          </p>
        </div>

        {/* Crossfade */}
        <div className="space-y-2.5 pt-4 border-t border-white/[0.06]">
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

        {/* Playback Speed */}
        <div className="space-y-2.5 pt-4 border-t border-white/[0.06]">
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
                  className="text-[11px] text-[#9b9994] hover:text-white underline"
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
          <div className="flex items-center justify-between pt-1">
            <span className="text-xs text-[#9b9994]">Preserve vocal pitch</span>
            <ToggleSwitch
              checked={settings.preservePitch}
              onChange={(v) => onUpdateSettings({ preservePitch: v })}
            />
          </div>
        </div>

        {/* Clean switches */}
        <div className="space-y-4 pt-4 border-t border-white/[0.06]">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-[13px] font-medium text-[#f5f5f4]">
                Normalize volume
              </div>
              <div className="text-[11.5px] text-[#63615c]">
                Keep track loudness consistent
              </div>
            </div>
            <ToggleSwitch
              checked={settings.loudnessNormalization}
              onChange={(v) => onUpdateSettings({ loudnessNormalization: v })}
            />
          </div>

          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-[13px] font-medium text-[#f5f5f4]">
                Auto-cache played tracks
              </div>
              <div className="text-[11.5px] text-[#63615c]">
                Up to {settings.maxCacheMb} MB on disk
              </div>
            </div>
            <ToggleSwitch
              checked={settings.autoCache}
              onChange={(v) => onUpdateSettings({ autoCache: v })}
            />
          </div>

          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-[13px] font-medium text-[#f5f5f4]">
                Dynamic cover theme
              </div>
              <div className="text-[11.5px] text-[#63615c]">
                Tint surfaces from the active artwork
              </div>
            </div>
            <ToggleSwitch
              checked={settings.dynamicTheme}
              onChange={(v) => onUpdateSettings({ dynamicTheme: v })}
            />
          </div>

          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-[13px] font-medium text-[#f5f5f4]">
                Keep playing in tray when closed
              </div>
              <div className="text-[11.5px] text-[#63615c]">
                Hide to System Tray on close; quit from tray menu
              </div>
            </div>
            <ToggleSwitch
              checked={settings.minimizeToTray}
              onChange={(v) => onUpdateSettings({ minimizeToTray: v })}
            />
          </div>
        </div>
      </div>
    </aside>
  );
}
