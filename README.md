<div align="center">

<img src="./src-tauri/icons/icon.png" alt="Velune Desktop Icon" width="88" height="88" />

# Velune Desktop

**A fast, ad-free, open-source YouTube Music desktop client built with Rust, Tauri v2, and React.**

[![No Ads](https://img.shields.io/badge/Ads-No%20Ads%20%E2%80%A2%20Free-10b981?style=for-the-badge)](https://github.com/fathuur7/Velune/releases/latest)
[![Release](https://img.shields.io/badge/Release-v0.2.3-3b82f6?style=for-the-badge)](https://github.com/fathuur7/Velune/releases/tag/v0.2.3)
[![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-6366f1?style=for-the-badge)](#download--installation)
[![Stack](https://img.shields.io/badge/Built%20With-Rust%20%2B%20Tauri%20v2-f97316?style=for-the-badge)](#architecture)
[![License: GPL-3.0](https://img.shields.io/badge/License-GPL--3.0-22c55e?style=for-the-badge)](./LICENSE)

<br />

<img src="./docs/screenshots/home.png" alt="Velune Desktop — Home Screen" width="960" />

</div>

---

> **Unofficial & Independence Notice:** Velune Desktop is an independent community desktop client inspired by [`nikhilvishwakarma00/Velune`](https://github.com/nikhilvishwakarma00/Velune) (Android). It is **not affiliated with, endorsed by, or maintained by** the original Velune Android maintainer, Google, or YouTube. Licensed under **GNU GPL-3.0** — see [LICENSE](./LICENSE). If the upstream maintainer prefers a different name or icon, branding will be updated promptly (see [RELEASE_CHECKLIST.md](./RELEASE_CHECKLIST.md)).

## Key Features

| Feature | Details |
| --- | --- |
| **No Ads & No Trackers** | Stream music and official music videos directly from YouTube Music with **zero audio/video ads**, zero telemetry, zero analytics, and optional sign-in (works anonymously out of the box). |
| **YouTube Music Account Login & Sync** | Optional 100% client-side sign-in (no external server) via an isolated Tauri v2 WebView window or Paste Cookie fallback — encrypted locally with **Windows DPAPI** for Personalized Home, 2-way Liked Songs sync, and your YouTube Music Playlists & Saved Albums. |
| **Background Playback & System Tray** | Closing the window keeps playback running quietly in the System Tray, with full OS media controls (`SMTC` on Windows / `MPRIS` on Linux) and single-instance focus restore. |
| **Song & Official Music Video Mode (up to 1080p)** | Toggle between album artwork and synced **480p / 720p / 1080p** official Music Videos inside Now Playing — including automatic Art Track → Official MV matching, automatic SponsorBlock intro/skit timeline alignment + manual Sync nudge, proportional drift lock, Theater mode, and smooth 6–8 MB chunked streaming. |
| **Word-Synced Karaoke Lyrics & Offline Romanization** | Multi-provider synced lyrics powered by **BetterLyrics** (word-level TTML), **LRCLIB** (LRC / Enhanced LRC), and **YouTube Music**, complete with click-to-seek, timing offset controls, local SQLite caching, and built-in **offline Korean Hangul & Japanese Kana romanization** (`Rom` toggle). |
| **Resizable Floating Mini Player & MV PiP** | Always-on-top borderless **Floating Mini Player** (`Ctrl+Alt+M` or System Tray) supporting Compact and **Official Music Video (PiP)** modes (`480p` / `720p` / `1080p`), free 8-edge/corner resizing, `S` / `M` / `L` presets with saved size, live synced lyrics, and click-to-seek progress bar. |
| **YouTube Music Auto-Radio & Infinite Autoplay** | Playing any song from Home shelves (Quick picks, Listen again, Music Videos for you) or Search automatically generates a real YouTube Music **Up Next Radio** queue with automatic background refill (`Autoplay` toggle in Queue) and **Start radio** in every track menu. |
| **SponsorBlock (`music_offtopic`)** | Automatically skips silent cinematic intros, skits, and non-music outros in Official Music Videos using SponsorBlock segments cached locally in SQLite. |
| **Discord Rich Presence, ListenBrainz & In-App Updates** | Pure-Rust local Discord IPC client (configurable `status_display_type`, paused status, and YouTube Music link button), **ListenBrainz v1** scrobbling & live **Friends Activity** feed, **Shareable PNG Cards** (Lyrics, Track, and Recap in 1:1 & 9:16), system-wide **Global Media Hotkeys**, and a Windows **in-app SHA-256 self-updater** with atomic restart. |
| **Offline Downloads & Auto Audio Cache** | Pin favorite tracks for offline playback and cache played songs automatically to local disk with configurable storage limits and LRU eviction. |
| **Built-in Audio Studio, Sleep Timer & Output Picker** | Dual-deck Web Audio engine with standby next-track preloading, equal-power crossfade, 10-band graphic EQ (auto-bypassed when off), EBU R128 loudness normalization, playback speed with pitch preservation, **Sleep Timer** (with smooth 8s fade-out or End of Track), OS **Audio Output Device Picker** (`setSinkId`), and live spectrum visualizer. |
| **Local Library, Drag-and-Drop Queue & Stats** | Liked Songs, drag-and-drop reorderable Up Next Queue and Local Playlists, Play History, Listening Stats, and persisted Queue & playback position stored locally in SQLite. |
| **Lightweight Native Shell** | Native Rust backend (~13 MB private RAM, 0% idle CPU) paired with a zero-blur dark desktop UI that pauses canvas animations when minimized to tray. |

## Feature Previews

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>Now Playing &amp; Word-Synced Karaoke Lyrics</strong><br /><br />
      <img src="./docs/screenshots/now-playing-lyrics.png" alt="Velune Desktop — Now Playing and Word-Synced Karaoke Lyrics" width="100%" /><br />
      <sub>Dynamic cover-art tonal backdrop, word-level BetterLyrics / LRCLIB / YouTube lyrics with Share Quote and timing offset, live spectrum visualizer, and Canvas2D wavy scrubber.</sub>
    </td>
    <td width="50%" valign="top">
      <strong>Official Music Video Mode (1080p + Auto MV Sync)</strong><br /><br />
      <img src="./docs/screenshots/video-mode.png" alt="Velune Desktop — Official Music Video Mode with Synced Lyrics" width="100%" /><br />
      <sub>Instant <strong>Song | Video</strong> switching up to <strong>1080p</strong> with automatic Art Track → Official MV matching, SponsorBlock intro/skit auto-sync + manual offset nudge, Theater mode, and 30Hz synced lyrics side-by-side.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>Resizable Floating Mini Player (MV PiP) &amp; Auto-Radio Queue</strong><br /><br />
      <img src="./docs/screenshots/mini-player-mv.png" alt="Velune Desktop — Resizable Floating Mini Player in Official MV Mode over Autoplay Queue" width="100%" /><br />
      <sub>Always-on-top Mini Player with Compact &amp; Official MV modes (<code>480p</code> / <code>720p</code> / <code>1080p</code>), free 8-edge resize + <code>S</code> / <code>M</code> / <code>L</code> presets, synced lyric overlay, and YouTube Music Autoplay queue.</sub>
    </td>
    <td width="50%" valign="top">
      <strong>Built-in Audio Studio &amp; 10-Band Equalizer</strong><br /><br />
      <img src="./docs/screenshots/audio-studio.png" alt="Velune Desktop — Audio Studio with Live Spectrum and 10-Band EQ" width="100%" /><br />
      <sub>Live frequency spectrum, 10-band graphic EQ with presets, equal-power crossfade, playback speed with vocal pitch preservation, Sleep Timer, and loudness normalization.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>Desktop Settings, Discord RPC &amp; ListenBrainz</strong><br /><br />
      <img src="./docs/screenshots/settings-integrations.png" alt="Velune Desktop — 3-Tab Settings Modal with Discord Rich Presence and ListenBrainz" width="100%" /><br />
      <sub>Dedicated 3-tab Settings modal with System Tray controls, local Discord Rich Presence (Artist/Track/App header), ListenBrainz Friends Activity, Global Hotkeys, and SHA-256 self-updater.</sub>
    </td>
    <td width="50%" valign="top">
      <strong>Local YouTube Music Account &amp; Sync</strong><br /><br />
      <img src="./docs/screenshots/account-sync.png" alt="Velune Desktop — Local YouTube Music Account Sign-in Modal" width="100%" /><br />
      <sub>Optional 100% client-side login via isolated Tauri v2 WebView or Paste Cookie, encrypted locally with Windows DPAPI for Personalized Home, 2-way Liked Songs, and Playlists.</sub>
    </td>
  </tr>
</table>

## Download & Installation

Download prebuilt binaries from **[GitHub Releases](https://github.com/fathuur7/Velune/releases/latest)**:

| Platform | Available Builds | Notes |
| --- | --- | --- |
| **Windows 10 / 11 (x64)** | [`Velune.Desktop_0.2.3_x64_en-US.msi`](https://github.com/fathuur7/Velune/releases/download/v0.2.3/Velune.Desktop_0.2.3_x64_en-US.msi) (MSI Installer — recommended)<br>[`Velune.Desktop_0.2.3_x64-setup.exe`](https://github.com/fathuur7/Velune/releases/download/v0.2.3/Velune.Desktop_0.2.3_x64-setup.exe) (NSIS Installer)<br>[`velune-desktop-windows-x64-portable.zip`](https://github.com/fathuur7/Velune/releases/download/v0.2.3/velune-desktop-windows-x64-portable.zip) / [`.exe`](https://github.com/fathuur7/Velune/releases/download/v0.2.3/velune-desktop-windows-x64-portable.exe) (Portable) | Portable `.exe` needs **zero extra DLLs**, no Node.js, no Rust, and no `yt-dlp`. Only Microsoft Edge WebView2 Runtime is required (preinstalled on Windows 11 and modern Windows 10). |
| **macOS 11+ (Apple Silicon & Intel)** | `.dmg` (`aarch64` & `x86_64`) via GitHub Actions Release workflow | Unsigned builds require right-click → **Open** on first launch. |
| **Linux (x64)** | `.AppImage` & `.deb` via GitHub Actions Release workflow | `.AppImage` bundles the GStreamer media framework; `.deb` recommends `gstreamer1.0-libav`, `gstreamer1.0-plugins-good`, `gstreamer1.0-plugins-bad`, and `libayatana-appindicator3-1`. |

### Windows SmartScreen & SHA-256 Verification

Community open-source builds are currently **unsigned** (no paid Authenticode certificate). On first launch, Windows SmartScreen may show *"Windows protected your PC"*:

1. Verify the downloaded portable executable against [`velune-desktop-windows-x64-portable.sha256.txt`](https://github.com/fathuur7/Velune/releases/download/v0.2.3/velune-desktop-windows-x64-portable.sha256.txt) (and GitHub Build Provenance attestations in the Release):
   ```powershell
   Get-FileHash .\velune-desktop-windows-x64-portable.exe -Algorithm SHA256
   ```
2. Click **More info** → **Run anyway** once the hash matches.

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Space` | Play / Pause |
| `Ctrl + K` | Focus Search |
| `ArrowLeft` / `ArrowRight` | Seek -5s / +5s |
| `L` | Toggle Now Playing, Video & Synced Lyrics Stage |
| `Q` | Toggle Up Next Queue drawer |
| `E` | Toggle Audio Studio (10-band EQ, Crossfade, Speed) |
| `M` | Mute / Unmute |
| `Esc` | Close overlay or right drawer |
| `Ctrl + Alt + Space` *(Global)* | Play / Pause from any app |
| `Ctrl + Alt + Left` / `Right` *(Global)* | Previous / Next track from any app |
| `Ctrl + Alt + L` *(Global)* | Like / Unlike current track from any app |
| `Ctrl + Alt + M` *(Global)* | Toggle Floating Mini Player |

## Credits & Upstream Attribution

Full credit and appreciation go to the original authors and open-source projects that inspired or power parts of this desktop client:

- **[Velune (Android)](https://github.com/nikhilvishwakarma00/Velune)** by **Nikhil Vishwakarma** (`@nikhilvishwakarma00`) — Original Android app concept, visual direction, and GPL-3.0 upstream reference.
- **[ArchiveTune](https://github.com/koiverse/ArchiveTune)** by **Kòi Natsuko** (`@koiverse`) — Upstream Material You architecture and player lineage.
- **[InnerTune](https://github.com/z-huang/InnerTune)** & **[Metrolist](https://github.com/mostafaalagamy/Metrolist)** — Open-source YouTube Music InnerTube client foundations.
- **[BetterLyrics](https://github.com/better-lyrics/better-lyrics)** & **[LRCLIB](https://lrclib.net)** — Word-level TTML and timestamped LRC lyrics ecosystems.
- **[yt-dlp](https://github.com/yt-dlp/yt-dlp)** — Optional audio/video stream fallback resolver.

## Architecture

- **Rust Backend (`src-tauri/src/`)**:
  - `auth.rs`: Pure-Rust RFC 3174 SHA-1, `SAPISIDHASH` request signer, and local Windows DPAPI (`CryptProtectData`/`CryptUnprotectData`) encrypted session storage (owner-only `0600` on Unix).
  - `http_client.rs`: Shared `reqwest` client (`rustls`) with idle `read_timeout` (never cuts off long streams) and custom CA bundle support.
  - `innertube.rs`: Native Rust YouTube Music InnerTube client (`WEB_REMIX` for browsing/search/lyrics; `VISIONOS` / `ANDROID_VR` / `ANDROID_MUSIC` / `IOS_MUSIC` for `/player` audio & video streams with automatic `visitorData` bootstrap).
  - `stream_resolver.rs`: 2-tier audio & video resolver (direct InnerTube with multi-candidate official MV ranking → optional `yt-dlp` fallback).
  - `cache_server.rs`: Token-authenticated local `axum` media proxy (`127.0.0.1:<port>`) with release-hardened CORS (`localhost:1420` restricted to debug builds), 2 MB bounded upstream `Range` chunking for `/stream/{id}`, `/video/{id}`, and background downloads, orphan `.part` cleanup, and restricted album-art proxy.
  - `lyrics.rs` + `romanize.rs`: Pure-Rust TTML (`BetterLyrics`), LRC / Enhanced LRC (`LRCLIB`), explicit `YouTube Music` lyrics, and 100% offline Korean Hangul / Japanese Kana romanizer.
  - `discord_rpc.rs`: Pure-Rust local Discord IPC client (`\\.\pipe\discord-ipc-0..9` on Windows / Unix domain socket on macOS & Linux) with zero extra crates.
  - `sponsorblock.rs`: SponsorBlock (`music_offtopic`) skip-segment fetcher backed by SQLite caching.
  - `hotkeys.rs` & `updater.rs`: Dedicated 0% idle-CPU Win32 `RegisterHotKey` global media shortcut thread and redirect-based GitHub Releases update checker.
  - `db.rs`: Bundled SQLite (`rusqlite`) vault with schema migrations, playlist reordering, SponsorBlock cache, and LRU audio cache eviction.
  - `lib.rs`: Single-instance guard (`tauri-plugin-single-instance`), System Tray background mode, borderless always-on-top Floating Mini Player window (`mini-player`), window visibility events, daily rolling logs (`%LOCALAPPDATA%\velune-desktop\logs\`), panic hook, and fatal error dialogs.
- **Desktop Frontend (`src/`)**:
  - Offline-bundled `Outfit`, `DM Sans`, and `JetBrains Mono` fonts (`@fontsource/*`).
  - `audio/AudioEngine.ts` + `audio/usePlaybackTime.ts`: Decoupled dual-deck Web Audio engine with auto-suspend when paused, Sleep Timer fade-out multiplier, OS output device switching (`setSinkId`), and zero root re-renders per second during playback.
  - `components/NowPlayingStage.tsx` & `components/MiniPlayer.tsx`: Fullscreen Now Playing stage with 30Hz word-synced + romanized lyrics, auto-aligned 480p/720p/1080p **Song | Video** MV player, Theater mode, Canvas2D wavy scrubber, and compact always-on-top Floating Mini Player.

## Build From Source

### Prerequisites

- Rust toolchain (`rustc` + `cargo`; MSVC on Windows, Xcode CLT on macOS, GTK/WebKit2GTK dev packages on Linux)
- Node.js 20+ (`npm`)
- WebView2 Runtime on Windows (built into Windows 11)
- Optional: [`yt-dlp`](https://github.com/yt-dlp/yt-dlp) on `PATH` for ciphered/PoToken fallback

### Commands

```powershell
# 1. Install frontend dependencies
npm ci

# 2. Run Rust unit tests (debug & release)
cd src-tauri
cargo test --lib
cargo test --release --lib

# Optional: run live YouTube API/CDN smoke test
cargo test --release --lib live_smoke -- --ignored --nocapture

# 3. Run in development mode
cd ..
npm run tauri dev

# 4. Build installers + executable (Windows NSIS/MSI, macOS DMG, Linux AppImage/DEB)
npm run tauri build

# Or build standalone executable only (no installer bundler)
npx tauri build --no-bundle
```
