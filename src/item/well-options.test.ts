import { expect, it } from "vitest";
import modData from "../data/mod-data.json";
import type { ModData } from "./possible-mods";
import { readItem } from "../mod-data";
import { readTiers } from "./screen-families";
import type { ScreenLine } from "./screen-read";
import { inTheWay, offered, wellOpen, wellOptions, wellTiers } from "./well-options";

const data = modData as unknown as ModData;
/** Positions of a game 2160 px high, brought to one `height` px high. */
const scaled = (height: number, lines: ScreenLine[]) => {
  const at = (n: number) => Math.round((n * height) / 2160);
  return lines.map((l) => ({ text: l.text, x: at(l.x), y: at(l.y), width: at(l.width), height: at(l.height) }));
};
const line = (text: string, x: number, y: number, width: number, height = 28): ScreenLine => ({ text, x, y, width, height });
const TOOLTIP = [
  line("CAVALRY BOOTS", 1270, 20, 296),
  line("EVASION RATING: 233", 1246, 138, 345),
  line("20% INCREASED MOVEMENT SPEED", 1200, 300, 436),
  line("TAKE THIS ITEM TO THE WELL OF SOULS TO REVEAL THE DESECRATED MODIFIER", 797, 570, 1240),
];
const EVASION = line("42% INCREASED EVASION RATING", 380, 1003, 532);
const FLAT = line("+153 TO EVASION RATING", 444, 1165, 405);
const HYBRID = [line("41% INCREASED EVASION RATING", 380, 1303, 532), line("+98 TO STUN THRESHOLD", 444, 1348, 404)];
const OPTIONS = [EVASION, FLAT, ...HYBRID];
const AREA: [number, number, number, number] = [0, 700, 1300, 1700];

/** The tiers shown, from the first read and those of the same part made again. */
function shown(first: ScreenLine[], ...reads: ScreenLine[][]) {
  const lines = [...TOOLTIP, ...first];
  const found = offered(readTiers(null, lines, data).matches, lines);
  const { target, options, row } = wellTiers(null, lines, found, { reads, area: AREA, side: 0 }, data);
  return { base: target.base, row, tiers: options.map((m) => `T${m.rank ?? "?"}/${m.of ?? "?"} ${m.text.split("\n").length}`) };
}
const ALL = ["T6/7 1", "T1/7 1", "T1/6 2"];

it.each([1080, 1440, 2160])("finds the options and the space between them in a game %i px high, the tooltip left out", (height) => {
  const lines = scaled(height, [...TOOLTIP, ...OPTIONS]);
  const found = offered(readTiers(null, lines, data).matches, lines);
  expect(found).toHaveLength(3);
  const { left, right, row, top, bottom, more } = wellOptions(found)!;
  const at = (n: number) => (n * height) / 2160;
  expect(Math.abs(row - at(161))).toBeLessThanOrEqual(2);
  // The window's sides, its roots included: 3.2 spaces for its frame, on real captures.
  expect(Math.abs((left + right) / 2 - at(646))).toBeLessThanOrEqual(3);
  expect(Math.abs(right - at(646) - 3.5 * row)).toBeLessThanOrEqual(2);
  // The modifier of two lines is in the middle of its row.
  expect(Math.abs((top + bottom) / 2 - at(1179))).toBeLessThanOrEqual(2);
  expect(more).toBe(1);
});

it("leaves other lists of modifiers alone", () => {
  const of = (lines: ScreenLine[]) => wellOptions(offered(readTiers(null, lines, data).matches, lines));
  expect(of([])).toBeUndefined();
  // A tooltip's modifiers are close to each other.
  expect(of(scaled(1440, [EVASION, { ...FLAT, y: 1043 }]))).toBeUndefined();
  // Not one above the other.
  expect(of([EVASION, { ...FLAT, x: 1400 }])).toBeUndefined();
});

it("takes the space between two options with one missed between them for two", () => {
  expect(shown([EVASION, ...HYBRID])).toMatchObject({ row: 161, tiers: ["T6/7 1", "T1/6 2"] });
});

it("adds an option another read has, and names the item of the first one", () => {
  expect(shown([EVASION, ...HYBRID], [FLAT], OPTIONS)).toEqual({ base: "Cavalry Boots", row: 161, tiers: ALL });
  expect(shown([FLAT], OPTIONS).tiers).toEqual(ALL);
});

it("keeps what most reads agree on", () => {
  const misread = { ...FLAT, text: "+53 TO EVASION RATING" };
  expect(shown([EVASION, misread, ...HYBRID]).tiers).not.toEqual(ALL);
  expect(shown([EVASION, misread, ...HYBRID], OPTIONS, OPTIONS).tiers).toEqual(ALL);
  expect(shown(OPTIONS, OPTIONS, [EVASION, misread, ...HYBRID]).tiers).toEqual(ALL);
});

it("doesn't take a modifier of two lines for its first one when some reads lose the second", () => {
  const lost = [EVASION, FLAT, HYBRID[0]!];
  expect(shown(lost, lost, OPTIONS).tiers).toEqual(ALL);
});

it("adds nothing from a read of something else", () => {
  expect(shown(OPTIONS, [], [line("Inventory", 500, 1200, 90)], [{ ...FLAT, x: 900, y: 1480 }]).tiers).toEqual(ALL);
});

it("gives no tier that only a misread number has, when the item isn't known", () => {
  // "42%" without its first digit can only be one kind of item's.
  const lost = [{ ...EVASION, text: "2% INCREASED EVASION RATING" }, FLAT, ...HYBRID];
  const found = offered(readTiers(null, OPTIONS, data).matches, OPTIONS);
  const { options } = wellTiers(null, OPTIONS, found, { reads: [lost, OPTIONS, OPTIONS], area: AREA, side: 0 }, data);
  expect(options.map((m) => m.rank)).toEqual([undefined, undefined, 1]);
});

it("doesn't trust one read alone that makes two lines of what the others read as one", () => {
  // Its first line is another number: nothing says which is right.
  const alone = [EVASION, FLAT, { ...HYBRID[0]!, text: "42% INCREASED EVASION RATING" }, HYBRID[1]!];
  const lost = [EVASION, FLAT, HYBRID[0]!];
  expect(shown(lost, lost, lost, alone).tiers[2]).toBe("T?/? 1");
  // The same first line: the others lost the second one.
  expect(shown(lost, lost, lost, OPTIONS).tiers).toEqual(ALL);
});

it("only takes for the Well what is known to be it", () => {
  const found = (lines: ScreenLine[]) => { const all = offered(readTiers(null, lines, data).matches, lines); return wellOpen(lines, all, 161); };
  // Two or three modifiers centred well apart: any other window.
  expect(found(OPTIONS)).toBe(false);
  expect(found([...OPTIONS, line("CONFIRM", 100, 1490, 130)])).toBe(false);
  expect(found([...OPTIONS, line("CONFIRM", 580, 1490, 130)])).toBe(true);
  expect(found([...OPTIONS, line("CONFIRMER", 580, 1490, 130)])).toBe(true);
  expect(found([line("THE WELL OF SOULS", 480, 300, 330), ...OPTIONS])).toBe(true);
  expect(found([...TOOLTIP, ...OPTIONS])).toBe(true);
});

it("goes to the other side when the item's description is past the window", () => {
  /** The window `x` further right, what is beside it given from there. */
  const right = (lines: ScreenLine[], x = 0) => {
    const all = lines.map((l) => ({ ...l, x: l.x + x }));
    const of = wellOptions(offered(readTiers(null, all, data).matches, all))!;
    return inTheWay(all, of, of.right);
  };
  const text = (x: number, y: number) => line("Grants a skill that fires a volley", x, y, 700);
  expect(right([...OPTIONS, text(1300, 1100)], 600)).toBe(true);
  // Above the column, or nothing on that side: past the window.
  expect(right([...OPTIONS, text(1300, 500)], 600)).toBe(false);
  // No room before the window, or a text there too.
  expect(right([...OPTIONS, text(1300, 1100)])).toBe(false);
  expect(right([...OPTIONS, text(1300, 1100), text(-720, 1100)], 600)).toBe(false);
});

// Read by Windows' OCR on real captures of a game 1440 px high.
const FLASK = [line("8% INCREASED FLASK CHARGES GAINED", 258, 405, 404, 18), line("3% OF DAMAGE TAKEN RECOUPED AS LIFE", 246, 513, 428, 19), line("9% INCREASED STUN THRESHOLD", 288, 621, 345, 20), line("CONFIRM", 407, 713, 104, 14)];
const CHARMS = [line("CHARMS APPLIED TO YOU HAVE 20% INCREASED EFFECT", 127, 405, 573, 18), line("12% CHANCE FOR TRIGGER SKILLS TO REFUND HALF OF", 131, 498, 566, 18), line("ENERGY SPENT", 339, 527, 150, 18), line("RECOVER 7% OF MAXIMUM MANA WHEN A CHARM IS USED", 104, 621, 619, 19), line("CONFIRM", 360, 713, 104, 14)];
const jewel = readItem("Item Class: Jewels\nRarity: Rare\nStorm Ornament\nDiamond\n--------\nItem Level: 82\n--------\n{ Prefix Modifier \"Fortuitous\" (Tier: 1) — Life, Minion }\nMinions have 10(8-12)% increased maximum Life")!;

it("gives the options of a real capture their tiers once the item was checked", () => {
  const found = offered(readTiers(jewel, FLASK, data).matches, FLASK);
  const { target, options, row } = wellTiers(jewel, FLASK, found, { reads: [FLASK], area: [80, 340, 840, 700], side: 840 }, data);
  expect(wellOpen(FLASK, options, row)).toBe(true);
  expect(target.base).toBe("Diamond");
  expect(options.map((m) => [m.rank, m.of, Math.round(m.roll! * 100)])).toEqual([[1, 1, 67], [1, 1, 100], [1, 1, 0]]);
  // Without it, three kinds of jewel can have them.
  expect(readTiers(null, FLASK, data).matches.map((m) => m.rank)).toEqual([undefined, undefined, undefined]);
});

it("has no column for modifiers only Heart of the Well has: they have no tiers, its list opens instead", () => {
  for (const checked of [null, jewel]) {
    const { target, matches } = readTiers(checked, CHARMS, data);
    expect(target.unique).toBe("Heart of the Well");
    expect(matches.map((m) => [m.range, m.rank, Math.round(m.roll! * 100)])).toEqual([[true, undefined, 50], [true, undefined, 100], [true, undefined, 40]]);
    expect(offered(matches, CHARMS)).toEqual([]);
  }
});
