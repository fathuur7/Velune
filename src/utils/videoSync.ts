import type { SponsorSegment } from "../types/music";

/**
 * Maps an Art Track audio timestamp onto its Official Music Video counterpart's timeline.
 *
 * When playing an album Art Track alongside a longer Official MV that contains cinematic
 * intros or mid-song skits (`music_offtopic` segments from SponsorBlock), each preceding
 * non-music segment shifts the MV timeline forward so lip-sync stays locked throughout.
 */
export function mapAudioToVideoTime(
  audioTime: number,
  mvSegments: readonly SponsorSegment[],
  isCounterpart: boolean,
  userOffsetSec: number
): number {
  let v = Math.max(0, Number.isFinite(audioTime) ? audioTime : 0);
  if (isCounterpart && mvSegments.length > 0) {
    for (const seg of mvSegments) {
      const start = Math.max(0, seg.startSec);
      const end = Math.max(start, seg.endSec);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start + 0.25) {
        continue;
      }
      if (v >= start) {
        v += end - start;
      } else {
        break;
      }
    }
  }
  const offset = Number.isFinite(userOffsetSec) ? userOffsetSec : 0;
  return Math.max(0, v + offset);
}

/**
 * Inverse mapping: converts a manual video timeline shift (e.g. clicking inside an intro)
 * back or computes the total auto-offset applied at the current playback time for UI display.
 */
export function computeAutoMvOffsetSec(
  audioTime: number,
  mvSegments: readonly SponsorSegment[],
  isCounterpart: boolean
): number {
  if (!isCounterpart || mvSegments.length === 0) return 0;
  return mapAudioToVideoTime(audioTime, mvSegments, true, 0) - Math.max(0, audioTime);
}

export interface VideoCorrection {
  action: "seek" | "rate" | "lock";
  playbackRate: number;
}

/**
 * Proportional drift controller for muted <video> locked to the master audio deck.
 * - `|drift| > 0.65s` (or forced/audio jump): hard seek (when cooldown allows)
 * - `0.10s < |drift| <= 0.65s`: smooth proportional rate nudge up to ±12%
 * - `|drift| <= 0.06s`: lock back cleanly to `baseRate` (hysteresis avoids oscillation)
 */
export function computeVideoCorrection(params: {
  signedDrift: number;
  baseRate: number;
  currentRate: number;
  forceSeek: boolean;
  audioJump: boolean;
  canHardSeek: boolean;
}): VideoCorrection {
  const { signedDrift, baseRate, currentRate, forceSeek, audioJump, canHardSeek } = params;
  const absDrift = Math.abs(signedDrift);

  if ((forceSeek || audioJump || absDrift > 0.65) && canHardSeek) {
    return { action: "seek", playbackRate: baseRate };
  }

  if (absDrift > 0.1) {
    const nudge = Math.max(-0.12, Math.min(0.12, signedDrift * 0.28));
    const desired = Math.max(0.5, Math.min(2.0, baseRate * (1 + nudge)));
    return { action: "rate", playbackRate: desired };
  }

  if (absDrift <= 0.06) {
    return { action: "lock", playbackRate: baseRate };
  }

  return { action: "rate", playbackRate: currentRate };
}
