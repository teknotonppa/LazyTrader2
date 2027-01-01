// LazyTrader 2: the Currency Exchange flip scanner's list (admin only, phase 1). Its hours come
// from GGG's public Currency Exchange API (src-tauri/src/exchange); nothing is read from the game.

import { reactive } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { resolveLeague } from "./prices";
import { LISTED_FEES } from "./exchange-items";
import type { Flip as BudgetFlip } from "./flip-plan";

export type Base = "exalted" | "chaos" | "divine";
export type Confidence = "high" | "medium" | "low";

export interface ExchangeCandidate {
  id: string;
  name: string;
  buyIn: Base;
  buyPrice: number;
  buyPriceEx: number;
  sellIn: Base;
  sellPrice: number;
  sellPriceEx: number;
  gap: number;
  held: number;
  hours: number;
  buyUnitsPerHour: number;
  sellUnitsPerHour: number;
  confidence: Confidence;
}

/** Gold per unit asked for, as read in the game: these win over the public list (exchange-items.ts). */
export const DEFAULT_FEES: Record<string, number> = {
  "Chaos Orb": 160,
  "Exalted Orb": 120,
  "Uruk's Smelting": 1000,
  "Omen of the Blackblooded": 1000,
  "Greater Essence of Haste": 500,
};
const BASE_NAMES: Record<Base, string> = { exalted: "Exalted Orb", chaos: "Chaos Orb", divine: "Divine Orb" };
const FEES_KEY = "lazytrader.exchangeFees";

/** The fees the user typed, kept between runs (bad entries ignored). */
function savedFees(): Record<string, number> {
  if (typeof localStorage === "undefined") return {};
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(FEES_KEY) ?? "{}");
    if (!saved || typeof saved !== "object") return {};
    return Object.fromEntries(Object.entries(saved).filter(([, n]) => typeof n === "number" && Number.isFinite(n) && n >= 0));
  } catch {
    return {};
  }
}

const KNOWN_FEES: Record<string, number> = { ...LISTED_FEES, ...DEFAULT_FEES };
/** The fees known: the lists' and those the user typed. */
export const fees = reactive<Record<string, number>>({ ...KNOWN_FEES, ...savedFees() });

/** A fee read in the game (gold per unit asked for), kept between runs. */
export function setFee(name: string, gold: number): void {
  if (!name || !Number.isFinite(gold) || gold < 0) return;
  fees[name] = Math.round(gold);
  if (typeof localStorage === "undefined") return;
  const own = Object.fromEntries(Object.entries(fees).filter(([k, v]) => KNOWN_FEES[k] !== v));
  localStorage.setItem(FEES_KEY, JSON.stringify(own));
}

type Flip = Pick<ExchangeCandidate, "name" | "buyIn" | "buyPrice" | "buyPriceEx" | "sellIn" | "sellPrice" | "sellPriceEx">;

export interface FlipEconomics {
  /** Exalted gained per item. */
  profitEx: number;
  /** Gold of the whole round per item (undefined: a fee not known). */
  gold?: number;
  exPer1000Gold?: number;
  /** The first item or currency whose fee isn't known. */
  missing?: string;
}

/**
 * One item's flip from Exalted back to Exalted, as the exchange charges it (gold per unit asked
 * for): the buy currency asked for with Exalted (if not Exalted), the item, the sell currency, and
 * Exalted asked for with it (if not Exalted).
 */
export function flipEconomics(c: Flip, known: Record<string, number>): FlipEconomics {
  const profitEx = c.sellPriceEx - c.buyPriceEx;
  const legs: [string, number][] = [];
  if (c.buyIn !== "exalted") legs.push([BASE_NAMES[c.buyIn], c.buyPrice]);
  legs.push([c.name, 1]);
  legs.push([BASE_NAMES[c.sellIn], c.sellPrice]);
  if (c.sellIn !== "exalted") legs.push([BASE_NAMES.exalted, c.sellPriceEx]);
  let gold = 0;
  for (const [name, units] of legs) {
    const fee = known[name];
    if (fee === undefined) return { profitEx, missing: name };
    gold += fee * units;
  }
  return { profitEx, gold, exPer1000Gold: gold > 0 ? (profitEx / gold) * 1000 : undefined };
}

/** The flips whose gold is known first, most Exalted per gold first; the others after, as listed. */
export function byGold<T extends Flip>(list: T[], known: Record<string, number>): T[] {
  return list
    .map((c, i) => ({ c, i, rate: flipEconomics(c, known).exPer1000Gold }))
    .sort((a, b) => (b.rate ?? -Infinity) - (a.rate ?? -Infinity) || a.i - b.i)
    .map((x) => x.c);
}

const BUDGET_KEY = "lazytrader.flipBudget";
type Budget = { exalted: number; gold: number };
const amount = (n: unknown, otherwise: number) => (typeof n === "number" && Number.isFinite(n) && n >= 0 ? Math.floor(n) : otherwise);

/** The budget typed last, kept between runs. */
function savedBudget(): Budget {
  let saved: Partial<Budget> | null = null;
  try {
    saved = typeof localStorage === "undefined" ? null : JSON.parse(localStorage.getItem(BUDGET_KEY) ?? "null");
  } catch {
    // Unreadable: the defaults.
  }
  return { exalted: amount(saved?.exalted, 100), gold: amount(saved?.gold, 20_000) };
}
export const budget = reactive<Budget>(savedBudget());

export function setBudget(what: keyof Budget, n: number): void {
  budget[what] = amount(n, 0);
  if (typeof localStorage !== "undefined") localStorage.setItem(BUDGET_KEY, JSON.stringify(budget));
}

export const exchangeState = reactive({
  candidates: [] as ExchangeCandidate[],
  /** Everything bought with Exalted, for the budget's plan (flip-plan.ts). */
  flips: [] as BudgetFlip[],
  busy: false,
  error: "",
  /** The newest hour stored (its start, unix time). */
  latestHour: null as number | null,
  /** The league the list belongs to (resolved when the refresh started; "" = no refresh yet). */
  league: "",
  /** The league setting that refresh was started with ("" = the current league), to notice a change. */
  setting: "",
});

/** Bumped by every refresh and reset; a refresh whose number is no longer the latest has been given up. */
let generation = 0;

/** Empties the list (the league changed); a refresh still running for the old league is dropped. */
export function resetExchange(setting = ""): void {
  generation++;
  exchangeState.candidates = [];
  exchangeState.flips = [];
  exchangeState.busy = false;
  exchangeState.error = "";
  exchangeState.latestHour = null;
  exchangeState.league = "";
  exchangeState.setting = setting;
}

/** Fetches the missing hours (the last 12), then the lists over the last 6, for the league the setting points to. */
export async function refreshExchange(setting: string): Promise<void> {
  if (exchangeState.busy) return;
  const mine = ++generation;
  exchangeState.busy = true;
  exchangeState.error = "";
  exchangeState.setting = setting;
  let league = "";
  try {
    league = await resolveLeague(setting);
    if (!league) throw new Error("No league to read");
  } catch (e) {
    if (mine === generation) {
      exchangeState.error = String(e);
      exchangeState.busy = false;
    }
    return;
  }
  if (mine !== generation) return;
  // A new league for the same setting (a new season with "current league"): the old list goes.
  if (league !== exchangeState.league) {
    exchangeState.candidates = [];
    exchangeState.flips = [];
    exchangeState.latestHour = null;
  }
  exchangeState.league = league;
  const lists = () => Promise.all([
    invoke<ExchangeCandidate[]>("exchange_candidates", { league, hours: 6 }),
    invoke<BudgetFlip[]>("exchange_flips", { league, hours: 6 }),
  ]);
  const show = ([candidates, flips]: [ExchangeCandidate[], BudgetFlip[]]) => {
    exchangeState.candidates = candidates;
    exchangeState.flips = flips;
  };
  try {
    const sync = await invoke<{ fetched: number; latestHour: number | null }>("exchange_sync", { league, hours: 12 });
    if (mine !== generation) return;
    exchangeState.latestHour = sync.latestHour;
    const fresh = await lists();
    if (mine === generation) show(fresh);
  } catch (e) {
    if (mine !== generation) return;
    exchangeState.error = String(e);
    // The hours already stored still make the lists.
    const stored = await lists().catch(() => undefined);
    if (mine === generation && stored) show(stored);
  } finally {
    if (mine === generation) exchangeState.busy = false;
  }
}
