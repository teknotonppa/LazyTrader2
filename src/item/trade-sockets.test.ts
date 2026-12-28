import { describe, expect, it } from "vitest";
import modData from "../data/mod-data.json";
import tradeData from "../data/trade-data.json";
import rareBoots from "./fixtures/rare-boots.txt?raw";
import { startFromItem, startFromPriceCheck } from "./advanced-trade";
import { parseItem } from "./parser";
import type { ModData } from "./possible-mods";
import { DEFAULT_TRADE_OPTIONS, looseningRank, presetPicks, tradeQuery, tradeRows, type Preset, type TradeOptions } from "./trade";

const data = modData as unknown as ModData;
const boots = { ...parseItem(rareBoots)!, augmentSockets: 1 };
const found = tradeRows(boots, data);
const sockets = found.rows.filter((r) => r.group === "socket");
const equipment = (picks: ReturnType<typeof presetPicks>) => (tradeQuery(found, picks, DEFAULT_TRADE_OPTIONS, boots) as any).query.filters.equipment_filters?.filters ?? {};

describe("the item's sockets in the price check", () => {
  it("are shown with the site's own two filters", () => {
    expect(sockets.map((r) => [r.target.id, r.value])).toEqual([["total_augment_sockets", 1], ["rune_sockets", 1]]);
    const site = JSON.stringify(tradeData);
    for (const r of sockets) expect(site).toContain(`"${r.target.id}"`);
    expect(tradeRows({ ...boots, augmentSockets: undefined }, data).rows.some((r) => r.group === "socket")).toBe(false);
  });
  it("are never ticked at first when the base can have them anyway, whatever the preset and the options", () => {
    for (const preset of ["similar", "exact", "base"] as Preset[])
      for (const startTicks of ["settings", "all", "none"] as TradeOptions["startTicks"][]) {
        const picks = presetPicks(found, preset, { ...DEFAULT_TRADE_OPTIONS, startTicks });
        expect(sockets.map((r) => picks[r.key])).toEqual([{ checked: false, min: 1 }, { checked: false, min: 1 }]);
      }
  });
  it("are searched once ticked, with the bounds typed", () => {
    const picks = presetPicks(found, "base", DEFAULT_TRADE_OPTIONS);
    expect(equipment(picks)).toEqual({});
    picks["s-total_augment_sockets"] = { checked: true, min: 1, max: 2 };
    expect(equipment(picks)).toEqual({ total_augment_sockets: { min: 1, max: 2 } });
  });
  it("the same value is offered in Advanced Trading, and a ticked one goes there", () => {
    const start = startFromItem(boots, data);
    expect([start.hints["equipment_filters.total_augment_sockets"], start.hints["equipment_filters.rune_sockets"]]).toEqual([1, 1]);
    expect(JSON.stringify(start.search)).not.toContain("_sockets");
    const picks = presetPicks(found, "base", DEFAULT_TRADE_OPTIONS);
    picks["s-rune_sockets"] = { checked: true, min: 2 };
    expect(JSON.stringify(startFromPriceCheck(boots, found, picks, tradeQuery(found, picks, DEFAULT_TRADE_OPTIONS, boots)).search)).toContain("rune_sockets");
  });
});

// LazyTrader 2: a third socket on a body armour comes from a corruption or an exceptional base, and
// is much of the price (Irongrasp, 28.12.2026: 2 chaos with two sockets, 70 with three).
describe("more sockets than an Artificer's Orb can give", () => {
  const extra = { ...boots, augmentSockets: 2 };
  const rows = tradeRows(extra, data);
  const total = rows.rows.find((r) => r.key === "s-total_augment_sockets")!;
  it("are searched at first with every preset, one filter only", () => {
    for (const preset of ["similar", "exact", "base"] as Preset[]) {
      const picks = presetPicks(rows, preset, { ...DEFAULT_TRADE_OPTIONS, minPercent: 50 });
      expect(picks["s-total_augment_sockets"]).toEqual({ checked: true, min: 2 });
      expect(picks["s-rune_sockets"].checked).toBe(false);
    }
  });
  it("stay unticked when the user wants nothing ticked", () => {
    expect(presetPicks(rows, "similar", { ...DEFAULT_TRADE_OPTIONS, startTicks: "none" })["s-total_augment_sockets"].checked).toBe(false);
  });
  it("are never dropped by the loosening", () => {
    expect(looseningRank(total)).toBeUndefined();
    expect(looseningRank(found.rows.find((r) => r.key === "s-total_augment_sockets")!)).toBe(3);
  });
  it("counts two sockets as usual on body armour and two-handed weapons, staves included", () => {
    for (const cls of ["Body Armour", "Two Hand Mace", "Bow", "Staff"]) {
      const base = Object.entries(data.bases).find(([, b]) => b.itemClass === cls)![0];
      const ticked = (n: number) => {
        const r = tradeRows({ ...boots, baseType: base, augmentSockets: n }, data);
        return presetPicks(r, "similar", DEFAULT_TRADE_OPTIONS)["s-total_augment_sockets"].checked;
      };
      expect([cls, ticked(2), ticked(3)]).toEqual([cls, false, true]);
    }
  });
});
