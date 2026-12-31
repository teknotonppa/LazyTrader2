import { describe, expect, it } from "vitest";
import data from "../data/mod-data.json";
import type { MapProfile, StatColors } from "../settings";
import waystone from "./fixtures/ru/pairs/rare-waystone-corrupted.en.txt?raw";
import russian from "./fixtures/ru/pairs/rare-waystone-corrupted.ru.txt?raw";
import chinese from "./fixtures/zh-Hant/live/issue-188.txt?raw";
import { mapSummary } from "./map-check";
import { parseItem } from "./parser";
import type { ModData } from "./possible-mods";
import { knownStats, tooltipMarks, type ReadTooltip, type TooltipColors } from "./tooltip-marks";
import { marksOf, statColors, statMark, statMarkCount, statName, STATS, summaryStat, withoutStats, withStat } from "./waystone-stats";

const mods = data as unknown as ModData;
const TOOLTIP: TooltipColors = { tierLabels: true, tiers: [1], tierColor: "#ffc53d", good: "#00ff00", fair: "#ffaa00", low: "#ff0000" };
const COLORS: Required<StatColors> = { good: "#111111", best: "#222222", danger: "#333333", brick: "#444444" };
const empty: MapProfile = { name: "A", danger: [], wanted: [] };
const profile: MapProfile = {
  ...empty,
  stats: { itemRarity: { good: 20, best: 40 }, monsterRarity: { good: 25, best: 43 }, effectiveness: { good: 0, best: 13 }, dropChance: { good: 0, best: 0, danger: { from: 80, to: 90 } }, revives: { brick: { to: 0 } } },
};

describe("a waystone's stats by the profile's marks", () => {
  it("good and best from each limit up, 0 being never; dangerous and brick in their range", () => {
    const marks = { good: 20, best: 40 };
    expect([19, 20, 39, 40].map((v) => statMark(v, marks))).toEqual([undefined, "good", "good", "best"]);
    expect([statMark(130, { good: 0, best: 0 }), statMark(130, {})]).toEqual([undefined, undefined]);
    // An empty end: no limit; both: no range.
    expect([0, 1].map((v) => statMark(v, { brick: { from: 0, to: 0 } }))).toEqual(["brick", undefined]);
    expect([59, 60, 500].map((v) => statMark(v, { danger: { from: 60 } }))).toEqual([undefined, "danger", "danger"]);
    expect(statMark(5, { brick: {}, danger: { from: null, to: null } })).toBeUndefined();
    // Brick, dangerous, best, good.
    const all = { good: 1, best: 2, danger: { from: 3 }, brick: { from: 4 } };
    expect([1, 2, 3, 4].map((v) => statMark(v, all))).toEqual(["good", "best", "danger", "brick"]);
  });

  it("changes one stat of one profile, and goes back to the first limits", () => {
    expect(marksOf(empty, "itemRarity")).toEqual({ good: 38, best: 43 });
    const typed = withStat(withStat(empty, "itemRarity", { good: null }), "itemRarity", { danger: { from: 60, to: null } });
    expect(typed.stats).toEqual({ itemRarity: { good: 0, danger: { from: 60 } } });
    expect(marksOf(typed, "itemRarity")).toEqual({ good: 0, best: 43, danger: { from: 60 } });
    expect([statMarkCount(typed), statMarkCount(withStat(typed, "itemRarity", { danger: { from: null, to: null } })), empty.stats]).toEqual([1, 0, undefined]);
    expect(withoutStats(typed)).toEqual(empty);
  });

  it("knows the map check's summary in the game's language", () => {
    for (const text of [waystone, russian]) {
      // Revives 0, rarity 25, pack size 17, monster rarity 23, effectiveness 13, drop chance 95.
      expect(mapSummary(parseItem(text)!).map((s) => summaryStat(s, profile)?.mark)).toEqual(["brick", "good", undefined, undefined, "best", undefined]);
    }
    expect(mapSummary(parseItem(chinese)!).map((s) => summaryStat(s)?.key)).toEqual(["monsterLevel", "revives", "itemRarity", "monsterRarity", "dropChance"]);
    expect(summaryStat({ label: "Waystone Tier", value: "15" }, profile)).toBeUndefined();
  });

  it("has the game's names in each language, in the same order", () => {
    for (const s of STATS) expect(statName(s.key, "en")).toBe(s.name);
    expect([statName("monsterLevel", "fr"), statName("dropChance", "zh-Hant")]).toEqual(["Niveau des monstres", "換界石掉落機率"]);
  });

  it("follows the tier marks' colours until one is chosen", () => {
    const settings = (colors?: StatColors) => ({ tooltipMarks: { enabled: true, delayMs: 50, ...TOOLTIP }, mapCheck: { enabled: true, active: 0, profiles: [], stats: { enabled: true, colors } } });
    expect(statColors(settings())).toEqual({ good: "#ffc53d", best: "#00ff00", danger: "#ffaa00", brick: "#ff0000" });
    expect(statColors(settings({ brick: "#123456" }))).toEqual({ good: "#ffc53d", best: "#00ff00", danger: "#ffaa00", brick: "#123456" });
    // A colour the player chose stays, for good and best too.
    expect(statColors(settings({ good: "#8fd6a8", best: "#ffc53d" }))).toMatchObject({ good: "#8fd6a8", best: "#ffc53d" });
    // At first: best in green, good in yellow orange, and dangerous far enough from it and from brick.
    expect(statColors(null)).toEqual({ good: "#ffc53d", best: "#8fd6a8", danger: "#fb7a1e", brick: "#ff7a6b" });
    expect(statColors({ ...settings(), tooltipMarks: { ...settings().tooltipMarks, fair: "#f0a65a" } } as never).danger).toBe("#fb7a1e");
  });
});

/** The tooltip of a real tier 15 waystone, 30 December 2026: its lines at their places, at 1440 px. */
describe("the same on the game's own tooltip", () => {
  const TOP = ["Monster Level: 79", "Revives Available: 0", "Item Rarity: +25%", "Monster Rarity: +60%", "Monster Effectiveness: +16%", "Waystone Drop Chance: +85%"];
  const line = (text: string, y: number) => ({ text: text.toUpperCase(), x: 400, y: y - 9, width: 300, height: 18 });
  const top = (shown: string[]) => shown.map((text, i) => line(text, 105 + i * 29.6));
  const read = (stats: string[][] | undefined = [TOP, TOP], base = "Waystone (Tier 15)"): ReadTooltip => {
    const lines = [line("Pain Control", 26), line(base, 56), line("Monsters are Armoured", 295)];
    return { width: 1144, title_lines: 2, reads: [lines, lines], tiers: [{ y: 295, tier: 1 }], ...(stats && { stats: stats.map(top) }) };
  };
  const colours = (tooltip: ReadTooltip, colors?: Required<StatColors>, maps: MapProfile | undefined = profile) =>
    tooltipMarks(tooltip, mods, undefined, TOOLTIP, maps, "en", colors).lines.map((l) => [Math.round((l.top + l.bottom) / 2), l.color]);
  const values = (...stats: string[][]) => knownStats(read(stats)).map((s) => [s.key, s.value]);
  const ALL = [["monsterLevel", 79], ["revives", 0], ["itemRarity", 25], ["monsterRarity", 60], ["effectiveness", 16], ["dropChance", 85]];

  it("reads each stat", () => {
    expect(values(TOP, TOP)).toEqual(ALL);
    expect(knownStats(read(undefined))).toHaveLength(6);
    expect(knownStats({ ...read(), stats: undefined })).toEqual([]);
  });

  it("colours those with a mark, at their lines, in their own colours", () => {
    expect(colours(read(), COLORS)).toEqual([[135, COLORS.brick], [164, COLORS.good], [194, COLORS.best], [223, COLORS.best], [253, COLORS.danger]]);
    expect(colours(read())).toEqual([]);
  });

  it("takes the names from the only read that has them, a sign passing for a digit there", () => {
    const signs = TOP.map((l) => l.replace("+6", "46"));
    const alone = TOP.map((l) => l.replace(/^.*: /, ""));
    expect(values(signs, alone, alone)).toEqual(ALL);
  });

  it("knows a % read as 0/0 or 0/6, as on real pictures, and no other sign for it", () => {
    const as = (sign: string) => TOP.map((l) => l.replace("%", sign));
    expect(values(as("0/0"), as("0/6"))).toEqual(ALL);
    expect(values(TOP, as("96")).filter(([key]) => key === "itemRarity")).toEqual([]);
  });

  it("leaves a value alone when the reads disagree, or only one has it", () => {
    const keys = (from: string, to: string) => values(TOP, TOP.map((l) => (l.startsWith(from) ? to : l))).map(([key]) => key);
    expect(keys("Monster Rarity", "Monster Rarity: +50%")).not.toContain("monsterRarity");
    expect(keys("Monster Rarity", "Monster Rarity:")).not.toContain("monsterRarity");
    expect(keys("Monster Rarity", "Monster Raritv: +60%")).toContain("monsterRarity");
    expect(keys("Revives", "Revives Available: 6")).not.toContain("revives");
    // Something else on its line.
    expect(keys("Revives", "3 Revives Available: 0")).not.toContain("revives");
  });

  it("colours no other item's lines", () => {
    expect(colours(read(undefined, "Solar Amulet"), COLORS)).toEqual([]);
  });

  it("knows the names in the game's other languages", () => {
    const one = (text: string, language: "ru" | "ko" | "zh-Hant") => knownStats(read([[text], [text]]), language);
    expect(one("Редкость предметов: +25%", "ru")).toMatchObject([{ key: "itemRarity", value: 25 }]);
    expect(one("몬스터 희귀도: +60%", "ko")).toMatchObject([{ key: "monsterRarity", value: 60 }]);
    expect(one("怪物效能：+16%", "zh-Hant")).toMatchObject([{ key: "effectiveness", value: 16 }]);
  });
});
