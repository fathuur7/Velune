import { useEffect, useRef, useState } from "react";
import { Disc3, Sparkles } from "lucide-react";
import type { DualDeckAudioEngine } from "../audio/AudioEngine";

type SceneKind = "cat" | "cassette";

interface Particle {
  x: number;
  y: number;
  vy: number;
  vx: number;
  kind: "note1" | "note2" | "heart" | "zzz";
  life: number;
  maxLife: number;
}

const GRID_W = 68;
const GRID_H = 38;

// 5x5 / 5x6 crisp pixel bitmaps
const BITMAP_NOTE1 = [
  "..111",
  "..1..",
  "..1..",
  "111..",
  "111..",
];

const BITMAP_NOTE2 = [
  ".11111",
  ".1...1",
  ".1...1",
  "11..11",
  "11..11",
];

const BITMAP_HEART = [
  ".1.1.",
  "11111",
  "11111",
  ".111.",
  "..1..",
];

const BITMAP_Z = [
  "1111",
  "..1.",
  ".1..",
  "1111",
];

function drawBitmap(
  ctx: CanvasRenderingContext2D,
  bitmap: string[],
  ox: number,
  oy: number,
  color: string
) {
  ctx.fillStyle = color;
  const rx = Math.round(ox);
  const ry = Math.round(oy);
  for (let y = 0; y < bitmap.length; y++) {
    const row = bitmap[y];
    for (let x = 0; x < row.length; x++) {
      if (row[x] === "1") {
        ctx.fillRect(rx + x, ry + y, 1, 1);
      }
    }
  }
}

function readAccentHex(): string {
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue("--accent")
    .trim();
  return raw || "#eeb2a6";
}

function readAccentRgb(): string {
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue("--accent-rgb")
    .trim();
  return raw || "238, 178, 166";
}

interface PixelCompanionProps {
  engine: DualDeckAudioEngine | null;
  isPlaying: boolean;
  trackTitle?: string | null;
}

export function PixelCompanion({ engine, isPlaying, trackTitle }: PixelCompanionProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [scene, setScene] = useState<SceneKind>("cat");
  const sceneRef = useRef<SceneKind>(scene);
  sceneRef.current = scene;

  const isPlayingRef = useRef<boolean>(isPlaying);
  isPlayingRef.current = isPlaying;

  const hopTimerRef = useRef<number>(0);
  const particlesRef = useRef<Particle[]>([]);

  const triggerPetInteraction = () => {
    hopTimerRef.current = 10; // ~0.85s cheerful bounce & blush
    const p = particlesRef.current;
    for (let i = 0; i < 3; i++) {
      p.push({
        x: 24 + i * 6 + (Math.random() * 2 - 1),
        y: 10 + (i % 2) * 2,
        vx: (i - 1) * 0.25,
        vy: -0.45 - Math.random() * 0.2,
        kind: "heart",
        life: 0,
        maxLife: 18 + Math.floor(Math.random() * 6),
      });
    }
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const freqBuf = new Uint8Array(new ArrayBuffer(128));
    let frame = 0;
    let timerId: number | null = null;

    const isHidden = () =>
      document.hidden || document.documentElement.classList.contains("velune-hidden");

    const drawRoomBackdrop = (accentRgb: string, t: number) => {
      // Deep cozy midnight room wall
      ctx.fillStyle = "#111015";
      ctx.fillRect(0, 0, GRID_W, GRID_H);

      // Subtle dithered tonal wall glow behind desk
      ctx.fillStyle = `rgba(${accentRgb}, 0.12)`;
      ctx.fillRect(10, 4, 48, 24);
      ctx.fillStyle = `rgba(${accentRgb}, 0.08)`;
      ctx.fillRect(4, 8, 60, 20);

      // Night pixel window (top-left)
      ctx.fillStyle = "#25232e";
      ctx.fillRect(4, 3, 15, 13);
      ctx.fillStyle = "#0b0d18";
      ctx.fillRect(5, 4, 13, 11);
      // Window muntin crossbars
      ctx.fillStyle = "#25232e";
      ctx.fillRect(11, 4, 1, 11);
      ctx.fillRect(5, 9, 13, 1);
      // Crescent moon
      ctx.fillStyle = "#f7e7b4";
      ctx.fillRect(7, 5, 2, 1);
      ctx.fillRect(6, 6, 1, 2);
      ctx.fillRect(7, 8, 2, 1);
      // Twinkling stars
      const starOn = Math.floor(t / 8) % 2 === 0;
      ctx.fillStyle = starOn ? "#d6e4ff" : "#5e6a87";
      ctx.fillRect(14, 6, 1, 1);
      ctx.fillStyle = !starOn ? "#ffe9b8" : "#5e6a87";
      ctx.fillRect(16, 12, 1, 1);
      ctx.fillRect(8, 12, 1, 1);

      // Cozy pixel desk lamp (top-right)
      ctx.fillStyle = "#3a3633";
      ctx.fillRect(60, 17, 1, 12);
      ctx.fillRect(58, 28, 5, 1);
      ctx.fillStyle = "#d9a66c";
      ctx.fillRect(57, 14, 6, 3);
      ctx.fillStyle = "#fff1c7";
      ctx.fillRect(58, 17, 4, 1);
      // Warm soft pixel light cone
      ctx.fillStyle = "rgba(255, 226, 156, 0.09)";
      ctx.fillRect(55, 18, 9, 10);

      // Desk surface
      ctx.fillStyle = "#2b2422";
      ctx.fillRect(0, 29, GRID_W, 9);
      ctx.fillStyle = "#3c322f";
      ctx.fillRect(0, 29, GRID_W, 1);
      ctx.fillStyle = "#1f1918";
      ctx.fillRect(0, 32, GRID_W, 6);
    };

    const drawCatScene = (
      playing: boolean,
      accent: string,
      accentRgb: string,
      bass: number,
      bars: number[],
      t: number
    ) => {
      drawRoomBackdrop(accentRgb, t);

      const hopping = hopTimerRef.current > 0;
      const beatBob = playing
        ? bass > 0.32
          ? -1
          : Math.floor(t / 3) % 2 === 0
            ? 0
            : 1
        : Math.floor(t / 14) % 2 === 0
          ? 0
          : 1;
      const hopY = hopping ? (hopTimerRef.current % 4 < 2 ? -2 : -1) : 0;
      const by = beatBob + hopY;

      // Tail swaying behind cat
      const tailPhase = playing ? Math.floor(t / 3) % 4 : Math.floor(t / 12) % 2;
      ctx.fillStyle = "#222129";
      const tx = 18 + (tailPhase === 1 ? -1 : tailPhase === 3 ? 1 : 0);
      ctx.fillRect(tx, 23, 2, 5);
      ctx.fillRect(tx - 1, 20, 2, 4);
      ctx.fillStyle = accent;
      ctx.fillRect(tx - 1, 19, 2, 1);

      // Cat body (round cozy tuxedo cat)
      ctx.fillStyle = "#26252f";
      ctx.fillRect(22, 20 + by, 14, 9 - Math.min(0, by));
      // White belly patch
      ctx.fillStyle = "#ebe6df";
      ctx.fillRect(26, 23 + by, 6, 6);

      // Cat head
      ctx.fillStyle = "#26252f";
      ctx.fillRect(23, 12 + by, 12, 9);
      ctx.fillRect(22, 14 + by, 14, 6);
      // Ears (twitch subtly while playing)
      const earTwitch = playing && t % 29 === 0 ? 1 : 0;
      ctx.fillRect(23, 9 + by + earTwitch, 3, 3);
      ctx.fillRect(32, 9 + by, 3, 3);
      // Inner pink ears
      ctx.fillStyle = "#e89ca8";
      ctx.fillRect(24, 10 + by + earTwitch, 1, 2);
      ctx.fillRect(33, 10 + by, 1, 2);

      // Velune Headphones over head!
      ctx.fillStyle = accent;
      ctx.fillRect(24, 8 + by, 10, 1); // headband top
      ctx.fillRect(22, 9 + by, 2, 5); // left strap
      ctx.fillRect(34, 9 + by, 2, 5); // right strap
      ctx.fillStyle = "#f5f5f4";
      ctx.fillRect(20, 13 + by, 3, 5); // left earcup
      ctx.fillRect(35, 13 + by, 3, 5); // right earcup
      ctx.fillStyle = accent;
      ctx.fillRect(21, 14 + by, 1, 3);
      ctx.fillRect(36, 14 + by, 1, 3);

      // Cat Face (eyes, nose, blush)
      const blinking = t % 42 === 0 || t % 42 === 1;
      if (hopping) {
        // Super happy ^ ^ eyes + rosy cheeks
        ctx.fillStyle = "#fff8eb";
        ctx.fillRect(25, 15 + by, 1, 1);
        ctx.fillRect(26, 14 + by, 1, 1);
        ctx.fillRect(27, 15 + by, 1, 1);
        ctx.fillRect(30, 15 + by, 1, 1);
        ctx.fillRect(31, 14 + by, 1, 1);
        ctx.fillRect(32, 15 + by, 1, 1);
        ctx.fillStyle = "#f28b9c";
        ctx.fillRect(24, 17 + by, 2, 1);
        ctx.fillRect(32, 17 + by, 2, 1);
      } else if (!playing) {
        // Sleepy closed eyes (- -)
        ctx.fillStyle = "#a8a4b0";
        ctx.fillRect(25, 16 + by, 3, 1);
        ctx.fillRect(30, 16 + by, 3, 1);
      } else if (blinking) {
        ctx.fillStyle = "#fff8eb";
        ctx.fillRect(25, 16 + by, 2, 1);
        ctx.fillRect(31, 16 + by, 2, 1);
      } else {
        // Bright alert eyes with specular glint
        ctx.fillStyle = "#fff3b0";
        ctx.fillRect(25, 15 + by, 2, 2);
        ctx.fillRect(31, 15 + by, 2, 2);
        ctx.fillStyle = "#16151c";
        ctx.fillRect(26, 16 + by, 1, 1);
        ctx.fillRect(32, 16 + by, 1, 1);
      }
      // Tiny pink nose + mouth
      ctx.fillStyle = "#f2a3b0";
      ctx.fillRect(28, 17 + by, 2, 1);
      ctx.fillStyle = "#ebe6df";
      ctx.fillRect(27, 18 + by, 1, 1);
      ctx.fillRect(30, 18 + by, 1, 1);

      // Paws tapping on turntable/desk
      const pawAlt = playing ? Math.floor(t / 3) % 2 : 0;
      ctx.fillStyle = "#ebe6df";
      ctx.fillRect(23, 27 + (pawAlt === 0 ? 0 : 1), 3, 2);
      ctx.fillRect(32, 27 + (pawAlt === 1 ? 0 : 1), 3, 2);

      // Mini Pixel Vinyl Turntable on right side of desk
      ctx.fillStyle = "#19191d";
      ctx.fillRect(40, 26, 15, 5);
      ctx.fillStyle = "#2d2d35";
      ctx.fillRect(41, 25, 13, 1);
      // Spinning vinyl platter
      ctx.fillStyle = "#0b0b0e";
      ctx.fillRect(42, 26, 9, 4);
      ctx.fillStyle = accent;
      ctx.fillRect(45, 27, 3, 2);
      // Moving specular groove pixel on spinning vinyl
      if (playing) {
        const spin = t % 4;
        ctx.fillStyle = "#6c6c7a";
        const gx = spin === 0 ? 43 : spin === 1 ? 46 : spin === 2 ? 49 : 46;
        const gy = spin === 1 ? 26 : spin === 3 ? 29 : 27;
        ctx.fillRect(gx, gy, 1, 1);
      }
      // Tonearm
      ctx.fillStyle = "#cfcac2";
      ctx.fillRect(52, 26, 1, 3);
      ctx.fillRect(50, 28, 2, 1);

      // Desk front live 8-bar pixel equalizer strip!
      ctx.fillStyle = "#141214";
      ctx.fillRect(10, 32, 48, 5);
      for (let i = 0; i < 8; i++) {
        const v = playing ? Math.max(1, Math.min(4, Math.round(bars[i] * 4))) : 1;
        const bx = 12 + i * 6;
        for (let row = 0; row < v; row++) {
          ctx.fillStyle = row === 3 ? "#ffffff" : accent;
          ctx.fillRect(bx, 36 - row, 4, 1);
        }
      }
    };

    const drawCassetteScene = (
      playing: boolean,
      accent: string,
      accentRgb: string,
      bars: number[],
      t: number
    ) => {
      drawRoomBackdrop(accentRgb, t);

      // Retro Pixel Boombox / Tape Deck body
      ctx.fillStyle = "#24242a";
      ctx.fillRect(10, 10, 48, 21);
      ctx.fillStyle = "#363640";
      ctx.fillRect(11, 10, 46, 1);
      ctx.fillStyle = "#17171c";
      ctx.fillRect(12, 12, 44, 17);

      // Top Handle
      ctx.fillStyle = "#3b3b46";
      ctx.fillRect(18, 6, 32, 2);
      ctx.fillRect(18, 8, 2, 2);
      ctx.fillRect(48, 8, 2, 2);

      // Left & Right Pixel Speakers (pulse slightly with bass!)
      const pulse = playing && (bars[0] + bars[1]) * 0.5 > 0.35 ? 1 : 0;
      for (const sx of [14, 46]) {
        ctx.fillStyle = "#0e0e12";
        ctx.fillRect(sx, 14, 8, 12);
        ctx.fillStyle = pulse ? accent : "#2c2c34";
        ctx.fillRect(sx + 1, 15, 6, 10);
        ctx.fillStyle = "#141418";
        ctx.fillRect(sx + 2, 16, 4, 8);
        ctx.fillStyle = pulse ? "#ffffff" : "#565663";
        ctx.fillRect(sx + 3, 19, 2, 2);
      }

      // Center Cassette Window
      ctx.fillStyle = "#101117";
      ctx.fillRect(24, 14, 20, 10);
      ctx.fillStyle = accent;
      ctx.fillRect(25, 15, 18, 2);
      // Tape reels (spin when playing)
      const spin = playing ? t % 4 : 0;
      for (const rx of [28, 37]) {
        ctx.fillStyle = "#d9d6cf";
        ctx.fillRect(rx, 18, 3, 3);
        ctx.fillStyle = "#141418";
        ctx.fillRect(rx + 1, 19, 1, 1);
        // Rotating spoke pixel
        const dx = spin === 0 ? 1 : spin === 1 ? 2 : spin === 2 ? 1 : 0;
        const dy = spin === 0 ? 0 : spin === 1 ? 1 : spin === 2 ? 2 : 1;
        ctx.fillStyle = accent;
        ctx.fillRect(rx + dx, 18 + dy, 1, 1);
      }
      // Tape bridge
      ctx.fillStyle = "#3a353c";
      ctx.fillRect(31, 19, 6, 1);

      // Status LED + Mini VU Meter below cassette
      ctx.fillStyle = playing ? "#4ade80" : "#f59e0b";
      ctx.fillRect(24, 26, 2, 1);
      for (let i = 0; i < 6; i++) {
        const h = playing ? Math.max(1, Math.min(3, Math.round(bars[i] * 3.2))) : 0;
        const vx = 28 + i * 3;
        ctx.fillStyle = "#26262f";
        ctx.fillRect(vx, 25, 2, 3);
        if (h > 0) {
          ctx.fillStyle = h === 3 ? "#ffffff" : accent;
          ctx.fillRect(vx, 28 - h, 2, h);
        }
      }

      // Desk front subtle reflection bars
      for (let i = 0; i < 8; i++) {
        const v = playing ? Math.max(1, Math.min(3, Math.round(bars[i] * 3))) : 1;
        ctx.fillStyle = `rgba(${accentRgb}, 0.45)`;
        ctx.fillRect(12 + i * 6, 36 - v, 4, v);
      }
    };

    const tick = () => {
      if (isHidden()) return;
      frame += 1;
      if (hopTimerRef.current > 0) hopTimerRef.current -= 1;

      const playing = isPlayingRef.current;
      const accent = readAccentHex();
      const accentRgb = readAccentRgb();

      // Sample real Web Audio spectrum energy when available
      const bars = new Array(8).fill(0.15);
      let bass = 0;
      if (playing && engine?.getFrequencyData(freqBuf)) {
        for (let b = 0; b < 8; b++) {
          const start = b * 4;
          let sum = 0;
          for (let k = 0; k < 4; k++) sum += freqBuf[start + k] || 0;
          bars[b] = Math.min(1, sum / (4 * 200));
        }
        bass = (bars[0] + bars[1]) * 0.5;
      } else if (playing) {
        // Gentle rhythmic fallback if audio deck is buffering
        for (let b = 0; b < 8; b++) {
          bars[b] = 0.35 + 0.35 * Math.abs(Math.sin(frame * 0.35 + b * 0.7));
        }
        bass = bars[0];
      }

      // Spawn ambient notes while playing, or floating Zzz while paused
      const particles = particlesRef.current;
      if (playing && frame % 11 === 0 && particles.length < 8) {
        particles.push({
          x: sceneRef.current === "cat" ? 41 + Math.random() * 10 : 28 + Math.random() * 12,
          y: 16,
          vx: (Math.random() - 0.5) * 0.25,
          vy: -0.38 - Math.random() * 0.15,
          kind: frame % 22 === 0 ? "note2" : "note1",
          life: 0,
          maxLife: 24,
        });
      } else if (!playing && sceneRef.current === "cat" && frame % 24 === 0 && particles.length < 4) {
        particles.push({
          x: 34,
          y: 11,
          vx: 0.16,
          vy: -0.22,
          kind: "zzz",
          life: 0,
          maxLife: 26,
        });
      }

      ctx.imageSmoothingEnabled = false;
      if (sceneRef.current === "cat") {
        drawCatScene(playing, accent, accentRgb, bass, bars, frame);
      } else {
        drawCassetteScene(playing, accent, accentRgb, bars, frame);
      }

      // Update & render pixel particles on top
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.life += 1;
        if (p.life >= p.maxLife || p.y < -6) {
          particles.splice(i, 1);
          continue;
        }
        const fade = 1 - p.life / p.maxLife;
        ctx.globalAlpha = Math.max(0.2, Math.min(1, fade * 1.4));
        if (p.kind === "note1") {
          drawBitmap(ctx, BITMAP_NOTE1, p.x, p.y, accent);
        } else if (p.kind === "note2") {
          drawBitmap(ctx, BITMAP_NOTE2, p.x, p.y, "#ffffff");
        } else if (p.kind === "heart") {
          drawBitmap(ctx, BITMAP_HEART, p.x, p.y, "#f472b6");
        } else {
          drawBitmap(ctx, BITMAP_Z, p.x, p.y, "#b8c0d4");
        }
        ctx.globalAlpha = 1;
      }
    };

    // Draw initial frame immediately, then run at crisp retro 12 FPS
    tick();
    timerId = window.setInterval(tick, 84);

    return () => {
      if (timerId !== null) window.clearInterval(timerId);
    };
  }, [engine]);

  return (
    <div className="mx-3 mb-2.5 rounded-2xl overflow-hidden bg-[#111015] border border-white/[0.07] shadow-[0_8px_22px_rgba(0,0,0,0.45)]">
      <div className="px-2.5 py-1.5 flex items-center justify-between border-b border-white/[0.05] bg-black/25">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
              isPlaying ? "bg-[var(--accent)] animate-pulse" : "bg-[#66635e]"
            }`}
          />
          <span className="font-mono-num text-[10px] tracking-wide text-[#a09d97] truncate">
            {isPlaying ? (trackTitle ? "VIBING ♪" : "PLAYING ♪") : "LO-FI IDLE"}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setScene((s) => (s === "cat" ? "cassette" : "cat"))}
          className="pressable p-1 rounded-md text-[#7c7973] hover:text-[#f5f5f4] hover:bg-white/[0.08] transition-colors"
          title={scene === "cat" ? "Switch to Retro Cassette Deck" : "Switch to Lo-Fi Cat DJ"}
        >
          {scene === "cat" ? (
            <Disc3 className="w-3 h-3" />
          ) : (
            <Sparkles className="w-3 h-3" />
          )}
        </button>
      </div>

      <button
        type="button"
        onClick={triggerPetInteraction}
        className="block w-full cursor-pointer focus:outline-none group"
        title="Click to pet / interact!"
      >
        <canvas
          ref={canvasRef}
          width={GRID_W}
          height={GRID_H}
          className="block w-full h-[112px] transition-transform duration-150 group-active:scale-[0.985]"
          style={{ imageRendering: "pixelated" }}
        />
      </button>
    </div>
  );
}
