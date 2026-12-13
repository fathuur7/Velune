import { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  Download,
  CheckCircle2,
  Loader2,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat,
  Repeat1,
  Minus,
  Plus,
  RotateCcw,
  ListMusic,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  Music2,
  Film,
  Maximize2,
  Minimize2,
  X,
  Languages,
  Share2,
  Quote,
} from "lucide-react";
import type {
  LyricsData,
  LyricWord,
  RepeatMode,
  ResolvedVideoInfo,
  SponsorSegment,
  Track,
} from "../types/music";
import type { DualDeckAudioEngine } from "../audio/AudioEngine";
import { usePlaybackTime } from "../audio/usePlaybackTime";
import { api, artistNames, formatDuration } from "../api/tauri";
import {
  computeAutoMvOffsetSec,
  computeVideoCorrection,
  mapAudioToVideoTime,
} from "../utils/videoSync";
import { HeartLikeButton, VeluneScrubber, VeluneSlider } from "./CustomControls";
import { SpectrumCanvas } from "./SpectrumCanvas";

interface NowPlayingStageProps {
  open: boolean;
  engine?: DualDeckAudioEngine | null;
  track: Track | null;
  isPlaying: boolean;
  isBuffering: boolean;
  playbackSpeed?: number;
  shuffle: boolean;
  repeat: RepeatMode;
  volume: number;
  muted: boolean;
  lyrics: LyricsData | null;
  lyricsLoading: boolean;
  preferredProvider: string;
  offsetMs: number;
  showRomanized: boolean;
  videoQuality: 480 | 720 | 1080;
  isLiked: boolean;
  isPinned: boolean;
  isDownloading: boolean;
  onClose: () => void;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onVolumeChange: (v: number) => void;
  onToggleMute: () => void;
  onToggleLike: () => void;
  onDownload: () => void;
  onOpenQueue: () => void;
  onOpenStudio: () => void;
  onChangeProvider: (provider: string) => void;
  onChangeOffsetMs: (offsetMs: number) => void;
  onToggleRomanized: () => void;
  onChangeVideoQuality: (quality: 480 | 720 | 1080) => void;
  onVideoResolved?: (videoId: string | null) => void;
  onShareTrack?: () => void;
  onShareLyrics?: (activeLineIndex: number) => void;
  onOpenArtist: (browseId: string) => void;
  onOpenAlbum: (browseId: string) => void;
}

const PROVIDERS = [
  { id: "auto", label: "Auto" },
  { id: "betterlyrics", label: "BetterLyrics" },
  { id: "lrclib", label: "LRCLIB" },
  { id: "ytmusic", label: "YouTube" },
] as const;

/** Reconstructs inter-word spacing from `lineText` for cached TTML lines whose words lacked spaces. */
function wordsWithSpacing(lineText: string, words: LyricWord[]): LyricWord[] {
  if (words.length <= 1 || words.some((w) => /\s/.test(w.text))) return words;
  let cursor = 0;
  return words.map((w, idx) => {
    const pos = lineText.indexOf(w.text, cursor);
    if (pos < 0) return w;
    cursor = pos + w.text.length;
    if (idx < words.length - 1 && cursor < lineText.length && /\s/.test(lineText[cursor])) {
      while (cursor < lineText.length && /\s/.test(lineText[cursor])) cursor++;
      return { ...w, text: `${w.text} ` };
    }
    return w;
  });
}

export function NowPlayingStage({
  open,
  engine,
  track,
  isPlaying,
  isBuffering,
  playbackSpeed = 1.0,
  shuffle,
  repeat,
  volume,
  muted,
  lyrics,
  lyricsLoading,
  preferredProvider,
  offsetMs,
  showRomanized,
  videoQuality,
  isLiked,
  isPinned,
  isDownloading,
  onClose,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onToggleShuffle,
  onCycleRepeat,
  onVolumeChange,
  onToggleMute,
  onToggleLike,
  onDownload,
  onOpenQueue,
  onOpenStudio,
  onChangeProvider,
  onChangeOffsetMs,
  onToggleRomanized,
  onChangeVideoQuality,
  onVideoResolved,
  onShareTrack,
  onShareLyrics,
  onOpenArtist,
  onOpenAlbum,
}: NowPlayingStageProps) {
  const activeLineRef = useRef<HTMLButtonElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastVideoSeekAtRef = useRef<number>(0);
  const lastAudioTimeRef = useRef<number>(0);
  const isPlayingRef = useRef<boolean>(isPlaying);
  const playbackSpeedRef = useRef<number>(playbackSpeed);
  isPlayingRef.current = isPlaying;
  playbackSpeedRef.current = playbackSpeed;

  const [prevPulse, setPrevPulse] = useState(0);
  const [nextPulse, setNextPulse] = useState(0);
  const [mediaMode, setMediaMode] = useState<"song" | "video">("song");
  const [theaterMode, setTheaterMode] = useState(false);
  const [videoInfo, setVideoInfo] = useState<ResolvedVideoInfo | null>(null);
  const [videoLoading, setVideoLoading] = useState(false);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [videoReady, setVideoReady] = useState(false);
  const [videoRetrySeq, setVideoRetrySeq] = useState(0);
  const [mvSegments, setMvSegments] = useState<SponsorSegment[]>([]);
  const [videoOffsetMs, setVideoOffsetMs] = useState(0);

  const mvSegmentsRef = useRef<SponsorSegment[]>([]);
  const videoOffsetMsRef = useRef<number>(0);
  mvSegmentsRef.current = mvSegments;
  videoOffsetMsRef.current = videoOffsetMs;

  // High-precision (~30Hz rAF) clock while Stage is open & playing eliminates 250-330ms lyric lag
  const { currentTime, duration } = usePlaybackTime(
    engine,
    open && Boolean(track),
    open && isPlaying
  );
  const effectiveDuration = duration > 0 ? duration : track?.durationSeconds ?? 0;
  const currentMs = Math.max(0, Math.floor(currentTime * 1000) + offsetMs);

  const activeLineIndex = useMemo(() => {
    if (!lyrics || !lyrics.synced || lyrics.lines.length === 0) return -1;
    let idx = -1;
    for (let i = 0; i < lyrics.lines.length; i++) {
      if (currentMs >= lyrics.lines[i].startMs) {
        idx = i;
      } else {
        break;
      }
    }
    return idx;
  }, [lyrics, currentMs]);

  useEffect(() => {
    if (!open || activeLineIndex < 0) return;
    activeLineRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  }, [activeLineIndex, open]);

  // Resolve YouTube video stream only while Stage is open in Video mode
  useEffect(() => {
    if (!open || mediaMode !== "video" || !track) {
      setVideoInfo(null);
      setVideoLoading(false);
      setVideoError(null);
      setVideoReady(false);
      setMvSegments([]);
      setVideoOffsetMs(0);
      onVideoResolved?.(null);
      return;
    }

    let cancelled = false;
    setVideoLoading(true);
    setVideoError(null);
    setVideoReady(false);
    setVideoInfo(null);
    setMvSegments([]);
    setVideoOffsetMs(0);

    void api
      .resolveTrackVideo(track, videoQuality)
      .then((info) => {
        if (!cancelled) {
          setVideoInfo(info);
          onVideoResolved?.(info.videoId);
          // For Art Track -> Official MV counterparts, fetch SponsorBlock non-music segments
          // so cinematic MV intros/skits are auto-aligned with the clean Art Track audio timeline.
          if (info.isCounterpart) {
            void api
              .getSponsorSegments(info.videoId)
              .then((segs) => {
                if (!cancelled) setMvSegments(segs);
              })
              .catch(() => {});
          }
        }
      })
      .catch((err) => {
        if (!cancelled) {
          const msg = String(err);
          setVideoError(
            msg.toLowerCase().includes("no music video")
              ? "No music video available for this track"
              : `Could not load video: ${msg}`
          );
        }
      })
      .finally(() => {
        if (!cancelled) setVideoLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, mediaMode, track?.videoId, videoQuality, videoRetrySeq]);

  // Explicitly release hardware video decoder & stream when unmounting or leaving Video mode.
  // Capture `v` in the effect body so the previous render's cleanup never strips `src` off a newly mounted <video>.
  useEffect(() => {
    const v = videoRef.current;
    return () => {
      if (v) {
        v.pause();
        v.removeAttribute("src");
        v.load();
      }
    };
  }, [open, mediaMode, videoInfo?.streamUrl, videoRetrySeq]);

  // Sync muted <video> element to audio engine master clock with proportional drift lock
  // and automatic SponsorBlock counterpart-MV intro/skit alignment.
  useEffect(() => {
    if (!open || mediaMode !== "video" || !videoInfo) return;

    lastVideoSeekAtRef.current = 0;
    lastAudioTimeRef.current = engine ? engine.getCurrentTime() : 0;

    const isHidden = () =>
      document.hidden || document.documentElement.classList.contains("velune-hidden");

    const computeTargetTime = (audioTime: number, vidDur: number) => {
      const mapped = mapAudioToVideoTime(
        audioTime,
        mvSegmentsRef.current,
        videoInfo.isCounterpart,
        videoOffsetMsRef.current / 1000
      );
      return vidDur > 0 ? Math.min(mapped, Math.max(0, vidDur - 0.15)) : mapped;
    };

    const syncVideo = (audioTime: number, forceSeek = false) => {
      const video = videoRef.current;
      if (!video) return;

      const baseRate = playbackSpeedRef.current;
      const vidDur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
      const targetTime = computeTargetTime(audioTime, vidDur);

      const audioJump = Math.abs(audioTime - lastAudioTimeRef.current) > 1.0;
      lastAudioTimeRef.current = audioTime;

      if (isHidden() || !isPlayingRef.current) {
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

      // Never overwrite currentTime while Chromium is still fetching/decoding an in-flight seek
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
    };

    const unsubscribe = engine
      ? engine.subscribeTime((cur) => syncVideo(cur, false))
      : () => {};

    // Steady 200ms drift check prevents 300ms+ timeupdate stalls from letting video slip behind
    const pollId = window.setInterval(() => {
      if (engine && !isHidden()) {
        syncVideo(engine.getCurrentTime(), false);
      }
    }, 200);

    // Re-align immediately when MV SponsorBlock segments load or user adjusts manual MV sync offset
    if (engine) {
      syncVideo(engine.getCurrentTime(), true);
    }

    const onVisibility = () => {
      syncVideo(engine ? engine.getCurrentTime() : lastAudioTimeRef.current, true);
    };
    document.addEventListener("visibilitychange", onVisibility);
    const mo = new MutationObserver(onVisibility);
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });

    return () => {
      window.clearInterval(pollId);
      unsubscribe();
      document.removeEventListener("visibilitychange", onVisibility);
      mo.disconnect();
    };
  }, [open, mediaMode, videoInfo, engine, mvSegments, videoOffsetMs]);

  // Immediately pause/resume or update speed on <video> when play state or speed changes
  useEffect(() => {
    const video = videoRef.current;
    if (!open || mediaMode !== "video" || !video || !videoInfo) return;
    if (Math.abs(video.playbackRate - playbackSpeed) > 0.01) {
      video.playbackRate = playbackSpeed;
    }
    const hidden =
      document.hidden || document.documentElement.classList.contains("velune-hidden");
    if (!isPlaying || hidden) {
      if (!video.paused) video.pause();
    } else if (video.readyState >= 2 && !video.seeking && video.paused) {
      const vidDur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
      if (vidDur === 0 || video.currentTime < vidDur - 0.25) {
        void video.play().catch(() => {});
      }
    }
  }, [open, mediaMode, videoInfo, isPlaying, playbackSpeed]);

  // Surface a clear Retry state if the video element stalls before decoding its first frame
  useEffect(() => {
    if (!open || mediaMode !== "video" || !videoInfo || videoReady || videoError) return;
    const timer = window.setTimeout(() => {
      const v = videoRef.current;
      if (!v || v.readyState < 2) {
        setVideoError("Video stream timed out while buffering");
      }
    }, 18000);
    return () => window.clearTimeout(timer);
  }, [open, mediaMode, videoInfo, videoReady, videoError]);

  if (!open || !track) return null;

  const isVideoMode = mediaMode === "video";
  const showLyricsPane = !(isVideoMode && theaterMode);
  const hasRomanizedLines = Boolean(lyrics?.lines.some((l) => Boolean(l.romanized)));

  const handleVideoSeekSync = (sec: number) => {
    onSeek(sec);
    const v = videoRef.current;
    if (v && v.readyState >= 1) {
      const vidDur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
      const mapped = mapAudioToVideoTime(
        sec,
        mvSegmentsRef.current,
        Boolean(videoInfo?.isCounterpart),
        videoOffsetMsRef.current / 1000
      );
      v.currentTime = vidDur > 0 ? Math.min(mapped, Math.max(0, vidDur - 0.15)) : mapped;
    }
  };

  const autoMvOffsetSec = computeAutoMvOffsetSec(
    currentTime,
    mvSegments,
    Boolean(videoInfo?.isCounterpart)
  );

  return (
    <div
      className="stage-enter fixed inset-0 z-50 flex flex-col overflow-hidden select-none transition-[background] duration-700"
      style={{
        background:
          "radial-gradient(ellipse 68% 62% at 24% 28%, rgba(var(--accent-rgb), 0.24) 0%, rgba(var(--accent-rgb), 0.06) 45%, transparent 74%), radial-gradient(ellipse 56% 52% at 84% 82%, rgba(var(--accent-rgb), 0.14) 0%, transparent 70%), linear-gradient(160deg, var(--tonal-bg-hi) 0%, var(--tonal-bg) 52%, var(--tonal-bg-lo) 100%)",
      }}
    >
      {/* Top chrome — pinned with shrink-0 so Back / Song-Video toggle / Close are always visible */}
      <header className="relative z-20 shrink-0 h-14 px-6 sm:px-8 flex items-center justify-between gap-4 border-b border-white/[0.06]">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="pressable inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/[0.1] hover:bg-white/[0.18] border border-white/[0.12] text-xs font-medium text-white shrink-0"
            title="Back to Home (Esc)"
          >
            <ChevronDown className="w-4 h-4" />
            <span>Back</span>
          </button>
          <div className="hidden md:block min-w-0">
            <div className="text-[11px] font-medium text-white/55 truncate max-w-[200px]">
              {track.album?.name ?? artistNames(track)}
            </div>
          </div>
        </div>

        {/* Center: Iconic YouTube Music Song | Video pill toggle */}
        <div className="flex items-center gap-1 bg-black/32 p-1 rounded-full border border-white/[0.08] shrink-0">
          <button
            type="button"
            onClick={() => {
              setMediaMode("song");
              setTheaterMode(false);
            }}
            className={`pressable inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full text-xs font-medium ${
              !isVideoMode
                ? "bg-white/20 text-white shadow-sm"
                : "text-white/60 hover:text-white/90"
            }`}
          >
            <Music2 className="w-3.5 h-3.5" />
            Song
          </button>
          <button
            type="button"
            onClick={() => setMediaMode("video")}
            className={`pressable inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full text-xs font-medium ${
              isVideoMode
                ? "bg-white/20 text-white shadow-sm"
                : "text-white/60 hover:text-white/90"
            }`}
          >
            {videoLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Film className="w-3.5 h-3.5" />
            )}
            Video
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenQueue();
            }}
            className="pressable px-3.5 py-1.5 rounded-full text-xs font-medium text-white/80 hover:text-white hover:bg-white/[0.1] inline-flex items-center gap-1.5"
          >
            <ListMusic className="w-3.5 h-3.5" />
            Queue
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenStudio();
            }}
            className="pressable px-3.5 py-1.5 rounded-full text-xs font-medium text-white/80 hover:text-white hover:bg-white/[0.1] inline-flex items-center gap-1.5"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Sound
          </button>
          <button
            type="button"
            onClick={onClose}
            className="pressable ml-1 w-8 h-8 rounded-full bg-white/[0.08] hover:bg-white/[0.18] flex items-center justify-center text-white/85 hover:text-white"
            title="Close Now Playing (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Widescreen Split or Full-Width Video Theater */}
      <div
        className={`relative z-10 flex-1 min-h-0 overflow-hidden grid grid-cols-1 ${
          showLyricsPane ? "lg:grid-cols-12" : ""
        } gap-8 px-8 pb-6 pt-3 max-w-[1440px] w-full mx-auto`}
      >
        {/* Left (or Centered Theater): Artwork / Video + Metadata + Scrubber + Transport */}
        <div
          className={`${
            showLyricsPane ? (isVideoMode ? "lg:col-span-6" : "lg:col-span-5") : "w-full"
          } flex flex-col items-center justify-center min-h-0 overflow-y-auto no-scrollbar py-1`}
        >
          <div
            className={`w-full space-y-4 ${
              isVideoMode
                ? theaterMode
                  ? "max-w-[min(860px,100%)]"
                  : "max-w-[min(560px,100%)]"
                : "max-w-[min(360px,42vh)]"
            }`}
          >
            {/* Visual Surface: Square Cover (Song mode) OR 16:9 Synced MV Player (Video mode) */}
            {isVideoMode ? (
              <div className="group relative w-full aspect-video max-h-[52vh] p-1.5 rounded-[26px] bg-white/[0.075] ring-1 ring-white/[0.14] shadow-[0_32px_80px_rgba(0,0,0,0.62)]">
                <div className="relative w-full h-full rounded-[20px] overflow-hidden bg-black">
                  {/* Cover art backdrop shown smoothly until first video frame renders */}
                  {track.thumbnail && (!videoReady || videoError) && (
                    <img
                      src={track.thumbnail}
                      alt={track.title}
                      className="absolute inset-0 w-full h-full object-cover opacity-35"
                    />
                  )}

                  {videoInfo && !videoError && (
                    <video
                      ref={videoRef}
                      key={`${videoInfo.streamUrl}:${videoRetrySeq}`}
                      src={videoInfo.streamUrl}
                      muted
                      playsInline
                      preload="auto"
                      onLoadedMetadata={(e) => {
                        const v = e.currentTarget;
                        const audioTime = engine ? engine.getCurrentTime() : 0;
                        const vidDur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
                        const mapped = mapAudioToVideoTime(
                          audioTime,
                          mvSegmentsRef.current,
                          Boolean(videoInfo?.isCounterpart),
                          videoOffsetMsRef.current / 1000
                        );
                        const target =
                          vidDur > 0 ? Math.min(mapped, Math.max(0, vidDur - 0.15)) : mapped;
                        v.playbackRate = playbackSpeedRef.current;
                        if (target > 0.35) {
                          v.currentTime = target;
                          lastVideoSeekAtRef.current = performance.now();
                        }
                        if (isPlayingRef.current && !document.hidden) {
                          void v.play().catch(() => {});
                        }
                      }}
                      onLoadedData={(e) => {
                        setVideoReady(true);
                        const v = e.currentTarget;
                        if (isPlayingRef.current && !document.hidden && v.paused) {
                          void v.play().catch(() => {});
                        }
                      }}
                      onCanPlay={(e) => {
                        setVideoReady(true);
                        const v = e.currentTarget;
                        if (isPlayingRef.current && !document.hidden && v.paused) {
                          void v.play().catch(() => {});
                        }
                      }}
                      onSeeked={(e) => {
                        const v = e.currentTarget;
                        if (v.readyState >= 2) {
                          setVideoReady(true);
                        }
                        if (isPlayingRef.current && !document.hidden && v.paused) {
                          void v.play().catch(() => {});
                        }
                      }}
                      onPlaying={() => setVideoReady(true)}
                      onError={(e) => {
                        const v = e.currentTarget;
                        if (!v.getAttribute("src")) return;
                        const code = v.error?.code;
                        setVideoError(
                          code ? `Video stream playback failed (code ${code})` : "Video stream playback failed"
                        );
                      }}
                      className={`w-full h-full object-contain bg-black transition-opacity duration-300 ${
                        videoReady ? "opacity-100" : "opacity-0"
                      }`}
                    />
                  )}

                  {/* Loading indicator */}
                  {(videoLoading || (videoInfo && !videoReady && !videoError)) && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/35 text-white/85">
                      <Loader2 className="w-6 h-6 animate-spin" />
                      <span className="text-xs font-medium">Loading music video…</span>
                    </div>
                  )}

                  {/* Unavailable / error fallback with Retry */}
                  {videoError && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/62 px-6 text-center">
                      <div className="text-xs sm:text-sm font-medium text-white max-w-md line-clamp-3">
                        {videoError}
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setVideoRetrySeq((n) => n + 1)}
                          className="pressable px-4 py-1.5 rounded-full bg-white/[0.15] hover:bg-white/[0.24] text-white text-xs font-medium"
                        >
                          Retry
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMediaMode("song");
                            setTheaterMode(false);
                          }}
                          className="pressable px-4 py-1.5 rounded-full bg-white text-[#0b0b0b] text-xs font-semibold"
                        >
                          Back to Song
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Subtle bottom-left hover quality switcher (480p / 720p / 1080p) */}
                  {videoInfo && !videoError && (
                    <div className="pointer-events-none absolute left-3 bottom-3 opacity-0 group-hover:opacity-100 transition-opacity duration-200">
                      <div className="pointer-events-auto inline-flex items-center gap-0.5 p-0.5 rounded-full bg-black/70 border border-white/10 text-[11px] font-num">
                        {([480, 720, 1080] as const).map((q) => (
                          <button
                            key={q}
                            type="button"
                            onClick={() => {
                              if (videoQuality !== q) onChangeVideoQuality(q);
                            }}
                            className={`pressable px-2 py-0.5 rounded-full transition-colors ${
                              videoQuality === q
                                ? "bg-white/25 text-white font-semibold"
                                : "text-white/60 hover:text-white"
                            }`}
                            title={`Stream Music Video up to ${q}p`}
                          >
                            {q}p
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Subtle hover-only video controls (resolution badge + MV sync nudge + theater toggle) */}
                  {videoInfo && !videoError && (
                    <div className="pointer-events-none absolute inset-x-3 top-3 flex items-center justify-between gap-2 opacity-0 group-hover:opacity-100 transition-opacity duration-200">
                      <span className="px-2.5 py-1 rounded-full bg-black/65 border border-white/10 text-[11px] font-num text-white/90 truncate">
                        {videoInfo.height ? `${videoInfo.height}p` : "Video"}
                        {videoInfo.isCounterpart ? " · Official MV" : ""}
                        {autoMvOffsetSec > 0.25 ? ` · Auto +${autoMvOffsetSec.toFixed(1)}s` : ""}
                      </span>

                      <div className="pointer-events-auto flex items-center gap-1.5 shrink-0">
                        <div className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-black/65 border border-white/10 text-[11px] font-num text-white/85">
                          <button
                            type="button"
                            onClick={() => setVideoOffsetMs((ms) => ms - 250)}
                            className="p-0.5 hover:text-white"
                            title="Shift video earlier (-0.25s)"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="px-1 min-w-[44px] text-center" title="Manual MV sync offset">
                            {videoOffsetMs === 0
                              ? "Sync"
                              : `${videoOffsetMs > 0 ? "+" : ""}${(videoOffsetMs / 1000).toFixed(2)}s`}
                          </span>
                          <button
                            type="button"
                            onClick={() => setVideoOffsetMs((ms) => ms + 250)}
                            className="p-0.5 hover:text-white"
                            title="Shift video later (+0.25s)"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                          {videoOffsetMs !== 0 && (
                            <button
                              type="button"
                              onClick={() => setVideoOffsetMs(0)}
                              className="p-0.5 hover:text-white"
                              title="Reset manual video offset"
                            >
                              <RotateCcw className="w-3 h-3" />
                            </button>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => setTheaterMode((v) => !v)}
                          className="pressable inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/65 hover:bg-black/85 border border-white/10 text-[11px] font-medium text-white"
                          title={theaterMode ? "Show lyrics" : "Theater mode"}
                        >
                          {theaterMode ? (
                            <>
                              <Minimize2 className="w-3.5 h-3.5" />
                              Lyrics
                          </>
                        ) : (
                          <>
                            <Maximize2 className="w-3.5 h-3.5" />
                            Theater
                          </>
                        )}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Subtle bottom-left hover quality switcher (480p / 720p / 1080p) */}
                  {videoInfo && !videoError && (
                    <div className="pointer-events-none absolute left-3 bottom-3 opacity-0 group-hover:opacity-100 transition-opacity duration-200">
                      <div className="pointer-events-auto inline-flex items-center gap-0.5 p-0.5 rounded-full bg-black/70 border border-white/10 text-[11px] font-num">
                        {([480, 720, 1080] as const).map((q) => (
                          <button
                            key={q}
                            type="button"
                            onClick={() => {
                              if (videoQuality !== q) onChangeVideoQuality(q);
                            }}
                            className={`pressable px-2 py-0.5 rounded-full transition-colors ${
                              videoQuality === q
                                ? "bg-white/25 text-white font-semibold"
                                : "text-white/60 hover:text-white"
                            }`}
                            title={`Stream Music Video up to ${q}p`}
                          >
                            {q}p
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div
                className={`w-full aspect-square p-1.5 rounded-[30px] bg-white/[0.075] ring-1 ring-white/[0.14] shadow-[0_32px_80px_rgba(0,0,0,0.56)] transition-transform duration-500 ${
                  isPlaying ? "scale-100" : "scale-[0.96]"
                }`}
                style={{ transitionTimingFunction: "var(--ease-out)" }}
              >
                <div
                  key={track.videoId}
                  className="track-swap w-full h-full rounded-[24px] overflow-hidden bg-black/25"
                >
                  <img
                    src={track.thumbnail}
                    alt={track.title}
                    className="w-full h-full object-cover"
                  />
                </div>
              </div>
            )}

            {/* Metadata + Scrubber + Transport (constrained cleanly in theater mode) */}
            <div className={`w-full mx-auto space-y-4 ${theaterMode ? "max-w-[540px]" : ""}`}>
              {/* Title, Artist, Like & Download */}
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <h1 className="font-display text-[22px] xl:text-[24px] font-bold tracking-[-0.02em] text-white leading-tight truncate">
                    {track.title}
                  </h1>
                  <div className="text-[14px] text-white/70 truncate mt-0.5">
                    {track.artists[0]?.browseId ? (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenArtist(track.artists[0].browseId!);
                        }}
                        className="hover:text-white hover:underline"
                      >
                        {artistNames(track)}
                      </button>
                    ) : (
                      artistNames(track)
                    )}
                    {track.album?.browseId && (
                      <>
                        <span> · </span>
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenAlbum(track.album!.browseId!);
                          }}
                          className="hover:text-white hover:underline"
                        >
                          {track.album.name}
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0 pt-0.5">
                  {onShareTrack && (
                    <button
                      type="button"
                      onClick={onShareTrack}
                      className="pressable p-2 rounded-full text-white/70 hover:text-white hover:bg-white/[0.1]"
                      title="Share track card (PNG)"
                    >
                      <Share2 className="w-[18px] h-[18px]" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onDownload}
                    disabled={isDownloading || isPinned}
                    className={`pressable p-2 rounded-full ${
                      isPinned
                        ? "text-[#9be0b0]"
                        : "text-white/70 hover:text-white hover:bg-white/[0.1]"
                    }`}
                    title={isPinned ? "Downloaded offline" : "Download offline"}
                  >
                    {isDownloading ? (
                      <Loader2 className="w-[18px] h-[18px] animate-spin" />
                    ) : isPinned ? (
                      <CheckCircle2 className="w-[18px] h-[18px]" />
                    ) : (
                      <Download className="w-[18px] h-[18px]" />
                    )}
                  </button>
                  <HeartLikeButton
                    isLiked={isLiked}
                    onClick={onToggleLike}
                    iconClassName="w-5 h-5"
                    likedColorClass="text-[#f29898]"
                    unlikedColorClass="text-white/70 hover:text-white hover:bg-white/[0.1]"
                  />
                </div>
              </div>

              {/* Quiet ambient spectrum whisper (Song mode only to save CPU while decoding video) + Scrubber */}
              <div className="space-y-1.5">
                {engine && !isVideoMode && (
                  <div className="px-0.5 opacity-60">
                    <SpectrumCanvas engine={engine} isPlaying={isPlaying} height={20} barCount={36} />
                  </div>
                )}
                <VeluneScrubber
                  value={currentTime}
                  max={effectiveDuration}
                  isPlaying={isPlaying}
                  disabled={effectiveDuration <= 0}
                  onSeek={handleVideoSeekSync}
                  engine={engine}
                  tall
                />
                <div className="flex items-center justify-between font-num text-xs text-white/60">
                  <span>{formatDuration(currentTime)}</span>
                  <span>{formatDuration(effectiveDuration)}</span>
                </div>
              </div>

              {/* Signature Velune Transport Row */}
              <div className="flex items-center justify-between pt-0.5">
                <button
                  type="button"
                  onClick={onToggleShuffle}
                  className={`pressable p-2.5 rounded-full ${
                    shuffle ? "text-white bg-white/[0.12]" : "text-white/50 hover:text-white"
                  }`}
                  title="Shuffle"
                >
                  <Shuffle className="w-[18px] h-[18px]" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setPrevPulse((n) => n + 1);
                    onPrev();
                  }}
                  className="pressable w-12 h-11 rounded-2xl bg-white/[0.1] hover:bg-white/[0.17] text-white flex items-center justify-center"
                  title="Previous"
                >
                  <SkipBack
                    key={prevPulse}
                    className={`w-5 h-5 fill-current ${prevPulse > 0 ? "nudge-left" : ""}`}
                  />
                </button>

                <button
                  type="button"
                  onClick={onTogglePlay}
                  className={`pressable w-15 h-15 bg-white text-[#141210] shadow-[0_14px_34px_rgba(0,0,0,0.42)] flex items-center justify-center hover:brightness-95 transition-[border-radius,transform,filter] duration-300 ${
                    isPlaying ? "rounded-[20px]" : "rounded-full"
                  }`}
                  style={{ transitionTimingFunction: "var(--ease-out)" }}
                  title="Play / Pause"
                >
                  {isBuffering ? (
                    <Loader2 className="w-6 h-6 animate-spin" />
                  ) : (
                    <span className="relative w-6 h-6 flex items-center justify-center">
                      <Pause
                        className={`absolute w-6 h-6 fill-current transition-[opacity,transform] duration-200 ${
                          isPlaying ? "opacity-100 scale-100" : "opacity-0 scale-75"
                        }`}
                      />
                      <Play
                        className={`absolute w-6 h-6 fill-current ml-0.5 transition-[opacity,transform] duration-200 ${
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
                  className="pressable w-12 h-11 rounded-2xl bg-white/[0.1] hover:bg-white/[0.17] text-white flex items-center justify-center"
                  title="Next"
                >
                  <SkipForward
                    key={nextPulse}
                    className={`w-5 h-5 fill-current ${nextPulse > 0 ? "nudge-right" : ""}`}
                  />
                </button>

                <button
                  type="button"
                  onClick={onCycleRepeat}
                  className={`pressable p-2.5 rounded-full ${
                    repeat !== "off"
                      ? "text-white bg-white/[0.12]"
                      : "text-white/50 hover:text-white"
                  }`}
                  title={`Repeat: ${repeat}`}
                >
                  {repeat === "one" ? (
                    <Repeat1 className="w-[18px] h-[18px]" />
                  ) : (
                    <Repeat className="w-[18px] h-[18px]" />
                  )}
                </button>
              </div>

              {/* Subtle inline volume bar */}
              <div className="flex items-center gap-2.5 opacity-75 hover:opacity-100 transition-opacity">
                <button
                  type="button"
                  onClick={onToggleMute}
                  className="text-white/75 hover:text-white"
                  title="Mute"
                >
                  {muted || volume === 0 ? (
                    <VolumeX className="w-4 h-4" />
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
                />
              </div>
            </div>
          </div>
        </div>

        {/* Right: Synced Lyrics Stage (hidden cleanly while in full-width Video Theater mode) */}
        {showLyricsPane && (
          <div
            className={`${
              isVideoMode ? "lg:col-span-6" : "lg:col-span-7"
            } flex flex-col min-h-0`}
          >
            {/* Quiet lyrics provider & timing offset controls */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 shrink-0">
              <div className="flex items-center gap-1 bg-black/20 p-1 rounded-full">
                {PROVIDERS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onChangeProvider(p.id)}
                    className={`pressable px-3 py-1 rounded-full text-xs font-medium ${
                      preferredProvider === p.id
                        ? "bg-white/20 text-white"
                        : "text-white/55 hover:text-white/90"
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                {onShareLyrics && lyrics && lyrics.lines.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onShareLyrics(activeLineIndex)}
                    className="pressable inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium border bg-black/20 text-white/75 hover:text-white hover:bg-white/[0.15] border-white/[0.08] transition-colors"
                    title="Create shareable lyrics quote PNG"
                  >
                    <Quote className="w-3.5 h-3.5" />
                    <span>Share quote</span>
                  </button>
                )}

                {hasRomanizedLines && (
                  <button
                    type="button"
                    onClick={onToggleRomanized}
                    className={`pressable inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
                      showRomanized
                        ? "bg-white/20 text-white border-white/20"
                        : "bg-black/20 text-white/60 hover:text-white border-white/[0.06]"
                    }`}
                    title="Toggle offline Hangul / Kana romanization"
                  >
                    <Languages className="w-3.5 h-3.5" />
                    <span>Rom</span>
                  </button>
                )}

                {lyrics?.synced && (
                  <div className="flex items-center gap-1 bg-black/20 px-2.5 py-1 rounded-full text-xs font-num text-white/75">
                    <button
                      type="button"
                      onClick={() => onChangeOffsetMs(offsetMs - 250)}
                      className="p-0.5 hover:text-white"
                      title="Delay lyrics -250ms"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="px-1.5 min-w-[52px] text-center">
                      {offsetMs >= 0 ? `+${offsetMs}ms` : `${offsetMs}ms`}
                    </span>
                    <button
                      type="button"
                      onClick={() => onChangeOffsetMs(offsetMs + 250)}
                      className="p-0.5 hover:text-white"
                      title="Advance lyrics +250ms"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                    {offsetMs !== 0 && (
                      <button
                        type="button"
                        onClick={() => onChangeOffsetMs(0)}
                        className="p-0.5 hover:text-white"
                        title="Reset offset"
                      >
                        <RotateCcw className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Masked scroll area so lyrics fade naturally at top & bottom */}
            <div
              className="flex-1 overflow-y-auto no-scrollbar pr-4 py-16"
              style={{
                maskImage:
                  "linear-gradient(180deg, transparent 0%, black 12%, black 88%, transparent 100%)",
                WebkitMaskImage:
                  "linear-gradient(180deg, transparent 0%, black 12%, black 88%, transparent 100%)",
              }}
            >
              {lyricsLoading && (
                <div className="h-full flex flex-col items-center justify-center gap-3 text-white/60">
                  <Loader2 className="w-6 h-6 animate-spin" />
                  <span className="text-sm">Loading lyrics…</span>
                </div>
              )}

              {!lyricsLoading && lyrics?.instrumental && (
                <div className="h-full flex flex-col items-center justify-center gap-2 text-white/70">
                  <Music2 className="w-9 h-9 opacity-70" />
                  <div className="font-display text-2xl font-semibold text-white">
                    Instrumental
                  </div>
                </div>
              )}

              {!lyricsLoading && lyrics?.synced && lyrics.lines.length > 0 && (
                <div className="space-y-6">
                  {lyrics.lines.map((line, idx) => {
                    const isActive = idx === activeLineIndex;
                    const distance = activeLineIndex >= 0 ? Math.abs(idx - activeLineIndex) : 0;

                    return (
                      <button
                        key={`${line.startMs}-${idx}`}
                        ref={isActive ? activeLineRef : null}
                        type="button"
                        onClick={() =>
                          handleVideoSeekSync(Math.max(0, (line.startMs - offsetMs) / 1000))
                        }
                        className={`block w-full text-left font-display leading-[1.24] tracking-[-0.02em] transition-[opacity,transform,color] duration-300 origin-left ${
                          isActive
                            ? "text-[30px] xl:text-[34px] font-bold text-white opacity-100 scale-[1.01]"
                            : distance === 1
                              ? "text-[25px] font-semibold text-white/45 hover:text-white/75"
                              : distance === 2
                                ? "text-[23px] font-semibold text-white/28 hover:text-white/65"
                                : "text-[21px] font-semibold text-white/18 hover:text-white/55"
                        }`}
                        style={
                          isActive
                            ? { textShadow: "0 0 28px rgba(var(--accent-rgb), 0.3)" }
                            : undefined
                        }
                      >
                        {isActive && line.words.length > 0 ? (
                          <span>
                            {wordsWithSpacing(line.text, line.words).map((w, wi) => {
                              const reached = currentMs >= w.startMs;
                              const active = currentMs >= w.startMs && currentMs <= w.endMs + 100;
                              return (
                                <span
                                  key={`${w.startMs}-${wi}`}
                                  className="transition-colors duration-150"
                                  style={{
                                    color: active
                                      ? "#ffffff"
                                      : reached
                                        ? "rgba(255,255,255,0.92)"
                                        : "rgba(255,255,255,0.38)",
                                  }}
                                >
                                  {w.text}
                                </span>
                              );
                            })}
                          </span>
                        ) : (
                          <span>{line.text || "•••"}</span>
                        )}
                        {showRomanized && line.romanized && (
                          <span
                            className={`block mt-1 font-sans font-normal tracking-normal transition-opacity duration-300 ${
                              isActive
                                ? "text-[14.5px] xl:text-[15.5px] text-white/75"
                                : "text-[12.5px] text-white/35"
                            }`}
                            style={{ textShadow: "none" }}
                          >
                            {line.romanized}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {!lyricsLoading &&
                lyrics &&
                !lyrics.synced &&
                !lyrics.instrumental &&
                lyrics.plain && (
                  <div className="whitespace-pre-wrap text-xl leading-relaxed text-white/80 font-display">
                    {lyrics.plain}
                  </div>
                )}

              {!lyricsLoading &&
                (!lyrics || (!lyrics.synced && !lyrics.plain && !lyrics.instrumental)) && (
                  <div className="h-full flex flex-col items-center justify-center gap-2 text-center text-white/55">
                    <div className="font-display text-xl font-semibold text-white/80">
                      Lyrics unavailable
                    </div>
                    <p className="text-xs max-w-xs">
                      Try another provider above if this track has lyrics listed under a different title.
                    </p>
                  </div>
                )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
