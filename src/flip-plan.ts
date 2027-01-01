// LazyTrader 2: what to buy with a budget of Exalted and gold, from the scanner's flips.
// Pure arithmetic: whole amounts only, as the game's order form takes them.

export type SellBase = "chaos" | "divine";

/** One item bought with Exalted and sold for another currency (src-tauri/src/exchange/scan.rs). */
export interface Flip {
  id: string;
  name: string;
  buyIn: "exalted" | "chaos" | "divine";
  buyPrice: number;
  sellIn: "exalted" | "chaos" | "divine";
  sellPrice: number;
  sellPriceEx: number;
  /** The last common hour's price, in the currency sold for. */
  sellPriceLast: number;
  gap: number;
  held: number;
  hours: number;
  buyUnitsPerHour: number;
  sellUnitsPerHour: number;
  /** The gap of each common hour, oldest first. */
  gaps: number[];
}

export interface PlannedFlip {
  flip: Flip;
  /** Items to buy, and to sell. */
  count: number;
  /** Exalted to give for them. */
  cost: number;
  /** Chaos or Divine to ask for them, and its worth in Exalted. */
  receive: number;
  receiveEx: number;
  /** Gold of both orders. */
  gold: number;
  profit: number;
  unitsPerHour: number;
  confidence: "high" | "medium";
  trend: "growing" | "steady" | "closing";
}

export const PLAN_RULES = {
  /** Two orders each, ten in the game. */
  maxFlips: 5,
  /** Hours the gap must have held, all of them. */
  hours: 6,
  minGap: 0.25,
  /** Wider than this is more likely thin or stale than real. */
  maxGap: 2,
  minUnits: 30,
  highUnits: 100,
  minValueEx: 100,
  /** One order's share of an hour's trades. */
  volumeShare: 0.15,
  minReturn: 0.15,
  minProfit: 3,
  /** A flip's largest share of the Exalted: the smallest one that does as well as the others. */
  shares: [0.35, 0.5, 0.7, 1],
  /** How much more a plan with bigger shares must earn to be worth the risk. */
  betterBy: 1.1,
  trendStep: 0.12,
} as const;

interface Option {
  flip: Flip;
  /** The price to ask: the median, or less if the last hour's price or gap was smaller. */
  sell: number;
  /** One Chaos or Divine in Exalted. */
  unitEx: number;
  fee: number;
  sellFee: number;
  units: number;
}
type Lot = Pick<PlannedFlip, "count" | "cost" | "receive" | "receiveEx" | "gold" | "profit">;

const BASE_NAME = { chaos: "Chaos Orb", divine: "Divine Orb" } as const;
/** ceil() that doesn't add one for a rounding error (3.0000000001 → 3). */
const up = (n: number) => Math.ceil(n - 1e-9);

function optionOf(flip: Flip, fees: Record<string, number>): Option | undefined {
  const R = PLAN_RULES;
  const { sellIn, gaps } = flip;
  if (flip.buyIn !== "exalted" || sellIn === "exalted") return undefined;
  const fee = fees[flip.name];
  const sellFee = fees[BASE_NAME[sellIn]];
  if (fee === undefined || sellFee === undefined) return undefined;
  const units = Math.min(flip.buyUnitsPerHour, flip.sellUnitsPerHour);
  if (flip.hours < R.hours || flip.held < flip.hours || units < R.minUnits || units * flip.buyPrice < R.minValueEx || flip.gap >= R.maxGap) return undefined;
  const last = gaps.length ? gaps[gaps.length - 1]! : flip.gap;
  // The price itself too: the gap also grows when the buy price falls faster than it.
  const sell = Math.min(flip.sellPrice * Math.min(1, (1 + last) / (1 + flip.gap)), flip.sellPriceLast);
  const unitEx = flip.sellPriceEx / flip.sellPrice;
  if ((sell * unitEx) / flip.buyPrice < 1 + R.minGap) return undefined;
  return { flip, sell, unitEx, fee, sellFee, units };
}

/** The most profitable whole amounts within the limits. */
function lotOf(o: Option, maxEx: number, maxGold: number): Lot | undefined {
  const most = Math.max(1, o.units * PLAN_RULES.volumeShare);
  let best: Lot | undefined;
  for (let receive = 1; ; receive++) {
    const count = up(receive / o.sell);
    const cost = up(count * o.flip.buyPrice);
    const gold = Math.ceil(count * o.fee + receive * o.sellFee);
    // All three grow with the amount received.
    if (count > most || cost > maxEx || gold > maxGold) return best;
    const receiveEx = receive * o.unitEx;
    const profit = receiveEx - cost;
    if (profit >= cost * PLAN_RULES.minReturn && profit >= PLAN_RULES.minProfit && (!best || profit > best.profit)) best = { count, cost, receive, receiveEx, gold, profit };
  }
}

function trendOf(gaps: number[]): PlannedFlip["trend"] {
  const change = gaps.length ? gaps[gaps.length - 1]! - gaps[0]! : 0;
  return change > PLAN_RULES.trendStep ? "growing" : change < -PLAN_RULES.trendStep ? "closing" : "steady";
}

/** The flips to do with this much Exalted and gold, most profit first. Each item at most once. */
export function planFlips(flips: Flip[], exalted: number, gold: number, fees: Record<string, number>): PlannedFlip[] {
  if (!(exalted > 0) || !(gold > 0)) return [];
  const options = flips.flatMap((f) => optionOf(f, fees) ?? []);
  const isHigh = (o: Option) => o.units >= PLAN_RULES.highUnits;
  const total = (plan: { lot: Lot }[]) => plan.reduce((sum, p) => sum + p.lot.profit, 0);
  let best: { o: Option; lot: Lot }[] = [];
  for (const share of PLAN_RULES.shares) {
    let exLeft = exalted;
    let goldLeft = gold;
    let left = options;
    const plan: { o: Option; lot: Lot }[] = [];
    while (plan.length < PLAN_RULES.maxFlips) {
      let pick: { o: Option; lot: Lot; score: number } | undefined;
      for (const o of left) {
        const lot = lotOf(o, Math.min(exLeft, exalted * share), goldLeft);
        if (!lot) continue;
        // Profit for the share of the budget it takes, Exalted and gold alike.
        const score = (lot.profit * (isHigh(o) ? 1 : 0.8)) / (lot.cost / exalted + lot.gold / gold);
        if (!pick || score > pick.score) pick = { o, lot, score };
      }
      if (!pick) break;
      const { o, lot } = pick;
      plan.push({ o, lot });
      exLeft -= lot.cost;
      goldLeft -= lot.gold;
      left = left.filter((x) => x.flip.id !== o.flip.id);
    }
    if (total(plan) > total(best) * PLAN_RULES.betterBy) best = plan;
  }
  return best
    .map(({ o, lot }) => ({ flip: o.flip, ...lot, unitsPerHour: o.units, confidence: isHigh(o) ? ("high" as const) : ("medium" as const), trend: trendOf(o.flip.gaps) }))
    .sort((a, b) => b.profit - a.profit);
}
