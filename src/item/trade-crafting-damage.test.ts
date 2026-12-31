// LazyTrader 2, 31.12.2026: a Magic weapon or armour piece from maps is searched as a crafting base, by its
// modifiers instead of its DPS or defences. The modifiers those are made of were left out under tier 1.
import { describe, expect, it } from "vitest";
import { modData, readItem } from "../mod-data";
import { DEFAULT_TRADE_OPTIONS, presetPicks, profileFor, tradeRows, withProfile, type TradeOptions } from "./trade";

const quarterstaff = (prefix: string, damage = "Physical Damage: 143-296 (augmented)") => readItem(`Item Class: Quarterstaves
Rarity: Magic
Cruel Skullcrusher Quarterstaff of Nourishment
--------
${damage}
Critical Hit Chance: 10.00%
Attacks per Second: 1.25
--------
Requires: Level 75, 127 Dex, 50 Int
--------
Item Level: 79
--------
{ Implicit Modifier }
35(20-50)% chance to Daze on Hit (implicit)
--------
${prefix}
{ Suffix Modifier "of Nourishment" (Tier: 1) — Life, Attack }
Grants 5 Life per Enemy Hit
`)!;
const cruel = quarterstaff('{ Prefix Modifier "Cruel" (Tier: 3) — Damage, Physical, Attack }\n151(135-154)% increased Physical Damage');

function ticked(item: typeof cruel, options: Partial<TradeOptions> = {}, preset: "similar" | "base" = "similar") {
  const opts = withProfile({ ...DEFAULT_TRADE_OPTIONS, minPercent: 100, tierFloor: true, ...options }, profileFor(item));
  const found = tradeRows(item, modData, opts), picks = presetPicks(found, preset, opts);
  return found.rows.filter((r) => picks[r.key]!.checked).map((r) => [r.english ?? r.key, picks[r.key]!.min]);
}

describe("a crafting base's damage and defences", () => {
  it("searches a Magic weapon's increased Physical Damage under tier 1, from its tier's lowest roll", () => {
    expect(profileFor(cruel)).toBe("craft");
    expect(ticked(cruel)).toEqual([["#% increased physical damage", 135], ["grants # life per enemy hit", 5]]);
  });
  it("leaves out the smaller kind of damage", () => {
    const cold = quarterstaff('{ Prefix Modifier "Frosted" (Tier: 9) — Damage, Elemental, Cold, Attack }\nAdds 3(2-3) to 5(4-5) Cold Damage', "Physical Damage: 57-118\nCold Damage: 3-5 (augmented)");
    expect(ticked(cold).map(([key]) => key)).toEqual(["grants # life per enemy hit"]);
  });
  it("searches a Magic armour piece's increased defence as well", () => {
    const body = readItem(`Item Class: Body Armours
Rarity: Magic
Fortified Soldier Cuirass
--------
Armour: 900 (augmented)
--------
Requires: Level 65, 121 Str
--------
Item Level: 79
--------
{ Prefix Modifier "Fortified" (Tier: 4) — Defences }
70(68-79)% increased Armour
`)!;
    expect(ticked(body).map(([key]) => key)).toContain("#% increased armour");
  });
  it("Base only still ticks nothing; both totals and modifiers don't ask for the damage twice", () => {
    expect(ticked(cruel, {}, "base")).toEqual([]);
    const opts = { ...DEFAULT_TRADE_OPTIONS, totals: "both" as const };
    const found = tradeRows(cruel, modData, opts), picks = presetPicks(found, "similar", opts);
    expect(found.rows.filter((r) => r.group === "prefix" && picks[r.key]!.checked)).toEqual([]);
  });
});
