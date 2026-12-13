import { useState } from "react";
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat,
  Repeat1,
  Volume2,
  Volume1,
  VolumeX,
  Mic2,
  ListMusic,
  SlidersHorizontal,
  Loader2,
  ChevronUp,
  PictureInPicture2,
  Moon,
} from "lucide-react";
import type { RepeatMode, Track } from "../types/music";
import type { DualDeckAudioEngine } from "../audio/AudioEngine";
import { usePlaybackTime } from "../audio/usePlaybackTime";
import { artistNames, formatDuration } from "../api/tauri";
import {
  EqualizerBars,
  HeartLikeButton,
  VeluneMark,
  VeluneScrubber,
  VeluneSlider,
} from "./CustomControls";

interface PlayerBarProps {
  engine?: DualDeckAudioEngine | null;
  track: Track | null;
  isPlaying: boolean;
  isBuffering: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  volume: number;
  muted: boolean;
  isLiked: boolean;
  lyricsOpen: boolean;
  miniPlayerOpen: boolean;
  sleepTimerLabel: string | null;
  rightPanel: "none" | "queue" | "studio";
  eqEnabled: boolean;
  onTogglePlay: () => void;
  onQuickStart?: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleLike: () => void;
  onVolumeChange: (vol: number) => void;
  onToggleMute: () => void;
  onToggleLyrics: () => void;
  onToggleMiniPlayer: () => void;
  onToggleRightPanel: (panel: "queue" | "studio") => void;
  onOpenArtist: (browseId: string) => void;
}

export function PlayerBar({
  engine,
  track,
  isPlaying,
  isBuffering,
  shuffle,
  repeat,
  volume,
  muted,
  isLiked,
  lyricsOpen,
  miniPlayerOpen,
  sleepTimerLabel,
  rightPanel,
  eqEnabled,
  onTogglePlay,
  onQuickStart,
  onPrev,
  onNext,
  onSeek,
  onToggleShuffle,
  onCycleRepeat,
  onToggleLike,
  onVolumeChange,
  onToggleMute,
  onToggleLyrics,
  onToggleMiniPlayer,
  onToggleRightPanel,
  onOpenArtist,
}: PlayerBarProps) {
  const [prevPulse, setPrevPulse] = useState(0);
  const [nextPulse, setNextPulse] = useState(0);
  const { currentTime, duration } = usePlaybackTime(engine, !lyricsOpen);

  const effectiveDuration = duration > 0 ? duration : track?.durationSeconds ?? 0;
  const progressPct =
    effectiveDuration > 0 ? Math.max(0, Math.min(100, (currentTime / effectiveDuration) * 100)) : 0;

  return (
    <footer className="relative z-40 w-full h-[82px] shrink-0 px-5 bg-[#10100f] border-t border-white/[0.06] grid grid-cols-[minmax(220px,1fr)_minmax(300px,520px)_minmax(270px,1fr)] items-center gap-5 select-none">
      {/* Subtle left artwork ambient tint contained so hover tooltips never clip */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        {track && (
          <div
            className="absolute inset-0 transition-opacity duration-500"
            style={{
              background:
                "radial-gradient(ellipse 34% 180% at 6% 50%, rgba(var(--accent-rgb), 0.13) 0%, rgba(var(--accent-rgb), 0.035) 46%, transparent 72%)",
            }}
          />
        )}
      </div>

      {/* Crisp top-edge progress hairline */}
      <div
        className="pointer-events-none absolute inset-x-0 -top-[1px] h-[1.5px] overflow-hidden"
        aria-hidden="true"
      >
        {track && effectiveDuration > 0 && (
          <div
            className="h-full w-full origin-left"
            style={{
              transform: `scaleX(${Math.max(0, Math.min(1, progressPct / 100))})`,
              background:
                "linear-gradient(90deg, rgba(var(--accent-rgb), 0.22) 0%, rgba(var(--accent-rgb), 0.78) 100%)",
            }}
          />
        )}
      </div>

      {/* Left: Artwork + Title + Artist + Like */}
      <div className="relative z-10 flex items-center gap-3.5 min-w-0">
        {track ? (
          <>
            <button
              key={track.videoId}
              type="button"
              onClick={onToggleLyrics}
              className="track-swap pressable group relative w-12 h-12 rounded-lg overflow-hidden bg-[#1a1a18] ring-1 ring-white/[0.08] shrink-0"
              title="Expand Now Playing (L)"
              aria-label={`Open Now Playing for ${track.title}`}
            >
              <img
                src={track.thumbnail}
                alt={track.title}
                decoding="async"
                className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
              />
              <div className="absolute inset-0 bg-black/48 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity duration-150">
                <ChevronUp className="w-4 h-4 text-white" />
              </div>
            </button>

            <div key={`meta-${track.videoId}`} className="track-swap min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={onToggleLyrics}
                  className="block text-left text-[13.5px] font-medium leading-tight text-[#f5f5f4] truncate hover:underline"
                >
                  {track.title}
                </button>
                {isPlaying && <EqualizerBars playing={true} className="h-3 shrink-0" />}
              </div>
              <div className="text-[12px] leading-tight text-[#a3a099] truncate mt-1">
                {track.artists[0]?.browseId ? (
                  <button
                    type="button"
                    onClick={() => onOpenArtist(track.artists[0].browseId!)}
                    className="block text-left hover:text-[#f5f5f4] hover:underline truncate max-w-full"
                  >
                    {artistNames(track)}
                  </button>
                ) : (
                  artistNames(track)
                )}
              </div>
            </div>

            <HeartLikeButton isLiked={isLiked} onClick={onToggleLike} />
          </>
        ) : (
          <button
            type="button"
            onClick={onQuickStart}
            disabled={!onQuickStart}
            className="pressable group flex items-center gap-3 text-left disabled:cursor-default min-w-0"
          >
            <div className="w-11 h-11 rounded-lg bg-[#191917] flex items-center justify-center shrink-0">
              <VeluneMark className="w-5 h-5 text-[var(--accent)] opacity-80" />
            </div>
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-[#d8d5cf] group-hover:text-white transition-colors truncate">
                Ready to listen
              </div>
              <div className="text-[11.5px] text-[#6c6963] truncate">
                {onQuickStart ? "Click to start your mix" : "Pick any song to play"}
              </div>
            </div>
          </button>
        )}
      </div>

      {/* Center: Velune Morphing Transport + Fluid Squiggly Scrubber */}
      <div className="relative z-10 w-full flex flex-col items-center gap-1 min-w-0">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleShuffle}
            aria-label="Shuffle"
            aria-pressed={shuffle}
            className={`pressable relative w-8 h-8 rounded-lg flex items-center justify-center ${
              shuffle
                ? "text-[var(--accent)]"
                : "text-[#7c7973] hover:text-[#f5f5f4] hover:bg-white/[0.05]"
            }`}
            title="Shuffle"
          >
            <Shuffle className="w-3.5 h-3.5" />
            {shuffle && (
              <span className="absolute bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-[var(--accent)]" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setPrevPulse((n) => n + 1);
              onPrev();
            }}
            disabled={!track}
            aria-label="Previous track"
            className="pressable w-8 h-8 rounded-lg flex items-center justify-center text-[#d8d5cf] hover:text-white hover:bg-white/[0.06] disabled:opacity-30"
            title="Previous"
          >
            <SkipBack
              key={prevPulse}
              className={`w-4 h-4 fill-current ${prevPulse > 0 ? "nudge-left" : ""}`}
            />
          </button>

          {/* Material 3 Expressive circle <-> squircle morph on Play/Pause */}
          <button
            type="button"
            onClick={track ? onTogglePlay : onQuickStart}
            disabled={!track && !onQuickStart}
            aria-label={isPlaying ? "Pause" : "Play"}
            className={`pressable relative w-9 h-9 bg-[#f5f5f4] text-[#0b0b0a] shadow-[0_4px_14px_rgba(0,0,0,0.4)] flex items-center justify-center hover:brightness-95 disabled:opacity-30 transition-[border-radius,transform,filter] duration-300 ${
              isPlaying ? "rounded-[11px]" : "rounded-full"
            }`}
            style={{ transitionTimingFunction: "var(--ease-out)" }}
            title="Play / Pause (Space)"
          >
            {isBuffering ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <span className="relative w-4 h-4 flex items-center justify-center">
                <Pause
                  className={`absolute w-4 h-4 fill-current transition-[opacity,transform] duration-200 ${
                    isPlaying ? "opacity-100 scale-100" : "opacity-0 scale-75"
                  }`}
                />
                <Play
                  className={`absolute w-4 h-4 fill-current translate-x-[1px] transition-[opacity,transform] duration-200 ${
                    isPlaying ? "opacity-0 scale-75" : "opacity-100 scale-100"
                  }`}
                />
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setNextPulse((n) => n + 1);
              onNext();
            }}
            disabled={!track}
            aria-label="Next track"
            className="pressable w-8 h-8 rounded-lg flex items-center justify-center text-[#d8d5cf] hover:text-white hover:bg-white/[0.06] disabled:opacity-30"
            title="Next"
          >
            <SkipForward
              key={nextPulse}
              className={`w-4 h-4 fill-current ${nextPulse > 0 ? "nudge-right" : ""}`}
            />
          </button>

          <button
            type="button"
            onClick={onCycleRepeat}
            aria-label={`Repeat: ${repeat}`}
            aria-pressed={repeat !== "off"}
            className={`pressable relative w-8 h-8 rounded-lg flex items-center justify-center ${
              repeat !== "off"
                ? "text-[var(--accent)]"
                : "text-[#7c7973] hover:text-[#f5f5f4] hover:bg-white/[0.05]"
            }`}
            title={`Repeat: ${repeat}`}
          >
            {repeat === "one" ? (
              <Repeat1 className="w-3.5 h-3.5" />
            ) : (
              <Repeat className="w-3.5 h-3.5" />
            )}
            {repeat !== "off" && (
              <span className="absolute bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-[var(--accent)]" />
            )}
          </button>
        </div>

        <div className="w-full flex items-center gap-2.5">
          <span className="font-num text-[11px] text-[#7c7973] w-9 text-right">
            {formatDuration(currentTime)}
          </span>
          <div className="flex-1 min-w-0">
            <VeluneScrubber
              value={currentTime}
              max={effectiveDuration}
              isPlaying={isPlaying}
              disabled={!track || effectiveDuration <= 0}
              onSeek={onSeek}
              engine={engine}
            />
          </div>
          <span className="font-num text-[11px] text-[#7c7973] w-9">
            {formatDuration(effectiveDuration)}
          </span>
        </div>
      </div>

      {/* Right: Sleep badge, Mini Player, Lyrics, Queue, Sound, Volume */}
      <div className="relative z-10 flex items-center justify-end gap-1 min-w-0">
        {sleepTimerLabel && (
          <button
            type="button"
            onClick={() => onToggleRightPanel("studio")}
            className="pressable inline-flex items-center gap-1 px-2 h-7 rounded-lg bg-[var(--pill-bg)] text-[10.5px] font-num font-medium text-[var(--accent)] mr-0.5 shrink-0"
            title="Sleep timer active — click to adjust in Sound"
          >
            <Moon className="w-3 h-3" />
            <span>{sleepTimerLabel}</span>
          </button>
        )}

        <button
          type="button"
          onClick={onToggleMiniPlayer}
          aria-label="Floating Mini Player"
          aria-pressed={miniPlayerOpen}
          className={`pressable w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
            miniPlayerOpen
              ? "bg-[var(--pill-bg)] text-[var(--accent)]"
              : "text-[#9c9992] hover:text-[#f5f5f4] hover:bg-white/[0.055]"
          }`}
          title="Floating Mini Player (Ctrl+Alt+M)"
        >
          <PictureInPicture2 className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onToggleLyrics}
          disabled={!track}
          aria-label="Lyrics & Now Playing"
          aria-pressed={lyricsOpen}
          className={`pressable w-8 h-8 rounded-lg flex items-center justify-center shrink-0 disabled:opacity-30 ${
            lyricsOpen
              ? "bg-[var(--pill-bg)] text-[var(--accent)]"
              : "text-[#9c9992] hover:text-[#f5f5f4] hover:bg-white/[0.055]"
          }`}
          title="Lyrics & Now Playing (L)"
        >
          <Mic2 className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => onToggleRightPanel("queue")}
          aria-label="Queue"
          aria-pressed={rightPanel === "queue"}
          className={`pressable w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
            rightPanel === "queue"
              ? "bg-[var(--pill-bg)] text-[var(--accent)]"
              : "text-[#9c9992] hover:text-[#f5f5f4] hover:bg-white/[0.055]"
          }`}
          title="Queue (Q)"
        >
          <ListMusic className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => onToggleRightPanel("studio")}
          aria-label="Sound"
          aria-pressed={rightPanel === "studio"}
          className={`pressable relative w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
            rightPanel === "studio"
              ? "bg-[var(--pill-bg)] text-[var(--accent)]"
              : "text-[#9c9992] hover:text-[#f5f5f4] hover:bg-white/[0.055]"
          }`}
          title="Sound & Equalizer (E)"
        >
          <SlidersHorizontal className="w-4 h-4" />
          {eqEnabled && (
            <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[var(--accent)]" />
          )}
        </button>

        <span className="w-px h-4 bg-white/[0.07] mx-1.5 shrink-0" aria-hidden="true" />

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted || volume === 0 ? "Unmute" : "Mute"}
            className="pressable w-7 h-7 rounded-lg flex items-center justify-center text-[#9c9992] hover:text-[#f5f5f4] hover:bg-white/[0.055]"
            title="Mute (M)"
          >
            {muted || volume === 0 ? (
              <VolumeX className="w-4 h-4" />
            ) : volume < 0.5 ? (
              <Volume1 className="w-4 h-4" />
            ) : (
              <Volume2 className="w-4 h-4" />
            )}
          </button>
          <VeluneSlider
            value={muted ? 0 : volume}
            min={0}
            max={1}
            step={0.01}
            onChange={onVolumeChange}
            ariaLabel="Volume"
            className="w-[84px]"
          />
        </div>
      </div>
    </footer>
  );
}
