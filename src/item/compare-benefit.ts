/**
 * Whether a changed line is a better or a worse roll, for the colours of the comparison. It is read in the
 * game's own data, never in the sign of the difference: "reduced", costs and penalties go the other way.
 * What the data doesn't tell stays undefined, and is shown without a judgement.
 */
import { bareLine } from "./game-words";
import { englishOrder, knownStat, otherStats, statKey } from "./french";
import type { ParsedItem } from "./parser";
import { canSpawn, findBaseName, type ModData, type ModDef } from "./possible-mods";

export interface LineValue { n: number; at: number; text: string }

const NUMBER = /[+-]?\d+(?:\.\d+)?/g;
/** The line without what the advanced copy adds: roll ranges, "(rune)"…; "7,5" as "7.5". */
export const plainLine = (line: string) => bareLine(line).replace(/(\d)\([^()]*\d[^()]*\)/g, "$1").replace(/(\d),(?=\d)/g, "$1.");
/** The numbers of a plain line, in the order they are written. */
export const lineValues = (text: string): LineValue[] =>
  [...text.matchAll(NUMBER)].map((m) => {
    // "10-20": a range, not a negative number.
    const joined = /^[+-]/.test(m[0]) && /\d/.test(text[m.index - 1] ?? "");
    const shown = joined ? m[0].slice(1) : m[0];
    return { n: Number(shown), at: m.index + (joined ? 1 : 0), text: shown };
  });
/** -1: "reduced" or "less", whose values count as negative. */
export const signOf = (key: string) => (/\b(?:reduced|less)\b/.test(key) ? -1 : 1);
/** "reduced" and "less" as their opposite: one stat, whichever way it is written. */
export const oneWay = (key: string) => key.replace(/\breduced\b/, "increased").replace(/\bless\b/, "more");

/** 1: higher is better; -1: lower is better; 0: the data doesn't tell. One per value of the line. */
type Directions = number[];

/** A gain written as such, one amount: what the stat gives is the amount itself. */
const GAIN = /#%? (?:increased|more|faster|further|to) |\bpenetrates? #% |\brecouped as |^(?:recover|gain|regenerate|leech) #/;
/** Trade-offs and prices: more of them isn't surely better. */
export const TRADE_OFF = /\b(?:taken (?:as|from)|converted|removes|instead|used|costs?(?! efficiency))\b/;
const ADDED = /^adds # to # \w+ damage(?: to attacks)?$/;
const isGain = (key: string) => ADDED.test(key) || (key.split("#").length === 2 && GAIN.test(key) && !TRADE_OFF.test(key));

/** The middle of each range of a data text ("(40-36)% reduced…" is -38). */
function middles(line: string, sign: number): number[] {
  const range = /([+-]?)\(?([+-]?\d+(?:\.\d+)?)(?:-([+-]?\d+(?:\.\d+)?))?\)?/g;
  return [...line.matchAll(range)].map((m) => ((m[1] === "-" ? -1 : 1) * sign * (Number(m[2]) + Number(m[3] ?? m[2]))) / 2);
}

/**
 * The better direction of every stat the given modifiers can roll:
 * - a stat with tiers: from the other tiers towards the best one (T1, the highest level);
 * - a stat with a single range: no modifier of a player's gear is a penalty on its own, so a plain gain
 *   is better the further it is from zero ("reduced" ones downwards).
 * A line of a modifier with several lines can be its price: it only counts when written as a gain.
 */
function directionsOf(mods: ModDef[]): Map<string, Directions> {
  const families = new Map<string, ModDef[]>();
  for (const m of mods) {
    const id = [m.domain, m.kind, m.type, JSON.stringify(m.spawn)].join("|");
    families.set(id, [...(families.get(id) ?? []), m]);
  }
  const votes = new Map<string, Set<number>[]>();
  for (const family of families.values()) {
    const stats = new Map<string, { level: number; values: number[]; alone: boolean }[]>();
    for (const m of family) {
      const lines = m.text.split("\n");
      for (const line of lines) {
        const known = statKey(line), key = oneWay(known);
        stats.set(key, [...(stats.get(key) ?? []), { level: m.level, values: middles(line, signOf(known)), alone: lines.length === 1 }]);
      }
    }
    for (const [key, rolls] of stats) {
      const alone = rolls.every((r) => r.alone);
      if (!alone && !isGain(key)) continue;
      const best = rolls.reduce((a, b) => (b.level > a.level ? b : a));
      const tiers = rolls.filter((r) => r.level < best.level);
      if (!tiers.length && !(alone && isGain(key))) continue;
      const vote = votes.get(key) ?? best.values.map(() => new Set<number>());
      votes.set(key, vote);
      best.values.forEach((v, i) => {
        for (const from of tiers.length ? tiers.map((t) => t.values[i] ?? v) : [0]) if (v !== from) vote[i]?.add(Math.sign(v - from));
      });
    }
  }
  // Two modifiers that disagree on a stat: unknown.
  return new Map([...votes].map(([key, vote]) => [key, vote.map((v) => (v.size === 1 ? [...v][0]! : 0))]));
}

/**
 * Tablets have no tiers, and most of their modifiers make the map harder as well as richer. Only those that give more
 * of a reward, or an optional reward, are surely better; monsters, bosses, Deliriousness… are left without a judgement.
 */
const TABLET_GAINS: [RegExp, 1 | -1][] = [
  [/^#% increased (?:quantity|rarity|stack size) of .+ (?:found in map|dropped by .+)$/, 1],
  [/^#% increased (?:gold found|experience gain) in map$/, 1],
  [/^map bosses grant #% increased experience$/, 1],
  [/^map has #% increased chance to contain (?:shrines|strongboxes|essences)$/, 1],
  [/^map contains # additional (?:shrines|strongboxes|essences|rare chests)$/, 1],
  [/^monsters from verisium remnants drop #% increased verisium$/, 1],
  [/^wombgifts have #% chance to drop one level higher in map$/, 1],
  [/^monsters sacrificed at ritual altars in map grant #% increased tribute$/, 1],
  [/^(?:rerolling|deferring) favours at ritual altars in map costs #% increased tribute$/, -1],
  [/^favours deferred at ritual altars in map reappear #% sooner$/, 1],
  [/^favours rerolled at ritual altars in map have #% chance to cost no tribute$/, 1],
  [/^ritual altars in map allow rerolling favours # additional times$/, 1],
  [/^ritual favours in map have #% increased chance to be omens$/, 1],
  [/^#% increased chance for desecrated currency from abysses in map$/, 1],
];

type Kind = "gear" | "relic" | "tablet";
/** Waystones (their higher tiers are more dangerous) and unknown bases: none. */
function kindOf(item: ParsedItem, data: ModData): Kind | undefined {
  const domain = data.bases[findBaseName(item, data) ?? ""]?.domain;
  if (!domain || domain === "area") return undefined;
  return domain === "tablet" ? "tablet" : domain === "sanctum_relic" ? "relic" : "gear";
}

/** By modifier list: `modData` keeps its identity when newer data replaces its fields. */
const cache = new WeakMap<ModDef[], Record<"gear" | "relic", Map<string, Directions>>>();
function directions(data: ModData) {
  let found = cache.get(data.mods);
  if (!found) {
    const maps = Object.values(data.bases).filter((b) => b.domain === "area" || b.domain === "tablet");
    const gear = data.mods.filter((m) => /^(?:item|misc|flask)$/.test(m.domain));
    // Desecrated modifiers of waystones are in the same list as those of gear.
    const others = [...data.desecrated, ...data.corruptions].filter((m) => !maps.some((b) => canSpawn(m, b)));
    found = { gear: directionsOf([...gear, ...others]), relic: directionsOf(data.mods.filter((m) => m.domain === "sanctum_relic")) };
    cache.set(data.mods, found);
  }
  return found;
}

/** The better direction of each value of a stat (`oneWay` English key) on this kind of item. */
export function betterDirections(key: string, kind: Kind, data: ModData): Directions | undefined {
  if (kind !== "tablet") return directions(data)[kind].get(key);
  const gain = TABLET_GAINS.find(([re]) => re.test(key));
  return gain && [gain[1]];
}

/** A line's stat: its English texts (`oneWay`), its sign and its values in the order of the English text. */
export interface LineStat { keys: string[]; sign: number; values: LineValue[] }

export function lineStat(line: string, item: ParsedItem, data: ModData): LineStat {
  const text = plainLine(line), named = knownStat(bareLine(line), data, item);
  const known = named ?? statKey(text).replace(/\u2019/g, "'");
  const keys = [known, ...(named ? otherStats(bareLine(line), data, item) : [])].map(oneWay);
  return { keys, sign: signOf(known), values: englishOrder(line, lineValues(text), data, known) };
}

/**
 * Whether `here` is the better roll of a stat both items have: true, false, or undefined when it can't be known.
 * Every value that moved must be known, and all must go the same way.
 */
export function isBetter(here: LineStat, mine: LineStat, items: [ParsedItem, ParsedItem], data: ModData): boolean | undefined {
  const [kind, other] = items.map((item) => kindOf(item, data));
  if (!kind || kind !== other || here.values.length !== mine.values.length) return undefined;
  // The sign is the amount's: in a line with several numbers, the others ("for 4 seconds") don't take it.
  if (here.values.length > 1 && (here.sign < 0 || mine.sign < 0)) return undefined;
  // A text that can stand for several stats: only what they agree on.
  const shared = here.keys.filter((key) => mine.keys.includes(key));
  const verdicts = new Set((shared.length ? shared : here.keys).map((key) => {
    const better = betterDirections(key, kind, data);
    const ways = new Set(here.values.flatMap((v, i) => {
      const way = Math.sign(here.sign * v.n - mine.sign * mine.values[i]!.n);
      return way ? [way * (better?.[i] ?? 0)] : [];
    }));
    return ways.size === 1 ? [...ways][0]! : 0;
  }));
  const verdict = verdicts.size === 1 ? [...verdicts][0]! : 0;
  return verdict ? verdict > 0 : undefined;
}

/** Whether a higher number is the better one on this line ("5% reduced…" included); undefined when it has not one number or the data doesn't tell. */
export function higherIsBetter(line: string, item: ParsedItem, data: ModData): boolean | undefined {
  const kind = kindOf(item, data), { keys, sign, values } = lineStat(line, item, data);
  if (!kind || values.length !== 1) return undefined;
  const ways = new Set(keys.map((key) => betterDirections(key, kind, data)?.[0] ?? 0));
  const way = ways.size === 1 ? [...ways][0]! * sign : 0;
  return way ? way > 0 : undefined;
}
