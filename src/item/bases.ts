// Levelling: the bases of the same weapon kind that drop later and hit harder, so you know which
// area level brings a better base (an item's level is its area's, a base drops from its own level).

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

export interface BaseLadder {
  current: WeaponBase;
  /** The next bases up, each hitting harder than the one before (by drop level). */
  better: (WeaponBase & { gain: number })[];
}

/** Bases that don't drop as such: runeforged ones (crafted from a base), test ones. */
const special = (name: string, tags: string[]) => tags.includes("runeforged") || tags.includes("not_for_sale") || name.startsWith("[DNT]");

function weaponBase(name: string, data: ModData): WeaponBase | undefined {
  const b = data.bases[name];
  const p = b?.props;
  if (!b || !p?.physical || !p.attacksPerSecond || !b.tags?.includes("weapon")) return undefined;
  const dps = ((p.physical[0] + p.physical[1]) / 2) * p.attacksPerSecond;
  return { name, level: b.level ?? 1, dps, attacksPerSecond: p.attacksPerSecond, critChance: p.critChance };
}

/**
 * The weapon base's next upgrades: later bases of its kind (same item class), each with more base
 * physical DPS than the best before it, up to `count`. Undefined for a base that isn't a weapon.
 */
export function betterBases(baseName: string, data: ModData, count = 3): BaseLadder | undefined {
  const current = weaponBase(baseName, data);
  if (!current) return undefined;
  const itemClass = data.bases[baseName].itemClass;
  const others = Object.entries(data.bases)
    .filter(([name, b]) => name !== baseName && b.itemClass === itemClass && !special(name, b.tags ?? []))
    .map(([name]) => weaponBase(name, data))
    .filter((b): b is WeaponBase => !!b && b.level > current.level)
    .sort((a, b) => a.level - b.level || b.dps - a.dps);
  const better: BaseLadder["better"] = [];
  let best = current.dps;
  for (const b of others) {
    if (better.length >= count) break;
    if (b.dps <= best) continue;
    best = b.dps;
    better.push({ ...b, gain: Math.round((b.dps / current.dps - 1) * 100) });
  }
  return { current, better };
}
