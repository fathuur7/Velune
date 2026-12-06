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

  const rightOffsetClass =
    rightPanel === "studio"
      ? "right-[384px]"
      : rightPanel === "queue"
        ? "right-[356px]"
        : "right-3";

  return (
    <div
      className={`fixed bottom-3 left-[240px] ${rightOffsetClass} z-40 pointer-events-none select-none transition-[right] duration-200`}
    >
      <footer
        className="pointer-events-auto relative overflow-hidden h-[78px] px-4 rounded-2xl bg-[#131312]/[0.97] border border-white/[0.085] flex items-center justify-between gap-5"
        style={{
          backgroundImage: track
            ? "radial-gradient(ellipse 36% 145% at 8% 100%, rgba(var(--accent-rgb), 0.16) 0%, transparent 72%)"
            : undefined,
          boxShadow:
            "inset 0 1px 0 rgba(255,255,255,0.07), 0 18px 44px rgba(0,0,0,0.72)",
        }}
      >
        {/* Top specular hairline subtly synced with playback progress */}
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-[1px]"
          style={{
            background: track
              ? `linear-gradient(90deg, rgba(var(--accent-rgb), 0.14) 0%, rgba(var(--accent-rgb), 0.56) ${Math.max(12, Math.min(88, progressPct))}%, rgba(255,255,255,0.06) 100%)`
              : "linear-gradient(90deg, transparent 10%, rgba(255,255,255,0.14) 50%, transparent 90%)",
          }}
        />

        {/* Left: Artwork + Title + Artist + Like */}
        <div className="relative z-10 flex items-center gap-3 w-[280px] min-w-0">
          {track ? (
            <>
              <button
                key={track.videoId}
                type="button"
                onClick={onToggleLyrics}
                className="track-swap pressable group relative w-12 h-12 rounded-xl overflow-hidden bg-[#222220] ring-1 ring-white/[0.12] shadow-[0_8px_20px_rgba(0,0,0,0.45)] shrink-0"
                title="Expand Now Playing (L)"
              >
                <img
                  src={track.thumbnail}
                  alt={track.title}
                  decoding="async"
                  className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                />
                <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity duration-150">
                  <ChevronUp className="w-4 h-4 text-white" />
                </div>
              </button>

              <div key={`meta-${track.videoId}`} className="track-swap min-w-0 flex-1">
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={onToggleLyrics}
                    className="block text-left text-[13.5px] font-medium text-[#f5f5f4] truncate hover:underline"
                  >
                    {track.title}
                  </button>
                  {isPlaying && <EqualizerBars playing={true} className="h-3 shrink-0" />}
                </div>
                <div className="text-xs text-[#a09d97] truncate mt-0.5">
                  {track.artists[0]?.browseId ? (
                    <button
                      type="button"
                      onClick={() => onOpenArtist(track.artists[0].browseId!)}
                      className="hover:text-[#f5f5f4] hover:underline truncate"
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
              className="pressable group flex items-center gap-3 text-left disabled:cursor-default"
            >
              <div
                className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0 velune-specular"
                style={{
                  background: "var(--pill-bg)",
                  border: "1px solid var(--pill-border)",
                }}
              >
                <VeluneMark className="w-5 h-5 text-[var(--accent)] opacity-85" />
              </div>
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-[#d6d3ce] group-hover:text-white transition-colors">
                  Ready to listen
                </div>
                <div className="text-[11.5px] text-[#66635e] truncate">
                  {onQuickStart ? "Click to start your mix" : "Pick any song to play"}
                </div>
              </div>
            </button>
          )}
        </div>

        {/* Center: Velune Morphing Transport + Fluid Squiggly Scrubber */}
        <div className="relative z-10 flex-1 max-w-xl flex flex-col items-center gap-1">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onToggleShuffle}
              className={`pressable p-1.5 rounded-full ${
                shuffle
                  ? "text-[var(--accent)]"
                  : "text-[#66635e] hover:text-[#f5f5f4]"
              }`}
              title="Shuffle"
            >
              <Shuffle className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => {
                setPrevPulse((n) => n + 1);
                onPrev();
              }}
              disabled={!track}
              className="pressable p-1.5 rounded-xl text-[#d6d3ce] hover:text-white hover:bg-white/[0.07] disabled:opacity-30"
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
              className={`pressable relative w-9 h-9 bg-[#f5f5f4] text-[#0b0b0b] shadow-[0_6px_18px_rgba(0,0,0,0.45)] flex items-center justify-center hover:brightness-95 disabled:opacity-30 transition-[border-radius,transform,filter] duration-300 ${
                isPlaying ? "rounded-[12px]" : "rounded-full"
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
                    className={`absolute w-4 h-4 fill-current ml-0.5 transition-[opacity,transform] duration-200 ${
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
              className="pressable p-1.5 rounded-xl text-[#d6d3ce] hover:text-white hover:bg-white/[0.07] disabled:opacity-30"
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
              className={`pressable p-1.5 rounded-full ${
                repeat !== "off"
                  ? "text-[var(--accent)]"
                  : "text-[#66635e] hover:text-[#f5f5f4]"
              }`}
              title={`Repeat: ${repeat}`}
            >
              {repeat === "one" ? (
                <Repeat1 className="w-3.5 h-3.5" />
              ) : (
                <Repeat className="w-3.5 h-3.5" />
              )}
            </button>
          </div>

          <div className="w-full flex items-center gap-2.5">
            <span className="font-num text-[11px] text-[#66635e] w-9 text-right">
              {formatDuration(currentTime)}
            </span>
            <div className="flex-1">
              <VeluneScrubber
                value={currentTime}
                max={effectiveDuration}
                isPlaying={isPlaying}
                disabled={!track || effectiveDuration <= 0}
                onSeek={onSeek}
                engine={engine}
              />
            </div>
            <span className="font-num text-[11px] text-[#66635e] w-9">
              {formatDuration(effectiveDuration)}
            </span>
          </div>
        </div>

        {/* Right: Sleep badge, Mini Player, Lyrics, Queue, Studio, Volume */}
        <div className="relative z-10 flex items-center justify-end gap-1 w-[290px]">
          {sleepTimerLabel && (
            <button
              type="button"
              onClick={() => onToggleRightPanel("studio")}
              className="pressable inline-flex items-center gap-1 px-2 py-1 rounded-full bg-[var(--pill-bg)] border border-[var(--pill-border)] text-[10.5px] font-num font-medium text-[var(--accent)] mr-0.5"
              title="Sleep timer active — click to adjust in Audio Studio"
            >
              <Moon className="w-3 h-3" />
              <span>{sleepTimerLabel}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onToggleMiniPlayer}
            className={`pressable p-2 rounded-full ${
              miniPlayerOpen
                ? "bg-[var(--pill-bg)] text-[var(--accent)]"
                : "text-[#a09d97] hover:text-[#f5f5f4] hover:bg-white/[0.06]"
            }`}
            title="Floating Mini Player (Ctrl+Alt+M)"
          >
            <PictureInPicture2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onToggleLyrics}
            disabled={!track}
            className={`pressable p-2 rounded-full disabled:opacity-30 ${
              lyricsOpen
                ? "bg-[var(--pill-bg)] text-[var(--accent)]"
                : "text-[#a09d97] hover:text-[#f5f5f4] hover:bg-white/[0.06]"
            }`}
            title="Lyrics & Now Playing (L)"
          >
            <Mic2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => onToggleRightPanel("queue")}
            className={`pressable p-2 rounded-full ${
              rightPanel === "queue"
                ? "bg-[var(--pill-bg)] text-[var(--accent)]"
                : "text-[#a09d97] hover:text-[#f5f5f4] hover:bg-white/[0.06]"
            }`}
            title="Queue (Q)"
          >
            <ListMusic className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => onToggleRightPanel("studio")}
            className={`pressable relative p-2 rounded-full ${
              rightPanel === "studio"
                ? "bg-[var(--pill-bg)] text-[var(--accent)]"
                : "text-[#a09d97] hover:text-[#f5f5f4] hover:bg-white/[0.06]"
            }`}
            title="Audio Studio (E)"
          >
            <SlidersHorizontal className="w-4 h-4" />
            {eqEnabled && (
              <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[var(--accent)]" />
            )}
          </button>

          <div className="flex items-center gap-1.5 pl-2 ml-1">
            <button
              type="button"
              onClick={onToggleMute}
              className="pressable p-1.5 rounded-full text-[#a09d97] hover:text-[#f5f5f4]"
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
              className="w-20"
            />
          </div>
        </div>
      </footer>
    </div>
  );
}
