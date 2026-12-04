import { useEffect, useState } from "react";
import type { DualDeckAudioEngine } from "../audio/AudioEngine";

/**
 * Subscribes only the calling component (PlayerBar or open NowPlayingStage)
 * to audio playback time updates — keeping the root App tree at 0 re-renders/sec
 * during playback, and pausing UI ticks completely while hidden in System Tray.
 */
export function usePlaybackTime(
  engine: DualDeckAudioEngine | null | undefined,
  enabled = true
): { currentTime: number; duration: number } {
  const [state, setState] = useState({ currentTime: 0, duration: 0 });

  useEffect(() => {
    if (!engine || !enabled) return;

    let latestCur = engine.getCurrentTime();
    let latestDur = engine.getDuration();

    const isHidden = () =>
      document.hidden || document.documentElement.classList.contains("velune-hidden");

    const syncNow = () => {
      setState((prev) =>
        Math.abs(prev.currentTime - latestCur) < 0.08 &&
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

    const onWake = () => {
      if (!isHidden()) syncNow();
    };

    document.addEventListener("visibilitychange", onWake);
    const mo = new MutationObserver(onWake);
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });

    return () => {
      unsubscribe();
      document.removeEventListener("visibilitychange", onWake);
      mo.disconnect();
    };
  }, [engine, enabled]);

  return state;
}
