import { EQ_FREQUENCIES, type Track } from "../types/music";
import { artistNames } from "../api/tauri";

export interface AudioEngineCallbacks {
  onTimeUpdate: (currentTime: number, duration: number) => void;
  onPlayStateChange: (isPlaying: boolean, isBuffering: boolean) => void;
  onEnded: () => void;
  onCrossfadeNeeded: () => void;
  onError: (message: string) => void;
}

interface Deck {
  audio: HTMLAudioElement;
  source: MediaElementAudioSourceNode | null;
  gain: GainNode | null;
  url: string;
}

export function computeLoudnessGain(loudnessDb: number | null, enabled: boolean): number {
  if (!enabled || loudnessDb == null || !Number.isFinite(loudnessDb)) {
    return 1.0;
  }
  // YouTube loudnessDb is measured relative to -14 LUFS target.
  // Clamp adjustment to [-12 dB, +5 dB] to avoid clipping or over-attenuation.
  const deltaDb = Math.max(-12, Math.min(5, -loudnessDb));
  return Math.pow(10, deltaDb / 20);
}

export class DualDeckAudioEngine {
  private ctx: AudioContext | null = null;
  private decks: [Deck, Deck];
  private activeIdx: 0 | 1 = 0;

  private eqInput: GainNode | null = null;
  private eqNodes: BiquadFilterNode[] = [];
  private eqWiredThroughFilters = false;
  private loudnessGain: GainNode | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;

  private volume = 0.85;
  private muted = false;
  private sleepFadeMultiplier = 1.0;
  private outputDeviceId = "";
  private crossfadeSeconds = 3.0;
  private repeatOne = false;
  private loudnessEnabled = true;
  private currentLoudnessDb: number | null = null;
  private eqEnabled = false;
  private eqBands: number[] = new Array(EQ_FREQUENCIES.length).fill(0);
  private playbackSpeed = 1.0;
  private preservePitch = true;

  private crossfadeTriggeredForUrl = "";
  private crossfadeCleanupTimer: number | null = null;
  private suspendTimer: number | null = null;
  private lastTime = 0;
  private lastDuration = 0;
  private timeListeners = new Set<(cur: number, dur: number) => void>();
  private callbacks: AudioEngineCallbacks;

  constructor(callbacks: AudioEngineCallbacks) {
    this.callbacks = callbacks;
    this.decks = [this.createDeck(0), this.createDeck(1)];
  }

  private notifyTime(cur: number, dur: number) {
    this.lastTime = cur;
    if (dur > 0 || cur === 0) this.lastDuration = dur;
    this.timeListeners.forEach((fn) => fn(cur, this.lastDuration));
    this.callbacks.onTimeUpdate(cur, dur);
  }

  public subscribeTime(fn: (cur: number, dur: number) => void): () => void {
    this.timeListeners.add(fn);
    fn(this.lastTime, this.lastDuration);
    return () => {
      this.timeListeners.delete(fn);
    };
  }

  public setSeedTime(cur: number, dur: number): void {
    this.lastTime = Math.max(0, Number.isFinite(cur) ? cur : 0);
    this.lastDuration = Math.max(0, Number.isFinite(dur) ? dur : 0);
    this.timeListeners.forEach((fn) => fn(this.lastTime, this.lastDuration));
  }

  private cancelAutoSuspend() {
    if (this.suspendTimer !== null) {
      window.clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }
  }

  private scheduleAutoSuspend() {
    this.cancelAutoSuspend();
    if (!this.ctx || this.ctx.state !== "running") return;
    this.suspendTimer = window.setTimeout(() => {
      this.suspendTimer = null;
      if (this.decks[0].audio.paused && this.decks[1].audio.paused && this.ctx?.state === "running") {
        void this.ctx.suspend().catch(() => {});
      }
    }, 1500);
  }

  private createDeck(idx: 0 | 1): Deck {
    const audio = new Audio();
    audio.crossOrigin = "anonymous";
    audio.preload = "auto";

    audio.addEventListener("timeupdate", () => {
      if (this.activeIdx !== idx) return;
      const cur = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
      const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
      this.notifyTime(cur, dur);

      if (
        !this.repeatOne &&
        this.crossfadeSeconds >= 0.5 &&
        dur > this.crossfadeSeconds + 4 &&
        dur - cur <= this.crossfadeSeconds &&
        this.crossfadeTriggeredForUrl !== audio.src &&
        !audio.paused
      ) {
        this.crossfadeTriggeredForUrl = audio.src;
        this.callbacks.onCrossfadeNeeded();
      }
    });

    audio.addEventListener("loadedmetadata", () => {
      if (this.activeIdx !== idx) return;
      this.notifyTime(
        audio.currentTime || 0,
        Number.isFinite(audio.duration) ? audio.duration : 0
      );
    });

    audio.addEventListener("playing", () => {
      if (this.activeIdx !== idx) return;
      this.cancelAutoSuspend();
      this.callbacks.onPlayStateChange(true, false);
    });

    audio.addEventListener("pause", () => {
      if (this.activeIdx !== idx) return;
      this.callbacks.onPlayStateChange(false, false);
      this.scheduleAutoSuspend();
    });

    audio.addEventListener("waiting", () => {
      if (this.activeIdx !== idx) return;
      this.callbacks.onPlayStateChange(!audio.paused, true);
    });

    audio.addEventListener("canplay", () => {
      if (this.activeIdx !== idx) return;
      this.callbacks.onPlayStateChange(!audio.paused, false);
    });

    audio.addEventListener("ended", () => {
      if (this.activeIdx !== idx) return;
      if (this.crossfadeTriggeredForUrl === audio.src) {
        // Crossfade already handed off playback to the other deck
        return;
      }
      this.callbacks.onEnded();
    });

    audio.addEventListener("error", () => {
      if (this.activeIdx !== idx) return;
      const code = audio.error?.code;
      this.callbacks.onError(`Audio decode/stream error (code ${code ?? "unknown"})`);
    });

    return { audio, source: null, gain: null, url: "" };
  }

  private ensureAudioGraph() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    this.ctx = ctx;

    const eqInput = ctx.createGain();
    eqInput.gain.value = 1.0;
    this.eqInput = eqInput;

    // 10-band Graphic EQ chain (bypassed completely when EQ is off to save DSP CPU)
    const eqNodes = EQ_FREQUENCIES.map((freq, idx) => {
      const filter = ctx.createBiquadFilter();
      filter.frequency.value = freq;
      if (idx === 0) {
        filter.type = "lowshelf";
      } else if (idx === EQ_FREQUENCIES.length - 1) {
        filter.type = "highshelf";
      } else {
        filter.type = "peaking";
        filter.Q.value = 1.4;
      }
      filter.gain.value = this.eqEnabled ? this.eqBands[idx] ?? 0 : 0;
      return filter;
    });
    for (let i = 0; i < eqNodes.length - 1; i++) {
      eqNodes[i].connect(eqNodes[i + 1]);
    }
    this.eqNodes = eqNodes;

    const loudnessGain = ctx.createGain();
    loudnessGain.gain.value = computeLoudnessGain(this.currentLoudnessDb, this.loudnessEnabled);
    this.loudnessGain = loudnessGain;

    const masterGain = ctx.createGain();
    masterGain.gain.value = this.muted ? 0 : this.volume * this.sleepFadeMultiplier;
    this.masterGain = masterGain;

    if (this.outputDeviceId) {
      void this.applySinkToCtxAndDecks(this.outputDeviceId);
    }

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.82;
    this.analyser = analyser;

    this.rewireEqRouting();
    loudnessGain.connect(masterGain);
    masterGain.connect(analyser);
    analyser.connect(ctx.destination);

    // Wire both decks into the shared pre-EQ input
    for (let i = 0; i < 2; i++) {
      const deck = this.decks[i];
      const source = ctx.createMediaElementSource(deck.audio);
      const gain = ctx.createGain();
      gain.gain.value = i === this.activeIdx ? 1.0 : 0.0;
      source.connect(gain);
      gain.connect(eqInput);
      deck.source = source;
      deck.gain = gain;
    }
  }

  private rewireEqRouting() {
    if (!this.eqInput || !this.loudnessGain || this.eqNodes.length === 0) return;
    try {
      this.eqInput.disconnect();
    } catch {
      // not connected yet
    }
    try {
      this.eqNodes[this.eqNodes.length - 1].disconnect();
    } catch {
      // not connected yet
    }

    if (this.eqEnabled) {
      this.eqInput.connect(this.eqNodes[0]);
      this.eqNodes[this.eqNodes.length - 1].connect(this.loudnessGain);
      this.eqWiredThroughFilters = true;
    } else {
      this.eqInput.connect(this.loudnessGain);
      this.eqWiredThroughFilters = false;
    }
  }

  public hasActiveSource(): boolean {
    return Boolean(this.decks[this.activeIdx].audio.src);
  }

  /** Preloads the upcoming track onto the standby deck so crossfade/gapless handoff is instant. */
  public preloadStandby(url: string): void {
    if (!url) return;
    const standbyIdx: 0 | 1 = this.activeIdx === 0 ? 1 : 0;
    const standby = this.decks[standbyIdx];
    if (standby.url === url) return;
    if (!standby.audio.paused) return; // Currently fading out; don't interrupt fade
    standby.audio.preload = "auto";
    standby.audio.src = url;
    standby.url = url;
    standby.audio.load();
  }

  public async playStream(
    url: string,
    loudnessDb: number | null,
    useCrossfade: boolean,
    initialSeekSeconds = 0
  ): Promise<void> {
    this.cancelAutoSuspend();
    this.ensureAudioGraph();
    const ctx = this.ctx!;
    if (ctx.state === "suspended") {
      await ctx.resume();
    }

    if (this.crossfadeCleanupTimer !== null) {
      window.clearTimeout(this.crossfadeCleanupTimer);
      this.crossfadeCleanupTimer = null;
    }

    const oldIdx = this.activeIdx;
    const oldDeck = this.decks[oldIdx];
    const shouldFade =
      useCrossfade &&
      this.crossfadeSeconds >= 0.5 &&
      !oldDeck.audio.paused &&
      Boolean(oldDeck.audio.src);

    this.currentLoudnessDb = loudnessDb;
    if (this.loudnessGain) {
      const targetLoudness = computeLoudnessGain(loudnessDb, this.loudnessEnabled);
      this.loudnessGain.gain.setTargetAtTime(targetLoudness, ctx.currentTime, 0.08);
    }

    if (shouldFade) {
      const nextIdx: 0 | 1 = oldIdx === 0 ? 1 : 0;
      const nextDeck = this.decks[nextIdx];
      this.activeIdx = nextIdx;
      this.crossfadeTriggeredForUrl = "";

      this.applyPlaybackRate(nextDeck.audio);
      if (nextDeck.url !== url) {
        nextDeck.audio.src = url;
        nextDeck.url = url;
      }
      nextDeck.audio.currentTime = Math.max(0, initialSeekSeconds);

      const now = ctx.currentTime;
      const fadeDur = this.crossfadeSeconds;

      nextDeck.gain?.gain.cancelScheduledValues(now);
      nextDeck.gain?.gain.setValueAtTime(0.0001, now);
      nextDeck.gain?.gain.linearRampToValueAtTime(1.0, now + fadeDur);

      oldDeck.gain?.gain.cancelScheduledValues(now);
      oldDeck.gain?.gain.setValueAtTime(oldDeck.gain.gain.value, now);
      oldDeck.gain?.gain.linearRampToValueAtTime(0.0001, now + fadeDur);

      this.callbacks.onPlayStateChange(true, true);
      await nextDeck.audio.play();

      this.crossfadeCleanupTimer = window.setTimeout(() => {
        oldDeck.audio.pause();
        oldDeck.audio.currentTime = 0;
        if (oldDeck.gain && this.ctx) {
          oldDeck.gain.gain.setValueAtTime(0, this.ctx.currentTime);
        }
        this.crossfadeCleanupTimer = null;
      }, Math.ceil(fadeDur * 1000) + 120);
    } else {
      // Immediate crisp cut — reuse standby deck if it already preloaded this exact URL!
      const standbyIdx: 0 | 1 = oldIdx === 0 ? 1 : 0;
      const standby = this.decks[standbyIdx];
      let targetDeck = oldDeck;

      if (standby.url === url && standby.audio.readyState >= 2) {
        oldDeck.audio.pause();
        oldDeck.audio.currentTime = 0;
        if (oldDeck.gain) {
          oldDeck.gain.gain.cancelScheduledValues(ctx.currentTime);
          oldDeck.gain.gain.setValueAtTime(0, ctx.currentTime);
        }
        this.activeIdx = standbyIdx;
        targetDeck = standby;
      } else {
        standby.audio.pause();
        if (standby.gain) {
          standby.gain.gain.setValueAtTime(0, ctx.currentTime);
        }
        oldDeck.audio.pause();
        oldDeck.audio.src = url;
        oldDeck.url = url;
      }

      this.crossfadeTriggeredForUrl = "";
      this.applyPlaybackRate(targetDeck.audio);
      targetDeck.audio.currentTime = Math.max(0, initialSeekSeconds);

      if (targetDeck.gain) {
        targetDeck.gain.gain.cancelScheduledValues(ctx.currentTime);
        targetDeck.gain.gain.setValueAtTime(1.0, ctx.currentTime);
      }

      this.callbacks.onPlayStateChange(true, true);
      await targetDeck.audio.play();
    }
  }

  public async play(): Promise<void> {
    this.cancelAutoSuspend();
    this.ensureAudioGraph();
    const deck = this.decks[this.activeIdx];
    if (!deck.audio.src) return;
    if (this.ctx?.state === "suspended") {
      await this.ctx.resume();
    }
    if (deck.audio.paused) {
      await deck.audio.play();
    }
  }

  public async restartCurrent(): Promise<void> {
    this.cancelAutoSuspend();
    this.ensureAudioGraph();
    const deck = this.decks[this.activeIdx];
    if (!deck.audio.src) return;
    if (this.ctx?.state === "suspended") {
      await this.ctx.resume();
    }
    this.crossfadeTriggeredForUrl = "";
    const dur = Number.isFinite(deck.audio.duration) ? deck.audio.duration : 0;
    deck.audio.currentTime = 0;
    this.notifyTime(0, dur);
    await deck.audio.play();
  }

  public async togglePlayPause(): Promise<void> {
    this.cancelAutoSuspend();
    this.ensureAudioGraph();
    const deck = this.decks[this.activeIdx];
    if (!deck.audio.src) return;
    if (deck.audio.paused) {
      if (this.ctx?.state === "suspended") {
        await this.ctx.resume();
      }
      await deck.audio.play();
    } else {
      deck.audio.pause();
    }
  }

  public pause(): void {
    this.decks[0].audio.pause();
    this.decks[1].audio.pause();
  }

  public seek(seconds: number): void {
    const audio = this.decks[this.activeIdx].audio;
    if (!audio.src || !Number.isFinite(seconds)) return;
    const dur = Number.isFinite(audio.duration) ? audio.duration : seconds;
    audio.currentTime = Math.max(0, Math.min(dur, seconds));
    this.crossfadeTriggeredForUrl = "";
    this.notifyTime(audio.currentTime, dur);
  }

  public getCurrentTime(): number {
    return this.decks[this.activeIdx].audio.currentTime || 0;
  }

  public getDuration(): number {
    const d = this.decks[this.activeIdx].audio.duration;
    return Number.isFinite(d) ? d : 0;
  }

  public setVolume(vol: number, muted = this.muted): void {
    this.volume = Math.max(0, Math.min(1, vol));
    this.muted = muted;
    this.applyMasterGain();
  }

  /** Scales master volume smoothly during Sleep Timer fade-out without mutating saved user volume. */
  public setSleepFadeMultiplier(mult: number): void {
    this.sleepFadeMultiplier = Math.max(0, Math.min(1, Number.isFinite(mult) ? mult : 1));
    this.applyMasterGain();
  }

  private applyMasterGain(): void {
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.muted ? 0 : this.volume * this.sleepFadeMultiplier,
        this.ctx.currentTime,
        0.03
      );
    }
  }

  /** Routes playback to a specific OS audio output device (empty string = system default). */
  public async setOutputDevice(deviceId: string): Promise<boolean> {
    this.outputDeviceId = deviceId || "";
    return this.applySinkToCtxAndDecks(this.outputDeviceId);
  }

  private async applySinkToCtxAndDecks(deviceId: string): Promise<boolean> {
    let applied = false;
    type SinkCapable = { setSinkId?: (id: string) => Promise<void> };
    const ctxSink = this.ctx as (AudioContext & SinkCapable) | null;
    if (ctxSink && typeof ctxSink.setSinkId === "function") {
      try {
        await ctxSink.setSinkId(deviceId);
        applied = true;
      } catch {
        // Fall through to HTMLAudioElement setSinkId if AudioContext.setSinkId is unsupported
      }
    }
    for (const deck of this.decks) {
      const el = deck.audio as HTMLAudioElement & SinkCapable;
      if (typeof el.setSinkId === "function") {
        try {
          await el.setSinkId(deviceId);
          applied = true;
        } catch {
          // Ignore unavailable/stale device IDs cleanly
        }
      }
    }
    return applied;
  }

  public setCrossfadeSeconds(sec: number): void {
    this.crossfadeSeconds = Math.max(0, Math.min(12, sec));
  }

  public setRepeatOne(enabled: boolean): void {
    this.repeatOne = enabled;
  }

  public setLoudnessNormalization(enabled: boolean): void {
    this.loudnessEnabled = enabled;
    if (this.loudnessGain && this.ctx) {
      const target = computeLoudnessGain(this.currentLoudnessDb, enabled);
      this.loudnessGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.05);
    }
  }

  public setEq(enabled: boolean, bands: number[]): void {
    this.eqEnabled = enabled;
    this.eqBands = bands.slice(0, EQ_FREQUENCIES.length);
    if (!this.ctx) return;
    if (this.eqWiredThroughFilters !== enabled) {
      this.rewireEqRouting();
    }
    if (enabled) {
      this.eqNodes.forEach((node, idx) => {
        const gainDb = Math.max(-12, Math.min(12, this.eqBands[idx] ?? 0));
        node.gain.setTargetAtTime(gainDb, this.ctx!.currentTime, 0.03);
      });
    }
  }

  public setPlaybackSpeed(speed: number, preservePitch: boolean): void {
    this.playbackSpeed = Math.max(0.5, Math.min(2.0, speed));
    this.preservePitch = preservePitch;
    this.applyPlaybackRate(this.decks[0].audio);
    this.applyPlaybackRate(this.decks[1].audio);
  }

  private applyPlaybackRate(audio: HTMLAudioElement) {
    audio.playbackRate = this.playbackSpeed;
    const ext = audio as HTMLAudioElement & {
      preservesPitch?: boolean;
      webkitPreservesPitch?: boolean;
    };
    ext.preservesPitch = this.preservePitch;
    ext.webkitPreservesPitch = this.preservePitch;
  }

  public getFrequencyData(target: Uint8Array<ArrayBuffer>): boolean {
    if (!this.analyser) return false;
    this.analyser.getByteFrequencyData(target);
    return true;
  }

  public updateMediaSession(
    track: Track,
    handlers: {
      onPlay: () => void;
      onPause: () => void;
      onPrev: () => void;
      onNext: () => void;
      onSeek: (time: number) => void;
    }
  ): void {
    if (!("mediaSession" in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title,
      artist: artistNames(track),
      album: track.album?.name ?? "Velune Desktop",
      artwork: track.thumbnail
        ? [{ src: track.thumbnail, sizes: "544x544", type: "image/jpeg" }]
        : [],
    });
    navigator.mediaSession.setActionHandler("play", handlers.onPlay);
    navigator.mediaSession.setActionHandler("pause", handlers.onPause);
    navigator.mediaSession.setActionHandler("previoustrack", handlers.onPrev);
    navigator.mediaSession.setActionHandler("nexttrack", handlers.onNext);
    navigator.mediaSession.setActionHandler("seekto", (details) => {
      if (details.seekTime != null) handlers.onSeek(details.seekTime);
    });
  }

  public destroy(): void {
    this.cancelAutoSuspend();
    if (this.crossfadeCleanupTimer !== null) {
      window.clearTimeout(this.crossfadeCleanupTimer);
    }
    this.decks[0].audio.pause();
    this.decks[1].audio.pause();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
