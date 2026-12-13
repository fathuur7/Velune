import { useEffect, useState } from "react";
import { emit, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Heart,
  Maximize2,
  X,
  Music2,
} from "lucide-react";
import type { MiniPlayerPayload } from "../types/music";
import { api, artistNames, formatDuration } from "../api/tauri";

const INITIAL_STATE: MiniPlayerPayload = {
  track: null,
  isPlaying: false,
  isLiked: false,
  currentTime: 0,
  duration: 0,
  activeLyric: null,
  activeRomanized: null,
  accentRgb: "238, 178, 166",
};

export function MiniPlayer() {
  const [state, setState] = useState<MiniPlayerPayload>(INITIAL_STATE);

  useEffect(() => {
    document.documentElement.style.backgroundColor = "#0d0d0c";
    document.body.style.backgroundColor = "#0d0d0c";

    let active = true;
    const unlistenPromise = listen<MiniPlayerPayload>("mini-player-state", (ev) => {
      if (active && ev.payload) {
        setState(ev.payload);
      }
    });

    // Ask the main window for an immediate snapshot once ready (plus one brief retry)
    const requestSnapshot = () => {
      void emit("mini-player-action", { type: "request-state" }).catch(() => {});
    };
    requestSnapshot();
    const retryId = window.setTimeout(requestSnapshot, 250);

    return () => {
      active = false;
      window.clearTimeout(retryId);
      void unlistenPromise.then((fn) => fn());
    };
  }, []);

  const sendAction = (type: string, value?: number) => {
    void emit("mini-player-action", { type, value });
  };

  const handleClose = () => {
    void getCurrentWindow().close();
  };

  const handleExpand = () => {
    void api.focusMainWindow();
  };

  const pct =
    state.duration > 0
      ? Math.max(0, Math.min(100, (state.currentTime / state.duration) * 100))
      : 0;

  return (
    <div
      data-tauri-drag-region
      className="w-screen h-screen overflow-hidden select-none bg-[#0d0d0c] text-[#f5f5f4] flex flex-col justify-between border border-white/[0.1]"
      style={{
        backgroundImage: `radial-gradient(ellipse 72% 110% at 12% 20%, rgba(${state.accentRgb}, 0.22) 0%, transparent 72%)`,
      }}
    >
      {/* Top Row: Cover + Track Info + Window Actions */}
      <div data-tauri-drag-region className="flex items-center gap-3 px-3 pt-2.5">
        <div
          data-tauri-drag-region
          className="w-14 h-14 rounded-xl overflow-hidden bg-[#1b1b1a] ring-1 ring-white/[0.12] shrink-0 flex items-center justify-center"
        >
          {state.track?.thumbnail ? (
            <img
              src={state.track.thumbnail}
              alt={state.track.title}
              className="w-full h-full object-cover pointer-events-none"
            />
          ) : (
            <Music2 className="w-5 h-5 text-white/35" />
          )}
        </div>

        <div data-tauri-drag-region className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div data-tauri-drag-region className="min-w-0 flex-1">
              <div
                data-tauri-drag-region
                className="text-[13px] font-display font-semibold text-white truncate"
              >
                {state.track ? state.track.title : "Velune Mini"}
              </div>
              <div
                data-tauri-drag-region
                className="text-[11px] text-white/60 truncate"
              >
                {state.track ? artistNames(state.track) : "Waiting for playback…"}
              </div>
            </div>

            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={handleExpand}
                className="p-1 rounded-full text-white/55 hover:text-white hover:bg-white/[0.1] transition-colors"
                title="Open main window"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleClose}
                className="p-1 rounded-full text-white/55 hover:text-white hover:bg-white/[0.1] transition-colors"
                title="Close Mini Player"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Live single-line synced lyric (with romanized fallback/subtitle) */}
          <div
            data-tauri-drag-region
            className="mt-1 text-[11px] text-white/80 truncate min-h-[16px]"
            title={state.activeLyric ?? undefined}
          >
            {state.activeRomanized || state.activeLyric || (
              <span className="text-white/35 font-num">
                {formatDuration(state.currentTime)} / {formatDuration(state.duration)}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Controls Row */}
      <div
        data-tauri-drag-region
        className="flex items-center justify-between px-3 pb-1.5 pt-1"
      >
        <span className="font-num text-[10px] text-white/45 w-16">
          {formatDuration(state.currentTime)} / {formatDuration(state.duration)}
        </span>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!state.track}
            onClick={() => sendAction("prev")}
            className="p-1.5 rounded-full text-white/80 hover:text-white hover:bg-white/[0.1] disabled:opacity-30 transition-colors"
            title="Previous"
          >
            <SkipBack className="w-3.5 h-3.5 fill-current" />
          </button>

          <button
            type="button"
            disabled={!state.track}
            onClick={() => sendAction("toggle-play")}
            className="w-7 h-7 rounded-full bg-white text-[#0b0b0b] flex items-center justify-center hover:brightness-95 disabled:opacity-30 transition-transform active:scale-95"
            title="Play / Pause"
          >
            {state.isPlaying ? (
              <Pause className="w-3.5 h-3.5 fill-current" />
            ) : (
              <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
            )}
          </button>

          <button
            type="button"
            disabled={!state.track}
            onClick={() => sendAction("next")}
            className="p-1.5 rounded-full text-white/80 hover:text-white hover:bg-white/[0.1] disabled:opacity-30 transition-colors"
            title="Next"
          >
            <SkipForward className="w-3.5 h-3.5 fill-current" />
          </button>
        </div>

        <div className="w-16 flex justify-end">
          <button
            type="button"
            disabled={!state.track}
            onClick={() => sendAction("toggle-like")}
            className={`p-1.5 rounded-full transition-colors disabled:opacity-30 ${
              state.isLiked
                ? "text-[#f29898]"
                : "text-white/55 hover:text-white hover:bg-white/[0.1]"
            }`}
            title={state.isLiked ? "Unlike" : "Like"}
          >
            <Heart className={`w-3.5 h-3.5 ${state.isLiked ? "fill-current" : ""}`} />
          </button>
        </div>
      </div>

      {/* Slim Interactive Bottom Progress Bar */}
      <div
        role="slider"
        aria-label="Playback progress"
        aria-valuemin={0}
        aria-valuemax={Math.round(state.duration)}
        aria-valuenow={Math.round(state.currentTime)}
        onClick={(e) => {
          if (!state.track || state.duration <= 0) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
          sendAction("seek", ratio * state.duration);
        }}
        className="w-full h-1.5 bg-white/[0.08] cursor-pointer group"
      >
        <div
          className="h-full transition-[width] duration-200"
          style={{
            width: `${pct}%`,
            backgroundColor: `rgb(${state.accentRgb})`,
          }}
        />
      </div>
    </div>
  );
}
