// @vitest-environment view
// LazyTrader 2's Wraeclast theme: the main window's views are tabs in its title bar; the other themes keep their buttons.
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { defineComponent, h, nextTick, type Component } from "vue";
import { createViewApp, ViewNode } from "./view-nodes";

const calls = vi.hoisted(() => {
  vi.stubGlobal("window", { addEventListener() {}, removeEventListener() {}, clearInterval() {} });
  vi.stubGlobal("localStorage", { getItem: () => null, setItem() {} });
  return { list: [] as string[], listeners: new Map<string, (event: { payload: unknown }) => void>() };
});
vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (command: string) => {
    calls.list.push(command);
    return command === "get_settings" ? { language: "en", theme: "wraeclast", setupDone: true, checkUpdates: false, overlay: {}, shortcuts: {} } : command === "supporter_status" ? true : null;
  },
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: async (name: string, l: (event: { payload: unknown }) => void) => { calls.listeners.set(name, l); return () => {}; } }));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: async () => "0.0.0" }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: async () => {} }));
let bar: { props: { tabs?: { id: string }[]; tab?: string }; emit: (name: "tab" | "toggleOptions", id?: string) => void };
vi.mock("./TitleBar.vue", () => ({
  default: defineComponent({ props: ["tabs", "tab"], emits: ["tab", "toggleOptions"], setup(props, { emit }) { bar = { props, emit } as unknown as typeof bar; return () => null; } }),
}));
const named = vi.hoisted(() => (text: string) => ({ default: { render: () => text } }));
vi.mock("./HelpGuide.vue", () => named("HOME"));
vi.mock("./FlipPanel.vue", () => named("MARKET"));
vi.mock("./WealthPanel.vue", () => named("WEALTH"));
vi.mock("./NotepadPanel.vue", () => named("NOTES"));
vi.mock("./OptionsPanel.vue", () => named("OPTIONS"));
vi.mock("./WhatsNew.vue", () => named(""));
vi.mock("./SpanishNote.vue", () => named(""));
vi.mock("./CrashDialog.vue", () => named(""));
afterAll(() => { vi.unstubAllGlobals(); });
vi.stubGlobal("document", { activeElement: null, documentElement: { dataset: {}, style: { setProperty() {}, removeProperty() {} }, classList: { toggle() {} } } });
const { default: MainView } = await import("../views/MainView.vue");
const { shownTheme } = await import("../theme");
beforeEach(() => { calls.list.length = 0; });

async function mount() {
  const root = new ViewNode("root");
  const app = createViewApp({ render: () => h(MainView as Component) });
  app.config.warnHandler = () => {};
  app.mount(root);
  for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  const shown = () => ["HOME", "MARKET", "WEALTH", "NOTES", "OPTIONS"].filter((name) => root.all("main")[0]!.text.includes(name));
  return { root, app, shown };
}

it("opens one view at a time from any other, the options too", async () => {
  shownTheme.value = "wraeclast";
  const { root, app, shown } = await mount();
  expect(bar.props.tabs!.map((t) => t.id)).toEqual(["item", "market", "wealth", "notepad"]);
  expect([bar.props.tab, shown()]).toEqual(["item", ["HOME"]]);
  const views = { item: "HOME", market: "MARKET", wealth: "WEALTH", notepad: "NOTES" };
  for (const from of Object.keys(views)) for (const [id, name] of Object.entries(views)) {
    bar.emit("tab", from); await nextTick();
    bar.emit("tab", id); await nextTick();
    expect([bar.props.tab, shown()], `${from} > ${id}`).toEqual([id, [name]]);
  }
  for (const [id, name] of Object.entries(views)) {
    bar.emit("toggleOptions"); await nextTick();
    expect([bar.props.tab, shown()]).toEqual([undefined, ["OPTIONS"]]);
    // The paste test and the data's version are with the options.
    expect(root.all("details", "debug")).toHaveLength(1);
    bar.emit("tab", id); await nextTick();
    expect([bar.props.tab, shown()]).toEqual([id, [name]]);
    expect(root.all("details", "debug")).toHaveLength(0);
  }
  app.unmount();
});
it("a tab leaves options opened from the overlay without going back to it", async () => {
  shownTheme.value = "wraeclast";
  const { app, shown } = await mount();
  calls.listeners.get("open-options")!({ payload: { fromOverlay: true, wasVisible: false } }); await nextTick();
  bar.emit("tab", "wealth"); await nextTick();
  expect(shown()).toEqual(["WEALTH"]);
  expect(calls.list).not.toContain("back_to_overlay");
  app.unmount();
});
it("the other themes have no tabs, and keep the paste test under the item", async () => {
  shownTheme.value = "stained-slate";
  const { root, app } = await mount();
  expect(bar.props.tabs).toBeUndefined();
  expect(root.all("button", "wealth-access")).toHaveLength(3);
  expect(root.all("details", "debug")).toHaveLength(1);
  app.unmount();
});
