// @vitest-environment view
// LazyTrader 2's Wraeclast theme draws the price check in another way. Only the drawing: the same
// ticks and values, the same search, and nothing shown that the search can't do yet.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Component } from "vue";
import rareGloves from "../item/fixtures/rare-gloves.txt?raw";
import answers from "../item/fixtures/trade-sort-listings.json";
import { click, createViewApp, enter, ViewNode } from "./view-nodes";

const calls = vi.hoisted(() => {
  vi.stubGlobal("window", { addEventListener() {}, removeEventListener() {} });
  vi.stubGlobal("localStorage", { getItem: () => null, setItem() {} });
  return { invoke: vi.fn() };
});
vi.mock("@tauri-apps/api/core", () => ({ invoke: calls.invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));
const openUrl = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl }));

const { default: TradePanel } = await import("./TradePanel.vue");
const { readItem } = await import("../mod-data");
const { clearSearches } = await import("../item/search-cache");
const { setRootTheme } = await import("../theme");
const { prices } = await import("../prices");
const { priceSummary } = await import("../item/estimate");

beforeAll(() => { vi.stubGlobal("document", { activeElement: null, documentElement: { dataset: {} } }); });
afterAll(() => { vi.unstubAllGlobals(); });

const LOOKS = ["stained-slate", "wraeclast", "wraeclast-night"] as const;
const NOW = Date.parse("2027-01-01T12:00:00Z");
/** Three sellers: 10, 30 and 20 Exalted, the dearest listed last. */
const listed = answers.slice(0, 3).map((a, i) => ({
  ...a,
  listing: {
    ...a.listing, indexed: new Date(NOW - [3, 1, 2][i]! * 3600_000).toISOString(),
    account: { name: `Seller${i}#1`, online: [{ league: "Standard" }, null, undefined][i] },
    price: { type: "~price", amount: [10, 30, 20][i], currency: "exalted" },
  },
}));
const queries = () => calls.invoke.mock.calls.filter(([c]) => c === "trade_search").map(([, a]) => JSON.stringify((a as any).query));
const flush = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
const mounted: (() => void)[] = [];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  clearSearches();
  calls.invoke.mockReset();
  calls.invoke.mockImplementation(async (command: string, args: any) => {
    if (command === "trade_search") return { id: "s", total: 23, result: listed.map((l) => l.id) };
    if (command === "trade_fetch") return args.ids.map((id: string) => listed.find((l) => l.id === id));
    return command === "price_leagues" ? [] : false;
  });
  prices.snapshot = { league: "Standard", values: {}, units: { exalted: 1, divine: 100 }, fetchedAt: NOW } as any;
});
afterEach(() => { mounted.splice(0).forEach((close) => close()); prices.snapshot = null as any; vi.useRealTimers(); });

async function open(theme: (typeof LOOKS)[number], text = rareGloves, extra: object = {}) {
  setRootTheme(theme);
  const root = new ViewNode("root");
  const problems: string[] = [];
  const app = createViewApp(TradePanel as Component, { item: readItem(text), league: "Standard", priceUnits: ["exalted", "divine"], ...extra });
  app.config.warnHandler = (message) => problems.push(message);
  app.config.errorHandler = (error) => problems.push(String(error));
  app.mount(root);
  await flush();
  mounted.push(() => app.unmount());
  return { root, problems };
}
const search = async (root: ViewNode) => { await click(root.all("button", "primary")[0]!); await flush(); };
const rows = (root: ViewNode) => root.all("div", "row");
const minimum = (row: ViewNode) => row.all("span", "pair")[0]!.all("input")[0]!;
const sellers = (root: ViewNode) => root.all("td", "seller").map((td) => td.text.replace("⚡", "").trim());

describe("the same search in both looks", () => {
  /** What is done in the panel, by the modifier's text: the rows are the same, wherever they are drawn. */
  const asked = async (theme: (typeof LOOKS)[number], act: (root: ViewNode) => Promise<void>) => {
    clearSearches();
    const { root, problems } = await open(theme);
    calls.invoke.mock.calls.length = 0;
    await act(root);
    clearSearches();
    await search(root);
    expect(problems).toEqual([]);
    return queries().pop();
  };
  const modifier = (root: ViewNode) => rows(root).find((r) => r.all("span", "tier").length && r.all("span", "pair").length)!;

  it("as opened, with every preset", async () => {
    for (const at of [0, 1, 2]) {
      const sent = [];
      for (const look of LOOKS) sent.push(await asked(look, async (root) => click(root.all("div", "presets")[0]!.all("button")[at]!)));
      expect(sent[0]).toBeTruthy();
      expect(sent[1]).toBe(sent[0]);
    }
  });
  it("a minimum and a maximum typed reach the search", async () => {
    const sent = [];
    for (const look of LOOKS) {
      sent.push(await asked(look, async (root) => {
        const [, max] = modifier(root).all("span", "pair")[0]!.all("input");
        await enter(max!, "98");
        await enter(minimum(modifier(root)), "17");
      }));
    }
    expect(sent[0]).toContain('"value":{"min":17,"max":98}');
    expect(sent[1]).toBe(sent[0]);
  });
  it("a minimum stepped with the arrows, and one emptied", async () => {
    const sent = [];
    for (const look of LOOKS) {
      sent.push(await asked(look, async (root) => {
        await enter(minimum(modifier(root)), "17");
        (modifier(root).all("span", "arrows")[0]!.all("button")[0]!.props.onClick as (e: object) => void)({ stopPropagation() {}, preventDefault() {} });
      }));
      const none = await asked(look, async (root) => enter(minimum(modifier(root)), ""));
      expect(none).not.toContain('"min":17');
    }
    expect(sent[0]).toContain('"min":18');
    expect(sent[1]).toBe(sent[0]);
  });
  it("a modifier unticked", async () => {
    const sent = [];
    for (const look of LOOKS) sent.push(await asked(look, async (root) => enter(rows(root).find((r) => r.hasClass("on"))!.all("input")[0]!, "")));
    expect(sent[1]).toBe(sent[0]);
  });
});

describe("what it shows", () => {
  it("leaves the former look as it was", async () => {
    const { root } = await open("stained-slate");
    await search(root);
    for (const cls of ["properties", "price-summary", "order", "filter-count", "group-title"]) expect([...root.all("div", cls), ...root.all("p", cls), ...root.all("h3", cls)], cls).toEqual([]);
    expect(root.all("button", "more-filters")).toHaveLength(1);
    expect(root.text).toContain("23 results");
  });
  it("offers nothing the search can't do yet", async () => {
    const { root } = await open("wraeclast");
    await search(root);
    for (const word of ["Preferred", "Excluded", "Whisper", "Best match"]) expect(root.text).not.toContain(word);
  });
  it("names prefixes and suffixes, and folds the secondary filters away", async () => {
    const { root, problems } = await open("wraeclast");
    // The prefixes are all counted in a total: shown on request, as in the former look.
    await click(root.all("button", "counted-toggle")[0]!);
    expect(root.all("h3", "group-title").map((h) => h.text)).toEqual(expect.arrayContaining(["Prefixes", "Suffixes"]));
    const fold = root.all("button", "more-filters")[0]!;
    expect(fold.props["aria-expanded"]).toBe(false);
    expect(root.all("button").some((b) => b.text === "Untick all")).toBe(false);
    await click(fold);
    expect(root.all("button").some((b) => b.text === "Untick all")).toBe(true);
    expect(problems).toEqual([]);
  });
  it("counts the filters in use as they are ticked", async () => {
    const { root } = await open("wraeclast");
    const count = () => Number(root.all("p", "filter-count")[0]!.text.match(/\d+/)![0]);
    const before = count();
    await enter(rows(root).find((r) => r.hasClass("on"))!.all("input")[0]!, "");
    expect(count()).toBe(before - 1);
  });
  it("sums the prices up and orders the listings loaded without another search", async () => {
    const { root, problems } = await open("wraeclast");
    await search(root);
    const summary = root.all("div", "price-summary")[0]!.text;
    for (const part of ["Cheapest10", "Median20", "Average20", "Matches23"]) expect(summary.replace(/\s/g, "")).toContain(part);
    // The middle price leads, and one line replaces the explanations: they are in its hover text.
    expect(root.all("div", "lead")[0]!.text.replace(/\s/g, "")).toBe("Median20");
    for (const cls of ["total", "estimate", "loosened"]) expect(root.all("p", cls), cls).toEqual([]);
    const brief = root.all("div", "brief")[0]!;
    expect(brief.all("button").map((b) => b.text)).toEqual(["Refresh"]);
    expect(String(brief.all("span", "trust")[0]!.props.title)).toMatch(/^Only 3 listings: cheapest 10 ex · oldest 3 h\n3 of 23 loaded\n/);
    expect(String(brief.all("button")[0]!.props.title)).toContain("Searched 0 s ago.");
    expect(sellers(root)).toEqual(["Seller0", "Seller2", "Seller1"]);
    const sent = queries().length;
    await click(root.all("div", "order")[0]!.all("button")[1]!);
    expect(sellers(root)).toEqual(["Seller1", "Seller2", "Seller0"]);
    expect(queries()).toHaveLength(sent);
    expect(root.all("i", "online")).toHaveLength(1);
    expect(root.all("i", "offline")).toHaveLength(1);
    expect(problems).toEqual([]);
  });
  const few = () => {
    const answer = calls.invoke.getMockImplementation()!;
    calls.invoke.mockImplementation(async (command: string, args: any) => (command === "trade_search" ? { id: "s", total: 2, result: listed.slice(0, 2).map((l) => l.id) } : answer(command, args)));
  };
  const groups = (query: string) => (JSON.parse(query).query.stats as any[]).filter((g) => g.type === "count" && g.filters.length > 2 && g.filters.every((f: any) => f.id.startsWith("explicit.")));
  /** Every modifier T1: ticked as such. */
  const best = rareGloves.replace(/Tier: \d+/g, "Tier: 1");
  const options = { totals: "mods", openSlots: "none" };
  it("asks for some of the modifiers when too few items have all, the same in both looks", async () => {
    few();
    const sent: string[][] = [];
    for (const look of LOOKS) {
      calls.invoke.mock.calls.length = 0;
      clearSearches();
      const { root, problems } = await open(look, best, { options });
      for (let i = 0; i < 6; i++) await flush();
      sent.push(queries());
      expect(groups(queries()[0]!)).toEqual([]);
      const last = groups(queries().pop()!);
      expect(last, look).toHaveLength(1);
      const size = last[0].filters.length, n = last[0].value.min;
      const note = look !== "stained-slate" ? root.all("span", "without")[0]! : root.all("p", "loosened")[0]!;
      expect(note.text).toContain(look !== "stained-slate" ? `at least ${n} of ${size} modifiers` : `at least ${n} of these ${size} modifiers`);
      // A value changed and searched by hand: still some of them, with the new value.
      const id = last[0].filters[0].id;
      const row = rows(root).find((r) => r.all("span", "pair").length && minimum(r).props.value == last[0].filters[0].value.min)!;
      await enter(minimum(row), "3");
      await search(root);
      const changed = groups(queries().pop()!);
      expect(changed[0].filters.find((f: any) => f.id === id).value.min).toBe(3);
      // Undo: all of them again, the changed value kept.
      await click(root.all("button").find((b) => b.text === "Undo")!);
      await flush();
      expect(groups(queries().pop()!)).toEqual([]);
      expect(JSON.parse(queries().pop()!).query.stats[0].filters.find((f: any) => f.id === id).value.min).toBe(3);
      expect([...root.all("span", "without"), ...root.all("p", "loosened")]).toEqual([]);
      expect(problems).toEqual([]);
    }
    expect([sent[1], sent[2]]).toEqual([sent[0], sent[0]]);
  });
  it("asks for most of them first, for half only when that finds too few too", async () => {
    const answer = calls.invoke.getMockImplementation()!;
    for (const enough of [false, true]) {
      calls.invoke.mock.calls.length = 0;
      clearSearches();
      calls.invoke.mockImplementation(async (command: string, args: any) => {
        if (command !== "trade_search" || (enough && groups(JSON.stringify(args.query)).length)) return answer(command, args);
        return { id: "s", total: 2, result: listed.slice(0, 2).map((l) => l.id) };
      });
      const { root, problems } = await open("wraeclast", best, { options: { ...options, levelFilter: "never" } });
      for (let i = 0; i < 6; i++) await flush();
      expect(queries().map((q) => groups(q)[0]?.value.min)).toEqual(enough ? [undefined, 6] : [undefined, 6, 4]);
      expect(root.all("span", "without")[0]!.text).toBe(`Searched: at least ${enough ? 6 : 4} of 7 modifiers`);
      expect(root.all("span", "trust")[0]!.text).toBe("rough estimate");
      expect(problems).toEqual([]);
    }
  });
  it("folds the listings of an item not worth listing away, until asked for", async () => {
    const options = { minWorth: 50 };
    const old = await open("stained-slate", rareGloves, { options });
    expect(sellers(old.root)).toHaveLength(3);
    const { root, problems } = await open("wraeclast", rareGloves, { options });
    expect(root.text).toContain("Not worth listing");
    expect([sellers(root), root.all("div", "order")]).toEqual([[], []]);
    const fold = () => root.all("button", "listings-fold")[0]!;
    expect(fold().text).toContain("Show 3 listings");
    await click(fold());
    expect(sellers(root)).toHaveLength(3);
    await click(fold());
    expect(sellers(root)).toEqual([]);
    expect(problems).toEqual([]);
  });
  it("says one price once when every listing asks the same", async () => {
    const answer = calls.invoke.getMockImplementation()!;
    calls.invoke.mockImplementation(async (command: string, args: any) => {
      const got = await answer(command, args);
      return command === "trade_fetch" ? got.map((l: any) => ({ ...l, listing: { ...l.listing, price: { ...l.listing.price, amount: 20 } } })) : got;
    });
    const { root } = await open("wraeclast");
    expect(root.all("div", "price-summary")[0]!.text.replace(/\s/g, "")).toBe("Price20Matches23");
  });
  it("opens a listing: its modifiers, Compare with my item and the seller on the trade site", async () => {
    const { root, problems } = await open("wraeclast");
    await search(root);
    await click(root.all("button", "see")[0]!);
    expect(root.all("div", "listed")[0]!.all("button", "sort-line").length).toBeGreaterThan(0);
    expect(root.all("p", "by")[0]!.text).toBe("Seller0");
    await click(root.all("button", "open-site")[0]!);
    expect(decodeURIComponent(openUrl.mock.calls.pop()![0])).toContain("Seller0#1");
    expect(problems).toEqual([]);
  });
});

it("the summary leaves out your own, repeated, fake and unpriced listings", () => {
  const rates = { values: {}, units: { exalted: 1, divine: 100 } };
  const l = (amount: number, currency = "exalted", more = {}) => ({ amount, currency, account: "", ...more });
  expect(priceSummary([l(1), l(10), l(1, "divine"), l(40), l(5, "exalted", { own: true }), l(3, "unknown")], rates, { 0: "cheap" })).toEqual({ low: 10, median: 40, average: 50, used: 3 });
  expect(priceSummary([l(3, "unknown")], rates, {})).toBeUndefined();
});
