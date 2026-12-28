// Prices of the named gems of a reward list read on screen (LazyTrader 2): poe.ninja has none for
// them, so the trade site is asked, one gem after the other, only after the user's key press.
import { invoke } from "@tauri-apps/api/core";
import tradeData from "../data/trade-data.json";
import { estimatePrice, type Rates } from "./estimate";
import { gemQuery } from "./gem-trade";
import { hasListingPrice } from "./listing-currency-filter";
import type { ParsedItem } from "./parser";
import { cleanOcr, GEM_REWARD, similarity } from "./screen-read";

/** Gems searched per key press; those already known aren't counted. */
export const MAX_GEMS = 6;
/** How long a gem's price is kept, in milliseconds. */
export const GEM_TTL = 3_600_000;
/** The level searched without being asked to: a lower one is hardly worth a search. */
const TOP_LEVEL = 20;

export interface GemReward {
  kind: "skill" | "support";
  /** As the trade site writes it. */
  name: string;
  /** Undefined: the line doesn't say it. */
  level?: number;
}
export type GemPrice =
  | { state: "searching" | "none" | "later" | "failed" }
  | { state: "wait"; seconds: number }
  /** `value`: the middle of the cheapest listings; `low`: the cheapest (both in the primary currency). */
  | { state: "price"; value: number; low: number };

const letters = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
let names: { name: string; shape: string }[] | undefined;
const gemNames = () =>
  (names ??= ((tradeData.items as { id: string; entries: string[][] }[]).find((g) => g.id === "gem")?.entries ?? []).map(([name]) => ({ name: name!, shape: letters(name!) })));

/** The gem a reward line names, OCR slips included; undefined when no name is clearly the closest. */
export function gemReward(text: string): GemReward | undefined {
  const line = cleanOcr(text);
  const head = GEM_REWARD.exec(line);
  if (!head) return undefined;
  const shape = letters(line.slice(head.index + head[0].length));
  if (shape.length < 4) return undefined;
  let best = { name: "", score: 0 };
  let second = 0;
  for (const g of gemNames()) {
    const score = g.shape === shape ? 2 : similarity(shape, g.shape);
    if (score > best.score) [second, best] = [best.score, { name: g.name, score }];
    else if (score > second) second = score;
  }
  if (best.score < 0.85 || best.score === second) return undefined;
  const digits = head[2]?.replace(/[lI]/g, "1").replace(/O/g, "0");
  // "Level" with its number unread: not a gem of any level.
  if (/level/i.test(head[0]) && !digits) return undefined;
  return { kind: head[1]!.toLowerCase() as GemReward["kind"], name: best.name, ...(digits ? { level: Number(digits) } : {}) };
}

/** Searched by itself: a gem of level 20 or more; those without a level only when the options say so. */
export const isSearched = (gem: GemReward, plain: boolean) => (gem.level === undefined ? plain : gem.level >= TOP_LEVEL);

const known = new Map<string, { time: number; price: GemPrice }>();
/** Forgets every price (tests). */
export const clearGemPrices = () => known.clear();

export interface GemSearch {
  league: string;
  /** The options' listing type. */
  status: string;
  rates: Rates;
  /** False once the labels are gone: nothing more is sent. */
  live: () => boolean;
}

async function ask(gem: GemReward, { league, status, rates, live }: GemSearch): Promise<GemPrice | undefined> {
  const query = gemQuery({ gem: { kind: gem.kind, level: gem.level }, baseType: gem.name, quality: 0 } as ParsedItem, status);
  const found = await invoke<{ id: string; result?: string[] }>("trade_search", { league, query, fresh: false });
  const ids = (found.result ?? []).slice(0, 10);
  if (!ids.length) return { state: "none" };
  if (!live()) return undefined;
  const instant = status === "securable";
  const raw = await invoke<any[]>("trade_fetch", { searchId: found.id, ids, instant });
  const listings = raw.filter((x) => x && hasListingPrice(x)).map((x) => ({
    amount: x.listing.price.amount as number, currency: x.listing.price.currency as string, account: (x.listing.account?.name ?? "") as string, instant,
  }));
  const estimate = estimatePrice(listings, rates);
  return estimate ? { state: "price", value: estimate.value, low: estimate.low } : { state: "none" };
}

/** Prices these gems in order; `update` gets each one's state as it changes, by its place in the list. */
export async function priceGems(gems: GemReward[], search: GemSearch, update: (at: number, price: GemPrice) => void, now = Date.now): Promise<void> {
  const keyOf = (g: GemReward) => JSON.stringify([search.league, search.status, g.kind, g.name, g.level]);
  const recent = (key: string) => {
    const k = known.get(key);
    return k && now() - k.time <= GEM_TTL ? k.price : undefined;
  };
  // What is known at once; then the first ones that aren't, the others at the next key press.
  const asked: string[] = [];
  gems.forEach((gem, at) => {
    const key = keyOf(gem);
    const price = recent(key);
    if (price) return update(at, price);
    if (!asked.includes(key) && asked.length < MAX_GEMS) asked.push(key);
    update(at, { state: asked.includes(key) ? "searching" : "later" });
  });
  for (const [n, key] of asked.entries()) {
    if (!search.live()) return;
    const tell = (k: string, price: GemPrice) => gems.forEach((g, at) => keyOf(g) === k && update(at, price));
    try {
      const price = await ask(gems.find((g) => keyOf(g) === key)!, search);
      if (!price) return;
      known.set(key, { time: now(), price });
      if (!search.live()) return;
      tell(key, price);
    } catch (e) {
      if (!search.live()) return;
      const wait = /^wait:(\d+)/.exec(String(e));
      if (wait) {
        // The site's limit: nothing more is sent.
        for (const k of asked.slice(n)) tell(k, { state: "wait", seconds: Number(wait[1]) });
        return;
      }
      tell(key, { state: "failed" });
    }
  }
}
