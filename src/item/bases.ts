// Levelling: the bases of the same kind that drop later and are better (a weapon's base physical
// DPS, an armour's base defences), so you know which area level brings a better base (an item's
// level is its area's, a base drops from its own level).

import type { ModData } from "./possible-mods";

export interface WeaponBase {
  name: string;
  /** Drop level: the first area level it can drop in. */
  level: number;
  /** The base's physical DPS, before any modifier. */
  dps: number;
  attacksPerSecond: number;
  critChance?: number;
}

export type DefenceKey = "armour" | "evasion" | "energyShield";
const DEFENCE_KEYS: DefenceKey[] = ["armour", "evasion", "energyShield"];

export interface ArmourBase {
  name: string;
  level: number;
  /** The base's defences, before any modifier or quality. */
  defences: Partial<Record<DefenceKey, number>>;
}

/** `gain`: how much better than the item's base, in % (a weapon's DPS, an armour's defences on average). */
export type BaseLadder =
  | { kind: "weapon"; current: WeaponBase; better: (WeaponBase & { gain: number })[] }
  | { kind: "armour"; current: ArmourBase; better: (ArmourBase & { gain: number })[] };

/** Bases that don't drop as such: runeforged ones (crafted from a base), test ones. */
const special = (name: string, tags: string[]) => tags.includes("runeforged") || tags.includes("not_for_sale") || name.startsWith("[DNT]");

function weaponBase(name: string, data: ModData): WeaponBase | undefined {
  const b = data.bases[name];
  const p = b?.props;
  if (!b || !p?.physical || !p.attacksPerSecond || !b.tags?.includes("weapon")) return undefined;
  const dps = ((p.physical[0] + p.physical[1]) / 2) * p.attacksPerSecond;
  return { name, level: b.level ?? 1, dps, attacksPerSecond: p.attacksPerSecond, critChance: p.critChance };
}

function armourBase(name: string, data: ModData): ArmourBase | undefined {
  const b = data.bases[name];
  if (!b?.tags?.includes("armour")) return undefined;
  const defences: ArmourBase["defences"] = {};
  for (const k of DEFENCE_KEYS) if (b.props?.[k]) defences[k] = b.props[k];
  return Object.keys(defences).length ? { name, level: b.level ?? 1, defences } : undefined;
}

/** The later bases of the same item class, as `read` gives them (normal drops only), by drop level. */
function laterBases<T extends { level: number }>(baseName: string, current: T, data: ModData, read: (name: string) => T | undefined): T[] {
  const itemClass = data.bases[baseName].itemClass;
  return Object.entries(data.bases)
    .filter(([name, b]) => name !== baseName && b.itemClass === itemClass && !special(name, b.tags ?? []))
    .map(([name]) => read(name))
    .filter((b): b is T => !!b && b.level > current.level)
    .sort((a, b) => a.level - b.level);
}

/** From bases by drop level: each one better than the best before it (`ratio` to the item's base), up to `count`. */
function climb<T>(bases: T[], ratio: (b: T) => number, count: number): (T & { gain: number })[] {
  const out: (T & { gain: number })[] = [];
  let best = 1;
  for (const b of bases) {
    if (out.length >= count) break;
    const r = ratio(b);
    if (r <= best) continue;
    best = r;
    out.push({ ...b, gain: Math.round((r - 1) * 100) });
  }
  return out;
}

/**
 * The base's next upgrades, up to `count`: later bases of its kind (same item class), each better
 * than the best before it. A weapon by its base physical DPS; an armour piece by its defences,
 * against bases with the same ones only (Armour and Energy Shield against Armour and Energy
 * Shield). Undefined for other bases.
 */
export function betterBases(baseName: string, data: ModData, count = 3): BaseLadder | undefined {
  const weapon = weaponBase(baseName, data);
  if (weapon) {
    const sorted = laterBases(baseName, weapon, data, (n) => weaponBase(n, data)).sort((a, b) => a.level - b.level || b.dps - a.dps);
    return { kind: "weapon", current: weapon, better: climb(sorted, (b) => b.dps / weapon.dps, count) };
  }
  const armour = armourBase(baseName, data);
  if (armour) {
    const keys = Object.keys(armour.defences) as DefenceKey[];
    const same = (b: ArmourBase) => {
      const own = Object.keys(b.defences);
      return own.length === keys.length && keys.every((k) => b.defences[k]);
    };
    // The defences' average growth: an Armour/Energy Shield base counts both alike.
    const ratio = (b: ArmourBase) => keys.reduce((s, k) => s + b.defences[k]! / armour.defences[k]!, 0) / keys.length;
    const sorted = laterBases(baseName, armour, data, (n) => armourBase(n, data))
      .filter(same)
      .sort((a, b) => a.level - b.level || ratio(b) - ratio(a));
    return { kind: "armour", current: armour, better: climb(sorted, ratio, count) };
  }
  return undefined;
}
