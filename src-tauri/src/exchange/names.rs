//! Item names for the Currency Exchange API's metadata ids: from the game's data (names.json), else, for
//! an id newer than it, from the trade site's static data.

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use serde_json::Value;
use std::collections::HashMap;
use std::sync::LazyLock;

/// The game's own names by id, without "Metadata/Items/" (scripts/build-exchange-names.mjs).
static GAME: LazyLock<HashMap<String, String>> = LazyLock::new(|| serde_json::from_str(include_str!("names.json")).expect("names.json"));

/// An id's name in the game's data.
pub fn game_name(id: &str) -> Option<String> {
    GAME.get(id.strip_prefix("Metadata/Items/")?).cloned()
}

/// Names that matching can't find reliably (tiers sharing one picture).
const KNOWN: &[(&str, &str)] = &[
    ("Metadata/Items/Currency/CurrencyAddModToRare", "Exalted Orb"),
    ("Metadata/Items/Currency/CurrencyRerollRare", "Chaos Orb"),
    ("Metadata/Items/Currency/CurrencyModValues", "Divine Orb"),
];
const TIERS: [&str; 3] = ["lesser", "greater", "perfect"];

/// One entry of the trade site's static data: its name and picture path (and the picture's words,
/// split once).
#[derive(Debug, Clone, PartialEq)]
pub struct StaticEntry {
    pub text: String,
    pub art: String,
    pub words: Vec<String>,
}

impl StaticEntry {
    pub fn new(text: &str, art: &str) -> StaticEntry {
        StaticEntry { text: text.to_string(), art: art.to_string(), words: tokens(art) }
    }
}

/// The words of an id or a picture path's last part, lowercase, without "currency":
/// "CurrencyGreaterEssenceSpeed" → greater, essence, speed.
pub fn tokens(id: &str) -> Vec<String> {
    let last = id.rsplit('/').next().unwrap_or(id);
    let mut out = Vec::new();
    let mut cur = String::new();
    let mut prev: Option<char> = None;
    for ch in last.chars() {
        let boundary = prev.is_some_and(|p| (ch.is_uppercase() && !p.is_uppercase()) || (ch.is_ascii_digit() != p.is_ascii_digit()));
        if boundary && !cur.is_empty() {
            out.push(std::mem::take(&mut cur));
        }
        cur.push(ch);
        prev = Some(ch);
    }
    if !cur.is_empty() {
        out.push(cur);
    }
    out.into_iter().map(|t| t.to_lowercase()).filter(|t| t != "currency").collect()
}

/// The same word, or a spelling of it with a couple of letters more ("guarentee", "guarenteed";
/// not "light", "lightning").
fn same_word(a: &str, b: &str) -> bool {
    a == b || (a.len() >= 5 && b.len() >= 5 && a.len().abs_diff(b.len()) <= 2 && (a.starts_with(b) || b.starts_with(a)))
}

/// The same words, in any order.
fn same_words(id: &[String], art: &[String]) -> bool {
    if id.len() != art.len() {
        return false;
    }
    let mut used = vec![false; art.len()];
    id.iter().all(|w| match (0..art.len()).find(|&i| !used[i] && same_word(w, &art[i])) {
        Some(i) => {
            used[i] = true;
            true
        }
        None => false,
    })
}

/// Tiered currencies' ids end in the tier's number, their pictures don't (all tiers share the base
/// one): "CurrencyAddModToMagic3" is "Perfect Orb of Augmentation". Checked against the exchange's
/// prices (21.12.2026: each …3 worth far more than its …2, e.g. ≈ 47 and 0.55 Exalted).
const NUMBERED_TIERS: [(&str, &str); 2] = [("2", "greater"), ("3", "perfect")];

/// An id's item name: a known one, else the entry whose picture has the same words (of the
/// tier the id names, if several), else, for an id ending in a tier's number, the one entry of
/// that tier among those whose picture has the id's other words, else none.
pub fn name_for(id: &str, entries: &[StaticEntry]) -> Option<String> {
    if let Some((_, name)) = KNOWN.iter().find(|(k, _)| *k == id) {
        return Some(name.to_string());
    }
    let want = tokens(id);
    let hits: Vec<&StaticEntry> = entries.iter().filter(|e| same_words(&want, &e.words)).collect();
    let tier_of = |text: &str| TIERS.iter().copied().find(|t| text.to_lowercase().starts_with(&format!("{t} ")));
    let id_tier = TIERS.iter().copied().find(|t| want.iter().any(|w| w.as_str() == *t));
    if let Some(e) = hits.iter().find(|e| tier_of(&e.text) == id_tier).or(hits.first()) {
        return Some(e.text.clone());
    }
    let (number, rest) = want.split_last()?;
    let (_, tier) = NUMBERED_TIERS.iter().find(|(n, _)| n == number)?;
    let tiered: Vec<&StaticEntry> = entries.iter().filter(|e| same_words(rest, &e.words) && tier_of(&e.text) == Some(*tier)).collect();
    match tiered.as_slice() {
        [e] => Some(e.text.clone()),
        _ => None,
    }
}

/// The trade site's static data: each entry's name and picture path.
pub fn parse_static(body: &[u8]) -> Result<Vec<StaticEntry>, String> {
    let v: Value = serde_json::from_slice(body).map_err(|e| format!("trade static data: {e}"))?;
    let mut out = Vec::new();
    for group in v["result"].as_array().into_iter().flatten() {
        for e in group["entries"].as_array().into_iter().flatten() {
            let (Some(text), Some(image)) = (e["text"].as_str(), e["image"].as_str()) else { continue };
            if let Some(art) = art_of(image) {
                out.push(StaticEntry::new(text, &art));
            }
        }
    }
    Ok(out)
}

/// "/gen/image/<base64 JSON>/…": the JSON's third item's "f" (the picture's path).
fn art_of(image: &str) -> Option<String> {
    let part = image.split("/gen/image/").nth(1)?.split('/').next()?;
    let bytes = URL_SAFE_NO_PAD.decode(part.trim_end_matches('=')).ok()?;
    let v: Value = serde_json::from_slice(&bytes).ok()?;
    v.get(2)?.get("f")?.as_str().map(str::to_string)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(text: &str, art: &str) -> StaticEntry {
        StaticEntry::new(text, art)
    }

    #[test]
    fn the_game_data_names_what_pictures_cannot() {
        let name = |id: &str| game_name(&format!("Metadata/Items/{id}"));
        assert_eq!(name("SoulCores/SoulCoreMaxMana").as_deref(), Some("Soul Core of Zalatl"));
        assert_eq!(name("Currency/DistilledEmotion1").as_deref(), Some("Diluted Liquid Ire"));
        assert_eq!(name("Currency/CurrencyAddModToMagic3").as_deref(), Some("Perfect Orb of Augmentation"));
        assert_eq!(name("Currency/NotInTheGame"), None);
        assert_eq!(game_name("CurrencyAddModToMagic3"), None);
        // The names matching relies on are the game's.
        for (id, known) in KNOWN {
            assert_eq!(game_name(id).as_deref(), Some(*known));
        }
    }

    #[test]
    fn splits_ids_into_words() {
        assert_eq!(tokens("Metadata/Items/Currency/CurrencyGreaterEssenceSpeed"), vec!["greater", "essence", "speed"]);
        assert_eq!(tokens("OmenOnAbyssGuarenteeLichTypeMod3"), vec!["omen", "on", "abyss", "guarentee", "lich", "type", "mod", "3"]);
    }

    #[test]
    fn matches_spellings_of_a_word_but_not_other_words() {
        assert!(same_word("guarentee", "guarenteed"));
        assert!(same_word("speed", "speed"));
        assert!(!same_word("light", "lightning"));
        let entries = vec![entry("Lightning Orb", "2DItems/Currency/LightningOrb")];
        assert_eq!(name_for("Metadata/Items/Currency/CurrencyLightOrb", &entries), None);
    }

    #[test]
    fn finds_names_by_their_pictures() {
        let entries = vec![
            entry("Essence of Haste", "2DItems/Currency/Essence/SpeedEssence"),
            entry("Greater Essence of Haste", "2DItems/Currency/Essence/GreaterSpeedEssence"),
            entry("Omen of the Blackblooded", "2DItems/Currency/Omens/OmenOnAbyssGuarenteedLichTypeMod3"),
        ];
        assert_eq!(name_for("Metadata/Items/Currency/CurrencyGreaterEssenceSpeed", &entries).as_deref(), Some("Greater Essence of Haste"));
        assert_eq!(name_for("Metadata/Items/Currency/CurrencyEssenceSpeed", &entries).as_deref(), Some("Essence of Haste"));
        assert_eq!(name_for("Metadata/Items/Currency/OmenOnAbyssGuarenteeLichTypeMod3", &entries).as_deref(), Some("Omen of the Blackblooded"));
        assert_eq!(name_for("Metadata/Items/Currency/CurrencyRerollRare", &entries).as_deref(), Some("Chaos Orb"));
        assert_eq!(name_for("Metadata/Items/Currency/SomethingElse", &entries), None);
    }

    #[test]
    fn prefers_the_tier_the_id_names() {
        let shared = "2DItems/Currency/CurrencyAddModToMagic";
        let entries = vec![entry("Greater Orb of Augmentation", shared), entry("Orb of Augmentation", shared)];
        assert_eq!(name_for("Metadata/Items/Currency/CurrencyAddModToMagic", &entries).as_deref(), Some("Orb of Augmentation"));
    }

    #[test]
    fn a_tier_numbered_id_is_the_tier_sharing_its_picture() {
        // As the trade site lists them (21.12.2026): the three tiers share one picture. The ids'
        // 2 and 3 are Greater and Perfect (the exchange's prices: …Magic3 ≈ 47 Exalted, …Magic2 ≈ 0.55).
        let shared = "2DItems/Currency/CurrencyAddModToMagic";
        let entries = vec![
            entry("Orb of Augmentation", shared),
            entry("Greater Orb of Augmentation", shared),
            entry("Perfect Orb of Augmentation", shared),
            entry("Exalted Orb", "2DItems/Currency/CurrencyAddModToRare"),
            entry("Perfect Exalted Orb", "2DItems/Currency/CurrencyAddModToRare"),
        ];
        let name = |id: &str| name_for(&format!("Metadata/Items/Currency/{id}"), &entries);
        assert_eq!(name("CurrencyAddModToMagic2").as_deref(), Some("Greater Orb of Augmentation"));
        assert_eq!(name("CurrencyAddModToMagic3").as_deref(), Some("Perfect Orb of Augmentation"));
        assert_eq!(name("CurrencyAddModToRare3").as_deref(), Some("Perfect Exalted Orb"));
        // A tier the site doesn't list, or no tier number: no name.
        assert_eq!(name("CurrencyAddModToRare2"), None);
        assert_eq!(name("CurrencyAddModToMagic4"), None);
        assert_eq!(name("CurrencyAddModToMagic1"), None);
    }

    #[test]
    fn reads_the_picture_path_of_static_data() {
        let picture = URL_SAFE_NO_PAD.encode(r#"[25,14,{"f":"2DItems/Currency/Essence/GreaterSpeedEssence","scale":1}]"#);
        let body = format!(r#"{{"result":[{{"id":"Essences","entries":[{{"id":"x","text":"Greater Essence of Haste","image":"/gen/image/{picture}/a1/GreaterSpeedEssence.png"}},{{"id":"y","text":"No picture"}}]}}]}}"#);
        assert_eq!(parse_static(body.as_bytes()).unwrap(), vec![entry("Greater Essence of Haste", "2DItems/Currency/Essence/GreaterSpeedEssence")]);
    }
}
