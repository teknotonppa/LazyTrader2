import { describe, expect, it } from "vitest";
import { planFlips, type Flip } from "./flip-plan";

const FEES = { "Chaos Orb": 160, "Divine Orb": 800, A: 100, B: 100, C: 100, D: 100, E: 100, F: 100 };
/** Bought at 10 ex, sold at 1 Chaos worth 20 ex: +100 %. */
const flip = (name: string, more: Partial<Flip> = {}): Flip => ({
  id: name, name, buyIn: "exalted", buyPrice: 10, sellIn: "chaos", sellPrice: 1, sellPriceEx: 20, sellPriceLast: 1, gap: 1,
  held: 6, hours: 6, buyUnitsPerHour: 200, sellUnitsPerHour: 200, gaps: [1, 1, 1, 1, 1, 1], ...more,
});

describe("what to buy with a budget", () => {
  it("buys whole amounts within the Exalted and the gold", () => {
    const [p] = planFlips([flip("A")], 35, 10_000, FEES);
    // 3 items for 30 ex, sold for 3 Chaos (60 ex); gold 3 × 100 + 3 × 160.
    expect(p).toMatchObject({ count: 3, cost: 30, receive: 3, receiveEx: 60, gold: 780, profit: 30, confidence: "high", trend: "steady" });
    expect(planFlips([flip("A")], 1000, 600, FEES)[0]).toMatchObject({ count: 2, gold: 520 });
  });

  it("rounds against itself: enough items for a whole Divine", () => {
    const d = flip("A", { sellIn: "divine", sellPrice: 0.0965, sellPriceEx: 31.9, sellPriceLast: 0.0965, buyPrice: 13.2, gap: 1.42, gaps: [1.42] });
    const [p] = planFlips([d], 200, 10_000, FEES);
    expect(p).toMatchObject({ count: 11, cost: 146, receive: 1, gold: 1900 });
  });

  it("asks less when the last hour's gap was smaller", () => {
    const [p] = planFlips([flip("A", { gaps: [1, 1, 1, 1, 1, 0.5] })], 100, 10_000, FEES);
    // 0.75 Chaos each: 8 items for 6 Chaos.
    expect(p).toMatchObject({ count: 8, receive: 6, profit: 40, trend: "closing" });
    expect(planFlips([flip("A", { gaps: [1, 1, 1, 1, 1, 0.2] })], 100, 10_000, FEES)).toEqual([]);
  });

  it("asks at most the last hour's price, also when the gap grew because the buy price fell", () => {
    const [p] = planFlips([flip("A", { sellPriceLast: 0.75, gaps: [1, 1, 1, 1, 1, 2] })], 100, 10_000, FEES);
    expect(p).toMatchObject({ count: 8, receive: 6, profit: 40 });
    // A last hour dearer than usual promises nothing more.
    expect(planFlips([flip("A", { sellPriceLast: 2 })], 35, 10_000, FEES)[0]).toMatchObject({ count: 3, receive: 3 });
    // Too little left of the gap.
    expect(planFlips([flip("A", { sellPriceLast: 0.55 })], 100, 10_000, FEES)).toEqual([]);
  });

  it("takes at most 15 % of an hour's trades", () => {
    expect(planFlips([flip("A", { sellUnitsPerHour: 40 })], 1000, 100_000, FEES)[0]).toMatchObject({ count: 6, confidence: "medium" });
  });

  it("leaves out what isn't safe to suggest", () => {
    const out = [
      flip("A", { held: 5 }), flip("A", { hours: 5, held: 5 }), flip("A", { buyUnitsPerHour: 29 }), flip("A", { gap: 2, gaps: [2] }),
      flip("A", { buyIn: "chaos" }), flip("A", { sellIn: "exalted" }), flip("No fee known"),
      flip("A", { buyPrice: 1, sellPriceEx: 2, buyUnitsPerHour: 99 }),
    ];
    for (const f of out) expect(planFlips([f], 1000, 100_000, FEES), JSON.stringify(f)).toEqual([]);
    expect(planFlips([flip("A")], 0, 1000, FEES)).toEqual([]);
    expect(planFlips([flip("A")], 1000, Number.NaN, FEES)).toEqual([]);
  });

  it("makes at most five flips, each item once, within the budget", () => {
    const all = ["A", "B", "C", "D", "E", "F"].flatMap((n) => [flip(n), flip(n, { sellIn: "divine", sellPrice: 0.0625, sellPriceLast: 0.0625 })]);
    const plan = planFlips(all, 10_000, 1_000_000, FEES);
    expect(plan).toHaveLength(5);
    expect(new Set(plan.map((p) => p.flip.id)).size).toBe(5);
    const small = planFlips(all, 100, 3000, FEES);
    expect(small.reduce((n, p) => n + p.cost, 0)).toBeLessThanOrEqual(100);
    expect(small.reduce((n, p) => n + p.gold, 0)).toBeLessThanOrEqual(3000);
  });

  it("spreads the Exalted unless one flip earns clearly more", () => {
    expect(planFlips([flip("A"), flip("B"), flip("C")], 100, 100_000, FEES).length).toBeGreaterThan(1);
    // Only one to buy: the whole budget may go to it.
    expect(planFlips([flip("A")], 100, 100_000, FEES)[0]).toMatchObject({ count: 10 });
  });
});
