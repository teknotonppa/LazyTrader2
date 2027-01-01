import { beforeAll, expect, it, vi } from "vitest";

vi.hoisted(() => {
  vi.stubGlobal("window", { addEventListener: () => {} });
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
});
const { runePrice, runeRewards } = await import("./rune-prices");
const { prices } = await import("../prices");
const { modData } = await import("../mod-data");

const NAMES = ["Chaos Orb", "Orb of Annulment", "Exalted Orb", "Concussive Runes", "Divine Orb"];
/** One read: a line for each row, "" for a row it missed; the rows of a game `height` px high. */
const read = (height: number, ...texts: string[]) =>
  texts.flatMap((text, i) => (text ? [{ text, x: 400, y: Math.round(((200 + i * 63) * height) / 1440), width: 300, height: Math.round((20 * height) / 1440) }] : []));
const rewards = (...reads: string[][]) => runeRewards({ reads: reads.map((r) => read(1440, ...r)), row: 63, side: 800, left: 300 }, NAMES, modData).map((r) => (r.name ? `${r.count} ${r.name}` : r.text));

beforeAll(() => {
  prices.snapshot = { league: "L", fetchedAt: 0, units: { exalted: 1, chaos: 29, divine: 383 }, values: { "Chaos Orb": 29, "Orb of Annulment": 219 } };
});

it.each([1080, 1440, 2160])("gives each reward its place in a game %i px high, a missed one left out", (height) => {
  const found = runeRewards({ reads: [read(height, "10x Chaos Orb", "", "2x Orb of Annulment")], row: 1, side: 1, left: 0 }, NAMES, modData);
  expect(found.map((r) => [r.y, r.name, r.count])).toEqual([[Math.round((200 * height) / 1440), "Chaos Orb", 10], [Math.round((326 * height) / 1440), "Orb of Annulment", 2]]);
});
it("takes a reward from whichever read has it", () => {
  expect(rewards(["10x Chaos Orb", "", ""], ["", "2x Orb of Annulment", ""], ["", "", "3x Exalted Orb"])).toEqual(["10 Chaos Orb", "2 Orb of Annulment", "3 Exalted Orb"]);
});
it("believes most reads on how many there are, and one that has the number over those that lost it", () => {
  expect(rewards(["1x Chaos Orb"], ["10x Chaos Orb"], ["10x Chaos Orb"])).toEqual(["10 Chaos Orb"]);
  expect(rewards(["Chaos Orb"], ["Chaos Orb"], ["10x Chaos Orb"])).toEqual(["10 Chaos Orb"]);
});
it("never gives a gem the price of the rune with its name", () => {
  expect(rewards(["Support: Concussive Runes"], ["Concussive Runes"], ["Concussive Runes"])).toEqual(["Support: Concussive Runes"]);
});
it("prefers a name with a price to a line nobody knows", () => {
  expect(rewards(["2x Orh ol Annulrrert"], ["2x Orh ol Annulrrert"], ["2x Orb of Annulment"])).toEqual(["2 Orb of Annulment"]);
  expect(rewards(["2x Something Else"], ["2x Something Else"])).toEqual(["2x Something Else"]);
});
it("keeps the place of an uncut gem without its level, never another level's price", () => {
  const names = ["Uncut Spirit Gem (Level 19)", "Uncut Spirit Gem (Level 20)", "Chaos Orb"];
  const of = (...reads: string[][]) => runeRewards({ reads: reads.map((r) => read(1440, ...r)), row: 63, side: 800, left: 300 }, names, modData).map((r) => r.name ?? `? ${r.text}`);
  expect(of(["2x Chaos Orb", "Uncut Spirit Gem"], ["2x Chaos Orb", "Uncut Spirit Gem"])).toEqual(["Chaos Orb", "? Uncut Spirit Gem"]);
  expect(of(["Uncut Spirit Gem"], ["Uncut Spirit Gem (Level 19)"])).toEqual(["Uncut Spirit Gem (Level 19)"]);
});
it("says a price in divines from one up, else in the unit chosen", () => {
  expect(runePrice("Orb of Annulment", 2, ["exalted"], 383, 219)).toEqual({ text: "1.14 div", unit: "divine" });
  expect(runePrice("Chaos Orb", 10, ["exalted"], 383, 29)).toEqual({ text: "290 ex", unit: "exalted" });
  expect(runePrice("Chaos Orb", 10, ["chaos", "divine"], 383, 29)).toEqual({ text: "10 c", unit: "chaos" });
  expect(runePrice("Chaos Orb", 10, ["divine"], 383, 29)).toEqual({ text: "0.76 div", unit: "divine" });
  expect(runePrice("Chaos Orb", 10, ["exalted"], undefined, 29)).toEqual({ text: "290 ex", unit: "exalted" });
});
