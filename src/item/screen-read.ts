/**
 * Screen read: the lines Windows' OCR read on screen, matched to the modifiers the item can get
 * (regular and desecrated), with the tier their values fall in. For what can't be copied, like
 * the Well of Souls' options.
 */
import type { ModFamily, ModTier } from "./possible-mods";

export interface ScreenLine {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** What the game shows, when `text` is its English version (screen-language.ts). */
  shown?: string;
}

export interface ScreenMatch {
  /** The text as read (its lines joined). */
  text: string;
  /** The game's own text, when it isn't in English. */
  shown?: string;
  family: ModFamily;
  /** The tier the values read fall in; undefined when they fit none (a number misread). */
  tier?: ModTier;
  /** Its rank among every tier of the family, 1 = best. */
  rank?: number;
  /** How good the roll is within the tier, 0 to 1 (first value). */
  roll?: number;
  /** 0 to 1: how close the text read is to the modifier's. */
  score: number;
  /** Position on screen: the box of its lines (a label goes at their right). */
  x: number;
  y: number;
  width: number;
  height: number;
  /** The bottom of its last line. */
  bottom: number;
}

/** Numbers, with a "(min-max)" range or a "min-max" pair after them taken as part of them. */
const NUMBER = /[+-]?\d+(?:[.,]\d+)?/g;
export const VALUE_GROUP = /[+-]?\(?\d+(?:[.,]\d+)?(?:\s*[-–]\s*\d+(?:[.,]\d+)?)?\)?/g;

/** "(110-134)% increased Physical Damage" → "#% increased physical damage". */
export function skeleton(text: string): string {
  return text
    .toLowerCase()
    .replace(/(\d)\s*\(\s*-?[\d.,]+\s*[-–]\s*-?[\d.,]+\s*\)/g, "$1") // "111(110-134)" → "111", "-13(-15--10)" → "-13"
    .replace(VALUE_GROUP, "#")
    .replace(/[^a-z#%+]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** OCR slips: digits read for letters ("lncreased", "Physlcal", "0f"), and "2%" read "20/0" or "20/6". */
export function cleanOcr(text: string): string {
  return text
    .replace(/[|]/g, "l")
    .replace(/(\d)[0o]\/[0o6](?=\s+[a-z])/gi, "$1%")
    .replace(/(?<=[A-Za-z])[0](?=[A-Za-z])|(?<=\b)0(?=[a-z])/g, "o")
    .replace(/(?<=[A-Za-z])1(?=[A-Za-z])|(?<=[A-Za-z])1\b/g, "l")
    .replace(/(?<=[A-Za-z])5(?=[A-Za-z])/g, "s");
}

/** The values written in a line, in order: "111(110-134)%" gives 111. */
export function values(text: string): number[] {
  const out: number[] = [];
  const stripped = text.replace(/(\d)\s*\(\s*-?[\d.,]+\s*[-–]\s*-?[\d.,]+\s*\)/g, "$1");
  // A minus counts ("-13% to Cold Resistance"), not the dash of "10-20" after a digit.
  for (const m of stripped.matchAll(NUMBER)) {
    const n = Number(m[0].replace(",", "."));
    out.push(/\d/.test(stripped[(m.index ?? 0) - 1] ?? "") ? Math.abs(n) : n);
  }
  return out;
}

/** A tier's text as one range per value: "(10-20)% … +5 to …" → [[10,20],[5,5]]. */
export function ranges(text: string): [number, number][] {
  const out: [number, number][] = [];
  // Signed: "(-15--10)" is [-15, -10]; a "-" right after a digit is the range's dash.
  for (const m of text.matchAll(/\(\s*(-?[\d.]+)\s*[-–]\s*(-?[\d.]+)\s*\)|(?<![\d)])(-?[\d.]+)|([\d.]+)/g)) {
    if (m[4] !== undefined) {
      out.push([Number(m[4]), Number(m[4])]);
      continue;
    }
    // "(45-41)% reduced": the game writes some from the highest.
    if (m[1] !== undefined) out.push([Math.min(Number(m[1]), Number(m[2])), Math.max(Number(m[1]), Number(m[2]))]);
    else out.push([Number(m[3]), Number(m[3])]);
  }
  return out;
}

/** 1 = same text, 0 = nothing alike (Levenshtein). */
export function similarity(a: string, b: string): number {
  if (a === b) return 1;
  if (!a.length || !b.length) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return 1 - prev[b.length] / Math.max(a.length, b.length);
}

/** How many times each character is in a text. */
export type CharCounts = Map<string, number>;
export function charCounts(text: string): CharCounts {
  const counts: CharCounts = new Map();
  for (const c of text) counts.set(c, (counts.get(c) ?? 0) + 1);
  return counts;
}
/** At most this similarity, from the characters alone: rules most texts out without comparing them. */
export function similarityBound(a: string, aCounts: CharCounts, b: string, bCounts: CharCounts): number {
  const longest = Math.max(a.length, b.length);
  if (!longest || Math.min(a.length, b.length) / longest < 0.5) return longest ? Math.min(a.length, b.length) / longest : 1;
  let shared = 0;
  for (const [c, n] of aCounts) shared += Math.min(n, bCounts.get(c) ?? 0);
  return shared / longest;
}

const MIN_SCORE = 0.8;
/** From this score, a text cut in two is known for sure. */
const SURE_SCORE = 0.9;

/**
 * The modifiers recognised among the lines read, best match per line, top to bottom. A
 * modifier of several lines (hybrids) needs them right under each other: two options aren't one.
 * One too long for its column is read in two or three lines, close to each other: they are joined,
 * unless the next line is a modifier by itself.
 */
export function matchScreen(lines: ScreenLine[], families: ModFamily[]): ScreenMatch[] {
  const read = [...lines]
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map((l) => ({ line: l, text: cleanOcr(l.text), shape: skeleton(cleanOcr(l.text)) }))
    .filter((l) => l.shape.replace(/[^a-z]/g, "").length >= 6)
    .map((l) => ({ ...l, counts: charCounts(l.shape) }));
  // Each family's text shape, line by line (from its best tier).
  const shapes = families.map((f) => ({ family: f, lines: (f.allTiers[0] ?? f.tiers[0]).text.split("\n").map(skeleton).map((shape) => ({ shape, counts: charCounts(shape) })) }));

  const found: ScreenMatch[] = [];
  const used = new Set<number>();
  /** The line right under this one, in the same column: the next option of a list is further down. */
  const under = (i: number) => {
    const { x, y, width, height } = read[i].line;
    return read.findIndex(
      ({ line: l }, k) => k > i && !used.has(k) && l.y > y + height / 2 && l.y - y <= 2.5 * Math.max(height, l.height) && l.x < x + width && x < l.x + l.width,
    );
  };
  const singles = shapes.filter((s) => s.lines.length === 1);
  /** How close a text is to the modifier of one line nearest to it. */
  const alone = new Map<number, number>();
  const ownScore = (i: number) => {
    let score = alone.get(i);
    if (score === undefined) {
      score = 0;
      for (const { lines: [l] } of singles) if (similarityBound(read[i].shape, read[i].counts, l.shape, l.counts) > score) score = Math.max(score, similarity(read[i].shape, l.shape));
      alone.set(i, score);
    }
    return score;
  };
  /** This line with the next ones of the same text. */
  const joinedFrom = (block: number[]) => {
    const all: { text: string; shape: string; counts: CharCounts; count: number }[] = [];
    let text = read[block[0]].text;
    for (let k = 1; k < Math.min(block.length, 3); k++) {
      const [top, line] = [read[block[k - 1]].line, read[block[k]].line];
      if (line.y - top.y > 1.9 * Math.max(top.height, line.height) || ownScore(block[k]) >= SURE_SCORE) break;
      text += ` ${read[block[k]].text}`;
      const shape = skeleton(text);
      all.push({ text, shape, counts: charCounts(shape), count: k + 1 });
    }
    return all;
  };
  for (let i = 0; i < read.length; i++) {
    if (used.has(i)) continue;
    let best: { family: ModFamily; score: number; count: number; joined?: string } | undefined;
    const block = [i];
    for (let next = i; (next = under(next)) >= 0; ) block.push(next);
    for (const s of shapes) {
      if (s.lines.length > block.length) continue;
      const enough = MIN_SCORE * s.lines.length - 1e-9;
      if (s.lines.reduce((sum, l, k) => sum + similarityBound(read[block[k]].shape, read[block[k]].counts, l.shape, l.counts), 0) < enough) continue;
      let total = 0;
      for (let k = 0; k < s.lines.length; k++) total += similarity(read[block[k]].shape, s.lines[k].shape);
      const score = total / s.lines.length;
      if (score < MIN_SCORE) continue;
      const better = !best || score > best.score || (score === best.score && s.lines.length > best.count);
      // The same text twice (a prefix and a suffix…): the one that can have these values.
      const fits = () => {
        const found = values(block.slice(0, s.lines.length).map((k) => read[k].text).join("\n"));
        return !tierOf(best!.family, found).tier && !!tierOf(s.family, found).tier;
      };
      if (better || (score === best!.score && s.lines.length === best!.count && fits())) best = { family: s.family, score, count: s.lines.length };
    }
    for (const whole of joinedFrom(block)) {
      for (const { family, lines: [l] } of singles) {
        if (similarityBound(whole.shape, whole.counts, l.shape, l.counts) < MIN_SCORE) continue;
        const score = similarity(whole.shape, l.shape);
        // Known for sure, the whole text wins over its first line, which may be another modifier.
        const sure = score >= SURE_SCORE && best?.count === 1 && best.family !== family;
        const fits = () => score === best!.score && best!.count === whole.count && !tierOf(best!.family, values(whole.text)).tier && !!tierOf(family, values(whole.text)).tier;
        if (score >= MIN_SCORE && (!best || sure || score > best.score || fits())) best = { family, score, count: whole.count, joined: whole.text };
      }
    }
    if (!best) continue;
    const taken = block.slice(0, best.count);
    const parts = taken.map((k) => read[k]);
    taken.forEach((k) => used.add(k));
    const text = best.joined ?? parts.map((p) => p.text).join("\n");
    const x = Math.min(...parts.map((p) => p.line.x));
    const right = Math.max(...parts.map((p) => p.line.x + p.line.width));
    const last = parts[parts.length - 1].line;
    const box = { x, y: parts[0].line.y, width: right - x, height: parts[0].line.height, bottom: last.y + last.height };
    const shown = parts.some((p) => p.line.shown) ? { shown: parts.map((p) => p.line.shown ?? p.text).join("\n") } : {};
    found.push({ text, ...shown, family: best.family, score: best.score, ...box, ...tierOf(best.family, values(text)) });
  }
  return found;
}

/** The tier whose ranges hold every value read, best tier first. */
export function tierOf(family: ModFamily, read: number[]): Pick<ScreenMatch, "tier" | "rank" | "roll"> {
  const all = family.allTiers.length ? family.allTiers : family.tiers;
  for (let i = 0; i < all.length; i++) {
    const r = ranges(all[i].text);
    if (!r.length || r.length !== read.length) continue;
    if (r.every(([lo, hi], k) => read[k] >= lo - 1e-9 && read[k] <= hi + 1e-9)) {
      const [lo, hi] = r[0];
      return { tier: all[i], rank: i + 1, roll: hi > lo ? (read[0] - lo) / (hi - lo) : 1 };
    }
  }
  return {};
}

export interface NameMatch {
  /** The item's name, as priced. */
  name: string;
  /** The text as read. */
  text: string;
  /** A stack size read with it ("3x", "x3"), else 1. */
  count: number;
  score: number;
  /** The line's box on screen. */
  x: number;
  y: number;
  width: number;
  height: number;
}

/** "Greater Rune of Leadership" → "greater rune of leadership": letters only, for names. */
const nameShape = (s: string) =>
  s
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^a-z]+/g, " ")
    .trim();

/**
 * The priced items named among the lines read (runes, currency, essences…), top to bottom.
 * A line holding a name with more text around it counts too; the longest name wins.
 */
/**
 * Where the "experimental" note goes: above the top line of the biggest column of labels (their
 * right edges lined up, as in a stash or reward list), not above a lone name read elsewhere on
 * screen (a minimap label…).
 */
export function noteAnchor<T extends { x: number; y: number; width: number; height: number }>(lines: T[]): T | undefined {
  return [...mainColumn(lines)].sort((a, b) => a.y - b.y)[0];
}

/** The biggest column of lines whose right edges line up (a stash or reward list). */
export function mainColumn<T extends { x: number; y: number; width: number; height: number }>(lines: T[]): T[] {
  const right = (l: T) => l.x + l.width;
  let best: T[] = [];
  for (const line of lines) {
    const column = lines.filter((l) => Math.abs(right(l) - right(line)) <= line.height * 3);
    if (column.length > best.length) best = column;
  }
  return best;
}

/**
 * The lines of a list only: with three lines or more lined up, a name read elsewhere on screen
 * (the minimap's "Verisium Anvil"…) is left out.
 */
export function inList<T extends { x: number; y: number; width: number; height: number }>(lines: T[]): T[] {
  const column = mainColumn(lines);
  return column.length >= 3 ? lines.filter((l) => column.includes(l)) : lines;
}

/** A gem among the rewards: "Skill: Repulsion", "Support: Concussive Runes", "Skill Level 20: Repulsion". */
export interface GemReward {
  /** Undefined when only "Level 20: Repulsion" was read: Windows sometimes loses the first word. */
  kind?: "skill" | "support";
  /** Undefined when the line has none; NaN when it has one that can't be read. */
  level?: number;
  name: string;
}
const GEM_LEVEL = "[li1]eve[li1]\\s*";
/** With the OCR's slips: "Ski11", "Leve1 2O", ";" or "." for ":", or no ":" at all after a level. */
const GEM_REWARD = new RegExp(
  // LazyTrader 2: also after a few characters read from the gem's icon ("G} Skill Level 20: …").
  `^\\s*(?:\\S{1,4}\\s+)?(?:(?:(?<skill>sk[il1]{2,3})|[s5]upp[o0]rt)\\s*(?:[:;]|${GEM_LEVEL}(?:(?<level>[^\\s:;.,]{0,3})\\s*[:;.,]|(?<open>\\d{1,2})\\s))|${GEM_LEVEL}(?<alone>\\d[\\do]?)\\s*[:;])\\s*(?<name>[a-z]{2}.*)$`,
  "i",
);
/** The gem a line names as a reward; undefined for any other line. */
export function gemReward(text: string): GemReward | undefined {
  const read = GEM_REWARD.exec(cleanOcr(text))?.groups;
  if (!read) return undefined;
  const digits = (read.level ?? read.open ?? read.alone)?.replace(/o/gi, "0").replace(/[il]/gi, "1");
  return {
    kind: read.alone ? undefined : read.skill ? "skill" : "support",
    level: digits === undefined ? undefined : /^\d+$/.test(digits) ? Number(digits) : NaN,
    name: read.name!.trim(),
  };
}
/** The gem a price is for: named as a reward, or "Repulsion (Level 20)". */
function quotedReward(name: string): GemReward | undefined {
  const [, gem, level] = /^(.+) \(Level (\d+)\)$/.exec(name) ?? [];
  return gem ? { level: Number(level), name: gem } : gemReward(name);
}
/** Letters only, those the OCR takes for one another made the same. */
export const gemLetters = (name: string) => nameShape(name).replace(/ /g, "").replace(/l/g, "i");
/** This price is that very gem's, at that very level: no near name, as "II" is not "I". */
function isGemQuote(gem: GemReward, name: string): boolean {
  const quoted = quotedReward(name);
  return !!quoted && quoted.level === gem.level && (!quoted.kind || quoted.kind === gem.kind) && gemLetters(quoted.name) === gemLetters(gem.name);
}

/** The title of the game's reward window, in English: its French and Spanish ones aren't in the game data we have. */
const RUNESHAPE_TITLE = "runeshapecombinations";
/** Written in small letters, as the game's windows are. Item names on the ground are all in capitals. */
function smallLetters(text: string): boolean {
  const small = text.match(/\p{Ll}/gu)?.length ?? 0;
  return small > 0 && small >= (text.match(/\p{Lu}/gu)?.length ?? 0);
}
/** A reward's start, its number often misread ("IX", "vx", "'x"), or a gem's. */
const startsAsReward = (text: string) => /^\s*\S{0,3}[x×]\s/i.test(text) || !!gemReward(text);

/**
 * The rewards of the Runeshape Combinations window among the names recognised, when loot lies on the ground too:
 * the loot often has more names than the window. Undefined when nothing tells the window is open.
 * Its title is in a font Windows seldom reads, so its rows are known by themselves: in small letters (the
 * loot is in capitals) and ending at the very same place on the right (the loot is centred).
 */
export function runeshapeRows<T extends ScreenLine>(lines: ScreenLine[], names: T[]): T[] | undefined {
  const title = lines.find((l) => smallLetters(l.text) && similarity(nameShape(l.text).replace(/ /g, ""), RUNESHAPE_TITLE) >= 0.7);
  const right = (l: ScreenLine) => l.x + l.width;
  let rows = names.filter((n) => smallLetters(n.text));
  if (title) {
    const middle = title.x + title.width / 2;
    rows = rows.filter((r) => r.y > title.y && right(r) > middle && right(r) - middle < 20 * title.height);
  } else if (rows.length === names.length) return undefined;

  /** The lines ending where this one does, each close under the other: rewards without a price count too. */
  const columnOf = (row: ScreenLine) => {
    const aligned = lines.filter((l) => smallLetters(l.text) && Math.abs(right(l) - right(row)) <= row.height / 2).sort((a, b) => a.y - b.y);
    const near = (a: ScreenLine, b: ScreenLine) => Math.abs(a.y - b.y) <= 8 * row.height;
    let from = aligned.findIndex((l) => l.y === row.y && l.x === row.x);
    if (from < 0) return [row];
    let to = from;
    while (from > 0 && near(aligned[from - 1]!, aligned[from]!)) from--;
    while (to < aligned.length - 1 && near(aligned[to]!, aligned[to + 1]!)) to++;
    return aligned.slice(from, to + 1);
  };
  let best: { column: ScreenLine[]; named: T[]; score: number } | undefined;
  for (const row of rows) {
    const column = columnOf(row);
    const named = rows.filter((r) => column.some((l) => l.x === r.x && l.y === r.y));
    const starts = named.some((r) => startsAsReward(r.text));
    // A lone name in small letters may be anything (the chat…): it must start as a reward does.
    if (!title && column.length < 2 && !starts) continue;
    const score = named.length * 100 + (starts ? 50 : 0) + column.length;
    if (!best || score > best.score) best = { column, named, score };
  }
  if (!best) return title ? [] : undefined;
  // Names in small letters, most of them not lined up: another screen.
  if (!title && best.named.length * 2 < rows.length) return undefined;
  // A row whose last letters weren't read ends a little before the others.
  const { column } = best;
  const [first, last] = [column[0]!, column[column.length - 1]!];
  return rows.filter((r) => r.y >= first.y - 4 * r.height && r.y <= last.y + 4 * r.height && Math.abs(right(r) - right(first)) <= 3 * r.height);
}

/** The names to put a price on: the Runeshape window's when it is open, else those of the biggest list. */
export function rewardRows<T extends ScreenLine>(lines: ScreenLine[], names: T[]): T[] {
  return runeshapeRows(lines, names) ?? inList(names);
}

export function matchNames(lines: ScreenLine[], names: string[]): NameMatch[] {
  const numbers = (s: string): string[] => s.match(/\d+/g) ?? [];
  const known = names.map((name) => ({ name, shape: nameShape(name), numbers: numbers(name), gem: /^(?:skill|support)\b/i.test(name) && !!gemReward(name) })).filter((n) => n.shape.length >= 4);
  const found: NameMatch[] = [];
  for (const line of [...lines].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const text = cleanOcr(line.text);
    const gem = gemReward(line.text);
    const shape = nameShape(text);
    if (shape.length < 4) continue;
    const words = shape.split(" ");
    // Without the stack size ("1x"), which isn't part of a name.
    const inLine = numbers(text.replace(/\d+\s*[x×]\s|\b[x×]\s*\d+/gi, " "));
    let best: { name: string; score: number; rank: number } | undefined;
    for (const n of known) {
      // A gem isn't the rune of the same name, nor the same gem at another level.
      if (gem) {
        if (isGemQuote(gem, n.name)) best = { name: n.name, score: 1, rank: Infinity };
        continue;
      }
      if (n.gem) continue;
      // A number in the name (a gem's level) must be the line's: "Level 19" isn't "Level 12".
      if (n.numbers.some((d) => !inLine.includes(d))) continue;
      let score = similarity(shape, n.shape);
      // The name inside a longer line ("3x Greater Exalted Orb"): the line's words, as many as
      // the name's, compared with it (OCR slips included).
      const size = n.shape.split(" ").length;
      // Spaces left out: the OCR splits or joins words ("Myrk s", "RuneofSummer"), so windows of
      // one word more or less count too.
      if (score < 0.9 && n.shape.length >= 6) {
        const flat = n.shape.replace(/ /g, "");
        for (let w = Math.max(1, size - 1); w <= Math.min(words.length, size + 1); w++) {
          for (let i = 0; i + w <= words.length; i++) score = Math.max(score, similarity(words.slice(i, i + w).join(""), flat));
        }
      }
      if (score < 0.85) continue;
      // The longer name wins over one it contains ("Greater Exalted Orb" over "Exalted Orb"),
      // even with an OCR slip in its extra word.
      const rank = score * n.shape.length + n.numbers.length;
      if (!best || rank > best.rank) best = { name: n.name, score, rank };
    }
    if (!best) continue;
    const stack = /(\d+)\s*[x×]\b|\b[x×]\s*(\d+)/i.exec(text);
    found.push({
      name: best.name,
      text: line.text,
      count: stack ? Number(stack[1] ?? stack[2]) : 1,
      score: best.score,
      x: line.x,
      y: line.y,
      width: line.width,
      height: line.height,
    });
  }
  return found;
}

/**
 * Reward lines no price was found for, among the lines read: a stack ("1x Vorana's Saga") or a
 * gem ("Skill: Rain of Blades", "Support Level 20: Runic Infusion"), not one of the priced lines.
 */
export function unpricedRewards(lines: ScreenLine[], priced: NameMatch[]): ScreenLine[] {
  const pricedAt = new Set(priced.map((m) => `${m.x},${m.y}`));
  return lines.filter(
    (line) => !pricedAt.has(`${line.x},${line.y}`) && (/^\s*[\dlI]+\s*[x×]\s+[a-z]{3}/i.test(cleanOcr(line.text)) || !!gemReward(line.text)),
  );
}
