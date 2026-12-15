import { useCallback, useEffect, useRef, useState } from "react";
import { emit, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Heart,
  Maximize2,
  Minimize2,
  X,
  Music2,
  Film,
  Loader2,
  RotateCcw,
} from "lucide-react";
import type {
  MiniPlayerPayload,
  ResolvedVideoInfo,
  SponsorSegment,
} from "../types/music";
import { api, artistNames, formatDuration } from "../api/tauri";
import {
  computeAutoMvOffsetSec,
  computeVideoCorrection,
  mapAudioToVideoTime,
} from "../utils/videoSync";
import {
  MINI_COMPACT_DEFAULT_WIDTH,
  MINI_COMPACT_HEIGHT,
  MINI_MV_MIN_HEIGHT,
  MINI_MV_MIN_WIDTH,
  clampMiniCompactWidth,
  clampMiniMvSize,
  getMiniMvPresetLabel,
  getNextMiniMvPreset,
  loadSavedCompactWidth,
  loadSavedMiniMvSize,
  saveCompactWidth,
  saveMiniMvSize,
  type MiniSize,
} from "../utils/miniPlayerSize";

const INITIAL_STATE: MiniPlayerPayload = {
  track: null,
  isPlaying: false,
  isLiked: false,
  currentTime: 0,
  duration: 0,
  playbackSpeed: 1.0,
  emittedAtMs: 0,
  activeLyric: null,
  activeRomanized: null,
  accentRgb: "238, 178, 166",
};

interface ClockAnchor {
  audioTime: number;
  atMs: number;
  isPlaying: boolean;
  speed: number;
}

export function MiniPlayer() {
  const [state, setState] = useState<MiniPlayerPayload>(INITIAL_STATE);
  const [videoMode, setVideoMode] = useState(false);
  const [videoQuality, setVideoQuality] = useState<480 | 720 | 1080>(480);
  const [videoInfo, setVideoInfo] = useState<ResolvedVideoInfo | null>(null);
  const [videoLoading, setVideoLoading] = useState(false);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [videoRetrySeq, setVideoRetrySeq] = useState(0);
  const [mvSegments, setMvSegments] = useState<SponsorSegment[]>([]);
  const [mvWidth, setMvWidth] = useState<number>(() => loadSavedMiniMvSize().width);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const mvSegmentsRef = useRef<SponsorSegment[]>([]);
  const mvSizeRef = useRef<MiniSize>(loadSavedMiniMvSize());
  const compactWidthRef = useRef<number>(loadSavedCompactWidth());
  const videoModeRef = useRef(false);
  const modeSwitchGuardUntilRef = useRef(0);
  const lastVideoSeekAtRef = useRef(0);
  const lastSyncedAudioRef = useRef(0);
  const syncVideoNowRef = useRef<(forceSeek?: boolean) => void>(() => {});
  const clockRef = useRef<ClockAnchor>({
    audioTime: 0,
    atMs: performance.now(),
    isPlaying: false,
    speed: 1.0,
  });

  mvSegmentsRef.current = mvSegments;
  videoModeRef.current = videoMode;

  const getEstimatedAudioTime = useCallback(() => {
    const c = clockRef.current;
    if (!c.isPlaying) return c.audioTime;
    const elapsedSec = Math.max(0, (performance.now() - c.atMs) / 1000);
    return c.audioTime + elapsedSec * c.speed;
  }, []);

  const syncVideoNow = useCallback(
    (forceSeek = false) => {
      const video = videoRef.current;
      if (!video || !videoInfo) return;

      const anchor = clockRef.current;
      const audioTime = getEstimatedAudioTime();
      const baseRate = anchor.speed || 1.0;
      const vidDur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;

      const mapped = mapAudioToVideoTime(
        audioTime,
        mvSegmentsRef.current,
        videoInfo.isCounterpart,
        0
      );
      const targetTime = vidDur > 0 ? Math.min(mapped, Math.max(0, vidDur - 0.15)) : mapped;

      const audioJump = Math.abs(audioTime - lastSyncedAudioRef.current) > 1.0;
      lastSyncedAudioRef.current = audioTime;

      if (document.hidden || !anchor.isPlaying) {
        if (!video.paused) video.pause();
        if (
          (forceSeek || audioJump) &&
          video.readyState >= 2 &&
          !video.seeking &&
          Math.abs(video.currentTime - targetTime) > 0.35
        ) {
          video.currentTime = targetTime;
          lastVideoSeekAtRef.current = performance.now();
        }
        return;
      }

      if (video.seeking || video.readyState < 2) {
        return;
      }

      const signedDrift = targetTime - video.currentTime;
      const now = performance.now();
      const canHardSeek = audioJump || forceSeek || now - lastVideoSeekAtRef.current > 1600;
      const correction = computeVideoCorrection({
        signedDrift,
        baseRate,
        currentRate: video.playbackRate,
        forceSeek,
        audioJump,
        canHardSeek,
      });

      if (correction.action === "seek") {
        video.currentTime = targetTime;
        lastVideoSeekAtRef.current = now;
        if (Math.abs(video.playbackRate - baseRate) > 0.005) {
          video.playbackRate = baseRate;
        }
      } else if (Math.abs(video.playbackRate - correction.playbackRate) > 0.005) {
        video.playbackRate = correction.playbackRate;
      }

      if (video.paused && (vidDur === 0 || targetTime < vidDur - 0.25)) {
        void video.play().catch(() => {});
      }
    },
    [videoInfo, getEstimatedAudioTime]
  );
  syncVideoNowRef.current = syncVideoNow;

  // Subscribe once to main window playback snapshots
  useEffect(() => {
    document.documentElement.style.backgroundColor = "#0d0d0c";
    document.body.style.backgroundColor = "#0d0d0c";

    let active = true;
    const unlistenPromise = listen<MiniPlayerPayload>("mini-player-state", (ev) => {
      if (!active || !ev.payload) return;
      const p = ev.payload;
      const speed =
        typeof p.playbackSpeed === "number" && Number.isFinite(p.playbackSpeed) && p.playbackSpeed > 0
          ? p.playbackSpeed
          : 1.0;
      const transitSec =
        p.isPlaying && typeof p.emittedAtMs === "number" && p.emittedAtMs > 0
          ? Math.max(0, Math.min(250, Date.now() - p.emittedAtMs)) / 1000
          : 0;
      const prevAnchor = clockRef.current;
      const adjustedTime = Math.max(0, p.currentTime + transitSec * speed);
      const jumped = Math.abs(adjustedTime - getEstimatedAudioTime()) > 0.9;
      const playChanged = prevAnchor.isPlaying !== p.isPlaying;

      clockRef.current = {
        audioTime: adjustedTime,
        atMs: performance.now(),
        isPlaying: p.isPlaying,
        speed,
      };
      setState(p);

      if (jumped || playChanged) {
        // Defer one frame so videoRef sees updated state immediately
        window.requestAnimationFrame(() => syncVideoNowRef.current(jumped));
      }
    });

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
  }, [getEstimatedAudioTime]);

  // Resolve Official MV stream + SponsorBlock intro/skit offsets while in MV mode
  const activeTrackId = state.track?.videoId ?? null;
  const activeTrackRef = useRef(state.track);
  activeTrackRef.current = state.track;

  useEffect(() => {
    if (!videoMode || !activeTrackId || !activeTrackRef.current) {
      setVideoInfo(null);
      setVideoError(null);
      setVideoLoading(false);
      setMvSegments([]);
      return;
    }

    let cancelled = false;
    const targetTrack = activeTrackRef.current;
    setVideoLoading(true);
    setVideoError(null);
    setVideoInfo(null);
    setMvSegments([]);

    void api
      .resolveTrackVideo(targetTrack, videoQuality)
      .then((res) => {
        if (cancelled) return;
        setVideoInfo(res);
        if (res.isCounterpart) {
          void api
            .getSponsorSegments(res.videoId)
            .then((segs) => {
              if (!cancelled) setMvSegments(segs);
            })
            .catch(() => {});
        }
      })
      .catch((err) => {
        if (cancelled) return;
        const msg = String(err);
        setVideoError(
          msg.toLowerCase().includes("no music video")
            ? "No music video available for this track"
            : "Could not load music video"
        );
      })
      .finally(() => {
        if (!cancelled) setVideoLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [videoMode, activeTrackId, videoQuality, videoRetrySeq]);

  // Explicitly release WebView2 hardware video decoder when leaving MV mode or switching streams
  useEffect(() => {
    const v = videoRef.current;
    return () => {
      if (v) {
        v.pause();
        v.removeAttribute("src");
        v.load();
      }
    };
  }, [videoMode, videoInfo?.streamUrl, videoRetrySeq]);

  // Steady 200ms drift-lock loop while MV video is active
  useEffect(() => {
    if (!videoMode || !videoInfo || videoError) return;
    lastVideoSeekAtRef.current = 0;
    lastSyncedAudioRef.current = getEstimatedAudioTime();
    syncVideoNow(true);

    const id = window.setInterval(() => syncVideoNow(false), 200);
    return () => window.clearInterval(id);
  }, [videoMode, videoInfo, videoError, mvSegments, getEstimatedAudioTime, syncVideoNow]);

  // Restore saved compact width on open and persist manual edge/corner resizes
  useEffect(() => {
    if (compactWidthRef.current !== MINI_COMPACT_DEFAULT_WIDTH) {
      modeSwitchGuardUntilRef.current = performance.now() + 350;
      void api
        .setMiniPlayerMode(false, compactWidthRef.current, MINI_COMPACT_HEIGHT)
        .catch(() => {});
    }

    let timer: number | null = null;
    const handleWindowResize = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        if (performance.now() < modeSwitchGuardUntilRef.current) return;
        const w = Math.round(window.innerWidth);
        const h = Math.round(window.innerHeight);
        if (videoModeRef.current) {
          if (w >= MINI_MV_MIN_WIDTH && h >= MINI_MV_MIN_HEIGHT) {
            const clamped = clampMiniMvSize(w, h);
            mvSizeRef.current = clamped;
            setMvWidth(clamped.width);
            saveMiniMvSize(clamped);
          }
        } else if (w >= MINI_MV_MIN_WIDTH && h <= 180) {
          const clampedW = clampMiniCompactWidth(w);
          compactWidthRef.current = clampedW;
          saveCompactWidth(clampedW);
        }
      }, 180);
    };

    window.addEventListener("resize", handleWindowResize);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      window.removeEventListener("resize", handleWindowResize);
    };
  }, []);

  const toggleVideoMode = () => {
    const next = !videoMode;
    modeSwitchGuardUntilRef.current = performance.now() + 350;
    setVideoMode(next);
    if (next) {
      const saved = mvSizeRef.current;
      setMvWidth(saved.width);
      void api.setMiniPlayerMode(true, saved.width, saved.height).catch(() => {});
    } else {
      void api
        .setMiniPlayerMode(false, compactWidthRef.current, MINI_COMPACT_HEIGHT)
        .catch(() => {});
    }
  };

  const cycleMvSize = () => {
    const next = getNextMiniMvPreset(mvWidth);
    modeSwitchGuardUntilRef.current = performance.now() + 350;
    mvSizeRef.current = { width: next.width, height: next.height };
    setMvWidth(next.width);
    saveMiniMvSize(mvSizeRef.current);
    void api.setMiniPlayerMode(true, next.width, next.height).catch(() => {});
  };

  const cycleVideoQuality = () => {
    setVideoQuality((q) => (q === 480 ? 720 : q === 720 ? 1080 : 480));
  };

  const startResize =
    (direction: Parameters<ReturnType<typeof getCurrentWindow>["startResizeDragging"]>[0]) =>
    (e: React.MouseEvent) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      void getCurrentWindow().startResizeDragging(direction).catch(() => {});
    };

  const sendAction = (type: string, value?: number) => {
    void emit("mini-player-action", { type, value });
  };

  const handleClose = () => {
    const v = videoRef.current;
    if (v) {
      v.pause();
      v.removeAttribute("src");
      v.load();
    }
    void getCurrentWindow().close();
  };

  const handleExpand = () => {
    void api.focusMainWindow();
  };

  const pct =
    state.duration > 0
      ? Math.max(0, Math.min(100, (state.currentTime / state.duration) * 100))
      : 0;

  const autoOffsetSec =
    videoMode && videoInfo
      ? computeAutoMvOffsetSec(state.currentTime, mvSegments, videoInfo.isCounterpart)
      : 0;

  const lyricDisplay = state.activeRomanized || state.activeLyric;

  const handleSeekClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!state.track || state.duration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const targetSec = ratio * state.duration;
    clockRef.current = {
      ...clockRef.current,
      audioTime: targetSec,
      atMs: performance.now(),
    };
    sendAction("seek", targetSec);
    if (videoMode) {
      window.requestAnimationFrame(() => syncVideoNow(true));
    }
  };

  const mvPresetLabel = getMiniMvPresetLabel(mvWidth);

  // --- MV / Picture-in-Picture Mode (Resizable, default 384 x 310) ---
  if (videoMode) {
    return (
      <div
        data-tauri-drag-region
        className="relative w-screen h-screen overflow-hidden select-none bg-[#0d0d0c] text-[#f5f5f4] flex flex-col border border-white/[0.1]"
        style={{
          backgroundImage: `radial-gradient(ellipse 80% 70% at 15% 100%, rgba(${state.accentRgb}, 0.18) 0%, transparent 72%)`,
        }}
      >
        {/* Frameless 8-direction resize handles */}
        <div
          aria-hidden="true"
          data-resize-handle="North"
          onMouseDown={startResize("North")}
          className="fixed top-0 left-2 right-2 h-1 z-30 cursor-ns-resize"
        />
        <div
          aria-hidden="true"
          data-resize-handle="South"
          onMouseDown={startResize("South")}
          className="fixed bottom-0 left-2 right-3.5 h-[3px] z-30 cursor-ns-resize"
        />
        <div
          aria-hidden="true"
          data-resize-handle="West"
          onMouseDown={startResize("West")}
          className="fixed top-2 bottom-2 left-0 w-1.5 z-30 cursor-ew-resize"
        />
        <div
          aria-hidden="true"
          data-resize-handle="East"
          onMouseDown={startResize("East")}
          className="fixed top-2 bottom-3.5 right-0 w-1.5 z-30 cursor-ew-resize"
        />
        <div
          aria-hidden="true"
          data-resize-handle="NorthWest"
          onMouseDown={startResize("NorthWest")}
          className="fixed top-0 left-0 w-2.5 h-2.5 z-40 cursor-nwse-resize"
        />
        <div
          aria-hidden="true"
          data-resize-handle="NorthEast"
          onMouseDown={startResize("NorthEast")}
          className="fixed top-0 right-0 w-2 h-2 z-40 cursor-nesw-resize"
        />
        <div
          aria-hidden="true"
          data-resize-handle="SouthWest"
          onMouseDown={startResize("SouthWest")}
          className="fixed bottom-0 left-0 w-2.5 h-2.5 z-40 cursor-nesw-resize"
        />
        <div
          role="presentation"
          title="Drag corner to resize"
          data-resize-handle="SouthEast"
          onMouseDown={startResize("SouthEast")}
          className="fixed bottom-0 right-0 w-3.5 h-3.5 z-40 cursor-nwse-resize flex items-end justify-end p-[2px] opacity-45 hover:opacity-100 transition-opacity"
        >
          <svg
            width="8"
            height="8"
            viewBox="0 0 8 8"
            className="text-white/75 pointer-events-none"
            fill="none"
          >
            <path d="M7 1L1 7M7 4.2L4.2 7" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          </svg>
        </div>

        {/* Responsive Official Music Video Stage */}
        <div
          data-tauri-drag-region
          className="group relative flex-1 min-h-0 w-full bg-[#080807] overflow-hidden border-b border-white/[0.08]"
        >
          {/* Active muted video locked to main window audio clock */}
          {videoInfo && !videoError && (
            <video
              ref={videoRef}
              key={`${videoInfo.streamUrl}-${videoRetrySeq}`}
              src={videoInfo.streamUrl}
              muted
              playsInline
              preload="auto"
              onLoadedData={() => syncVideoNow(true)}
              onError={() => setVideoError("Music video stream failed to load")}
              className="w-full h-full object-contain bg-black pointer-events-none"
            />
          )}

          {/* Fallback artwork backdrop while loading or when track has no MV */}
          {(videoLoading || videoError || !videoInfo) && (
            <div data-tauri-drag-region className="absolute inset-0 flex items-center justify-center">
              {state.track?.thumbnail && (
                <img
                  src={state.track.thumbnail}
                  alt={state.track.title}
                  className="absolute inset-0 w-full h-full object-cover opacity-30 scale-105 pointer-events-none"
                />
              )}
              <div
                data-tauri-drag-region
                className="relative z-10 flex flex-col items-center gap-2 px-4 text-center"
              >
                {videoLoading ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin text-white/90" />
                    <span className="text-[11px] font-medium text-white/80">
                      Loading MV…
                    </span>
                  </>
                ) : (
                  <>
                    <span className="text-[11.5px] font-medium text-white/85">
                      {state.track
                        ? videoError ?? "No music video available"
                        : "Waiting for playback…"}
                    </span>
                    {state.track && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setVideoRetrySeq((n) => n + 1)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/[0.14] hover:bg-white/[0.22] text-[10.5px] font-medium text-white transition-colors"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Retry
                        </button>
                        <button
                          type="button"
                          onClick={toggleVideoMode}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white text-[#0b0b0a] text-[10.5px] font-semibold hover:brightness-95 transition-colors"
                        >
                          Compact
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          )}

          {/* Top-left hover badge: resolution + counterpart indicator */}
          {videoInfo && !videoError && (
            <div className="pointer-events-none absolute left-2 top-2 opacity-0 group-hover:opacity-100 transition-opacity duration-150">
              <span className="px-2 py-0.5 rounded-full bg-black/65 border border-white/10 text-[10px] font-num text-white/90">
                {videoInfo.height ? `${videoInfo.height}p` : `${videoQuality}p`}
                {videoInfo.isCounterpart ? " · MV" : ""}
                {autoOffsetSec > 0.25 ? ` · +${autoOffsetSec.toFixed(1)}s` : ""}
              </span>
            </div>
          )}

          {/* Top-right window & mode controls */}
          <div className="absolute right-2 top-2 z-20 flex items-center gap-0.5 px-1 py-0.5 rounded-full bg-black/60 border border-white/[0.1] opacity-85 group-hover:opacity-100 transition-opacity">
            {videoInfo && !videoError && (
              <button
                type="button"
                onClick={cycleVideoQuality}
                className="px-1.5 py-0.5 rounded-full text-[10px] font-num text-white/80 hover:text-white hover:bg-white/[0.14] transition-colors"
                title={`Switch MV quality (currently ${videoQuality}p)`}
              >
                {videoQuality}p
              </button>
            )}
            <button
              type="button"
              onClick={cycleMvSize}
              className="px-1.5 py-0.5 rounded-full text-[10px] font-num font-medium text-white/80 hover:text-white hover:bg-white/[0.14] transition-colors"
              title={`Cycle MV size (${mvPresetLabel}: S / M / L) — or drag any edge`}
              aria-label="Cycle Mini Player size"
            >
              {mvPresetLabel}
            </button>
            <button
              type="button"
              onClick={toggleVideoMode}
              className="p-1 rounded-full text-white/80 hover:text-white hover:bg-white/[0.14] transition-colors"
              title="Back to compact mode"
              aria-label="Toggle Music Video mode"
            >
              <Minimize2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleExpand}
              className="p-1 rounded-full text-white/75 hover:text-white hover:bg-white/[0.14] transition-colors"
              title="Open main window"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleClose}
              className="p-1 rounded-full text-white/75 hover:text-white hover:bg-white/[0.14] transition-colors"
              title="Close Mini Player"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Bottom gradient scrim + single synced lyric overlay */}
          {lyricDisplay && (
            <div
              data-tauri-drag-region
              className="pointer-events-none absolute inset-x-0 bottom-0 pt-6 pb-1.5 px-3 bg-gradient-to-t from-black/85 via-black/45 to-transparent"
            >
              <div
                className="text-[11px] font-medium text-white/95 truncate text-center drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]"
                title={state.activeLyric ?? undefined}
              >
                {lyricDisplay}
              </div>
            </div>
          )}
        </div>

        {/* Bottom Track Info & Transport Controls */}
        <div
          data-tauri-drag-region
          className="h-[84px] shrink-0 flex flex-col justify-between px-3 py-2"
        >
          <div data-tauri-drag-region className="flex items-center justify-between gap-2 min-w-0">
            <div data-tauri-drag-region className="min-w-0 flex-1">
              <div
                data-tauri-drag-region
                className="text-[12.5px] font-display font-semibold text-white truncate leading-tight"
              >
                {state.track ? state.track.title : "Velune Mini"}
              </div>
              <div
                data-tauri-drag-region
                className="text-[11px] text-white/60 truncate leading-tight mt-0.5"
              >
                {state.track ? artistNames(state.track) : "Waiting for playback…"}
              </div>
            </div>

            <button
              type="button"
              disabled={!state.track}
              onClick={() => sendAction("toggle-like")}
              className={`p-1.5 rounded-full transition-colors disabled:opacity-30 shrink-0 ${
                state.isLiked
                  ? "text-[#f29898]"
                  : "text-white/55 hover:text-white hover:bg-white/[0.1]"
              }`}
              title={state.isLiked ? "Unlike" : "Like"}
            >
              <Heart className={`w-3.5 h-3.5 ${state.isLiked ? "fill-current" : ""}`} />
            </button>
          </div>

          <div
            data-tauri-drag-region
            className="flex items-center justify-between pt-0.5"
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
                onClick={toggleVideoMode}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/[0.12] hover:bg-white/[0.18] text-[10px] font-medium text-white transition-colors"
                title="Switch back to compact audio mode"
              >
                <Film className="w-3 h-3" />
                <span>MV</span>
              </button>
            </div>
          </div>
        </div>

        {/* Slim Interactive Bottom Progress Bar */}
        <div
          role="slider"
          aria-label="Playback progress"
          aria-valuemin={0}
          aria-valuemax={Math.round(state.duration)}
          aria-valuenow={Math.round(state.currentTime)}
          onClick={handleSeekClick}
          className="w-full h-[7px] bg-white/[0.08] cursor-pointer group shrink-0"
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

  // --- Compact Audio Mode (Horizontally Resizable, default 368 x 132) ---
  return (
    <div
      data-tauri-drag-region
      className="relative w-screen h-screen overflow-hidden select-none bg-[#0d0d0c] text-[#f5f5f4] flex flex-col justify-between border border-white/[0.1]"
      style={{
        backgroundImage: `radial-gradient(ellipse 72% 110% at 12% 20%, rgba(${state.accentRgb}, 0.22) 0%, transparent 72%)`,
      }}
    >
      {/* Horizontal resize handles for Compact mode */}
      <div
        aria-hidden="true"
        data-resize-handle="West"
        onMouseDown={startResize("West")}
        className="fixed top-0 bottom-0 left-0 w-1.5 z-30 cursor-ew-resize"
      />
      <div
        aria-hidden="true"
        data-resize-handle="East"
        onMouseDown={startResize("East")}
        className="fixed top-0 bottom-0 right-0 w-1.5 z-30 cursor-ew-resize"
      />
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
                disabled={!state.track}
                onClick={toggleVideoMode}
                className="p-1 rounded-full text-white/55 hover:text-white hover:bg-white/[0.1] disabled:opacity-30 transition-colors"
                title="Watch Music Video"
                aria-label="Toggle Music Video mode"
              >
                <Film className="w-3.5 h-3.5" />
              </button>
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
            {lyricDisplay || (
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
        onClick={handleSeekClick}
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
