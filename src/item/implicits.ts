// The item's implicits, line by line, for the item check: each line's stat (its rule), its value and
// the range it can roll. An implicit has no tier: its rules go by the value.

import { higherIsBetter, lineStat, plainLine } from "./compare-benefit";
import { englishOrder, knownStat, statKey } from "./french";
import { bareLine } from "./game-words";
import type { ParsedItem } from "./parser";
import { isRelic, type ModData } from "./possible-mods";

export interface ImplicitLine {
  /** As shown: one stat, even when the game cuts its sentence in two lines. */
  text: string;
  /** Its first line among the lines of every implicit of the item. */
  line: number;
  /** Its English stat, numbers as "#"; undefined: no rule can apply (unknown text, relic). */
  stat?: string;
  /** Its number, when it has exactly one ("Adds 1 to 4 damage" has two: which one counts isn't guessed). */
  value?: number;
  /** What the number can roll on this item ("13(10-15)"), lowest first. */
  range?: [number, number];
  /** Whether a higher number is the better one (undefined: the game's data doesn't tell). */
  higherBetter?: boolean;
}

/** Whether a stat has one number, the only case its value can be judged. */
export const hasOneValue = (stat: string) => stat.split("#").length === 2;

/** Each number of a line, with its range if it shows one. */
const ROLL = /([+-]?\d+(?:[.,]\d+)?)(?:\(([+-]?\d+(?:[.,]\d+)?)\s*[-–—]\s*([+-]?\d+(?:[.,]\d+)?)\))?/g;
const number = (text: string) => Number(text.replace(",", "."));

/** One line's stat, value and range. */
export function readImplicit(text: string, item: ParsedItem, data: ModData): Omit<ImplicitLine, "text" | "line"> {
  const bare = bareLine(text);
  const known = knownStat(bare, data, item);
  // A text no language knows can't be told from another one's: only an English one is its own name.
  if (!known && item.language !== "en") return {};
  const stat = known ?? statKey(plainLine(text));
  if (!hasOneValue(stat)) return { stat };
  const { values } = lineStat(text, item, data);
  if (values.length !== 1) return { stat };
  const rolls = [...bare.matchAll(ROLL)];
  const roll = englishOrder(text, rolls, data, stat)[0];
  const ends = roll?.[2] !== undefined && roll[3] !== undefined && number(roll[1]!) === values[0]!.n ? [number(roll[2]), number(roll[3])].sort((a, b) => a - b) : undefined;
  const higherBetter = higherIsBetter(text, item, data);
  return {
    stat,
    value: values[0]!.n,
    // "(10-10)": nothing to choose from.
    ...(ends && ends[0] !== ends[1] ? { range: [ends[0]!, ends[1]!] as [number, number] } : {}),
    ...(higherBetter === undefined ? {} : { higherBetter }),
  };
}

/** The item's implicits. None on a unique: they are shown with its own modifiers, outside the item check. */
export function implicitLines(item: ParsedItem, data: ModData): ImplicitLine[] {
  if (item.rarity === "Unique") return [];
  const relic = isRelic(item, data);
  const out: ImplicitLine[] = [];
  let line = 0;
  for (const mod of item.mods) {
    if (mod.kind !== "implicit") continue;
    const lines = mod.lines.map(bareLine);
    const joined = lines.join(" ");
    // Several lines, one known stat: a single sentence. Otherwise each line is a stat of its own.
    const whole = lines.length > 1 && !!knownStat(joined, data, item);
    for (const text of whole ? [joined] : lines) {
      out.push({ text, line, ...(relic ? {} : readImplicit(text, item, data)) });
      line += whole ? lines.length : 1;
    }
  }
  return out;
}
