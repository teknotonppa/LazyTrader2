import { describe, expect, it } from "vitest";
import { currencyValue, estimatePrice, pickUnit, type PricedListing, type Rates } from "./estimate";

/** 1 ex = 1, 1 chaos = 10 ex, 1 div = 300 ex. */
const RATES: Rates = { values: { "Orb of Annulment": 4 }, units: { exalted: 1, chaos: 10, divine: 300 } };
let n = 0;
const listing = (amount: number, currency = "exalted", instant = true, account = `seller${n++}`): PricedListing => ({ amount, currency, account, instant });

describe("estimatePrice", () => {
  it("reads every currency the rates know, by unit or by name", () => {
    expect(currencyValue("divine", RATES)).toBe(300);
    expect(currencyValue("annul", RATES)).toBe(4);
    expect(currencyValue("mirror", RATES)).toBeUndefined();
  });

  it("gives the middle of the 5 cheapest, in the primary currency, and their range", () => {
    const e = estimatePrice([listing(5), listing(1, "chaos"), listing(12), listing(15), listing(20), listing(1, "divine")], RATES)!;
    expect(e).toMatchObject({ value: 12, low: 5, high: 20, used: 5 });
  });

  it("counts a seller once", () => {
    const e = estimatePrice([listing(5, "exalted", true, "A#1"), listing(6, "exalted", true, "a#1"), listing(10)], RATES)!;
    expect(e.flags).toEqual({ 1: "seller" });
    expect(e.used).toBe(2);
  });

  it("leaves out a far cheaper In Person listing, not an Instant Buyout one", () => {
    const rest = [listing(20), listing(22), listing(25), listing(30)];
    const fake = estimatePrice([listing(2, "exalted", false), ...rest], RATES)!;
    expect(fake.flags).toEqual({ 0: "cheap" });
    expect(fake.low).toBe(20);
    const real = estimatePrice([listing(2, "exalted", true), ...rest], RATES)!;
    expect(real.flags).toEqual({});
    expect(real.low).toBe(2);
  });

  it("gives nothing without a price it can read", () => {
    expect(estimatePrice([listing(1, "mirror")], RATES)).toBeUndefined();
    expect(estimatePrice([], RATES)).toBeUndefined();
  });

  it("shows a value in the biggest unit it is at least 1 of", () => {
    const units = [{ id: "exalted", value: 1 }, { id: "divine", value: 300 }];
    expect(pickUnit(600, units)?.id).toBe("divine");
    expect(pickUnit(40, units)?.id).toBe("exalted");
    expect(pickUnit(0.5, units)?.id).toBe("exalted");
  });
});
