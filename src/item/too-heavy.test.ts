// The trade site refuses searches with too many filters (visitors: about two modifiers since 30 December
// 2026): a total and its only modifier, from the same value, are one condition, sent once.
import { describe, expect, it } from "vitest";
import uniqueRing from "./fixtures/unique-ring.txt?raw";
import { modData, readItem } from "../mod-data";
import { startFromPriceCheck } from "./advanced-trade";
import { impliedTotals, presetPicks, startOptions, tradeQuery, tradeRows, type Picks } from "./trade";

const TOTAL = "t-pseudo.pseudo_total_chaos_resistance";
const CHAOS = "pseudo.pseudo_total_chaos_resistance";

function check(text: string, change: (picks: Picks) => void = () => {}) {
  const item = readItem(text)!;
  // LazyTrader 2 starts with the totals alone: asked twice only when the options tick the modifiers too.
  const options = { ...startOptions(item), totals: "both" as const };
  const found = tradeRows(item, modData);
  const picks = presetPicks(found, "similar", options);
  change(picks);
  const query = tradeQuery(found, picks, options, item) as { query: { stats: { filters: { id: string; disabled: boolean }[] }[] } };
  return { item, found, picks, query, ids: query.query.stats[0]!.filters.map((f) => f.id) };
}
const rare = (...mods: string[]) => `Item Class: Rings\nRarity: Rare\nDoom Loop\nIron Ring\n--------\nItem Level: 80\n--------\n${mods.join("\n")}\n`;
const LIFE = "{ Prefix Modifier \"Virile\" (Tier: 1) — Life }\n+110(100-119) to maximum Life";
const STRENGTH = "{ Suffix Modifier \"of the Titan\" (Tier: 1) — Attribute }\n+30(28-32) to Strength";
const ALL = "{ Suffix Modifier \"of the Rainbow\" (Tier: 1) — Elemental, Resistance }\n+15(13-16)% to all Elemental Resistances";

describe("a condition asked twice is sent once", () => {
  it("Blackflame: its implicit alone, the total still ticked on screen", () => {
    const { found, picks, ids } = check(uniqueRing);
    expect(picks[TOTAL]).toMatchObject({ checked: true, min: 9 });
    expect([...impliedTotals(found.rows, picks)]).toEqual([TOTAL]);
    expect(ids).toEqual(["implicit.stat_2923486259", "explicit.stat_789117908", "explicit.stat_3791899485", "explicit.stat_1086147743"]);
  });

  it("the total is sent as soon as it asks something more, or alone", () => {
    const row = check(uniqueRing).found.rows.find((r) => r.group === "implicit")!.key;
    for (const change of [
      (p: Picks) => { p[TOTAL]!.min = 20; },
      (p: Picks) => { p[TOTAL]!.max = 30; },
      (p: Picks) => { p[row]!.min = 7; },
      (p: Picks) => { p[row]!.min = undefined; },
      (p: Picks) => { p[row]!.checked = false; },
    ]) expect(check(uniqueRing, change).ids).toContain(CHAOS);
  });

  it("a total of several lines, or of a line counted several times, stays", () => {
    expect(check(rare(LIFE)).ids).not.toContain("pseudo.pseudo_total_life");
    expect(check(rare(LIFE, STRENGTH)).ids).toContain("pseudo.pseudo_total_life");
    // LazyTrader 2 asks for the three elements together.
    expect(JSON.stringify(check(rare(ALL)).query)).toContain("pseudo.pseudo_total_cold_resistance");
  });

  it("Advanced Trading keeps it, switched off", () => {
    const { item, found, picks, query } = check(uniqueRing);
    const { search } = startFromPriceCheck(item, found, picks, query);
    expect(search.stats[0]!.rows.filter((r) => r.id === CHAOS)).toMatchObject([{ disabled: true }]);
  });
});
