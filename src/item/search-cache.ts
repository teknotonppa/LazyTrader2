// The price check's last searches, for a minute: the same item checked again (same league, same
// ticks) shows them at once instead of two more requests to the trade site.

/** How long a search is reused, in milliseconds. */
export const SEARCH_TTL = 60_000;
/** Searches kept at most (the oldest go first). */
const MAX = 30;

export interface CachedSearch<L> {
  id: string;
  total: number;
  ids: string[];
  /** The listings fetched (none when the search wasn't fetched). */
  listings: L[];
  fetched: number;
}

const entries = new Map<string, { time: number; value: CachedSearch<unknown> }>();

/** The search under this key, if made less than `SEARCH_TTL` ago, and when it was made (`at`). */
export function cachedSearch<L>(key: string, now = Date.now()): (CachedSearch<L> & { at: number }) | undefined {
  const e = entries.get(key);
  if (!e) return undefined;
  if (now - e.time > SEARCH_TTL) {
    entries.delete(key);
    return undefined;
  }
  return { ...(e.value as CachedSearch<L>), at: e.time };
}

/** `now`: when the trade site answered it. */
export function rememberSearch<L>(key: string, value: CachedSearch<L>, now = Date.now()): void {
  entries.delete(key);
  entries.set(key, { time: now, value });
  while (entries.size > MAX) entries.delete(entries.keys().next().value!);
}

/** Forgets every search (tests). */
export function clearSearches(): void {
  entries.clear();
}
