import { useEffect, useState } from "react";
import type { DualDeckAudioEngine } from "../audio/AudioEngine";

/**
 * Subscribes only the calling component (PlayerBar or open NowPlayingStage)
 * to audio playback time updates — keeping the root App tree at 0 re-renders/sec
 * during playback, and pausing UI ticks completely while hidden in System Tray.
 *
 * When `highPrecision` is true (used in NowPlayingStage while playing), samples
 * `engine.getCurrentTime()` on `requestAnimationFrame` (~30Hz / 33ms granularity)
 * instead of waiting for Chromium's ~250-330ms HTMLAudioElement `timeupdate` ticks,
 * eliminating noticeable lag in synced lyrics & word-level karaoke.
 */
export function usePlaybackTime(
  engine: DualDeckAudioEngine | null | undefined,
  enabled = true,
  highPrecision = false
): { currentTime: number; duration: number } {
  const [state, setState] = useState({ currentTime: 0, duration: 0 });

  useEffect(() => {
    if (!engine || !enabled) return;

    let latestCur = engine.getCurrentTime();
    let latestDur = engine.getDuration();
    let rafId: number | null = null;
    const minDelta = highPrecision ? 0.03 : 0.08;

    const isHidden = () =>
      document.hidden || document.documentElement.classList.contains("velune-hidden");

    const syncNow = () => {
      setState((prev) =>
        Math.abs(prev.currentTime - latestCur) < minDelta &&
        Math.abs(prev.duration - latestDur) < 0.2
          ? prev
          : { currentTime: latestCur, duration: latestDur }
      );
    };

    const unsubscribe = engine.subscribeTime((cur, dur) => {
      latestCur = cur;
      if (dur > 0 || cur === 0) latestDur = dur;
      if (isHidden()) return;
      syncNow();
    });

    const stopRaf = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const startRaf = () => {
      if (!highPrecision || rafId !== null || isHidden()) return;
      const step = () => {
        if (isHidden()) {
          rafId = null;
          return;
        }
        const cur = engine.getCurrentTime();
        const dur = engine.getDuration();
        latestCur = cur;
        if (dur > 0) latestDur = dur;
        syncNow();
        rafId = window.requestAnimationFrame(step);
      };
      rafId = window.requestAnimationFrame(step);
    };

    startRaf();

    const onWake = () => {
      if (isHidden()) {
        stopRaf();
      } else {
        latestCur = engine.getCurrentTime();
        const dur = engine.getDuration();
        if (dur > 0) latestDur = dur;
        syncNow();
        startRaf();
      }
    };

    document.addEventListener("visibilitychange", onWake);
    const mo = new MutationObserver(onWake);
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });

    return () => {
      stopRaf();
      unsubscribe();
      document.removeEventListener("visibilitychange", onWake);
      mo.disconnect();
    };
  }, [engine, enabled, highPrecision]);

  return state;
}
