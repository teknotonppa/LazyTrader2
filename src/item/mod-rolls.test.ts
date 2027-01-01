import { expect, it } from "vitest";
import { splitRolls } from "./mod-rolls";

it("takes what a modifier can roll out of its line", () => {
  expect(splitRolls("Adds 17(12-19) to 30(22-32) Physical Damage to Attacks")).toEqual({ text: "Adds 17 to 30 Physical Damage to Attacks", rolls: "12–19, 22–32" });
  expect(splitRolls("16.3(13.1-18) Life Regeneration per second")).toEqual({ text: "16.3 Life Regeneration per second", rolls: "13.1–18" });
  expect(splitRolls("-12(-15--10)% to Chaos Resistance")).toEqual({ text: "-12% to Chaos Resistance", rolls: "-15–-10" });
});
it("leaves the other parentheses alone", () => {
  for (const line of ["Bleeding you inflict (4-5 seconds) lasts longer", "+1 Prefix Modifier allowed", "Grants Skill: Level 11 (Max) Spark"]) expect(splitRolls(line)).toEqual({ text: line, rolls: "" });
});
