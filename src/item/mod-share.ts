// How far each of the item's prefixes and suffixes is from the best roll possible on this base, all
// tiers together: +118 to maximum Life on boots whose best tier is (140-159) is 118 / 159 = 74%.
// It is only shown: neither the gear score nor the points read it.
//
// Nothing is guessed. A modifier has no share when its best roll isn't known for sure: a unique, an
// implicit, a modifier or a range the data doesn't have, a value outside its own tier's range (Sanctified,
// Vaal Orb…), or a stat the data doesn't tell the better direction of. A catalyst changes nothing: the
// game's copy gives the value and the range without its bonus, which is written apart in the header.

import { betterDirections, oneWay, plainLine, signOf, TRADE_OFF } from "./compare-benefit";
import { englishOrder, knownStat, statKey } from "./french";
import { bareLine } from "./game-words";
import type { ParsedItem, ParsedMod } from "./parser";
import { canSpawn, findBaseName, modPool, type ModData, type ModDef } from "./possible-mods";

export interface ValueShare {
  value: number;
  /** The best roll on this base, whatever the item level. */
  best: number;
  /** The best roll this item's level allows. Undefined: unknown level, or no tier that low. */
  reachable?: number;
  /** 0 to 1. */
  share: number;
  /** The best roll is the lowest one: the share is best / value. */
  lowerBetter?: boolean;
}
export interface ModShare {
  /** Average of the values' shares, rounded; 100 only when every value is the best one. */
  percent: number;
  /** The values counted, by line as shown. A number that is the same in every tier and roll isn't. */
  lines: { text: string; values: ValueShare[] }[];
}

type Range = [low: number, high: number];

const NUMBER = String.raw`[+-]?\d+(?:[.,]\d+)?`;
/** The numbers of a copied line, each with the range the game shows after it: "+118(100-119)". */
const ROLLS = new RegExp(String.raw`(${NUMBER})(?:\((${NUMBER})\s*[-–—]\s*(${NUMBER})\))?`, "g");
/** The numbers of the data's texts: "(100-119)", "+(100-119)", "35". */
const RANGES = new RegExp(String.raw`\(?(${NUMBER})(?:-(${NUMBER})\))?`, "g");
const number = (text: string) => Number(text.replace(",", "."));
/** Lowest first: "(40-36)% reduced" is written the other way round. */
const range = (a: number, b: number): Range => (a <= b ? [a, b] : [b, a]);
const rangesOf = (line: string): Range[] => [...line.matchAll(RANGES)].map((m) => range(number(m[1]!), number(m[2] ?? m[1]!)));
const within = (n: number, [low, high]: Range) => n >= low && n <= high;
const same = (a: Range, b: Range) => a[0] === b[0] && a[1] === b[1];

/** What a value is worth next to the best one: value / best, or best / value when lower is better. */
export function shareOf(value: number, best: number, higherBetter: boolean): number | undefined {
  // A zero or a negative end has no meaningful share; over the best one, the data is missing something.
  if (!(value > 0) || !(best > 0)) return undefined;
  const share = higherBetter ? value / best : best / value;
  return share <= 1 ? share : undefined;
}

/**
 * 1: the higher number is better; -1: the lower one; 0: not known. The game's data tells it (betterDirections).
 * Where it says nothing, a modifier alone on its line is a bonus ("40% chance to…"): more of it is better,
 * unless its words are a trade-off's ("converted", "costs"…).
 */
function directionsOf(key: string, alone: boolean, count: number, data: ModData): number[] {
  const told = betterDirections(oneWay(key), "gear", data);
  if (told) return told.map((way) => way * signOf(key));
  return Array.from({ length: count }, () => (alone && count === 1 && !TRADE_OFF.test(key) ? 1 : 0));
}

/** For each copied line, its place in the modifier's text: the game can show a hybrid's lines in another order. */
function linePlaces(def: ModDef, keys: string[]): number[] | undefined {
  const own = def.text.split("\n").map(statKey);
  if (own.length !== keys.length) return undefined;
  const places = keys.map((key) => own.indexOf(key));
  return places.includes(-1) || new Set(places).size !== places.length ? undefined : places;
}

function shareOfMod(mod: ParsedMod, item: ParsedItem, baseName: string, data: ModData): ModShare | undefined {
  if (mod.kind !== "prefix" && mod.kind !== "suffix") return undefined;
  const keys = mod.lines.map((line) => knownStat(bareLine(line), data, item) ?? statKey(bareLine(line)));
  const named = (pool: ModDef[]) => pool.filter((d) => d.kind === mod.kind && d.name === mod.name && linePlaces(d, keys));
  // The same tiers as the list of the hover text: a Desecrated-only modifier is compared with its own kind.
  let pool = modPool(baseName, data);
  let defs = named(pool);
  if (!defs.length) {
    pool = data.desecrated.filter((d) => canSpawn(d, data.bases[baseName]!));
    defs = named(pool);
  }
  // Some names are shared by several modifiers: one family, or none.
  if (!defs.length || new Set(defs.map((d) => d.type)).size > 1) return undefined;
  const tiers = pool.filter((d) => d.kind === mod.kind && d.type === defs[0]!.type);
  const places = tiers.map((d) => linePlaces(d, keys));
  // A tier worded otherwise ("an additional Projectile", without a number) can't be compared.
  if (places.some((p) => !p)) return undefined;
  const itemLevel = item.itemLevel;
  const allowed = tiers.map((d) => itemLevel !== undefined && (d.domain === "desecrated" || d.level <= itemLevel));

  const lines: ModShare["lines"] = [];
  for (const [row, line] of mod.lines.entries()) {
    const text = bareLine(line), key = keys[row]!;
    const rolls = englishOrder(line, [...text.matchAll(ROLLS)], data, key);
    const byTier = tiers.map((d, t) => rangesOf(d.text.split("\n")[places[t]![row]!]!));
    if (byTier.some((r) => r.length !== rolls.length)) return undefined;
    // Its own tier's ranges: today's, or those of an item from before a patch.
    const own = defs.flatMap((d) => {
      const at = linePlaces(d, keys)![row]!;
      return [d.text, ...(d.was ? [d.was] : [])].map((t) => rangesOf(t.split("\n")[at] ?? "")).filter((r) => r.length === rolls.length);
    });
    const shown = rolls.map((m) => (m[2] !== undefined && m[3] !== undefined ? range(number(m[2]), number(m[3])) : undefined));
    const known = own.some((ranges) => ranges.every((r, i) => (!shown[i] || same(r, shown[i]!)) && within(number(rolls[i]![1]!), r)));
    if (!known) return undefined;

    const better = directionsOf(key, mod.lines.length === 1, rolls.length, data);
    const values: ValueShare[] = [];
    for (const [i, roll] of rolls.entries()) {
      const all = byTier.map((r) => r[i]!);
      if (all.every((r) => r[0] === r[1] && same(r, all[0]!))) continue;
      const direction = better[i] ?? 0;
      if (!direction) return undefined;
      const bestOf = (ranges: Range[]) => (direction > 0 ? Math.max(...ranges.map((r) => r[1])) : Math.min(...ranges.map((r) => r[0])));
      const value = number(roll[1]!), best = bestOf(all);
      const share = shareOf(value, best, direction > 0);
      if (share === undefined) return undefined;
      const low = all.filter((_, t) => allowed[t]);
      values.push({ value, best, share, ...(low.length ? { reachable: bestOf(low) } : {}), ...(direction < 0 ? { lowerBetter: true } : {}) });
    }
    if (values.length) lines.push({ text: plainLine(line), values });
  }
  const shares = lines.flatMap((l) => l.values.map((v) => v.share));
  if (!shares.length) return undefined;
  const average = shares.reduce((a, b) => a + b, 0) / shares.length;
  return { percent: average === 1 ? 100 : Math.min(99, Math.round(average * 100)), lines };
}

/** Each modifier's share of the best roll possible, in the order of `item.mods` (undefined: none is shown). */
export function modShares(item: ParsedItem, data: ModData): (ModShare | undefined)[] {
  const baseName = findBaseName(item, data);
  // Gear, jewels, flasks and charms only: on waystones and tablets, more isn't better.
  const gear = baseName && /^(?:item|misc|flask)$/.test(data.bases[baseName]!.domain);
  if (!gear || item.rarity === "Unique") return item.mods.map(() => undefined);
  return item.mods.map((mod) => shareOfMod(mod, item, baseName, data));
}
