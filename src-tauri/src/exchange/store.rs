//! The scanner's local database: the hours fetched, their markets, the currencies' names.

use super::api::HourMarket;
use rusqlite::{params, Connection};
use std::collections::HashMap;
use std::path::Path;

/// How many hours back the database keeps (older ones are deleted when a newer hour is saved).
pub const KEEP_HOURS: u64 = 7 * 24;

/// Opens (and creates) the database.
pub fn open(path: &Path) -> rusqlite::Result<Connection> {
    let c = Connection::open(path)?;
    init(&c)?;
    Ok(c)
}

pub fn init(c: &Connection) -> rusqlite::Result<()> {
    c.execute_batch(
        "CREATE TABLE IF NOT EXISTS cx_hour (
             league TEXT NOT NULL, hour INTEGER NOT NULL, a TEXT NOT NULL, b TEXT NOT NULL,
             vol_a INTEGER NOT NULL, vol_b INTEGER NOT NULL,
             PRIMARY KEY (league, hour, a, b)) WITHOUT ROWID;
         CREATE TABLE IF NOT EXISTS cx_fetched (league TEXT NOT NULL, hour INTEGER NOT NULL, PRIMARY KEY (league, hour));
         CREATE TABLE IF NOT EXISTS currency_name (id TEXT PRIMARY KEY, name TEXT NOT NULL);",
    )
}

/// One hour's markets of a league (replacing any saved before), the hour marked fetched, and the
/// league's hours older than `KEEP_HOURS` before it forgotten (all in one transaction).
pub fn save_hour(c: &mut Connection, league: &str, hour: u64, markets: &[HourMarket]) -> rusqlite::Result<()> {
    let tx = c.transaction()?;
    tx.execute("DELETE FROM cx_hour WHERE league = ?1 AND hour = ?2", params![league, hour as i64])?;
    {
        let mut st = tx.prepare("INSERT OR REPLACE INTO cx_hour (league, hour, a, b, vol_a, vol_b) VALUES (?1, ?2, ?3, ?4, ?5, ?6)")?;
        for m in markets {
            st.execute(params![league, hour as i64, m.a, m.b, m.vol_a as i64, m.vol_b as i64])?;
        }
    }
    tx.execute("INSERT OR REPLACE INTO cx_fetched (league, hour) VALUES (?1, ?2)", params![league, hour as i64])?;
    let oldest = hour.saturating_sub(KEEP_HOURS * 3600) as i64;
    tx.execute("DELETE FROM cx_hour WHERE league = ?1 AND hour < ?2", params![league, oldest])?;
    tx.execute("DELETE FROM cx_fetched WHERE league = ?1 AND hour < ?2", params![league, oldest])?;
    tx.commit()
}

/// The hours of a league already fetched, from `from` on, oldest first.
pub fn fetched_hours(c: &Connection, league: &str, from: u64) -> rusqlite::Result<Vec<u64>> {
    let mut st = c.prepare("SELECT hour FROM cx_fetched WHERE league = ?1 AND hour >= ?2 ORDER BY hour")?;
    let rows = st.query_map(params![league, from as i64], |r| r.get::<_, i64>(0))?;
    rows.map(|r| r.map(|h| h as u64)).collect()
}

/// Whether a league has any market stored from `from` on.
pub fn has_rows(c: &Connection, league: &str, from: u64) -> rusqlite::Result<bool> {
    c.query_row("SELECT EXISTS(SELECT 1 FROM cx_hour WHERE league = ?1 AND hour >= ?2)", params![league, from as i64], |r| r.get(0))
}

/// Every market of a league from `from` on, with its hour.
pub fn rows_since(c: &Connection, league: &str, from: u64) -> rusqlite::Result<Vec<(u64, HourMarket)>> {
    let mut st = c.prepare("SELECT hour, a, b, vol_a, vol_b FROM cx_hour WHERE league = ?1 AND hour >= ?2 ORDER BY hour, a, b")?;
    let rows = st.query_map(params![league, from as i64], |r| {
        Ok((
            r.get::<_, i64>(0)? as u64,
            HourMarket { a: r.get(1)?, b: r.get(2)?, vol_a: r.get::<_, i64>(3)? as u64, vol_b: r.get::<_, i64>(4)? as u64 },
        ))
    })?;
    rows.collect()
}

pub fn names(c: &Connection) -> rusqlite::Result<HashMap<String, String>> {
    let mut st = c.prepare("SELECT id, name FROM currency_name")?;
    let rows = st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
    rows.collect()
}

/// Every pair's traded amounts over the last 24 hours of the league fetched last (the one with
/// the newest fetched hour; other leagues' prices are their own): (a, b) → (amount of a, amount of b).
pub fn pair_volumes(c: &Connection) -> rusqlite::Result<HashMap<(String, String), (u64, u64)>> {
    let mut st = c.prepare(
        "WITH latest AS (SELECT league, hour FROM cx_fetched ORDER BY hour DESC, league LIMIT 1)
         SELECT a, b, SUM(vol_a), SUM(vol_b) FROM cx_hour JOIN latest ON cx_hour.league = latest.league
         WHERE cx_hour.hour > latest.hour - 24 * 3600 GROUP BY a, b",
    )?;
    let rows = st.query_map([], |r| Ok(((r.get::<_, String>(0)?, r.get::<_, String>(1)?), (r.get::<_, i64>(2)? as u64, r.get::<_, i64>(3)? as u64))))?;
    rows.collect()
}

pub fn save_names(c: &mut Connection, names: &[(String, String)]) -> rusqlite::Result<()> {
    let tx = c.transaction()?;
    {
        let mut st = tx.prepare("INSERT OR REPLACE INTO currency_name (id, name) VALUES (?1, ?2)")?;
        for (id, name) in names {
            st.execute(params![id, name])?;
        }
    }
    tx.commit()
}

/// The currencies traded in a league that have no name yet.
pub fn ids_without_name(c: &Connection, league: &str) -> rusqlite::Result<Vec<String>> {
    let mut st = c.prepare(
        "SELECT a FROM cx_hour WHERE league = ?1 UNION SELECT b FROM cx_hour WHERE league = ?1
         EXCEPT SELECT id FROM currency_name ORDER BY 1",
    )?;
    let rows = st.query_map(params![league], |r| r.get::<_, String>(0))?;
    rows.collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn db() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        init(&c).unwrap();
        c
    }
    fn market(a: &str, b: &str) -> HourMarket {
        HourMarket { a: a.into(), b: b.into(), vol_a: 2, vol_b: 30 }
    }

    #[test]
    fn saves_an_hour_of_one_league() {
        let mut c = db();
        save_hour(&mut c, "L", 7200, &[market("x", "y")]).unwrap();
        assert_eq!(fetched_hours(&c, "L", 0).unwrap(), vec![7200]);
        assert!(fetched_hours(&c, "Other", 0).unwrap().is_empty());
        assert_eq!(fetched_hours(&c, "L", 10_800).unwrap(), Vec::<u64>::new());
        assert_eq!(rows_since(&c, "L", 0).unwrap(), vec![(7200, market("x", "y"))]);
    }

    #[test]
    fn knows_if_a_league_has_markets_in_the_window() {
        let mut c = db();
        assert!(!has_rows(&c, "L", 0).unwrap());
        save_hour(&mut c, "L", 7200, &[]).unwrap(); // fetched, but empty
        assert!(!has_rows(&c, "L", 0).unwrap());
        save_hour(&mut c, "L", 10_800, &[market("x", "y")]).unwrap();
        assert!(has_rows(&c, "L", 0).unwrap());
        assert!(has_rows(&c, "L", 10_800).unwrap());
        assert!(!has_rows(&c, "L", 14_400).unwrap());
        assert!(!has_rows(&c, "Other", 0).unwrap());
    }

    #[test]
    fn an_hour_saved_again_replaces_it() {
        let mut c = db();
        save_hour(&mut c, "L", 7200, &[market("x", "y")]).unwrap();
        save_hour(&mut c, "L", 7200, &[market("x", "z")]).unwrap();
        assert_eq!(rows_since(&c, "L", 0).unwrap(), vec![(7200, market("x", "z"))]);
    }

    #[test]
    fn forgets_hours_older_than_a_week() {
        let mut c = db();
        save_hour(&mut c, "L", 0, &[market("x", "y")]).unwrap();
        save_hour(&mut c, "Other", 0, &[market("x", "y")]).unwrap();
        let later = (KEEP_HOURS + 1) * 3600;
        save_hour(&mut c, "L", later, &[market("x", "y")]).unwrap();
        assert_eq!(fetched_hours(&c, "L", 0).unwrap(), vec![later]);
        assert_eq!(rows_since(&c, "L", 0).unwrap(), vec![(later, market("x", "y"))]);
        // Another league's hours are its own.
        assert_eq!(fetched_hours(&c, "Other", 0).unwrap(), vec![0]);
    }

    #[test]
    fn pair_volumes_are_the_newest_leagues_last_day() {
        let mut c = db();
        let h = 100 * 3600;
        let m = |vol_a: u64, vol_b: u64| HourMarket { a: "x".into(), b: "y".into(), vol_a, vol_b };
        // Another league, fetched up to an older hour: not counted.
        save_hour(&mut c, "Old", h - 3600, &[m(1000, 1000)]).unwrap();
        // The newest league: its hours of the last 24 counted, an older one not.
        save_hour(&mut c, "L", h - 24 * 3600, &[m(500, 500)]).unwrap();
        save_hour(&mut c, "L", h - 23 * 3600, &[m(2, 30)]).unwrap();
        save_hour(&mut c, "L", h, &[m(3, 40)]).unwrap();
        let v = pair_volumes(&c).unwrap();
        assert_eq!(v.get(&("x".to_string(), "y".to_string())), Some(&(5, 70)));
        assert_eq!(v.len(), 1);
        assert!(pair_volumes(&db()).unwrap().is_empty());
    }

    #[test]
    fn an_opened_database_waits_for_a_busy_writer() {
        // rusqlite's own default (5 s): the order book's read doesn't fail on the scanner's write.
        let path = std::env::temp_dir().join(format!("lt2-store-busy-{}.sqlite", std::process::id()));
        let c = open(&path).unwrap();
        let ms: i64 = c.pragma_query_value(None, "busy_timeout", |r| r.get(0)).unwrap();
        assert!(ms >= 2000, "busy timeout {ms} ms");
        drop(c);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn lists_the_currencies_without_a_name() {
        let mut c = db();
        save_hour(&mut c, "L", 7200, &[market("x", "y")]).unwrap();
        save_names(&mut c, &[("x".into(), "Ex".into())]).unwrap();
        assert_eq!(ids_without_name(&c, "L").unwrap(), vec!["y".to_string()]);
        assert_eq!(names(&c).unwrap().get("x").map(String::as_str), Some("Ex"));
    }
}
