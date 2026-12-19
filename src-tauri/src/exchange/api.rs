//! One hourly digest of GGG's Currency Exchange API, kept to one league.

use serde::Deserialize;
use serde_json::Value;

/// The PoE2 realm's digests; the hour (unix time, truncated) is appended.
pub const BASE: &str = "https://web.poecdn.com/api/currency-exchange/poe2";

/// One market (pair of currencies) in one hour: how much of each side changed hands.
#[derive(Debug, Clone, PartialEq)]
pub struct HourMarket {
    pub a: String,
    pub b: String,
    pub vol_a: u64,
    pub vol_b: u64,
}

pub struct Digest {
    /// The next hour to ask for; the same hour (or earlier) when the asked one isn't out yet.
    pub next_change_id: u64,
    pub markets: Vec<HourMarket>,
    /// Whether any market of the league was in the digest, traded or not (false: a wrong league name).
    pub league_found: bool,
}

#[derive(Deserialize)]
struct RawDigest {
    next_change_id: u64,
    markets: Vec<Value>,
}

/// One market of the league that traded both ways; none if it is malformed or a side is empty.
fn read_market(m: &Value) -> Option<HourMarket> {
    let pair = m.get("market_pair")?.as_array()?;
    let [a, b] = pair.as_slice() else { return None };
    let (a, b) = (a.as_str()?.to_string(), b.as_str()?.to_string());
    let traded = m.get("volume_traded")?;
    let (vol_a, vol_b) = (traded.get(&a)?.as_u64()?, traded.get(&b)?.as_u64()?);
    (vol_a > 0 && vol_b > 0).then_some(HourMarket { a, b, vol_a, vol_b })
}

/// The digest's markets of one league that traded both ways (other leagues, empty sides and
/// malformed markets left out; one bad market doesn't fail the hour).
pub fn parse_digest(body: &[u8], league: &str) -> Result<Digest, String> {
    let raw: RawDigest = serde_json::from_slice(body).map_err(|e| format!("Currency Exchange API: {e}"))?;
    let of_league = |m: &&Value| m.get("league").and_then(Value::as_str) == Some(league);
    let league_found = raw.markets.iter().any(|m| of_league(&m));
    let markets = raw.markets.iter().filter(of_league).filter_map(read_market).collect();
    Ok(Digest { next_change_id: raw.next_change_id, markets, league_found })
}

#[cfg(test)]
mod tests {
    use super::*;

    const BODY: &str = r#"{"next_change_id": 7200, "markets": [
        {"league": "L", "market_id": "x|y", "market_pair": ["x", "y"],
         "volume_traded": {"x": 3, "y": 45}, "lowest_ratio": {"x": 1, "y": 17}},
        {"league": "Other", "market_id": "x|y", "market_pair": ["x", "y"], "volume_traded": {"x": 1, "y": 1}},
        {"league": "L", "market_id": "x|z", "market_pair": ["x", "z"], "volume_traded": {"x": 0, "z": 5}}
    ]}"#;

    #[test]
    fn keeps_the_league_and_traded_markets() {
        let d = parse_digest(BODY.as_bytes(), "L").unwrap();
        assert_eq!(d.next_change_id, 7200);
        assert_eq!(d.markets, vec![HourMarket { a: "x".into(), b: "y".into(), vol_a: 3, vol_b: 45 }]);
    }

    #[test]
    fn skips_a_malformed_market_and_knows_if_the_league_was_there() {
        let body = r#"{"next_change_id": 7200, "markets": [
            {"league": "L", "market_pair": ["x", "y"], "volume_traded": {"x": 3, "y": 45}},
            {"league": "L", "market_pair": ["x", "z"], "volume_traded": {"x": 1.5, "z": 4}},
            {"league": "L", "market_pair": null, "volume_traded": {"x": 1, "z": 4}},
            {"league": "L", "market_pair": ["x", "w"], "volume_traded": {"x": -2, "w": 4}},
            {"league": "L", "market_pair": ["x", "v"]},
            {"league": "L", "market_pair": ["x"], "volume_traded": {"x": 1}}
        ]}"#;
        let d = parse_digest(body.as_bytes(), "L").unwrap();
        assert_eq!(d.markets, vec![HourMarket { a: "x".into(), b: "y".into(), vol_a: 3, vol_b: 45 }]);
        assert!(d.league_found);
        assert!(!parse_digest(body.as_bytes(), "Nope").unwrap().league_found);
        // A market of the league that didn't trade still shows the league is in the digest.
        assert!(parse_digest(BODY.as_bytes(), "Other").unwrap().league_found);
    }

    #[test]
    fn says_what_is_wrong_with_a_bad_body() {
        assert!(parse_digest(b"not json", "L").is_err());
        assert!(parse_digest(br#"{"markets": []}"#, "L").is_err());
        assert!(parse_digest(br#"{"next_change_id": 1, "markets": 5}"#, "L").is_err());
    }
}
