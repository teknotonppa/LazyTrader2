// @vitest-environment view
// LazyTrader 2: the market panel, what to buy with a budget.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";
import mainView from "../views/MainView.vue?raw";
import { click, createViewApp, enter, ViewNode } from "./view-nodes";

const stub = vi.hoisted(() => {
  const kept: Record<string, string> = {};
  vi.stubGlobal("window", { addEventListener() {} });
  vi.stubGlobal("localStorage", { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => { kept[k] = v; } });
  return { invoke: vi.fn(), kept };
});
vi.mock("@tauri-apps/api/core", () => ({ invoke: stub.invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));
vi.mock("../prices", () => ({ resolveLeague: async (setting: string) => setting || "Current" }));
const { default: FlipPanel } = await import("./FlipPanel.vue");
const { exchangeState, resetExchange, setBudget } = await import("../exchange");

beforeAll(() => { vi.stubGlobal("document", { activeElement: null }); });
afterAll(() => { vi.unstubAllGlobals(); });

/** 7.5 ex each, sold for 1 Chaos worth 16 ex. */
const essence = {
  id: "e", name: "Greater Essence of Haste", buyIn: "exalted", buyPrice: 7.5, buyPriceEx: 7.5, sellIn: "chaos", sellPrice: 1, sellPriceEx: 16, sellPriceLast: 1,
  gap: 1.13, held: 6, hours: 6, buyUnitsPerHour: 900, sellUnitsPerHour: 900, confidence: "high", gaps: [0.9, 1, 1, 1.1, 1.13, 1.13],
};
const thisHour = () => Math.floor(Date.now() / 3_600_000) * 3600;
function answer(latestHour: number) {
  stub.invoke.mockImplementation(async (command: string) => (command === "exchange_sync" ? { fetched: 1, latestHour } : command === "exchange_flips" ? [essence] : []));
}
function open(league = "L", bookKey: string | undefined = "Alt + X") {
  const root = new ViewNode("root");
  const app = createViewApp(FlipPanel, { league, bookKey });
  const problems: string[] = [];
  app.config.warnHandler = (message) => problems.push(message);
  app.config.errorHandler = (error) => problems.push(String(error));
  app.mount(root);
  return { root, problems, close: () => app.unmount() };
}
const refresh = async (root: ViewNode) => {
  await click(root.all("button", "refresh")[0]!);
  await vi.waitFor(() => expect(exchangeState.busy).toBe(false));
  await nextTick();
};

describe("the market panel", () => {
  beforeEach(() => {
    stub.invoke.mockReset();
    resetExchange();
    setBudget("exalted", 30);
    setBudget("gold", 20_000);
  });

  it("asks for a refresh first, then says what to buy, for how much and what it makes", async () => {
    answer(thisHour() - 3600);
    const { root, problems, close } = open();
    expect(root.text).toContain("Press Refresh to get the newest prices.");
    await refresh(root);
    const flip = root.all("details", "flip")[0]!;
    expect(flip.all("span", "name")[0]!.text.replace(/\s+/g, " ")).toBe("Buy 4 × Greater Essence of Haste");
    expect(flip.all("div", "step").map((s) => s.all("p").map((p) => p.text))).toEqual([
      ["I want4 Greater Essence of Haste", "I have30 Exalted Orb"],
      ["I want4 Chaos Orb", "I have4 Greater Essence of Haste"],
    ]);
    expect(root.all("p", "total")[0]!.text).toContain("+34");
    expect(root.text).toContain("You end up with 4 × Chaos Orb");
    expect(root.text).toContain("press Alt + X to check");
    expect(root.text).not.toContain("h old");
    expect(problems).toEqual([]);
    close();
  });

  it("plans again for another budget and remembers it", async () => {
    answer(thisHour() - 3600);
    const { root, close } = open();
    await refresh(root);
    await enter(root.all("input")[0]!, "1 5");
    expect(root.text).toContain("You end up with 2 × Chaos Orb");
    expect(JSON.parse(stub.kept["lazytrader.flipBudget"]!)).toEqual({ exalted: 15, gold: 20_000 });
    await enter(root.all("input")[1]!, "");
    expect(root.text).toContain("No flip fits this budget.");
    close();
  });

  it("says when the prices are old, and empties them for another league", async () => {
    answer(thisHour() - 5 * 3600);
    const first = open();
    await refresh(first.root);
    expect(first.root.text).toContain("These prices are 4 h old.");
    first.close();
    const other = open("Another");
    expect(other.root.all("details", "flip")).toEqual([]);
    expect(other.root.text).toContain("Press Refresh to get the newest prices.");
    other.close();
  });

  it("speaks of the order book's shortcut only where there is one", async () => {
    answer(thisHour() - 3600);
    const { root, close } = open("L", "");
    await refresh(root);
    expect(root.text).toContain("open the sell order in game and check that the price still holds.");
    expect(root.text).not.toContain("press");
    close();
  });

  it("is opened from the main window by anyone; the order book's shortcut is the admin's", () => {
    expect(mainView).toMatch(/<button class="wealth-access" @click="openFlips\(\)">/);
    expect(mainView).toContain('<FlipPanel v-else-if="flipsOpen && settings"');
    expect(mainView).toContain(`:book-key="settings.admin ? settings.shortcuts.bookRead.label : ''"`);
  });
});
