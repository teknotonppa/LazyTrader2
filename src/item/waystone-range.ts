// The least and the most each number at a waystone's top can be, from what every waystone modifier adds to it
// (scripts/build-waystone-stats.mjs: the game files). Each modifier adds a fixed number, the same at every
// tier; the numbers add up. Only for what is known: never Delirium's instilling nor what a corruption may add.
import source from "../data/waystone-stats.json";
import { t } from "../i18n";
import { modData } from "../mod-data";
import { TOOLTIP_DIM, TOOLTIP_HIGHLIGHT } from "../tooltip";
import { isDesecrated, maxAffixes, type ParsedItem } from "./parser";
import type { WaystoneStat } from "./waystone-stats";

type Side = "prefix" | "suffix";
interface Bonus { side: Side; group: string; desecrated?: boolean; stats: Partial<Record<WaystoneStat, number | null>>; tags: string[] }
const MODS = source.mods as Bonus[];
export interface Range { min: number; max: number }

/**
 * The range of a stat over every set of this many prefixes and suffixes a waystone with these tags can have, one
 * of each group. `desecrated`: one of them is a Desecrated modifier. Undefined: no such set, or not known.
 */
export function statRange(key: WaystoneStat, tags: string[], count: Record<Side, number>, desecrated = false): Range | undefined {
  const can = MODS.filter((m) => m.tags.some((tag) => tag === "default" || tags.includes(tag)));
  if (!can.some((m) => m.stats[key] !== undefined)) return undefined;
  /** The best and worst of each group, then of as many groups as there are places. */
  const side = (which: Side, places: number, without?: string): Range | undefined => {
    const groups = new Map<string, Range>();
    for (const m of can) {
      if (m.side !== which || m.desecrated || m.group === without) continue;
      const value = m.stats[key] ?? 0;
      const old = groups.get(m.group);
      groups.set(m.group, { min: Math.min(old?.min ?? value, value), max: Math.max(old?.max ?? value, value) });
    }
    if (groups.size < places) return undefined;
    const sum = (values: number[]) => values.slice(0, places).reduce((a, b) => a + b, 0);
    return { min: sum([...groups.values()].map((r) => r.min).sort((a, b) => a - b)), max: sum([...groups.values()].map((r) => r.max).sort((a, b) => b - a)) };
  };
  const both = (prefixes: number, suffixes: number, extra = 0, without?: string): Range | undefined => {
    const [p, s] = [side("prefix", prefixes, without), side("suffix", suffixes, without)];
    return p && s && { min: p.min + s.min + extra, max: p.max + s.max + extra };
  };
  if (!desecrated) return both(count.prefix, count.suffix);
  let all: Range | undefined;
  for (const m of can.filter((m) => m.desecrated && count[m.side] > 0)) {
    const value = m.stats[key];
    if (value === null) return undefined;
    const r = both(count.prefix - (m.side === "prefix" ? 1 : 0), count.suffix - (m.side === "suffix" ? 1 : 0), value ?? 0, m.group);
    if (r) all = { min: Math.min(all?.min ?? r.min, r.min), max: Math.max(all?.max ?? r.max, r.max) };
  }
  return all;
}

const within = (value: number, r: Range | undefined): r is Range => !!r && value >= r.min && value <= r.max;
const text = (r: Range) => `${r.min}% – ${r.max}%`;

/** Hover text of a waystone's stat: its range, and where this one is, as the list of a modifier's tiers. "" when not known. */
export function rangeTooltip(item: ParsedItem, key: WaystoneStat, value: number): string {
  const base = modData.bases[item.baseType];
  const full = { prefix: maxAffixes(item, "prefix"), suffix: maxAffixes(item, "suffix") };
  if (base?.domain !== "area" || !full.prefix) return "";
  const range = (count: Record<Side, number>, desecrated = false) => statRange(key, base.tags, count, desecrated);
  const most = range(full);
  if (!most) return "";
  const affixes = item.mods.filter((m) => m.kind === "prefix" || m.kind === "suffix");
  const own = { prefix: affixes.filter((m) => m.kind === "prefix").length, suffix: affixes.filter((m) => m.kind === "suffix").length };
  const isFull = own.prefix === full.prefix && own.suffix === full.suffix;
  const desecrated = affixes.some(isDesecrated);
  const rare = item.rarity === "Rare";
  const withDesecrated = rare ? range(full, true) : undefined;
  const ownRange = affixes.length && !isFull ? range(own, desecrated) : undefined;

  const rows: { label: string; range?: Range; here: boolean }[] = [
    { label: t("{n} modifiers", { n: full.prefix + full.suffix }), range: most, here: isFull && !desecrated },
    ...(rare ? [{ label: t("{n} modifiers, one of them Desecrated", { n: full.prefix + full.suffix }), range: withDesecrated, here: isFull && desecrated }] : []),
    // An older waystone may show more than today's modifiers give: its own row would be wrong.
    ...(within(value, ownRange) ? [{ label: t("as many as this one: prefixes {p}, suffixes {s}", { p: own.prefix, s: own.suffix }), range: ownRange, here: true }] : []),
  ];
  // Above what the modifiers explain: a number from elsewhere. No limit is given then.
  if (value > Math.max(most.max, withDesecrated?.max ?? 0)) return t("Its minimum and maximum aren't known: this waystone shows more than its modifiers can give today.");
  const lines = rows.map(({ label, range, here }) => {
    const line = `${label}:  ${range ? text(range) : t("not known")}`;
    // Never "this one" on a range its value isn't in.
    return here && within(value, range) ? `${TOOLTIP_HIGHLIGHT}${line}  ${t("◀ this item")} (${value}%)` : line;
  });
  return [t(rare ? "Minimum and maximum of a Rare waystone of this tier" : "Minimum and maximum of a Magic waystone of this tier"), ...lines, TOOLTIP_DIM + t("Added up from the game's modifiers. Delirium and corruption aren't counted.")].join("\n");
}
