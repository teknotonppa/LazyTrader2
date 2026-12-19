//! LazyTrader 2 (the local version): the newest LazyPoe2 its author has released, for the admin
//! (`settings.admin`) to know when to merge it in. Reads the author's public latest.json, the
//! file LazyPoe2's own update check reads; installs nothing.

use serde::Serialize;
use serde_json::Value;
use tauri_plugin_http::reqwest;

const LATEST: &str = "https://github.com/andyanthoine/LazyPoe2/releases/latest/download/latest.json";

#[derive(Serialize)]
pub struct Upstream {
    /// The author's newest version ("0.3.28").
    version: String,
    /// Its release notes.
    notes: String,
    /// When it was released (ISO 8601).
    date: String,
    /// The LazyPoe2 version this one is based on: its Cargo.toml's, which each merge brings.
    base: String,
}

#[tauri::command]
pub async fn upstream_release() -> Result<Upstream, String> {
    let client = reqwest::Client::builder()
        .user_agent(concat!("LazyTrader2/", env!("CARGO_PKG_VERSION")))
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())?;
    let response = client.get(LATEST).send().await.map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!("GitHub answered {}", response.status()));
    }
    let body = response.bytes().await.map_err(|e| e.to_string())?;
    let latest: Value = serde_json::from_slice(&body).map_err(|e| e.to_string())?;
    let text = |key: &str| latest.get(key).and_then(Value::as_str).unwrap_or_default().to_string();
    Ok(Upstream {
        version: text("version").trim_start_matches('v').to_string(),
        notes: text("notes"),
        date: text("pub_date"),
        base: env!("CARGO_PKG_VERSION").to_string(),
    })
}
