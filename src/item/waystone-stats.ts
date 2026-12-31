// What a waystone shows at its top (item rarity, pack size, drop chance…), marked by its value: brick or dangerous
// in a range, best or good from a limit. The limits are the build profile's, the colours are the same for all.
// Good and best limits: from Crystilac's patch.

import type { MapCheck, MapProfile, Settings, StatColors, StatMarks, StatRange } from "../settings";
import { ALL_WORDS, GAME_WORDS, WAYSTONE_STATS, type GameLanguage } from "./game-words";

/** Each stat, in the game's order: its name in English, and the trade site's filter that WAYSTONE_STATS knows it by. */
export const STATS = [
  { key: "monsterLevel", name: "Monster Level", filter: "", percent: false },
  { key: "revives", name: "Revives Available", filter: "map_revives", percent: false },
  { key: "itemRarity", name: "Item Rarity", filter: "map_iir", percent: true },
  { key: "packSize", name: "Pack Size", filter: "map_packsize", percent: true },
  { key: "monsterRarity", name: "Monster Rarity", filter: "map_rare_monsters", percent: true },
  { key: "effectiveness", name: "Monster Effectiveness", filter: "map_magic_monsters", percent: true },
  { key: "dropChance", name: "Waystone Drop Chance", filter: "map_bonus", percent: true },
] as const;
export type WaystoneStat = (typeof STATS)[number]["key"];
/** From the worst: the first that fits a value is its mark. */
export const STAT_MARKS = ["brick", "danger", "best", "good"] as const;
export type StatMark = (typeof STAT_MARKS)[number];
export const STAT_ICONS: Record<StatMark, string> = { brick: "⛔", danger: "⚠", best: "★", good: "☆" };

/**
 * The limits of a profile that changed none: the best quarter and the best tenth of all the ways to have six
 * modifiers at tier 11 or more, as if each were as likely, which nobody knows. Somewhere to start from, not the
 * truth. Counted again by waystone-range.test.ts from src/data/waystone-stats.json.
 */
export const DEFAULT_LIMITS: Partial<Record<WaystoneStat, { good: number; best: number }>> = {
  itemRarity: { good: 38, best: 43 },
  packSize: { good: 21, best: 25 },
  monsterRarity: { good: 36, best: 43 },
  effectiveness: { good: 28, best: 31 },
  dropChance: { good: 100, best: 105 },
};

/** Each name the game gives a stat, in every language. */
export const STAT_NAMES: { name: string; key: WaystoneStat; percent: boolean }[] = [
  ...ALL_WORDS.map((w) => ({ name: w.monsterLevel, key: "monsterLevel" as const, percent: false })),
  ...[...WAYSTONE_STATS].flatMap(([name, filter]) => {
    const stat = STATS.find((s) => s.filter === filter);
    return stat ? [{ name, key: stat.key, percent: stat.percent }] : [];
  }),
];
/** A stat's name as the game writes it in this language. */
export const statName = (key: WaystoneStat, language: GameLanguage): string => {
  const words = GAME_WORDS[language];
  // In the order of `waystone`: the monster level, first here, is apart.
  return [words.monsterLevel, ...words.waystone][STATS.findIndex((s) => s.key === key)]!;
};

/** The profile's marks of a stat; good or best at 0: never. */
export const marksOf = (profile: MapProfile, key: WaystoneStat): StatMarks => ({ ...DEFAULT_LIMITS[key], ...profile.stats?.[key] });

const isSet = (range: StatRange | null | undefined): range is StatRange => range?.from != null || range?.to != null;
/** Both ends in, in any order; an empty one: no limit. No range at all: nothing. */
function within(value: number, range: StatRange | null | undefined): boolean {
  if (!isSet(range)) return false;
  const [from, to] = [range.from ?? -Infinity, range.to ?? Infinity];
  return value >= Math.min(from, to) && value <= Math.max(from, to);
}

/** The mark of a stat with this value: brick, then dangerous, then best, then good. */
export function statMark(value: number, { good, best, danger, brick }: StatMarks): StatMark | undefined {
  if (within(value, brick)) return "brick";
  if (within(value, danger)) return "danger";
  return best && value >= best ? "best" : good && value >= good ? "good" : undefined;
}

/** The profile with these marks of a stat changed; an empty good or best is never, an empty range is gone. */
export function withStat(profile: MapProfile, key: WaystoneStat, change: StatMarks): MapProfile {
  const next: StatMarks = { ...profile.stats?.[key], ...change };
  for (const rank of ["good", "best"] as const) if (rank in change) next[rank] = change[rank] ?? 0;
  for (const mark of ["danger", "brick"] as const) {
    const range = next[mark];
    if (!isSet(range)) delete next[mark];
    else next[mark] = { ...(range.from != null && { from: range.from }), ...(range.to != null && { to: range.to }) };
  }
  return { ...profile, stats: { ...profile.stats, [key]: next } };
}
/** The profile with the limits it had at first. */
export function withoutStats(profile: MapProfile): MapProfile {
  const { stats: _, ...rest } = profile;
  return rest;
}
/** How many stats of a profile have a dangerous or a brick range. */
export const statMarkCount = (profile: MapProfile): number =>
  STATS.reduce((n, { key }) => n + (["danger", "brick"] as const).filter((m) => isSet(profile.stats?.[key]?.[m])).length, 0);

/** The stat a line of the map check's summary is, its value and its mark: "Item Rarity", "+34%". */
export function summaryStat({ label, value }: { label: string; value: string }, profile?: MapProfile): { key: WaystoneStat; value: number; mark?: StatMark } | undefined {
  const key = STAT_NAMES.find((s) => s.name === label)?.key;
  const number = Number.parseInt(value, 10);
  if (!key || Number.isNaN(number)) return undefined;
  return { key, value: number, mark: profile && statMark(number, marksOf(profile, key)) };
}

/** Dangerous here, until it is chosen: good is a yellow orange, too close to the tier marks' orange on the game's
 *  tooltip, where there is no sign beside the text. Halfway to brick's red. */
const TIER_FAIR = "#f0a65a";
const STAT_DANGER = "#fb7a1e";

/** The colour of each mark, in the map check and with Alt: the one chosen for it, else from the tier marks on the
 *  game's tooltip: the best in their green, good in the yellow orange of the tier labels. */
export function statColors(settings: Pick<Settings, "mapCheck" | "tooltipMarks"> | null | undefined): Required<StatColors> {
  const own = settings?.mapCheck?.stats?.colors;
  const marks = settings?.tooltipMarks;
  return {
    good: own?.good || marks?.tierColor || "#ffc53d",
    best: own?.best || marks?.good || "#8fd6a8",
    danger: own?.danger || (marks?.fair && marks.fair !== TIER_FAIR ? marks.fair : STAT_DANGER),
    brick: own?.brick || marks?.low || "#ff7a6b",
  };
}

/** The settings with the stats' switch or colours changed. */
export const withStats = (check: MapCheck, change: Partial<NonNullable<MapCheck["stats"]>>): MapCheck => ({ ...check, stats: { enabled: false, ...check.stats, ...change } });
