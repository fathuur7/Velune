# Release & Publishing Checklist

Use this checklist before publishing a public GitHub repository or tagging a release (`v0.1.0`).

---

## 1. Manual GUI Smoke Test (Windows Release Build)

Close any previous instance from the System Tray (**Right-click Velune tray icon → Quit Velune**), then launch `src-tauri/target/release/velune-desktop.exe` and verify:

- [ ] **Startup & Home**: Home shelves load cleanly; `About & Credits` modal opens and closes via `Esc`.
- [ ] **Search & Browse**: Search suggestions, Songs/Videos/Albums/Artists/Playlists tabs, Artist page, and Album page open cleanly.
- [ ] **Audio Playback & Offline Cache**: Play 2 tracks to completion or >30s; verify `%LOCALAPPDATA%\velune-desktop\logs\` has no `stream chunk error` warnings and `%LOCALAPPDATA%\velune-desktop\audio_cache\` contains completed audio files with `0` leftover `.part` files.
- [ ] **Song | Video Mode**:
  - Switch to **Video** while a track is playing from `0:00` and again mid-song (e.g. `1:15`) — video begins playing within ~1–2 seconds without sticking on `Loading music video…`.
  - Scrub the timeline scrubber and verify video jumps cleanly and stays in sync.
  - Toggle **Theater** mode and switch back to **Song** mode cleanly.
  - Verify an Art Track (e.g. `IVE - ELEVEN` or `Hearts2Hearts - STYLE`) resolves its official MV.
- [ ] **Lyrics**: Check `Auto`, `BetterLyrics` (word spacing intact), `LRCLIB`, and `YouTube` tabs.
- [ ] **Audio Studio**: Toggle 10-band EQ, loudness normalization, crossfade, and playback speed.
- [ ] **Window & System Tray**: Close window (`X`) minimizes to System Tray while music continues; clicking tray icon or re-launching `.exe` restores the existing window (`single-instance`); **Quit Velune** exits cleanly.

---

## 2. Upstream Maintainer Permission & Optional Rebranding

Before making the repository public:

- [ ] Confirm permission / preference from `@nikhilvishwakarma00` (author of `nikhilvishwakarma00/Velune`) regarding keeping or changing the **name** and **icon**.
- [ ] Keep `LICENSE` as **GNU GPL-3.0** and preserve all upstream credits in `README.md` and `src/components/AboutModal.tsx`.

If the upstream maintainer prefers a different name or icon, update only these files:

1. `package.json` — `"name"`
2. `src-tauri/Cargo.toml` — `name`, `description`, `[lib] name`
3. `src-tauri/tauri.conf.json` — `"productName"`, `"identifier"`, `"app.windows[0].title"`, `"bundle.publisher"`, `"bundle.shortDescription"`
4. `src-tauri/icons/*` — replace `32x32.png`, `128x128.png`, `128x128@2x.png`, `icon.png`, `icon.ico`, `icon.icns`
5. `src/components/AboutModal.tsx`, `src/components/Sidebar.tsx`, `src/components/CustomControls.tsx`, `src-tauri/src/lib.rs` (tray tooltip & app data folder name if changing identifier), and `README.md`

---

## 3. First GitHub Push & Multi-OS Release

After checking `git status` shows only clean source files (never `node_modules/`, `dist/`, or `src-tauri/target/`):

```powershell
# Stage and commit source files
git add .
git status
git commit -m "Initial release: Velune Desktop v0.1.0"

# Link your GitHub repo and push main branch
git branch -M main
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main

# Trigger automated Windows (NSIS/MSI/portable), macOS (DMG), and Linux (AppImage/DEB) Draft Release
git tag v0.1.0
git push origin v0.1.0
```

Then open **GitHub → Releases**, review the generated Draft Release assets and `SHA256` checksums, and click **Publish release**.
