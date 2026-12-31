// @vitest-environment view
// LazyTrader 2: a unique's any-roll price is searched from its button only, and a pause of the app is
// told as such.
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { Component } from "vue";
import uniqueBody from "../item/fixtures/unique-body.txt?raw";
import { click, createViewApp, ViewNode } from "./view-nodes";

const calls = vi.hoisted(() => {
  vi.stubGlobal("window", { addEventListener() {} });
  vi.stubGlobal("localStorage", { getItem: () => null, setItem() {} });
  return { invoke: vi.fn(), on: {} as Record<string, (e: { payload: unknown }) => void> };
});
vi.mock("@tauri-apps/api/core", () => ({ invoke: calls.invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: async (name: string, f: any) => { calls.on[name] = f; return () => {}; } }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));
const { default: TradePanel } = await import("./TradePanel.vue");
const { readItem } = await import("../mod-data");
beforeAll(() => { vi.stubGlobal("document", { activeElement: null }); });
afterAll(() => { vi.unstubAllGlobals(); });

let search: () => Promise<unknown>;
const found = { id: "s1", total: 7, result: ["a"] };
beforeEach(() => {
  search = async () => found;
  calls.invoke.mockReset();
  calls.invoke.mockImplementation(async (command: string, args: any) => {
    if (command === "trade_search") return search();
    if (command === "trade_fetch") return args.ids.map((id: string) => ({ id, listing: { price: { amount: 5, currency: "divine" }, account: { name: "Seller#1" }, indexed: "2026-12-22T00:00:00Z" }, item: { typeLine: "X" } }));
    return command === "price_leagues" ? [] : false;
  });
});
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
const sent = () => calls.invoke.mock.calls.filter(([c]) => c === "trade_search").length;
// A league of its own each time: the same search is kept a while.
let league = 0;
async function open() {
  const root = new ViewNode("root");
  const app = createViewApp(TradePanel as Component, { item: readItem(uniqueBody)!, league: `Any ${++league}`, options: { autoLoosen: false } });
  app.mount(root);
  await flush();
  return { root, close: () => app.unmount() };
}
const button = (root: ViewNode) => root.all("button").find((b) => b.text.trim() === "See the price");

it("one search for a unique, the any-roll one from its button", async () => {
  const { root, close } = await open();
  expect(sent()).toBe(1);
  await click(button(root)!);
  await flush();
  expect(sent()).toBe(2);
  expect(button(root)).toBeUndefined();
  expect(root.text).toContain("7 listed");
  close();
});

it("a refusal is said, and the button stays", async () => {
  const { root, close } = await open();
  search = async () => { throw "wait:42"; };
  await click(button(root)!);
  await flush();
  expect(root.text).toContain("try again in 42 s");
  expect(button(root)).toBeDefined();
  close();
});

it("says that the app pauses, not that the site is slow", async () => {
  let answer = (_: unknown) => {};
  search = () => new Promise((done) => { answer = done; });
  const { root, close } = await open();
  calls.on["trade-pause"]!({ payload: true });
  await flush();
  expect(root.text).toContain("Short pause");
  calls.on["trade-pause"]!({ payload: false });
  answer(found);
  await flush();
  expect(root.text).not.toContain("Short pause");
  close();
});
