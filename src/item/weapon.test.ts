import { describe, expect, it } from "vitest";
import crossbow from "./fixtures/rare-crossbow.txt?raw";
import sword from "./fixtures/magic-sword.txt?raw";
import gloves from "./fixtures/rare-gloves.txt?raw";
import longsword from "./fixtures/rare-longsword.txt?raw";
import { parseItem } from "./parser";
import { physicalDpsWith, weaponDps } from "./weapon";

describe("weapon DPS", () => {
  it("adds up physical and elemental hits times attack speed", () => {
    const dps = weaponDps(parseItem(crossbow)!)!;
    // (28+113)/2 × 1.55 ; ((9+9)/2 + (2+38)/2) × 1.55
    expect(dps.physical).toBeCloseTo(109.275);
    expect(dps.elemental).toBeCloseTo(44.95);
    expect(dps.chaos).toBe(0);
    expect(dps.total).toBeCloseTo(154.225);
    expect(dps.physicalAtQ20).toBeCloseTo(109.275 * 1.2);
  });

  it("reads one line per element", () => {
    const dps = weaponDps(parseItem(sword)!)!;
    expect(dps.physical).toBeCloseTo(61 * 1.15);
    expect(dps.elemental).toBeCloseTo(28 * 1.15);
  });

  it("scales physical DPS to 20% quality, quality apart from increased physical damage", () => {
    // Line ends first: a checkout may store the fixture with Windows line ends (CRLF).
    const text = sword
      .replace(/\r/g, "")
      .replace("Item Class: Two Hand Swords\nRarity: Magic", "Item Class: Two Hand Swords\nRarity: Magic")
      .replace("--------\nPhysical Damage: 49-73", "--------\nQuality: +10% (augmented)\nPhysical Damage: 49-73\nChaos Damage: 10-20 (augmented)")
      .replace("+3 to Level of all Melee Skills", "+3 to Level of all Melee Skills\n{ Prefix Modifier \"Cruel\" (Tier: 5) — Damage, Physical, Attack }\n90(85-109)% increased Physical Damage");
    const dps = weaponDps(parseItem(text)!)!;
    expect(dps.chaos).toBeCloseTo(15 * 1.15);
    // 10% quality now, 90% increased: as the trade site counts it, quality multiplies on its own.
    expect(dps.physicalAtQ20).toBeCloseTo((dps.physical * 120) / 110);
  });

  it("reads a French copy", () => {
    const fr = "Classe d'objet : Arbalètes\nRareté : Rare\nNoyau\nArbalète\n--------\nDégâts physiques : 28-113\nDégâts élémentaires : 9-9 (augmented), 2-38 (augmented)\nAttaques par seconde : 1,55\n--------\nNiveau de l'objet : 77";
    expect(weaponDps(parseItem(fr)!)!.total).toBeCloseTo(154.225);
  });

  it("is absent for armour", () => {
    expect(weaponDps(parseItem(gloves)!)).toBeUndefined();
  });
});

describe("physical DPS with runes", () => {
  it("adds the runes' increased physical damage to the weapon's own", () => {
    const item = parseItem(longsword)!;
    expect(weaponDps(item)!.physical).toBeCloseTo(242.5);
    const dps = physicalDpsWith(item, 112, 36)!;
    // 242.5 × (100 + 112 + 36) / (100 + 112); quality 0 → ×1.2 at 20%.
    expect(dps.physical).toBeCloseTo(283.68, 1);
    expect(dps.physicalAtQ20).toBeCloseTo(340.42, 1);
    expect(dps.total).toBeCloseTo(dps.physical);
  });

  it("keeps the elemental and chaos DPS", () => {
    const dps = physicalDpsWith(parseItem(crossbow)!, 0, 20)!;
    expect(dps.physical).toBeCloseTo(109.275 * 1.2);
    expect(dps.elemental).toBeCloseTo(44.95);
    expect(dps.total).toBeCloseTo(109.275 * 1.2 + 44.95);
  });

  it("has no 20% quality value on a weapon that has it already", () => {
    const text = longsword.replace(/\r/g, "").replace("--------\nPhysical Damage:", "--------\nQuality: +20% (augmented)\nPhysical Damage:");
    const dps = physicalDpsWith(parseItem(text)!, 112, 36)!;
    expect(dps.physicalAtQ20).toBeUndefined();
    expect(dps.physical).toBeCloseTo(283.68, 1);
  });

  it("is absent for armour", () => {
    expect(physicalDpsWith(parseItem(gloves)!, 0, 20)).toBeUndefined();
  });
});
