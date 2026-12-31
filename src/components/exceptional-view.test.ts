// @vitest-environment view
// A crafting base in the price check: what is ticked at first, the mark, another item, nothing listed.
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { h, shallowRef, type Component } from "vue";
import exceptional from "../item/fixtures/exceptional-body.txt?raw";
import { click, createViewApp, ViewNode } from "./view-nodes";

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
  calls.invoke.mockImplementation(async (command: string) => (command === "trade_search" ? { id: "s1", total: 0, result: [] } : command === "price_leagues" ? [] : false));
});
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
const searches = () => calls.invoke.mock.calls.filter(([c]) => c === "trade_search");
const filters = () => (searches().pop()![1] as any).query.query.filters;
const ORDINARY = exceptional.replace("Exceptional ", "").replace("+25%", "+20%").replace("S S S", "S S");

it("ticks, marks, starts again from the rule on another item, and names the filters when nothing is listed", async () => {
  const item = shallowRef(readItem(exceptional)!);
  const root = new ViewNode("root");
  const app = createViewApp({ render: () => h(TradePanel as Component, { item: item.value, league: "Standard", options: { autoLoosen: false } }) });
  const problems: string[] = [];
  app.config.warnHandler = (message) => problems.push(message);
  app.config.errorHandler = (error) => problems.push(String(error));
  app.mount(root);
  await flush();
  const show = async (text: string) => { item.value = readItem(text)!; await flush(); };

  expect(filters()).toMatchObject({ type_filters: { filters: { ilvl: { min: 82 }, quality: { min: 25 } } }, equipment_filters: { filters: { total_augment_sockets: { min: 3 } } } });
  // Nothing listed: the filters sent are named, and nothing more is searched.
  const limits = root.all("div", "loosen")[0]!.text.replace(/\s+/g, " ");
  for (const said of ["Item Quality", "Total Augment Sockets", "Only Normal items"]) expect(limits).toContain(said);
  expect(searches()).toHaveLength(1);

  // Unticked by the user (Untick all is under More filters), then another item: the rule again, not the last ticks.
  await click(root.all("button", "more-filters")[0]!);
  await click(root.all("button").find((b) => b.text.trim() === "Untick all")!);
  await show(ORDINARY);
  expect(filters().type_filters.filters).toMatchObject({ ilvl: { min: 82 } });
  expect(filters().type_filters.filters.quality).toBeUndefined();
  expect(filters().equipment_filters).toBeUndefined();

  await show(`${exceptional}--------\nCorrupted\n`);
  // Its quality may come from the corruption; its extra socket is worth as much.
  expect([filters().type_filters.filters.quality, filters().equipment_filters.filters]).toEqual([undefined, { total_augment_sockets: { min: 3 } }]);

  await show(exceptional);
  // The first search again: its answer is still known, nothing more is sent.
  expect(root.all("label", "chip").filter((c) => c.hasClass("on") || JSON.stringify(c.props.class).includes("on")).map((c) => c.text).join()).toContain("Item Quality");
  expect(searches()).toHaveLength(3);
  expect(problems).toEqual([]);
  app.unmount();
});
