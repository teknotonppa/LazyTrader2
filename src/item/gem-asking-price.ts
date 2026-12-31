// The price asked for a gem poe.ninja doesn't quote (the rewards of the Runeshape window), from the
// cheapest listings of the trade site. Only when the user clicks on that gem: one search, for it alone.
import { reactive } from "vue";
import { invoke } from "@tauri-apps/api/core";
import gemNames from "../data/gem-names.json";
import { modData } from "../mod-data";
import { prices } from "../prices";
import type { Settings } from "../settings";
import { gemQuery } from "./gem-trade";
import type { ParsedItem } from "./parser";
import { gemLetters } from "./screen-read";
import { DEFAULT_TRADE_OPTIONS, SALE_TYPES } from "./trade";
import { answeredAt, isOwnAccount, toListing, type SearchAnswer } from "./trade-listing";

export interface GemAsk {
  /** As the trade site writes it. */
  name: string;
  /** Undefined: the reward doesn't say it, so every level is searched. */
  level?: number | null;
  league: string;
}
export interface Asked { amount: number; currency: string }
export type GemPrice =
  | { state: "searching" }
  /** `price`: see askedPrice. `lowest`: the cheapest listing. `total`: the listings the site found. */
  | { state: "price"; price: Asked; lowest: Asked; total: number; at: number }
  | { state: "none"; at: number }
  /** The trade site's limits: nothing leaves before `until`. */
  | { state: "wait"; until: number }
  /** `login`: refused because the site wants an account. */
  | { state: "error"; login: boolean };

/** How long an answer is shown again instead of the button. */
export const KEPT_FOR = 10 * 60_000;
/** The sellers the price is taken from. */
const SELLERS = 5;
const FETCH = 10;

/** The gems the trade site knows (scripts/build-gem-names.mjs), by the letters of their name. */
const byLetters = new Map(Object.keys(gemNames.fr).map((name) => [gemLetters(name), name]));
/** The trade site's name of a gem read on screen: the same letters, or nothing. */
export const knownGem = (read: string): string | undefined => byLetters.get(gemLetters(read));

let currencyNames: { ids: object; map: Map<string, string> } | undefined;
/** What an amount is worth, in the unit of poe.ninja's prices; undefined when it isn't known. */
export function worth({ amount, currency }: Asked, league: string): number | undefined {
  const quote = prices.snapshot;
  if (quote?.league !== league) return undefined;
  const ids = modData.exchange ?? {};
  if (currencyNames?.ids !== ids) currencyNames = { ids, map: new Map(Object.entries(ids).map(([name, id]) => [id, name])) };
  const one = quote.units[currency as keyof typeof quote.units] ?? quote.values[currencyNames.map.get(currency) ?? ""];
  return one && one > 0 ? one * amount : undefined;
}

/**
 * The price to show: the middle one of the five cheapest sellers, one listing each. One or two listings far
 * below the others, or a seller with ten of them, don't make the price.
 */
export function askedPrice(listings: { amount: number; currency: string; seller: string }[], value: (price: Asked) => number | undefined): { price: Asked; lowest: Asked } | undefined {
  let sorted = listings.map((l) => ({ ...l, value: value(l) }));
  // The site sorts by its own rates; by today's when they are all known.
  if (sorted.every((l) => l.value !== undefined)) sorted = sorted.sort((a, b) => a.value! - b.value!);
  const sellers = new Set<string>();
  const cheapest = sorted.filter((l) => !sellers.has(l.seller) && sellers.add(l.seller)).slice(0, SELLERS).map(({ amount, currency }) => ({ amount, currency }));
  if (!cheapest.length) return undefined;
  return { price: cheapest[Math.floor(cheapest.length / 2)]!, lowest: cheapest[0]! };
}

const known = reactive(new Map<string, GemPrice>());
const saleType = (trade: Settings["trade"] | undefined) => (SALE_TYPES.some((s) => s.id === trade?.saleType) ? trade!.saleType : DEFAULT_TRADE_OPTIONS.saleType);
const keyOf = (gem: GemAsk, trade: Settings["trade"] | undefined) => JSON.stringify([gem.league, gem.name, gem.level ?? null, saleType(trade), trade?.account ?? ""]);

/** What is known of this gem now; undefined: nothing, it can be searched. */
export function gemPrice(gem: GemAsk, trade: Settings["trade"] | undefined, now = Date.now()): GemPrice | undefined {
  const found = known.get(keyOf(gem, trade));
  if (found && "at" in found && now - found.at >= KEPT_FOR) return undefined;
  return found?.state === "wait" && now >= found.until ? undefined : found;
}

/** The user's click on a gem: one search. Nothing when it is under way, or its answer still good. */
export async function askGemPrice(gem: GemAsk, trade: Settings["trade"] | undefined): Promise<void> {
  const before = gemPrice(gem, trade);
  if (before && before.state !== "error") return;
  const key = keyOf(gem, trade);
  known.set(key, { state: "searching" });
  known.set(key, await search(gem, trade).catch(failure));
}

function failure(e: unknown): GemPrice {
  const text = String(e);
  const wait = /^wait:(\d+)/.exec(text);
  return wait ? { state: "wait", until: Date.now() + Number(wait[1]) * 1000 } : { state: "error", login: text === "heavy:visitor" || text === "heavy:login" };
}

async function search(gem: GemAsk, trade: Settings["trade"] | undefined): Promise<GemPrice> {
  const status = saleType(trade);
  // The price check's own search of a gem, at that very level.
  const query = gemQuery({ gem: { level: gem.level ?? undefined }, baseType: gem.name } as ParsedItem, status);
  const answer = await invoke<SearchAnswer>("trade_search", { league: gem.league, query, fresh: false });
  const { at } = answeredAt(answer);
  const listings: { amount: number; currency: string; seller: string }[] = [];
  // Ten listings; ten more only when they come from too few sellers.
  for (let from = 0; from < 2 * FETCH && from < answer.result.length; from += FETCH) {
    let raw: any[];
    try {
      raw = await invoke<any[]>("trade_fetch", { searchId: answer.id, ids: answer.result.slice(from, from + FETCH), instant: status === "securable" });
    } catch (e) {
      if (!listings.length) throw e;
      break;
    }
    for (const x of raw) {
      const { amount, currency, account } = toListing(x ?? {});
      if (amount !== undefined && !isOwnAccount(account, trade?.account)) listings.push({ amount, currency, seller: account });
    }
    if (new Set(listings.map((l) => l.seller)).size >= SELLERS) break;
  }
  const found = askedPrice(listings, (price) => worth(price, gem.league));
  return found ? { state: "price", ...found, total: answer.total, at } : { state: "none", at };
}
