// @vitest-environment view
// The column of prices past the Runeshape window: its place, its gems' buttons and what each answer reads.
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { createViewApp, ViewNode } from "./components/view-nodes";

const app = vi.hoisted(() => {
  const nothing = () => {};
  vi.stubGlobal("window", { devicePixelRatio: 1, innerWidth: 2560, addEventListener: nothing, removeEventListener: nothing });
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: nothing, removeItem: nothing });
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "#ffd257" }));
  return { invoke: vi.fn(), listeners: new Map<string, (e: { payload: unknown }) => void>(), glass: new Map<string, string>() };
});
vi.mock("@tauri-apps/api/core", () => ({ invoke: app.invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: async (name: string, f: (e: { payload: unknown }) => void) => { app.listeners.set(name, f); return () => {}; }, emit: async () => {} }));

const { default: LabelsView } = await import("./views/LabelsView.vue");
const { prices } = await import("./prices");
const { shownTheme } = await import("./theme");

/** The panel's natural width, and where each button is. */
let natural = 280;
Object.defineProperty(ViewNode.prototype, "offsetWidth", { get: () => natural, configurable: true });
Object.assign(ViewNode.prototype, { getBoundingClientRect: () => ({ left: 800, top: 40, width: 260, height: 54 }) });
const flush = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
let own = "";
let highlight = true;
let search: () => Promise<unknown>;
let root: ViewNode;
let close = () => {};
let league = 0;
const calls = (command: string) => app.invoke.mock.calls.filter(([c]) => c === command).map(([, args]) => args as any);
const send = (name: string, payload: unknown) => app.listeners.get(name)!({ payload });
const COLUMN = { x: 770, left: 296, row: 63, title: "Price", tag: "Experimental", note: "poe.ninja · 12 min ago" };
async function show(column: object = COLUMN) {
  const label = { height: 26, x: 770, muted: false, best: false, name: "", worth: 0 };
  send("labels", {
    session: 7, names: [], column,
    labels: [{ ...label, y: 100, text: "3 ex", best: true, name: "Verisium Pile", worth: 3 }, { ...label, y: 163, text: "See the price", muted: true, gem: { name: "Skyfall", level: 20, league: `L${league}` } }],
  });
  await flush();
  await vi.dynamicImportSettled(); // What searches a gem comes with the first one.
  await flush();
}
const panel = () => root.all("section", "column")[0]!;
const panes = () => root.all("div", "pane");
const style = (node: ViewNode) => node.props.style as Record<string, string>;
const press = async () => { send("label-press", "1"); await flush(); };

beforeAll(() => { vi.stubGlobal("document", { documentElement: { style: { setProperty: (k: string, v: string) => void app.glass.set(k, v), removeProperty: (k: string) => void app.glass.delete(k) }, classList: { add: () => {} } } }); });
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  league++;
  natural = 280;
  app.glass.clear();
  search = async () => ({ id: "q", total: 12, result: ["a", "b"] });
  prices.snapshot = { league: `L${league}`, fetchedAt: Date.now(), units: { exalted: 1, divine: 300 }, values: { "Regal Orb": 0.02 } };
  app.invoke.mockReset();
  app.invoke.mockImplementation(async (command: string) => {
    if (command === "get_settings") return { language: "en", screenRead: true, overlay: { opacity: 0.6 }, prices: { enabled: true, units: ["exalted"] }, trade: { saleType: "securable", account: "" }, screenReadBest: highlight, screenReadColumnColor: own };
    if (command === "trade_search") return search();
    if (command === "trade_fetch") return ["a", "b"].map((id) => ({ id, listing: { price: { amount: 900, currency: "divine" }, account: { name: id } }, item: {} }));
    return null;
  });
  const mounted = createViewApp(LabelsView, {});
  mounted.config.errorHandler = (e) => { throw e; };
  mounted.mount((root = new ViewNode("root")));
  close = () => mounted.unmount();
  await flush();
});
afterEach(() => { close(); own = ""; highlight = true; vi.useRealTimers(); });

it("is past the window, as see-through as the overlay, which the labels beside a line aren't", async () => {
  await show();
  expect(style(panel()).left).toBe("770px");
  expect(app.glass.get("--glass")).toBe("0.6");
  send("labels", { session: 0, labels: [], names: [], column: null });
  await flush();
  expect(app.glass.has("--glass")).toBe(false);
});

it("has the gem's button in its pane: one search a click, then what sellers ask", async () => {
  await show();
  expect(panes().map((p) => p.text)).toEqual(["Verisium Pilepoe.ninja3 ex", "Skyfalllvl 20See the price"]);
  expect(calls("label_buttons").pop()).toEqual({ session: 7, busy: false, buttons: [{ id: "1", x: 800, y: 40, width: 260, height: 54 }] });
  const before = { ...style(panel()) };
  await press();
  expect(calls("trade_search")).toHaveLength(1);
  // In the unit of the quotes, marked as asked, with the amount really asked. Not a button anymore.
  expect(panes()[1]!.text).toBe("Skyfalllvl 20≈ 270000 ex900 Divine");
  expect(panel().text).toContain("≈ asked by sellers");
  expect(panes().map((p) => /\bbest\b/.test(String(p.props.class)))).toEqual([false, true]);
  expect(calls("label_buttons").pop()).toMatchObject({ busy: false, buttons: [] });
  // The column stayed where it was, as wide.
  expect({ ...style(panel()) }).toEqual(before);
  expect(before.width).toMatch(/px$/);
});

it("searches every gem of the list with one click, one after the other", async () => {
  const label = { height: 26, x: 770, text: "See the price", muted: true, best: false };
  const gems = ["Skyfall", "Leylines", "Healing Runes"].map((name) => ({ name, level: 20, league: `L${league}` }));
  send("labels", { session: 7, names: [], column: COLUMN, labels: gems.map((gem, i) => ({ ...label, y: 100 + 63 * i, gem })) });
  await flush();
  await vi.dynamicImportSettled();
  await flush();
  const all = () => root.all("div", "all")[0]!;
  expect(all().text).toBe("Search all (3)");
  expect(calls("label_buttons").pop().buttons.map((b: any) => b.id)).toEqual(["0", "1", "2", "all"]);
  expect(calls("trade_search")).toEqual([]);
  const answers: ((_: unknown) => void)[] = [];
  search = () => new Promise((r) => answers.push(r));
  send("label-press", "all");
  await flush();
  expect([all().text, ...panes().map((p) => p.text)]).toEqual(["Searching…", "Skyfalllvl 20Searching…", "Leylineslvl 20in the queue", "Healing Runeslvl 20in the queue"]);
  for (let i = 0; i < 3; i++) {
    expect(calls("trade_search")).toHaveLength(i + 1);
    answers[i]!({ id: "q", total: 0, result: [] });
    await flush();
  }
  expect(panes().map((p) => p.text)).toEqual(["Skyfall", "Leylines", "Healing Runes"].map((name) => `${name}lvl 20no listing`));
  // Its place stays, empty: nothing moves. The game gets the clicks again.
  expect(all().text).toBe("");
  expect(calls("label_buttons").pop()).toMatchObject({ busy: false, buttons: [] });
});

it("points at each reward with an arrow of its own, from the side the column is on", async () => {
  await show();
  const arrows = () => root.all("svg", "arrow");
  expect(arrows().map((a) => style(a).top)).toEqual(panes().map((p) => style(p).top));
  expect(String(panel().props.class)).not.toMatch(/\bright\b/);
  await show({ ...COLUMN, before: true });
  expect(String(panel().props.class)).toMatch(/\bright\b/);
  // The Well of Souls' tiers, with letters of their own size, have none.
  await show({ ...COLUMN, size: 20 });
  expect(arrows()).toEqual([]);
  expect(panes()[0]!.text).toBe("★3 ex");
});

it("highlights nothing when the option is off, and a price nearly nobody asks says so", async () => {
  highlight = false;
  send("settings-changed", { ...(await app.invoke("get_settings")) });
  search = async () => ({ id: "q", total: 2, result: ["a", "b"] });
  await show();
  await press();
  expect(panes()[1]!.text).toMatch(/2 listings · 900 Divine$/);
  expect(panes().some((p) => /\bbest\b/.test(String(p.props.class)))).toBe(false);
  expect(panes().map((p) => /\bgood\b/.test(String(p.props.class)))).toEqual([false, true]);
});

it("names poe.ninja in the header alone in the Wraeclast theme", async () => {
  const before = shownTheme.value;
  shownTheme.value = "wraeclast";
  try {
    await show();
    expect(panes().map((p) => p.text)).toEqual(["Verisium Pile3 ex", "Skyfalllvl 20See the price"]);
    expect(panel().text).toContain("poe.ninja · 12 min ago");
  } finally { shownTheme.value = before; }
});

it("has no such button for a single gem", async () => {
  await show();
  expect(root.all("div", "all")).toEqual([]);
});

it.each([
  ["searching", () => new Promise(() => {}), "Searching…", true],
  ["no listing", async () => ({ id: "q", total: 0, result: [] }), "no listing", false],
  ["an error", async () => { throw "boom"; }, "search failed: try again", false],
] as const)("says it in the pane, without moving: %s", async (_, answer, text, busy) => {
  search = answer as () => Promise<unknown>;
  await show();
  const before = { ...style(panel()) };
  await press();
  expect(panes()[1]!.text).toBe(`Skyfalllvl 20${text}`);
  expect(calls("label_buttons").pop()).toMatchObject({ busy });
  expect({ ...style(panel()) }).toEqual(before);
});

it("never covers the rewards when the game ends close to the window", async () => {
  const at = async (x: number) => { await show({ ...COLUMN, x, left: x - 480 }); const s = style(panel()); return { left: parseFloat(s.left!), width: (natural * parseFloat(s.fontSize!)) / (63 * 0.3) }; };
  // Some room: smaller, still past the window.
  const some = await at(2560 - 220);
  expect(some.left).toBe(2340);
  expect(some.left + some.width).toBeLessThanOrEqual(2560);
  // None: before the rewards' texts.
  const none = await at(2560 - 60);
  expect(none.left + none.width).toBeLessThanOrEqual(2560 - 60 - 480);
  expect(none.left).toBeGreaterThan(0);
});

it("takes the background chosen, at the overlay's opacity, and gives it back", async () => {
  own = "#ffffff";
  send("settings-changed", { ...(await app.invoke("get_settings")) });
  await show();
  expect(style(panel())).toMatchObject({ background: "rgb(255 255 255 / 0.6)", "--text": "#000000" });
  own = "";
  send("settings-changed", { ...(await app.invoke("get_settings")) });
  await flush();
  expect(style(panel()).background).toBeUndefined();
});
