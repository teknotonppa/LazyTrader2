// What makes a base worth more before any modifier: quality above the usual maximum. The names and the
// rule are LazyPoe2 0.3.61's own (its exceptional.ts), so that merging it later is easy.

import type { ParsedItem } from "./parser";
import { maximumQuality } from "./utility-crafting";

/** Quality an item normally stops at. */
export const USUAL_QUALITY = 20;
/** Bases with +20% to Maximum Quality of their own: 40% is ordinary on them, whatever the copy shows. */
const BASE_QUALITY: Record<string, number> = { Greatbow: 40, Warbow: 40 };

/** Quality this weapon or armour normally stops at, its own lines included; undefined when they can't be read. */
export function normalQuality(item: ParsedItem, base: string): number | undefined {
  const cap = maximumQuality(item);
  return cap === undefined ? undefined : Math.max(USUAL_QUALITY, cap, BASE_QUALITY[base] ?? 0);
}

/** A Normal or Magic item that can still be crafted: its worth is its base's. */
export const isCraftingBase = (item: ParsedItem) =>
  (item.rarity === "Normal" || item.rarity === "Magic") && !item.corrupted && !item.mirrored && !item.sanctified;
