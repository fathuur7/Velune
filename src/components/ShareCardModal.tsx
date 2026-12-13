import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Copy,
  Download,
  Image as ImageIcon,
  Languages,
  Loader2,
  Quote,
  Sparkles,
  X,
} from "lucide-react";
import { api } from "../api/tauri";
import type { ListeningStats, LyricLine, Track } from "../types/music";
import {
  canvasToPngBase64,
  canvasToPngBlob,
  renderShareCardToCanvas,
  sanitizeCardFilename,
  type RecapRangeDays,
  type ShareCardAspect,
  type ShareCardKind,
  type ShareCardTheme,
} from "../utils/shareCards";

export interface ShareCardModalProps {
  open: boolean;
  initialKind: ShareCardKind;
  track: Track | null;
  lyricsLines: LyricLine[];
  activeLyricIndex: number;
  defaultIncludeRomanization: boolean;
  stats: ListeningStats | null;
  accentRgb: string;
  serverPort: number;
  serverToken: string;
  username?: string | null;
  onNotify: (message: string) => void;
  onClose: () => void;
}

const THEME_OPTIONS: ReadonlyArray<{ id: ShareCardTheme; label: string; swatch: string }> = [
  { id: "artwork", label: "Artwork", swatch: "linear-gradient(135deg, rgba(var(--accent-rgb), 0.7), #10100f)" },
  { id: "obsidian", label: "Obsidian", swatch: "#131312" },
  { id: "paper", label: "Warm Paper", swatch: "#f3eee3" },
];

const RECAP_RANGES: ReadonlyArray<{ days: RecapRangeDays; label: string }> = [
  { days: 7, label: "7 Days" },
  { days: 30, label: "30 Days" },
  { days: null, label: "All Time" },
];

export function ShareCardModal({
  open,
  initialKind,
  track,
  lyricsLines,
  activeLyricIndex,
  defaultIncludeRomanization,
  stats,
  accentRgb,
  serverPort,
  serverToken,
  username,
  onNotify,
  onClose,
}: ShareCardModalProps) {
  const [kind, setKind] = useState<ShareCardKind>(initialKind);
  const [aspect, setAspect] = useState<ShareCardAspect>("square");
  const [theme, setTheme] = useState<ShareCardTheme>("artwork");
  const [includeRom, setIncludeRom] = useState(defaultIncludeRomanization);
  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
  const [recapDays, setRecapDays] = useState<RecapRangeDays>(30);
  const [rangeStats, setRangeStats] = useState<ListeningStats | null>(stats);
  const [loadingRange, setLoadingRange] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const usableLyrics = useMemo(
    () =>
      lyricsLines
        .map((line, idx) => ({ line, idx }))
        .filter(({ line }) => line.text.trim().length > 0),
    [lyricsLines]
  );

  const hasRomanized = useMemo(
    () => usableLyrics.some(({ line }) => Boolean(line.romanized?.trim())),
    [usableLyrics]
  );

  // Sync initial selection when opening the modal
  useEffect(() => {
    if (!open) return;
    setKind(initialKind);
    setIncludeRom(defaultIncludeRomanization);
    setCopied(false);

    if (usableLyrics.length > 0) {
      const anchor =
        activeLyricIndex >= 0
          ? usableLyrics.findIndex((item) => item.idx === activeLyricIndex)
          : 0;
      const startPos = Math.max(0, anchor >= 0 ? anchor : 0);
      const initial = usableLyrics.slice(startPos, startPos + 3).map((item) => item.idx);
      setSelectedIndices(initial);
    } else {
      setSelectedIndices([]);
    }
  }, [open, initialKind, activeLyricIndex, defaultIncludeRomanization, usableLyrics]);

  // Fetch period-filtered stats when in Recap mode
  useEffect(() => {
    if (!open || kind !== "recap") {
      setLoadingRange(false);
      return;
    }
    if (recapDays === null) {
      setLoadingRange(false);
      setRangeStats(stats);
      return;
    }
    let cancelled = false;
    setLoadingRange(true);
    void api
      .getListeningStats(recapDays)
      .then((res) => {
        if (!cancelled) {
          setRangeStats(res.totalPlays > 0 ? res : stats);
        }
      })
      .catch(() => {
        if (!cancelled) setRangeStats(stats);
      })
      .finally(() => {
        if (!cancelled) setLoadingRange(false);
      });
    return () => {
      cancelled = true;
      setLoadingRange(false);
    };
  }, [open, kind, recapDays, stats]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const selectedLyrics = useMemo(() => {
    const sorted = [...selectedIndices].sort((a, b) => a - b);
    return sorted
      .map((i) => lyricsLines[i])
      .filter((line): line is LyricLine => Boolean(line && line.text.trim()));
  }, [selectedIndices, lyricsLines]);

  // Re-render live canvas preview whenever controls change
  useEffect(() => {
    if (!open) {
      setRendering(false);
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    setRendering(true);
    void renderShareCardToCanvas(canvas, {
      kind,
      aspect,
      theme,
      accentRgb,
      serverPort,
      serverToken,
      track,
      selectedLyrics,
      includeRomanization: includeRom,
      stats: rangeStats ?? stats,
      recapDays,
      username,
    }).finally(() => {
      if (!cancelled) setRendering(false);
    });
    return () => {
      cancelled = true;
      setRendering(false);
    };
  }, [
    open,
    kind,
    aspect,
    theme,
    accentRgb,
    serverPort,
    serverToken,
    track,
    selectedLyrics,
    includeRom,
    rangeStats,
    stats,
    recapDays,
    username,
  ]);

  if (!open) return null;

  const toggleLyricIndex = (idx: number) => {
    setSelectedIndices((prev) => {
      if (prev.includes(idx)) {
        if (prev.length <= 1) return prev;
        return prev.filter((x) => x !== idx);
      }
      if (prev.length >= 4) {
        return [...prev.slice(1), idx];
      }
      return [...prev, idx];
    });
  };

  const handleCopyPng = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const blob = await canvasToPngBlob(canvas);
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        setCopied(true);
        onNotify("Copied PNG card to clipboard");
        window.setTimeout(() => setCopied(false), 1800);
        return;
      }
      throw new Error("Clipboard image API unavailable");
    } catch {
      onNotify("Clipboard image copy not supported here — use Save PNG instead");
    }
  };

  const handleSavePng = async () => {
    const canvas = canvasRef.current;
    if (!canvas || saving) return;
    setSaving(true);
    try {
      const detail =
        kind === "recap"
          ? recapDays === 7
            ? "weekly"
            : recapDays === 30
              ? "monthly"
              : "all-time"
          : track?.title ?? "track";
      const stem = sanitizeCardFilename(kind, detail);
      const dataUrl = canvasToPngBase64(canvas);
      try {
        const savedPath = await api.saveShareCardPng(`${stem}.png`, dataUrl);
        onNotify(`Saved PNG to ${savedPath}`);
      } catch {
        // Fallback for standalone browser previews without Tauri runtime
        const link = document.createElement("a");
        link.href = dataUrl;
        link.download = `${stem}.png`;
        link.click();
        onNotify(`Downloaded ${stem}.png`);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center p-5 bg-black/78"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Share card"
    >
      <div className="modal-enter w-full max-w-[920px] max-h-[88vh] flex flex-col md:flex-row overflow-hidden rounded-[22px] bg-[#121211] border border-white/[0.08] shadow-[0_32px_84px_rgba(0,0,0,0.75)]">
        {/* Left: Live High-Res Canvas Preview */}
        <div className="md:w-[460px] shrink-0 bg-[#0b0b0a] border-b md:border-b-0 md:border-r border-white/[0.06] p-6 flex flex-col items-center justify-center gap-4">
          <div className="relative flex items-center justify-center w-full h-[360px] md:h-[460px]">
            <canvas
              ref={canvasRef}
              className={`rounded-2xl shadow-[0_22px_54px_rgba(0,0,0,0.65)] transition-opacity duration-200 ${
                rendering ? "opacity-80" : "opacity-100"
              } ${
                aspect === "story"
                  ? "h-full w-auto max-w-full"
                  : "w-full max-w-[380px] h-auto aspect-square"
              }`}
            />
            {(rendering || loadingRange) && (
              <div className="absolute bottom-3 right-3 px-2.5 py-1 rounded-full bg-black/75 text-[11px] text-[#d6d3ce] inline-flex items-center gap-1.5">
                <Loader2 className="w-3 h-3 animate-spin" />
                Rendering…
              </div>
            )}
          </div>

          <div className="text-[11px] font-mono-num text-[#75726c]">
            {aspect === "story" ? "1080 × 1920 PNG · Story (9:16)" : "1080 × 1080 PNG · Square (1:1)"}
          </div>
        </div>

        {/* Right: Controls & Line Picker */}
        <div className="flex-1 min-w-0 flex flex-col bg-[#121211]">
          <header className="px-6 pt-5 pb-4 flex items-center justify-between border-b border-white/[0.06] shrink-0">
            <div>
              <h2 className="font-display text-[18px] font-semibold tracking-[-0.015em] text-[#f5f5f4]">
                Share Card
              </h2>
              <p className="text-xs text-[#8a8782] mt-0.5">
                Export crisp PNG cards for Discord, Stories, or social posts.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close share card modal"
              className="pressable p-2 rounded-full text-[#9b9994] hover:text-[#f5f5f4] hover:bg-white/[0.07]"
            >
              <X className="w-4 h-4" />
            </button>
          </header>

          <div className="flex-1 overflow-y-auto px-6 py-4 space-y-5">
            {/* Card Type */}
            <div className="space-y-2">
              <div className="text-[11.5px] font-medium text-[#8a8782]">Card type</div>
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#1a1a18]">
                <button
                  type="button"
                  disabled={!track || usableLyrics.length === 0}
                  onClick={() => setKind("lyrics")}
                  className={`pressable inline-flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-medium disabled:opacity-35 ${
                    kind === "lyrics"
                      ? "bg-[var(--pill-bg)] text-[var(--accent)]"
                      : "text-[#a09d97] hover:text-[#f5f5f4]"
                  }`}
                >
                  <Quote className="w-3.5 h-3.5" />
                  Lyrics
                </button>
                <button
                  type="button"
                  disabled={!track}
                  onClick={() => setKind("now_playing")}
                  className={`pressable inline-flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-medium disabled:opacity-35 ${
                    kind === "now_playing"
                      ? "bg-[var(--pill-bg)] text-[var(--accent)]"
                      : "text-[#a09d97] hover:text-[#f5f5f4]"
                  }`}
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  Track
                </button>
                <button
                  type="button"
                  disabled={!stats || stats.totalPlays === 0}
                  onClick={() => setKind("recap")}
                  className={`pressable inline-flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-medium disabled:opacity-35 ${
                    kind === "recap"
                      ? "bg-[var(--pill-bg)] text-[var(--accent)]"
                      : "text-[#a09d97] hover:text-[#f5f5f4]"
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Recap
                </button>
              </div>
            </div>

            {/* Aspect Ratio & Theme (stacked cleanly so labels never truncate) */}
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="text-[11.5px] font-medium text-[#8a8782]">Format</div>
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#1a1a18]">
                  <button
                    type="button"
                    onClick={() => setAspect("square")}
                    className={`pressable py-1.5 rounded-lg text-xs font-medium ${
                      aspect === "square"
                        ? "bg-[var(--pill-bg)] text-[var(--accent)]"
                        : "text-[#a09d97] hover:text-[#f5f5f4]"
                    }`}
                  >
                    1:1 Square
                  </button>
                  <button
                    type="button"
                    onClick={() => setAspect("story")}
                    className={`pressable py-1.5 rounded-lg text-xs font-medium ${
                      aspect === "story"
                        ? "bg-[var(--pill-bg)] text-[var(--accent)]"
                        : "text-[#a09d97] hover:text-[#f5f5f4]"
                    }`}
                  >
                    9:16 Story
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-[11.5px] font-medium text-[#8a8782]">Style</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {THEME_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setTheme(opt.id)}
                      className={`pressable flex items-center justify-center gap-2 py-2 px-2.5 rounded-xl text-xs font-medium border ${
                        theme === opt.id
                          ? "border-[var(--pill-border)] bg-[var(--pill-bg)] text-[var(--accent)]"
                          : "border-white/[0.06] bg-[#1a1a18] text-[#a09d97] hover:text-[#f5f5f4]"
                      }`}
                    >
                      <span
                        className="w-3 h-3 rounded-full shrink-0 border border-white/20"
                        style={{ background: opt.swatch }}
                      />
                      <span>{opt.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Recap Range Selector */}
            {kind === "recap" && (
              <div className="space-y-2">
                <div className="text-[11.5px] font-medium text-[#8a8782]">Recap window</div>
                <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#1a1a18]">
                  {RECAP_RANGES.map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => setRecapDays(opt.days)}
                      className={`pressable py-1.5 rounded-lg text-xs font-medium ${
                        recapDays === opt.days
                          ? "bg-[var(--pill-bg)] text-[var(--accent)]"
                          : "text-[#a09d97] hover:text-[#f5f5f4]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Lyrics Line Picker */}
            {kind === "lyrics" && usableLyrics.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11.5px] font-medium text-[#8a8782]">
                    Select lines ({selectedIndices.length}/4)
                  </span>
                  {hasRomanized && (
                    <button
                      type="button"
                      onClick={() => setIncludeRom((v) => !v)}
                      className={`pressable inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium ${
                        includeRom
                          ? "bg-[var(--pill-bg)] text-[var(--accent)]"
                          : "bg-white/[0.06] text-[#9b9994] hover:text-[#f5f5f4]"
                      }`}
                    >
                      <Languages className="w-3 h-3" />
                      Romanized
                    </button>
                  )}
                </div>

                <div className="max-h-[210px] overflow-y-auto rounded-xl bg-[#161615] p-1.5 space-y-1">
                  {usableLyrics.map(({ line, idx }) => {
                    const picked = selectedIndices.includes(idx);
                    return (
                      <button
                        key={`${line.startMs}-${idx}`}
                        type="button"
                        onClick={() => toggleLyricIndex(idx)}
                        className={`w-full text-left px-3 py-2 rounded-lg text-xs transition-colors ${
                          picked
                            ? "bg-[var(--pill-bg)] text-[#f5f5f4] font-medium"
                            : "text-[#9b9994] hover:text-[#f5f5f4] hover:bg-white/[0.04]"
                        }`}
                      >
                        <div className="truncate">{line.text}</div>
                        {includeRom && line.romanized && (
                          <div className="truncate text-[10.5px] text-[#8a8782] mt-0.5">
                            {line.romanized}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Export Footer */}
          <footer className="px-6 py-4 border-t border-white/[0.06] flex items-center justify-end gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => void handleCopyPng()}
              className="pressable inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-xs font-medium text-[#f5f5f4]"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? "Copied PNG" : "Copy Image"}</span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSavePng()}
              className="pressable inline-flex items-center gap-2 px-5 py-2 rounded-full bg-[#f5f5f4] hover:brightness-95 text-[#0b0b0a] text-xs font-semibold disabled:opacity-60"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              <span>Save PNG</span>
            </button>
          </footer>
        </div>
      </div>
    </div>
  );
}
