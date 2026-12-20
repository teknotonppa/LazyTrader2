import { describe, expect, it } from "vitest";
import { dataOutdated, isNewer } from "./upstream";

describe("a newer LazyPoe2", () => {
  it("compares versions part by part, as numbers", () => {
    expect(isNewer("0.3.28", "0.3.27")).toBe(true);
    expect(isNewer("0.3.27", "0.3.27")).toBe(false);
    expect(isNewer("0.3.9", "0.3.10")).toBe(false);
    expect(isNewer("0.4.0", "0.3.27")).toBe(true);
    expect(isNewer("1.0", "0.9.9")).toBe(true);
  });
});

describe("dataOutdated", () => {
  it("is true when RePoE has a newer game version than the data in use", () => {
    expect(dataOutdated("1.0.0.6.0", "1.0.0.5.3")).toBe(true);
    expect(dataOutdated("1.0.0.5.3", "1.0.0.5.3")).toBe(false);
    expect(dataOutdated(null, "1.0.0.5.3")).toBe(false);
  });
});
