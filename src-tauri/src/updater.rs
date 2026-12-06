//! Lightweight GitHub Releases update checker without GitHub REST API rate limits.
//!
//! Resolves `https://github.com/fathuur7/Velune/releases/latest` (redirect target `/releases/tag/vX.Y.Z`)
//! and compares semver against the compiled `CARGO_PKG_VERSION`.

use crate::models::UpdateCheckResult;
use reqwest::Client;
use std::time::Duration;

const REPO_LATEST_URL: &str = "https://github.com/fathuur7/Velune/releases/latest";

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

    Ok(UpdateCheckResult {
        current_version: current,
        latest_version: latest_clean,
        has_update,
        release_url: final_url,
    })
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
}
