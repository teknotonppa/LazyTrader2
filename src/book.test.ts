import { expect, it } from "vitest";
import { thousands } from "./book";

it("writes a stock as the game does", () => {
  expect(thousands(22)).toBe("22");
  expect(thousands(2261)).toBe("2 261");
  expect(thousands(29563)).toBe("29 563");
  expect(thousands(1234567)).toBe("1 234 567");
  expect(thousands(null)).toBe("?");
});
