import { describe, expect, it } from "vitest";
import modData from "../data/mod-data.json";
import { isSimpleCopy, isTrialKey, parseItem } from "./parser";
import { marketName } from "./market";
import { canPriceCheck } from "./gem-trade";
import type { ModData } from "./possible-mods";
import { DEFAULT_TRADE_OPTIONS, presetPicks, tradeQuery, tradeRows, tradeSearch } from "./trade";
import ultimatumText from "./fixtures/currency-ultimatum.txt?raw";
import baryaText from "./fixtures/currency-barya.txt?raw";
import divineText from "./fixtures/currency-divine.txt?raw";

const data = modData as unknown as ModData;
type Query = { query: Record<string, any> };

describe("trial keys (Inscribed Ultimatum, Barya)", () => {
  const ultimatum = parseItem(ultimatumText)!;
  const barya = parseItem(baryaText)!;

  it("reads the area level and the number of trials", () => {
    expect(ultimatum).toMatchObject({ itemClass: "Inscribed Ultimatum", rarity: "Currency", baseType: "Inscribed Ultimatum", areaLevel: 73, trials: 7 });
    expect(barya).toMatchObject({ itemClass: "Trial Coins", baseType: "Djinn Barya", areaLevel: 72, trials: 3 });
  });

  it("is a trial key, not a simple copy of an item with modifiers", () => {
    expect(isTrialKey(ultimatum)).toBe(true);
    expect(isTrialKey(barya)).toBe(true);
    expect(isSimpleCopy(ultimatum)).toBe(false);
    expect(isTrialKey(parseItem(divineText)!)).toBe(false);
  });

  it("can be price checked, unlike other currency", () => {
    expect(canPriceCheck(ultimatum)).toBe(true);
    expect(canPriceCheck(barya)).toBe(true);
    expect(canPriceCheck(parseItem(divineText)!)).toBe(false);
  });

  it("is searched by its type and area level, without rarity or corruption", () => {
    for (const [item, level] of [[ultimatum, 73], [barya, 72]] as const) {
      expect(marketName(item, data, {})).toBeUndefined();
      const { query } = tradeSearch(item, data).query as Query;
      expect(query.type).toBe(item.baseType);
      expect(query.filters.type_filters.filters).toEqual({});
      expect(query.filters.misc_filters.filters).toEqual({ area_level: { min: level } });
      expect(query.stats).toEqual([{ type: "and", filters: [] }]);
    }
  });

  it("keeps its own area level as the minimum, whatever the percent", () => {
    const found = tradeRows(ultimatum, data);
    expect(found.rows.map((r) => r.label)).toEqual(["Area Level"]);
    const picks = presetPicks(found, "similar", { ...DEFAULT_TRADE_OPTIONS, minPercent: 80 });
    expect(picks["a-area"]).toEqual({ checked: true, min: 73 });
    const none = presetPicks(found, "base", DEFAULT_TRADE_OPTIONS);
    const query = tradeQuery(found, none, DEFAULT_TRADE_OPTIONS, ultimatum) as Query;
    // Nothing asked: no state filter since LazyPoe2 0.3.36, so no misc filters at all.
    expect(query.query.filters.misc_filters).toBeUndefined();
  });
});
