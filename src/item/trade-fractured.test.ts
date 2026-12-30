import { expect, it } from "vitest";
import modData from "../data/mod-data.json";
import type { ModData } from "./possible-mods";
import { parseItem } from "./parser";
import { DEFAULT_TRADE_OPTIONS, presetPicks, tradeQuery, tradeRows, type Picks } from "./trade";
import ring from "./fixtures/ru/pairs/rare-ring-fractured-desecrated.en.txt?raw";

// LazyTrader 2: "explicit" finds a roll fractured or not, "fractured" only a fractured one (checked on the trade site, 30.12.2026).
const data = modData as unknown as ModData;
const options = { ...DEFAULT_TRADE_OPTIONS };
const idsOf = (query: any): string[] => query.query.stats.flatMap((g: any) => g.filters.map((f: any) => f.id));

it("a Fractured modifier is searched as fractured, and as any when turned off", () => {
  const item = parseItem(ring)!;
  const found = tradeRows(item, data);
  const rows = found.rows.filter((r) => r.fractured);
  expect(rows.map((r) => r.label)).toEqual(["28(27-30)% increased Lightning Damage"]);
  const row = rows[0]!;
  const picks = presetPicks(found, "similar", options);
  expect(picks[row.key]).toMatchObject({ checked: true, fractured: true });
  const ids = idsOf(tradeQuery(found, picks, options, item));
  expect(ids).toContain(row.fractured!.id);
  expect(row.fractured!.id).toBe(row.target.id.replace("explicit.", "fractured."));
  expect(ids).not.toContain(row.target.id);
  const any: Picks = { ...picks, [row.key]: { ...picks[row.key]!, fractured: false } };
  const without = idsOf(tradeQuery(found, any, options, item));
  expect(without).toContain(row.target.id);
  expect(without.some((id) => id.startsWith("fractured."))).toBe(false);
});

it("a Fractured modifier is ticked whatever its tier, even when a total counts it", () => {
  const item = parseItem(ring.replace("{ Fractured Prefix", "{ Prefix").replace('{ Suffix Modifier "of the Tempest" (Tier: 4) }', '{ Fractured Suffix Modifier "of the Tempest" (Tier: 4) }'))!;
  const found = tradeRows(item, data);
  const row = found.rows.find((r) => r.fractured)!;
  expect(row.partOf?.length).toBeGreaterThan(0);
  expect(presetPicks(found, "similar", options)[row.key]!.checked).toBe(true);
});
