import { useEffect, useRef } from "react";
import type { DualDeckAudioEngine } from "../audio/AudioEngine";
import { drawRoundedRect, observeElementResize } from "../utils/canvasCompat";

interface SpectrumCanvasProps {
  engine: DualDeckAudioEngine;
  isPlaying: boolean;
  height?: number;
  barCount?: number;
  className?: string;
}

export function SpectrumCanvas({
  engine,
  isPlaying,
  height = 56,
  barCount = 36,
  className = "",
}: SpectrumCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const buffer = new Uint8Array(new ArrayBuffer(128));
    let rafId = 0;
    let lastDrawTs = 0;
    let cachedW = canvas.clientWidth || 300;
    let cachedAccent =
      getComputedStyle(document.documentElement).getPropertyValue("--accent-rgb").trim() ||
      "216, 209, 190";

    const isOccluded = () =>
      document.hidden || document.documentElement.classList.contains("velune-hidden");

    const draw = (ts: number) => {
      rafId = 0;
      if (isOccluded()) {
        lastDrawTs = 0;
        return;
      }

      // 30fps cap halves canvas/GPU upload cost while staying smooth
      if (isPlaying && lastDrawTs > 0 && ts - lastDrawTs < 32) {
        rafId = requestAnimationFrame(draw);
        return;
      }
      lastDrawTs = ts;

      const dpr = window.devicePixelRatio || 1;
      const width = Math.max(1, cachedW);
      const targetH = height;

      if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(targetH * dpr)) {
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(targetH * dpr);
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, targetH);

      const hasData = isPlaying && engine.getFrequencyData(buffer);
      const gap = 3;
      const barW = Math.max(2, (width - gap * (barCount - 1)) / barCount);

      for (let i = 0; i < barCount; i++) {
        const bin = Math.min(buffer.length - 1, Math.floor((i / barCount) * 72));
        const raw = hasData ? buffer[bin] / 255 : 0.06;
        const barH = Math.max(3, raw * (targetH - 4));
        const x = i * (barW + gap);
        const y = targetH - barH;

        const alpha = hasData ? 0.35 + raw * 0.65 : 0.16;
        ctx.fillStyle = `rgba(${cachedAccent}, ${alpha.toFixed(2)})`;
        ctx.beginPath();
        drawRoundedRect(ctx, x, y, barW, barH, Math.min(3, barW / 2));
        ctx.fill();
      }

      if (isPlaying && !isOccluded()) {
        rafId = requestAnimationFrame(draw);
      }
    };

    const kick = () => {
      if (isOccluded()) return;
      if (!rafId) {
        lastDrawTs = 0;
        rafId = requestAnimationFrame(draw);
      }
    };
    kick();

    const disconnectResize = observeElementResize(canvas, (w) => {
      cachedW = w || 300;
      kick();
    });

    const mo = new MutationObserver(() => {
      cachedAccent =
        getComputedStyle(document.documentElement).getPropertyValue("--accent-rgb").trim() ||
        "216, 209, 190";
      kick();
    });
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["style", "class"],
    });

    const onVis = () => {
      if (!isOccluded()) kick();
    };
    document.addEventListener("visibilitychange", onVis);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      disconnectResize();
      mo.disconnect();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [engine, isPlaying, height, barCount]);

  return (
    <canvas
      ref={canvasRef}
      style={{ height }}
      className={`w-full block ${className}`}
      aria-label="Live audio frequency spectrum"
    />
  );
}
