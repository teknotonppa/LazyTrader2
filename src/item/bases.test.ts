import { describe, expect, it } from "vitest";
import modData from "../data/mod-data.json";
import type { ModData } from "./possible-mods";
import { betterBases } from "./bases";

const data = modData as unknown as ModData;

describe("betterBases", () => {
  it("gives the next spears that drop later and hit harder, with their gain", () => {
    // Hunting Spear (level 10): 10-17 at 1.55 = 20.9 base DPS.
    const ladder = betterBases("Hunting Spear", data)!;
    expect(ladder.current).toMatchObject({ name: "Hunting Spear", level: 10 });
    expect(ladder.current.dps).toBeCloseTo(20.93, 1);
    // Winged Spear (16): 12-23 at 1.6 = 28 (+34%); War Spear (21): 16-27 at 1.55 = 33.3 (+59%);
    // Forked Spear (26): 12-35 at 1.55 = 36.4 (+74%).
    expect(ladder.better.map((b) => [b.name, b.level, b.gain])).toEqual([
      ["Winged Spear", 16, 34],
      ["War Spear", 21, 59],
      ["Forked Spear", 26, 74],
    ]);
  });

  it("leaves out runeforged bases and skips a later base that hits softer", () => {
    const ladder = betterBases("Hardwood Spear", data, 20)!;
    const names = ladder.better.map((b) => b.name);
    expect(names.some((n) => /Runeforged|Runemastered|\[DNT\]/.test(n))).toBe(false);
    for (let i = 1; i < ladder.better.length; i++) {
      expect(ladder.better[i].level).toBeGreaterThanOrEqual(ladder.better[i - 1].level);
      expect(ladder.better[i].dps).toBeGreaterThan(ladder.better[i - 1].dps);
    }
  });

  it("gives nothing for a base that isn't an attack weapon", () => {
    expect(betterBases("Utility Wraps", data)).toBeUndefined();
    expect(betterBases("No Such Base", data)).toBeUndefined();
  });
});
