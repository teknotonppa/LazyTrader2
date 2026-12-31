// @vitest-environment view
// "How close each modifier is to its best roll": its option, and the percentage beside the points.
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { h, nextTick, type Component } from "vue";
import boots from "../item/fixtures/rare-boots.txt?raw";
import farrul from "../item/fixtures/rare-boots-farrul.txt?raw";
import gloves from "../item/fixtures/rare-gloves.txt?raw";
import belt from "../item/fixtures/unique-belt.txt?raw";
import { createViewApp, ViewNode } from "./view-nodes";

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
const { readItem } = await import("../mod-data");
const { NO_RULES } = await import("../item/item-rules");

beforeAll(() => {
  vi.stubGlobal("document", { activeElement: null });
  vi.stubGlobal("Document", class {});
  vi.stubGlobal("ShadowRoot", class {});
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
afterAll(() => { vi.unstubAllGlobals(); });

const LEVELS = [{ min: null, max: 300, label: "Bad gear" }, { min: 300, max: null, label: "Good gear" }];
function open(copy: string, showShares?: boolean) {
  const root = new ViewNode("root");
  const view = createViewApp({ setup: () => () => h(ItemView as Component, { item: readItem(copy)!, itemText: copy, scoreLevels: LEVELS, rules: NO_RULES, showShares }) });
  view.config.warnHandler = () => {};
  view.mount(root);
  const texts = (tag: string, name: string) => root.all(tag, name).map((n) => n.text);
  return { shares: root.all("span", "share"), texts, score: texts("p", "gear-score"), points: texts("span", "pts") };
}

it("shows nothing unless turned on", () => {
  expect(open(boots).shares).toHaveLength(0);
  expect(open(boots, false).shares).toHaveLength(0);
});

it("shows a percentage beside the points, with its detail on hover", () => {
  const { shares, points } = open(boots, true);
  expect(shares.map((s) => s.text)).toEqual(["62%", "68%", "97%", "77%", "85%", "88%"]);
  expect(points).toHaveLength(6);
  expect(shares[1]!.props.title).toBe("How close it is to the best roll possible on this base, all tiers together:\n108 of 159 possible");
  expect(shares[2]!.props.title).toBe("How close it is to the best roll possible on this base, all tiers together:\n+76 to Evasion Rating\n  76 of 78 possible\n+24 to maximum Energy Shield\n  24 of 25 possible\nAverage of the 2 values.");
  // Item level 71: the best tier of this resistance needs more.
  expect(shares[4]!.props.title).toContain("23 of 27 possible (item level 71: 23 at best)");
  expect(open(belt, true).shares).toHaveLength(0);
});

it("leaves the gear score, the verdict and every point as they are", () => {
  for (const copy of [boots, farrul, gloves]) {
    const [off, on] = [open(copy, false), open(copy, true)];
    expect(on.shares.length).toBeGreaterThan(4);
    expect(on.score).toEqual(off.score);
    expect(on.score[0]).toMatch(/^Gear score \d+/);
    expect(on.points).toEqual(off.points);
  }
});

it("is an option of the item check, off by default, saved alone", async () => {
  const settings = { itemCheck: { enabled: true, compare: false, showScore: false }, mapCheck: { enabled: true, active: 0, profiles: [{ id: 1, name: "A", danger: [], wanted: [], items: NO_RULES }] } };
  calls.invoke.mockImplementation(async (cmd: string) => (cmd === "get_settings" ? structuredClone(settings) : undefined));
  const root = new ViewNode("root");
  const view = createViewApp(ItemCheckSettings as Component);
  view.config.warnHandler = () => {};
  view.mount(root);
  for (let i = 0; i < 5; i++) await nextTick();
  const box = () => root.all("label", "check").find((l) => l.text.startsWith("Show how close each modifier is to its best roll"))!.all("input")[0]!;
  expect(box().props.checked).toBe(false);
  await (box().props.onChange as (e: unknown) => Promise<void>)({ target: box() });
  await nextTick();
  expect(box().props.checked).toBe(true);
  const saved = calls.invoke.mock.calls.filter(([cmd]) => /save|settings/.test(cmd) && cmd !== "get_settings").map(([, args]) => JSON.stringify(args));
  expect(saved).toHaveLength(1);
  expect(saved[0]).toContain('"itemCheck":{"showShares":true}');
});
