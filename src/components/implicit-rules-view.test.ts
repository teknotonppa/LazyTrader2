// @vitest-environment view
// Marking an implicit: on the item, in the options' list, and its points on the price check's listings.
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { h, nextTick, reactive, type Component } from "vue";
import amuletFile from "../item/fixtures/made-spirit-amulet.txt?raw";
import belt from "../item/fixtures/unique-belt.txt?raw";
import raws from "../item/fixtures/trade-listings.json";
import { click, createViewApp, enter, ViewNode } from "./view-nodes";

const calls = vi.hoisted(() => {
  vi.stubGlobal("window", { addEventListener() {}, removeEventListener() {}, setTimeout, clearTimeout });
  vi.stubGlobal("localStorage", { getItem: () => null, setItem() {} });
  return { invoke: vi.fn(async (_cmd: string, _args?: any): Promise<unknown> => false) };
});
vi.mock("@tauri-apps/api/core", () => ({ invoke: calls.invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));

const { default: ItemView } = await import("./ItemView.vue");
const { default: ItemCheckSettings } = await import("./ItemCheckSettings.vue");
const { default: TradeListings } = await import("./TradeListings.vue");
const { readItem } = await import("../mod-data");
const { toListing } = await import("../item/trade-listing");
const { implicitType, NO_RULES, withRule } = await import("../item/item-rules");
type ItemRules = import("../item/item-rules").ItemRules;

beforeAll(() => {
  vi.stubGlobal("document", { activeElement: null });
  vi.stubGlobal("Document", class {});
  vi.stubGlobal("ShadowRoot", class {});
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
afterAll(() => { vi.unstubAllGlobals(); });

/** Whatever the line ends of the file. */
const amulet = amuletFile.replace(/\r/g, "");
const SPIRIT = implicitType("# to spirit");
const LEVELS = [{ min: null, max: 300, label: "Bad gear" }, { min: 300, max: null, label: "Good gear" }];

/** The mod check on a copy, its rules saved as the app does. */
function open(copy: string, rules: ItemRules = NO_RULES) {
  const root = new ViewNode("root");
  const state = reactive({ rules });
  const props = reactive({ item: readItem(copy)!, itemText: copy, scoreLevels: LEVELS, rules, onRules: (r: ItemRules) => { state.rules = r; props.rules = r; } });
  const view = createViewApp({ setup: () => () => h(ItemView as Component, { ...props }) });
  view.config.warnHandler = () => {};
  view.mount(root);
  const row = () => root.all("div", "extra-mods")[0]!.all("li")[0]!;
  const editor = () => root.all("li", "rule-edit")[0];
  const mark = (i: number) => editor()!.all("span", "mark")[i]!;
  return { root, view, state, row, editor, mark, score: () => root.all("p", "gear-score")[0]?.text };
}

it("opens the same menu as a modifier's, with values in place of tiers", async () => {
  const v = open(amulet);
  expect(v.row().text).toContain("+13(10-15) to Spirit");
  expect(v.row().hasClass("rule-click")).toBe(true);
  expect(v.score()).toBe("Gear score 400 · Potential 600 (2 free) · Good gear");
  await click(v.row());
  expect(v.editor()!.text).toContain("Can roll 10 to 15 here · higher is better");
  expect(v.editor()!.all("option").map((o) => o.text)).toEqual(["Every item", "Only Amulets"]);
  // ⛔ ⚠ ★, each with from, to and points; then the points of any value.
  expect(v.editor()!.all("input")).toHaveLength(10);
  await enter(v.mark(2).all("input")[0]!, "13");
  expect(v.state.rules.rules).toEqual([{ type: SPIRIT, itemClass: "", values: { good: { from: 13 } } }]);
  expect(v.row().hasClass("g-good")).toBe(true);
  expect(v.root.text).toContain("★ 1 good modifier");
  expect(v.score()).toContain("Gear score 400 · Potential 600");
  await enter(v.mark(2).all("input")[2]!, "40");
  expect(v.score()).toContain("Gear score 440 · Potential 640 (2 free)");
  expect(v.row().text).toContain("40 pts");
  await enter(v.mark(2).all("input")[0]!, "14");
  expect([v.row().hasClass("g-good"), v.score()]).toEqual([false, "Gear score 400 · Potential 600 (2 free) · Good gear"]);
  // The mark clicked again: the rule goes.
  await click(v.mark(2).all("button")[0]!);
  expect(v.state.rules.rules).toEqual([]);
  await click(v.row());
  expect(v.editor()).toBeUndefined();
  v.view.unmount();
});

it("one colour, whatever the value, without a range", async () => {
  const v = open(amulet.replace("+13(10-15) to Spirit", "Cannot be Frozen"));
  await click(v.row());
  expect(v.editor()!.all("input")).toHaveLength(1);
  await click(v.mark(2).all("button")[0]!);
  await enter(v.editor()!.all("input")[0]!, "25");
  const stat = implicitType("cannot be frozen");
  expect(v.state.rules.rules).toEqual([{ type: stat, itemClass: "", score: 25, values: { good: {} } }]);
  // Another colour takes its place.
  await click(v.mark(0).all("button")[0]!);
  expect(v.state.rules.rules).toEqual([{ type: stat, itemClass: "", score: 25, values: { low: {} } }]);
  expect(v.row().hasClass("g-low")).toBe(true);
  expect(v.root.text).toContain("⛔ 1 too low");
  v.view.unmount();
});

it("an exception for the item type is a rule of its own", async () => {
  const v = open(amulet, { ...withRule(NO_RULES, SPIRIT, "", { values: { good: {} } }), mode: "exceptions" });
  await click(v.row());
  (v.editor()!.all("select")[0]!.props["onUpdate:modelValue"] as (s: string) => void)("Amulets");
  await nextTick();
  await click(v.mark(0).all("button")[0]!);
  expect(v.state.rules.rules.map((r) => [r.itemClass, r.values])).toEqual([["", { good: {} }], ["Amulets", { low: {} }]]);
  expect(v.row().hasClass("g-low")).toBe(true);
  v.view.unmount();
});

it("a unique's implicit can't be marked", () => {
  const v = open(belt);
  expect(v.root.all("li", "rule-click")).toEqual([]);
  v.view.unmount();
});

it("the options list its rule, find it, change it and remove it", async () => {
  const rules = withRule(withRule(NO_RULES, "# to maximum life", "", { good: [1, 1] }), SPIRIT, "", { values: { good: { from: 13 } }, score: 5 });
  const settings = { itemCheck: { enabled: true, compare: false, showScore: false }, mapCheck: { enabled: true, active: 0, profiles: [{ id: 1, name: "A", danger: [], wanted: [], items: rules }] } };
  const saved: any[] = [];
  calls.invoke.mockImplementation(async (cmd: string, args?: any) => { if (/settings/.test(cmd) && args) { saved.push(args); return undefined; } return structuredClone(settings); });
  const root = new ViewNode("root");
  const app = createViewApp(ItemCheckSettings as Component);
  app.config.warnHandler = () => {};
  app.mount(root);
  await vi.waitFor(() => expect(root.all("div", "list")).toHaveLength(1));
  const rows = () => root.all("div", "mod").filter((r) => r.all("span", "value-marks").length);
  expect(rows().map((r) => r.all("span", "text")[0]!.text)).toEqual(["# to Spirit implicit"]);
  const search = root.all("input", "search")[0]!;
  const find = async (text: string) => { (search.props["onUpdate:modelValue"] as (s: string) => void)(text); await nextTick(); };
  await find("spirit");
  expect(rows()).toHaveLength(1);
  await find("maximum life");
  expect(rows()).toHaveLength(0);
  await find("");
  const edits = () => saved[saved.length - 1].changes.mapCheck.profileEdits.edit[0];
  // Emptied while typing: the row stays, to be filled again.
  await enter(rows()[0]!.all("span", "score")[0]!.all("input")[0]!, "8");
  await vi.waitFor(() => expect(edits().rules).toEqual([{ type: SPIRIT, itemClass: "", score: 8, values: { good: { from: 13 } } }]));
  await click(rows()[0]!.all("span", "mark")[2]!.all("button")[0]!);
  await enter(rows()[0]!.all("span", "score")[0]!.all("input")[0]!, "");
  await vi.waitFor(() => expect(edits().removeRules).toEqual([[SPIRIT, ""]]));
  expect(rows()).toHaveLength(1);
  await enter(rows()[0]!.all("span", "score")[0]!.all("input")[0]!, "3");
  const remove = rows()[0]!.children.filter((c) => c.tag === "button")[0]!;
  await click(remove);
  await vi.waitFor(() => expect(edits().removeRules).toEqual([[SPIRIT, ""]]));
  expect(rows()).toHaveLength(0);
  app.unmount();
});

it("a listing's implicits count as on the item, on their own line", async () => {
  const raw = (raws as any[]).find((r) => r.baseType === "Gold Ring");
  const listing = (item: object) => toListing({ id: "a", item, listing: { account: { name: "Demo#1234" } } });
  const score = async (item: any, rules: ItemRules) => {
    const root = new ViewNode("root");
    const app = createViewApp(TradeListings, { listings: [listing(item)], league: "Standard", query: () => ({}), rules, itemClass: "Rings", item: null });
    app.config.warnHandler = () => {};
    app.mount(root);
    await click(root.all("button", "see")[0]!);
    const out = { total: Number(root.all("td", "score")[0]!.text), pts: root.all("div", "implicit").flatMap((d) => d.all("p").map((p) => p.all("span", "pts")[0]?.text)) };
    app.unmount();
    return out;
  };
  const rules = withRule(NO_RULES, SPIRIT, "", { values: { good: { from: 13, points: 40 } } });
  for (const item of [raw, { ...raw, explicitMods: raw.explicitMods.map((m: any) => ({ ...m, mods: m.mods?.map((x: any) => ({ tier: x.tier })) })) }]) {
    const marked = { ...item, implicitMods: ["Cannot be Frozen", { description: "+13 to [Spirit|Spirit]" }] };
    const before = await score(marked, NO_RULES), after = await score(marked, rules);
    expect(before.pts).toEqual([undefined, undefined]);
    expect(after).toEqual({ total: before.total + 40, pts: [undefined, "+40"] });
    expect(await score({ ...marked, implicitMods: ["+12 to Spirit"] }, rules)).toMatchObject({ total: before.total });
  }
});
