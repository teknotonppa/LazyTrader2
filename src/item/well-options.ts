/**
 * The Well of Souls' options, each with its tier, for the column beside the game's window. The overlay finds them
 * among the lines of a screen read, the backend reads their part of the same capture again (well.rs): what most
 * reads agree on is kept. Every distance comes from the options, so a game of any height is the same to it.
 */
import type { ParsedItem } from "./parser";
import type { ModData } from "./possible-mods";
import { inTooltip, namedOnScreen, onWellScreen, wellNotes } from "./screen-base";
import { readTiers, type ScreenTarget, type TierMatch } from "./screen-families";
import type { ScreenLine } from "./screen-read";

/** What the backend needs to read them again (well.rs). Screen pixels. */
export interface WellOptions {
  /** The sides the window usually has around them. */
  left: number;
  right: number;
  /** The three are there. */
  all: boolean;
  /** Their lines as first read: a second read that says the same is enough. */
  texts: string[];
  /** The first one's top and the last one's bottom, each taken as one line in the middle of its row. */
  top: number;
  bottom: number;
  /** The usual height of a line. */
  height: number;
  /** From one option to the next. */
  row: number;
  /** How many rows above and under them others may be. */
  more: number;
}
/** What the backend answers. Screen pixels. */
export interface WellRead {
  reads: ScreenLine[][];
  /** The part read again: left, top, right, bottom. */
  area: [number, number, number, number];
  /** Where the column can start, past the window's edge. */
  side: number;
}

/** The options offered. */
const OFFERED = 3;
/** Options are further apart than this, in heights of a line: a tooltip's modifiers are not. */
const APART = 3;
/** One option was missed between two others from there. */
const MISSED = 8;
/** The space between two options, in heights of a line, when only one was read. */
const USUAL_ROW = 5;
/** From the middle of the options to the side of their window, its roots included, in spaces between two options:
 *  its frame ends at 3.2 in the four captures known. */
const SIDE = 3.5;
const CONFIRM = ["Confirm", "Confirmer", "Confirmar"];

const middle = (m: TierMatch) => (m.y + m.bottom) / 2;
const centre = (m: { x: number; width: number }) => m.x + m.width / 2;
const median = (numbers: number[]) => [...numbers].sort((a, b) => a - b)[numbers.length >> 1]!;

/** The options among the modifiers recognised: not those of the item's tooltip, which may be on screen too. */
export function offered(matches: TierMatch[], lines: ScreenLine[]): TierMatch[] {
  const notes = wellNotes(lines);
  const top = Math.min(...notes.map((n) => n.y));
  return matches.filter((m) => (m.rank || m.unsure) && (!notes.length || (m.y > top && !notes.some((n) => inTooltip(m, n)))));
}

/** What the Well of Souls takes across the screen, from its options: its frame is as wide whatever they say. */
export function besideOptions(matches: TierMatch[]): [number, number] {
  const height = Math.max(...matches.map((m) => m.height));
  const left = Math.min(...matches.map((m) => m.x)), right = Math.max(...matches.map((m) => m.x + m.width));
  const centre = (left + right) / 2, half = Math.max((right - left) / 2 + 4 * height, 20 * height);
  return [Math.round(centre - half), Math.round(centre + half)];
}

/** From one option to the next. */
function rowOf(options: TierMatch[], height: number): number {
  const middles = options.map(middle).sort((a, b) => a - b);
  const least = Math.min(...middles.slice(1).map((y, i) => y - middles[i]!));
  if (!Number.isFinite(least)) return USUAL_ROW * height;
  return least > MISSED * height ? least / 2 : least;
}

/** The Well of Souls is what is on screen: its title, the note of its item, or its button under the options. */
export function wellOpen(lines: ScreenLine[], options: TierMatch[], row: number): boolean {
  if (onWellScreen(lines) || wellNotes(lines).length) return true;
  const last = options.reduce((a, b) => (middle(b) > middle(a) ? b : a));
  return namedOnScreen(lines.filter((l) => l.y > last.bottom && l.y < last.bottom + 2 * row && Math.abs(centre(l) - centre(last)) < row / 2), CONFIRM);
}

/** Undefined when they aren't laid out as the Well's: one under the other, centred, well apart. */
export function wellOptions(options: TierMatch[], lines: ScreenLine[] = []): WellOptions | undefined {
  if (!options.length) return undefined;
  const height = median(options.map((m) => m.height));
  const row = rowOf(options, height);
  if (row < APART * height || options.some((m) => Math.abs(centre(m) - centre(options[0]!)) > 3 * height)) return undefined;
  const middles = options.map(middle);
  const across = median(options.map(centre));
  return {
    left: Math.round(across - SIDE * row),
    right: Math.round(across + SIDE * row),
    all: options.length === OFFERED,
    texts: lines.filter((l) => options.some((m) => l.y >= m.y - height / 2 && l.y < m.bottom && Math.abs(centre(l) - centre(m)) < row)).map((l) => l.text),
    top: Math.round(Math.min(...middles) - height / 2),
    bottom: Math.round(Math.max(...middles) + height / 2),
    height,
    row: Math.round(row),
    more: Math.max(1, OFFERED - options.length),
  };
}

/** The column would go over a text on the right of the window (the tooltip of the item under the mouse), and not on its left. */
export function inTheWay(lines: ScreenLine[], { left, top, bottom, height, row }: WellOptions, side: number): boolean {
  // As wide as its header may be: a few words, in letters of the options' size.
  const wide = 15 * height;
  const over = (from: number, to: number) =>
    lines.some((l) => /\p{L}{3}/u.test(l.text) && l.x < to && l.x + l.width > from && l.y + l.height > top - row && l.y < bottom + row / 2);
  return over(side, side + wide) && left >= wide && !over(left - wide, left);
}

/** What most have; the first of them when as many have another. */
function most(all: TierMatch[]): TierMatch {
  const key = (m: TierMatch) => `${m.family.type}|${m.rank}|${m.roll}`;
  const times = (one: TierMatch) => all.filter((other) => key(other) === key(one)).length;
  return all.reduce((best, one) => (times(one) > times(best) ? one : best));
}

/** One option as each read has it: the one to show. */
function agreed(reads: TierMatch[]): TierMatch {
  // A read may lose the second line of a modifier: those that have it are right.
  const tall = (m: TierMatch) => m.bottom - m.y > 1.5 * m.height;
  const [whole, short] = [reads.filter(tall), reads.filter((m) => !tall(m))];
  if (whole.length !== 1 || !short.length) return most(whole.length ? whole : reads);
  // Only one has it: right when its first line is what the others read. If not, nothing says which: no tier.
  const plain = (text: string) => text.split("\n")[0]!.toLowerCase().replace(/[^\p{L}\d.]/gu, "");
  const [one, other] = [whole[0]!, most(short)];
  return plain(one.text) === plain(other.text) ? one : { ...other, rank: undefined, of: undefined, roll: undefined, unsure: true };
}

/**
 * The options, from top to bottom, once their part of the screen was read again, and the space from one to the
 * next. One no read recognised isn't there: its place stays empty. `first`: the options of the first read, `lines`
 * all it read: the item's tooltip is there, which says whose tiers these are.
 */
export function wellTiers(checked: ParsedItem | null, lines: ScreenLine[], first: TierMatch[], { reads, area: [left, top, right, bottom] }: WellRead, data: ModData): { target: ScreenTarget; options: TierMatch[]; row: number } {
  const { height, row } = wellOptions(first)!;
  const around = lines.filter((l) => { const x = centre(l), y = l.y + l.height / 2; return x < left || x > right || y < top || y > bottom; });
  const { target } = readTiers(checked, lines, data);
  const rows = first.map((m) => ({ at: middle(m), reads: [m] }));
  for (const read of reads) {
    const all = [...around, ...read];
    const { target: its, matches } = readTiers(checked, all, data);
    // Without the first read's options, another item may fit better: not the one shown.
    if (its.base !== target.base || its.unique) continue;
    for (const m of offered(matches, all)) {
      if (Math.abs(centre(m) - centre(first[0]!)) > 3 * height) continue;
      const near = rows.find((r) => Math.abs(r.at - middle(m)) < 0.4 * row);
      if (near) near.reads.push(m);
      else rows.push({ at: middle(m), reads: [m] });
    }
  }
  const options = rows.sort((a, b) => a.at - b.at).map((r) => agreed(r.reads));
  return { target, options, row: Math.round(rowOf(options, height)) };
}
