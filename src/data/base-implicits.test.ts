// The implicits of the bases: the file has to follow mod-data.json, whose bases it is built from.
import { expect, it } from "vitest";
import implicits from "./base-implicits.json";
import data from "./mod-data.json";

it("has implicits with their ranges, for bases the app knows", () => {
  const bases: Record<string, string[]> = implicits.bases;
  expect(bases["Solar Amulet"]).toEqual(["+(10-15) to Spirit"]);
  expect(Object.keys(bases).length).toBeGreaterThan(300);
  expect(Object.keys(bases).filter((name) => !(name in data.bases))).toEqual([]);
  expect(Object.values(bases).flat().filter((text) => /[[\]|]/.test(text) || !text.trim())).toEqual([]);
});
