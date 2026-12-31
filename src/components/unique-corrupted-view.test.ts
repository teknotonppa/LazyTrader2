// @vitest-environment view
// A unique starts on its own Corrupted state: what is searched, what is said, the choice made by hand.
// LazyTrader 2: a chip pressed instead of a list ("Corrupted", "Corrupted: Yes", "Corrupted: No").
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { Component } from "vue";
import rareGloves from "../item/fixtures/rare-gloves.txt?raw";
import uniqueBody from "../item/fixtures/unique-body.txt?raw";
import { click, createViewApp, ViewNode } from "./view-nodes";

const calls = vi.hoisted(() => {
  vi.stubGlobal("window", { addEventListener() {} });
  vi.stubGlobal("localStorage", { getItem: () => null, setItem() {} });
  return { invoke: vi.fn(), openUrl: vi.fn() };
});
vi.mock("@tauri-apps/api/core", () => ({ invoke: calls.invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: calls.openUrl }));

const { default: TradePanel } = await import("./TradePanel.vue");
const { readItem } = await import("../mod-data");
const { rememberItem } = await import("../item/item-work");

beforeAll(() => { vi.stubGlobal("document", { activeElement: null }); });
afterAll(() => { vi.unstubAllGlobals(); });

let ids: string[];
beforeEach(() => {
  ids = ["a"];
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
  calls.openUrl.mockReset();
  calls.invoke.mockReset();
  calls.invoke.mockImplementation(async (command: string, args: any) => {
    if (command === "trade_search") return { id: "s1", total: ids.length, result: ids };
    if (command === "trade_fetch") return args.ids.map((id: string) => ({ id, listing: { price: { amount: 5, currency: "divine" }, account: { name: "Seller#1" }, indexed: "2026-12-22T00:00:00Z" }, item: { typeLine: "X", explicitMods: [{ description: "+81 to maximum Life", hash: "stat.explicit.stat_3299347043", mods: [] }] } }));
    if (command === "price_leagues") return [];
    return false;
  });
});
afterEach(() => { vi.useRealTimers(); });
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

const PLAIN = uniqueBody, CORRUPTED = `${uniqueBody.trimEnd()}\n--------\nCorrupted\n`;
const DIAMOND = "Item Class: Jewels\nRarity: Unique\nDiamond\n--------\nItem Level: 82\n--------\nUnidentified";
/** Copied as in the overlay: the same text is the same item. */
function copied(text: string) {
  const item = readItem(text)!;
  rememberItem(item, text);
  return item;
}
async function open(text: string, options: object = {}) {
  const root = new ViewNode("root");
  const app = createViewApp(TradePanel as Component, { item: copied(text), league: "Standard", options: { autoLoosen: false, ...options } });
  const problems: string[] = [];
  app.config.warnHandler = (message) => problems.push(message);
  app.config.errorHandler = (error) => problems.push(String(error));
  app.mount(root);
  await flush();
  return { root, problems, close: () => app.unmount() };
}
const queries = () => calls.invoke.mock.calls.filter(([c]) => c === "trade_search").map(([, a]) => (a as any).query.query);
const corruptedIn = (query: any) => query.filters.misc_filters?.filters.corrupted?.option;
const last = () => corruptedIn(queries().pop());
const chip = (root: ViewNode) => root.all("button", "state").find((b) => b.text.includes("Corrupted"));
const said = (root: ViewNode) => chip(root)?.text.trim();
const byDefault = (root: ViewNode) => String(chip(root)?.props.title).startsWith("Set by default");
const button = (root: ViewNode, text: string) => root.all("button").find((b) => b.text.trim().startsWith(text))!;

it.each([[PLAIN, "false", "Corrupted: No"], [CORRUPTED, "true", "Corrupted: Yes"]])("starts on the item's own state, and says it (%#)", async (text, state, words) => {
  const { root, problems, close } = await open(text);
  // The search of the item, and the one of any roll by the same rule.
  expect(queries().map(corruptedIn)).toEqual(queries().map(() => state));
  expect(queries()[0].filters.misc_filters.filters).toEqual({ corrupted: { option: state } });
  // In sight without More filters.
  expect([said(root), byDefault(root)]).toEqual([words, true]);
  // The Trade site button opens the same search.
  await click(button(root, "Trade site"));
  expect(corruptedIn(JSON.parse(new URL(calls.openUrl.mock.calls[0]![0]).searchParams.get("q")!).query)).toBe(state);
  // The presets don't change it.
  for (const name of ["Exact", "Base only", "Similar"]) await click(button(root, name));
  expect([said(root), byDefault(root)]).toEqual([words, true]);
  expect(problems).toEqual([]);
  close();
});

it("nothing by itself with the option on Any, nor for another rarity", async () => {
  for (const [text, options] of [[PLAIN, { uniqueCorrupted: "any" }], [CORRUPTED, { uniqueCorrupted: "any" }], [rareGloves, {}], [`${rareGloves.trimEnd()}\n--------\nCorrupted\n`, {}]] as const) {
    const { root, close } = await open(text, options);
    expect([last(), chip(root)]).toEqual([undefined, undefined]);
    close();
  }
});

it("a choice made by hand stays on this item: Refresh, panel closed and opened, copied again", async () => {
  const first = await open(PLAIN);
  const sent = queries().length;
  await click(chip(first.root)!);
  // Changed by hand: nothing sent before Search is pressed; the chip stays in place.
  expect([said(first.root), byDefault(first.root), queries().length]).toEqual(["Corrupted", false, sent]);
  expect(first.root.text).toContain("ticks changed: search again");
  await click(button(first.root, "Search prices"));
  await flush();
  expect([queries().length > sent, last()]).toEqual([true, undefined]);
  first.close();

  const again = await open(PLAIN);
  expect(last()).toBeUndefined();
  again.close();

  // Another item starts on its own state, and the first one again too.
  for (const [text, words, state] of [[CORRUPTED, "Corrupted: Yes", "true"], [PLAIN, "Corrupted: No", "false"]] as const) {
    calls.invoke.mockClear();
    const { root, close } = await open(text);
    expect([said(root), byDefault(root)]).toEqual([words, true]);
    expect(queries().every((q) => corruptedIn(q) === state)).toBe(true);
    close();
  }
});

it("an unidentified unique, and the uniques it can be: the state seen on the copy", async () => {
  for (const [text, state] of [[DIAMOND, "false"], [`${DIAMOND}\n--------\nCorrupted`, "true"]] as const) {
    const { root, close } = await open(text);
    expect(queries().pop().filters.misc_filters.filters).toEqual({ corrupted: { option: state }, identified: { option: "false" } });
    await click(root.all("section", "uniques")[0]!.all("li")[0]!.all("button")[0]!);
    await flush();
    // LazyTrader 2: its unidentified copies.
    expect(queries().pop().filters.misc_filters.filters).toEqual({ corrupted: { option: state }, identified: { option: "false" } });
    close();
  }
});

it("nothing found: one button searches again without the filter", async () => {
  ids = [];
  // Its own search: those above are still known.
  const { root, close } = await open(PLAIN, { listedWithin: "1day" });
  const without = root.all("div", "loosen")[0]!.all("button").find((b) => b.text.includes("Corrupted: No"))!;
  await click(without);
  await flush();
  expect(last()).toBeUndefined();
  close();
});
