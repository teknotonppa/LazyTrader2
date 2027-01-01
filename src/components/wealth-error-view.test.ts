// @vitest-environment view
// LazyTrader 2: a game window too small for Wealth. The error says what to do, and the notices about the last reading wait.
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { click, createViewApp, ViewNode } from "./view-nodes";

const invoke = vi.hoisted(() => {
  const kept: Record<string, string> = { "lazypoe2-wealth-view": JSON.stringify({ size: { width: 2338, height: 1122 }, tabs: {} }) };
  vi.stubGlobal("window", { addEventListener() {} });
  vi.stubGlobal("localStorage", { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => { kept[k] = v; }, removeItem: () => {} });
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  return vi.fn();
});
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {}, emit: async () => {} }));
vi.mock("../prices", () => ({ prices: { leagues: [], snapshot: null }, loadLeagues: async () => {}, refreshPrices: async () => {} }));
const { default: WealthPanel } = await import("./WealthPanel.vue");
const { language, loadDictionary } = await import("../i18n");

beforeAll(() => { vi.stubGlobal("document", { activeElement: null }); });
afterAll(() => { language.value = "en"; vi.unstubAllGlobals(); });

it("says to enlarge the window, in the interface's language, without the notice of the last reading", async () => {
  await loadDictionary("fi");
  invoke.mockImplementation(async (command: string) => {
    if (command === "wealth_capture") throw "The game window is 982 px high. Make it at least 1080 px high, better 1200 or more, then click Refresh again.";
    return [];
  });
  const root = new ViewNode("root");
  const app = createViewApp(WealthPanel, { settings: { prices: { league: "Standard" } } });
  app.mount(root);
  const notices = () => root.all("aside", "testing").length;
  expect(notices()).toBe(1);
  await click(root.all("button", "refresh")[0]!);
  await vi.waitFor(() => expect(root.all("p", "error")).toHaveLength(1));
  expect(root.all("p", "error")[0]!.text).toMatch(/^The game window is 982 px high/);
  expect(notices()).toBe(0);
  language.value = "fi";
  await vi.waitFor(() => expect(root.all("p", "error")[0]!.text).toBe("Pelin ikkuna on 982 px korkea. Suurenna se vähintään 1080 pikseliin, mielellään 1200:aan tai yli, ja paina Päivitä uudelleen."));
  app.unmount();
});
