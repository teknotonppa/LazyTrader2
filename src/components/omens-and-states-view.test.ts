// @vitest-environment view
// Opposite omens in both crafting views, and the state filters of the price check.
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { nextTick, type Component } from "vue";
import AdvancedCrafting from "./AdvancedCrafting.vue";
import ItemView from "./ItemView.vue";
import TradePanel from "./TradePanel.vue";
import { click, createViewApp, ViewNode } from "./view-nodes";
import { parseItem } from "../item/parser";
import rareGloves from "../item/fixtures/rare-gloves.txt?raw";

const sent = vi.hoisted(() => {
  vi.stubGlobal("window", { addEventListener() {}, removeEventListener() {}, setTimeout, clearTimeout });
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("localStorage", { getItem: () => null, setItem() {} });
  return [] as any[];
});
vi.mock("@tauri-apps/api/core", async (original) => ({
  ...(await original<object>()),
  invoke: async (command: string, args: any) => { if (command === "trade_search") { sent.push(args.query); return { id: "x", total: 0, result: [] }; } return []; },
}));
beforeAll(() => { vi.stubGlobal("document", { activeElement: null }); });
afterAll(() => { vi.unstubAllGlobals(); });

function open(view: Component, props: object) {
  const root = new ViewNode("root");
  const app = createViewApp(view, props as any);
  const problems: string[] = [];
  app.config.errorHandler = (error) => problems.push(String(error));
  app.mount(root);
  return { root, problems, close: () => app.unmount() };
}
const on = (nodes: ViewNode[]) => nodes.map((b) => b.hasClass("active") || String(b.props.class).includes("active"));

it("Advanced Crafting: the opposite omen goes off, an omen that does nothing can't be clicked", async () => {
  const { root, problems, close } = open(AdvancedCrafting as Component, { item: parseItem(rareGloves)!, units: ["exalted"] });
  for (const family of root.all("button", "family")) await click(family);
  await click(root.all("button", "method").find((b) => b.all("span", "text")[0]!.children[0]!.text.trim() === "Chaos Orb")!);
  const omens = () => root.all("button", "omen");
  const one = (word: string) => omens().find((b) => b.text.includes(word))!;
  await click(one("Sinistral"));
  await click(one("Whittling"));
  await click(one("Dextral"));
  expect(["Sinistral", "Dextral", "Whittling"].map((w) => one(w).props["aria-pressed"])).toEqual([false, true, true]);
  expect(problems).toEqual([]);
  close();
});

it("the simple view: the same rule", async () => {
  const { root, problems, close } = open(ItemView as Component, { item: parseItem(rareGloves)!, currencyBar: true, defaultCurrencies: ["chaos"] });
  await nextTick();
  const omens = () => root.all("button", "omen");
  expect(omens()).toHaveLength(3);
  await click(omens()[0]!);
  await click(omens()[1]!);
  expect(on(omens())).toEqual([false, true, false]);
  expect(problems).toEqual([]);
  close();
});

const lastFilters = () => sent[sent.length - 1].query.filters.misc_filters?.filters;
const states = (root: ViewNode) => root.all("button", "state");
const flush = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); await nextTick(); };

// LazyTrader 2: chips instead of lists; each click goes from with or without to Yes, then No.
it("the price check starts with every item, in every preset, and keeps the state chosen by hand", async () => {
  const item = { ...parseItem(rareGloves)!, mirrored: true };
  const { root, problems, close } = open(TradePanel as Component, { item, league: "Standard" });
  expect(states(root)).toEqual([]);
  await click(root.all("button", "more-filters")[0]!);
  expect(states(root).map((b) => b.text)).toEqual(["Corrupted", "Mirrored", "Sanctified", "Fractured"]);
  await flush();
  expect(lastFilters()).toBeUndefined();
  const presets = root.all("div", "presets").flatMap((d) => d.all("button")).filter((b) => !b.text.includes("filters"));
  expect(presets).toHaveLength(5);
  for (const button of presets) {
    await click(button);
    await click(root.all("button", "primary")[0]!);
    await flush();
    expect([button.text, lastFilters()]).toEqual([button.text, undefined]);
  }
  const before = sent.length;
  await click(states(root)[1]!);
  await click(states(root)[3]!);
  await click(states(root)[3]!);
  expect(states(root).map((b) => b.text)).toEqual(["Corrupted", "Mirrored: Yes", "Sanctified", "Fractured: No"]);
  expect(sent.length).toBe(before);
  await click(presets[1]!);
  await click(root.all("button", "primary")[0]!);
  await flush();
  expect(lastFilters()).toEqual({ mirrored: { option: "true" }, fractured_item: { option: "false" } });
  // No result: each can be dropped, and a third click goes back to with or without.
  expect(root.all("div", "loosen")[0]!.text).toContain("Mirrored: Yes");
  await click(states(root)[3]!);
  expect(states(root)[3]!.text).toBe("Fractured");
  // The menu closed: the filter in use still shows, and stays in place when turned off.
  await click(root.all("button", "more-filters")[0]!);
  expect(states(root).map((b) => b.text)).toEqual(["Mirrored: Yes"]);
  await click(states(root)[0]!);
  await click(states(root)[0]!);
  expect(states(root).map((b) => b.text)).toEqual(["Mirrored"]);
  expect(problems).toEqual([]);
  close();
});

it("a gem: Corrupted ones are in too, and can be filtered by hand", async () => {
  const gem = parseItem("Item Class: Skill Gems\nRarity: Gem\nRepulsion\n--------\nLevel: 13\n--------\nCorrupted")!;
  const { root, problems, close } = open(TradePanel as Component, { item: gem, league: "Standard" });
  await flush();
  expect(lastFilters()).toEqual({ gem_level: { min: 13, max: 13 } });
  // Always in sight: a gem has no other filter, so no More filters.
  expect(states(root)).toHaveLength(1);
  await click(states(root)[0]!);
  await click(states(root)[0]!);
  await click(root.all("button", "primary")[0]!);
  await flush();
  expect(lastFilters()).toEqual({ gem_level: { min: 13, max: 13 }, corrupted: { option: "false" } });
  expect(problems).toEqual([]);
  close();
});
