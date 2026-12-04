import { useEffect } from "react";
import { X, Scale, Keyboard, HeartHandshake } from "lucide-react";
import { VeluneMark } from "./CustomControls";

interface AboutModalProps {
  open: boolean;
  onClose: () => void;
}

const UPSTREAM_CREDITS = [
  {
    name: "Velune (Android)",
    author: "Nikhil Vishwakarma",
    role: "Original app concept, visual identity & GPL-3.0 upstream",
    url: "https://github.com/nikhilvishwakarma00/Velune",
  },
  {
    name: "ArchiveTune",
    author: "Kòi Natsuko (koiverse)",
    role: "Upstream Material You architecture & player lineage",
    url: "https://github.com/koiverse/ArchiveTune",
  },
  {
    name: "InnerTune & Metrolist",
    author: "Zion Huang / Metrolist contributors",
    role: "Open-source YouTube Music InnerTube client foundations",
    url: "https://github.com/mostafaalagamy/Metrolist",
  },
  {
    name: "BetterLyrics & LRCLIB",
    author: "Open lyrics ecosystems",
    role: "Word-synced TTML and timestamped LRC lyrics providers",
    url: "https://lrclib.net",
  },
  {
    name: "yt-dlp",
    author: "yt-dlp contributors",
    role: "Optional audio stream fallback resolver",
    url: "https://github.com/yt-dlp/yt-dlp",
  },
] as const;

const SHORTCUTS = [
  { key: "Space", desc: "Play / Pause" },
  { key: "Ctrl K", desc: "Search" },
  { key: "L", desc: "Lyrics & Stage" },
  { key: "Q", desc: "Queue drawer" },
  { key: "E", desc: "Equalizer & Sound" },
  { key: "M", desc: "Mute / Unmute" },
  { key: "← / →", desc: "Seek ±5s" },
  { key: "Esc", desc: "Close overlay" },
] as const;

export function AboutModal({ open, onClose }: AboutModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-6 bg-black/78"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="About Velune Desktop"
    >
      <div className="modal-enter velune-bezel w-full max-w-[560px]">
        <div
          className="velune-bezel-inner relative overflow-hidden p-6 sm:p-7 space-y-6 max-h-[84vh] overflow-y-auto"
          style={{
            background:
              "radial-gradient(ellipse 65% 55% at 10% 0%, rgba(var(--accent-rgb), 0.16) 0%, transparent 65%), #121211",
          }}
        >

          {/* Header */}
          <div className="relative flex items-start justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div
                className="w-12 h-12 rounded-2xl flex items-center justify-center velune-specular shrink-0"
                style={{
                  background: "var(--pill-bg)",
                  border: "1px solid var(--pill-border)",
                }}
              >
                <VeluneMark className="w-6 h-6 text-[var(--accent)]" />
              </div>
              <div>
                <div className="flex items-center gap-2.5">
                  <h2 className="font-display text-xl font-bold tracking-[-0.02em] text-[#f5f5f4]">
                    Velune Desktop
                  </h2>
                  <span className="font-mono-num text-[11px] px-2 py-0.5 rounded-full bg-white/[0.06] text-[#a09d97]">
                    v0.1.0
                  </span>
                </div>
                <p className="text-xs text-[#a09d97] mt-0.5">
                  Unofficial community desktop client inspired by Velune for Android
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="pressable p-2 rounded-full text-[#a09d97] hover:text-[#f5f5f4] hover:bg-white/[0.07]"
              title="Close (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Credits section */}
          <section className="relative space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-medium text-[#a09d97]">
              <HeartHandshake className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>Credits & Upstream Projects</span>
            </div>

            <div className="rounded-2xl bg-white/[0.025] border border-white/[0.06] divide-y divide-white/[0.05]">
              {UPSTREAM_CREDITS.map((c) => (
                <div
                  key={c.name}
                  className="px-4 py-3 flex items-start justify-between gap-4"
                >
                  <div className="min-w-0">
                    <div className="flex items-baseline gap-2 flex-wrap">
                      <span className="text-[13.5px] font-medium text-[#f5f5f4]">
                        {c.name}
                      </span>
                      <span className="text-[12px] text-[#a09d97]">by {c.author}</span>
                    </div>
                    <p className="text-[11.5px] text-[#66635e] mt-0.5 leading-snug">
                      {c.role}
                    </p>
                  </div>
                  <span className="font-mono-num text-[10.5px] text-[#66635e] shrink-0 pt-0.5 select-text">
                    {c.url.replace("https://", "")}
                  </span>
                </div>
              ))}
            </div>
          </section>

          {/* Keyboard shortcuts */}
          <section className="relative space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-medium text-[#a09d97]">
              <Keyboard className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>Keyboard Shortcuts</span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {SHORTCUTS.map((s) => (
                <div
                  key={s.key}
                  className="flex items-center justify-between px-3 py-2 rounded-xl bg-white/[0.025] border border-white/[0.05]"
                >
                  <span className="text-xs text-[#a09d97]">{s.desc}</span>
                  <kbd className="font-mono-num text-[10.5px] px-2 py-0.5 rounded-md bg-white/[0.07] border border-white/[0.08] text-[#f5f5f4]">
                    {s.key}
                  </kbd>
                </div>
              ))}
            </div>
          </section>

          {/* License & Independence Notice */}
          <footer className="relative pt-3 border-t border-white/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11.5px] text-[#66635e]">
            <div className="flex items-center gap-2 text-[#a09d97]">
              <Scale className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
              <span>Licensed under GNU General Public License v3.0 (GPL-3.0)</span>
            </div>
            <span>Independent port · Not affiliated with Velune Android, Google, or YouTube</span>
          </footer>
        </div>
      </div>
    </div>
  );
}
