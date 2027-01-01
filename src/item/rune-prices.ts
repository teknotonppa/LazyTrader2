/**
 * The rewards of the Runeshape Combinations window, each with its price, for the column beside the window.
 * The backend reads the same capture several times (runeshape.rs): what most reads agree on is kept.
 */
import type { ModData } from "./possible-mods";
import { gemReward, unpricedRewards, type ScreenLine } from "./screen-read";
import { priceLabel } from "../prices";
import { matchPriced } from "./screen-language";

/** As the backend sends it: the same reward has the same `y` in every read. Screen pixels. */
export interface RuneTable {
  reads: ScreenLine[][];
  /** From one reward to the next. */
  row: number;
  /** Where the column can start, past the window's edge. */
  side: number;
  /** Where the rewards' texts start. */
  left: number;
}
export interface RuneReward {
  y: number;
  height: number;
  /** The text as read. */
  text: string;
  /** The item's name, as priced; undefined when it has no price. */
  name?: string;
  count: number;
}
/** LazyTrader 2: an uncut gem. The window may not write its level, which its price depends on: then it has none. */
const UNCUT = /^\W*(?:\d+\s*[x×]\s*)?uncut\s+(?:skill|support|spirit)\s+gem/i;
const STACK = /\d\s*[x×]\s|\b[x×]\s*\d/i;

/** What most have; the first of them when as many have another. */
function most<T>(all: T[], key: (one: T) => string | number): T {
  const times = (one: T) => all.filter((other) => key(other) === key(one)).length;
  return all.reduce((best, one) => (times(one) > times(best) ? one : best));
}

/** The rewards, from top to bottom. One no read recognised isn't there: its place stays empty. */
export function runeRewards(table: RuneTable, names: string[], data: ModData): RuneReward[] {
  const rows = new Map<number, RuneReward[]>();
  for (const lines of table.reads) {
    const priced = matchPriced(lines, names, data);
    const found: RuneReward[] = [
      ...priced.map(({ y, height, text, name, count }) => ({ y, height, text, name, count })),
      ...unpricedRewards(lines, priced).map(({ y, height, text }) => ({ y, height, text, count: 1 })),
    ];
    for (const { y, height, text } of lines) if (UNCUT.test(text) && !found.some((r) => r.y === y)) found.push({ y, height, text: text.trim(), count: 1 });
    for (const reward of found) rows.set(reward.y, [...(rows.get(reward.y) ?? []), reward]);
  }
  return [...rows.values()]
    .map((reads) => {
      // One read losing "Support:" makes a gem a rune of the same name: never that rune's price.
      const gems = reads.filter((r) => gemReward(r.text));
      const named = reads.filter((r) => r.name);
      const { name } = most(gems.length ? gems : named.length ? named : reads, (r) => r.name ?? "");
      const same = (gems.length ? gems : reads).filter((r) => r.name === name);
      // A read may lose the number: those that have one say how many.
      const counted = same.filter((r) => STACK.test(r.text));
      return most(counted.length ? counted : same, (r) => r.count);
    })
    .sort((a, b) => a.y - b.y);
}

/**
 * A price in one unit, the way players say it: divines from one divine up, else the first other unit
 * chosen in the options. Undefined without a price.
 */
export function runePrice(name: string, count: number, units: string[], divine: number | undefined, value: number): { text: string; unit: string } | undefined {
  const unit = divine && value * count >= divine ? "divine" : (units.find((u) => u !== "divine") ?? "divine");
  const text = priceLabel(name, [unit], count);
  return text ? { text, unit } : undefined;
}
