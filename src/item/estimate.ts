// Price check: one price from the listings found, in the league's primary currency (poe.ninja's
// currency values), with the listings that would mislead it marked.

/** Full names of the currencies items are listed in (trade site ids), as poe.ninja names them. */
const NAMES: Record<string, string> = {
  divine: "Divine Orb",
  exalted: "Exalted Orb",
  chaos: "Chaos Orb",
  annul: "Orb of Annulment",
  regal: "Regal Orb",
  alch: "Orb of Alchemy",
  aug: "Orb of Augmentation",
  transmute: "Orb of Transmutation",
  vaal: "Vaal Orb",
  mirror: "Mirror of Kalandra",
  chance: "Orb of Chance",
  "greater-exalted": "Greater Exalted Orb",
  "perfect-exalted": "Perfect Exalted Orb",
  "greater-chaos": "Greater Chaos Orb",
  "perfect-chaos": "Perfect Chaos Orb",
};

/** Currency values of a league: by poe.ninja name, and the price units by id. */
export interface Rates {
  values: Record<string, number>;
  units: Partial<Record<string, number>>;
}

/** One listed currency's value in the league's primary currency, when known. */
export function currencyValue(id: string, rates: Rates): number | undefined {
  return rates.units[id] ?? rates.values[NAMES[id] ?? ""];
}

export interface PricedListing {
  amount: number;
  currency: string;
  account: string;
  /** Instant Buyout: bought at once, so its price is a real one. */
  instant?: boolean;
  /** The user's own listing: shown among the others, never counted. */
  own?: boolean;
}

/**
 * Why a listing is left out of the estimate: the same seller again (counted once), or much
 * cheaper than the others without Instant Buyout (often a fake price: the seller doesn't answer).
 */
export type Flag = "seller" | "cheap";

export interface Estimate {
  /** The estimate (the middle of the cheapest listings counted) and their range, in the primary currency. */
  value: number;
  low: number;
  high: number;
  /** Listings counted. */
  used: number;
  /** The listings counted, by index, cheapest first. */
  counted: number[];
  /** By listing index: why it isn't counted. */
  flags: Record<number, Flag>;
}

/** Listings counted in the estimate: the cheapest ones, once flagged ones are left out. */
export const COUNTED = 5;
/** "Much cheaper": under this share of the middle price. */
const CHEAP = 0.5;

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** What the loaded listings ask, in the primary currency: the cheapest, the middle one and the average. */
export interface PriceSummary { low: number; median: number; average: number; used: number }
/** Without the user's own listings, those flagged (`flags`, from estimatePrice) and those whose currency has no known value. */
export function priceSummary(listings: PricedListing[], rates: Rates, flags: Record<number, Flag>): PriceSummary | undefined {
  const values = listings.flatMap((l, i) => {
    const rate = currencyValue(l.currency, rates);
    return rate === undefined || l.own || flags[i] || !(l.amount > 0) ? [] : [l.amount * rate];
  });
  if (!values.length) return undefined;
  return { low: Math.min(...values), median: median(values), average: values.reduce((a, b) => a + b, 0) / values.length, used: values.length };
}

/** The estimate from listings sorted cheapest first; undefined when no price could be read. */
export function estimatePrice(listings: PricedListing[], rates: Rates): Estimate | undefined {
  const flags: Record<number, Flag> = {};
  const all: { i: number; v: number; instant: boolean; seller: string }[] = [];
  listings.forEach((l, i) => {
    const rate = currencyValue(l.currency, rates);
    if (rate !== undefined && l.amount > 0 && !l.own) all.push({ i, v: l.amount * rate, instant: !!l.instant, seller: l.account.toLowerCase() });
  });
  // A seller counts once, with his cheapest listing (the one the price check shows for him).
  const cheapestOf = new Map<string, number>();
  for (const p of all) if (p.seller && !(p.v >= (cheapestOf.get(p.seller) ?? Infinity))) cheapestOf.set(p.seller, p.v);
  const priced: typeof all = [];
  const kept = new Set<string>();
  for (const p of all) {
    if (p.seller && (p.v !== cheapestOf.get(p.seller) || kept.has(p.seller))) {
      flags[p.i] = "seller";
      continue;
    }
    if (p.seller) kept.add(p.seller);
    priced.push(p);
  }
  if (!priced.length) return undefined;
  // A fake price is far under the others: with 4 listings or more, the middle one tells.
  if (priced.length >= 4) {
    const middle = median(priced.map((p) => p.v));
    for (const p of priced) if (!p.instant && p.v < middle * CHEAP) flags[p.i] = "cheap";
  }
  const counted = priced.filter((p) => !flags[p.i]).sort((a, b) => a.v - b.v).slice(0, COUNTED);
  if (!counted.length) return undefined;
  const values = counted.map((p) => p.v);
  return { value: median(values), low: values[0], high: values[values.length - 1], used: counted.length, counted: counted.map((p) => p.i), flags };
}

/** The unit to show a value in: the biggest chosen unit it is at least 1 of, else the smallest. */
export function pickUnit(value: number, units: { id: string; value: number }[]): { id: string; value: number } | undefined {
  const sorted = [...units].sort((a, b) => b.value - a.value);
  return sorted.find((u) => value >= u.value) ?? sorted[sorted.length - 1];
}

export type Confidence = "good" | "fair" | "poor";

/**
 * How far the estimate can be trusted: from how many items the search found, how many listings
 * it counts and how far apart their prices are (the dearest counted over the cheapest).
 * Poor: under 3 listings counted, under 5 results, or prices 3× apart or more.
 * Good: 5 listings counted, 20 results or more, prices within 1.5×. Fair otherwise.
 */
export function confidence(e: Estimate, total: number): { level: Confidence; spread: number } {
  const spread = e.low > 0 ? e.high / e.low : Infinity;
  if (e.used < 3 || total < 5 || spread >= 3) return { level: "poor", spread };
  if (e.used >= COUNTED && total >= 20 && spread <= 1.5) return { level: "good", spread };
  return { level: "fair", spread };
}
