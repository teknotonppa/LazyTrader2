import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
const resolveLeague = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("./prices", () => ({ resolveLeague }));

import { DEFAULT_FEES, byGold, exchangeState, flipEconomics, refreshExchange, resetExchange } from "./exchange";

describe("a flip's gold, Exalted back to Exalted", () => {
  const essence = { name: "Greater Essence of Haste", buyIn: "exalted", buyPrice: 7.87, buyPriceEx: 7.87, sellIn: "chaos", sellPrice: 1.04, sellPriceEx: 16.1 } as const;

  it("adds the item's fee, the sell currency's fee and the Exalted asked for it back", () => {
    // 500 for the essence, 1.04 × 160 for the Chaos, 16.1 × 120 to turn the Chaos back into Exalted.
    const f = flipEconomics(essence, DEFAULT_FEES);
    expect(f.profitEx).toBeCloseTo(8.23);
    expect(f.gold).toBeCloseTo(2598.4);
    expect(f.exPer1000Gold).toBeCloseTo(3.167, 2);
    expect(f.missing).toBeUndefined();
  });

  it("buys with another currency after asking for it with Exalted", () => {
    const viaChaos = { ...essence, buyIn: "chaos", buyPrice: 0.5, buyPriceEx: 7.7, sellIn: "exalted", sellPrice: 16.1, sellPriceEx: 16.1 } as const;
    // 0.5 × 160 for the Chaos to buy with, 500 for the essence, 16.1 × 120 for the Exalted it sells for.
    expect(flipEconomics(viaChaos, DEFAULT_FEES).gold).toBeCloseTo(2512);
  });

  it("names the first fee not known yet", () => {
    const f = flipEconomics({ ...essence, name: "Artificer's Orb" }, DEFAULT_FEES);
    expect(f.gold).toBeUndefined();
    expect(f.exPer1000Gold).toBeUndefined();
    expect(f.missing).toBe("Artificer's Orb");
    expect(flipEconomics({ ...essence, sellIn: "divine", sellPrice: 0.05 }, DEFAULT_FEES).missing).toBe("Divine Orb");
    expect(flipEconomics({ ...essence, name: "Artificer's Orb" }, { ...DEFAULT_FEES, "Artificer's Orb": 100 }).missing).toBeUndefined();
  });

  it("puts the flips with known gold first, best Exalted per gold first", () => {
    const known = { ...essence, id: "a" };
    const better = { ...essence, id: "b", buyPrice: 5, buyPriceEx: 5 };
    const unknown = { ...essence, id: "c", name: "Artificer's Orb" };
    expect(byGold([unknown, known, better], DEFAULT_FEES).map((c) => c.id)).toEqual(["b", "a", "c"]);
  });
});

const cand = (name: string) => ({ id: name, name });

describe("the candidate list", () => {
  beforeEach(() => {
    invoke.mockReset();
    resolveLeague.mockReset();
    resetExchange();
  });

  it("belongs to the league resolved when the refresh started", async () => {
    resolveLeague.mockResolvedValue("Fate of the Vaal");
    invoke.mockImplementation(async (cmd: string) => (cmd === "exchange_sync" ? { fetched: 1, latestHour: 3600 } : [cand("a")]));
    await refreshExchange("");
    expect(resolveLeague).toHaveBeenCalledWith("");
    expect(invoke).toHaveBeenCalledWith("exchange_sync", { league: "Fate of the Vaal", hours: 12 });
    expect(exchangeState.league).toBe("Fate of the Vaal");
    expect(exchangeState.candidates).toHaveLength(1);
    expect(invoke).toHaveBeenCalledWith("exchange_flips", { league: "Fate of the Vaal", hours: 6 });
    expect(exchangeState.flips).toHaveLength(1);
    expect(exchangeState.busy).toBe(false);
    resetExchange();
    expect(exchangeState.flips).toEqual([]);
  });

  it("shows a league that can't be resolved as the error", async () => {
    resolveLeague.mockRejectedValue(new Error("offline"));
    await refreshExchange("");
    expect(exchangeState.error).toContain("offline");
    expect(exchangeState.busy).toBe(false);
    expect(invoke).not.toHaveBeenCalled();
  });

  it("drops a refresh that finishes after the league changed", async () => {
    resolveLeague.mockResolvedValue("Old");
    let release: (v: unknown) => void = () => {};
    invoke.mockImplementation((cmd: string) =>
      cmd === "exchange_sync" ? new Promise((r) => (release = r)) : Promise.resolve([cand("old")]),
    );
    const running = refreshExchange("Old");
    await vi.waitFor(() => expect(invoke).toHaveBeenCalled());
    resetExchange("New");
    release({ fetched: 1, latestHour: 7200 });
    await running;
    expect(exchangeState.candidates).toEqual([]);
    expect(exchangeState.latestHour).toBeNull();
    expect(exchangeState.league).toBe("");
    expect(exchangeState.busy).toBe(false);
  });

  it("keeps the stored list visible when the sync fails", async () => {
    resolveLeague.mockResolvedValue("Std");
    invoke.mockImplementation(async (cmd: string) => {
      if (cmd === "exchange_sync") throw new Error("429");
      return [cand("stored")];
    });
    await refreshExchange("Std");
    expect(exchangeState.error).toContain("429");
    expect(exchangeState.candidates).toHaveLength(1);
    expect(exchangeState.busy).toBe(false);
  });

  it("survives the stored list failing too", async () => {
    resolveLeague.mockResolvedValue("Std");
    invoke.mockRejectedValue(new Error("db"));
    await refreshExchange("Std");
    expect(exchangeState.error).toContain("db");
    expect(exchangeState.candidates).toEqual([]);
    expect(exchangeState.busy).toBe(false);
  });
});
