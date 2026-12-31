// @vitest-environment view
// LazyTrader 2: a gem's level, quality and sockets are filters of the price check.
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { Component } from "vue";
import { createViewApp, ViewNode, click } from "./view-nodes";

const calls = vi.hoisted(() => {
  vi.stubGlobal("window", { addEventListener() {} });
  vi.stubGlobal("localStorage", { getItem: () => null, setItem() {} });
  return { invoke: vi.fn() };
});
vi.mock("@tauri-apps/api/core", () => ({ invoke: calls.invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));
const { default: TradePanel } = await import("./TradePanel.vue");
const { readItem } = await import("../mod-data");
beforeAll(() => { vi.stubGlobal("document", { activeElement: null }); });
afterAll(() => { vi.unstubAllGlobals(); });
beforeEach(() => {
  calls.invoke.mockReset();
  calls.invoke.mockImplementation(async (command: string) => (command === "trade_search" ? { id: "s", total: 0, result: [] } : command === "price_leagues" ? [] : false));
});
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
const searches = () => calls.invoke.mock.calls.filter(([c]) => c === "trade_search").map(([, a]) => (a as any).query.query.filters);
let league = 0;
async function open(text: string) {
  const root = new ViewNode("root");
  const app = createViewApp(TradePanel as Component, { item: readItem(text)!, league: `Gems ${++league}`, options: {} });
  app.mount(root);
  await flush();
  const chips = () => root.all("label", "chip").map((c) => [c.text.replace(/[▲▼]/g, "").replace(/\s+/g, " ").trim(), String(c.props.class).split(" ").includes("on")]);
  const press = async (name: string) => { await click(root.all("button").find((b) => b.text.trim().startsWith(name))!); await flush(); };
  return { root, chips, press, close: () => app.unmount() };
}
const GEM = "Item Class: Skill Gems\nRarity: Gem\nRepulsion\n--------\nLevel: 13\nQuality: +5%\n--------\nSockets: G G G";

it("starts on the gem's own numbers, one search, and drops what is asked", async () => {
  const { chips, press, close } = await open(GEM);
  expect(chips()).toEqual([["Gem Level =", true], ["Quality ≥", true], ["Gem Sockets ≥", true]]);
  expect(searches()).toHaveLength(1);
  expect(searches()[0].misc_filters.filters).toEqual({ gem_level: { min: 13, max: 13 }, gem_sockets: { min: 3 } });
  expect(searches()[0].type_filters.filters.quality).toEqual({ min: 5 });
  // Nothing found: each one can be left out with a click.
  await press("✕ Quality ≥ 5");
  expect(searches()).toHaveLength(2);
  expect(searches()[1].type_filters.filters.quality).toBeUndefined();
  expect(searches()[1].misc_filters.filters.gem_level).toEqual({ min: 13, max: 13 });
  close();
});

it("a number changed is searched for", async () => {
  const { root, press, close } = await open("Item Class: Skill Gems\nRarity: Gem\nRepulsion\n--------\nLevel: 13");
  expect(searches()[0]).toMatchObject({ misc_filters: { filters: { gem_level: { min: 13, max: 13 } } } });
  // The box of the quality it doesn't have: 20 to start from, typed 23.
  const box = root.all("input", "").filter((i) => i.props.type === "number")[1]!;
  (box.props.onChange as (e: object) => void)({ target: { value: "23" } });
  await flush();
  await press("Search prices");
  expect(searches().pop().type_filters.filters.quality).toEqual({ min: 23 });
  close();
});

it("none on a Lineage gem, which has none of them", async () => {
  const { chips, close } = await open("Item Class: Support Gems\nRarity: Gem\nXibaqua's Rending\n--------\nSupport, Lineage, Trigger, AoE, Fire\nCategory: Xibaqua's Rending\nCost Multiplier: 115%\n--------\nRequires: Level 65");
  expect(chips()).toEqual([]);
  close();
});
