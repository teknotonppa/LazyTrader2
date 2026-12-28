import { beforeEach, expect, it, vi } from "vitest";
const calls = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: calls.invoke }));
import { clearGemPrices, GEM_TTL, gemReward, isSearched, priceGems, type GemPrice, type GemReward } from "./gem-rewards";

const rates = { units: { exalted: 1, divine: 300 }, values: {} } as any;
const search = (live = () => true) => ({ league: "Standard", status: "securable", rates, live });
const gem = (name: string, level?: number): GemReward => ({ kind: "skill", name, level });
const sent = (command: string) => calls.invoke.mock.calls.filter(([c]) => c === command);
beforeEach(() => {
  clearGemPrices();
  calls.invoke.mockReset();
  calls.invoke.mockImplementation(async (c: string) =>
    c === "trade_search" ? { id: "s", result: ["a", "b", "c"] } : [4, 5, 6].map((amount, i) => ({ listing: { price: { amount, currency: "exalted" }, account: { name: `S#${i}` } } })));
});

it("reads the gem of a line, with the OCR's slips", () => {
  expect(gemReward("Skill Level 20: Frostfiame Nova")).toEqual({ kind: "skill", name: "Frostflame Nova", level: 20 });
  expect(gemReward("skill Level 2O: Fragments Of The Past")).toMatchObject({ name: "Fragments Of The Past", level: 20 });
  expect(gemReward("G} Skill Level 20: Detonate Living")).toMatchObject({ name: "Detonate Living", level: 20 });
  expect(gemReward("Skill: Re ulsion")).toEqual({ kind: "skill", name: "Repulsion" });
  expect(gemReward("Support: Concussive Runes")).toEqual({ kind: "support", name: "Concussive Runes" });
  for (const text of ["Skill:", "Skill Level: Repulsion", "Skill: Nothing Like This Gem", "1x Orb of Annulment", "Verisium Pile"]) expect(gemReward(text)).toBeUndefined();
});

it("searches level 20 by itself, no level only when asked", () => {
  expect([gem("Repulsion", 20), gem("Repulsion", 12), gem("Repulsion")].map((g) => isSearched(g, false))).toEqual([true, false, false]);
  expect(isSearched(gem("Repulsion"), true)).toBe(true);
});

it("asks for the gem at its level, and keeps the price an hour", async () => {
  const seen: GemPrice[] = [];
  let time = 0;
  const run = () => priceGems([gem("Repulsion", 20)], search(), (_, p) => seen.push(p), () => time);
  await run();
  expect((sent("trade_search")[0]![1] as any).query.query).toMatchObject({ type: "Repulsion", filters: { misc_filters: { filters: { gem_level: { min: 20, max: 20 } } } } });
  expect(seen).toEqual([{ state: "searching" }, { state: "price", value: 5, low: 4 }]);
  time = GEM_TTL;
  await run();
  expect(sent("trade_search")).toHaveLength(1);
  time++;
  await run();
  expect(sent("trade_search")).toHaveLength(2);
});

it("six a key press, the others at the next one", async () => {
  const gems = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => gem(`G${n}`, 20));
  const last: GemPrice[] = [];
  const run = () => priceGems(gems, search(), (at, p) => (last[at] = p));
  await run();
  expect(sent("trade_search")).toHaveLength(6);
  expect(last.map((p) => p.state)).toEqual([...Array(6).fill("price"), "later", "later"]);
  await run();
  expect(sent("trade_search")).toHaveLength(8);
  expect(last.every((p) => p.state === "price")).toBe(true);
});

it("stops when the labels are gone, and at the site's limit", async () => {
  let live = true;
  calls.invoke.mockImplementationOnce(async () => { live = false; return { id: "s", result: ["a"] }; });
  await priceGems([gem("A", 20), gem("B", 20)], search(() => live), () => {});
  expect(calls.invoke).toHaveBeenCalledTimes(1);
  calls.invoke.mockReset();
  calls.invoke.mockRejectedValue("wait:30");
  const last: GemPrice[] = [];
  await priceGems([gem("A", 20), gem("B", 20)], search(), (at, p) => (last[at] = p));
  expect(calls.invoke).toHaveBeenCalledTimes(1);
  expect(last).toEqual(Array(2).fill({ state: "wait", seconds: 30 }));
});
