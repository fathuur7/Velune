import { useEffect, useRef, useState } from "react";
import { Heart } from "lucide-react";
import { formatDuration } from "../api/tauri";
import type { DualDeckAudioEngine } from "../audio/AudioEngine";
import { drawRoundedRect, observeElementResize } from "../utils/canvasCompat";

/** Authentic geometric V mark inspired directly by Velune's header glyph */
export function VeluneMark({ className = "w-6 h-6" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M6.5 7.5L15.1 24.8C15.48 25.55 16.52 25.55 16.9 24.8L25.5 7.5"
        stroke="currentColor"
        strokeWidth="3.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M12.3 7.5L16 15.2L19.7 7.5"
        stroke="currentColor"
        strokeOpacity="0.45"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Smooth GPU-composited 3-bar audio activity indicator (zero layout thrash) */
export function EqualizerBars({
  playing = true,
  className = "h-3.5",
}: {
  playing?: boolean;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-end gap-[2.5px] ${className}`}
      aria-hidden="true"
    >
      <span
        className={`w-[2.5px] h-full rounded-full bg-[var(--accent)] ${
          playing ? "velune-eq-bar" : "scale-y-[0.35] opacity-60"
        }`}
        style={playing ? { animationDelay: "0ms", animationDuration: "0.9s" } : undefined}
      />
      <span
        className={`w-[2.5px] h-full rounded-full bg-[var(--accent)] ${
          playing ? "velune-eq-bar" : "scale-y-[0.6] opacity-60"
        }`}
        style={playing ? { animationDelay: "180ms", animationDuration: "0.75s" } : undefined}
      />
      <span
        className={`w-[2.5px] h-full rounded-full bg-[var(--accent)] ${
          playing ? "velune-eq-bar" : "scale-y-[0.42] opacity-60"
        }`}
        style={playing ? { animationDelay: "340ms", animationDuration: "1.05s" } : undefined}
      />
    </span>
  );
}

/** Tactile Like button with subtle pop + delicate expanding ring when newly liked */
export function HeartLikeButton({
  isLiked,
  onClick,
  iconClassName = "w-4 h-4",
  paddingClass = "p-2",
  className = "",
  likedColorClass = "text-[#f29898]",
  unlikedColorClass = "text-[#a09d97] hover:text-[#f5f5f4] hover:bg-white/[0.06]",
}: {
  isLiked: boolean;
  onClick: () => void;
  iconClassName?: string;
  paddingClass?: string;
  className?: string;
  likedColorClass?: string;
  unlikedColorClass?: string;
}) {
  const [burstKey, setBurstKey] = useState(0);
  const prevLikedRef = useRef(isLiked);

  useEffect(() => {
    if (isLiked && !prevLikedRef.current) {
      setBurstKey((k) => k + 1);
    }
    prevLikedRef.current = isLiked;
  }, [isLiked]);

  return (
    <button
      type="button"
      onClick={onClick}
      className={`pressable relative ${paddingClass} rounded-full shrink-0 ${
        isLiked ? likedColorClass : unlikedColorClass
      } ${className}`}
      title={isLiked ? "Unlike" : "Like"}
    >
      {burstKey > 0 && isLiked && (
        <span
          key={burstKey}
          className="heart-ring pointer-events-none absolute inset-1 rounded-full border border-[#f29898]"
        />
      )}
      <Heart
        key={isLiked ? `liked-${burstKey}` : "unliked"}
        className={`${iconClassName} ${isLiked ? "fill-current" : ""} ${
          burstKey > 0 && isLiked ? "heart-pop" : ""
        }`}
      />
    </button>
  );
}

function smoothstep(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

/**
 * Velune's signature fluid squiggly scrubber bar:
 * - Flows into an organic Material 3 Expressive sine wave while playing (with subtle audio energy lift).
 * - Smoothly dampens back into a crisp straight line when paused or while dragging to seek.
 * - Renders played wave, breathing gap, vertical pill thumb, and unplayed rail on one HiDPI canvas
 *   for zero subpixel jitter and 0% idle CPU when settled.
 */
export function VeluneScrubber({
  value,
  max,
  isPlaying = false,
  disabled = false,
  onSeek,
  tall = false,
  engine,
}: {
  value: number;
  max: number;
  isPlaying?: boolean;
  disabled?: boolean;
  onSeek: (seconds: number) => void;
  tall?: boolean;
  engine?: DualDeckAudioEngine | null;
}) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [dragging, setDragging] = useState(false);
  const [dragValue, setDragValue] = useState<number | null>(null);
  const [hovered, setHovered] = useState(false);
  const [hoverInfo, setHoverInfo] = useState<{ pct: number; sec: number } | null>(null);

  const safeMax = max > 0 ? max : 1;
  const displayVal = dragValue ?? value;
  const targetPct = Math.max(0, Math.min(100, (displayVal / safeMax) * 100));

  // Mutable state ref so the 60fps canvas loop stays decoupled from React renders
  const stateRef = useRef({
    targetPct,
    visualPct: targetPct,
    isPlaying,
    disabled: disabled || max <= 0,
    dragging,
    hovered,
    tall,
    phase: 0,
    amp: 0,
    hoverFactor: 0,
    lastTs: 0,
    engine: engine ?? null,
  });

  stateRef.current.targetPct = targetPct;
  stateRef.current.isPlaying = isPlaying;
  stateRef.current.disabled = disabled || max <= 0;
  stateRef.current.dragging = dragging;
  stateRef.current.hovered = hovered;
  stateRef.current.tall = tall;
  stateRef.current.engine = engine ?? null;

  const rafRef = useRef<number>(0);
  const freqBufRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const kickLoopRef = useRef<() => void>(() => {});

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = trackRef.current;
    if (!canvas || !container) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let cachedW = Math.max(1, container.clientWidth);
    let cachedH = Math.max(1, container.clientHeight);
    let cachedAccent =
      getComputedStyle(document.documentElement).getPropertyValue("--accent-rgb").trim() ||
      "216, 209, 190";
    let lastDrawTs = 0;

    const isOccluded = () =>
      document.hidden || document.documentElement.classList.contains("velune-hidden");

    const drawFrame = (ts: number) => {
      rafRef.current = 0;
      if (isOccluded()) {
        stateRef.current.lastTs = 0;
        lastDrawTs = 0;
        return;
      }

      const st = stateRef.current;
      // 30fps smooth wave while playing (halves CPU/GPU canvas work); full 60fps while dragging
      if (!st.dragging && lastDrawTs > 0 && ts - lastDrawTs < 30) {
        rafRef.current = requestAnimationFrame(drawFrame);
        return;
      }
      lastDrawTs = ts;

      const dt = st.lastTs > 0 ? Math.min(0.06, Math.max(0.008, (ts - st.lastTs) / 1000)) : 0.032;
      st.lastTs = ts;

      const width = cachedW;
      const height = cachedH;
      const dpr = window.devicePixelRatio || 1;
      const targetW = Math.round(width * dpr);
      const targetH = Math.round(height * dpr);

      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      // Smooth progress interpolation (instant while dragging or jumping)
      const pctDiff = st.targetPct - st.visualPct;
      if (st.dragging || Math.abs(pctDiff) > 3.5) {
        st.visualPct = st.targetPct;
      } else {
        st.visualPct += pctDiff * Math.min(1, dt * 16);
        if (Math.abs(st.targetPct - st.visualPct) < 0.04) {
          st.visualPct = st.targetPct;
        }
      }

      // Smooth hover/drag highlight factor
      const targetHover = st.dragging ? 1 : st.hovered ? 0.65 : 0;
      st.hoverFactor += (targetHover - st.hoverFactor) * Math.min(1, dt * 14);
      if (Math.abs(targetHover - st.hoverFactor) < 0.015) st.hoverFactor = targetHover;

      // Squiggly wave target amplitude (0 when paused, dragging, disabled, or reduced motion)
      const reducedMotion = reducedMotionQuery.matches;
      const wantWave = st.isPlaying && !st.dragging && !st.disabled && !reducedMotion;
      let targetAmp = 0;
      if (wantWave) {
        const baseAmp = st.tall ? 3.5 : 2.55;
        let energyLift = 1.0;
        if (st.engine) {
          if (!freqBufRef.current) {
            freqBufRef.current = new Uint8Array(new ArrayBuffer(64));
          }
          if (st.engine.getFrequencyData(freqBufRef.current)) {
            let sum = 0;
            for (let i = 1; i <= 14; i++) sum += freqBufRef.current[i];
            const avg = sum / (14 * 255);
            energyLift = 0.84 + avg * 0.45;
          }
        }
        targetAmp = Math.min(st.tall ? 5.0 : 3.6, baseAmp * energyLift);
      }

      st.amp += (targetAmp - st.amp) * Math.min(1, dt * 9.5);
      if (Math.abs(targetAmp - st.amp) < 0.03) st.amp = targetAmp;

      if (st.amp > 0.03) {
        st.phase = (st.phase + dt * (st.tall ? 3.5 : 3.1)) % (Math.PI * 200);
      }

      const accentRgb = cachedAccent;
      const midY = height / 2;
      const padX = 4;
      const usableW = Math.max(1, width - padX * 2);
      const thumbX = padX + (st.visualPct / 100) * usableW;
      const gap = st.disabled ? 0 : st.tall ? 7 : 5.5;
      const strokeW = (st.tall ? 3.5 : 2.9) + st.hoverFactor * 0.55;

      // 1. Unplayed straight rail (right of vertical pill thumb)
      const railStart = st.disabled ? padX : Math.min(width - padX, thumbX + gap);
      const railEnd = width - padX;
      if (railEnd > railStart + 0.5) {
        ctx.beginPath();
        ctx.moveTo(railStart, midY);
        ctx.lineTo(railEnd, midY);
        ctx.strokeStyle = `rgba(255, 255, 255, ${(0.15 + st.hoverFactor * 0.07).toFixed(3)})`;
        ctx.lineWidth = st.tall ? 3.2 : 2.7;
        ctx.lineCap = "round";
        ctx.stroke();
      }

      // 2. Played squiggly wave (left of vertical pill thumb)
      const waveEnd = st.disabled ? padX : Math.max(padX, thumbX - gap);
      if (!st.disabled && waveEnd > padX + 0.5) {
        const lambda = st.tall ? 30 : 24;
        const k = (Math.PI * 2) / lambda;
        const taper = 11;

        ctx.beginPath();
        if (st.amp <= 0.04) {
          ctx.moveTo(padX, midY);
          ctx.lineTo(waveEnd, midY);
        } else {
          const step = 3;
          for (let x = padX; x <= waveEnd; x += step) {
            const leftEnv = (x - padX) / taper;
            const rightEnv = (waveEnd - x) / taper;
            const env = smoothstep(Math.min(leftEnv, rightEnv));
            const y = midY + Math.sin(x * k - st.phase) * st.amp * env;
            if (x === padX) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.lineTo(waveEnd, midY);
        }

        ctx.strokeStyle = `rgb(${accentRgb})`;
        ctx.lineWidth = strokeW;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.stroke();
      }

      // 3. Signature Velune vertical pill thumb (zero Canvas shadowBlur overhead)
      if (!st.disabled) {
        const thumbW = (st.tall ? 4.2 : 3.5) + (st.dragging ? 0.6 : 0);
        const thumbH =
          (st.tall ? 19 : 13.5) + st.hoverFactor * (st.tall ? 3.5 : 2.8) + (st.dragging ? 2 : 0);
        const tx = Math.max(padX, Math.min(width - padX, thumbX));

        ctx.fillStyle = "#f5f5f4";
        ctx.beginPath();
        drawRoundedRect(ctx, tx - thumbW / 2, midY - thumbH / 2, thumbW, thumbH, thumbW / 2);
        ctx.fill();
      }

      // Keep RAF running ONLY while visible AND wave/states are actively moving
      const needsNext =
        !isOccluded() &&
        (wantWave ||
          st.amp > 0.03 ||
          Math.abs(st.targetPct - st.visualPct) > 0.04 ||
          Math.abs(targetHover - st.hoverFactor) > 0.015);

      if (needsNext) {
        rafRef.current = requestAnimationFrame(drawFrame);
      } else {
        st.lastTs = 0;
        lastDrawTs = 0;
      }
    };

    const kickLoop = () => {
      if (isOccluded()) return;
      if (!rafRef.current) {
        lastDrawTs = 0;
        rafRef.current = requestAnimationFrame(drawFrame);
      }
    };
    kickLoopRef.current = kickLoop;
    kickLoop();

    const disconnectResize = observeElementResize(container, (w, h) => {
      if (w > 0) cachedW = Math.max(1, w);
      if (h > 0) cachedH = Math.max(1, h);
      kickLoop();
    });

    const mo = new MutationObserver(() => {
      cachedAccent =
        getComputedStyle(document.documentElement).getPropertyValue("--accent-rgb").trim() ||
        "216, 209, 190";
      kickLoop();
    });
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["style", "class"],
    });

    const onVisibility = () => {
      if (!isOccluded()) kickLoop();
    };
    document.addEventListener("visibilitychange", onVisibility);

    const onMotionChange = () => kickLoop();
    if (typeof reducedMotionQuery.addEventListener === "function") {
      reducedMotionQuery.addEventListener("change", onMotionChange);
    } else if (typeof reducedMotionQuery.addListener === "function") {
      reducedMotionQuery.addListener(onMotionChange);
    }

    return () => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
      disconnectResize();
      mo.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      if (typeof reducedMotionQuery.removeEventListener === "function") {
        reducedMotionQuery.removeEventListener("change", onMotionChange);
      } else if (typeof reducedMotionQuery.removeListener === "function") {
        reducedMotionQuery.removeListener(onMotionChange);
      }
    };
  }, []);

  // Wake canvas whenever props/interaction change
  useEffect(() => {
    kickLoopRef.current();
  }, [targetPct, isPlaying, disabled, max, dragging, hovered, tall]);

  const valueFromClientX = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return ratio * safeMax;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || max <= 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const next = valueFromClientX(e.clientX);
    setDragging(true);
    setDragValue(next);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || max <= 0) return;
    const rect = trackRef.current?.getBoundingClientRect();
    if (rect && rect.width > 0) {
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      setHoverInfo({ pct: ratio * 100, sec: ratio * safeMax });
    }
    if (dragging) {
      setDragValue(valueFromClientX(e.clientX));
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    e.currentTarget.releasePointerCapture(e.pointerId);
    const finalVal = valueFromClientX(e.clientX);
    setDragging(false);
    setDragValue(null);
    onSeek(finalVal);
  };

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label="Playback position"
      aria-valuemin={0}
      aria-valuemax={Math.round(safeMax)}
      aria-valuenow={Math.round(displayVal)}
      onPointerEnter={() => setHovered(true)}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => {
        setDragging(false);
        setDragValue(null);
      }}
      onPointerLeave={() => {
        setHovered(false);
        if (!dragging) setHoverInfo(null);
      }}
      onKeyDown={(e) => {
        if (disabled || max <= 0) return;
        if (e.key === "ArrowRight") {
          e.preventDefault();
          onSeek(Math.min(safeMax, value + 5));
        } else if (e.key === "ArrowLeft") {
          e.preventDefault();
          onSeek(Math.max(0, value - 5));
        }
      }}
      className={`group relative w-full select-none touch-none flex items-center rounded-lg outline-none focus-visible:ring-1 focus-visible:ring-[var(--pill-border)] ${
        tall ? "h-8" : "h-[22px]"
      } ${disabled ? "opacity-35 cursor-default" : "cursor-pointer"}`}
    >
      {/* Floating hover timestamp */}
      {hoverInfo && !disabled && max > 0 && (
        <div
          className="popover-enter absolute -top-7 -translate-x-1/2 px-2 py-0.5 rounded-md bg-[#1a1a19] border border-white/12 text-[11px] font-num text-[#f5f5f4] shadow-lg pointer-events-none"
          style={{ left: `${Math.max(4, Math.min(96, hoverInfo.pct))}%` }}
        >
          {formatDuration(hoverInfo.sec)}
        </div>
      )}

      <canvas
        ref={canvasRef}
        className="w-full h-full block pointer-events-none"
        aria-hidden="true"
      />
    </div>
  );
}

/** Custom pointer-captured horizontal slider for Volume, Crossfade, and Playback Speed */
export function VeluneSlider({
  value,
  min,
  max,
  step = 0.01,
  onChange,
  ariaLabel,
  className = "w-full",
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (val: number) => void;
  ariaLabel: string;
  className?: string;
}) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const pct = Math.max(0, Math.min(100, ((value - min) / (max - min || 1)) * 100));

  const updateFromX = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const raw = min + ratio * (max - min);
    const snapped = Math.round(raw / step) * step;
    onChange(Math.max(min, Math.min(max, Number(snapped.toFixed(4)))));
  };

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragging(true);
        updateFromX(e.clientX);
      }}
      onPointerMove={(e) => {
        if (dragging) updateFromX(e.clientX);
      }}
      onPointerUp={(e) => {
        if (!dragging) return;
        e.currentTarget.releasePointerCapture(e.pointerId);
        setDragging(false);
      }}
      onPointerCancel={() => setDragging(false)}
      className={`group relative h-5 flex items-center cursor-pointer select-none touch-none ${className}`}
    >
      <div className="relative w-full h-[3.5px] rounded-full bg-white/[0.15] overflow-hidden">
        <div
          className="h-full rounded-full bg-[#f5f5f4] group-hover:bg-[var(--accent)] transition-colors"
          style={{ width: `${pct}%` }}
        />
      </div>
      <div
        className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-white shadow transition-transform duration-150 ${
          dragging ? "scale-125" : "scale-0 group-hover:scale-100"
        }`}
        style={{ left: `${pct}%` }}
      />
    </div>
  );
}

/** Custom bipolar vertical EQ fader (zero ugly native Windows range controls) */
export function VeluneVerticalFader({
  value,
  min = -12,
  max = 12,
  step = 0.5,
  label,
  disabled = false,
  onChange,
}: {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  label: string;
  disabled?: boolean;
  onChange: (val: number) => void;
}) {
  const railRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const norm = Math.max(0, Math.min(1, (value - min) / (max - min)));
  const topPct = (1 - norm) * 100;
  const zeroPct = ((max - 0) / (max - min)) * 100;

  const fillTop = Math.min(topPct, zeroPct);
  const fillHeight = Math.abs(topPct - zeroPct);

  const updateFromY = (clientY: number) => {
    const rect = railRef.current?.getBoundingClientRect();
    if (!rect || rect.height <= 0) return;
    const ratio = 1 - Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    const raw = min + ratio * (max - min);
    const snapped = Math.round(raw / step) * step;
    onChange(Math.max(min, Math.min(max, Number(snapped.toFixed(2)))));
  };

  return (
    <div className="flex flex-col items-center gap-2 select-none">
      <span className="font-mono-num text-[10px] text-[#9b9994] h-3.5">
        {value > 0 ? `+${value.toFixed(0)}` : value.toFixed(0)}
      </span>

      <div
        ref={railRef}
        role="slider"
        tabIndex={0}
        aria-label={`${label} Hz`}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        onDoubleClick={() => onChange(0)}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragging(true);
          updateFromY(e.clientY);
        }}
        onPointerMove={(e) => {
          if (dragging) updateFromY(e.clientY);
        }}
        onPointerUp={(e) => {
          if (!dragging) return;
          e.currentTarget.releasePointerCapture(e.pointerId);
          setDragging(false);
        }}
        onPointerCancel={() => setDragging(false)}
        className={`relative w-6 h-32 flex justify-center cursor-pointer touch-none ${
          disabled ? "opacity-40" : ""
        }`}
      >
        {/* Rail */}
        <div className="relative w-[4px] h-full rounded-full bg-white/[0.1]">
          {/* 0 dB center notch */}
          <div
            className="absolute -left-1.5 -right-1.5 h-[1px] bg-white/[0.16]"
            style={{ top: `${zeroPct}%` }}
          />
          {/* Bipolar gain fill */}
          <div
            className="absolute inset-x-0 rounded-full bg-[var(--accent)]"
            style={{ top: `${fillTop}%`, height: `${fillHeight}%` }}
          />
        </div>

        {/* Crisp horizontal pill thumb */}
        <div
          className={`absolute left-1/2 -translate-x-1/2 -translate-y-1/2 w-3.5 h-[5px] rounded-full bg-[#f5f5f4] shadow transition-transform duration-120 ${
            dragging ? "scale-125" : "hover:scale-110"
          }`}
          style={{ top: `${topPct}%` }}
        />
      </div>

      <span className="font-mono-num text-[9.5px] text-[#63615c]">{label}</span>
    </div>
  );
}
