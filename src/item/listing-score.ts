/**
 * A trade listing's gear score and its lines' points, counted by modifier as on a copied item: the
 * trade site writes a hybrid modifier on two lines, and two modifiers of one stat on a single one
 * (LazyTrader 2's price panel; LazyPoe2's TradeListings.vue counts the same way).
 */
import { hasScores, itemScore, listingLinePoints, listingScore, type ItemRules } from "./item-rules";
import { listingAsItem } from "./listing-copy";
import type { ListingItem } from "./listing-item";
import type { ModData } from "./possible-mods";

export interface ListingScores {
  /** Undefined: the score is off. */
  total?: number;
  /** By section, then by line. */
  lines: (number | undefined)[][];
}

export function listingScores(item: ListingItem | undefined, itemClass: string, rules: ItemRules | undefined, data: ModData): ListingScores | undefined {
  if (!rules || !item || item.unidentified) return undefined;
  const { sections } = item;
  const affixes = item.copy?.affixes ?? [];
  // Without the modifiers' names: by the text of each line.
  if (!affixes.length || affixes.some((a) => !a.mod.name))
    return { total: listingScore(sections, itemClass, rules), lines: listingLinePoints(sections, itemClass, rules) };
  const { total, parts } = itemScore({ ...listingAsItem(item.copy!, data), mods: affixes.map((a) => a.mod) }, data, rules);
  const lines: (number | undefined)[][] = sections.map(() => []);
  affixes.forEach(({ section, line }, i) => {
    const points = lines[sections.findIndex((s) => s.kind === section)];
    if (points && parts[i] !== undefined) points[line] = Math.round(((points[line] ?? 0) + parts[i]!) * 10) / 10;
  });
  return { total: hasScores(rules) ? total : undefined, lines };
}
