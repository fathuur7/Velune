# Onda (Android & iOS)

Open-source cross-platform YouTube Music client built with Flutter and Dart, featuring a borderless deep-slate interface, dynamic cover-art theming, landscape fullscreen Music Video playback, and offline lyrics romanization.

## Features
- **YouTube Music InnerTube Client**: Home (with mood filters and infinite pagination), Explore & Charts, Search with live suggestions and filters, Album, Playlist, and Artist pages.
- **Auto-Radio & Infinite Autoplay**: Playing any track from Search or Quick Picks populates Up Next using YouTube Music recommendations (`RDAMVM` / `RD`), plus one-tap Start Radio.
- **Background Playback (Android & iOS)**: `just_audio` + `audio_service` + `audio_session` with lockscreen controls, notification, headset/Bluetooth media keys, audio focus, and automatic AAC stream priority on iOS (`AVPlayer`) with Opus/AAC on Android (`ExoPlayer`).
- **Word-Synced Lyrics & Offline Romanization**: BetterLyrics TTML word-by-word karaoke highlighting, LRCLIB LRC/Enhanced LRC, YouTube Music fallback, sync offset controls, and built-in offline Korean Hangul (Revised Romanization with liaison) + Japanese Kana (Modified Hepburn) romanizer.
- **Fullscreen Music Video (MV) & Android Picture-in-Picture**: Automatic Art Track detection + Official MV counterpart lookup, 480p/720p/1080p H.264 quality switching, landscape immersive fullscreen mode with Fit/Fill toggle, double-tap seek, synced lyric subtitles, and native Android PiP.
- **Audio Studio**: 10-band EQ presets (live hardware EQ via `AndroidEqualizer` on Android), loudness normalization, playback speed (`0.5x` - `2.0x`), and sleep timer.
- **Offline Downloads & Library**: Local SQLite library (`onda.db`) with Liked Songs, Local Playlists (create, rename, delete, drag reorder), Offline Downloads & LRU auto-cache manager, Listening History, and Listening Stats.
- **Accounts & Social**: Optional YouTube Music sign-in (WebView or Cookie header, stored in Android Keystore / iOS Keychain) with library sync, SponsorBlock (`music_offtopic`) auto-skip, ListenBrainz scrobbling & live Friends feed, and Onda Share Card PNG export.

## Build Commands

### Prerequisites
- Flutter 3.35+ (Dart 3.9+)
- Android SDK (`compileSdk 36`, `minSdk 23`) + JDK 17/21 for Android
- macOS + Xcode 15+ + CocoaPods for iOS (or run `.github/workflows/build-mobile.yml` on GitHub Actions)

### Static Analysis & Unit Tests
```bash
flutter pub get
flutter analyze
flutter test
```

### Android APK
```bash
flutter build apk --release
# Or split ABIs for smaller installs:
flutter build apk --release --split-per-abi
```

### iOS (macOS / GitHub Actions)
```bash
flutter build ios --release --no-codesign
```
For sideloading (AltStore / SideStore / Sideloadly), use the `.github/workflows/build-mobile.yml` workflow which packages `Onda-iOS-unsigned.ipa` as an Actions artifact.
