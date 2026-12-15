export interface MiniSize {
  width: number;
  height: number;
}

export type MiniMvPresetId = "S" | "M" | "L";

export interface MiniMvPreset extends MiniSize {
  id: MiniMvPresetId;
}

export const MINI_COMPACT_DEFAULT_WIDTH = 368;
export const MINI_COMPACT_MIN_WIDTH = 320;
export const MINI_COMPACT_MAX_WIDTH = 640;
export const MINI_COMPACT_HEIGHT = 132;

// Exact non-video chrome height in MV mode: 84px bottom panel + 7px seek bar + 3px borders = 94px.
// Keeps every 16:9 preset filling the video stage edge-to-edge with zero black bars.
export const MINI_MV_CHROME_HEIGHT = 94;
export const MINI_MV_MIN_WIDTH = 320;
export const MINI_MV_MIN_HEIGHT = 274;
export const MINI_MV_MAX_WIDTH = 1280;
export const MINI_MV_MAX_HEIGHT = 814;

export const MINI_MV_PRESETS: readonly MiniMvPreset[] = [
  { id: "S", width: 384, height: 310 },
  { id: "M", width: 544, height: 400 },
  { id: "L", width: 720, height: 499 },
];

const STORAGE_MV_SIZE_KEY = "velune.mini.mvSize";
const STORAGE_COMPACT_WIDTH_KEY = "velune.mini.compactWidth";

export function clampMiniMvSize(width: number, height: number): MiniSize {
  const safeW = Number.isFinite(width) && width > 0 ? width : MINI_MV_PRESETS[0].width;
  const safeH = Number.isFinite(height) && height > 0 ? height : MINI_MV_PRESETS[0].height;
  return {
    width: Math.round(Math.max(MINI_MV_MIN_WIDTH, Math.min(MINI_MV_MAX_WIDTH, safeW))),
    height: Math.round(Math.max(MINI_MV_MIN_HEIGHT, Math.min(MINI_MV_MAX_HEIGHT, safeH))),
  };
}

export function clampMiniCompactWidth(width: number): number {
  const safeW = Number.isFinite(width) && width > 0 ? width : MINI_COMPACT_DEFAULT_WIDTH;
  return Math.round(Math.max(MINI_COMPACT_MIN_WIDTH, Math.min(MINI_COMPACT_MAX_WIDTH, safeW)));
}

export function getMiniMvPresetLabel(width: number): MiniMvPresetId {
  if (!Number.isFinite(width) || width < 464) return "S";
  if (width < 632) return "M";
  return "L";
}

export function getNextMiniMvPreset(currentWidth: number): MiniMvPreset {
  const label = getMiniMvPresetLabel(currentWidth);
  const idx = MINI_MV_PRESETS.findIndex((p) => p.id === label);
  return MINI_MV_PRESETS[(idx + 1) % MINI_MV_PRESETS.length];
}

export function loadSavedMiniMvSize(): MiniSize {
  try {
    const raw = window.localStorage.getItem(STORAGE_MV_SIZE_KEY);
    if (!raw) return { width: MINI_MV_PRESETS[0].width, height: MINI_MV_PRESETS[0].height };
    const parsed = JSON.parse(raw) as Partial<MiniSize>;
    if (typeof parsed.width === "number" && typeof parsed.height === "number") {
      return clampMiniMvSize(parsed.width, parsed.height);
    }
  } catch {
    // ignore storage read failures
  }
  return { width: MINI_MV_PRESETS[0].width, height: MINI_MV_PRESETS[0].height };
}

export function saveMiniMvSize(size: MiniSize): void {
  try {
    const clamped = clampMiniMvSize(size.width, size.height);
    window.localStorage.setItem(STORAGE_MV_SIZE_KEY, JSON.stringify(clamped));
  } catch {
    // ignore storage write failures
  }
}

export function loadSavedCompactWidth(): number {
  try {
    const raw = window.localStorage.getItem(STORAGE_COMPACT_WIDTH_KEY);
    if (!raw) return MINI_COMPACT_DEFAULT_WIDTH;
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) {
      return clampMiniCompactWidth(parsed);
    }
  } catch {
    // ignore storage read failures
  }
  return MINI_COMPACT_DEFAULT_WIDTH;
}

export function saveCompactWidth(width: number): void {
  try {
    window.localStorage.setItem(STORAGE_COMPACT_WIDTH_KEY, String(clampMiniCompactWidth(width)));
  } catch {
    // ignore storage write failures
  }
}
