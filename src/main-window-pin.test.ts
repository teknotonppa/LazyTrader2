// @vitest-environment view
// LazyTrader 2: the main window's pin is remembered, after a close to the tray and after a restart.
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { type Component } from "vue";
import { click as press, createViewApp, ViewNode } from "./components/view-nodes";

const state = vi.hoisted(() => {
  const saved = new Map<string, string>();
  vi.stubGlobal("window", { addEventListener() {}, removeEventListener() {}, dispatchEvent() {} });
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => { saved.set(key, value); },
    removeItem: (key: string) => { saved.delete(key); },
  });
  return { saved, onTop: false, closes: 0, refuse: false, outside: () => {} };
});
vi.mock("@tauri-apps/api/core", () => ({ invoke: async () => null }));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: async () => "0.0.0" }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (name: string, heard: () => void) => { if (name === "outside-focused") state.outside = heard; return () => {}; },
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    setAlwaysOnTop: async (on: boolean) => { if (state.refuse) throw new Error("refused"); state.onTop = on; },
    close: async () => { state.closes++; },
  }),
}));
vi.mock("./components/LanguagePicker.vue", () => ({ default: { render: () => null } }));
afterAll(() => { vi.unstubAllGlobals(); });

vi.stubGlobal("document", { hasFocus: () => false, activeElement: null, documentElement: { dataset: {}, style: { setProperty() {}, removeProperty() {} }, classList: { toggle() {} } } });
const { default: TitleBar } = await import("./components/TitleBar.vue");
beforeEach(() => { state.saved.clear(); Object.assign(state, { onTop: false, closes: 0, refuse: false }); });

const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0)); };
/** The app starts: the page of the main window loads, hidden. */
async function start() {
  const root = new ViewNode("root");
  const app = createViewApp(TitleBar as Component);
  app.mount(root);
  await settle();
  const click = async (name: string) => { await press(root.all("button", name)[0]!); await settle(); };
  return { click, pinned: () => root.all("button", "pin")[0]!.hasClass("on"), gameClicked: async () => { state.outside(); await settle(); }, quit: () => app.unmount() };
}

it("starts unpinned: a click in the game closes it to the tray", async () => {
  const bar = await start();
  expect(bar.pinned()).toBe(false);
  await bar.gameClicked();
  expect(state.closes).toBe(1);
  bar.quit();
});

it("stays pinned after a close to the tray", async () => {
  const bar = await start();
  await bar.click("pin");
  await bar.click("close");
  expect(state.closes).toBe(1);
  expect([bar.pinned(), state.onTop]).toEqual([true, true]);
  await bar.gameClicked();
  expect(state.closes).toBe(1);
  bar.quit();
});

it("stays pinned after a restart, and unpinned once unpinned", async () => {
  let bar = await start();
  await bar.click("pin");
  bar.quit();
  state.onTop = false;
  bar = await start();
  expect([bar.pinned(), state.onTop]).toEqual([true, true]);
  await bar.gameClicked();
  expect(state.closes).toBe(0);
  await bar.click("pin");
  expect(state.onTop).toBe(false);
  bar.quit();
  bar = await start();
  expect([bar.pinned(), state.onTop]).toEqual([false, false]);
  bar.quit();
});

it("doesn't say pinned when Windows refused it at the start", async () => {
  let bar = await start();
  await bar.click("pin");
  bar.quit();
  state.refuse = true;
  bar = await start();
  expect(bar.pinned()).toBe(false);
  bar.quit();
});
