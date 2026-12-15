//! Lightweight GitHub Releases update checker and Windows in-app self-updater.
//!
//! - Update check resolves `https://github.com/fathuur7/Velune/releases/latest` (redirect target
//!   `/releases/tag/vX.Y.Z`) without hitting GitHub REST API rate limits.
//! - Windows x64 self-update streams `velune-desktop-windows-x64-portable.exe` alongside its
//!   `.sha256.txt` manifest, verifies PE structure + FIPS 180-4 SHA-256 digest in pure Rust,
//!   atomically swaps `<exe>` -> `<exe>.old` and `<exe>.new` -> `<exe>` (with rollback on error),
//!   and launches the updated executable with `--wait-pid <old_pid>` so `tauri-plugin-single-instance`
//!   never collides during restart.

use crate::cache_server::constant_time_eq;
use crate::models::{UpdateCheckResult, UpdateProgressEvent};
use futures_util::StreamExt;
use reqwest::Client;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use tokio::io::AsyncWriteExt;
use tracing::{info, warn};

const REPO_LATEST_URL: &str = "https://github.com/fathuur7/Velune/releases/latest";
const REPO_DOWNLOAD_BASE: &str = "https://github.com/fathuur7/Velune/releases/download";
const PORTABLE_EXE_ASSET: &str = "velune-desktop-windows-x64-portable.exe";
const PORTABLE_SHA256_ASSET: &str = "velune-desktop-windows-x64-portable.sha256.txt";

const MIN_UPDATE_BYTES: u64 = 2 * 1024 * 1024; // 2 MB sanity floor
const MAX_UPDATE_BYTES: u64 = 150 * 1024 * 1024; // 150 MB safety cap

/// Pure-Rust FIPS 180-4 SHA-256 streaming hasher (zero external crypto crates).
pub struct Sha256 {
    state: [u32; 8],
    buffer: [u8; 64],
    buffer_len: usize,
    total_bytes: u64,
}

impl Sha256 {
    const K: [u32; 64] = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4,
        0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe,
        0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f,
        0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
        0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc,
        0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
        0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116,
        0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7,
        0xc67178f2,
    ];

    pub fn new() -> Self {
        Self {
            state: [
                0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c,
                0x1f83d9ab, 0x5be0cd19,
            ],
            buffer: [0u8; 64],
            buffer_len: 0,
            total_bytes: 0,
        }
    }

    fn compress(state: &mut [u32; 8], block: &[u8; 64]) {
        let mut w = [0u32; 64];
        for i in 0..16 {
            let j = i * 4;
            w[i] = u32::from_be_bytes([block[j], block[j + 1], block[j + 2], block[j + 3]]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16]
                .wrapping_add(s0)
                .wrapping_add(w[i - 7])
                .wrapping_add(s1);
        }

        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut h] = *state;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let temp1 = h
                .wrapping_add(s1)
                .wrapping_add(ch)
                .wrapping_add(Self::K[i])
                .wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let temp2 = s0.wrapping_add(maj);

            h = g;
            g = f;
            f = e;
            e = d.wrapping_add(temp1);
            d = c;
            c = b;
            b = a;
            a = temp1.wrapping_add(temp2);
        }

        state[0] = state[0].wrapping_add(a);
        state[1] = state[1].wrapping_add(b);
        state[2] = state[2].wrapping_add(c);
        state[3] = state[3].wrapping_add(d);
        state[4] = state[4].wrapping_add(e);
        state[5] = state[5].wrapping_add(f);
        state[6] = state[6].wrapping_add(g);
        state[7] = state[7].wrapping_add(h);
    }

    pub fn update(&mut self, mut data: &[u8]) {
        self.total_bytes = self.total_bytes.saturating_add(data.len() as u64);
        if self.buffer_len > 0 {
            let need = 64 - self.buffer_len;
            let take = need.min(data.len());
            self.buffer[self.buffer_len..self.buffer_len + take].copy_from_slice(&data[..take]);
            self.buffer_len += take;
            data = &data[take..];
            if self.buffer_len == 64 {
                let block = self.buffer;
                Self::compress(&mut self.state, &block);
                self.buffer_len = 0;
            }
        }
        while data.len() >= 64 {
            let mut block = [0u8; 64];
            block.copy_from_slice(&data[..64]);
            Self::compress(&mut self.state, &block);
            data = &data[64..];
        }
        if !data.is_empty() {
            self.buffer[..data.len()].copy_from_slice(data);
            self.buffer_len = data.len();
        }
    }

    pub fn finalize_hex(mut self) -> String {
        let bit_len = self.total_bytes.wrapping_mul(8);
        self.update(&[0x80]);
        if self.buffer_len > 56 {
            let pad = [0u8; 64];
            let rem = 64 - self.buffer_len;
            self.update(&pad[..rem]);
        }
        let zeros = 56 - self.buffer_len;
        if zeros > 0 {
            let pad = [0u8; 56];
            self.update(&pad[..zeros]);
        }
        self.update(&bit_len.to_be_bytes());

        let mut out = String::with_capacity(64);
        for word in self.state {
            use std::fmt::Write;
            let _ = write!(&mut out, "{word:08x}");
        }
        out
    }
}

/// Parses a semver string such as `v0.1.2` or `0.2.0-beta.1` into `(major, minor, patch)`.
pub fn parse_semver(raw: &str) -> Option<(u32, u32, u32)> {
    let trimmed = raw.trim().trim_start_matches(['v', 'V']);
    let core = trimmed.split(['-', '+']).next()?;
    let mut parts = core.split('.');
    let major: u32 = parts.next()?.parse().ok()?;
    let minor: u32 = parts.next()?.parse().ok()?;
    let patch: u32 = parts.next().unwrap_or("0").parse().ok()?;
    Some((major, minor, patch))
}

/// Returns `true` if `latest` is strictly newer than `current`.
pub fn is_newer_version(current: &str, latest: &str) -> bool {
    match (parse_semver(current), parse_semver(latest)) {
        (Some(c), Some(l)) => l > c,
        _ => false,
    }
}

/// Extracts the release tag from a GitHub `/releases/tag/<tag>` URL.
pub fn extract_tag_from_release_url(url: &str) -> Option<String> {
    let marker = "/releases/tag/";
    let idx = url.find(marker)?;
    let rest = &url[idx + marker.len()..];
    let tag = rest.split(['?', '#', '/']).next()?.trim();
    if tag.is_empty() {
        None
    } else {
        Some(tag.to_string())
    }
}

/// Validates a release tag and builds strict GitHub Releases download & checksum URLs.
pub fn build_release_asset_urls(tag: &str) -> Result<(String, String), String> {
    let clean = tag.trim();
    if clean.is_empty()
        || clean.len() > 40
        || clean.contains("..")
        || !clean
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-' || b == b'_')
    {
        return Err("Invalid release tag format".to_string());
    }
    Ok((
        format!("{REPO_DOWNLOAD_BASE}/{clean}/{PORTABLE_EXE_ASSET}"),
        format!("{REPO_DOWNLOAD_BASE}/{clean}/{PORTABLE_SHA256_ASSET}"),
    ))
}

/// Parses a `.sha256.txt` manifest (`<64-hex>  <filename>`) and extracts the lowercase hex digest
/// for `asset_name`.
pub fn parse_sha256_manifest(manifest: &str, asset_name: &str) -> Option<String> {
    for raw_line in manifest.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let mut parts = line.split_whitespace();
        let Some(hash) = parts.next() else {
            continue;
        };
        let Some(raw_name) = parts.next() else {
            continue;
        };
        let name = raw_name.trim_start_matches('*');
        if name.eq_ignore_ascii_case(asset_name)
            && hash.len() == 64
            && hash.bytes().all(|b| b.is_ascii_hexdigit())
        {
            return Some(hash.to_ascii_lowercase());
        }
    }
    None
}

/// Sanity-checks that downloaded bytes begin with a valid Windows PE (`MZ` + `PE\0\0`) header.
pub fn validate_pe_executable(header_bytes: &[u8]) -> Result<(), String> {
    if header_bytes.len() < 0x40 || &header_bytes[0..2] != b"MZ" {
        return Err("Downloaded file is not a valid Windows executable (missing MZ header)".to_string());
    }
    let pe_offset = u32::from_le_bytes([
        header_bytes[0x3c],
        header_bytes[0x3d],
        header_bytes[0x3e],
        header_bytes[0x3f],
    ]) as usize;
    if pe_offset < 0x40 || pe_offset > 4092 {
        return Err("Downloaded executable has an implausible PE header offset".to_string());
    }
    if header_bytes.len() < pe_offset + 4 || &header_bytes[pe_offset..pe_offset + 4] != b"PE\0\0" {
        return Err("Downloaded file failed PE signature validation".to_string());
    }
    Ok(())
}

fn append_suffix(path: &Path, suffix: &str) -> PathBuf {
    let mut os = path.as_os_str().to_os_string();
    os.push(suffix);
    PathBuf::from(os)
}

fn probe_directory_writable(dir: &Path) -> bool {
    let probe = dir.join(format!(".velune-update-probe-{}.tmp", std::process::id()));
    match std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&probe)
    {
        Ok(_) => {
            let _ = std::fs::remove_file(&probe);
            true
        }
        Err(_) => false,
    }
}

/// Returns true only on Windows x64 when the current executable's folder is writable without UAC.
pub fn can_self_update_current_exe() -> bool {
    #[cfg(all(target_os = "windows", target_arch = "x86_64"))]
    {
        std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(probe_directory_writable))
            .unwrap_or(false)
    }
    #[cfg(not(all(target_os = "windows", target_arch = "x86_64")))]
    {
        false
    }
}

/// Cleans up `.old` / `.new` files left beside the executable after a previous self-update.
pub fn cleanup_stale_update_files() {
    let Ok(exe) = std::env::current_exe() else {
        return;
    };
    for suffix in [".old", ".new"] {
        let candidate = append_suffix(&exe, suffix);
        if candidate.exists() {
            let mut last_err = None;
            for attempt in 0..3 {
                match std::fs::remove_file(&candidate) {
                    Ok(_) => {
                        info!("Cleaned up previous update artifact {}", candidate.display());
                        last_err = None;
                        break;
                    }
                    Err(err) => {
                        last_err = Some(err);
                        if attempt < 2 {
                            std::thread::sleep(Duration::from_millis(150));
                        }
                    }
                }
            }
            if let Some(err) = last_err {
                warn!("Could not remove {}: {err}", candidate.display());
            }
        }
    }
}

/// If launched with `--wait-pid <pid>` by an older Velune process during self-update, waits up to
/// 10 seconds for the old process to exit so `tauri-plugin-single-instance` hands off cleanly.
pub fn wait_for_parent_pid_exit() {
    let mut args = std::env::args().skip(1);
    let mut wait_pid: Option<u32> = None;
    while let Some(arg) = args.next() {
        if arg == "--wait-pid" {
            if let Some(raw) = args.next() {
                wait_pid = raw.parse::<u32>().ok();
            }
            break;
        }
    }
    let Some(pid) = wait_pid else {
        return;
    };
    if pid == 0 || pid == std::process::id() {
        return;
    }

    #[cfg(target_os = "windows")]
    {
        const SYNCHRONIZE: u32 = 0x0010_0000;
        const WAIT_TIMEOUT_MS: u32 = 10_000;

        #[link(name = "kernel32")]
        extern "system" {
            fn OpenProcess(desired_access: u32, inherit_handle: i32, process_id: u32) -> *mut std::ffi::c_void;
            fn WaitForSingleObject(handle: *mut std::ffi::c_void, milliseconds: u32) -> u32;
            fn CloseHandle(handle: *mut std::ffi::c_void) -> i32;
        }

        unsafe {
            let handle = OpenProcess(SYNCHRONIZE, 0, pid);
            if !handle.is_null() {
                let _ = WaitForSingleObject(handle, WAIT_TIMEOUT_MS);
                let _ = CloseHandle(handle);
            }
        }
    }
}

/// Atomically swaps `current_exe` -> `<current_exe>.old` and `staged_new` -> `current_exe`,
/// rolling back cleanly if moving the new executable into place fails.
pub fn swap_executable_atomically(current_exe: &Path, staged_new: &Path) -> Result<PathBuf, String> {
    let backup_old = append_suffix(current_exe, ".old");
    if backup_old.exists() {
        let _ = std::fs::remove_file(&backup_old);
    }

    std::fs::rename(current_exe, &backup_old)
        .map_err(|e| format!("Could not stage existing executable backup: {e}"))?;

    if let Err(err) = std::fs::rename(staged_new, current_exe) {
        // Roll back immediately so the user is never left without an executable
        let _ = std::fs::rename(&backup_old, current_exe);
        return Err(format!("Could not install updated executable (rolled back): {err}"));
    }

    Ok(backup_old)
}

pub async fn check_for_updates(http: &Client) -> Result<UpdateCheckResult, String> {
    let current = env!("CARGO_PKG_VERSION").to_string();

    let resp = http
        .get(REPO_LATEST_URL)
        .timeout(Duration::from_secs(8))
        .header("User-Agent", format!("VeluneDesktop/{current}"))
        .send()
        .await
        .map_err(|e| format!("Update check failed: {e}"))?;

    let final_url = resp.url().as_str().to_string();
    let tag = extract_tag_from_release_url(&final_url)
        .ok_or_else(|| "Could not determine latest release tag".to_string())?;
    let latest_clean = tag.trim_start_matches(['v', 'V']).to_string();
    let has_update = is_newer_version(&current, &latest_clean);
    let (download_url, checksum_url) = match build_release_asset_urls(&tag) {
        Ok((d, c)) => (Some(d), Some(c)),
        Err(_) => (None, None),
    };
    let can_self_update = has_update && download_url.is_some() && can_self_update_current_exe();

    Ok(UpdateCheckResult {
        current_version: current,
        latest_version: latest_clean,
        tag_name: tag,
        has_update,
        release_url: final_url,
        can_self_update,
        download_url,
        checksum_url,
    })
}

/// Downloads, SHA-256-verifies, and atomically installs the Windows portable executable for `tag_name`.
/// Returns the path of the newly swapped executable ready to spawn.
pub async fn download_and_install_update<F>(
    http: &Client,
    tag_name: &str,
    mut on_progress: F,
) -> Result<PathBuf, String>
where
    F: FnMut(UpdateProgressEvent),
{
    #[cfg(not(all(target_os = "windows", target_arch = "x86_64")))]
    {
        let _ = (http, tag_name, &mut on_progress);
        return Err("In-app self-update is currently supported on Windows x64; download the latest release from GitHub.".to_string());
    }

    #[cfg(all(target_os = "windows", target_arch = "x86_64"))]
    {
        let current_exe = std::env::current_exe()
            .map_err(|e| format!("Could not resolve current executable path: {e}"))?;
        let exe_dir = current_exe
            .parent()
            .ok_or_else(|| "Could not resolve executable directory".to_string())?;
        if !probe_directory_writable(exe_dir) {
            return Err("App folder is read-only (e.g. Program Files). Download the latest installer from GitHub instead.".to_string());
        }

        let (download_url, checksum_url) = build_release_asset_urls(tag_name)?;
        let ua = format!("VeluneDesktop/{}", env!("CARGO_PKG_VERSION"));

        // 1. Fetch & parse SHA-256 manifest first (fail closed if missing)
        on_progress(UpdateProgressEvent {
            stage: "checking".to_string(),
            downloaded_bytes: 0,
            total_bytes: None,
            percent: None,
            message: format!("Fetching SHA-256 checksum for {tag_name}…"),
        });

        let manifest_resp = http
            .get(&checksum_url)
            .timeout(Duration::from_secs(15))
            .header("User-Agent", &ua)
            .send()
            .await
            .map_err(|e| format!("Failed to fetch SHA-256 manifest: {e}"))?;
        if !manifest_resp.status().is_success() {
            return Err(format!(
                "SHA-256 manifest unavailable for {tag_name} (HTTP {}). Please download from GitHub.",
                manifest_resp.status()
            ));
        }
        let manifest_text = manifest_resp
            .text()
            .await
            .map_err(|e| format!("Could not read SHA-256 manifest: {e}"))?;
        let expected_sha256 = parse_sha256_manifest(&manifest_text, PORTABLE_EXE_ASSET)
            .ok_or_else(|| "Release SHA-256 manifest does not contain a valid Windows executable hash".to_string())?;

        // 2. Stream portable .exe to `<exe>.new` while computing SHA-256 incrementally
        let staged_new = append_suffix(&current_exe, ".new");
        if staged_new.exists() {
            let _ = std::fs::remove_file(&staged_new);
        }

        on_progress(UpdateProgressEvent {
            stage: "downloading".to_string(),
            downloaded_bytes: 0,
            total_bytes: None,
            percent: Some(0),
            message: format!("Downloading Velune Desktop {tag_name}…"),
        });

        let resp = http
            .get(&download_url)
            .timeout(Duration::from_secs(300))
            .header("User-Agent", &ua)
            .send()
            .await
            .map_err(|e| format!("Download request failed: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!(
                "Update download failed (HTTP {})",
                resp.status()
            ));
        }

        let total_bytes = resp.content_length();
        if let Some(len) = total_bytes {
            if len < MIN_UPDATE_BYTES || len > MAX_UPDATE_BYTES {
                return Err(format!("Unexpected update file size ({len} bytes)"));
            }
        }

        let mut file = tokio::fs::File::create(&staged_new)
            .await
            .map_err(|e| format!("Could not create staged update file: {e}"))?;

        let mut hasher = Sha256::new();
        let mut header_sample = Vec::with_capacity(4096);
        let mut downloaded: u64 = 0;
        let mut last_emit = Instant::now();
        let mut stream = resp.bytes_stream();

        let stream_result: Result<(), String> = async {
            while let Some(chunk_res) = stream.next().await {
                let chunk = chunk_res.map_err(|e| format!("Download interrupted: {e}"))?;
                downloaded = downloaded.saturating_add(chunk.len() as u64);
                if downloaded > MAX_UPDATE_BYTES {
                    return Err("Downloaded update exceeded maximum allowed size".to_string());
                }
                if header_sample.len() < 4096 {
                    let take = (4096 - header_sample.len()).min(chunk.len());
                    header_sample.extend_from_slice(&chunk[..take]);
                }
                hasher.update(&chunk);
                file.write_all(&chunk)
                    .await
                    .map_err(|e| format!("Disk write failed: {e}"))?;

                if last_emit.elapsed() >= Duration::from_millis(120) {
                    last_emit = Instant::now();
                    let pct = total_bytes
                        .filter(|&t| t > 0)
                        .map(|t| ((downloaded.saturating_mul(100)) / t).min(100) as u8);
                    on_progress(UpdateProgressEvent {
                        stage: "downloading".to_string(),
                        downloaded_bytes: downloaded,
                        total_bytes,
                        percent: pct,
                        message: format!("Downloading Velune Desktop {tag_name}…"),
                    });
                }
            }
            file.flush()
                .await
                .map_err(|e| format!("Failed flushing update file: {e}"))?;
            Ok(())
        }
        .await;

        drop(file);
        if let Err(err) = stream_result {
            let _ = std::fs::remove_file(&staged_new);
            return Err(err);
        }

        if downloaded < MIN_UPDATE_BYTES {
            let _ = std::fs::remove_file(&staged_new);
            return Err(format!("Downloaded update is too small ({downloaded} bytes)"));
        }

        // 3. Verify Windows PE header + SHA-256 digest before touching the live binary
        on_progress(UpdateProgressEvent {
            stage: "verifying".to_string(),
            downloaded_bytes: downloaded,
            total_bytes: total_bytes.or(Some(downloaded)),
            percent: Some(100),
            message: "Verifying SHA-256 integrity…".to_string(),
        });

        if let Err(err) = validate_pe_executable(&header_sample) {
            let _ = std::fs::remove_file(&staged_new);
            return Err(err);
        }

        let actual_sha256 = hasher.finalize_hex();
        if !constant_time_eq(&actual_sha256, &expected_sha256) {
            let _ = std::fs::remove_file(&staged_new);
            return Err("SHA-256 verification failed — update aborted cleanly".to_string());
        }

        // 4. Atomic swap `<exe>` -> `<exe>.old`, `<exe>.new` -> `<exe>`
        on_progress(UpdateProgressEvent {
            stage: "installing".to_string(),
            downloaded_bytes: downloaded,
            total_bytes: total_bytes.or(Some(downloaded)),
            percent: Some(100),
            message: "Applying update…".to_string(),
        });

        swap_executable_atomically(&current_exe, &staged_new)?;
        info!("Swapped Velune Desktop executable to {tag_name} (sha256={actual_sha256})");

        on_progress(UpdateProgressEvent {
            stage: "restarting".to_string(),
            downloaded_bytes: downloaded,
            total_bytes: total_bytes.or(Some(downloaded)),
            percent: Some(100),
            message: format!("Restarting into Velune Desktop {tag_name}…"),
        });

        Ok(current_exe)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn semver_comparison_works() {
        assert!(is_newer_version("0.1.2", "v0.1.3"));
        assert!(is_newer_version("0.1.2", "0.2.0"));
        assert!(is_newer_version("0.1.9", "1.0.0"));
        assert!(!is_newer_version("0.1.2", "v0.1.2"));
        assert!(!is_newer_version("0.2.0", "0.1.9"));
        assert!(!is_newer_version("0.1.2", "invalid"));
    }

    #[test]
    fn extracts_tag_from_github_redirect_url() {
        assert_eq!(
            extract_tag_from_release_url("https://github.com/fathuur7/Velune/releases/tag/v0.2.0"),
            Some("v0.2.0".to_string())
        );
        assert_eq!(
            extract_tag_from_release_url(
                "https://github.com/fathuur7/Velune/releases/tag/v0.1.3?ref=test"
            ),
            Some("v0.1.3".to_string())
        );
        assert_eq!(
            extract_tag_from_release_url("https://github.com/fathuur7/Velune/releases"),
            None
        );
    }

    #[test]
    fn sha256_matches_fips_180_4_test_vectors() {
        let h_empty = Sha256::new().finalize_hex();
        assert_eq!(
            h_empty,
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );

        let mut h_abc = Sha256::new();
        h_abc.update(b"abc");
        assert_eq!(
            h_abc.finalize_hex(),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );

        let mut h_multi = Sha256::new();
        h_multi.update(b"abcdbcdecdefdefgefghfghighij");
        h_multi.update(b"hijkijkljklmklmnlmnomnopnopq");
        assert_eq!(
            h_multi.finalize_hex(),
            "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1"
        );
    }

    #[test]
    fn parses_release_sha256_manifest_and_rejects_bad_lines() {
        let manifest = "malformed-single-column-line\r\n\
                        7D7F4EA33A09843553AFFF20790C36F4B6512913C187B895F23FE7B774F266A0  velune-desktop-windows-x64-portable.exe\r\n\
                        AABBCCDD00112233445566778899AABBCCDD00112233445566778899AABBCCDD  velune-desktop-windows-x64-portable.zip\r\n";
        let got = parse_sha256_manifest(manifest, PORTABLE_EXE_ASSET).unwrap();
        assert_eq!(
            got,
            "7d7f4ea33a09843553afff20790c36f4b6512913c187b895f23fe7b774f266a0"
        );
        assert!(parse_sha256_manifest("short  velune-desktop-windows-x64-portable.exe", PORTABLE_EXE_ASSET).is_none());
        assert!(parse_sha256_manifest("", PORTABLE_EXE_ASSET).is_none());
    }

    #[test]
    fn validates_pe_header_and_release_urls() {
        let mut fake_pe = vec![0u8; 0x100];
        fake_pe[0..2].copy_from_slice(b"MZ");
        fake_pe[0x3c..0x40].copy_from_slice(&(0x80u32).to_le_bytes());
        fake_pe[0x80..0x84].copy_from_slice(b"PE\0\0");
        assert!(validate_pe_executable(&fake_pe).is_ok());

        let mut truncated_pe = vec![0u8; 0x80];
        truncated_pe[0..2].copy_from_slice(b"MZ");
        truncated_pe[0x3c..0x40].copy_from_slice(&(0x100u32).to_le_bytes());
        assert!(validate_pe_executable(&truncated_pe).is_err());

        assert!(validate_pe_executable(b"<html>404 Not Found</html>").is_err());

        let (dl, chk) = build_release_asset_urls("v0.2.1").unwrap();
        assert!(dl.ends_with("/v0.2.1/velune-desktop-windows-x64-portable.exe"));
        assert!(chk.ends_with("/v0.2.1/velune-desktop-windows-x64-portable.sha256.txt"));
        assert!(build_release_asset_urls("../evil").is_err());
    }

    #[test]
    fn swaps_executable_atomically_on_disk() {
        let dir = std::env::temp_dir().join(format!("velune_swap_test_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let live = dir.join("velune-desktop.exe");
        let staged = dir.join("velune-desktop.exe.new");
        std::fs::write(&live, b"OLD_BINARY").unwrap();
        std::fs::write(&staged, b"NEW_BINARY").unwrap();

        let backup = swap_executable_atomically(&live, &staged).unwrap();
        assert_eq!(std::fs::read(&live).unwrap(), b"NEW_BINARY");
        assert_eq!(std::fs::read(&backup).unwrap(), b"OLD_BINARY");
        assert!(!staged.exists());

        let _ = std::fs::remove_dir_all(&dir);
    }
}
