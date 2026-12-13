import { artistNames, proxyImageUrl } from "../api/tauri";
import type { ListeningStats, LyricLine, Track } from "../types/music";

export type ShareCardKind = "lyrics" | "now_playing" | "recap";
export type ShareCardAspect = "square" | "story";
export type ShareCardTheme = "artwork" | "obsidian" | "paper";
export type RecapRangeDays = 7 | 30 | null;

export interface ShareCardSpec {
  kind: ShareCardKind;
  aspect: ShareCardAspect;
  theme: ShareCardTheme;
  accentRgb: string;
  serverPort: number;
  serverToken: string;
  track?: Track | null;
  selectedLyrics?: LyricLine[];
  includeRomanization?: boolean;
  stats?: ListeningStats | null;
  recapDays?: RecapRangeDays;
  username?: string | null;
}

export function getCardDimensions(aspect: ShareCardAspect): { width: number; height: number } {
  return aspect === "story" ? { width: 1080, height: 1920 } : { width: 1080, height: 1080 };
}

export function formatRecapDuration(totalMinutes: number): string {
  const safe = Math.max(0, Math.floor(totalMinutes));
  if (safe >= 60) {
    const h = Math.floor(safe / 60);
    const m = safe % 60;
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }
  return `${safe} min`;
}

export function getRecapPeriodTitle(days: RecapRangeDays): { kicker: string; title: string } {
  const now = new Date();
  const monthLabel = now.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  if (days === 7) {
    return { kicker: "WEEKLY RECAP", title: "Last 7 Days" };
  }
  if (days === 30) {
    return { kicker: "MONTHLY RECAP", title: monthLabel };
  }
  return { kicker: "LISTENING RECAP", title: "All-Time Archive" };
}

export function sanitizeCardFilename(kind: ShareCardKind, detail: string): string {
  const slug = detail
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 42);
  return `velune-${kind.replace("_", "-")}${slug ? `-${slug}` : ""}`;
}

function parseRgbTuple(rgb: string): [number, number, number] {
  const parts = rgb
    .split(/[,\s]+/)
    .map((n) => Number.parseInt(n.trim(), 10))
    .filter((n) => Number.isFinite(n));
  if (parts.length >= 3) {
    return [
      Math.max(0, Math.min(255, parts[0])),
      Math.max(0, Math.min(255, parts[1])),
      Math.max(0, Math.min(255, parts[2])),
    ];
  }
  return [196, 178, 152];
}

function mixRgb(
  a: [number, number, number],
  b: [number, number, number],
  t: number
): [number, number, number] {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

function rgbCss(c: [number, number, number], alpha = 1): string {
  return alpha >= 1 ? `rgb(${c[0]}, ${c[1]}, ${c[2]})` : `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${alpha})`;
}

/**
 * Wraps text for Canvas 2D across both Latin words and CJK/Hangul/Kana strings.
 */
export function wrapCanvasLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) return [];

  const tokens = cleaned.includes(" ") ? cleaned.split(" ") : Array.from(cleaned);
  const joiner = cleaned.includes(" ") ? " " : "";
  const lines: string[] = [];
  let current = "";

  const pushWrappedLongToken = (tok: string) => {
    let chunk = "";
    for (const ch of Array.from(tok)) {
      const next = chunk + ch;
      if (chunk && ctx.measureText(next).width > maxWidth) {
        lines.push(chunk);
        chunk = ch;
        if (lines.length >= maxLines) return "";
      } else {
        chunk = next;
      }
    }
    return chunk;
  };

  for (const tok of tokens) {
    const candidate = current ? `${current}${joiner}${tok}` : tok;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else if (!current) {
      current = pushWrappedLongToken(tok);
    } else {
      lines.push(current);
      if (lines.length >= maxLines) {
        current = "";
        break;
      }
      if (ctx.measureText(tok).width <= maxWidth) {
        current = tok;
      } else {
        current = pushWrappedLongToken(tok);
      }
    }
    if (lines.length >= maxLines) break;
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  }

  // Ellipsize final line if content overflowed
  if (lines.length === maxLines) {
    const joined = lines.join(joiner);
    if (joined.length < cleaned.length) {
      let last = lines[maxLines - 1];
      while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) {
        last = last.slice(0, -1).trimEnd();
      }
      lines[maxLines - 1] = `${last}…`;
    }
  }
  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawImageCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number
) {
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, radius);
  ctx.clip();
  const imgRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
  const boxRatio = w / Math.max(1, h);
  let sx = 0;
  let sy = 0;
  let sw = img.naturalWidth;
  let sh = img.naturalHeight;
  if (imgRatio > boxRatio) {
    sw = img.naturalHeight * boxRatio;
    sx = (img.naturalWidth - sw) / 2;
  } else {
    sh = img.naturalWidth / boxRatio;
    sy = (img.naturalHeight - sh) / 2;
  }
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
  ctx.restore();
}

function loadCorsImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!url) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = "anonymous";
    const timer = window.setTimeout(() => resolve(null), 5000);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = url;
  });
}

async function resolveArtworkImage(
  url: string | undefined,
  serverPort: number,
  serverToken: string
): Promise<HTMLImageElement | null> {
  if (!url) return null;
  if (url.startsWith("data:") || url.startsWith("blob:")) {
    return loadCorsImage(url);
  }
  if (serverPort > 0 && serverToken) {
    const proxied = proxyImageUrl(serverPort, serverToken, url);
    const img = await loadCorsImage(proxied);
    if (img) return img;
  }
  return loadCorsImage(url);
}

interface PaletteTokens {
  bgTop: string;
  bgBottom: string;
  glowA: string;
  glowB: string;
  cardBg: string;
  cardBorder: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  accentSoft: string;
}

function buildPalette(theme: ShareCardTheme, accentRgbStr: string): PaletteTokens {
  const accent = parseRgbTuple(accentRgbStr);
  if (theme === "paper") {
    const deepAccent = mixRgb(accent, [36, 30, 26], 0.55);
    return {
      bgTop: "#f5f1e8",
      bgBottom: "#e8e1d3",
      glowA: rgbCss(accent, 0.22),
      glowB: rgbCss(accent, 0.1),
      cardBg: "rgba(255, 255, 255, 0.62)",
      cardBorder: "rgba(22, 20, 18, 0.09)",
      textPrimary: "#161513",
      textSecondary: "#4c4842",
      textMuted: "#7a746a",
      accent: rgbCss(deepAccent),
      accentSoft: rgbCss(accent, 0.18),
    };
  }
  if (theme === "obsidian") {
    const brightAccent = mixRgb(accent, [255, 255, 255], 0.22);
    return {
      bgTop: "#111110",
      bgBottom: "#080807",
      glowA: rgbCss(accent, 0.2),
      glowB: rgbCss(accent, 0.08),
      cardBg: "rgba(255, 255, 255, 0.045)",
      cardBorder: "rgba(255, 255, 255, 0.09)",
      textPrimary: "#f5f5f4",
      textSecondary: "rgba(245, 245, 244, 0.72)",
      textMuted: "rgba(245, 245, 244, 0.45)",
      accent: rgbCss(brightAccent),
      accentSoft: rgbCss(accent, 0.2),
    };
  }
  // "artwork" — rich atmospheric tint derived from cover accent
  const darkTop = mixRgb(accent, [14, 14, 13], 0.72);
  const darkBottom = mixRgb(accent, [7, 7, 7], 0.88);
  const brightAccent = mixRgb(accent, [255, 255, 255], 0.34);
  return {
    bgTop: rgbCss(darkTop),
    bgBottom: rgbCss(darkBottom),
    glowA: rgbCss(accent, 0.34),
    glowB: rgbCss(accent, 0.14),
    cardBg: "rgba(255, 255, 255, 0.07)",
    cardBorder: "rgba(255, 255, 255, 0.12)",
    textPrimary: "#faf9f7",
    textSecondary: "rgba(250, 249, 247, 0.78)",
    textMuted: "rgba(250, 249, 247, 0.5)",
    accent: rgbCss(brightAccent),
    accentSoft: rgbCss(accent, 0.26),
  };
}

function drawBackdrop(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  palette: PaletteTokens,
  ambientImg: HTMLImageElement | null,
  theme: ShareCardTheme
) {
  const grad = ctx.createLinearGradient(0, 0, w * 0.4, h);
  grad.addColorStop(0, palette.bgTop);
  grad.addColorStop(1, palette.bgBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  if (ambientImg && theme === "artwork") {
    // Fast smooth ambient wash via tiny offscreen canvas (avoids heavy full-res CPU blur)
    const tiny = document.createElement("canvas");
    tiny.width = 96;
    tiny.height = 96;
    const tctx = tiny.getContext("2d");
    if (tctx) {
      tctx.filter = "blur(8px) saturate(1.3)";
      tctx.drawImage(ambientImg, -12, -12, 120, 120);
      ctx.save();
      ctx.globalAlpha = 0.28;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(tiny, -40, -40, w + 80, h + 80);
      ctx.restore();
      ctx.fillStyle = "rgba(8, 8, 8, 0.42)";
      ctx.fillRect(0, 0, w, h);
    }
  }

  const orb1 = ctx.createRadialGradient(w * 0.14, h * 0.12, 20, w * 0.14, h * 0.12, w * 0.78);
  orb1.addColorStop(0, palette.glowA);
  orb1.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = orb1;
  ctx.fillRect(0, 0, w, h);

  const orb2 = ctx.createRadialGradient(w * 0.88, h * 0.84, 20, w * 0.88, h * 0.84, w * 0.65);
  orb2.addColorStop(0, palette.glowB);
  orb2.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = orb2;
  ctx.fillRect(0, 0, w, h);

  // Crisp subtle inner framing border
  ctx.strokeStyle = palette.cardBorder;
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, 28, 28, w - 56, h - 56, 36);
  ctx.stroke();
}

function drawVeluneBrandMark(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  color: string
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = color;
  ctx.lineWidth = size * 0.11;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(size * 0.16, size * 0.22);
  ctx.lineTo(size * 0.5, size * 0.82);
  ctx.lineTo(size * 0.84, size * 0.22);
  ctx.stroke();
  ctx.restore();
}

function drawFooter(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  palette: PaletteTokens,
  rightLabel: string
) {
  const y = h - 86;
  ctx.save();
  drawRoundedRect(ctx, 84, y - 22, 42, 42, 12);
  ctx.fillStyle = palette.accentSoft;
  ctx.fill();
  drawVeluneBrandMark(ctx, 92, y - 14, 26, palette.accent);

  ctx.fillStyle = palette.textPrimary;
  ctx.font = '600 24px "Outfit", "DM Sans", "Segoe UI", sans-serif';
  ctx.textBaseline = "middle";
  ctx.fillText("Velune", 142, y - 1);

  ctx.fillStyle = palette.textMuted;
  ctx.font = '500 20px "JetBrains Mono", "DM Sans", monospace';
  ctx.textAlign = "right";
  ctx.fillText(rightLabel, w - 84, y - 1);
  ctx.restore();
}

function drawCoverFallback(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  radius: number,
  palette: PaletteTokens,
  letter: string
) {
  ctx.save();
  drawRoundedRect(ctx, x, y, size, size, radius);
  ctx.fillStyle = palette.cardBg;
  ctx.fill();
  ctx.strokeStyle = palette.cardBorder;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = palette.accent;
  ctx.font = `700 ${Math.round(size * 0.36)}px "Outfit", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(letter.slice(0, 1).toUpperCase() || "V", x + size / 2, y + size / 2 + 4);
  ctx.restore();
}

export async function renderShareCardToCanvas(
  canvas: HTMLCanvasElement,
  spec: ShareCardSpec
): Promise<void> {
  const { width, height } = getCardDimensions(spec.aspect);
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  // Ensure web fonts are loaded before measuring/drawing text
  if (document.fonts && document.fonts.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // fallback safely to system sans
    }
  }

  const palette = buildPalette(spec.theme, spec.accentRgb);
  const isStory = spec.aspect === "story";

  if (spec.kind === "recap") {
    const stats = spec.stats;
    const topTracks = stats?.topTracks ?? [];
    const topArtists = stats?.topArtists ?? [];
    const coverUrls = topTracks
      .map((t) => t.track.thumbnail)
      .filter(Boolean)
      .slice(0, 4);
    const loadedCovers = await Promise.all(
      coverUrls.map((u) => resolveArtworkImage(u, spec.serverPort, spec.serverToken))
    );
    const validCovers = loadedCovers.filter((im): im is HTMLImageElement => Boolean(im));
    drawBackdrop(ctx, width, height, palette, validCovers[0] ?? null, spec.theme);

    const period = getRecapPeriodTitle(spec.recapDays ?? null);
    const padX = 84;
    let cursorY = isStory ? 136 : 98;

    // Header kicker + title
    ctx.fillStyle = palette.accent;
    ctx.font = '600 22px "JetBrains Mono", monospace';
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(period.kicker, padX, cursorY);
    cursorY += 38;

    ctx.fillStyle = palette.textPrimary;
    ctx.font = `700 ${isStory ? 66 : 54}px "Outfit", "DM Sans", sans-serif`;
    ctx.fillText(period.title, padX, cursorY);
    cursorY += isStory ? 92 : 76;

    // Hero stats block + 2x2 mosaic
    const mosaicSize = isStory ? 250 : 210;
    const heroBoxH = mosaicSize + 44;
    drawRoundedRect(ctx, padX, cursorY, width - padX * 2, heroBoxH, 28);
    ctx.fillStyle = palette.cardBg;
    ctx.fill();
    ctx.strokeStyle = palette.cardBorder;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const mosaicX = padX + 22;
    const mosaicY = cursorY + 22;
    if (validCovers.length > 0) {
      ctx.save();
      drawRoundedRect(ctx, mosaicX, mosaicY, mosaicSize, mosaicSize, 20);
      ctx.clip();
      const half = mosaicSize / 2;
      for (let i = 0; i < 4; i++) {
        const im = validCovers[i % validCovers.length];
        drawImageCover(
          ctx,
          im,
          mosaicX + (i % 2) * half,
          mosaicY + Math.floor(i / 2) * half,
          half,
          half,
          0
        );
      }
      ctx.restore();
    } else {
      drawCoverFallback(ctx, mosaicX, mosaicY, mosaicSize, 20, palette, "V");
    }

    const statX = mosaicX + mosaicSize + 36;
    ctx.fillStyle = palette.textMuted;
    ctx.font = '500 22px "DM Sans", sans-serif';
    ctx.fillText("TOTAL TIME LISTENED", statX, mosaicY + 18);

    ctx.fillStyle = palette.accent;
    ctx.font = `700 ${isStory ? 74 : 64}px "Outfit", sans-serif`;
    ctx.fillText(formatRecapDuration(stats?.estimatedMinutes ?? 0), statX, mosaicY + 54);

    ctx.fillStyle = palette.textSecondary;
    ctx.font = '500 25px "DM Sans", sans-serif';
    ctx.fillText(
      `${stats?.totalPlays ?? 0} plays · ${stats?.uniqueTracks ?? 0} unique tracks`,
      statX,
      mosaicY + (isStory ? 152 : 138)
    );

    if (spec.username) {
      ctx.fillStyle = palette.textMuted;
      ctx.font = '500 21px "JetBrains Mono", monospace';
      ctx.fillText(`@${spec.username}`, statX, mosaicY + (isStory ? 196 : 178));
    }

    cursorY += heroBoxH + (isStory ? 54 : 36);

    const trackLimit = isStory ? 5 : 4;
    const artistLimit = isStory ? 5 : 4;

    if (isStory) {
      // Story layout: stacked Top Songs + Top Artists
      ctx.fillStyle = palette.textMuted;
      ctx.font = '600 21px "JetBrains Mono", monospace';
      ctx.fillText("TOP SONGS", padX, cursorY);
      cursorY += 38;

      for (let i = 0; i < Math.min(trackLimit, topTracks.length); i++) {
        const item = topTracks[i];
        const rowH = 88;
        drawRoundedRect(ctx, padX, cursorY, width - padX * 2, rowH, 18);
        ctx.fillStyle = palette.cardBg;
        ctx.fill();

        ctx.fillStyle = palette.accent;
        ctx.font = '700 26px "JetBrains Mono", monospace';
        ctx.textBaseline = "middle";
        ctx.fillText(String(i + 1).padStart(2, "0"), padX + 24, cursorY + rowH / 2);

        const titleLines = wrapCanvasLines(ctx, item.track.title, 610, 1);
        ctx.fillStyle = palette.textPrimary;
        ctx.font = '600 27px "Outfit", "DM Sans", sans-serif';
        ctx.fillText(titleLines[0] ?? item.track.title, padX + 80, cursorY + 31);

        ctx.fillStyle = palette.textSecondary;
        ctx.font = '400 22px "DM Sans", sans-serif';
        const subLines = wrapCanvasLines(ctx, artistNames(item.track), 610, 1);
        ctx.fillText(subLines[0] ?? artistNames(item.track), padX + 80, cursorY + 61);

        ctx.fillStyle = palette.textMuted;
        ctx.font = '500 21px "JetBrains Mono", monospace';
        ctx.textAlign = "right";
        ctx.fillText(`${item.playCount}×`, width - padX - 24, cursorY + rowH / 2);
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        cursorY += rowH + 14;
      }

      cursorY += 28;
      ctx.fillStyle = palette.textMuted;
      ctx.font = '600 21px "JetBrains Mono", monospace';
      ctx.fillText("TOP ARTISTS", padX, cursorY);
      cursorY += 38;

      for (let i = 0; i < Math.min(artistLimit, topArtists.length); i++) {
        const artist = topArtists[i];
        const rowH = 72;
        drawRoundedRect(ctx, padX, cursorY, width - padX * 2, rowH, 16);
        ctx.fillStyle = palette.cardBg;
        ctx.fill();

        ctx.fillStyle = palette.accent;
        ctx.font = '700 23px "JetBrains Mono", monospace';
        ctx.textBaseline = "middle";
        ctx.fillText(String(i + 1).padStart(2, "0"), padX + 24, cursorY + rowH / 2);

        ctx.fillStyle = palette.textPrimary;
        ctx.font = '600 26px "Outfit", "DM Sans", sans-serif';
        const nameLines = wrapCanvasLines(ctx, artist.artistName, 620, 1);
        ctx.fillText(nameLines[0] ?? artist.artistName, padX + 80, cursorY + rowH / 2);

        ctx.fillStyle = palette.textMuted;
        ctx.font = '500 21px "JetBrains Mono", monospace';
        ctx.textAlign = "right";
        ctx.fillText(`${artist.playCount} plays`, width - padX - 24, cursorY + rowH / 2);
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        cursorY += rowH + 12;
      }
    } else {
      // Square layout: two balanced columns (Top Songs | Top Artists)
      const colGap = 28;
      const colW = (width - padX * 2 - colGap) / 2;

      const drawColumn = (
        x: number,
        heading: string,
        rows: Array<{ primary: string; secondary?: string; count: string }>
      ) => {
        let y = cursorY;
        ctx.fillStyle = palette.textMuted;
        ctx.font = '600 19px "JetBrains Mono", monospace';
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillText(heading, x, y);
        y += 34;

        for (let i = 0; i < rows.length; i++) {
          const r = rows[i];
          const rowH = 78;
          drawRoundedRect(ctx, x, y, colW, rowH, 16);
          ctx.fillStyle = palette.cardBg;
          ctx.fill();

          ctx.fillStyle = palette.accent;
          ctx.font = '700 21px "JetBrains Mono", monospace';
          ctx.textBaseline = "middle";
          ctx.fillText(String(i + 1).padStart(2, "0"), x + 18, y + rowH / 2);

          ctx.fillStyle = palette.textPrimary;
          ctx.font = '600 22px "Outfit", "DM Sans", sans-serif';
          const pLines = wrapCanvasLines(ctx, r.primary, colW - 128, 1);
          ctx.fillText(pLines[0] ?? r.primary, x + 58, r.secondary ? y + 27 : y + rowH / 2);

          if (r.secondary) {
            ctx.fillStyle = palette.textSecondary;
            ctx.font = '400 18px "DM Sans", sans-serif';
            const sLines = wrapCanvasLines(ctx, r.secondary, colW - 128, 1);
            ctx.fillText(sLines[0] ?? r.secondary, x + 58, y + 53);
          }

          ctx.fillStyle = palette.textMuted;
          ctx.font = '500 18px "JetBrains Mono", monospace';
          ctx.textAlign = "right";
          ctx.fillText(r.count, x + colW - 18, y + rowH / 2);
          ctx.textAlign = "left";
          ctx.textBaseline = "top";
          y += rowH + 12;
        }
      };

      drawColumn(
        padX,
        "TOP SONGS",
        topTracks.slice(0, trackLimit).map((t) => ({
          primary: t.track.title,
          secondary: artistNames(t.track),
          count: `${t.playCount}×`,
        }))
      );

      drawColumn(
        padX + colW + colGap,
        "TOP ARTISTS",
        topArtists.slice(0, artistLimit).map((a) => ({
          primary: a.artistName,
          count: `${a.playCount}×`,
        }))
      );
    }

    drawFooter(ctx, width, height, palette, "LISTENING RECAP");
    return;
  }

  // --- TRACK-BASED CARDS: "lyrics" & "now_playing" ---
  const track = spec.track;
  const coverImg = await resolveArtworkImage(track?.thumbnail, spec.serverPort, spec.serverToken);
  drawBackdrop(ctx, width, height, palette, coverImg, spec.theme);

  const padX = 88;
  const titleText = track?.title || "Velune Desktop";
  const artistText = track ? artistNames(track) : "YouTube Music";
  const albumText = track?.album?.name || "";

  if (spec.kind === "now_playing") {
    const coverSize = isStory ? 660 : 500;
    const coverX = Math.round((width - coverSize) / 2);
    const coverY = isStory ? 290 : 124;

    // Soft elevated artwork drop shadow
    ctx.save();
    ctx.shadowColor = "rgba(0, 0, 0, 0.48)";
    ctx.shadowBlur = 54;
    ctx.shadowOffsetY = 26;
    drawRoundedRect(ctx, coverX, coverY, coverSize, coverSize, 36);
    ctx.fillStyle = "rgba(0,0,0,0.4)";
    ctx.fill();
    ctx.restore();

    if (coverImg) {
      drawImageCover(ctx, coverImg, coverX, coverY, coverSize, coverSize, 36);
    } else {
      drawCoverFallback(ctx, coverX, coverY, coverSize, 36, palette, titleText);
    }

    // Specular rim around cover
    ctx.strokeStyle = palette.cardBorder;
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, coverX, coverY, coverSize, coverSize, 36);
    ctx.stroke();

    // Kicker badge
    let textY = coverY + coverSize + (isStory ? 90 : 54);
    ctx.fillStyle = palette.accent;
    ctx.font = '600 20px "JetBrains Mono", monospace';
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText("NOW PLAYING", width / 2, textY);
    textY += 42;

    ctx.fillStyle = palette.textPrimary;
    ctx.font = `700 ${isStory ? 60 : 48}px "Outfit", "DM Sans", sans-serif`;
    const titleLines = wrapCanvasLines(ctx, titleText, width - padX * 2, 2);
    for (const line of titleLines) {
      ctx.fillText(line, width / 2, textY);
      textY += isStory ? 72 : 58;
    }

    ctx.fillStyle = palette.textSecondary;
    ctx.font = `500 ${isStory ? 34 : 28}px "DM Sans", sans-serif`;
    const subStr = albumText && albumText !== titleText ? `${artistText} · ${albumText}` : artistText;
    const subLines = wrapCanvasLines(ctx, subStr, width - padX * 2, 2);
    textY += 8;
    for (const line of subLines) {
      ctx.fillText(line, width / 2, textY);
      textY += isStory ? 44 : 36;
    }

    // Minimal decorative audio bars
    const barHeights = [16, 30, 46, 26, 52, 34, 22, 42, 28, 18];
    const barW = 8;
    const barGap = 12;
    const totalW = barHeights.length * barW + (barHeights.length - 1) * barGap;
    const barStartX = (width - totalW) / 2;
    const barBaseY = Math.min(height - 175, textY + (isStory ? 84 : 36));
    ctx.fillStyle = palette.accent;
    barHeights.forEach((bh, idx) => {
      const bx = barStartX + idx * (barW + barGap);
      drawRoundedRect(ctx, bx, barBaseY + (54 - bh) / 2, barW, bh, 4);
      ctx.fill();
    });

    drawFooter(ctx, width, height, palette, "NOW PLAYING");
    return;
  }

  // --- LYRICS QUOTE CARD ---
  const headerY = isStory ? 168 : 96;
  const thumbSize = isStory ? 124 : 104;
  if (coverImg) {
    drawImageCover(ctx, coverImg, padX, headerY, thumbSize, thumbSize, 22);
  } else {
    drawCoverFallback(ctx, padX, headerY, thumbSize, 22, palette, titleText);
  }
  ctx.strokeStyle = palette.cardBorder;
  ctx.lineWidth = 1.5;
  drawRoundedRect(ctx, padX, headerY, thumbSize, thumbSize, 22);
  ctx.stroke();

  const metaX = padX + thumbSize + 28;
  const metaMaxW = width - metaX - padX;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";

  ctx.fillStyle = palette.textPrimary;
  ctx.font = `700 ${isStory ? 38 : 32}px "Outfit", "DM Sans", sans-serif`;
  const hTitle = wrapCanvasLines(ctx, titleText, metaMaxW, 1)[0] ?? titleText;
  ctx.fillText(hTitle, metaX, headerY + (isStory ? 20 : 14));

  ctx.fillStyle = palette.textSecondary;
  ctx.font = `500 ${isStory ? 26 : 23}px "DM Sans", sans-serif`;
  const hArtist = wrapCanvasLines(ctx, artistText, metaMaxW, 1)[0] ?? artistText;
  ctx.fillText(hArtist, metaX, headerY + (isStory ? 70 : 56));

  // Decorative opening quote accent
  const lyricsTop = headerY + thumbSize + (isStory ? 110 : 72);
  const lyricsBottom = height - (isStory ? 220 : 170);
  const availableH = Math.max(240, lyricsBottom - lyricsTop);

  const rawLines = (spec.selectedLyrics ?? [])
    .filter((l) => l.text.trim().length > 0)
    .slice(0, 4);
  const quoteLines =
    rawLines.length > 0
      ? rawLines
      : [{ startMs: 0, text: titleText, romanized: null, words: [] }];

  // Adapt font size cleanly to number of lines & aspect
  const totalChars = quoteLines.reduce((acc, l) => acc + l.text.length, 0);
  let mainSize = isStory ? 62 : 52;
  if (quoteLines.length >= 4 || totalChars > 130) {
    mainSize = isStory ? 48 : 38;
  } else if (quoteLines.length === 3 || totalChars > 85) {
    mainSize = isStory ? 54 : 44;
  }
  const romSize = Math.round(mainSize * 0.48);
  const lineMaxW = width - padX * 2;

  type MeasuredBlock = { main: string[]; rom: string[] };
  const blocks: MeasuredBlock[] = quoteLines.map((line) => {
    ctx.font = `700 ${mainSize}px "Outfit", "DM Sans", "Segoe UI", sans-serif`;
    const main = wrapCanvasLines(ctx, line.text, lineMaxW, 3);
    let rom: string[] = [];
    if (spec.includeRomanization && line.romanized?.trim()) {
      ctx.font = `500 ${romSize}px "DM Sans", "Segoe UI", sans-serif`;
      rom = wrapCanvasLines(ctx, line.romanized, lineMaxW, 2);
    }
    return { main, rom };
  });

  const mainLineH = Math.round(mainSize * 1.24);
  const romLineH = Math.round(romSize * 1.35);
  const blockGap = Math.round(mainSize * 0.56);
  const totalBlockH = blocks.reduce((acc, b, idx) => {
    const h =
      b.main.length * mainLineH +
      (b.rom.length > 0 ? 12 + b.rom.length * romLineH : 0) +
      (idx < blocks.length - 1 ? blockGap : 0);
    return acc + h;
  }, 0);

  let y = lyricsTop + Math.max(0, Math.round((availableH - totalBlockH) / 2));

  // Accent vertical quote bar on left edge of lyric block
  ctx.fillStyle = palette.accent;
  drawRoundedRect(ctx, padX - 26, y + 6, 6, Math.max(48, Math.min(totalBlockH - 12, availableH)), 3);
  ctx.fill();

  for (const b of blocks) {
    ctx.fillStyle = palette.textPrimary;
    ctx.font = `700 ${mainSize}px "Outfit", "DM Sans", "Segoe UI", sans-serif`;
    for (const ml of b.main) {
      ctx.fillText(ml, padX, y);
      y += mainLineH;
    }
    if (b.rom.length > 0) {
      y += 12;
      ctx.fillStyle = palette.textSecondary;
      ctx.font = `500 ${romSize}px "DM Sans", "Segoe UI", sans-serif`;
      for (const rl of b.rom) {
        ctx.fillText(rl, padX, y);
        y += romLineH;
      }
    }
    y += blockGap;
  }

  drawFooter(ctx, width, height, palette, "LYRICS");
}

export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Could not encode PNG blob"));
    }, "image/png");
  });
}

export function canvasToPngBase64(canvas: HTMLCanvasElement): string {
  return canvas.toDataURL("image/png");
}
