// @vitest-environment view
// An unidentified item in the price check and Advanced Trading: what is searched, what is said, no score.
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { Component } from "vue";
import overlay from "../views/OverlayView.vue?raw";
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
const { default: AdvancedTrading } = await import("./AdvancedTrading.vue");
const { readItem } = await import("../mod-data");
const { clearSearches } = await import("../item/search-cache");

beforeAll(() => { vi.stubGlobal("document", { activeElement: null }); });
afterAll(() => { vi.unstubAllGlobals(); });

let ids: string[];
beforeEach(() => {
  clearSearches();
  ids = ["a"];
  calls.invoke.mockReset();
  calls.invoke.mockImplementation(async (command: string, args: any) => {
    if (command === "trade_search") return { id: "s1", total: ids.length, result: ids };
    if (command === "trade_fetch") return args.ids.map((id: string) => ({ id, listing: { price: { amount: 5, currency: "divine" }, account: { name: "Seller#1" }, indexed: "2026-12-22T00:00:00Z" }, item: { typeLine: "Diamond", baseType: "Diamond", rarity: "Unique", identified: false, ilvl: 80 } }));
    if (command === "price_leagues") return [];
    return false;
  });
});
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
const levels = [{ min: 0, max: null, label: "Bad gear", color: "#ff0000" }];
const rules = { mode: "global", rules: [{ type: "# to maximum life", itemClass: "", score: 100 }] };

async function open(view: Component, text: string) {
  const root = new ViewNode("root");
  const app = createViewApp(view, { item: readItem(text), league: "Standard", back: "Close", rules, gradeRules: rules, ownLevels: levels, scoreLevels: levels });
  const problems: string[] = [];
  app.config.warnHandler = (message) => problems.push(message);
  app.config.errorHandler = (error) => problems.push(String(error));
  app.mount(root);
  await flush();
  return { root, problems, close: () => app.unmount() };
}
const lastQuery = () => (calls.invoke.mock.calls.filter(([c]) => c === "trade_search").pop()![1] as any).query.query;
const DIAMOND = "Item Class: Jewels\nRarity: Unique\nDiamond\n--------\nItem Level: 82\n--------\nUnidentified";
const GLOVES = "Item Class: Gloves\nRarity: Rare\nEngraved Bracers\n--------\nEvasion Rating: 139\n--------\nItem Level: 79\n--------\nUnidentified (Tier 2)";

it("price check of a unique: said in words, no score, no preset, its listings without Compare", async () => {
  const { root, problems, close } = await open(TradePanel as Component, DIAMOND);
  expect(lastQuery()).toMatchObject({ type: "Diamond", filters: { misc_filters: { filters: { identified: { option: "false" } } } } });
  expect(lastQuery().name).toBeUndefined();
  // LazyTrader 2: on the line that says what the prices are of.
  const note = root.all("p", "prices-of")[0]!.props.title;
  expect(note).toContain("unidentified items of the same base");
  expect(note).toContain("Several uniques can share this base");
  expect([root.all("p", "own-score"), root.all("td", "score"), root.all("div", "presets"), root.all("div", "row")].map((x) => x.length)).toEqual([0, 0, 0, 0]);
  await click(root.all("button", "see")[0]!);
  expect(root.text).toContain("Unidentified");
  expect(root.all("button", "compare-button")).toHaveLength(0);
  expect(problems).toEqual([]);
  close();
});

const searches = () => calls.invoke.mock.calls.filter(([c]) => c === "trade_search").length;
const button = (root: ViewNode, text: string) => root.all("button").find((b) => b.text.trim() === text)!;
const row = (root: ViewNode, name: string) => root.all("section", "uniques")[0]!.all("li").find((li) => li.text.includes(name))!;

it("the uniques it can be: listed without a search, priced on a click, and back without another one", async () => {
  const { root, problems, close } = await open(TradePanel as Component, DIAMOND);
  const list = root.all("section", "uniques")[0]!;
  expect(list.all("li").length).toBeGreaterThanOrEqual(8);
  // LazyTrader 2: on the heading, so that the list itself is short.
  expect(list.all("h3")[0]!.props.title).toContain("can't tell which one it is");
  expect(list.all("h3")[0]!.props.title).toContain("may be incomplete");
  expect(searches()).toBe(1);
  expect(root.all("p", "prices-of")[0]!.text).toBe("Unidentified items of this base");

  await click(row(root, "Megalomaniac").all("button")[0]!);
  await flush();
  expect(searches()).toBe(2);
  expect(lastQuery()).toMatchObject({ name: "Megalomaniac", type: "Diamond", filters: { misc_filters: { filters: { identified: { option: "false" } } } } });
  expect(root.all("p", "prices-of")[0]!.text).toBe("Megalomaniac, unidentified copies");
  expect(root.all("p", "prices-of")[0]!.props.title).toContain("Prices of unidentified copies of Megalomaniac: your item may be another unique.");
  expect(row(root, "Megalomaniac").all("button")[0]!.props["aria-pressed"]).toBe(true);
  // What was said of the unidentified prices isn't said of these.
  expect(root.all("p", "prices-of")[0]!.props.title).not.toContain("these are the prices of unidentified");
  // Pressed again: all of them, as the button says; nothing more is sent either way.
  await click(row(root, "Megalomaniac").all("button")[0]!);
  await flush();
  expect(root.all("p", "prices-of")[0]!.text).toBe("Unidentified items of this base");
  await click(row(root, "Megalomaniac").all("button")[0]!);
  await flush();
  expect(searches()).toBe(2);

  await click(button(root, "Back to all unidentified"));
  await flush();
  expect(searches()).toBe(2);
  expect(root.all("p", "prices-of")[0]!.text).toBe("Unidentified items of this base");
  expect(root.all("tr").length).toBeGreaterThan(0);
  expect(root.text).not.toContain("ticks changed: search again");
  // Nothing to tick or to search again: Refresh is enough.
  expect(button(root, "Search prices (0)")).toBeUndefined();
  await click(root.all("button", "search-refresh")[0]!);
  expect(lastQuery().name).toBeUndefined();
  expect(problems).toEqual([]);
  close();
});

const MASK = "Item Class: Helmets\nRarity: Unique\nVeiled Mask\n--------\nItem Level: 80\n--------\nUnidentified";
it("the only unique on its base: chosen already, no list, nothing useless; its identified prices on a click (LazyTrader 2)", async () => {
  const { root, problems, close } = await open(TradePanel as Component, MASK);
  const identified = () => lastQuery().filters.misc_filters.filters.identified.option;
  expect(searches()).toBe(1);
  expect(lastQuery()).toMatchObject({ name: "Atsak's Sight", type: "Veiled Mask" });
  expect(identified()).toBe("false");
  const title = () => root.all("p", "prices-of")[0]!;
  expect(title().text).toBe("Atsak's Sight, unidentified copies");
  expect(title().props.title).toContain("The list may be incomplete.");
  expect(root.all("div", "hero")[0]!.all("img").map((i) => i.props.alt)).toContain("Atsak's Sight");
  expect(root.all("section", "uniques")).toHaveLength(0);
  expect(root.all("div", "fold")).toHaveLength(0);
  expect(root.text).not.toContain("Several uniques can share this base");
  expect(root.all("div", "actions")[0]!.all("button").map((b) => b.text.trim())).toEqual(["Identified prices", "Trade site ↗", "Back to the mods"]);

  await click(button(root, "Identified prices"));
  await flush();
  expect(searches()).toBe(2);
  expect(lastQuery().name).toBe("Atsak's Sight");
  expect(identified()).toBe("true");
  expect(title().text).toBe("Atsak's Sight, identified copies");
  // Back within a minute: nothing is sent.
  await click(button(root, "Unidentified prices"));
  await flush();
  expect(searches()).toBe(2);
  expect(title().text).toBe("Atsak's Sight, unidentified copies");
  expect(problems).toEqual([]);
  close();
});

it("the overlay doesn't jump while a unique's prices are searched (LazyTrader 2)", async () => {
  Object.defineProperty(ViewNode.prototype, "offsetHeight", { configurable: true, get: () => 300 });
  try {
    const { root, problems, close } = await open(TradePanel as Component, DIAMOND);
    const box = () => root.all("section", "prices")[0]!;
    const kept = () => (box().props.style as { minHeight?: string } | undefined)?.minHeight;
    expect(kept()).toBeUndefined();
    const answer = calls.invoke.getMockImplementation()!;
    let send!: () => void;
    calls.invoke.mockImplementation(async (command: string, args: any) => {
      if (command === "trade_search") await new Promise<void>((resolve) => { send = resolve; });
      return answer(command, args);
    });
    await click(row(root, "Megalomaniac").all("button")[0]!);
    await flush();
    // The room of the last prices, without them: they aren't this unique's.
    expect(kept()).toBe("300px");
    expect(root.all("div", "summary")[0]!.text).toBe("Megalomaniac, unidentified copiesSearching…");
    expect((root.all("div", "summary")[0]!.props.style as { minHeight?: string }).minHeight).toBe("300px");
    expect(root.all("table")).toHaveLength(0);
    send();
    await flush();
    expect(kept()).toBeUndefined();
    expect(root.all("p", "prices-of")[0]!.text).toBe("Megalomaniac, unidentified copies");
    // What changes is under the pictures: they don't move.
    const order = root.all("section", "trade")[0]!.children;
    expect(order.indexOf(root.all("section", "uniques")[0]!)).toBeLessThan(order.indexOf(box()));
    expect(problems).toEqual([]);
    close();
  } finally {
    delete (ViewNode.prototype as any).offsetHeight;
  }
});

it("the uniques it can be: with their pictures, to tell which one it is (LazyTrader 2)", async () => {
  const { root, problems, close } = await open(TradePanel as Component, "Item Class: Helmets\nRarity: Unique\nTribal Mask\n--------\nItem Level: 80\n--------\nUnidentified");
  const src = (name: string) => row(root, name).all("img").map((i) => String(i.props.src));
  expect(src("Glimpse of Chaos")).toEqual([expect.stringMatching(/^https:\/\/web\.poecdn\.com\/gen\/image\/.+\/GlimpseOfChaos\.png$/)]);
  expect(src("The Vertex")).toEqual([expect.stringMatching(/\/TheVertex\.png$/)]);
  expect(root.all("section", "uniques")[0]!.text).toContain("Press the picture that matches your item, for its own price.");
  expect(problems).toEqual([]);
  close();
  // One without a known picture says so, in the same room.
  const diamond = await open(TradePanel as Component, DIAMOND);
  expect(row(diamond.root, "Pale Sovereign's Demand").all("img")).toHaveLength(0);
  expect(row(diamond.root, "Pale Sovereign's Demand").all("span", "art")).toHaveLength(1);
  diamond.close();
});

it("a refused search never leaves other prices under the unique's name; none listed is said", async () => {
  const { root, close } = await open(TradePanel as Component, DIAMOND);
  const answer = calls.invoke.getMockImplementation()!;
  calls.invoke.mockImplementation(async (command: string, args: any) => { if (command === "trade_search") throw "wait:30"; return answer(command, args); });
  await click(row(root, "The Adorned").all("button")[0]!);
  await flush();
  // LazyTrader 2: its name stays, with no price under it, and a way to search again.
  expect(root.all("p", "estimate")).toHaveLength(0);
  expect(root.all("p", "total")).toHaveLength(0);
  expect(root.all("table")).toHaveLength(0);
  expect(button(root, "Search prices (0)")).toBeDefined();
  calls.invoke.mockImplementation(answer);
  ids = [];
  await click(row(root, "From Nothing").all("button")[0]!);
  await flush();
  expect(root.all("p", "none-listed")[0]!.text).toContain("No unidentified copy of this unique");
  close();
});

// LazyTrader 2: always searched by its own rarity, so no rarity chip; its base is never dropped by the loosening.
it("a rare: its own rarity and base, no chip that does nothing, no looser search", async () => {
  ids = [];
  const { root, problems, close } = await open(TradePanel as Component, GLOVES);
  expect(searches()).toBe(1);
  expect(lastQuery()).toMatchObject({ type: "Engraved Bracers", filters: { type_filters: { filters: { rarity: { option: "rare" } } }, misc_filters: { filters: { identified: { option: "false" } } } } });
  expect(root.text).not.toContain("Only Rare items");
  expect(root.all("div", "presets")).toHaveLength(0);
  expect(problems).toEqual([]);
  close();
});

it("no list for a rare, nor for a base without a known unique", async () => {
  for (const text of [GLOVES, DIAMOND.replace("Diamond", "Quite New Jewel")]) {
    const { root, close } = await open(TradePanel as Component, text);
    expect(root.all("section", "uniques")).toHaveLength(0);
    close();
  }
});

it("nothing listed: said in words", async () => {
  ids = [];
  const { root, close } = await open(TradePanel as Component, GLOVES);
  expect(root.all("p", "none-listed")[0]!.text).toContain("No unidentified item like this one");
  expect(root.text).toContain("Unidentified (Tier 2)");
  expect(root.text).toContain("Unidentified tier minimum");
  close();
});

it("Advanced Trading says it too, while it asks for unidentified items", async () => {
  const { root, problems, close } = await open(AdvancedTrading as Component, DIAMOND);
  expect(root.all("p", "hidden-mods")[0]!.text).toContain("same base");
  await click(root.all("button", "clear")[0]!);
  expect(root.all("p", "hidden-mods")).toHaveLength(0);
  expect(problems).toEqual([]);
  close();
});

it("the shortcuts, the magnifier and the Price tab follow the same rule", () => {
  expect(overlay).toContain("return !!i && canPriceCheck(i) && !market.value;");
  expect(overlay).toContain('priceFirst && !!item.value && (tradeable.value || !!market.value)');
  expect(overlay).toContain('payload.trade === "site" && item.value && tradeable.value');
  expect(overlay).toContain('v-if="item && !notice?.alone && (tradeable || market)"');
  expect(overlay).toContain('<button v-if="tradeable" :class="{ active: !mapView && tradeMode');
});
