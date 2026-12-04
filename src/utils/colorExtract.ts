export interface TonalPalette {
  accentRgb: [number, number, number];
  tonalHi: string;
  tonalMid: string;
  tonalLo: string;
}

// Velune's default warm stone-olive tonal scheme when idle
const DEFAULT_PALETTE: TonalPalette = {
  accentRgb: [216, 209, 190],
  tonalHi: "#2b2720",
  tonalMid: "#1e1b16",
  tonalLo: "#100e0c",
};

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }
  return [h, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, h) * 255),
    Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
  ];
}

function toHex([r, g, b]: [number, number, number]): string {
  return `#${[r, g, b].map((x) => x.toString(16).padStart(2, "0")).join("")}`;
}

export function applyTonalPalette(palette: TonalPalette = DEFAULT_PALETTE) {
  const [r, g, b] = palette.accentRgb;
  const root = document.documentElement;
  root.style.setProperty("--accent", `rgb(${r}, ${g}, ${b})`);
  root.style.setProperty("--accent-rgb", `${r}, ${g}, ${b}`);
  root.style.setProperty("--pill-bg", `rgba(${r}, ${g}, ${b}, 0.16)`);
  root.style.setProperty("--pill-border", `rgba(${r}, ${g}, ${b}, 0.26)`);
  root.style.setProperty("--tonal-bg-hi", palette.tonalHi);
  root.style.setProperty("--tonal-bg", palette.tonalMid);
  root.style.setProperty("--tonal-bg-lo", palette.tonalLo);
}

/**
 * Extracts a cohesive Material You tonal palette from album cover artwork:
 * a rich, deep surface wash (like Velune's Now Playing backdrop) paired with
 * a tasteful desaturated highlight accent.
 */
export async function extractTonalPalette(imageUrl: string): Promise<TonalPalette> {
  if (!imageUrl) return DEFAULT_PALETTE;

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const size = 28;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return resolve(DEFAULT_PALETTE);

        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        // Bucket hues into 24 slices to pick dominant chromatic character
        const buckets = Array.from({ length: 24 }, () => ({
          weight: 0,
          hSum: 0,
          sSum: 0,
          lSum: 0,
          count: 0,
        }));

        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] < 200) continue;
          const [h, s, l] = rgbToHsl(data[i], data[i + 1], data[i + 2]);
          if (l < 0.08 || l > 0.92) continue;

          const idx = Math.min(23, Math.floor(h * 24));
          const weight = 0.25 + s * 2.4 * (1 - Math.abs(l - 0.5));
          buckets[idx].weight += weight;
          buckets[idx].hSum += h * weight;
          buckets[idx].sSum += s * weight;
          buckets[idx].lSum += l * weight;
          buckets[idx].count += 1;
        }

        const top = buckets.sort((a, b) => b.weight - a.weight)[0];
        if (!top || top.weight <= 0.1) return resolve(DEFAULT_PALETTE);

        const hue = top.hSum / top.weight;
        const avgSat = top.sSum / top.weight;

        // Tasteful Material You clamping: keep saturation restrained, never neon
        const accentSat = Math.min(0.62, Math.max(0.18, avgSat * 0.85));
        const washSat = Math.min(0.54, Math.max(0.14, avgSat * 0.78));

        const accentRgb = hslToRgb(hue, accentSat, 0.76);
        const tonalHi = toHex(hslToRgb(hue, washSat, 0.23));
        const tonalMid = toHex(hslToRgb(hue, washSat * 0.92, 0.15));
        const tonalLo = toHex(hslToRgb(hue, washSat * 0.85, 0.08));

        resolve({ accentRgb, tonalHi, tonalMid, tonalLo });
      } catch {
        resolve(DEFAULT_PALETTE);
      }
    };
    img.onerror = () => resolve(DEFAULT_PALETTE);
    img.src = imageUrl;
  });
}
