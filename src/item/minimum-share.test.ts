// The share of the item's values searched from: the calculation behind the price check's slider.
import { describe, expect, it } from "vitest";
import { DEFAULT_TRADE_OPTIONS, followsPercent, minimum, picksAt, presetPicks, startPercent, type TradeRow, type TradeRows } from "./trade";

const row = (key: string, over: Partial<TradeRow>): TradeRow => ({ key, group: "prefix", label: key, target: { kind: "stat", id: key }, value: 0, ...over });
const rows = [
  row("life", { value: 100, tier: 1 }),
  row("small", { value: 9.5 }),
  row("reduced", { value: -20 }),
  row("penalty", { value: -13, negative: true }),
  row("flag", { flag: true }),
  row("tier", { group: "map", value: 15, target: { kind: "map", id: "map_tier" } }),
  row("quality", { group: "socket", value: 23, target: { kind: "type", id: "quality" } }),
];
const found: TradeRows = { rows, unknown: [], base: "", resolved: true, searchable: true, unique: false, unidentified: false, waystone: false, craftable: false, itemLevelMatters: false };

describe("the share of the item's values", () => {
  it("every whole share of 100 is itself, a negative one as much below", () => {
    for (let p = 50; p <= 100; p++) expect([minimum(100, p), minimum(-100, p, true)]).toEqual([p, p - 200]);
  });
  it("small values, a waystone's tier, quality and sockets never follow it", () => {
    expect(rows.filter(followsPercent).map((r) => r.key)).toEqual(["life", "reduced", "penalty"]);
    expect(picksAt(rows, {}, 50, new Set())).toEqual({
      life: { checked: false, min: 50 }, small: { checked: false, min: 9.5 }, reduced: { checked: false, max: -10 }, penalty: { checked: false, min: -20 },
      flag: { checked: false }, tier: { checked: false, min: 15, max: 15 }, quality: { checked: false, min: 23 },
    });
  });
  it("gives what a preset gives at the same share", () => {
    const at = (minPercent: number) => presetPicks(found, "similar", { ...DEFAULT_TRADE_OPTIONS, minPercent });
    for (const p of [50, 73, 90, 100]) expect(picksAt(rows, at(100), p, new Set())).toEqual(at(p));
    expect([startPercent("similar", { minPercent: 80 }), startPercent("base", { minPercent: 80 }), startPercent("exact", { minPercent: 80 })]).toEqual([80, 80, 100]);
  });
  it("keeps the ticks, and the rows set by hand whole", () => {
    const picks = { ...presetPicks(found, "exact", DEFAULT_TRADE_OPTIONS), life: { checked: true, min: undefined, max: 120 } };
    const next = picksAt(rows, picks, 60, new Set(["life"]));
    expect(next.life).toEqual(picks.life);
    expect(rows.map((r) => next[r.key]!.checked)).toEqual(rows.map((r) => picks[r.key as keyof typeof picks]!.checked));
  });
});
