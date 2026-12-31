// The gear score's potential: an unfinished item's score with its free slots filled at its own level.
import { describe, expect, it } from "vitest";
import modData from "../data/mod-data.json";
import focus from "./fixtures/made-focus.txt?raw";
import relic from "./fixtures/magic-relic.txt?raw";
import belt from "./fixtures/unique-belt.txt?raw";
import gloves from "./fixtures/rare-gloves.txt?raw";
import { itemPotential, itemScore, itemVerdict, NO_RULES, scoreSkipped, shownScore, withRule, type ItemRules } from "./item-rules";
import { affixSlots, parseItem, type ParsedItem } from "./parser";
import type { ModData } from "./possible-mods";

const data = modData as unknown as ModData;
const LEVELS = [{ min: null, max: 300, label: "Bad gear" }, { min: 300, max: 420, label: "Medium Score" }, { min: 420, max: null, label: "Awesome gear" }];
const shown = (item: ParsedItem, rules: ItemRules = NO_RULES, levels: Parameters<typeof shownScore>[3] = LEVELS) => {
  const s = shownScore(item, data, rules, levels);
  return s && [s.total, s.potential?.total, s.potential?.free, s.verdict?.label];
};
/** The user's focus, written from its description: ilvl 81, one T2 prefix, three T2 suffixes. */
const mine = () => parseItem(focus)!;
const FIRE = "#% to fire resistance";
/** The focus with these modifiers (kept in order), each at a tier. */
const cut = (kept: number[], tier = 2) => { const item = mine(); return { ...item, mods: kept.map((i) => ({ ...item.mods[i]!, tier })) }; };

describe("the potential of an unfinished item", () => {
  it("the user's focus: 360 now, 540 with its two free prefixes as good as the rest", () => {
    expect(affixSlots(mine())).toEqual({ prefixes: { used: 1, max: 3 }, suffixes: { used: 3, max: 3 } });
    expect(shown(mine())).toEqual([360, 540, 2, "Awesome gear"]);
    expect(itemVerdict(mine(), data, NO_RULES, LEVELS)?.verdict?.label).toBe("Medium Score");
  });
  it("three T1 and three free slots: 600", () => {
    expect(shown(cut([1, 2, 3], 1))).toEqual([300, 600, 3, "Awesome gear"]);
  });
  it("averages different tiers", () => {
    const item = cut([1, 2, 3], 1);
    item.mods[0]!.tier = 2;
    // 290 / 3 = 96.67 for each of the three free slots.
    expect(shown(item)).toEqual([290, 580, 3, "Awesome gear"]);
  });
  it("a full item has none: its verdict stays its score's", () => {
    const full = parseItem(gloves)!;
    expect(shown(full)).toEqual([itemScore(full, data, NO_RULES).total, undefined, undefined, itemVerdict(full, data, NO_RULES, LEVELS)!.verdict!.label]);
  });
  it("needs three modifiers with points", () => {
    expect(shown(cut([0]))).toEqual([90, undefined, undefined, "Bad gear"]);
    expect(shown(cut([0, 1]))).toEqual([180, undefined, undefined, "Bad gear"]);
    expect(shown(cut([0, 1, 2]))).toEqual([270, 540, 3, "Awesome gear"]);
  });
  it("none on an item that can't be modified any more", () => {
    for (const state of [{ corrupted: true }, { mirrored: true }, { sanctified: true }]) expect(shown({ ...mine(), ...state })).toEqual([360, undefined, undefined, "Medium Score"]);
    expect(parseItem(`${focus.trimEnd()}\n--------\nCorrupted`)).toMatchObject({ corrupted: true });
    // Rare tablets: no currency adds a modifier.
    expect(itemPotential({ ...mine(), itemClass: "Tablet" }, { total: 270, parts: [90, 90, 90] })).toBeUndefined();
  });
});

describe("the slots an item really has", () => {
  it("a rare jewel holds four modifiers", () => {
    const jewel = parseItem(`Item Class: Jewels
Rarity: Rare
Dusk Shard
Emerald
--------
Item Level: 80
--------
{ Prefix Modifier "Combat" (Tier: 1) — Damage, Attack }
10(8-12)% increased Attack Damage
{ Prefix Modifier "Evasive" (Tier: 1) — Evasion }
15(12-18)% increased Evasion Rating
{ Suffix Modifier "of Alacrity" (Tier: 1) — Attack, Speed }
3(2-4)% increased Attack Speed`)!;
    expect(shown(jewel)).toEqual([300, 400, 1, "Medium Score"]);
  });
  it("follows a modifier that changes how many an item can have", () => {
    const item = mine();
    item.mods[1]!.lines.push("+1 Prefix Modifier allowed");
    expect(affixSlots(item).prefixes.max).toBe(4);
    expect(shown(item)?.slice(0, 3)).toEqual([360, 630, 3]);
    item.mods[1]!.lines = ["+38(36-40)% to Fire Resistance", "-1 Suffix Modifier allowed"];
    // Three suffixes where two are allowed: that takes nothing from the free prefixes.
    expect(shown(item)?.slice(0, 3)).toEqual([360, 540, 2]);
  });
  it("a magic item is full with two: no potential", () => {
    expect(shown({ ...cut([0, 1]), rarity: "Magic" })).toEqual([180, undefined, undefined, "Bad gear"]);
  });
});

describe("points", () => {
  it("a modifier without known points keeps its slot: neither free nor averaged", () => {
    const item = mine();
    item.mods.push({ kind: "prefix", name: "Not in the data", tier: 1, tags: [], lines: ["Something new"] });
    // LazyTrader 2: one the data doesn't have is scored by its tier and text; without a tier it has no points.
    expect(itemScore(item, data, NO_RULES).parts).toEqual([90, 90, 90, 90, 100]);
    item.mods[4] = { ...item.mods[4]!, tier: undefined };
    expect(itemScore(item, data, NO_RULES).parts).toEqual([90, 90, 90, 90, undefined]);
    // One prefix left: 360 + 90, not 90 × 6.
    expect(shown(item)).toEqual([360, 450, 1, "Awesome gear"]);
    item.mods.push({ ...item.mods[4]! });
    expect(shown(item)).toEqual([360, undefined, undefined, "Medium Score"]);
    // Two with points and one without: still too few.
    expect(shown({ ...item, mods: [0, 1, 4].map((i) => item.mods[i]!) })?.[1]).toBeUndefined();
  });
  it("a modifier set to 0 points counts in the average", () => {
    const rules = withRule(NO_RULES, FIRE, "", { score: 0 });
    expect(itemScore(mine(), data, rules).parts).toEqual([90, 0, 90, 90]);
    // 270 / 4 = 67.5 for each free slot.
    expect(shown(mine(), rules)).toEqual([270, 405, 2, "Medium Score"]);
  });
  it("follows the user's points and verdicts", () => {
    const rules = withRule(NO_RULES, FIRE, "", { score: 200, scores: [null, 150] });
    expect(shown(mine(), rules)).toEqual([420, 630, 2, "Awesome gear"]);
    expect(shown(mine(), NO_RULES, [{ min: 0, max: 500, label: "Low" }, { min: 500, max: 600, label: "Mine" }, { min: 600, label: "High" }])).toEqual([360, 540, 2, "Mine"]);
    // No verdict holds the potential: none is shown, rather than the score's.
    expect(shown(mine(), NO_RULES, [{ min: 0, max: 400, label: "Low" }])).toEqual([360, 540, 2, undefined]);
  });
});

it("nothing on a unique, a relic, a type left out or a plain copy", () => {
  expect(shown(parseItem(belt)!)).toBeUndefined();
  expect(shown(parseItem(relic)!)).toBeUndefined();
  expect(shownScore(mine(), data, undefined, LEVELS)).toBeUndefined();
  expect(scoreSkipped(mine(), [mine().itemClass])).toBe(true);
  expect(shown(parseItem(focus.replace(/^\{.*\}\r?\n/gm, ""))!)).toBeUndefined();
});
