import { describe, expect, it } from "vitest";
import modData from "../data/mod-data.json";
import type { ModData } from "./possible-mods";
import { matchPriced } from "./screen-language";
import { inList, noteAnchor, rewardRows, runeshapeRows, unpricedRewards, type ScreenLine } from "./screen-read";

const data = modData as unknown as ModData;
const NAMES = ["Prismatic Alloy", "Orb of Transmutation", "Greater Orb of Transmutation", "Orb of Augmentation", "Greater Orb of Augmentation", "Diluted Liquid Ire", "Greater Storm Rune", "Regal Shard", "Simulacrum Splinter", "Exalted Orb", "Divine Orb", "Chaos Orb"];
const at = (text: string, x: number, y: number, width: number, height: number): ScreenLine => ({ text, x, y, width, height });

// What Windows' OCR read on two real captures (enlarged twice, as LazyPoe2 does): texts, sizes and distances are
// its own, slips included. The captures are two cuttings: their place on one 1920×1080 screen is made up.
const WINDOW = [
  at("R'weshoee", 198, 126, 56, 24),
  at("IX Prismatic Alloy", 342, 166, 117, 16),
  at("Rare Unique Item", 342, 205, 116, 14),
  at("3x Greater Orb of Transmutation", 248, 241, 210, 13),
  at("3x Greater Orb Of Augmentation", 244, 279, 214, 15),
];
const LOOT = [
  at("ILUTED LIQUID IRE", 922, 784, 142, 16),
  at("ORB OF TRANSMUTATIOÄI", 888, 805, 202, 21),
  at("GREATER ORB OF TRANSMUTATION", 853, 840, 267, 14),
  at("GREATER STORM RUNE", 899, 868, 175, 14),
  at("RECAL SHARD", 942, 895, 90, 12),
  at("f2X SIMUIACRUM SPLINTER", 879, 921, 211, 13),
];
const REST = [
  at("ABYSSAL TROVE", 564, 318, 94, 11),
  at("rivlete thc Jade Isles Map", 1075, 735, 129, 13),
  at("comp* the Sacred Reservoir Map", 1023, 747, 181, 18),
  at("Mansiop Map", 1136, 763, 68, 11),
  at("Doryani's Science", 1109, 783, 95, 13),
  at("to a Corrupted Nexus", 1094, 805, 110, 12),
  at("644/644", 1141, 968, 51, 14),
];
/** Four more names on the ground, centred as the others. */
const MORE_LOOT = [
  at("EXALTED ORB", 935, 700, 104, 14),
  at("DIVINE ORB", 940, 728, 94, 14),
  at("2X CHAOS ORB", 931, 756, 112, 14),
  at("GREATER ORB OF AUGMENTATION", 857, 949, 260, 14),
];
const names = (lines: ScreenLine[]) => {
  const matched = matchPriced(lines, NAMES, data);
  return [...matched, ...unpricedRewards(lines, matched)] as ScreenLine[];
};
const kept = (lines: ScreenLine[]) => rewardRows(lines, names(lines)).map((l) => l.text);
const title = at("Runeshape Combinations", 197, 133, 134, 18);

describe("the Runeshape window with loot on the ground", () => {
  const all = [...WINDOW, ...REST, ...LOOT];

  it("prices the window's rewards, not the loot (real reads)", () => {
    // What went wrong: the loot is the biggest column.
    expect(names(all).length).toBeGreaterThan(7);
    expect(inList(names(all)).every((l) => l.y > 700)).toBe(true);
    expect(kept(all)).toEqual([WINDOW[1], WINDOW[3], WINDOW[4]].map((l) => l!.text));
  });

  it("puts the note above the window's first reward", () => {
    const tags = rewardRows(all, names(all)).map((l) => ({ ...l, x: l.x + l.width, width: 0 }));
    expect(noteAnchor(tags)).toMatchObject({ x: 459, y: 166 });
  });

  it("works with one or two rewards against ten names, title read or not", () => {
    const loot = [...LOOT, ...MORE_LOOT];
    expect(names(loot)).toHaveLength(10);
    for (const head of [WINDOW[0]!, title, at("Rvneshape Combinatiows", 197, 133, 134, 18)]) {
      expect(kept([head, WINDOW[1]!, ...REST, ...loot])).toEqual([WINDOW[1]!.text]);
      expect(kept([head, WINDOW[3]!, WINDOW[4]!, ...REST, ...loot])).toEqual([WINDOW[3]!.text, WINDOW[4]!.text]);
    }
  });

  it("knows a reward whose number was lost by the title, or by the row under it", () => {
    const row = at("Greater Orb Of Augmentation", 263, 166, 195, 15);
    expect(kept([title, row, ...LOOT])).toEqual([row.text]);
    expect(kept([row, WINDOW[2]!, ...LOOT])).toEqual([row.text]);
  });

  it("keeps a row whose last letters weren't read", () => {
    const short = { ...WINDOW[3]!, text: "3x Greater Orb of Transmutati", width: 192 };
    expect(kept([WINDOW[1]!, short, WINDOW[4]!, ...LOOT])).toHaveLength(3);
  });

  it("prices nothing else when the title is read and no reward has a price", () => {
    expect(kept([title, WINDOW[2]!, ...LOOT])).toEqual([]);
  });

  it("goes by the rows in French and Spanish, whose title isn't known", () => {
    for (const language of ["fr", "es"] as const) {
      const local = (name: string) => (data[language] as unknown as { names: Record<string, string> }).names[name]!;
      const rows = ["Greater Orb of Transmutation", "Greater Orb of Augmentation"].map((n, i) => at(`3x ${local(n)}`, 200 - 20 * i, 166 + 38 * i, 258 + 20 * i, 15));
      const loot = ["Orb of Transmutation", "Regal Shard", "Exalted Orb", "Divine Orb", "Chaos Orb"].map((n, i) => at(local(n).toUpperCase(), 900 - 7 * i, 780 + 28 * i, 180 + 14 * i, 14));
      expect(names([...rows, ...loot]).length, language).toBeGreaterThan(5);
      expect(kept([...rows, ...loot]), language).toEqual(rows.map((r) => r.text));
    }
  });
});

describe("other screens keep the biggest list", () => {
  it("loot alone, with the quests at its right", () => {
    const loot = [...REST, ...LOOT];
    expect(runeshapeRows(loot, names(loot))).toBeUndefined();
    expect(kept(loot)).toEqual(inList(names(loot)).map((l) => l.text));
    expect(kept(loot)).not.toHaveLength(0);
  });

  it("loot with a name written in the chat", () => {
    const lines = [at("Selling Divine Orb", 20, 600, 130, 14), ...LOOT];
    expect(runeshapeRows(lines, names(lines))).toBeUndefined();
  });

  it("a list without loot, and names in small letters that aren't lined up", () => {
    expect(runeshapeRows(WINDOW, names(WINDOW))).toBeUndefined();
    const list = NAMES.slice(0, 6).map((n, i) => at(`1x ${n}`, 100, 100 + 30 * i, 120 + 31 * i, 14));
    expect(runeshapeRows([...list, ...LOOT], names([...list, ...LOOT]))).toBeUndefined();
  });
});
