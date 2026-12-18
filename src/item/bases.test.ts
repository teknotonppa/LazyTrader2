import { describe, expect, it } from "vitest";
import modData from "../data/mod-data.json";
import type { ModData } from "./possible-mods";
import { betterBases } from "./bases";

const data = modData as unknown as ModData;

describe("betterBases", () => {
  it("gives the next spears that drop later and hit harder, with their gain", () => {
    // Hunting Spear (level 10): 10-17 at 1.55 = 20.9 base DPS.
    const ladder = betterBases("Hunting Spear", data)!;
    if (ladder.kind !== "weapon") throw new Error("a weapon");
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
    if (ladder.kind !== "weapon") throw new Error("a weapon");
    const names = ladder.better.map((b) => b.name);
    expect(names.some((n) => /Runeforged|Runemastered|\[DNT\]/.test(n))).toBe(false);
    for (let i = 1; i < ladder.better.length; i++) {
      expect(ladder.better[i].level).toBeGreaterThanOrEqual(ladder.better[i - 1].level);
      expect(ladder.better[i].dps).toBeGreaterThan(ladder.better[i - 1].dps);
    }
  });

  it("gives the next armour pieces with more of the same defences", () => {
    // Iron Cuirass (11): 115 Armour. Raider Plate (16): 150 (+30%), Maraketh Cuirass (20): 178
    // (+55%), Steel Plate (27): 228 (+98%).
    const ladder = betterBases("Iron Cuirass", data)!;
    expect(ladder.kind).toBe("armour");
    expect(ladder.better.map((b) => [b.name, b.level, b.gain])).toEqual([
      ["Raider Plate", 16, 30],
      ["Maraketh Cuirass", 20, 55],
      ["Steel Plate", 27, 98],
    ]);
  });

  it("compares a hybrid armour with the same hybrids only, by its defences on average", () => {
    // Pelt Mantle (10): 59 Armour, 24 Energy Shield. Mail Vestments (16): 83 and 30, (+41% + 25%) / 2.
    const ladder = betterBases("Pelt Mantle", data)!;
    if (ladder.kind !== "armour") throw new Error("an armour");
    expect([ladder.better[0].name, ladder.better[0].level, ladder.better[0].gain]).toEqual(["Mail Vestments", 16, 33]);
    for (const b of ladder.better) expect(Object.keys(b.defences).sort()).toEqual(["armour", "energyShield"]);
  });

  it("gives nothing for a base with neither damage nor defences", () => {
    expect(betterBases("Garment", data)).toBeUndefined();
    expect(betterBases("No Such Base", data)).toBeUndefined();
  });
});
