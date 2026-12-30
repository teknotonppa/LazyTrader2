// LazyTrader 2, 30.12.2026: quality of a base (Exceptional Aegis Quarterstaff), a sceptre's Spirit and
// the damage ranges of its ally modifiers (Corruption Blow), as Exiled Exchange 2 searches them.
import { describe, expect, it } from "vitest";
import tradeData from "../data/trade-data.json";
import { modData, readItem } from "../mod-data";
import koSceptre from "./fixtures/ko/pairs/sanctified-sceptre.ko.txt?raw";
import ruSceptre from "./fixtures/ru/pairs/sanctified-sceptre.ru.txt?raw";
import enSceptre from "./fixtures/ru/pairs/sanctified-sceptre.en.txt?raw";
import zhSceptre from "./fixtures/zh-Hant/pairs/sanctified-sceptre.zh-Hant.txt?raw";
import zhDagger from "./fixtures/zh-Hant/live/issue-142.txt?raw";
import { startFromItem } from "./advanced-trade";
import { DEFAULT_TRADE_OPTIONS, looseningRank, presetPicks, tradeRows, tradeSearch, type TradeOptions } from "./trade";

const staff = ({ quality = 24, rarity = "Normal", name = "", base = "Exceptional Aegis Quarterstaff", after = "" } = {}) =>
  readItem(`Item Class: Quarterstaves
Rarity: ${rarity}
${name}${base}
--------
Quality: +${quality}% (augmented)
Physical Damage: 78-129 (augmented)
Critical Hit Chance: 10.00%
Attacks per Second: 1.30
--------
Requires: Level 79, 127 Dex, 50 Int
--------
Item Level: 81
--------
{ Implicit Modifier }
+12(12-18)% to Block chance
${after}`)!;
const filters = (item: ReturnType<typeof staff>, options: Partial<TradeOptions> = {}) => (tradeSearch(item, modData, options).query as any).query;

describe("quality of a crafting base", () => {
  it("above 20%: searched at first with its base, rarity and item level, and no DPS on top", () => {
    const q = filters(staff(), { minPercent: 80 });
    expect(q.type).toBe("Aegis Quarterstaff");
    expect(q.filters.type_filters.filters).toEqual({ rarity: { option: "normal" }, ilvl: { min: 81 }, quality: { min: 24 } });
    expect(q.filters.equipment_filters).toBeUndefined();
  });
  it("up to 20%: offered, not ticked", () => {
    const item = staff({ quality: 20 }), q = filters(item);
    expect(tradeRows(item, modData).rows.some((r) => r.key === "s-quality")).toBe(true);
    expect(q.filters.type_filters.filters.quality).toBeUndefined();
  });
  it("on a Rare or corrupted item: offered above 20% only, never ticked", () => {
    for (const item of [staff({ rarity: "Rare", name: "Grim Pole\n", base: "Aegis Quarterstaff" }), staff({ after: "--------\nCorrupted" })]) {
      expect(tradeRows(item, modData).rows.find((r) => r.key === "s-quality")).toMatchObject({ value: 24, usual: 20 });
      expect(filters(item).filters.type_filters.filters.quality).toBeUndefined();
    }
    expect(tradeRows(staff({ rarity: "Rare", name: "Grim Pole\n", base: "Aegis Quarterstaff", quality: 20 }), modData).rows.some((r) => r.key === "s-quality")).toBe(false);
  });
  it("not when the user wants nothing ticked, and never dropped by the loosening", () => {
    expect(filters(staff(), { startTicks: "none" }).filters.type_filters.filters.quality).toBeUndefined();
    expect(looseningRank(tradeRows(staff(), modData).rows.find((r) => r.key === "s-quality")!)).toBeUndefined();
  });
  it("goes to Advanced Trading once, as the site's own filter", () => {
    const start = startFromItem(staff(), modData);
    expect(start.hints["type_filters.quality"]).toBe(24);
    expect(start.sliders["type_filters.quality"]).toHaveLength(1);
    expect(start.search.stats[0]!.rows.some((r) => r.id === "quality")).toBe(false);
    expect(JSON.stringify(tradeData.filters)).toContain('"id":"quality"');
  });
});

const sceptre = readItem(`Item Class: Sceptres
Rarity: Rare
Corruption Blow
Omen Sceptre
--------
Spirit: 100
--------
Requires: Level 60, 12 Str, 25 Int
--------
Item Level: 81
--------
{ Prefix Modifier "Glinting" (Tier: 6) }
Allies in your Presence deal 5(4-6) to 10(8-11) added Attack Physical Damage
{ Prefix Modifier "Electrocuting" (Tier: 1) }
Allies in your Presence deal 1(1-4) to 66(60-71) added Attack Lightning Damage
{ Prefix Modifier "Icy" (Tier: 4) }
Allies in your Presence deal 13(11-13) to 21(18-21) added Attack Cold Damage
`)!;

describe("a sceptre", () => {
  const found = tradeRows(sceptre, modData);
  const row = (text: string) => found.rows.find((r) => r.label.includes(text))!;
  it("damage to allies: the average of the lowest and highest hit, its range too", () => {
    expect([row("Physical").value, row("Lightning").value, row("Cold").value]).toEqual([7.5, 33.5, 17]);
    expect(row("Lightning").range).toEqual([30.5, 37.5]);
    const picks = presetPicks(found, "similar", DEFAULT_TRADE_OPTIONS);
    expect(picks[row("Lightning").key]!.min).toBe(30);
  });
  it("its Spirit is searched at first", () => {
    expect(filters(sceptre).filters.equipment_filters.filters.spirit).toEqual({ min: 100 });
  });
  it("in every language with a copied sceptre; never read from a name", () => {
    expect([enSceptre, koSceptre, ruSceptre, zhSceptre].map((text) => readItem(text)!.spirit)).toEqual([100, 100, 100, 100]);
    expect(readItem(zhDagger)!.spirit).toBeUndefined();
  });
});
