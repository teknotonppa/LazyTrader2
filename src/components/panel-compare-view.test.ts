// @vitest-environment view
// LazyTrader 2's price check: a listing opened with the eye, compared with the copied item.
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { nextTick } from "vue";
import raws from "../item/fixtures/trade-listings.json";
import { createViewApp, ViewNode } from "./view-nodes";

const invoke = vi.hoisted(() => {
  vi.stubGlobal("window", { addEventListener() {}, removeEventListener() {} });
  vi.stubGlobal("localStorage", { getItem: () => null, setItem() {} });
  return vi.fn();
});
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));
const { default: TradePanel } = await import("./TradePanel.vue");
const { readItem } = await import("../mod-data");
const { NO_RULES } = await import("../item/item-rules");
const { clearSearches } = await import("../item/search-cache");
beforeAll(() => { vi.stubGlobal("document", { activeElement: null }); });
afterAll(() => { vi.unstubAllGlobals(); });

const ring = `Item Class: Rings
Rarity: Rare
My Ring
Gold Ring
--------
Item Level: 80
--------
{ Prefix Modifier "Test" (Tier: 1) }
Cannot be Frozen
`;
const raw = (raws as any[]).find((r) => r.baseType === "Gold Ring");
const listing = { account: { name: "Demo#1234" }, price: { amount: 5, currency: "exalted" }, indexed: "2026-12-28T10:00:00Z" };
const answers: Record<string, any> = { a: { id: "a", item: raw, listing }, b: { id: "b", item: { ...raw, identified: false }, listing: { ...listing, account: { name: "Other#1234" } } } };

beforeEach(() => {
  clearSearches();
  invoke.mockReset();
  invoke.mockImplementation(async (command: string, args: any) => {
    if (command === "trade_search") return { id: "s1", total: 2, result: ["a", "b"] };
    if (command === "trade_fetch") return args.ids.map((id: string) => answers[id]);
    if (command === "price_leagues") return [];
    return false;
  });
});

async function open(text: string) {
  const root = new ViewNode("root"), layout = vi.fn(), problems: string[] = [];
  const app = createViewApp(TradePanel, { item: readItem(text)!, league: "Standard", rules: NO_RULES, onLayout: layout });
  app.config.warnHandler = (m) => problems.push(m);
  app.config.errorHandler = (e) => problems.push(String(e));
  app.mount(root);
  for (let i = 0; i < 40; i++) await Promise.resolve();
  await nextTick();
  const click = async (n: ViewNode) => { (n.props.onClick as () => void)(); await nextTick(); await nextTick(); };
  const eyes = () => root.all("button", "see"), buttons = () => root.all("button", "compare-button"), shown = () => root.all("div", "compare");
  return { root, app, layout, problems, click, eyes, buttons, shown };
}

it("compares an opened listing with the copied item without a request, and closes again", async () => {
  const v = await open(ring);
  expect(v.eyes()).toHaveLength(2);
  expect(v.buttons()).toHaveLength(0);
  await v.click(v.eyes()[0]!);
  expect(v.buttons()).toHaveLength(1);
  const before = v.layout.mock.calls.length, asked = invoke.mock.calls.length;
  await v.click(v.buttons()[0]!);
  expect(v.layout.mock.calls.length).toBe(before + 1);
  expect(v.shown()).toHaveLength(1);
  expect(v.root.text).toContain("Your item: My Ring");
  expect(v.root.text).toContain("− Cannot be Frozen");
  // The score compared is the one on the listing's row.
  expect(v.shown()[0]!.all("b")[0]!.text).toBe(v.root.all("td", "score")[0]!.text);
  await v.click(v.buttons()[0]!);
  expect(v.shown()).toHaveLength(0);
  expect(invoke.mock.calls.length).toBe(asked);
  expect(v.problems).toEqual([]);
  v.app.unmount();
});

it("no button on an unidentified listing, nor for an item copied without its modifiers' details", async () => {
  const v = await open(ring);
  await v.click(v.eyes()[1]!);
  expect(v.buttons()).toHaveLength(0);
  v.app.unmount();
  const simple = await open(ring.replace(/\{.*\n/, ""));
  await simple.click(simple.eyes()[0]!);
  expect(simple.buttons()).toHaveLength(0);
  simple.app.unmount();
});
