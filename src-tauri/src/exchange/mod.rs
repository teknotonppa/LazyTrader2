//! LazyTrader 2: the Currency Exchange flip scanner, phase 1 (docs/lazytrader/). GGG's public
//! Currency Exchange API (hourly digests) into a local SQLite database, and the currencies whose
//! price differs between the Exalted, Chaos and Divine markets. Phase 1 reads nothing from the game.
//! Phase 2 (`book`, `book_capture`): the order book read from the screen on a key press (admin).

pub mod api;
pub mod names;
pub mod scan;
pub mod store;
pub mod book;
pub mod book_capture;

use serde::Serialize;
use std::path::PathBuf;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};
use tauri_plugin_http::reqwest;

const STATIC_DATA: &str = "https://www.pathofexile.com/api/trade2/data/static";

fn db_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("exchange.sqlite"))
}

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent(crate::user_agent::get())
        .timeout(Duration::from_secs(60))
        .build()
        .map_err(|e| e.to_string())
}

/// The start of the current hour (unix time): its digest isn't out yet.
fn this_hour() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0) / 3600 * 3600
}

async fn get(client: &reqwest::Client, url: &str) -> Result<Vec<u8>, String> {
    let response = client.get(url).send().await.map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!("{url} answered {}", response.status()));
    }
    Ok(response.bytes().await.map_err(|e| e.to_string())?.to_vec())
}

/// One hour's digest. GGG answers an hour that isn't out yet with a 404 whose body is still a
/// digest (`next_change_id` the same hour, no markets), so a 404 is read like a 200; any other
/// failing status is an error.
async fn get_digest(client: &reqwest::Client, hour: u64, league: &str) -> Result<api::Digest, String> {
    let url = format!("{}/{hour}", api::BASE);
    let response = client.get(&url).send().await.map_err(|e| e.to_string())?;
    let status = response.status();
    if !status.is_success() && status != reqwest::StatusCode::NOT_FOUND {
        return Err(format!("{url} answered {status}"));
    }
    let body = response.bytes().await.map_err(|e| e.to_string())?;
    api::parse_digest(&body, league).map_err(|e| if status.is_success() { e } else { format!("{url} answered {status}") })
}

/// The first hour of the `hours` ending with `latest` (the newest hour stored).
fn window_start(latest: u64, hours: u32) -> u64 {
    (latest + 3600).saturating_sub(u64::from(hours) * 3600)
}

fn err(e: rusqlite::Error) -> String {
    format!("exchange database: {e}")
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncSummary {
    /// Hours fetched now.
    pub fetched: usize,
    /// The newest hour stored (its start, unix time).
    pub latest_hour: Option<u64>,
}

/// Names the league's currencies that have no name yet, from the game's data in the app; only ids
/// newer than it take a request (the trade site's static data). Only names found are stored: an id
/// not matched now is tried again at the next sync, so a later version names it.
async fn name_new(client: &reqwest::Client, path: &std::path::Path, league: &str) -> Result<(), String> {
    let mut c = store::open(path).map_err(err)?;
    let (mut found, mut missing) = (Vec::new(), Vec::new());
    for id in store::ids_without_name(&c, league).map_err(err)? {
        match names::game_name(&id) {
            Some(name) => found.push((id, name)),
            None => missing.push(id),
        }
    }
    store::save_names(&mut c, &found).map_err(err)?;
    drop(c);
    if missing.is_empty() {
        return Ok(());
    }
    let body = get(client, STATIC_DATA).await?;
    let names_path = path.to_path_buf();
    tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
        let entries = names::parse_static(&body)?;
        let found: Vec<(String, String)> = missing.iter().filter_map(|id| names::name_for(id, &entries).map(|n| (id.clone(), n))).collect();
        store::save_names(&mut store::open(&names_path).map_err(err)?, &found).map_err(err)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Fetches a league's missing hours of the last `hours` (72 at most) and names new currencies.
#[tauri::command]
pub async fn exchange_sync(app: AppHandle, league: String, hours: u32) -> Result<SyncSummary, String> {
    let path = db_path(&app)?;
    let now = this_hour();
    let from = now.saturating_sub(u64::from(hours.min(72)) * 3600);
    let done = store::fetched_hours(&store::open(&path).map_err(err)?, &league, from).map_err(err)?;
    let client = client()?;
    let mut fetched = 0;
    let mut hour = from;
    while hour < now {
        if !done.contains(&hour) {
            if fetched > 0 {
                tokio::time::sleep(Duration::from_millis(500)).await; // between requests, not after the last
            }
            let digest = get_digest(&client, hour, &league).await?;
            if digest.next_change_id <= hour {
                break; // not out yet
            }
            // An hour without the league (before a new league opened, a gap in GGG's data) is
            // stored empty and the sync goes on; only a league with nothing at all is an error.
            if !digest.league_found {
                crate::debug::line(format!("[exchange] {hour}: no markets of {league}"));
            }
            store::save_hour(&mut store::open(&path).map_err(err)?, &league, hour, &digest.markets).map_err(err)?;
            fetched += 1;
        }
        hour += 3600;
    }
    // Hours fetched in the window and none of them has the league: a wrong league name.
    {
        let c = store::open(&path).map_err(err)?;
        if !store::fetched_hours(&c, &league, from).map_err(err)?.is_empty() && !store::has_rows(&c, &league, from).map_err(err)? {
            return Err(format!("No Currency Exchange trades for the league \"{league}\" (check the league in Options → Prices)."));
        }
    }
    // Naming is best effort: the list shows an id's last part for what stays unnamed.
    if let Err(e) = name_new(&client, &path, &league).await {
        crate::debug::line(format!("[exchange] naming failed: {e}"));
    }
    let latest_hour = store::fetched_hours(&store::open(&path).map_err(err)?, &league, from).map_err(err)?.last().copied();
    Ok(SyncSummary { fetched, latest_hour })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CandidateView {
    #[serde(flatten)]
    pub candidate: scan::Candidate,
    pub name: String,
}

/// A list over a league's last `hours` stored hours, with the currencies' names.
async fn listed(app: &AppHandle, league: String, hours: u32, scan: fn(&[(u64, api::HourMarket)], &scan::Rules) -> Vec<scan::Candidate>) -> Result<Vec<CandidateView>, String> {
    let path = db_path(app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let c = store::open(&path).map_err(err)?;
        // The window counts back from the newest hour stored, so it holds the same hours however
        // long ago the last sync was.
        let Some(latest) = store::fetched_hours(&c, &league, 0).map_err(err)?.last().copied() else { return Ok(Vec::new()) };
        let rows = store::rows_since(&c, &league, window_start(latest, hours)).map_err(err)?;
        let names = store::names(&c).map_err(err)?;
        Ok(scan(&rows, &scan::RULES)
            .into_iter()
            .map(|candidate| {
                let name = names.get(&candidate.id).cloned().unwrap_or_else(|| candidate.id.rsplit('/').next().unwrap_or(&candidate.id).to_string());
                CandidateView { candidate, name }
            })
            .collect())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// The scanner's list, best first.
#[tauri::command]
pub async fn exchange_candidates(app: AppHandle, league: String, hours: u32) -> Result<Vec<CandidateView>, String> {
    listed(&app, league, hours, scan::candidates).await
}

/// What is bought with Exalted, for a budget's plan (src/flip-plan.ts).
#[tauri::command]
pub async fn exchange_flips(app: AppHandle, league: String, hours: u32) -> Result<Vec<CandidateView>, String> {
    listed(&app, league, hours, scan::from_exalted).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_window_ends_with_the_newest_stored_hour() {
        // The 3 hours ending with hour 10 (10:00–10:59): 8, 9, 10.
        assert_eq!(window_start(10 * 3600, 3), 8 * 3600);
        assert_eq!(window_start(10 * 3600, 1), 10 * 3600);
        assert_eq!(window_start(3600, 72), 0);
    }

    /// Names a database's unnamed currencies the way the scanner's Refresh does (the trade site's
    /// static data, the app's own client). Point LAZYTRADER_DB at a COPY of exchange.sqlite; with
    /// STATIC_DUMP the static data is also saved there. Run:
    /// `cargo test --manifest-path src-tauri/Cargo.toml name_a_database_copy -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn name_a_database_copy() {
        let path = PathBuf::from(std::env::var("LAZYTRADER_DB").expect("LAZYTRADER_DB: a copy of exchange.sqlite"));
        let c = store::open(&path).unwrap();
        let league: String = c.query_row("SELECT league FROM cx_fetched ORDER BY hour DESC LIMIT 1", [], |r| r.get(0)).unwrap();
        let before = store::ids_without_name(&c, &league).unwrap();
        tauri::async_runtime::block_on(async {
            let client = client().unwrap();
            if let Ok(dump) = std::env::var("STATIC_DUMP") {
                std::fs::write(dump, get(&client, STATIC_DATA).await.unwrap()).unwrap();
            }
            name_new(&client, &path, &league).await.unwrap();
        });
        let after = store::ids_without_name(&c, &league).unwrap();
        let names = store::names(&c).unwrap();
        println!("{league}: {} unnamed before, {} after", before.len(), after.len());
        for id in before.iter().filter(|id| !after.contains(id)) {
            println!("named {id} = {}", names[id]);
        }
        for id in &after {
            println!("still unnamed {id}");
        }
    }
}
