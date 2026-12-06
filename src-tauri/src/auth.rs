use crate::models::AccountProfile;
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

const SESSION_MAGIC: &[u8; 8] = b"VLNAUTH1";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoredAuthSession {
    pub cookie: String,
    pub auth_user: String,
    pub profile: AccountProfile,
    pub saved_at: i64,
}

/// Cleans a pasted or captured Cookie header string into a single `k=v; k2=v2` line.
pub fn normalize_cookie_header(raw: &str) -> String {
    let trimmed = raw.trim();
    let without_prefix = if trimmed.len() >= 7 && trimmed[..7].eq_ignore_ascii_case("cookie:") {
        trimmed[7..].trim()
    } else {
        trimmed
    };
    without_prefix
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .collect::<Vec<_>>()
        .join("; ")
}

/// Extracts Google's SAPISID token (or `__Secure-3PAPISID` / `__Secure-1PAPISID` fallback)
/// required to sign `Authorization: SAPISIDHASH` headers for YouTube Music InnerTube.
pub fn extract_sapisid(cookie_header: &str) -> Option<String> {
    let mut fallback_3p: Option<String> = None;
    let mut fallback_1p: Option<String> = None;

    for part in cookie_header.split(';') {
        let Some((k, v)) = part.split_once('=') else {
            continue;
        };
        let key = k.trim();
        let val = v.trim();
        if val.is_empty() {
            continue;
        }
        if key == "SAPISID" {
            return Some(val.to_string());
        } else if key == "__Secure-3PAPISID" {
            fallback_3p = Some(val.to_string());
        } else if key == "__Secure-1PAPISID" {
            fallback_1p = Some(val.to_string());
        }
    }

    fallback_3p.or(fallback_1p)
}

/// Builds a fresh `SAPISIDHASH <unix_ts>_<sha1>` Authorization header for `origin`.
pub fn build_sapisidhash(sapisid: &str, origin: &str) -> String {
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    build_sapisidhash_at(sapisid, origin, ts)
}

pub fn build_sapisidhash_at(sapisid: &str, origin: &str, unix_ts: u64) -> String {
    let payload = format!("{unix_ts} {sapisid} {origin}");
    let digest = sha1_hex(payload.as_bytes());
    format!("SAPISIDHASH {unix_ts}_{digest}")
}

/// Pure-Rust FIPS 180-4 / RFC 3174 SHA-1 used exclusively for Google's SAPISIDHASH header.
pub fn sha1_hex(input: &[u8]) -> String {
    let mut h0: u32 = 0x67452301;
    let mut h1: u32 = 0xEFCDAB89;
    let mut h2: u32 = 0x98BADCFE;
    let mut h3: u32 = 0x10325476;
    let mut h4: u32 = 0xC3D2E1F0;

    let bit_len = (input.len() as u64).wrapping_mul(8);
    let mut msg = Vec::with_capacity(input.len() + 72);
    msg.extend_from_slice(input);
    msg.push(0x80);
    while (msg.len() % 64) != 56 {
        msg.push(0x00);
    }
    msg.extend_from_slice(&bit_len.to_be_bytes());

    let mut w = [0u32; 80];
    for chunk in msg.chunks_exact(64) {
        for i in 0..16 {
            w[i] = u32::from_be_bytes([
                chunk[i * 4],
                chunk[i * 4 + 1],
                chunk[i * 4 + 2],
                chunk[i * 4 + 3],
            ]);
        }
        for i in 16..80 {
            w[i] = (w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]).rotate_left(1);
        }

        let mut a = h0;
        let mut b = h1;
        let mut c = h2;
        let mut d = h3;
        let mut e = h4;

        for (i, &wi) in w.iter().enumerate() {
            let (f, k) = match i {
                0..=19 => ((b & c) | ((!b) & d), 0x5A827999u32),
                20..=39 => (b ^ c ^ d, 0x6ED9EBA1u32),
                40..=59 => ((b & c) | (b & d) | (c & d), 0x8F1BBCDCu32),
                _ => (b ^ c ^ d, 0xCA62C1D6u32),
            };
            let temp = a
                .rotate_left(5)
                .wrapping_add(f)
                .wrapping_add(e)
                .wrapping_add(k)
                .wrapping_add(wi);
            e = d;
            d = c;
            c = b.rotate_left(30);
            b = a;
            a = temp;
        }

        h0 = h0.wrapping_add(a);
        h1 = h1.wrapping_add(b);
        h2 = h2.wrapping_add(c);
        h3 = h3.wrapping_add(d);
        h4 = h4.wrapping_add(e);
    }

    format!("{h0:08x}{h1:08x}{h2:08x}{h3:08x}{h4:08x}")
}

#[cfg(target_os = "windows")]
mod dpapi {
    use std::ffi::c_void;
    use std::ptr;

    #[repr(C)]
    struct DataBlob {
        cb_data: u32,
        pb_data: *mut u8,
    }

    const CRYPTPROTECT_UI_FORBIDDEN: u32 = 0x1;

    #[link(name = "crypt32")]
    extern "system" {
        fn CryptProtectData(
            p_data_in: *const DataBlob,
            sz_data_descr: *const u16,
            p_optional_entropy: *const DataBlob,
            pv_reserved: *mut c_void,
            p_prompt_struct: *mut c_void,
            dw_flags: u32,
            p_data_out: *mut DataBlob,
        ) -> i32;

        fn CryptUnprotectData(
            p_data_in: *const DataBlob,
            ppsz_data_descr: *mut *mut u16,
            p_optional_entropy: *const DataBlob,
            pv_reserved: *mut c_void,
            p_prompt_struct: *mut c_void,
            dw_flags: u32,
            p_data_out: *mut DataBlob,
        ) -> i32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn LocalFree(h_mem: *mut c_void) -> *mut c_void;
    }

    pub fn protect(plaintext: &[u8]) -> Result<Vec<u8>, String> {
        let mut input = plaintext.to_vec();
        let in_blob = DataBlob {
            cb_data: input.len() as u32,
            pb_data: input.as_mut_ptr(),
        };
        let mut out_blob = DataBlob {
            cb_data: 0,
            pb_data: ptr::null_mut(),
        };
        let ok = unsafe {
            CryptProtectData(
                &in_blob,
                ptr::null(),
                ptr::null(),
                ptr::null_mut(),
                ptr::null_mut(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out_blob,
            )
        };
        if ok == 0 || out_blob.pb_data.is_null() {
            return Err("Windows DPAPI CryptProtectData failed".to_string());
        }
        let result =
            unsafe { std::slice::from_raw_parts(out_blob.pb_data, out_blob.cb_data as usize) }
                .to_vec();
        unsafe {
            LocalFree(out_blob.pb_data as *mut c_void);
        }
        Ok(result)
    }

    pub fn unprotect(ciphertext: &[u8]) -> Result<Vec<u8>, String> {
        let mut input = ciphertext.to_vec();
        let in_blob = DataBlob {
            cb_data: input.len() as u32,
            pb_data: input.as_mut_ptr(),
        };
        let mut out_blob = DataBlob {
            cb_data: 0,
            pb_data: ptr::null_mut(),
        };
        let ok = unsafe {
            CryptUnprotectData(
                &in_blob,
                ptr::null_mut(),
                ptr::null(),
                ptr::null_mut(),
                ptr::null_mut(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut out_blob,
            )
        };
        if ok == 0 || out_blob.pb_data.is_null() {
            return Err("Windows DPAPI CryptUnprotectData failed".to_string());
        }
        let result =
            unsafe { std::slice::from_raw_parts(out_blob.pb_data, out_blob.cb_data as usize) }
                .to_vec();
        unsafe {
            LocalFree(out_blob.pb_data as *mut c_void);
        }
        Ok(result)
    }
}

/// Persists the YouTube Music auth session locally (DPAPI-encrypted on Windows, 0600 on Unix).
pub fn save_session(path: &Path, session: &StoredAuthSession) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let json = serde_json::to_vec(session).map_err(|e| format!("serialize session failed: {e}"))?;

    #[cfg(target_os = "windows")]
    let body = dpapi::protect(&json)?;
    #[cfg(not(target_os = "windows"))]
    let body = json;

    let mut out = Vec::with_capacity(SESSION_MAGIC.len() + body.len());
    out.extend_from_slice(SESSION_MAGIC);
    out.extend_from_slice(&body);

    std::fs::write(path, &out).map_err(|e| format!("write session file failed: {e}"))?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600));
    }

    Ok(())
}

/// Loads and decrypts a previously saved YouTube Music auth session if present.
pub fn load_session(path: &Path) -> Result<Option<StoredAuthSession>, String> {
    if !path.is_file() {
        return Ok(None);
    }
    let raw = std::fs::read(path).map_err(|e| format!("read session file failed: {e}"))?;
    if raw.len() <= SESSION_MAGIC.len() || &raw[..SESSION_MAGIC.len()] != SESSION_MAGIC {
        return Err("invalid session file header".to_string());
    }
    let payload = &raw[SESSION_MAGIC.len()..];

    #[cfg(target_os = "windows")]
    let json = dpapi::unprotect(payload)?;
    #[cfg(not(target_os = "windows"))]
    let json = payload.to_vec();

    let session: StoredAuthSession =
        serde_json::from_slice(&json).map_err(|e| format!("parse session failed: {e}"))?;
    Ok(Some(session))
}

pub fn clear_session(path: &Path) {
    let _ = std::fs::remove_file(path);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sha1_matches_rfc3174_vectors() {
        assert_eq!(sha1_hex(b""), "da39a3ee5e6b4b0d3255bfef95601890afd80709");
        assert_eq!(
            sha1_hex(b"abc"),
            "a9993e364706816aba3e25717850c26c9cd0d89d"
        );
        assert_eq!(
            sha1_hex(b"abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"),
            "84983e441c3bd26ebaae4aa1f95129e5e54670f1"
        );
    }

    #[test]
    fn extracts_sapisid_and_normalizes_cookie_header() {
        let raw = "Cookie: HSID=abc; __Secure-3PAPISID=tok3p/xyz; SAPISID=tokMain/123\nSID=def";
        let norm = normalize_cookie_header(raw);
        assert!(!norm.to_lowercase().starts_with("cookie:"));
        assert_eq!(extract_sapisid(&norm).as_deref(), Some("tokMain/123"));

        let only_3p = "SID=def; __Secure-3PAPISID=fallback3p/99";
        assert_eq!(extract_sapisid(only_3p).as_deref(), Some("fallback3p/99"));
        assert_eq!(extract_sapisid("SID=def; HSID=abc"), None);
    }

    #[test]
    fn builds_valid_sapisidhash_header() {
        let hdr = build_sapisidhash_at("test_sapisid", "https://music.youtube.com", 1700000000);
        assert!(hdr.starts_with("SAPISIDHASH 1700000000_"));
        let hex_part = hdr.strip_prefix("SAPISIDHASH 1700000000_").unwrap();
        assert_eq!(hex_part.len(), 40);
        assert!(hex_part.chars().all(|c| c.is_ascii_hexdigit()));
    }

    #[test]
    fn session_encrypt_decrypt_roundtrip_on_disk() {
        let tmp = std::env::temp_dir().join(format!(
            "velune_auth_test_{}.bin",
            uuid::Uuid::new_v4().simple()
        ));
        let session = StoredAuthSession {
            cookie: "SAPISID=secret_token_123; SID=sid_456".to_string(),
            auth_user: "0".to_string(),
            profile: AccountProfile {
                name: "Test Listener".to_string(),
                handle: Some("@test".to_string()),
                email: Some("test@example.com".to_string()),
                avatar_url: Some("https://yt3.googleusercontent.com/avatar".to_string()),
                channel_id: Some("UC123".to_string()),
            },
            saved_at: 1700000000,
        };

        save_session(&tmp, &session).expect("save_session failed");

        #[cfg(target_os = "windows")]
        {
            // Verify plaintext cookie is NOT stored readable on disk on Windows
            let on_disk = std::fs::read(&tmp).unwrap();
            assert!(
                !on_disk.windows(16).any(|w| w == b"secret_token_123"),
                "DPAPI-protected session file must not contain plaintext cookie"
            );
        }

        let loaded = load_session(&tmp).expect("load_session failed").unwrap();
        assert_eq!(loaded.cookie, session.cookie);
        assert_eq!(loaded.profile.name, "Test Listener");
        assert_eq!(loaded.profile.handle.as_deref(), Some("@test"));

        clear_session(&tmp);
        assert!(!tmp.exists());
    }
}
