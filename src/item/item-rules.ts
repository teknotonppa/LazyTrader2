// Item check: the user's rules on modifier tiers, by build profile. A rule on a modifier
// ("+# to maximum Life") colours its tier: a tier range for green (good), orange (fair) and red
// (low), each optional ("red T8–T9, green T1 only"), or every tier when the mark has no range; a
// tier in no range is not coloured.
// An implicit has no tier: its rule goes by the value it rolled, and gives points only when asked to.
// Rules are global, global with exceptions by item type, or by item type only (the user's choice).

import { classLabel, englishLine, knownStat, statKey } from "./french";
import { bareLine } from "./game-words";
import { t } from "../i18n";
import { implicitLines, readImplicit, type ImplicitLine } from "./implicits";
import { canSpawn, findBaseName, isRelic, type ModData, type ModDef } from "./possible-mods";
import { affixSlots, canBeRare, type ParsedItem, type ParsedMod } from "./parser";

export type RuleMode = "global" | "exceptions" | "perType";

export interface ItemRule {
  /**
   * The modifier, by its English text with "#" for numbers ("# to accuracy rating"): mods with
   * the same text are one rule (a weapon's local accuracy and the gloves' global one). An
   * implicit's starts with "implicit: " (see `implicitType`): never the same rule as an affix's.
   */
  type: string;
  /** Item type as the game names it ("Helmets"…), or "" for every item. */
  itemClass: string;
  /** Tier ranges [from, to], each optional. */
  good?: TierRange | null;
  fair?: TierRange | null;
  low?: TierRange | null;
  /** Gear score: points of the best tier (T1); each lower tier gets 10% of it less. */
  score?: number | null;
  /** Points typed for some tiers (index 0 = T1), over the automatic ones. */
  scores?: (number | null)[] | null;
  /**
   * Implicits only, in place of the tier ranges. `score` is then the points of any value, none by
   * default. An older version leaves this out and keeps every other rule.
   */
  values?: ValueMarks | null;
}

/** An implicit's mark: the values it is for (an end left out: no limit; both: any value) and their points. */
export interface ValueMark {
  from?: number | null;
  to?: number | null;
  points?: number | null;
}
export type ValueMarks = Partial<Record<Grade, ValueMark | null>>;

/** [from, to], or [] for every tier. */
export type TierRange = [number, number] | [];
/** A rule's ranges, without what it applies to. */
export type RuleRanges = Pick<ItemRule, "good" | "fair" | "low" | "score" | "scores" | "values">;
export const GRADES: Grade[] = ["low", "fair", "good"];

export interface ItemRules {
  mode: RuleMode;
  rules: ItemRule[];
}

export type Grade = "good" | "fair" | "low";

export const NO_RULES: ItemRules = { mode: "global", rules: [] };

/** The rule that applies to a family on an item type, as the mode says. */
export function ruleFor(rules: ItemRules | undefined, type: string, itemClass: string): ItemRule | undefined {
  if (!rules) return undefined;
  const global = rules.rules.find((r) => r.type === type && r.itemClass === "");
  const own = rules.rules.find((r) => r.type === type && r.itemClass === itemClass);
  if (rules.mode === "global") return global;
  if (rules.mode === "perType") return own;
  return own ?? global;
}

/** Where a rule set from an item goes: the item type in "by type" mode, every item otherwise. */
export function defaultScope(mode: RuleMode, itemClass: string): string {
  return mode === "perType" ? itemClass : "";
}

export function gradeOf(rule: ItemRule | undefined, tier: number | undefined): Grade | undefined {
  if (!rule || !tier) return undefined;
  const has = (r: TierRange | null | undefined) => !!r && (r.length < 2 || (tier >= Math.min(...r) && tier <= Math.max(...r)));
  if (has(rule.good)) return "good";
  if (has(rule.fair)) return "fair";
  if (has(rule.low)) return "low";
  return undefined;
}

/** Automatic points of a tier: T1's points, 10% of them less for each tier below (never under 0). */
export function autoScore(score: number, tier: number): number {
  return Math.round(Math.max(0, score * (1 - 0.1 * (tier - 1))) * 10) / 10;
}

/** A tier's gear score by the rule: typed for that tier, else from T1's points (undefined: none). */
/** T1's points of a modifier without its own: 100, then 90, 80… down the tiers. */
export const DEFAULT_T1_POINTS = 100;

/**
 * A tier's gear score: typed for that tier, else from T1's points (the rule's, or 100 by default,
 * so every modifier counts from the start).
 */
export function tierScore(rule: ItemRule | undefined, tier: number | undefined): number | undefined {
  if (!tier) return undefined;
  const typed = rule?.scores?.[tier - 1];
  if (typeof typed === "number") return typed;
  return autoScore(typeof rule?.score === "number" ? rule.score : DEFAULT_T1_POINTS, tier);
}

/** Whether any rule gives points (the score is shown only then). */
/** Whether the score can be shown: every modifier has points (100 for T1 by default). */
export const hasScores = (rules: ItemRules | undefined) => !!rules;

/** The verdict of a score: the highest level it reaches ("Good gear"), and its rank (0 = lowest). */
/** A verdict's colour: its own, else red, orange or green by its place among the levels. */
export function verdictColor(v: { rank: number; of: number; color?: string }): string {
  if (v.color) return v.color;
  return ["#ff8a8a", "#f0a65a", "#8fd6a8"][Math.round((v.rank / Math.max(1, v.of - 1)) * 2)];
}

/** How a verdict's listings look: its own choice, else the best highlighted and the worst dimmed. */
export function listingLook(v: { rank: number; of: number; listing?: string }): "highlight" | "normal" | "dim" {
  if (v.listing === "highlight" || v.listing === "normal" || v.listing === "dim") return v.listing;
  if (v.of < 2) return "normal";
  return v.rank === v.of - 1 ? "highlight" : v.rank === 0 ? "dim" : "normal";
}

export function verdict(
  score: number,
  levels: { min: number | null; max?: number | null; label: string; color?: string; listing?: string }[],
): { label: string; rank: number; of: number; color: string; listing: "highlight" | "normal" | "dim" } | undefined {
  const named = levels.filter((l) => l.label.trim());
  // The levels whose range holds the score; on a shared bound (20 to 40, 40 and up), the higher one.
  let found: { label: string; rank: number; of: number; min: number; color?: string; listing?: string } | undefined;
  named.forEach((l, i) => {
    const min = l.min ?? -Infinity;
    if (score < min || (l.max != null && score > l.max)) return;
    if (!found || min >= found.min) found = { label: l.label, rank: i, of: named.length, min, color: l.color, listing: l.listing };
  });
  return found && { label: found.label, rank: found.rank, of: found.of, color: verdictColor(found), listing: listingLook(found) };
}

/** "all tiers", "T1", "T8–T9". */
export const rangeLabel = (r: TierRange) =>
  r.length < 2 ? t("all tiers") : r[0] === r[1] ? `T${r[0]}` : `T${Math.min(...r)}–T${Math.max(...r)}`;

const finite = (n: number | null | undefined): n is number => typeof n === "number" && Number.isFinite(n);
/** The marks without what is empty, their ends in order (undefined: no mark). */
function cleanValues(values: ValueMarks | null | undefined): ValueMarks | undefined {
  const out: ValueMarks = {};
  for (const g of GRADES) {
    const mark = values?.[g];
    if (!mark) continue;
    const { from, to, points } = mark;
    const swapped = finite(from) && finite(to) && from > to;
    const [low, high] = swapped ? [to, from] : [from, to];
    out[g] = { ...(finite(low) ? { from: low } : {}), ...(finite(high) ? { to: high } : {}), ...(finite(points) ? { points } : {}) };
  }
  return Object.keys(out).length ? out : undefined;
}

const IMPLICIT = "implicit: ";
/** The rule key of an implicit, from its English stat. */
export const implicitType = (stat: string) => IMPLICIT + stat;
/** The stat of an implicit's rule key (undefined: a prefix's or suffix's rule). */
export const implicitStat = (type: string) => (type.startsWith(IMPLICIT) ? type.slice(IMPLICIT.length) : undefined);
/** Whether a mark is for some values only. */
const isBounded = (mark: ValueMark) => finite(mark.from) || finite(mark.to);
/** Whether an implicit's marks need their boxes: more than one colour whatever the value. */
export function goesByValue(values: ValueMarks | null | undefined): boolean {
  const marks = GRADES.flatMap((g) => values?.[g] ?? []);
  return marks.length > 1 || marks.some((m) => isBounded(m) || finite(m.points));
}

/** The mark of an implicit's value (undefined value: only a mark for any value applies). */
export function gradeOfValue(rule: ItemRule | undefined, value: number | undefined): Grade | undefined {
  return (["good", "fair", "low"] as const).find((g) => {
    const mark = rule?.values?.[g];
    if (!mark) return false;
    if (!isBounded(mark)) return true;
    return value !== undefined && value >= (mark.from ?? -Infinity) && value <= (mark.to ?? Infinity);
  });
}
/** An implicit's points: its mark's, else those of any value. Undefined: none, the score doesn't move. */
export function valueScore(rule: ItemRule | undefined, value: number | undefined): number | undefined {
  const grade = gradeOfValue(rule, value);
  return (grade && rule?.values?.[grade]?.points) ?? rule?.score ?? undefined;
}

/** "any value", "13–15", "≥ 13", "≤ 5". */
export function valuesLabel(mark: ValueMark): string {
  const { from, to } = mark;
  if (finite(from) && finite(to)) return from === to ? `${from}` : `${from}–${to}`;
  return finite(from) ? `≥ ${from}` : finite(to) ? `≤ ${to}` : t("any value");
}

const MARKS = { good: "★", fair: "⚠", low: "⛔" } as const;
/** A rule's marks, for a hover text or a list: "★ T1", "⛔ T8–T9"; an implicit's "★ ≥ 13". */
export const markLabels = (rule: RuleRanges): string[] =>
  (["good", "fair", "low"] as const).flatMap((g) => {
    const mark = rule.values?.[g];
    return [...(rule[g] ? [`${MARKS[g]} ${rangeLabel(rule[g]!)}`] : []), ...(mark ? [`${MARKS[g]} ${valuesLabel(mark)}${finite(mark.points) ? ` (${t("{n} pts", { n: mark.points })})` : ""}`] : [])];
  });

/** The rules without any typed points: marks kept, rules with nothing left removed. */
export function withoutPoints(rules: ItemRules): ItemRules {
  return rules.rules.reduce<ItemRules>(
    (all, { type, itemClass, score: _score, scores: _scores, values, ...marks }) =>
      withRule(all, type, itemClass, { ...marks, values: values && Object.fromEntries(Object.entries(values).map(([g, m]) => [g, m && { from: m.from, to: m.to }])) }),
    { ...rules, rules: [] },
  );
}

/**
 * The rules with this one set (same modifier and item type replaced), or removed when `ranges` is
 * null or has no range left.
 */
export function withRule(rules: ItemRules, type: string, itemClass: string, ranges: RuleRanges | null): ItemRules {
  const others = rules.rules.filter((r) => !(r.type === type && r.itemClass === itemClass));
  const clean = (r: TierRange | null | undefined): TierRange | undefined => {
    if (!r) return undefined;
    if (r.length < 2) return [];
    const [a, b] = r.map((n) => Math.max(1, Math.round(n)));
    return [Math.min(a, b), Math.max(a, b)];
  };
  const rule: ItemRule = { type, itemClass };
  for (const g of GRADES) {
    const r = clean(ranges?.[g]);
    if (r) rule[g] = r;
  }
  const points = (n: number | null | undefined) => (typeof n === "number" && Number.isFinite(n) ? n : null);
  if (points(ranges?.score) !== null) rule.score = points(ranges?.score);
  const scores = (ranges?.scores ?? []).map(points);
  while (scores.length && scores[scores.length - 1] === null) scores.pop();
  if (scores.length) rule.scores = scores;
  const values = cleanValues(ranges?.values);
  if (values) rule.values = values;
  if (!GRADES.some((g) => rule[g]) && rule.score == null && !rule.scores && !rule.values) return { ...rules, rules: others };
  return { ...rules, rules: [...others, rule] };
}

/** A modifier's rule key: its English text, lowercased, numbers as "#", lines joined by " / ". */
export function ruleKey(text: string): string {
  return displayText(text).toLowerCase();
}
const displayText = (text: string) => text.replace(/[+-]?\(?\d+(?:\.\d+)?(?:-\d+(?:\.\d+)?)?\)?/g, "#").replace(/\n/g, " / ");

/** The rule keys of a modifier's own lines, in English (undefined: a text no data names, in another language). */
function lineKeys(mod: ParsedMod, item: ParsedItem, data: ModData): string[] | undefined {
  const lines = mod.lines.map((line) => bareLine(line).replace(/(\d)\([^()]*\d[^()]*\)/g, "$1"));
  if (item.language !== "en" && lines.some((line) => !knownStat(line, data, item))) return undefined;
  return lines.map((line) => ruleKey(englishLine(line, data)));
}

/**
 * The rule key of each of the item's modifiers, when its name is known (advanced copy). LazyTrader 2:
 * its text is read too. Many modifiers share a name ("of Amanamu", "of Blood"), and some aren't
 * among those the base can have by itself (a rune's "Can roll Marksman modifiers"): one no data
 * names goes by its own text, as on a trade listing.
 */
export function modTypes(item: ParsedItem, data: ModData): (string | undefined)[] {
  // The rules are about gear: a relic's "increased Movement Speed" isn't the boots' one.
  if (isRelic(item, data)) return item.mods.map(() => undefined);
  const baseName = findBaseName(item, data);
  const base = baseName ? data.bases[baseName] : undefined;
  const pool = base ? data.mods.filter((d) => canSpawn(d, base)) : data.mods;
  return item.mods.map((mod) => {
    if (mod.kind !== "prefix" && mod.kind !== "suffix") return undefined;
    if (!mod.name) return undefined;
    const named = (defs: ModDef[]) => defs.filter((d) => d.kind === mod.kind && d.name === mod.name);
    const own = named(pool), desecrated = named(data.desecrated);
    const lines = lineKeys(mod, item, data);
    const same = (d: ModDef) => {
      const keys = ruleKey(d.text).split(" / ");
      return !!lines && keys.length === lines.length && keys.every((k) => lines.includes(k));
    };
    const known = own.find(same) ?? desecrated.find(same) ?? named(data.bloodforged ?? []).find(same) ?? named(data.mods).find(same);
    if (known) return ruleKey(known.text);
    // Its text differs from the data's (another wording, a language not read): by its name, if it is the only one.
    const only = own.length ? own : desecrated;
    if (only.length && new Set(only.map((d) => ruleKey(d.text))).size === 1) return ruleKey(only[0]!.text);
    return lines?.length ? lines.join(" / ") : own.length ? ruleKey(own[0]!.text) : undefined;
  });
}

/** An implicit's mark and points, by the profile's rules. */
interface ImplicitResult { grade?: Grade; points?: number }
const implicitResult = (read: Pick<ImplicitLine, "stat" | "value">, itemClass: string, rules: ItemRules | undefined): ImplicitResult => {
  const rule = read.stat === undefined ? undefined : ruleFor(rules, implicitType(read.stat), itemClass);
  return { grade: gradeOfValue(rule, read.value), points: valueScore(rule, read.value) };
};
/** The mark of one implicit line read anywhere (the game's own tooltip…), for `GRADE_COLOURS` or other colours. */
export const implicitGrade = (line: string, item: ParsedItem, data: ModData, rules: ItemRules | undefined): Grade | undefined =>
  implicitResult(readImplicit(line, item, data), item.itemClass, rules).grade;
/** Each implicit's mark, in the order of `implicitLines`. */
export const implicitGrades = (item: ParsedItem, data: ModData, rules: ItemRules | undefined): (Grade | undefined)[] =>
  implicitLines(item, data).map((l) => implicitResult(l, item.itemClass, rules).grade);
/** Each implicit's points, in the order of `implicitLines` (undefined: none). Unidentified: not scored, as its hidden modifiers. */
export const implicitPoints = (item: ParsedItem, data: ModData, rules: ItemRules | undefined): (number | undefined)[] =>
  implicitLines(item, data).map((l) => (item.unidentified ? undefined : implicitResult(l, item.itemClass, rules).points));

/** The sum of some points. */
const sumOf = (points: (number | undefined)[]) => points.reduce<number>((a, b) => a + (b ?? 0), 0);

export interface ItemScore {
  total: number;
  /** Each modifier's points, in the order of `item.mods`. */
  parts: (number | undefined)[];
  /** Each implicit's, in the order of `implicitLines`: in the total, but neither a slot nor a modifier of the average. */
  implicits?: (number | undefined)[];
}

/** Each modifier's points on this item, by the profile's rules (undefined: no points), and their sum. */
export function itemScore(item: ParsedItem, data: ModData, rules: ItemRules | undefined): ItemScore {
  const types = modTypes(item, data);
  const parts = item.mods.map((mod, i) => {
    const type = types[i];
    return type ? tierScore(ruleFor(rules, type, item.itemClass), mod.tier) : undefined;
  });
  const implicits = implicitPoints(item, data, rules);
  return { total: Math.round((sumOf(parts) + sumOf(implicits)) * 10) / 10, parts, implicits };
}

/** Modifiers with points needed before a potential is given: fewer say too little about the item. */
export const POTENTIAL_MIN_MODS = 3;

/**
 * The score with the free slots filled at the average of the modifiers that have points, and how
 * many slots are free. A modifier without points keeps its slot: neither free nor averaged; one set
 * to 0 points is averaged. An implicit's points are added as they are: it takes no slot, and isn't
 * one of the modifiers averaged or needed. Undefined: no free slot, too few modifiers with points, or an item that
 * can't get more modifiers.
 */
export function itemPotential(item: ParsedItem, score: ItemScore): { total: number; free: number } | undefined {
  if (item.corrupted || item.mirrored || item.sanctified || item.unidentified || !canBeRare(item)) return undefined;
  const points = score.parts.filter((p) => p !== undefined);
  if (points.length < POTENTIAL_MIN_MODS) return undefined;
  const { prefixes, suffixes } = affixSlots(item);
  const free = [prefixes, suffixes].reduce((n, s) => n + Math.max(0, s.max - s.used), 0);
  if (!free) return undefined;
  const sum = points.reduce((a, b) => a + b, 0);
  return { total: Math.round((sum + sumOf(score.implicits ?? []) + (sum / points.length) * free) * 10) / 10, free };
}

type ListingSections = { kind: string; lines: { text: string; tier?: string }[] }[];

/**
 * Each line's points on a trade listing (same shape as its sections; undefined: none). The rule
 * comes from the line's text (numbers as "#"), the tier from the trade site ("P6", "S3"). A hybrid
 * modifier's two lines are tried together too.
 */
export function listingLinePoints(sections: ListingSections, itemClass: string, rules: ItemRules | undefined): (number | undefined)[][] {
  return sections.map((s) => {
    if (s.kind !== "explicit" && s.kind !== "fractured" && s.kind !== "desecrated") return s.lines.map(() => undefined);
    return s.lines.map((line, i) => {
      const tier = Number(/\d+/.exec(line.tier ?? "")?.[0]);
      if (!tier) return undefined;
      const next = s.lines[i + 1];
      const keys = [ruleKey(line.text), ...(next && !next.tier ? [ruleKey(`${line.text}\n${next.text}`)] : [])];
      for (const key of keys) {
        const points = tierScore(ruleFor(rules, key, itemClass), tier);
        if (points !== undefined) return points;
      }
      return undefined;
    });
  });
}

/** A trade listing's score: its lines' points added up (0 when none has points; undefined: no rule has points). */
export function listingScore(sections: ListingSections, itemClass: string, rules: ItemRules | undefined): number | undefined {
  if (!hasScores(rules)) return undefined;
  const total = listingLinePoints(sections, itemClass, rules)
    .flat()
    .reduce<number>((a, b) => a + (b ?? 0), 0);
  return Math.round(total * 10) / 10;
}

/** The colours of the tier marks (★ good, ⚠ fair, ⛔ low). */
export const GRADE_COLOURS = { good: "#8fd6a8", fair: "#f0a65a", low: "#ff7a6b" } as const;

/** The most frequent tier mark's colour (a tie goes to the worse mark; undefined: no mark). */
export function gradeColourOf(grades: (Grade | undefined)[]): string | undefined {
  const count = (g: Grade) => grades.filter((x) => x === g).length;
  let best: Grade | undefined;
  for (const g of ["low", "fair", "good"] as const) {
    if (count(g) && (!best || count(g) > count(best))) best = g;
  }
  return best && GRADE_COLOURS[best];
}

/** Unique items, in the lists of item types left out of the gear score. */
export const UNIQUE_TYPE = "Unique";

/** Item types left out by default: uniques (hard to scale), charms and flasks (always looking bad). */
export const DEFAULT_SKIP = [UNIQUE_TYPE, "Charms", "Life Flasks", "Mana Flasks", "Coins", "Tablets", "Relics"];

/** Whether this item's type is left out (undefined list: the default one). */
export function scoreSkipped(item: { itemClass: string; rarity: string }, skip: string[] | undefined): boolean {
  // The game may name a type in the singular ("Coin"; the list says "Coins").
  const cls = item.itemClass;
  // A relic is never gear: the profiles' points mean nothing on it.
  if (/^Relics?$/.test(cls)) return true;
  return (skip ?? DEFAULT_SKIP).some((s) => (s === UNIQUE_TYPE ? item.rarity === "Unique" : s === cls || s === `${cls}s`));
}

/** Every item type that can have a gear score, for the options (equipment, jewels, flasks, charms). */
export function scoreTypes(data: ModData): string[] {
  const domains = new Set(["item", "flask", "misc"]);
  // Coins (Prospero's Coin) and Tablets aren't in the mod data's bases: added by hand.
  const types = Object.values(data.bases).filter((b) => domains.has(b.domain)).map((b) => classLabel(b.itemClass));
  return [...new Set([...types, "Coins", "Tablets", "Relics"])].sort();
}

type Levels = Parameters<typeof verdict>[1];

/**
 * An item's gear score with the verdict of that score alone, as the saved gear shows it (undefined:
 * not scored, as a unique or an item without known tiers).
 */
export function itemVerdict(item: ParsedItem, data: ModData, rules: ItemRules | undefined, levels: Levels) {
  if (!rules) return undefined;
  const result = itemScore(item, data, rules);
  if (![...result.parts, ...result.implicits!].some((p) => p !== undefined)) return undefined;
  return { ...result, verdict: verdict(result.total, levels) };
}

/** The score of the item on screen (item check and price check): its verdict is its potential's, when it has one. */
export function shownScore(item: ParsedItem, data: ModData, rules: ItemRules | undefined, levels: Levels) {
  const result = itemVerdict(item, data, rules, levels);
  if (!result) return undefined;
  const potential = itemPotential(item, result);
  return { ...result, potential, verdict: potential ? verdict(potential.total, levels) : result.verdict };
}

/** Each modifier's grade on this item, by the profile's rules (undefined: no rule, or no tier). */
export function itemGrades(item: ParsedItem, data: ModData, rules: ItemRules | undefined): (Grade | undefined)[] {
  const types = modTypes(item, data);
  return item.mods.map((mod, i) => {
    const type = types[i];
    return type ? gradeOf(ruleFor(rules, type, item.itemClass), mod.tier) : undefined;
  });
}

/** Every mark on the item, its modifiers' then its implicits': for their count and the most frequent one. */
export const itemMarks = (item: ParsedItem, data: ModData, rules: ItemRules | undefined) => [...itemGrades(item, data, rules), ...implicitGrades(item, data, rules)];

export interface RuleFamily {
  /** The rule key (see `ruleKey`). */
  type: string;
  kind: "prefix" | "suffix";
  /** The best tier's text, numbers as "#". */
  text: string;
  /** Highest tier number (worst) on the item types it rolls on. */
  tiers: number;
  /** Item types it rolls on ("Helmets"…). */
  classes: string[];
}

const statTexts = new WeakMap<ModDef[], Map<string, string>>();
/** An implicit's stat with the game's capitals, from a modifier with the same text ("# to spirit" → "# to Spirit"). */
export function statLabel(stat: string, data: ModData): string {
  let texts = statTexts.get(data.mods);
  if (!texts) {
    texts = new Map([...data.corruptions, ...data.desecrated, ...data.mods].flatMap((m) => m.text.split("\n")).map((line) => [statKey(line), displayText(line)]));
    statTexts.set(data.mods, texts);
  }
  return texts.get(stat) ?? stat.replace(/^\p{L}/u, (c) => c.toUpperCase());
}

let familiesCache: { data: ModData; list: RuleFamily[] } | undefined;

/** Every equipment modifier family, with the item types it rolls on (for the options' list). */
export function ruleFamilies(data: ModData): RuleFamily[] {
  if (familiesCache?.data === data) return familiesCache.list;
  const bases = Object.values(data.bases).filter((b) => b.domain === "item");
  // One entry per text: same-text families (local and global accuracy…) are one rule.
  const byKey = new Map<string, { defs: ModDef[]; classes: Set<string> }>();
  for (const mod of data.mods) {
    if (mod.domain !== "item" || (mod.kind !== "prefix" && mod.kind !== "suffix")) continue;
    const classes = new Set(bases.filter((b) => canSpawn(mod, b)).map((b) => classLabel(b.itemClass)));
    if (!classes.size) continue;
    const key = ruleKey(mod.text);
    const entry = byKey.get(key) ?? { defs: [], classes: new Set<string>() };
    entry.defs.push(mod);
    classes.forEach((c) => entry.classes.add(c));
    byKey.set(key, entry);
  }
  const list = [...byKey.entries()].map(([key, { defs, classes }]) => {
    const best = [...defs].sort((a, b) => b.level - a.level)[0];
    // Tiers on one item type (one family there): the most any item type has.
    const counts = [...classes].map((c) => {
      const here = defs.filter((d) => bases.some((b) => classLabel(b.itemClass) === c && canSpawn(d, b)));
      return Math.max(...[...new Set(here.map((d) => d.type))].map((type) => here.filter((d) => d.type === type).length));
    });
    return {
      type: key,
      kind: best.kind as "prefix" | "suffix",
      text: displayText(best.text),
      tiers: Math.max(...counts),
      classes: [...classes].sort(),
    };
  });
  list.sort((a, b) => a.text.localeCompare(b.text));
  familiesCache = { data, list };
  return list;
}

/** Every equipment item type ("Body Armours", "Helmets"…). */
export function ruleClasses(data: ModData): string[] {
  return [...new Set(Object.values(data.bases).filter((b) => b.domain === "item").map((b) => classLabel(b.itemClass)))].sort();
}
