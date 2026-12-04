use std::time::Duration;
use tracing::warn;

pub fn build_http_client() -> reqwest::Client {
    let mut builder = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(12))
        // Use idle read_timeout instead of total-request timeout so long audio/video streams
        // and background downloads are never cut off at 30 seconds while bytes are still flowing.
        .read_timeout(Duration::from_secs(20))
        .pool_max_idle_per_host(8)
        .gzip(true)
        .brotli(true)
        .deflate(true);

    // Respect SSL_CERT_FILE / REQUESTS_CA_BUNDLE when running behind a local/corporate HTTPS proxy
    for var in ["SSL_CERT_FILE", "CURL_CA_BUNDLE", "REQUESTS_CA_BUNDLE"] {
        if let Ok(path) = std::env::var(var) {
            if let Ok(pem_bytes) = std::fs::read(&path) {
                match reqwest::Certificate::from_pem_bundle(&pem_bytes) {
                    Ok(certs) => {
                        for cert in certs {
                            builder = builder.add_root_certificate(cert);
                        }
                        break;
                    }
                    Err(err) => {
                        warn!("Failed to parse CA bundle from {var}={path}: {err}");
                    }
                }
            }
        }
    }

    builder.build().expect("failed to construct reqwest HTTP client")
}
