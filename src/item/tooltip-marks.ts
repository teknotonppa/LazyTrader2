/**
 * Colours on the game's own advanced tooltip (Alt held): which lines get the colour of the user's
 * tier marks, and which tier labels ("T1") are highlighted. src-tauri/src/tooltip.rs reads the
 * tooltip; here every line is checked against the game's data. A line counts only when its text, the
 * range it shows and the tier beside it are those of one modifier of this base. An implicit has no
 * tier: its text and its range must be those of this base's own implicit. A modifier with a league's
 * mark ("CoW") shows no tier either: its text and its range must be those of one tier of one modifier.
 * Anything else is left as the game shows it: no colour rather than a wrong one.
 *
 * Waystones and tablets are recognised the same way, but take the marks of the map check: by line,
 * whatever the tier. What a waystone shows at its top takes a colour by its value (waystone-stats.ts).
 *
 * In a game in another language, the text is checked against the game's own words there (tooltip-language.ts); what
 * is found, and its marks, stay in English.
 */
import baseImplicits from "../data/base-implicits.json";
import { classLabel, knownStat, statKey } from "./french";
import { gradeOf, implicitGrade, ruleFor, ruleKey, type Grade, type ItemRules } from "./item-rules";
import type { ParsedItem } from "./parser";
import { activeMark, type Mark } from "./map-check";
import { canSpawn, type BaseDef, type ModData, type ModDef } from "./possible-mods";
import type { MapProfile, StatColors } from "../settings";
import { charCounts, similarity, similarityBound, type ScreenLine } from "./screen-read";
import { affixNames as localAffixes, baseNames, DATA, LATIN_LANGUAGES, lettersOf, localTexts, MAGIC_NAMES, NUMBER, plainSigns, TIER_WORD, UNSCALABLE, type TooltipLanguage } from "./tooltip-language";
import { marksOf, STAT_NAMES, statMark, type WaystoneStat } from "./waystone-stats";

export interface ReadTooltip {
  width: number;
  /** How many lines the title has: one for a magic item, two for a rare one; null: not known. */
  title_lines?: number | null;
  /** The text, read several times: each read misses lines now and then. */
  reads: ScreenLine[][];
  /** A waystone's top, between its title and its modifiers, read several times too; only when asked. */
  stats?: ScreenLine[][];
  /** The tier column; no tier: an implicit's "I", a league's mark in red letters (`league`)… */
  tiers: { y: number; tier: number | null; league?: boolean }[];
}

export interface KnownLine {
  /** The middle of the tier label. */
  y: number;
  tier: number;
  /** The game shows a league's mark instead of the tier. */
  league?: boolean;
  /** The lines of the modifier. */
  top: number;
  bottom: number;
  def: ModDef;
  /** As the game writes it in English, with the values read. */
  text: string;
  /** The same in the game's language. */
  shown: string;
  grade?: Grade;
}

export interface KnownImplicit {
  top: number;
  bottom: number;
  /** As the game writes it in English, with the value read: "+29(20-30) to Spirit". */
  text: string;
  /** The same in the game's language. */
  shown: string;
  grade?: Grade;
}

/** Height of a line, at 1440 px. */
const PITCH = 29.6;
/** How far a line may be from its place beside its tier. */
const OFF = 8;
/** The side columns ("Prefix", "T1"). */
const LEFT = 88;
const RIGHT = 62;
const MAX_LINES = 4;

interface Shown {
  value: number;
  range?: string;
}
const SHOWN = new RegExp(String.raw`(${NUMBER})(?:\((${NUMBER})-(${NUMBER})\))?`, "g");
const rangeOf = (a: string, b: string) => [Math.abs(Number(a)), Math.abs(Number(b))].sort((x, y) => x - y).join("-");

/** The numbers of a line on screen: "79(68-79)% increased…" → 79 in 68-79. */
function shownNumbers(text: string): { numbers: Shown[]; rest: string } {
  const numbers: Shown[] = [];
  const tight = text.replace(/\s*([(\-)])\s*(?=[\d)%])/g, "$1");
  const rest = tight.replace(SHOWN, (_, value: string, from?: string, to?: string) => {
    numbers.push({ value: Math.abs(Number(value)), range: from && to ? rangeOf(from, to) : undefined });
    return " ";
  });
  return { numbers, rest };
}

interface Wanted {
  def: ModDef;
  /** The text in English. */
  text: string;
  /** What the game shows: these letters and numbers are from it. */
  shown: string;
  /** Where each number of the English text is in it, when it isn't at the same place. */
  order?: number[];
  tier: number;
  /** Only ever shown with the league's mark: a Reforging modifier ("Immune to Chill"). */
  league: boolean;
  letters: string;
  numbers: ({ range: string; from: number; to: number } | { value: number })[];
}
function wanted(def: ModDef, tier: number, text: string, language: TooltipLanguage, shown = text, order?: number[], league = false): Wanted {
  const numbers: Wanted["numbers"] = [];
  const rest = shown.replace(DATA, (_, from?: string, to?: string, value?: string) => {
    if (from !== undefined && to !== undefined) {
      const [a, b] = [Math.abs(Number(from)), Math.abs(Number(to))].sort((x, y) => x - y);
      numbers.push({ range: `${a}-${b}`, from: a!, to: b! });
    } else numbers.push({ value: Math.abs(Number(value)) });
    return " ";
  });
  return { def, text, shown, order, tier, league, letters: lettersOf(rest, language), numbers };
}

const sameNumbers = (shown: Shown[], known: Wanted["numbers"]) =>
  shown.length === known.length &&
  known.every((k, i) => {
    const s = shown[i]!;
    // The roll outside of its own range: a digit misread.
    return "range" in k ? s.range === k.range && s.value >= k.from && s.value <= k.to : s.range === undefined && s.value === k.value;
  });

/** Waystones and tablets: their lines take the map check's marks. */
const isMap = (base: BaseDef) => base.domain === "area" || base.domain === "tablet";

/**
 * What the game writes when a tablet's "(1-2)" or "(1-3)" rolls 1, where it isn't the same words with
 * a 1: from the game's own texts (RePoE, tablet_stat_descriptions).
 */
const ROLLED_ONE: [RegExp, string][] = [
  [/^Map contains \(1-\d\) additional (Strongbox|Shrine|Essence|Azmeri Spirit)(?:es|s)$/, "Map contains an additional $1"],
  [/^Unstable Breaches in Map spawn \(1-\d\) additional Rare Monsters when Stabilised$/, "Unstable Breaches in Map spawn an additional Rare Monster when Stabilised"],
  [/^The first \(1-\d\) unearthed Runic Monsters will be Rare Monsters in Map$/, "The first unearthed Runic Monster will be a Rare Monster in Map"],
  [/^Expeditions contain \(1-\d\) Additional Verisium Sentries in Map$/, "Expeditions contain 1 Additional Verisium Sentry in Map"],
  [/^Expeditions contain \(1-\d\) buried Strongboxes in Map$/, "Expeditions contain 1 buried Strongbox in Map"],
  [/^Expeditions contain \(1-\d\) Vaal Relics in Map$/, "Expeditions contain 1 Vaal Relic in Map"],
  [/^Ritual Altars in Map allow rerolling Favours \(1-\d\) additional times$/, "Ritual Altars in Map allow rerolling Favours an additional time"],
];
function rolledOne(text: string): string | undefined {
  const found = ROLLED_ONE.find(([many]) => many.test(text));
  return found && text.replace(...found);
}

/** The game doesn't always show a modifier's lines in the data's order (a waystone's "Ailment Threshold", then "Stun Threshold"; the flat Evasion and Energy Shield of a body armour before their %). */
function otherOrders(text: string, shown: string): [text: string, shown: string][] {
  const [lines, local] = [text.split("\n"), shown.split("\n")];
  if (lines.length !== local.length) return [];
  const orders = (places: number[]): number[][] => (places.length < 2 ? [places] : places.flatMap((p, i) => orders(places.filter((_, k) => k !== i)).map((rest) => [p, ...rest])));
  return orders(lines.map((_, i) => i)).slice(1).map((places) => [places.map((p) => lines[p]).join("\n"), places.map((p) => local[p]).join("\n")]);
}

const pools = new WeakMap<ModData, { stamp: string; byKind: Map<string, Wanted[]>; made: Map<string, Wanted> }>();
/** Bases with the same tags have the same modifiers. */
const kindOf = (base: BaseDef) => `${base.domain} ${base.tags.join()}`;
/** Every tier of every modifier this base can have, numbered as the game does. */
function poolOf(baseName: string, data: ModData, language: TooltipLanguage): Wanted[] {
  let kept = pools.get(data);
  // The same object gets newer data.
  if (!kept || kept.stamp !== data.generatedAt) pools.set(data, (kept = { stamp: data.generatedAt, byKind: new Map(), made: new Map() }));
  const base = data.bases[baseName]!;
  const kind = `${language} ${kindOf(base)}`;
  const known = kept.byKind.get(kind);
  if (known) return known;
  const { made } = kept;
  const list: Wanted[] = [];
  for (const mods of [data.mods, data.desecrated, data.bloodforged ?? []]) {
    const league = mods === data.bloodforged;
    const families = new Map<string, ModDef[]>();
    for (const def of mods) {
      if ((def.kind !== "prefix" && def.kind !== "suffix") || !canSpawn(def, base)) continue;
      const key = `${def.kind} ${def.type}`;
      families.set(key, [...(families.get(key) ?? []), def]);
    }
    const want = (def: ModDef, tier: number, text: string, shown: string, order?: number[]) => {
      const key = `${language} ${def.id} ${tier} ${shown}`;
      let one = made.get(key);
      if (one?.def !== def || one.text !== text) made.set(key, (one = wanted(def, tier, text, language, shown, order, league)));
      list.push(one);
    };
    for (const family of families.values()) {
      family.sort((a, b) => b.level - a.level);
      family.forEach((def, i) => {
        const one = base.domain === "tablet" ? rolledOne(def.text) : undefined;
        for (const text of [def.text, def.was, one]) {
          if (!text) continue;
          for (const { text: shown, order } of localTexts(text, language)) {
            want(def, i + 1, text, shown, order);
            if (text === def.text && !order) for (const [other, local] of otherOrders(text, shown)) want(def, i + 1, other, local);
          }
        }
      });
    }
  }
  kept.byKind.set(kind, list);
  return list;
}

/** Names of affixes, as letters: what may be before and after the base in a magic item's name. */
const affixNames = new WeakMap<ModData, { stamp: string; prefix: string[]; suffix: string[] }>();
const localNames = new Map<TooltipLanguage, { prefix: string[]; suffix: string[] }>();
function namesOf(data: ModData, language: TooltipLanguage) {
  if (language !== "en") {
    const own = (kind: "prefix" | "suffix") => [...new Set(localAffixes(language, kind).map((n) => lettersOf(n, language)))];
    if (!localNames.has(language)) localNames.set(language, { prefix: own("prefix"), suffix: own("suffix") });
    return localNames.get(language)!;
  }
  let kept = affixNames.get(data);
  if (!kept || kept.stamp !== data.generatedAt) {
    const names = (kind: string) => [...new Set([...data.mods, ...data.desecrated].filter((m) => m.kind === kind && m.name).map((m) => lettersOf(m.name, "en")))];
    affixNames.set(data, (kept = { stamp: data.generatedAt, prefix: names("prefix"), suffix: names("suffix") }));
  }
  return kept;
}

const WAYSTONE = /^Waystone \(Tier (\d+)\)$/;
/** Every base with its name's letters. */
const baseLabels = new WeakMap<ModData, { stamp: string; byLanguage: Map<TooltipLanguage, { name: string; label: string }[]> }>();
function labelsOf(data: ModData, language: TooltipLanguage): { name: string; label: string }[] {
  let kept = baseLabels.get(data);
  if (!kept || kept.stamp !== data.generatedAt) baseLabels.set(data, (kept = { stamp: data.generatedAt, byLanguage: new Map() }));
  if (!kept.byLanguage.has(language)) kept.byLanguage.set(language, baseNames(data, language).map(([shown, name]) => ({ name, label: lettersOf(shown, language) })));
  return kept.byLanguage.get(language)!;
}
/**
 * The bases an item can be: of the sixteen waystones, whose names only differ by their number, the one
 * whose number is read. Reads that don't agree on it: none of them.
 */
function basesFor(read: ReadTooltip, data: ModData, language: TooltipLanguage): { name: string; label: string }[] {
  const titles = read.reads.flatMap((lines) => rowsOf(lines, read.width, -Infinity, read.title_lines === 1 ? 50 : 90));
  const tiers = new Set(titles.flatMap((r) => TIER_WORD[language].exec(plainSigns(r.text, language))?.[1] ?? []));
  const tier = tiers.size === 1 ? [...tiers][0] : undefined;
  return labelsOf(data, language).filter(({ name }) => {
    const own = WAYSTONE.exec(name)?.[1];
    return !own || own === tier;
  });
}

/**
 * The base inside a magic item's name: "Tempered Mortuary Sword of Celebration". The name has to be
 * a prefix the game has or none, a base, and a suffix the game has or none, in the order of the game's language
 * (MAGIC_NAMES). Two different bases that fit ("Runic" + "Shortsword" or "Runic Shortsword"): none is taken.
 */
function magicBaseOf(titles: string[], bases: { name: string; label: string }[], data: ModData, language: TooltipLanguage): string | undefined {
  const { prefix, suffix } = namesOf(data, language);
  const alike = (a: string, b: string) => a === b || (b.length > 4 && similarity(a, b) >= 0.85);
  /** What is left of a name once one of these, or none, is taken off its end or its start. */
  const without = (names: string[], text: string, end: boolean) => [
    text,
    ...names.filter((n) => n && n.length < text.length && alike(end ? text.slice(-n.length) : text.slice(0, n.length), n)).map((n) => (end ? text.slice(0, -n.length) : text.slice(n.length))),
  ];
  // A Chinese base can be two characters long.
  const shortest = language === "zh-Hant" ? 2 : 3;
  const fits: { name: string; score: number }[] = [];
  for (const title of new Set(titles)) {
    const middles = new Set(
      MAGIC_NAMES[language].flatMap((order) => {
        if (order === "PBS") return without(suffix, title, true).flatMap((rest) => without(prefix, rest, false));
        if (order === "BPS") return without(suffix, title, true).flatMap((rest) => without(prefix, rest, true));
        return without(prefix, title, false).flatMap((rest) => without(suffix, rest, false));
      }),
    );
    for (const middle of middles) {
      if (middle.length < shortest) continue;
      const counts = charCounts(middle);
      for (const { name, label: wantedName } of bases) {
        if (Math.abs(wantedName.length - middle.length) > 2 || similarityBound(middle, counts, wantedName, charCounts(wantedName)) < 0.87) continue;
        const score = similarity(middle, wantedName);
        if (score >= 0.88) fits.push({ name, score });
      }
    }
  }
  const best = Math.max(0, ...fits.map((f) => f.score));
  const close = fits.filter((f) => f.score >= best - 0.05);
  return new Set(close.map((f) => data.bases[f.name]!.tags.join())).size === 1 ? close[0]!.name : undefined;
}

/** The base named under a rare item's name, or inside a magic item's, when one is clearly the closest. */
export function baseOf(read: ReadTooltip, data: ModData, language: TooltipLanguage = "en"): string | undefined {
  // The game has an option for the items' names in English, whatever its language.
  return baseIn(read, data, language) ?? (language === "en" ? undefined : baseIn(read, data, "en"));
}
function baseIn(read: ReadTooltip, data: ModData, language: TooltipLanguage): string | undefined {
  const bases = basesFor(read, data, language);
  const letters = (row: Row) => lettersOf(row.text, language);
  if (read.title_lines === 1) return magicBaseOf(read.reads.flatMap((lines) => rowsOf(lines, read.width, -Infinity, 50)).map(letters), bases, data, language);
  const heads = read.reads.flatMap((lines) => rowsOf(lines, read.width, -Infinity, 90)).map((r) => ({ text: letters(r), counts: charCounts(letters(r)) }));
  let best: { name: string; score: number } | undefined;
  let rival = 0;
  const tagsOf = (name: string) => data.bases[name]!.tags.join();
  for (const { name, label: wantedName } of bases) {
    // Under 0.8, a name is neither the one taken (0.85) nor a rival of it (0.05 less): not compared.
    const counts = charCounts(wantedName);
    const score = Math.max(
      0,
      ...heads.map((h) => (Math.abs(h.text.length - wantedName.length) > 3 || similarityBound(h.text, h.counts, wantedName, counts) < 0.79 ? 0 : similarity(h.text, wantedName))),
    );
    if (!best || score > best.score) {
      if (best && tagsOf(best.name) !== tagsOf(name)) rival = Math.max(rival, best.score);
      best = { name, score };
    } else if (tagsOf(best.name) !== tagsOf(name)) rival = Math.max(rival, score);
  }
  return best && best.score >= 0.85 && best.score - rival >= 0.05 ? best.name : undefined;
}

interface Row {
  y: number;
  text: string;
}
/** The rows of one read in the middle column: pieces at the same height are one line. */
function rowsOf(lines: ScreenLine[], width: number, from: number, to: number): Row[] {
  const rows: { y: number; parts: ScreenLine[] }[] = [];
  for (const line of lines) {
    const y = line.y + line.height / 2;
    if (y < from || y > to || line.x + line.width < LEFT || line.x > width - RIGHT) continue;
    const row = rows.find((r) => Math.abs(r.y - y) < PITCH / 2);
    if (row) row.parts.push(line);
    else rows.push({ y, parts: [line] });
  }
  return rows
    .map((r) => ({ y: r.y, text: r.parts.sort((a, b) => a.x - b.x).map((p) => p.text).join(" ") }))
    .sort((a, b) => a.y - b.y);
}

/** Every way to read these lines, one after the other. */
const together = (rows: string[][]): string[] => rows.reduce<string[]>((all, row) => all.flatMap((a) => row.map((b) => (a ? `${a} ${b}` : b))), [""]);

const scalable = (shape: string, language: TooltipLanguage) => {
  const added = UNSCALABLE[language];
  return shape.length > added.length && similarity(shape.slice(-added.length), added) >= 0.8 ? shape.slice(0, -added.length) : shape;
};

/**
 * The most tiers a waystone's modifier has. The game doesn't number them from the bottom: the ones of a
 * tier 15 waystone, second in the data, are "T1", and a tier 1 waystone's have been "T4". A waystone has
 * only one of them anyway: its text and its range are enough to know it.
 */
const WAYSTONE_TIERS = 4;

/**
 * Korean and Chinese texts are short: one syllable or character lost can leave another modifier's words ("원소 약화",
 * Elemental Weakness, without its first syllable is nearly "쇠약화", Enfeeble). How many letters that is.
 */
const ONE_SIGN: Partial<Record<TooltipLanguage, number>> = { ko: 3, "zh-Hant": 1 };

/** The modifier a text is, with the tier shown beside it (null: a league's mark hides it); undefined when none or several fit. */
function identify(texts: string[], tier: number | null, pool: Wanted[], base: BaseDef, language: TooltipLanguage): { def: ModDef; tier: number; text: string; shown: string } | undefined {
  const map = isMap(base);
  const isTier = (w: Wanted) => tier === null || (base.domain === "area" ? tier <= WAYSTONE_TIERS : w.tier === tier);
  const found: { w: Wanted; numbers: Shown[]; score: number }[] = [];
  const oneSign = ONE_SIGN[language];
  /** How many letters each of them is away, those too far included. */
  const away: { w: Wanted; letters: number }[] = [];
  for (const text of texts) {
    const { numbers, rest } = shownNumbers(plainSigns(text, language));
    const shape = scalable(lettersOf(rest, language), language);
    for (const w of pool) {
      if (w.league && tier !== null) continue;
      if (Math.abs(w.letters.length - shape.length) > 4 || !sameNumbers(numbers, w.numbers)) continue;
      const score = similarity(shape, w.letters);
      if (score >= 0.9) found.push({ w, numbers, score: isTier(w) ? score : -score });
      if (oneSign) away.push({ w, letters: Math.round((1 - score) * Math.max(shape.length, w.letters.length)) });
    }
  }
  const best = Math.max(0, ...found.map((f) => Math.abs(f.score)));
  const close = found.filter((f) => Math.abs(f.score) >= best - 0.05);
  // Two modifiers fit, or the tier is another one's: nothing is sure.
  if (!close.length || close.some((f) => f.score < 0)) return undefined;
  // A tablet can have one line from two modifiers: the map check marks the line.
  if (new Set(close.map(({ w }) => (map ? ruleKey(w.text) : `${w.def.kind} ${ruleKey(w.def.text)}`))).size !== 1) return undefined;
  // Without a tier to check, the range alone tells it: one tier only may have it.
  if (tier === null && new Set(close.map(({ w }) => `${w.def.id} ${w.tier}`)).size !== 1) return undefined;
  const { w, numbers } = close[0]!;
  if (oneSign && best < 1) {
    const nearest = Math.min(...away.filter((a) => ruleKey(a.w.text) === ruleKey(w.text)).map((a) => a.letters));
    if (away.some((a) => a.letters <= nearest + oneSign && ruleKey(a.w.def.text) !== ruleKey(w.def.text))) return undefined;
  }
  return { def: w.def, tier: w.tier, ...bothTexts(w, numbers) };
}
/** The text found, with the values on screen: in English, and as the game shows it. */
const bothTexts = (w: Wanted, numbers: Shown[]) => ({ text: withValues(w.text, w.order ? w.order.map((at) => numbers[at]!) : numbers), shown: withValues(w.shown, numbers) });

/** The modifiers known for sure, each with its tier and the user's mark. */
export function knownLines(read: ReadTooltip, data: ModData, rules: ItemRules | undefined, language: TooltipLanguage = "en", baseName = baseOf(read, data, language)): KnownLine[] {
  if (!baseName) return [];
  const base = data.bases[baseName]!;
  const pool = poolOf(baseName, data, language);
  const itemClass = classLabel(base.itemClass);
  const rows = read.reads.map((lines) => rowsOf(lines, read.width, 80, Infinity));
  /** The texts read at this height, one per read. */
  const at = (y: number) => [...new Set(rows.flatMap((r) => r.filter((row) => Math.abs(row.y - y) <= OFF).map((row) => row.text)))];
  const labels = [...read.tiers].sort((a, b) => a.y - b.y);
  const known: (KnownLine | undefined)[] = labels.map((label) => {
    const league = !label.tier && !!label.league && !isMap(base);
    if (!label.tier && !league) return undefined;
    // A label is at the middle of its modifier's lines.
    const fits: KnownLine[] = [];
    for (let n = 1; n <= MAX_LINES; n++) {
      const top = label.y - (n * PITCH) / 2;
      const lines = Array.from({ length: n }, (_, i) => at(top + (i + 0.5) * PITCH));
      if (lines.some((l) => !l.length)) continue;
      const found = identify(together(lines), label.tier || null, pool, base, language);
      if (!found) continue;
      const { def } = found;
      const tier = label.tier || found.tier;
      fits.push({ y: label.y, top, bottom: top + n * PITCH, ...found, tier, ...(league && { league }), grade: isMap(base) ? undefined : gradeOf(ruleFor(rules, ruleKey(def.text), itemClass), tier) });
    }
    return fits.length === 1 ? fits[0] : undefined;
  });
  // Each line belongs to one modifier: two that share one, or a line left between two, are both unsure.
  const unsure = new Set<number>();
  for (let i = 0; i + 1 < known.length; i++) {
    const [a, b] = [known[i], known[i + 1]];
    if (a && b && Math.abs(a.bottom - b.top) > PITCH / 2) unsure.add(i).add(i + 1);
  }
  return known.filter((k, i): k is KnownLine => !!k && !unsure.has(i));
}

const IMPLICITS: Record<string, string[] | undefined> = baseImplicits.bases;

/** The data's text with the values on screen: "+(20-30) to Spirit" → "+29(20-30) to Spirit". */
function withValues(text: string, shown: Shown[]): string {
  let i = 0;
  return text.replace(DATA, (all, from?: string) => {
    const { value } = shown[i++]!;
    return from === undefined ? all : `${from.startsWith("-") ? "-" : ""}${value}${all}`;
  });
}

/**
 * The base's own implicits known for sure, with the user's mark for their value. The value decides the
 * colour, so two reads must agree on it: a digit misread can stay inside the range.
 */
export function knownImplicits(read: ReadTooltip, data: ModData, rules: ItemRules | undefined, language: TooltipLanguage = "en", baseName = baseOf(read, data, language)): KnownImplicit[] {
  const own = baseName ? IMPLICITS[baseName] : undefined;
  if (!baseName || !own) return [];
  const itemClass = classLabel(data.bases[baseName]!.itemClass);
  const labels = [...read.tiers].sort((a, b) => a.y - b.y);
  const first = labels.findIndex((l) => l.tier || l.league);
  // Implicits are above every modifier.
  const above = first < 0 ? labels : labels.slice(0, first);
  const rows = read.reads.map((lines) => rowsOf(lines, read.width, 80, Infinity));
  const pool = poolOf(baseName, data, language);
  const item: ParsedItem = { language: "en", itemClass, rarity: "Rare", baseType: baseName, corrupted: false, unidentified: false, isAdvancedCopy: true, runes: [], enchants: [], mods: [] };
  const tablet = data.bases[baseName]!.domain === "tablet";
  const all: (KnownImplicit & { score: number })[] = [];
  for (const target of own.flatMap((text) => localTexts(text, language).map((local) => wanted({ text } as ModDef, 0, text, language, local.text, local.order)))) {
    const { text } = target;
    // A modifier with the very same text, its tier under the cursor, would look like the implicit.
    if (pool.some((w) => !w.league && w.letters === target.letters && JSON.stringify(w.numbers) === JSON.stringify(target.numbers)) && !apart(labels, first, read, data, language, baseName)) continue;
    const fits: typeof all = [];
    for (const label of above) {
      for (let n = 1; n <= MAX_LINES; n++) {
        const top = label.y - (n * PITCH) / 2;
        const votes = rows.flatMap((seen) => {
          const lines = Array.from({ length: n }, (_, i) => seen.filter((row) => Math.abs(row.y - top - (i + 0.5) * PITCH) <= OFF).map((row) => row.text));
          if (lines.some((l) => l.length !== 1)) return [];
          const { numbers, rest } = shownNumbers(plainSigns(lines.flat().join(" "), language));
          const score = similarity(lettersOf(rest, language), target.letters);
          if (score < 0.9) return [];
          if (tablet) {
            const left = usesLeft(numbers, target);
            return left ? [{ text: text.replace(/\d+ uses/, `${left} ${left === 1 ? "use" : "uses"}`), shown: withValues(target.shown, numbers), score }] : [];
          }
          return sameNumbers(numbers, target.numbers) ? [{ ...bothTexts(target, numbers), score }] : [];
        });
        if (votes.length < Math.min(2, rows.length) || new Set(votes.map((v) => v.text)).size !== 1) continue;
        fits.push({ top, bottom: top + n * PITCH, ...votes[0]!, score: Math.min(...votes.map((v) => v.score)) });
      }
    }
    if (fits.length === 1) all.push(fits[0]!);
  }
  // Two implicits a word apart ("fuego", "hielo") can both fit one line: the closest, when it clearly is.
  const sure = all.filter((a) => !all.some((b) => b.text !== a.text && b.top < a.bottom && a.top < b.bottom && b.score > a.score - 0.05));
  const known = [...new Map(sure.map(({ score: _, ...k }) => [k.text, k])).values()];
  return known.flatMap((k) => (tablet ? [k] : graded(k, item, data, rules))).sort((a, b) => a.top - b.top);
}

/** A tablet's "10 uses remaining" goes down as it is used, without a range: how many are left. Undefined when the numbers
 *  aren't these: Korean can have one of its own before it ("1 additional"). */
function usesLeft(shown: Shown[], { numbers, order }: Wanted): number | undefined {
  const at = order?.[0] ?? 0;
  const [left, full] = [shown[at], numbers[at]];
  if (!left || !full || !("value" in full) || left.range !== undefined || !Number.isInteger(left.value) || left.value < 1 || left.value > full.value) return undefined;
  const others = <T>(list: T[]) => list.filter((_, i) => i !== at);
  return sameNumbers(others(shown), others(numbers)) ? left.value : undefined;
}

/** Whether the first modifier is known and doesn't follow the line above it: a group ends between the two. */
function apart(labels: ReadTooltip["tiers"], first: number, read: ReadTooltip, data: ModData, language: TooltipLanguage, baseName: string): boolean {
  const next = first > 0 && knownLines(read, data, undefined, language, baseName).find((k) => k.y === labels[first]!.y);
  // Modifiers follow each other without a gap.
  return !!next && next.top - (labels[first - 1]!.y + PITCH / 2) > PITCH / 5;
}

/** Its mark; an implicit of several stats has one for each line. */
function graded(found: KnownImplicit, item: ParsedItem, data: ModData, rules: ItemRules | undefined): KnownImplicit[] {
  const lines = found.text.split("\n");
  const rows = Math.round((found.bottom - found.top) / PITCH);
  if (lines.length === 1 || knownStat(statKey(lines.join(" ")), data, item)) return [{ ...found, grade: implicitGrade(lines.join(" "), item, data, rules) }];
  const shown = found.shown.split("\n");
  // One of its lines is cut in two: which rows are whose isn't guessed.
  if (rows !== lines.length || shown.length !== lines.length) return [found];
  return lines.map((text, i) => ({ text, shown: shown[i]!, top: found.top + i * PITCH, bottom: found.top + (i + 1) * PITCH, grade: implicitGrade(text, item, data, rules) }));
}

/** The colour of each mark of the map check: those of the tier marks, from the worst to the best. */
const MAP_GRADES: Record<Mark, Grade> = { brick: "low", danger: "fair", wanted: "good" };

/** A waystone's or a tablet's modifier, with the mark of each of its lines. */
function mapGraded(found: { top: number; bottom: number; text: string; shown: string }, data: ModData, profile: MapProfile): { top: number; bottom: number; grade?: Grade }[] {
  const { top, bottom } = found;
  const known = (line: string) => knownStat(line, data);
  const lines = found.text.split("\n");
  const shown = found.shown.split("\n");
  const own = lines.map((line, i) => {
    const mark = activeMark(line, profile, known);
    // A line the map check doesn't know in the game's language keeps its marks under its own words.
    const other = shown.length === lines.length && shown[i] !== line && !known(shown[i]!) ? activeMark(shown[i]!, profile, known) : undefined;
    return mark && other && mark !== other ? undefined : (mark ?? other);
  });
  const grades = own.map((mark) => mark && MAP_GRADES[mark]);
  if (new Set(grades).size === 1) return [{ top, bottom, grade: grades[0] }];
  // One of its lines is cut in two: which rows are whose isn't guessed.
  if (Math.round((bottom - top) / PITCH) !== grades.length || shown.length !== lines.length) return [];
  return grades.map((grade, i) => ({ top: top + i * PITCH, bottom: top + (i + 1) * PITCH, grade }));
}

/** A percentage has its sign, which can pass for a digit ("+60%" read "460%"); its "%" is often read "0/0" or "0/6". */
const PERCENT = /\+\s*(\d{1,3}?)\s*(?:%|0\s*\/\s*[0-9O])(?!\d)/gi;
/** Any other number, alone on its line: "Revives Available: 1". */
const ALONE = /^\D*?(\d{1,2})\s*$/;

/**
 * What a waystone shows at its top: "Item Rarity: +25%". The names are grey, lost with the game behind them: one read may
 * be the only one to have them. No range tells a digit misread: two reads must agree on the value, and none give another.
 */
export function knownStats(read: ReadTooltip, language: TooltipLanguage = "en"): { top: number; bottom: number; key: WaystoneStat; value: number }[] {
  const reads = read.stats ?? [];
  const names = STAT_NAMES.map(({ name, ...stat }) => ({ ...stat, letters: lettersOf(name, language) })).filter((n) => n.letters);
  const rows = reads.flatMap((lines) => rowsOf(lines, read.width, 0, Infinity)).map(({ y, text }) => ({ y, text: plainSigns(text, language) }));
  const named = new Map<WaystoneStat, { y: number; percent: boolean; twice: boolean }>();
  for (const { y, text } of rows) {
    const letters = lettersOf(text, language);
    const found = names.find((n) => similarity(letters, n.letters) >= 0.9);
    if (!found) continue;
    const seen = named.get(found.key);
    if (!seen) named.set(found.key, { y, percent: found.percent, twice: false });
    // One name at two places: which one is it?
    else if (Math.abs(seen.y - y) > OFF) seen.twice = true;
  }
  return [...named].flatMap(([key, { y, percent, twice }]) => {
    const values = rows
      .filter((row) => Math.abs(row.y - y) <= OFF)
      .flatMap(({ text }) => (percent ? [...text.matchAll(PERCENT)].map((m) => m[1]) : (ALONE.exec(text)?.[1] ?? [])))
      .map(Number);
    if (twice || values.length < 2 || new Set(values).size !== 1) return [];
    return [{ top: y - PITCH / 2, bottom: y + PITCH / 2, key, value: values[0]! }];
  });
}

export interface TooltipColors {
  /** Highlights the tier labels themselves. */
  tierLabels: boolean;
  /** The tiers highlighted (1: T1…). */
  tiers: number[];
  tierColor: string;
  /** The colours of the user's tier marks. */
  good: string;
  fair: string;
  low: string;
}
export interface TooltipMarks {
  /** The game's language: the one given, or the one that recognised a modifier; null when neither is known. */
  language: TooltipLanguage | null;
  /** For the log: whether the item's base was recognised, and how many modifiers were. */
  base: boolean;
  known: number;
  /** The tiers read beside a line that isn't recognised, from the top. */
  missed: number[];
  /** Lines to colour, from the top of the tooltip. */
  lines: { top: number; bottom: number; color: string }[];
  /** Tier labels to colour, by their middle. */
  labels: { y: number; color: string }[];
}

/**
 * What to colour: a line by its mark, a tier label by its tier, each on its own. An implicit's "I" stays as it is.
 * `maps`: the profile whose map marks colour waystones and tablets; undefined when the map check is off.
 * Their tier labels stay as they are: a tablet's modifiers have one tier only, a waystone's are nearly all "T1".
 * `stats`: the colours of a waystone's stats, by the same profile; undefined when they are off.
 * `language`: the game's, known from the last item copied; none copied yet: the first one that recognises something.
 */
export function tooltipMarks(read: ReadTooltip, data: ModData, rules: ItemRules | undefined, colors: TooltipColors, maps?: MapProfile, language?: TooltipLanguage | null, stats?: Required<StatColors>): TooltipMarks {
  const marks = (as: TooltipLanguage): TooltipMarks => ({ language: as, ...marksIn(read, data, rules, colors, maps, as, stats) });
  if (language) return marks(language);
  let first: TooltipMarks | undefined;
  for (const as of LATIN_LANGUAGES) {
    const found = marks(as);
    if (found.known) return found;
    first ??= found;
  }
  return { ...first!, language: null };
}
function marksIn(read: ReadTooltip, data: ModData, rules: ItemRules | undefined, colors: TooltipColors, maps: MapProfile | undefined, language: TooltipLanguage, stats?: Required<StatColors>): Omit<TooltipMarks, "language"> {
  const base = baseOf(read, data, language);
  const known = knownLines(read, data, rules, language, base);
  const implicits = knownImplicits(read, data, rules, language, base);
  const map = !!base && isMap(data.bases[base]!);
  const marked: { top: number; bottom: number; grade?: Grade }[] = map ? (maps ? [...implicits, ...known].flatMap((k) => mapGraded(k, data, maps)) : []) : [...implicits, ...known];
  const ranked = stats && maps && base && data.bases[base]!.domain === "area" ? knownStats(read, language) : [];
  return {
    base: !!base,
    known: known.length,
    missed: read.tiers.filter((t) => t.tier && !known.some((k) => k.y === t.y)).map((t) => t.tier!),
    lines: [
      ...ranked.flatMap(({ top, bottom, key, value }) => {
        const mark = statMark(value, marksOf(maps!, key));
        return mark ? [{ top, bottom, color: stats![mark] }] : [];
      }),
      ...marked.flatMap((k) => (k.grade ? [{ top: k.top, bottom: k.bottom, color: colors[k.grade] }] : [])),
    ],
    labels: colors.tierLabels && !map ? known.filter((k) => !k.league && colors.tiers.includes(k.tier)).map((k) => ({ y: k.y, color: colors.tierColor })) : [],
  };
}

/**
 * Gets the modifiers of every kind of base ready, one kind per step, so that the first tooltip read is
 * matched as fast as the next ones. The caller spreads the steps out.
 */
export function* getReady(data: ModData, rules: ItemRules | undefined, colors: TooltipColors): Generator<void> {
  const line = (text: string, y: number): ScreenLine => ({ text, x: 300, y: y - 10, width: 300, height: 20 });
  // Made up: a rare item, then a magic one, each with an implicit.
  for (const [title_lines, title] of [[2, "Solar Amulet"], [1, "Solar Amulet of Legend"]] as const) {
    const lines = [line(title, title_lines * 30 - 5), line("+12(10-15) to Spirit", 200), line("+30(30-39) to maximum Life", 300)];
    tooltipMarks({ width: 900, title_lines, reads: [lines, lines], tiers: [{ y: 200, tier: null }, { y: 300, tier: 1 }] }, data, rules, colors, undefined, "en");
    yield;
  }
  const kinds = new Map(Object.entries(data.bases).map(([name, base]) => [kindOf(base), name]));
  for (const name of kinds.values()) {
    poolOf(name, data, "en");
    yield;
  }
}
