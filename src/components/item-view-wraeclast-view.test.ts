// @vitest-environment view
// LazyTrader 2's Wraeclast theme: the item view laid out in another way, with the same modifiers, marks,
// currencies and lists as the other themes.
import "../every-language";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import type { Component } from "vue";
import focus from "../item/fixtures/made-focus.txt?raw";
import { click, createViewApp, ViewNode } from "./view-nodes";

vi.hoisted(() => {
  vi.stubGlobal("window", { addEventListener() {}, removeEventListener() {}, setTimeout, clearTimeout });
  vi.stubGlobal("localStorage", { getItem: () => null, setItem() {} });
});
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => false) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));

const { default: ItemView } = await import("./ItemView.vue");
const { readItem } = await import("../mod-data");
const { NO_RULES } = await import("../item/item-rules");
const { shownTheme } = await import("../theme");

beforeAll(() => {
  vi.stubGlobal("document", { activeElement: null });
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
afterAll(() => { vi.unstubAllGlobals(); });
afterEach(() => { shownTheme.value = "stained-slate"; });

const LEVELS = [{ min: null, max: null, label: "Bad gear", color: "#ff0000" }];
const RING = `Item Class: Rings
Rarity: Magic
Flaring Iron Ring of Convalescence
--------
Item Level: 80
--------
{ Implicit Modifier — Damage, Physical, Attack }
Adds 1 to 4 Physical Damage to Attacks (implicit)
--------
{ Prefix Modifier "Flaring" (Tier: 1) — Damage, Physical, Attack }
Adds 17(12-19) to 30(22-32) Physical Damage to Attacks
{ Suffix Modifier "of Convalescence" (Tier: 1) — Life }
16.3(13.1-18) Life Regeneration per second
`;
function open(theme: "wraeclast" | "stained-slate", copy: string, extra: object = {}) {
  shownTheme.value = theme;
  const root = new ViewNode("root");
  const errors: string[] = [];
  const app = createViewApp(ItemView as Component, { item: readItem(copy)!, itemText: copy, currencyBar: true, rules: NO_RULES, scoreLevels: LEVELS, ...extra });
  app.config.warnHandler = () => {};
  app.config.errorHandler = (error) => errors.push(String(error));
  app.mount(root);
  return { root, close: () => { app.unmount(); expect(errors).toEqual([]); } };
}
const currencies = (root: ViewNode) => root.all("button", "currency").map((b) => String(b.props.title).split("\n")[0]);
const possible = (root: ViewNode) => root.all("ul", "possible").map((ul) => ul.all("li").map((li) => li.text));

it("writes the rolls after the modifier, and the score once, large", () => {
  const { root, close } = open("wraeclast", RING);
  const rows = root.all("li", "glass-row").map((li) => li.all("span", "mod-lines")[0]!.text);
  expect(rows).toEqual(["Adds 1 to 4 Physical Damage to Attacks", "Adds 17 to 30 Physical Damage to Attacks 12–19, 22–32", "16.3 Life Regeneration per second 13.1–18"]);
  expect(root.all("p", "gear-score")).toHaveLength(1);
  expect(root.all("p", "gear-score")[0]!.all("strong")[0]!.text).toMatch(/^\d+$/);
  expect(root.all("header")[0]!.text).toContain("Iron Ring · Rings · Magic · ilvl 80");
  close();
});
it("shows the currencies the item takes, and all of them when asked", async () => {
  const old = open("stained-slate", RING);
  const all = currencies(old.root);
  const taken = old.root.all("button", "currency").filter((b) => !b.hasClass("unusable")).map((b) => String(b.props.title).split("\n")[0]);
  old.close();
  const { root, close } = open("wraeclast", RING);
  expect([...currencies(root)].sort()).toEqual([...taken].sort());
  expect(taken.length).toBeLessThan(all.length);
  await click(root.all("button", "every")[0]!);
  expect([...currencies(root)].sort()).toEqual([...all].sort());
  close();
});
it("lists the same modifiers to add as the other themes, for the currency clicked", async () => {
  const lists = [];
  for (const theme of ["stained-slate", "wraeclast"] as const) {
    const { root, close } = open(theme, RING, { defaultCurrencies: [] });
    const before = possible(root);
    await click(root.all("button", "currency").find((b) => String(b.props.title).startsWith("Regal Orb"))!);
    lists.push([before, possible(root)]);
    close();
  }
  expect(lists[0]![1]!.flat().length).toBeGreaterThan(5);
  expect(lists[1]).toEqual(lists[0]);
});
it("says each mark in words, and still opens its rule", async () => {
  const type = (await import("../item/item-rules")).modTypes(readItem(focus)!, (await import("../mod-data")).modData)[0]!;
  const rules = { ...NO_RULES, rules: [{ type, itemClass: "", good: [] }] };
  const { root, close } = open("wraeclast", focus, { rules });
  const row = root.all("li", "g-good")[0]!;
  expect(row.all("span", "mark")[0]!.text).toBe("★ Good");
  await click(row);
  expect(root.all("li", "rule-edit")).toHaveLength(1);
  close();
});
it("tells why when nothing can be used, and keeps the other themes' layout", () => {
  const corrupted = `${focus.trimEnd()}\n--------\nCorrupted`;
  const a = open("wraeclast", corrupted);
  expect(a.root.all("header")[0]!.text).toContain("Corrupted");
  a.close();
  const b = open("stained-slate", RING);
  expect(b.root.all("div", "groups")).toHaveLength(1);
  expect(b.root.all("button", "every")).toHaveLength(0);
  expect(b.root.text).toContain("Adds 17(12-19) to 30(22-32)");
  b.close();
});
