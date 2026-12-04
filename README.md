# Velune Desktop

An **unofficial community desktop** YouTube Music client for **Windows, macOS, and Linux** written in **Rust + Tauri v2 + React 19 + Tailwind CSS v4**, inspired by the design language and architecture of [`nikhilvishwakarma00/Velune`](https://github.com/nikhilvishwakarma00/Velune).

Licensed under **GNU GPL-3.0** — see [LICENSE](./LICENSE).

> **Unofficial & Independence Notice:** This is an independent community desktop rewrite and is **not affiliated with, endorsed by, or maintained by** the original Velune Android maintainer, Google, or YouTube. If the upstream Velune maintainer prefers that this project use a different name or icon, branding will be updated promptly — see [RELEASE_CHECKLIST.md](./RELEASE_CHECKLIST.md).

## Highlights

- **Fast Native Rust Backend**: Direct YouTube Music InnerTube browsing (Home, Explore, Charts, Search, Suggestions, Album, Artist, Playlist, Up Next / Radio) with automatic `visitorData` initialization and optional `yt-dlp` fallback.
- **Song & Official Music Video Mode**: Switch cleanly between cover art and synced 720p official Music Videos (including automatic Art Track → Official MV matching and Theater mode) streamed in unthrottled 2 MB HTTP `206` chunks.
- **Word-Synced Karaoke Lyrics**: Pure-Rust TTML (`BetterLyrics`), LRC / Enhanced LRC (`LRCLIB`), and `YouTube Music` lyrics providers with click-to-seek, timing offset controls, and local SQLite caching.
- **Audio Studio**: Dual-deck Web Audio engine with standby preloading, equal-power crossfade, 10-band graphic EQ (auto-bypassed when off), EBU R128-style loudness normalization, playback speed with pitch preservation, and OS Media Session (`SMTC` / `MPRIS`) controls.
- **Offline Audio Cache & Library**: Local SQLite vault for Liked Songs, Local Playlists, Play History, Listening Stats, Persisted Queue, and background/pinned offline audio caching with LRU eviction.
- **Low-Overhead Desktop Shell**: Zero heavy CSS blurs, hardware-friendly gradients, tray-occluded animation freeze, single-instance guard, and System Tray background playback.

## Platform Support & Installation

| Platform | Artifacts | Notes |
| --- | --- | --- |
| **Windows 10 / 11 (x64)** | NSIS `.exe` installer, `.msi` installer, or standalone portable `velune-desktop-windows-x64-portable.exe` | Portable `.exe` has zero external DLL dependencies beyond Windows built-ins and Microsoft Edge WebView2 Runtime (preinstalled on Windows 11 and modern Windows 10). |
| **macOS 11+ (Apple Silicon & Intel)** | `.dmg` (`aarch64` and `x86_64`) | Built via GitHub Actions on `macos-latest`. Unsigned builds require right-click → **Open** on first launch. |
| **Linux (x64)** | `.AppImage` or `.deb` | `.AppImage` bundles the GStreamer media framework; `.deb` recommends `gstreamer1.0-libav`, `gstreamer1.0-plugins-good`, `gstreamer1.0-plugins-bad`, and `libayatana-appindicator3-1`. |

### Windows SmartScreen & Checksum Verification

Open-source community builds are currently **unsigned** (no paid Authenticode certificate). On first launch, Windows SmartScreen may display *"Windows protected your PC"*:

1. Verify the downloaded binary matches the published SHA-256 checksum from the GitHub Release:
   ```powershell
   Get-FileHash .\velune-desktop-windows-x64-portable.exe -Algorithm SHA256
   ```
2. Click **More info** → **Run anyway** if the hash matches.

## Credits & Upstream Attribution

Full credit and appreciation go to the original authors and open-source projects that inspired or power parts of this desktop client:

- **[Velune (Android)](https://github.com/nikhilvishwakarma00/Velune)** by **Nikhil Vishwakarma** (`@nikhilvishwakarma00`) — Original Android app concept, visual direction, and GPL-3.0 upstream reference.
- **[ArchiveTune](https://github.com/koiverse/ArchiveTune)** by **Kòi Natsuko** (`@koiverse`) — Upstream Material You architecture and player lineage.
- **[InnerTune](https://github.com/z-huang/InnerTune)** & **[Metrolist](https://github.com/mostafaalagamy/Metrolist)** — Open-source YouTube Music InnerTube client foundations.
- **[BetterLyrics](https://github.com/better-lyrics/better-lyrics)** & **[LRCLIB](https://lrclib.net)** — Word-level TTML and timestamped LRC lyrics ecosystems.
- **[yt-dlp](https://github.com/yt-dlp/yt-dlp)** — Optional audio/video stream fallback resolver.

## Architecture

- **Rust Backend (`src-tauri/src/`)**:
  - `http_client.rs`: Shared `reqwest` client with `rustls`, idle `read_timeout` (no hard 30s cutoff on long streams), and custom CA bundle support.
  - `innertube.rs`: Native Rust YouTube Music InnerTube client (`WEB_REMIX` for browsing/search/lyrics; `VISIONOS` / `ANDROID_VR` / `ANDROID_MUSIC` / `IOS_MUSIC` for `/player` audio & video streams with automatic `visitorData` bootstrap).
  - `stream_resolver.rs`: 2-tier audio & video resolver (direct InnerTube with multi-candidate official MV ranking → optional `yt-dlp` fallback).
  - `cache_server.rs`: Token-authenticated local `axum` media proxy (`127.0.0.1:<port>`) with release-hardened CORS (`localhost:1420` restricted to debug builds), 2 MB bounded upstream `Range` chunking for `/stream/{id}`, `/video/{id}`, and background downloads, orphan `.part` cleanup, and restricted album-art proxy.
  - `lyrics.rs`: Pure-Rust TTML (`BetterLyrics`) and LRC / Enhanced LRC (`LRCLIB`) parsers plus explicit `YouTube Music` provider support.
  - `db.rs`: Bundled SQLite (`rusqlite`) database with schema migrations and LRU cache eviction.
  - `lib.rs`: Single-instance guard (`tauri-plugin-single-instance`), System Tray background mode, window visibility events, daily rolling logs (`%LOCALAPPDATA%\velune-desktop\logs\`), panic hook, and fatal error dialogs.
- **Desktop Frontend (`src/`)**:
  - Offline-bundled `Outfit`, `DM Sans`, and `JetBrains Mono` fonts (`@fontsource/*`).
  - `audio/AudioEngine.ts` + `audio/usePlaybackTime.ts`: Decoupled dual-deck Web Audio engine with auto-suspend when paused and zero root re-renders per second during playback.
  - `components/NowPlayingStage.tsx`: Fullscreen Now Playing stage with synced lyrics, drift-corrected **Song | Video** MV player, Theater mode, and custom Canvas2D wavy scrubber.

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

## Build From Source

### Prerequisites

- Rust toolchain (`rustc` + `cargo`; MSVC on Windows, Xcode CLT on macOS, GTK/WebKit2GTK + GStreamer dev packages on Linux)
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

## Automated Multi-OS Releases

Pushing a version tag (for example `git tag v0.1.0 && git push origin v0.1.0`) triggers [`.github/workflows/release.yml`](./.github/workflows/release.yml) to build Windows (NSIS, MSI, portable `.exe` + SHA-256), macOS (Apple Silicon + Intel `.dmg`), and Linux (`.AppImage` + `.deb`) into a GitHub **Draft Release** for review before publishing.
