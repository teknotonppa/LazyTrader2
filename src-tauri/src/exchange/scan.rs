//! The scanner's list: currencies whose price differs between the Exalted, Chaos and Divine
//! markets, hour after hour, with a confidence. Pure arithmetic on the stored hours.

use super::api::HourMarket;
use serde::Serialize;
use std::collections::{BTreeMap, HashMap};

pub const EX: &str = "Metadata/Items/Currency/CurrencyAddModToRare";
pub const CH: &str = "Metadata/Items/Currency/CurrencyRerollRare";
pub const DIV: &str = "Metadata/Items/Currency/CurrencyModValues";

/// The three markets currencies are compared in.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Base {
    Exalted,
    Chaos,
    Divine,
}

impl Base {
    fn of(id: &str) -> Option<Base> {
        match id {
            EX => Some(Base::Exalted),
            CH => Some(Base::Chaos),
            DIV => Some(Base::Divine),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Confidence {
    Low,
    Medium,
    High,
}

/// One currency's best flip between two markets.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Candidate {
    pub id: String,
    /// Bought in this market (the cheaper one), at this median price in its currency and in Exalted.
    pub buy_in: Base,
    pub buy_price: f64,
    pub buy_price_ex: f64,
    /// Sold in this market (the dearer one).
    pub sell_in: Base,
    pub sell_price: f64,
    pub sell_price_ex: f64,
    /// The same market's price in the latest common hour, in its currency.
    pub sell_price_last: f64,
    /// sell / buy − 1, in Exalted.
    pub gap: f64,
    /// Hours the gap was over `hold_gap`, of the hours both markets traded.
    pub held: usize,
    pub hours: usize,
    /// Median units traded an hour in each market.
    pub buy_units_per_hour: f64,
    pub sell_units_per_hour: f64,
    /// The gap of each common hour, oldest first.
    pub gaps: Vec<f64>,
    pub confidence: Confidence,
    #[serde(skip)]
    pub score: f64,
}

pub struct Rules {
    pub min_hours: usize,
    pub min_gap: f64,
    pub max_gap: f64,
    pub hold_gap: f64,
    pub min_held_share: f64,
    pub min_units: f64,
    pub min_value_ex: f64,
    /// High confidence: the gap held in at least this share of the hours, worth this much Exalted an hour.
    pub high_held_share: f64,
    pub high_value_ex: f64,
    /// Medium confidence: worth at least this much Exalted an hour.
    pub medium_value_ex: f64,
    /// The ranking's score is gap × value, each capped here.
    pub score_gap_cap: f64,
    pub score_value_cap: f64,
}

pub const RULES: Rules = Rules {
    min_hours: 4,
    min_gap: 0.25,
    max_gap: 4.0,
    hold_gap: 0.15,
    min_held_share: 0.6,
    min_units: 10.0,
    min_value_ex: 60.0,
    high_held_share: 0.8,
    high_value_ex: 500.0,
    medium_value_ex: 100.0,
    score_gap_cap: 1.5,
    score_value_cap: 3000.0,
};

struct Point {
    price: f64,
    price_ex: f64,
    units: f64,
}

fn median(mut v: Vec<f64>) -> f64 {
    v.sort_by(|a, b| a.total_cmp(b));
    let n = v.len();
    match n {
        0 => f64::NAN,
        _ if n % 2 == 1 => v[n / 2],
        _ => (v[n / 2 - 1] + v[n / 2]) / 2.0,
    }
}

/// Both orders of a market: (currency, its volume, the other, its volume).
fn sides(m: &HourMarket) -> [(&str, u64, &str, u64); 2] {
    [(m.a.as_str(), m.vol_a, m.b.as_str(), m.vol_b), (m.b.as_str(), m.vol_b, m.a.as_str(), m.vol_a)]
}

/// Every pair of markets of every currency that passes the rules, in id order.
fn pairs(rows: &[(u64, HourMarket)], rules: &Rules) -> Vec<Candidate> {
    // Each hour's Chaos and Divine rates in Exalted.
    let mut rate: HashMap<(u64, Base), f64> = HashMap::new();
    for (hour, m) in rows {
        for (x, vx, y, vy) in sides(m) {
            if let (Some(base), true) = (Base::of(x), y == EX) && base != Base::Exalted {
                rate.insert((*hour, base), vy as f64 / vx as f64);
            }
        }
    }
    // Every other currency's price in each market, by hour.
    let mut series: BTreeMap<String, BTreeMap<Base, BTreeMap<u64, Point>>> = BTreeMap::new();
    for (hour, m) in rows {
        for (x, vx, y, vy) in sides(m) {
            let (Some(base), None) = (Base::of(y), Base::of(x)) else { continue };
            let r = if base == Base::Exalted { 1.0 } else if let Some(r) = rate.get(&(*hour, base)) { *r } else { continue };
            let price = vy as f64 / vx as f64;
            series.entry(x.to_string()).or_default().entry(base).or_default().insert(*hour, Point { price, price_ex: price * r, units: vx as f64 });
        }
    }
    let mut out = Vec::new();
    for (id, by) in &series {
        for (&lo, lo_s) in by {
            for (&hi, hi_s) in by {
                if lo == hi || lo_s.len() < rules.min_hours || hi_s.len() < rules.min_hours {
                    continue;
                }
                // Only the hours both markets traded: the medians, the units and `held` all cover the same hours.
                let common: Vec<u64> = lo_s.keys().filter(|h| hi_s.contains_key(h)).copied().collect();
                if common.len() < rules.min_hours {
                    continue;
                }
                let over = |s: &BTreeMap<u64, Point>, f: fn(&Point) -> f64| median(common.iter().map(|h| f(&s[h])).collect());
                let plo = over(lo_s, |p| p.price_ex);
                let phi = over(hi_s, |p| p.price_ex);
                if phi.partial_cmp(&plo) != Some(std::cmp::Ordering::Greater) {
                    continue;
                }
                let gap = phi / plo - 1.0;
                if gap < rules.min_gap || gap > rules.max_gap {
                    continue;
                }
                let held = common.iter().filter(|h| hi_s[h].price_ex > lo_s[h].price_ex * (1.0 + rules.hold_gap)).count();
                let held_share = held as f64 / common.len() as f64;
                let buy_units = over(lo_s, |p| p.units);
                let sell_units = over(hi_s, |p| p.units);
                let value = buy_units.min(sell_units) * plo;
                if held_share < rules.min_held_share || buy_units.min(sell_units) < rules.min_units || value < rules.min_value_ex {
                    continue;
                }
                // Each market by its own numbers: a whole market priced differently is not a fault in its data.
                let confidence = if held_share >= rules.high_held_share && value >= rules.high_value_ex {
                    Confidence::High
                } else if value >= rules.medium_value_ex {
                    Confidence::Medium
                } else {
                    Confidence::Low
                };
                out.push(Candidate {
                    id: id.clone(),
                    buy_in: lo,
                    buy_price: over(lo_s, |p| p.price),
                    buy_price_ex: plo,
                    sell_in: hi,
                    sell_price: over(hi_s, |p| p.price),
                    sell_price_ex: phi,
                    sell_price_last: common.last().map_or(0.0, |h| hi_s[h].price),
                    gap,
                    held,
                    hours: common.len(),
                    buy_units_per_hour: buy_units,
                    sell_units_per_hour: sell_units,
                    gaps: common.iter().map(|h| hi_s[h].price_ex / lo_s[h].price_ex - 1.0).collect(),
                    confidence,
                    score: gap.min(rules.score_gap_cap) * value.min(rules.score_value_cap),
                });
            }
        }
    }
    out
}

/// What is bought with Exalted: every market each currency then sells in, for a budget's plan (flip-plan.ts).
pub fn from_exalted(rows: &[(u64, HourMarket)], rules: &Rules) -> Vec<Candidate> {
    pairs(rows, rules).into_iter().filter(|c| c.buy_in == Base::Exalted).collect()
}

/// Each currency's best pair of markets, best first.
pub fn candidates(rows: &[(u64, HourMarket)], rules: &Rules) -> Vec<Candidate> {
    let mut best: BTreeMap<String, Candidate> = BTreeMap::new();
    for c in pairs(rows, rules) {
        if best.get(&c.id).is_none_or(|b| (c.confidence, c.score) > (b.confidence, b.score)) {
            best.insert(c.id.clone(), c);
        }
    }
    let mut out: Vec<Candidate> = best.into_values().collect();
    out.sort_by(|a, b| b.confidence.cmp(&a.confidence).then(b.score.total_cmp(&a.score)));
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    const ITEM_A: &str = "Metadata/Items/Currency/ItemA";
    const ITEM_B: &str = "Metadata/Items/Currency/ItemB";
    const AUG: &str = "Metadata/Items/Currency/CurrencyAddModToMagic";
    const ART: &str = "Metadata/Items/Currency/CurrencyAddEquipmentSocket";

    fn m(a: &str, vol_a: u64, b: &str, vol_b: u64) -> HourMarket {
        HourMarket { a: a.into(), b: b.into(), vol_a, vol_b }
    }

    /// Six hours: Chaos 15.5 ex, Divine 300 ex.
    fn hours() -> Vec<(u64, HourMarket)> {
        let mut rows = Vec::new();
        for h in 0..6u64 {
            let hour = h * 3600;
            for market in [
                m(CH, 100, EX, 1550),
                m(DIV, 10, EX, 3000),
                // Item A: 9 ex, 0.95 chaos ≈ 14.7 ex.
                m(ITEM_A, 500, EX, 4500),
                m(ITEM_A, 300, CH, 285),
                // Item B: 7.4 ex, 1.09 chaos ≈ 16.9 ex.
                m(ITEM_B, 1100, EX, 8140),
                m(ITEM_B, 950, CH, 1035),
                // The same price in Chaos (the Chaos market isn't distorted).
                m("n1", 1000, EX, 2000),
                m("n1", 1000, CH, 130),
                m("n2", 1000, EX, 3000),
                m("n2", 1000, CH, 200),
                m("n3", 1000, EX, 5000),
                m("n3", 1000, CH, 320),
                // Everything about 2× dearer in Divine (a distorted market).
                m(AUG, 40000, EX, 9600),
                m(AUG, 30000, DIV, 48),
                m(ART, 12000, EX, 13680),
                m(ART, 2700, DIV, 30),
                m("n1", 1000, DIV, 13),
            ] {
                rows.push((hour, market));
            }
        }
        rows
    }

    #[test]
    fn finds_lasting_gaps() {
        let list = candidates(&hours(), &RULES);
        let b = list.iter().find(|c| c.id == ITEM_B).expect("item B's gap is listed");
        assert_eq!((b.buy_in, b.sell_in, b.confidence), (Base::Exalted, Base::Chaos, Confidence::High));
        assert!((b.buy_price - 7.4).abs() < 0.01 && (b.sell_price - 1.089).abs() < 0.01);
        assert!((b.sell_price_ex - 16.89).abs() < 0.05);
        assert_eq!((b.held, b.hours), (6, 6));
        let a = list.iter().find(|c| c.id == ITEM_A).expect("item A's gap is listed");
        assert_eq!(a.confidence, Confidence::High);
    }

    #[test]
    fn lists_every_market_a_currency_bought_with_exalted_sells_in() {
        // Item B also sells in Divine, dearer than in Chaos.
        let mut rows = hours();
        rows.extend((0..6u64).map(|h| (h * 3600, m(ITEM_B, 900, DIV, 54))));
        // The Divine gap closes in the last hour: 0.03 Divine = 9 ex.
        rows.retain(|(h, x)| !(*h == 5 * 3600 && x.a == ITEM_B && x.b == DIV));
        rows.push((5 * 3600, m(ITEM_B, 900, DIV, 27)));
        let flips = from_exalted(&rows, &RULES);
        assert!(flips.iter().all(|c| c.buy_in == Base::Exalted));
        let b: Vec<_> = flips.iter().filter(|c| c.id == ITEM_B).collect();
        assert_eq!(b.iter().map(|c| c.sell_in).collect::<Vec<_>>(), vec![Base::Chaos, Base::Divine]);
        assert_eq!(b[1].gaps.len(), 6);
        // The usual price, and the last hour's.
        assert!((b[1].sell_price - 0.06).abs() < 1e-9 && (b[1].sell_price_last - 0.03).abs() < 1e-9);
        assert!((b[1].gaps[0] - (18.0 / 7.4 - 1.0)).abs() < 1e-9 && (b[1].gaps[5] - (9.0 / 7.4 - 1.0)).abs() < 1e-9);
        // The scanner's own list still has each currency once.
        assert_eq!(candidates(&rows, &RULES).iter().filter(|c| c.id == ITEM_B).count(), 1);
    }

    #[test]
    fn judges_each_market_by_its_own_numbers() {
        // A whole market priced differently is judged like any other: by its own hours and volumes.
        let list = candidates(&hours(), &RULES);
        let aug = list.iter().find(|c| c.id == AUG).expect("the augmentation gap is listed");
        assert_eq!((aug.sell_in, aug.confidence), (Base::Divine, Confidence::High));
    }

    #[test]
    fn compares_the_markets_over_the_hours_both_traded() {
        // X: 10 ex in Exalted for hours 0–3 and 20 ex for 4–5; in Chaos (10 ex each) 24 ex in hours 4–5 only.
        // Over all hours the medians differ (10 vs 24), over the common hours 4–5 the gap is 20 %, under the minimum.
        let mut rows = Vec::new();
        for h in 0..6u64 {
            let hour = h * 3600;
            rows.push((hour, m(CH, 100, EX, 1000)));
            rows.push((hour, m("x", 1000, EX, if h < 4 { 10_000 } else { 20_000 })));
            if h >= 4 {
                rows.push((hour, m("x", 1000, CH, 2400)));
            }
        }
        let rules = Rules { min_hours: 2, ..RULES };
        assert!(candidates(&rows, &rules).is_empty());
    }

    #[test]
    fn leaves_out_small_gaps_and_short_histories() {
        let list = candidates(&hours(), &RULES);
        assert!(list.iter().all(|c| c.id != "n2" && c.id != "n3"));
        let few: Vec<_> = hours().into_iter().filter(|(h, _)| *h < 3 * 3600).collect();
        assert!(candidates(&few, &RULES).is_empty());
    }
}
