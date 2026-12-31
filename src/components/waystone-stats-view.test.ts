// @vitest-environment view
// A waystone's stats in the map check: the menu a click opens, their marks in the banner, and their colours.
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { h, reactive, type Component } from "vue";
import waystone from "../item/fixtures/ru/pairs/rare-waystone-corrupted.en.txt?raw";
import type { MapCheck } from "../settings";
import { click, createViewApp, enter, ViewNode } from "./view-nodes";

vi.hoisted(() => {
  vi.stubGlobal("window", { addEventListener() {}, removeEventListener() {}, setTimeout, clearTimeout });
  vi.stubGlobal("localStorage", { getItem: () => null, setItem() {} });
});
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
const { default: MapCheckView } = await import("./MapCheckView.vue");
const { readItem } = await import("../mod-data");
beforeAll(() => { vi.stubGlobal("document", { activeElement: null }); });
afterAll(() => { vi.unstubAllGlobals(); });

it("a click on a stat turns the option on and sets its limits, for the profile in use", async () => {
  const root = new ViewNode("root");
  const colors = { good: "#111111", best: "#222222", danger: "#333333", brick: "#444444" };
  const props = reactive({ item: readItem(waystone)!, colors, check: { enabled: true, active: 1, profiles: [{ name: "A", danger: [], wanted: [] }, { name: "B", danger: [], wanted: [] }] } as MapCheck, onChange: (c: MapCheck) => { props.check = c; } });
  const view = createViewApp({ setup: () => () => h(MapCheckView as Component, { ...props }) });
  view.config.warnHandler = () => {};
  view.mount(root);
  const stats = () => root.all("button", "stat");
  const menu = () => root.all("div", "stat-menu")[0];
  expect(stats().map((s) => s.text)).toEqual(["Revives Available0", "Item Rarity+25%", "Pack Size+17%", "Monster Rarity+23%", "Monster Effectiveness+13%", "Waystone Drop Chance+95%"]);
  // Off: only the switch.
  await click(stats()[0]!);
  expect(menu()!.all("input")).toHaveLength(1);
  await enter(menu()!.all("input")[0]!, "on");
  expect(props.check.stats).toEqual({ enabled: true });
  // Good, best, dangerous from and to, brick from and to.
  expect(menu()!.all("input")).toHaveLength(7);
  expect(menu()!.text).toContain("Brick");
  await enter(menu()!.all("input")[5]!, "0");
  await enter(menu()!.all("input")[6]!, "0");
  expect(props.check.profiles).toEqual([{ name: "A", danger: [], wanted: [] }, { name: "B", danger: [], wanted: [], stats: { revives: { brick: { from: 0, to: 0 } } } }]);
  expect(stats()[0]!.text).toBe("⛔Revives Available0");
  expect(root.text).toContain("Don't run this map");
  expect(root.text).toContain("1 brick modifier");
  // Another stat: its menu in place of the first one.
  await click(stats()[1]!);
  expect(stats()[1]!.props.title).toMatch(/Click: its limits\.\n\n.*\n\u20636 modifiers: {2}0% – 87%/);
  // The hover text goes above, only while the menu is open under it.
  expect(stats().map((s) => s.props["data-tip-above"])).toEqual([undefined, "", undefined, undefined, undefined, undefined]);
  expect(menu()!.text).toContain("only an estimate");
  expect(root.all("div", "stat-menu")).toHaveLength(1);
  await enter(menu()!.all("input")[2]!, "25");
  expect(stats()[1]!.text).toBe("★Item Rarity+25%");
  view.unmount();
});
