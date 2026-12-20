//! LazyTrader 2 (the local version): the newest LazyPoe2 its author has released, for the admin
//! (`settings.admin`) to know when to merge it in. Reads the author's public latest.json, the
//! file LazyPoe2's own update check reads; installs nothing. Also RePoE's game version, which the
//! mod data is built from, for the admin to know when the data needs rebuilding.

use serde::Serialize;
use serde_json::Value;
use tauri_plugin_http::reqwest;

const LATEST: &str = "https://github.com/andyanthoine/LazyPoe2/releases/latest/download/latest.json";
const REPOE_VERSION: &str = "https://repoe-fork.github.io/poe2/version.txt";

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

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent(crate::user_agent::get())
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())
}

/// RePoE's version.txt: the game version ("1.0.0.5.3"), or None when it doesn't look like one.
fn parse_game_version(text: &str) -> Option<String> {
    let v = text.trim();
    let parts: Vec<&str> = v.split('.').collect();
    (parts.len() > 1 && parts.iter().all(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_digit()))).then(|| v.to_string())
}

#[tauri::command]
pub async fn upstream_release() -> Result<Upstream, String> {
    let response = client()?.get(LATEST).send().await.map_err(|e| e.to_string())?;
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

/// The game version of RePoE's newest PoE2 export, which the mod data is built from
/// (scripts/build-mod-data.mjs): newer than the app's data → time to run scripts\julkaise-data.ps1.
/// For the admin's copy only, like `upstream_release`.
#[tauri::command]
pub async fn repoe_version() -> Result<String, String> {
    let response = client()?.get(REPOE_VERSION).send().await.map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!("RePoE answered {}", response.status()));
    }
    let text = response.text().await.map_err(|e| e.to_string())?;
    parse_game_version(&text).ok_or_else(|| "RePoE's version.txt isn't a version".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_game_version() {
        assert_eq!(parse_game_version("1.0.0.5.3\n"), Some("1.0.0.5.3".into()));
        assert_eq!(parse_game_version("<html>"), None);
        assert_eq!(parse_game_version(""), None);
        assert_eq!(parse_game_version("1.."), None);
        assert_eq!(parse_game_version("."), None);
    }
}
