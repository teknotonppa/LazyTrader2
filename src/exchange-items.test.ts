import { expect, it, vi } from "vitest";

vi.mock("./prices", () => ({ resolveLeague: vi.fn() }));

import { exchangePicture, LISTED_FEES } from "./exchange-items";
import { DEFAULT_FEES } from "./exchange";

it("knows the gold of everything traded, as read in the game", () => {
  expect(Object.keys(LISTED_FEES).length).toBeGreaterThan(600);
  for (const [name, gold] of Object.entries(DEFAULT_FEES)) expect(LISTED_FEES[name], name).toBe(gold);
  expect(LISTED_FEES["Divine Orb"]).toBe(800);
});

it("gives pictures of the official CDN, none for an unknown item", () => {
  expect(exchangePicture("Chaos Orb")).toMatch(/^https:\/\/web\.poecdn\.com\/gen\/image\/.+\.png$/);
  expect(exchangePicture("Not an item")).toBeUndefined();
});
