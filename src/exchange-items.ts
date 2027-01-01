// LazyTrader 2: what the Currency Exchange asks in gold for each item, and its picture
// (scripts/build-exchange-items.mjs).
import items from "./data/exchange-items.json";
import { CDN } from "./item/currency";

const ITEMS = items as unknown as Record<string, [gold: number, picture?: string]>;

/** Gold per unit asked for, by the item's English name. */
export const LISTED_FEES: Record<string, number> = Object.fromEntries(Object.entries(ITEMS).map(([name, [gold]]) => [name, gold]));

export function exchangePicture(name: string): string | undefined {
  const picture = ITEMS[name]?.[1];
  return picture && CDN + picture;
}
