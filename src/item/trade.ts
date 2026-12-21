// Price check: the item as rows you can tick (its modifiers, the totals the trade site adds up,
// its defences or weapon DPS), pre-ticked by tier, and the official trade site search they make.
// Only a link: the browser runs the search, so LazyPoe2 sends no request to the trade site itself.

import { statKey } from "./french";
import { affixSlots, isSimpleCopy, isTrialKey, type Defences, type ParsedItem } from "./parser";
import { findBaseName, itemLevelMatters, tierCount, type ModData, type PhysicalRune, type TradeStatIds } from "./possible-mods";
import { ELEMENTS, elementalDps, physicalDpsWith, weaponDps, type Element, type Range, type WeaponDps } from "./weapon";
import type { SaleType } from "../settings";
import { gemQuery } from "./gem-trade";

export const TRADE_SITE = "https://www.pathofexile.com/trade2/search/poe2";

/** The search options (Options → Price check). */
export interface TradeOptions {
  /** Only the item's base, or any item of its kind ("Body Armour"…). */
  sameBase: boolean;
  /**
   * Only items of the item's rarity (Normal, Magic or Rare) instead of any non-unique one. Unset:
   * on for a Normal or Magic item (a crafting base, priced apart from Rare items with the same
   * modifiers), off for a Rare one. Set in the panel.
   */
  sameRarity?: boolean;
  /** Only items needing at most this character level (levelling gear); set in the panel. */
  maxRequiredLevel?: number;
  /** Each value is searched from this share of the item's, in percent: 100 = the exact value. */
  minPercent: number;
  /** Which listings (the trade site's "status"); Instant Buyout by default. */
  saleType: SaleType;
  /**
   * Pre-ticked: the modifiers from tier `tickTierMin` to tier `tickTier` (T1–T2 by default)…
   * Not used in LazyTrader 2: "similar" ticks the important rows and the T1 modifiers (`importantRow`).
   */
  tickTierMin: number;
  tickTier: number;
  /** …or, when the item has none, the modifiers in its N best tiers. */
  bestTiers: number;
  /** Prices shown in the overlay: 10 or 20 cheapest. */
  listings: number;
  /** Totals (life, resistances…), defences and DPS: ticked as such, as the modifiers in them, or both. */
  totals: TotalsMode;
  /** A unique's lines ticked at first: the rolled ones (they tell copies apart), all of them, or none. */
  uniqueTicks: UniqueTicks;
  /** Rows ticked whatever the tiers of their modifiers. */
  alwaysTick: AlwaysTick[];
  /** Rows ticked at first: as the settings above say, or all / none of them (overriding them). */
  startTicks: StartTicks;
  /** The user's account ("Name#1234"): their own listings are left out of the prices. */
  account: string;
  /** "Similar": each modifier searched from the bottom of its tier (any roll of the same tier), not `minPercent`. */
  tierFloor?: boolean;
  /** Only listings from the last day, week… ("" = any age): old listings are often overpriced. */
  listedWithin?: ListedWithin;
  /** Only items of at least this item level (what can still roll on them); set in the panel. */
  minItemLevel?: number;
  /**
   * Fire, cold and lightning resistances: "any" element (as many resistances as the item, each
   * from its weakest one, the element's modifier left unticked with "both") or the "same" ones.
   */
  resistances?: ResistanceSearch;
  /** Under this estimate, in Exalted Orbs, the price check says the item isn't worth listing (0: never). */
  minWorth?: number;
  /** The first search finds under `FEW` items: search again without the least telling filters (up to 2 more searches). */
  autoLoosen?: boolean;
  /** Open prefixes and suffixes ticked at first: on a Magic item only, on any item, or never. */
  openSlots?: "magic" | "all" | "none";
  /** "Item level N or more" at first: for Normal and Magic items (bases), any item, or never. */
  ilvlFilter?: "bases" | "always" | "never";
  /**
   * "Requires level N or less" (the item's and `LEVEL_SLACK`) at first: when the item needs under `LEVELLING_LEVEL`
   * (default: its buyers are levelling, and only gear they can wear competes with it), any item, or never.
   */
  levelFilter?: "levelling" | "always" | "never";
}

/**
 * Price check profiles: what the search is for, picked by the item (`profileFor`). Sell: the
 * options as set. Crafting base: the same base and rarity, item level, open slots and the
 * modifiers themselves (not their totals). Levelling: items the character can wear, any base or rarity.
 */
export type Profile = "sell" | "craft" | "level";
const PROFILES: Record<Profile, Partial<TradeOptions>> = {
  sell: {},
  craft: { sameBase: true, sameRarity: true, ilvlFilter: "always", openSlots: "all", totals: "mods", levelFilter: "never" },
  level: { sameBase: false, sameRarity: false, ilvlFilter: "never", openSlots: "none", levelFilter: "always" },
};

/** From this item level a Normal or Magic item dropped in maps: a crafting base, under it levelling gear. */
export const CRAFTING_ILVL = 65;

/**
 * The profile of an item: a Rare or Unique one is sold (Sell compares gear needing under level 65
 * with what the same level can wear); a Normal or Magic one is a crafting base from item level 65,
 * levelling gear under it; always a crafting base where the item level doesn't matter (a jewel:
 * no level needed, the same modifiers at any item level).
 */
export function profileFor(item: ParsedItem, ilvlMatters = true): Profile {
  if (item.rarity !== "Normal" && item.rarity !== "Magic") return "sell";
  return !ilvlMatters || (item.itemLevel ?? 0) >= CRAFTING_ILVL ? "craft" : "level";
}

/** The options with a profile's on top. */
export const withProfile = (options: TradeOptions, profile: Profile): TradeOptions => ({
  ...options,
  ...PROFILES[profile],
  // The Levelling switch off (LazyTrader 2): no level limit at first, whatever the profile.
  ...(options.levelFilter === "never" ? { levelFilter: "never" as const } : {}),
});

/** Under this level requirement an item is levelling gear: endgame (maps) starts about here. */
export const LEVELLING_LEVEL = 65;
/**
 * Levels above the item's that the "requires level" limit lets in (LazyTrader 2): a buyer a few
 * levels further can wear it too, and the item's own level alone left few items to compare with.
 * Never up to `LEVELLING_LEVEL` (endgame gear with the same stats doesn't compete with it).
 */
export const LEVEL_SLACK = 10;

/** The "requires level N or less" limit at first: the item's level and `LEVEL_SLACK`, under the endgame. */
export function levelLimitFor(requiredLevel: number): number {
  return requiredLevel < LEVELLING_LEVEL ? Math.min(requiredLevel + LEVEL_SLACK, LEVELLING_LEVEL - 1) : requiredLevel;
}

/** The panel's own filters at first, from the options (a profile's included); no item level where it doesn't matter (jewels). */
export function startFilters(item: ParsedItem, options: TradeOptions, ilvlMatters = true): { minItemLevel?: number; maxRequiredLevel?: number } {
  const base = item.rarity === "Normal" || item.rarity === "Magic";
  const ilvl = options.ilvlFilter ?? "bases";
  const level = options.levelFilter ?? "levelling";
  const unique = item.rarity === "Unique";
  return {
    minItemLevel: !unique && ilvlMatters && item.itemLevel && (ilvl === "always" || (ilvl === "bases" && base)) ? item.itemLevel : undefined,
    maxRequiredLevel:
      item.requiredLevel && (level === "always" || (level === "levelling" && item.requiredLevel < LEVELLING_LEVEL)) ? levelLimitFor(item.requiredLevel) : undefined,
  };
}

export type ResistanceSearch = "any" | "same";

export type ListedWithin = "" | "1day" | "3days" | "1week" | "2weeks" | "1month";
/** The listing ages offered, with the trade site's names. */
export const LISTED_WITHIN: { id: ListedWithin; label: string }[] = [
  { id: "", label: "Any time" },
  { id: "1day", label: "Up to a day ago" },
  { id: "3days", label: "Up to 3 days ago" },
  { id: "1week", label: "Up to a week ago" },
  { id: "2weeks", label: "Up to 2 weeks ago" },
  { id: "1month", label: "Up to a month ago" },
];

export type TotalsMode = "total" | "mods" | "both";
export type UniqueTicks = "rolled" | "all" | "none";
export type StartTicks = "settings" | "all" | "none";
/** Defences (Armour, Evasion, Energy Shield), resistance, life and attribute totals, Total / Physical / Elemental DPS. */
export type AlwaysTick = "defences" | "resistances" | "life" | "attributes" | "dps" | "pdps" | "edps";

/** Whether a row is one of the kinds the user always ticks. */
export function alwaysTicked(r: TradeRow, kinds: readonly AlwaysTick[]): boolean {
  if (r.group === "defence") return kinds.includes("defences");
  if (r.group === "total") {
    if (/_resistance$/.test(r.target.id)) return kinds.includes("resistances");
    if (r.target.id === "pseudo.pseudo_total_life") return kinds.includes("life");
    if (/_(?:strength|dexterity|intelligence)$/.test(r.target.id)) return kinds.includes("attributes");
    return false;
  }
  // A physical DPS standing for the total (no other damage, no Total DPS row) goes with "dps" too.
  if (r.group === "weapon") return kinds.includes(r.target.id as AlwaysTick) || (!!r.alsoTotal && kinds.includes("dps"));
  return false;
}

export const DEFAULT_TRADE_OPTIONS: TradeOptions = {
  sameBase: false,
  minPercent: 100,
  saleType: "securable",
  tickTierMin: 1,
  tickTier: 2,
  listings: 10,
  // By total: as buyers search (life, resistances…), more results than the modifiers too.
  totals: "total",
  uniqueTicks: "rolled",
  alwaysTick: [],
  startTicks: "settings",
  account: "",
  bestTiers: 2,
  // From the tier's floor: any roll of the same tier is worth the same to a buyer; from the
  // item's exact value only better items were compared, and the estimate came out too high.
  tierFloor: true,
  listedWithin: "",
  resistances: "any",
  minWorth: 2,
  autoLoosen: true,
};

/** The listing types, in the trade site's order, with its names. */
export const SALE_TYPES: { id: SaleType; label: string }[] = [
  { id: "available", label: "Instant Buyout and In Person" },
  { id: "securable", label: "Instant Buyout" },
  { id: "onlineleague", label: "In Person (Online in League)" },
  { id: "online", label: "In Person (Online)" },
  { id: "any", label: "Any" },
];

/** Trade site category of each item class (the mod data's classes). */
const CATEGORIES: Record<string, string> = {
  "One Hand Sword": "weapon.onesword",
  "Two Hand Sword": "weapon.twosword",
  "One Hand Axe": "weapon.oneaxe",
  "Two Hand Axe": "weapon.twoaxe",
  "One Hand Mace": "weapon.onemace",
  "Two Hand Mace": "weapon.twomace",
  Spear: "weapon.spear",
  Claw: "weapon.claw",
  Dagger: "weapon.dagger",
  Warstaff: "weapon.warstaff",
  Flail: "weapon.flail",
  Wand: "weapon.wand",
  Staff: "weapon.staff",
  Bow: "weapon.bow",
  Crossbow: "weapon.crossbow",
  Sceptre: "weapon.sceptre",
  TrapTool: "weapon.trap",
  Talisman: "weapon.talisman",
  "Body Armour": "armour.chest",
  Helmet: "armour.helmet",
  Gloves: "armour.gloves",
  Boots: "armour.boots",
  TowerShield: "armour.shield",
  Targe: "armour.shield",
  CrestShield: "armour.shield",
  Buckler: "armour.buckler",
  Focus: "armour.focus",
  Quiver: "armour.quiver",
  Amulet: "accessory.amulet",
  Ring: "accessory.ring",
  Belt: "accessory.belt",
  Jewel: "jewel",
  LifeFlask: "flask.life",
  ManaFlask: "flask.mana",
  UtilityFlask: "flask.charm",
  Map: "map.waystone",
  TowerAugmentation: "map.tablet",
};

export type RowGroup = "weapon" | "defence" | "total" | "implicit" | "prefix" | "suffix" | "open" | "socket" | "unique" | "skill" | "rune" | "trial";

/** One thing the search can ask for. */
export interface TradeRow {
  /** Original copied lines, including contributions merged into this row. */
  sourceKeys?: string[];
  key: string;
  group: RowGroup;
  /** What is shown: the modifier line as copied, or a total ("Evasion Rating", "total maximum Life"). */
  label: string;
  /** Trade filter: a stat id ("explicit.stat_…", "pseudo.…"), an equipment filter ("ev", "pdps"…) or a misc one ("area_level"). */
  /** alts: the same text's other stat ids, searched with id as one ("at least one of them"). */
  target: { kind: "stat"; id: string; alts?: string[] } | { kind: "equipment"; id: string } | { kind: "misc"; id: string };
  /** The item's value (negative for a "reduced" line searched as "increased"). */
  value: number;
  /** Negative as written on the item ("-13% to Cold Resistance"): searched as a minimum. */
  negative?: boolean;
  /** The tier's roll range, for a modifier from the advanced copy. */
  range?: [number, number];
  /** The lowest value of the same tiers: a modifier's tier floor, a total's from its modifiers' floors. */
  floor?: number;
  tier?: number;
  /** Values filled in the label when it is translated ("Elemental Resistance × {n}, each"). */
  labelVars?: Record<string, number>;
  /** Searched as "at least `n` of these stats, each from the value" (the trade site's count group). */
  count?: { ids: string[]; n: number };
  /** A modifier's English stat text, numbers as "#" ("# to spirit"): what buyers search it by. */
  english?: string;
  /** Totals: the rows they add up. Modifiers: the totals they are counted in. */
  parts?: string[];
  partOf?: string[];
  /** Shown next to the value, e.g. "Q20" when the value is the one at 20% quality. */
  note?: string;
  /** With "Q20": the value on the item as it is now (less quality). */
  now?: number;
  /** With runes picked (`withRunes`): "2× Greater Iron Rune", the value counting them; `now` is the item's as it is. */
  runes?: string;
  /** Total DPS (LazyTrader 2): its other damage by kind ("fire" 161), shown after the physical DPS. */
  detail?: { label: string; value: number }[];
  /** Physical DPS of a weapon with no other damage: the total as well, no Total DPS row (LazyTrader 2). */
  alsoTotal?: boolean;
  /** No value to compare ("You are Immune to Bleeding"): searched as present or not. */
  flag?: boolean;
}

/** What the user picked on a row. */
export interface RowPick {
  checked: boolean;
  min?: number;
  max?: number;
}
export type Picks = Record<string, RowPick>;

export interface TradeRows {
  rows: TradeRow[];
  /** Modifier lines the trade site doesn't know (left out). */
  unknown: string[];
  base: string;
  /** Trade category of the base, when known (searching "any item of its kind"). */
  category?: string;
  unique: boolean;
  /** A Normal, Magic or Rare item's rarity, as the trade site's rarity filter names it. */
  rarity?: "normal" | "magic" | "rare";
  /** The item level decides what can roll on the base (not on jewels): worth searching by. */
  itemLevelMatters: boolean;
  /** A weapon's or an armour piece's empty rune sockets and the Iron Runes to try in them (LazyTrader 2). */
  runes?: RuneSlots;
}

export interface RuneSlots {
  /** What the runes raise: a weapon's physical DPS, or an armour piece's defences. */
  kind: "weapon" | "armour";
  /** Empty sockets now. */
  empty: number;
  /** Sockets an Artificer's Orb can still add (`maxSockets`): runes fill `empty + added`. */
  added: number;
  /** The weapon's own local "#% increased Physical Damage" (modifiers and runes already in it); 0 on armour. */
  increasedNow: number;
  /** An armour piece's defence rows, each with its own local increased (LazyTrader 2). */
  defences?: RuneDefence[];
  options: PhysicalRune[];
}

/** One defence of an armour piece, for runes: its row, the value searched (at 20% quality), the item's as it is. */
export interface RuneDefence {
  key: string;
  value: number;
  now: number;
  /** The item's own local "#% increased" to this defence: modifiers, hybrids and runes already in it. */
  increasedNow: number;
}

/**
 * The most rune sockets Artificer's Orbs give a base: two on body armour and two-handed weapons,
 * one on anything else (Maxroll's PoE2 crafting overview, checked December 2026).
 */
export function maxSockets(tags: string[]): number {
  return tags.includes("two_hand_weapon") || tags.includes("body_armour") ? 2 : 1;
}

/**
 * Runes on one copied rune line: the game shows the same stat of several runes as one line, their
 * sum. Iron Runes are told apart by it (one gives 14–20%, two 28–40%: "36% increased Physical
 * Damage" is two; on armour, "increased Armour, Evasion and Energy Shield"); any other line
 * counts as one rune.
 */
function runesOnLine(line: string, data: ModData): number {
  const iron = data.physicalRunes ?? [];
  const value = lineValue(line).value;
  const english = englishStat(line, data);
  const each =
    english === "#% increased physical damage"
      ? iron.map((r) => r.increased)
      : english === "#% increased armour, evasion and energy shield"
        ? iron.flatMap((r) => (r.defences ? [r.defences] : []))
        : [];
  if (!each.length || value === undefined) return 1;
  const low = Math.min(...each);
  const high = Math.max(...each);
  for (let n = 1; n <= 4; n++) if (value >= low * n && value <= high * n) return n;
  return 1;
}

/** Local increased defences: "#% increased Energy Shield", hybrids ("Armour and Energy Shield"), a rune's three. */
const DEFENCE_INCREASE = /^#% (increased|reduced) ((?:armour|evasion rating|evasion|energy shield)(?:(?:, | and )(?:armour|evasion rating|evasion|energy shield))*)$/;

/** An armour piece's own local "#% increased" to one defence (`word`), its modifiers and runes together; "reduced" counts down. */
function increasedDefence(item: ParsedItem, word: RegExp, data: ModData): number {
  let sum = 0;
  for (const line of [...item.mods.flatMap((m) => m.lines), ...item.runes]) {
    const m = DEFENCE_INCREASE.exec(englishStat(line, data));
    const value = lineValue(line).value;
    if (!m || value === undefined || !word.test(m[2])) continue;
    sum += m[1] === "reduced" ? -Math.abs(value) : value;
  }
  return sum;
}

/** The runes tried in a weapon's or an armour piece's empty sockets. */
export interface RuneChoice {
  rune: PhysicalRune;
  count: number;
}

// --- Values ------------------------------------------------------------------------------------

const NUM = String.raw`[+-]?\d+(?:[.,]\d+)?`;
const VALUE = new RegExp(String.raw`(${NUM})(?:\((${NUM})-(${NUM})\))?`, "g");
const num = (s: string) => Number(s.replace(",", "."));

/**
 * The value the trade site compares (the average for "Adds X to Y") and the tier's roll range.
 * A minus sign counts ("-13% to Cold Resistance"), but not the dash of "1-3" after a digit.
 */
function lineValue(line: string): { value?: number; range?: [number, number] } {
  const found = [...line.matchAll(VALUE)].map((m) => {
    const afterDigit = /\d/.test(line[(m.index ?? 0) - 1] ?? "");
    return {
      v: afterDigit ? Math.abs(num(m[1])) : num(m[1]),
      lo: m[2] !== undefined ? num(m[2]) : undefined,
      hi: m[3] !== undefined ? num(m[3]) : undefined,
    };
  });
  if (!found.length) return {};
  const pick = found.length >= 2 && /\badds\b|ajoute/i.test(line) ? found.slice(0, 2) : found.slice(0, 1);
  const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const value = avg(pick.map((f) => f.v));
  const ranged = pick.every((f) => f.lo !== undefined && f.hi !== undefined);
  const range: [number, number] | undefined = ranged ? [avg(pick.map((f) => f.lo!)), avg(pick.map((f) => f.hi!))] : undefined;
  return { value, range };
}

/** Lowest value to search: the item's, or a share of it (whole numbers unless the value is small). */
export function minimum(value: number, percent: number, negative = false): number {
  if (Math.abs(value) < 10) return Math.round(value * 100) / 100;
  // A negative roll ("-13% to Cold Resistance"): as bad or better, with the share's margin below.
  if (negative) return percent >= 100 ? Math.trunc(value) : Math.floor(value * (2 - percent / 100));
  // Whole numbers from 10 up (83.22 DPS → 83), toward zero so the item itself still matches.
  if (percent >= 100) return Math.trunc(value);
  return Math.floor(value * (percent / 100));
}

const round = (n: number) => Math.round(n * 100) / 100;

// --- Rows ------------------------------------------------------------------------------------

interface StatLine {
  sourceKeys?: string[];
  key: string;
  line: string;
  english: string;
  group: RowGroup;
  id?: string;
  alts?: string[];
  value: number;
  flag: boolean;
  range?: [number, number];
  tier?: number;
  /** The modifier has one tier only (jewels): its tier floor is any roll, so the value itself tells. */
  single?: boolean;
  /** A "reduced" line searched as a negative "increased". */
  reduced?: boolean;
}

function statId(english: string, kind: "explicit" | "implicit" | "rune", local: boolean, data: ModData): { id?: string; sign: number; alts?: string[] } {
  const trade = data.trade ?? {};
  let ids: TradeStatIds | undefined = trade[english];
  let sign = 1;
  if (!ids) {
    // The trade site lists "#% increased X" only: a "reduced" line is a negative "increased".
    const opposite = english.replace(/\breduced\b/, "increased").replace(/\bless\b/, "more");
    if (opposite !== english && trade[opposite]) {
      ids = trade[opposite];
      sign = -1;
    }
  }
  // "Grants Skill: Level # X": the skill's own filter. Runes: the explicit stat, as an augment.
  if (ids?.s) return { id: ids.s, sign };
  if (kind === "rune") {
    // A rune's local stat has the same number as the explicit one ("rune.stat_210067635").
    const rune = (local && ids?.el) || ids?.e;
    return { id: rune && !rune.includes(".") ? `rune.stat_${rune}` : undefined, sign };
  }
  const short = kind === "explicit" ? (local && ids?.el) || ids?.e : (local && ids?.il) || ids?.i;
  // The same text with other ids: any of them may be the item's, so all are searched.
  const alts = kind === "explicit" && short === ids?.e && ids?.ex?.length ? ids.ex.map((x) => `explicit.stat_${x}`) : undefined;
  return { id: short ? (short.includes(".") ? short : `${kind}.stat_${short}`) : undefined, sign, ...(alts ? { alts } : {}) };
}

const DEFENCES: { key: keyof Defences; filter: string; label: string; word: RegExp }[] = [
  { key: "armour", filter: "ar", label: "Armour", word: /\barmour\b/ },
  { key: "evasion", filter: "ev", label: "Evasion Rating", word: /\bevasion\b/ },
  { key: "energyShield", filter: "es", label: "Energy Shield", word: /\benergy shield\b/ },
];

const ATTRIBUTES = ["strength", "dexterity", "intelligence"] as const;

/** A base the trade site knows in a magic item's name line ("Prospero's Coin - Kelari's Malediction"). */
function tradeBaseName(nameLine: string, data: ModData): string | undefined {
  let best: string | undefined;
  for (const b of data.tradeBases ?? []) if (nameLine.includes(b) && (!best || b.length > best.length)) best = b;
  return best;
}

/** The pseudo totals (trade site) an English stat key counts in, with how much of its value. */
function pseudoTargets(english: string, local: boolean): { id: string; label: string; times?: number }[] {
  const out: { id: string; label: string; times?: number }[] = [];
  if (/^# to maximum life$/.test(english)) out.push({ id: "pseudo.pseudo_total_life", label: "total maximum Life" });
  if (/^# to maximum mana$/.test(english)) out.push({ id: "pseudo.pseudo_total_mana", label: "total maximum Mana" });
  if (!local && /^# to maximum energy shield$/.test(english))
    out.push({ id: "pseudo.pseudo_total_energy_shield", label: "total maximum Energy Shield" });
  if (/^#% to (?:all )?.*resistances?$/.test(english) && !/maximum/.test(english)) {
    const all = /all elemental resistances/.test(english);
    for (const e of ELEMENTS) {
      if (all || new RegExp(`\\b${e}\\b`).test(english))
        out.push({ id: `pseudo.pseudo_total_${e}_resistance`, label: `total to ${e[0].toUpperCase()}${e.slice(1)} Resistance` });
    }
    if (/\bchaos\b/.test(english)) out.push({ id: "pseudo.pseudo_total_chaos_resistance", label: "total to Chaos Resistance" });
  }
  if (/^# to (?:all attributes|strength|dexterity|intelligence)/.test(english)) {
    const all = /all attributes/.test(english);
    for (const a of ATTRIBUTES) {
      if (all || new RegExp(`\\b${a}\\b`).test(english))
        out.push({ id: `pseudo.pseudo_total_${a}`, label: `total to ${a[0].toUpperCase()}${a.slice(1)}` });
    }
    // The trade site counts 2 Life per Strength in the total Life, 2 Mana per Intelligence in the
    // total Mana (checked against its searches, December 2026).
    if (all || /\bstrength\b/.test(english)) out.push({ id: "pseudo.pseudo_total_life", label: "total maximum Life", times: 2 });
    if (all || /\bintelligence\b/.test(english)) out.push({ id: "pseudo.pseudo_total_mana", label: "total maximum Mana", times: 2 });
  }
  return out;
}

/**
 * A line's lowest roll in its tier (its value when the range is unknown, it is a "reduced" line or
 * its modifier has one tier only: there "the same tier" would be any roll).
 */
const floorOf = (x: { value: number; range?: [number, number]; single?: boolean }) => (x.range && x.value > 0 && !x.single ? x.range[0] : undefined);

export const RESISTANCES = [...ELEMENTS, "chaos"] as const;
export type Resistance = (typeof RESISTANCES)[number];

/** A line's stat in English, without its numbers nor what the game adds after it ("(rune)"…). */
function englishStat(line: string, data: ModData): string {
  const bare = line
    .replace(/\s*[—–-]\s*(?:Unscalable Value|Valeur non modulable)$/i, "")
    .replace(/\s*\((?:implicit|implicite|rune|enchant|crafted|fractured|desecrated|augmented)\)$/i, "");
  return data.fr?.toEnglish[statKey(bare)] ?? statKey(bare);
}

/** The elemental hits an item's lines add ("Adds 9 to 15 Fire Damage"), summed by element. */
export function addedElemental(item: ParsedItem, data: ModData): Partial<Record<Element, Range>> {
  const out: Partial<Record<Element, Range>> = {};
  for (const line of [...item.mods.flatMap((m) => m.lines), ...item.runes, ...item.enchants]) {
    const element = /^adds # to # (fire|cold|lightning) damage$/.exec(englishStat(line, data))?.[1] as Element | undefined;
    // The values, without their ranges: "Adds 9(5-9) to 9(9-15) Fire Damage".
    const [low, high] = (line.replace(/\([^)]*\)/g, "").match(/\d+/g) ?? []).map(Number);
    if (element && high !== undefined) out[element] = [(out[element]?.[0] ?? 0) + low, (out[element]?.[1] ?? 0) + high];
  }
  return out;
}

/** The resistances a line gives ("all Elemental Resistances": the three elements), none for any other line. */
export function lineResistances(line: string, data: ModData): { resistance: Resistance; value: number }[] {
  const ids = pseudoTargets(englishStat(line, data), false).map((p) => p.id);
  const value = lineValue(line).value ?? 0;
  return RESISTANCES.filter((r) => ids.includes(`pseudo.pseudo_total_${r}_resistance`)).map((resistance) => ({ resistance, value }));
}

/** The item as rows to tick, nothing ticked yet (see `preTick`). */
export function tradeRows(item: ParsedItem, data: ModData, options: { resistances?: ResistanceSearch } = {}): TradeRows {
  // A trial key: its type, and its area level (higher, better rewards). The number of trials
  // has no filter on the trade site: it shows in the listings.
  if (isTrialKey(item)) {
    const rows: TradeRow[] = item.areaLevel
      ? [{ key: "a-area", group: "trial", label: "Area Level", target: { kind: "misc", id: "area_level" }, value: item.areaLevel }]
      : [];
    return { rows, unknown: [], base: item.baseType, unique: false, itemLevelMatters: false };
  }
  const base = findBaseName(item, data) ?? tradeBaseName(item.baseType, data) ?? item.baseType;
  const tags = data.bases[base]?.tags ?? [];
  const isArmour = tags.includes("armour");
  const isWeapon = tags.includes("weapon");
  // Local stats are the item's own (the trade site's "(Local)" ones, checked against its list,
  // December 2026): a weapon's accuracy and attack speed, an armour's defences, a shield's
  // block. Elsewhere they're global: attack speed or accuracy on gloves, armour on a weapon.
  const localStat = (english: string) =>
    (isWeapon && /\b(accuracy rating|attack speed|culling strike)\b/.test(english)) ||
    (isArmour && /\b(armour|evasion rating|energy shield)\b/.test(english)) ||
    (tags.includes("shield") && /\bblock chance\b/.test(english));
  const unique = item.rarity === "Unique";
  const unknown: string[] = [];

  // Every stat line; the same stat on several modifiers (a hybrid and a pure one) is one row.
  const lines: StatLine[] = [];
  item.mods.forEach((mod, m) => {
    const group: RowGroup | undefined =
      mod.kind === "implicit" ? "implicit" : mod.kind === "prefix" || mod.kind === "suffix" || mod.kind === "unique" ? mod.kind : undefined;
    if (!group) return;
    mod.lines.forEach((line, l) => {
      // "(implicit)", "(rune)"…, and " — Unscalable Value" (a unique's fixed line): added by the game.
      const bare = line
        .replace(/\s*[—–-]\s*(?:Unscalable Value|Valeur non modulable)$/i, "")
        .replace(/\s*\((?:implicit|implicite|rune|enchant|crafted|fractured|desecrated|augmented)\)$/i, "");
      const english = data.fr?.toEnglish[statKey(bare)] ?? statKey(bare).replace(/\u2019/g, "'");
      const { id, sign, alts } = statId(english, /^allocates /.test(english) ? "explicit" : group === "implicit" ? "implicit" : "explicit", localStat(english), data);
      const { value, range } = lineValue(line);
      if (!id) unknown.push(line);
      const same = id ? lines.find((x) => x.id === id && x.group === group) : undefined;
      if (same && value !== undefined) {
        same.sourceKeys = [...(same.sourceKeys ?? [same.key]), `m${m}l${l}`];
        same.value = round(same.value + value * sign);
        same.line += ` + ${line}`;
        same.range = same.range && range ? [same.range[0] + range[0], same.range[1] + range[1]] : undefined;
        same.tier = Math.min(same.tier ?? 99, mod.tier ?? 99);
        same.single = false;
        return;
      }
      const single = range ? tierCount(item, data, bare) === 1 : false;
      lines.push({ key: `m${m}l${l}`, line, english, group, id, alts, value: (value ?? 0) * sign, flag: value === undefined, range, tier: mod.tier, reduced: sign < 0, single });
    });
  });

  // Granted skills (their level) and socketed runes: shown with the modifiers, searched if ticked.
  // Keys: the line's place in its own list (compare-effects.ts finds the lines again with them).
  const extra = (prefix: string, group: "skill" | "rune", list: string[] | undefined, kind: "explicit" | "rune") =>
    (list ?? []).forEach((line, l) => {
      const english = data.fr?.toEnglish[statKey(line)] ?? statKey(line).replace(/’/g, "'");
      const { id, sign } = statId(english, kind, localStat(english), data);
      const { value } = lineValue(line);
      if (!id) return unknown.push(line);
      lines.push({ key: `${prefix}${l}`, line, english, group, id, value: (value ?? 0) * sign, flag: value === undefined });
    });
  // Allocations use the official explicit stat with a discrete option, never an invented ID.
  extra("alloc", "skill", item.allocations, "explicit");
  extra("skill", "skill", item.grantedSkills, "explicit");
  extra("rune", "rune", item.runes, "rune");

  const rows: TradeRow[] = [];
  const modRows: TradeRow[] = lines
    .filter((x) => x.id)
    .map((x) => ({
      key: x.key,
      sourceKeys: x.sourceKeys ?? [x.key],
      group: x.group,
      label: x.line,
      target: { kind: "stat", id: x.id!, ...(x.alts ? { alts: x.alts } : {}) },
      value: x.value,
      range: x.range,
      floor: floorOf(x),
      tier: x.tier,
      english: x.english,
      flag: x.flag || undefined,
      negative: (x.value < 0 && !x.reduced) || undefined,
    }));
  const linkTo = (total: TradeRow, parts: StatLine[]) => {
    total.parts = parts.map((p) => p.key);
    for (const p of parts) {
      const row = modRows.find((r) => r.key === p.key);
      if (row) row.partOf = [...(row.partOf ?? []), total.key];
    }
  };

  // Weapon: DPS (physical at 20% quality), from the damage and attack speed modifiers.
  const dps = isWeapon ? weaponDps(item) : undefined;
  if (dps) {
    const dmg = (re: RegExp) => lines.filter((x) => x.group !== "implicit" && x.id && re.test(x.english));
    const speed = dmg(/^#% increased attack speed$/);
    const physical = [...dmg(/^(?:#% increased physical damage|adds # to # physical damage)$/), ...speed];
    const elemental = [...dmg(/^adds # to # (?:fire|cold|lightning) damage$/), ...speed];
    const q20 = dps.physicalAtQ20 !== undefined;
    const add = (id: string, label: string, value: number, parts: StatLine[], now?: number): TradeRow | undefined => {
      if (value <= 0) return undefined;
      const row: TradeRow = { key: `w-${id}`, group: "weapon", label, target: { kind: "equipment", id }, value: round(value) };
      if (now !== undefined) Object.assign(row, { note: "Q20", now: round(now) });
      linkTo(row, parts);
      rows.push(row);
      return row;
    };
    const pdps = add("pdps", "Physical DPS", dps.physicalAtQ20 ?? dps.physical, physical, q20 ? dps.physical : undefined);
    add("edps", "Elemental DPS", dps.elemental, elemental);
    // Physical damage only (LazyTrader 2): the total would be the same number again, a second
    // "physical DPS" to the eye. The physical DPS stands for it (`alsoTotal`).
    if (dps.total - dps.physical <= 0) {
      if (pdps) pdps.alsoTotal = true;
    } else {
      const total = add("dps", "Total DPS", dps.total - dps.physical + (dps.physicalAtQ20 ?? dps.physical), [...new Set([...physical, ...elemental])], q20 ? dps.total : undefined);
      // What it adds to the physical DPS, by element when the copy tells them apart.
      const byElement = elementalDps(item, addedElemental(item, data));
      const parts = byElement
        ? ELEMENTS.filter((e) => byElement[e]).map((e) => ({ label: e as string, value: round(byElement[e]!) }))
        : dps.elemental > 0 ? [{ label: "elemental", value: round(dps.elemental) }] : [];
      if (dps.chaos > 0) parts.push({ label: "chaos", value: round(dps.chaos) });
      if (total) total.detail = parts;
    }
    // The weapon's own speed, base and modifiers together: unticked at first (the DPS has it already),
    // for builds that need a speed. Not linked to the attack speed modifier, so it never ticks it.
    const aps = item.weapon?.attacksPerSecond;
    if (aps) rows.push({ key: "w-aps", group: "weapon", label: "Attacks per Second", target: { kind: "equipment", id: "aps" }, value: round(aps) });
    // The same for its critical hit chance (in percent, as the trade site's "crit").
    const crit = item.weapon?.critChance;
    if (crit) rows.push({ key: "w-crit", group: "weapon", label: "Critical Hit Chance", target: { kind: "equipment", id: "crit" }, value: round(crit) });
  }

  // Empty rune sockets of a weapon with physical damage: Iron Runes to try (LazyTrader 2). The
  // copy doesn't tell filled sockets apart: one rune line each (two same runes on one line count
  // once, a rune with two lines twice). Not from a simple copy or an unidentified item: without
  // their modifiers, the weapon's own increased physical damage is unknown. Rare and unique
  // weapons only: a Normal or Magic one is priced as a crafting base, runes come after.
  // Sockets missing up to the base's most: one Artificer's Orb each.
  let runes: RuneSlots | undefined;
  const sockets = item.sockets ?? 0;
  const filled = item.runes.reduce((n, line) => n + runesOnLine(line, data), 0);
  const emptySockets = Math.max(0, sockets - filled);
  const addedSockets = Math.max(0, maxSockets(tags) - sockets);
  const changeable =
    (item.rarity === "Rare" || unique) && !item.corrupted && !item.mirrored && !item.sanctified && !item.unidentified && !isSimpleCopy(item);
  if (dps && dps.physical > 0 && emptySockets + addedSockets > 0 && data.physicalRunes?.length && changeable) {
    // A "reduced" line is kept as a negative value.
    const increasedNow = lines
      .filter((x) => x.group !== "implicit" && /^#% (?:increased|reduced) physical damage$/.test(x.english))
      .reduce((sum, x) => sum + x.value, 0);
    runes = { kind: "weapon", empty: emptySockets, added: addedSockets, increasedNow, options: data.physicalRunes };
  }

  // Armour pieces: the defence values (at 20% quality, as the trade site counts them), from the
  // item's local defence modifiers.
  const runeDefences: RuneDefence[] = [];
  if (isArmour && item.defences) {
    const quality = item.quality ?? 0;
    const canQuality = quality < 20 && !item.corrupted && !item.mirrored && !item.sanctified;
    for (const d of DEFENCES) {
      const shown = item.defences[d.key];
      if (!shown) continue;
      const parts = lines.filter((x) => x.group !== "implicit" && x.id && d.word.test(x.english) && !/^#% to/.test(x.english));
      // Quality is its own multiplier in PoE2, not added to the local "increased" (checked
      // against the trade site's ar / ev / es, December 2026).
      const value = canQuality ? (shown * 120) / (100 + quality) : shown;
      const row: TradeRow = {
        key: `d-${d.filter}`,
        group: "defence",
        label: d.label,
        target: { kind: "equipment", id: d.filter },
        value: Math.round(value),
        ...(canQuality ? { note: "Q20", now: Math.round(shown) } : {}),
      };
      linkTo(row, parts);
      rows.push(row);
      runeDefences.push({ key: row.key, value, now: shown, increasedNow: increasedDefence(item, d.word, data) });
    }
  }
  // Empty rune sockets of an armour piece: Iron Runes raise its defences (LazyTrader 2), on the
  // same terms as a weapon's (above).
  const armourRunes = (data.physicalRunes ?? []).filter((r) => r.defences);
  if (!runes && runeDefences.length && armourRunes.length && emptySockets + addedSockets > 0 && changeable) {
    runes = { kind: "armour", empty: emptySockets, added: addedSockets, increasedNow: 0, defences: runeDefences, options: armourRunes };
  }

  // Totals the trade site adds up (life, resistances, attributes…), implicits included.
  const totals = new Map<string, { label: string; parts: StatLine[]; value: number; floor: number; direct?: boolean }>();
  for (const x of lines) {
    if (!x.id) continue;
    const isLocalDefence = isArmour && DEFENCES.some((d) => d.word.test(x.english)) && !/^#% to/.test(x.english);
    for (const p of pseudoTargets(x.english, isLocalDefence)) {
      const t = totals.get(p.id) ?? { label: p.label, parts: [], value: 0, floor: 0 };
      t.parts.push(x);
      t.value += x.value * (p.times ?? 1);
      t.floor += (floorOf(x) ?? x.value) * (p.times ?? 1);
      if (!p.times) t.direct = true;
      totals.set(p.id, t);
    }
  }
  // Life or Mana from attributes alone: no total row, the item has no Life or Mana of its own.
  for (const [id, t] of totals) if (!t.direct) totals.delete(id);
  // Any element (LazyTrader 2): as many elemental resistances as the item, each from its weakest
  // one, whatever the elements ("2 × 21%": 24% Lightning and 27% Cold find 30% Fire and 22% Cold
  // too). A total would find one big resistance and small ones alike. The elements sell alike,
  // chaos (rarer) stays apart; "same": each element on its own.
  const elementIds = ELEMENTS.map((e) => `pseudo.pseudo_total_${e}_resistance`).filter((id) => totals.has(id));
  let elemental: TradeRow | undefined;
  if (elementIds.length && (options.resistances ?? "any") === "any") {
    const each = elementIds.map((id) => totals.get(id)!);
    const parts = [...new Set(each.flatMap((t) => t.parts))];
    elementIds.forEach((id) => totals.delete(id));
    const id = "pseudo.pseudo_total_elemental_resistance";
    const n = elementIds.length;
    elemental = {
      key: `t-${id}`,
      group: "total",
      label: "Elemental Resistance × {n}, each",
      labelVars: { n },
      target: { kind: "stat", id },
      count: { ids: ELEMENTS.map((e) => `pseudo.pseudo_total_${e}_resistance`), n },
      value: round(Math.min(...each.map((t) => t.value))),
      floor: round(Math.min(...each.map((t) => t.floor))),
    };
    linkTo(elemental, parts);
  }
  for (const [id, t] of totals) {
    const row: TradeRow = { key: `t-${id}`, group: "total", label: t.label, target: { kind: "stat", id }, value: round(t.value), floor: round(t.floor) };
    linkTo(row, t.parts);
    rows.push(row);
  }
  if (elemental) rows.push(elemental);

  // Rune sockets, filled or not: a base with more is worth more (one Artificer's Orb each).
  if (item.sockets) {
    rows.push({ key: "s-sockets", group: "socket", label: "Sockets", target: { kind: "equipment", id: "rune_sockets" }, value: item.sockets });
  }

  rows.push(...modRows);

  // Open prefixes and suffixes: a free slot lets the buyer still add a modifier, which often
  // prices the item above a full one. The trade site counts the empty ones itself ("# Empty
  // Prefix Modifiers"), extra slots ("+1 Prefix Modifier allowed") included. Only from the
  // advanced copy, whose headers say which modifier is a prefix or a suffix.
  const rarity = item.rarity === "Normal" ? "normal" : item.rarity === "Magic" ? "magic" : item.rarity === "Rare" ? "rare" : undefined;
  if ((rarity === "magic" || rarity === "rare") && !isSimpleCopy(item) && !item.unidentified) {
    const slots = affixSlots(item);
    for (const [side, slot] of [["prefix", slots.prefixes], ["suffix", slots.suffixes]] as const) {
      const open = slot.max - slot.used;
      if (open <= 0) continue;
      rows.push({
        key: `o-${side}`,
        group: "open",
        label: side === "prefix" ? "Open prefixes" : "Open suffixes",
        target: { kind: "stat", id: `pseudo.pseudo_number_of_empty_${side}_mods` },
        value: open,
      });
    }
  }
  return { rows, unknown, base, category: CATEGORIES[data.bases[base]?.itemClass ?? ""], unique, rarity, itemLevelMatters: itemLevelMatters(item, data), runes };
}

/** Rows of measured values (DPS, defences, totals): their decimals are real, unlike a modifier's whole-number roll. */
const MEASURED: RowGroup[] = ["weapon", "defence", "total"];

/**
 * The step of a row's value boxes and slider (LazyTrader 2): 1 for counts (open slots, sockets)
 * and modifiers rolled in whole numbers, else 0.1 under 10 (attack speed, crit, "5.49%" rolls).
 */
export function inputStep(r: TradeRow): number {
  if (Math.abs(r.value) >= 10 || r.group === "open" || r.group === "socket" || r.group === "trial") return 1;
  return !MEASURED.includes(r.group) && [r.value, ...(r.range ?? [])].every(Number.isInteger) ? 1 : 0.1;
}

/**
 * The rows with `choice` in the empty sockets (LazyTrader 2): a weapon's physical and total DPS
 * raised, or an armour piece's defences (the runes' increased added to its own).
 */
export function withRunes(found: TradeRows, item: ParsedItem, choice: RuneChoice | undefined): TradeRows {
  if (!choice || !found.runes) return found;
  const added = found.runes.added ? ` + ${found.runes.added}× Artificer's Orb` : "";
  const label = `${choice.count}× ${choice.rune.name}${added}`;
  if (found.runes.kind === "armour") {
    const more = (choice.rune.defences ?? 0) * choice.count;
    const by = new Map((found.runes.defences ?? []).map((d) => [d.key, d]));
    const rows = found.rows.map((r) => {
      const d = by.get(r.key);
      if (!d || 100 + d.increasedNow <= 0) return r;
      return { ...r, value: Math.round((d.value * (100 + d.increasedNow + more)) / (100 + d.increasedNow)), runes: label, now: d.now };
    });
    return { ...found, rows };
  }
  const now = weaponDps(item);
  const next = physicalDpsWith(item, found.runes.increasedNow, choice.rune.increased * choice.count);
  if (!now || !next) return found;
  const atQ20 = (d: WeaponDps) => d.physicalAtQ20 ?? d.physical;
  const rows = found.rows.map((r) => {
    if (r.key === "w-pdps") return { ...r, value: round(atQ20(next)), runes: label, now: round(now.physical) };
    if (r.key === "w-dps") return { ...r, value: round(next.total - next.physical + atQ20(next)), runes: label, now: round(now.total) };
    return r;
  });
  return { ...found, rows };
}

// --- Picks ------------------------------------------------------------------------------------

export type Preset = "similar" | "exact" | "base";

const isMod = (r: TradeRow) => r.group === "prefix" || r.group === "suffix";

/** Totals buyers search by, whatever the tiers of their modifiers: life and resistances. */
const IMPORTANT_TOTALS = /^pseudo\.pseudo_total_(?:life|elemental_resistance|(?:fire|cold|lightning|chaos)_resistance)$/;
/**
 * Modifiers buyers search by, whatever their tier. One list for every item: a modifier rolls
 * only where it matters (movement speed on boots, spell modifiers on caster items).
 */
const IMPORTANT_MODS = [
  /^# to level of all .*skills$/,
  /^#% increased movement speed$/,
  /^# to spirit$/,
  /^#% increased spell damage$/,
  /^#% increased cast speed$/,
  /^#% increased attack speed$/,
  /^#% increased rarity of items found$/,
  /^# to maximum energy shield$/,
];

/**
 * What "similar" ticks whatever the tier: life and resistance totals, an armour's defences, a
 * weapon's total DPS and the larger of its physical and elemental DPS, and the modifiers buyers
 * search by (`IMPORTANT_MODS`). A modifier counted in a total or a DPS goes with it (`ownRow`).
 */
export function importantRow(r: TradeRow, rows: TradeRow[]): boolean {
  if (r.group === "defence") return true;
  if (r.group === "total") return r.target.kind === "stat" && IMPORTANT_TOTALS.test(r.target.id);
  if (r.group === "weapon") {
    if (r.key === "w-dps") return true;
    const value = (key: string) => rows.find((x) => x.key === key)?.value ?? 0;
    if (r.key === "w-pdps") return value("w-pdps") >= value("w-edps");
    if (r.key === "w-edps") return value("w-edps") > value("w-pdps");
    return false;
  }
  return isMod(r) && !!r.english && IMPORTANT_MODS.some((re) => re.test(r.english!));
}

/** The picks of a preset: similar (by tier, values a bit lowered), exact (all, exact values) or base only. */
export function presetPicks(found: TradeRows, preset: Preset, options: TradeOptions): Picks {
  const picks: Picks = {};
  const percent = preset === "exact" ? 100 : Math.min(100, Math.max(1, options.minPercent));
  // "Similar" from the tier's floor: any roll of the same tiers. Not for a unique, whose rolled
  // lines are what tell copies apart.
  const byFloor = preset === "similar" && !!options.tierFloor && !found.unique;
  // Other modifiers: their best tier only (LazyTrader 2; the tier range options are not used).
  const wanted = (r: TradeRow) => (preset === "exact" ? true : r.tier === 1);
  // With "modifiers only", an important total's modifiers instead of the total; with "both", as well.
  const important = (r: TradeRow): boolean =>
    r.parts
      ? totals !== "mods" && importantRow(r, found.rows)
      : importantRow(r, found.rows) || (totals !== "total" && !!r.partOf?.some((k) => byKey.get(k)?.group === "total" && importantRow(byKey.get(k)!, found.rows)));
  const totals = options.totals ?? "total";
  /** A modifier is ticked itself when it counts in nothing, or when the user wants the modifiers too. */
  // Any element: a fire, cold or lightning modifier isn't ticked itself with "both" in Similar,
  // or the search would ask for its element again.
  const anyElement = preset === "similar" && (options.resistances ?? "any") === "any";
  const elementalOnly = (r: TradeRow) => anyElement && !!r.partOf?.includes("t-pseudo.pseudo_total_elemental_resistance");
  const ownRow = (r: TradeRow) => !r.partOf?.length || (totals !== "total" && !(totals === "both" && elementalOnly(r)));
  const byKey = new Map(found.rows.map((r) => [r.key, r]));
  /** A total, a defence or a DPS: ticked when one of its modifiers is, unless the user searches the modifiers alone. */
  const totalTicked = (r: TradeRow, partTicked: (part: TradeRow) => boolean) =>
    totals !== "mods" && !!r.parts?.some((k) => {
      const part = byKey.get(k);
      return !!part && partTicked(part);
    });
  for (const r of found.rows) {
    let checked = false;
    if (preset !== "base" && found.unique) {
      // A unique: its name fixes the item, so the lines whose value was rolled are what tell copies apart.
      // Granted skills and runes stay unticked (runes can be swapped).
      const ticks = preset === "exact" ? "all" : (options.uniqueTicks ?? "rolled");
      // Its implicits too: a unique's implicit can be rolled ("Has 1(1-2) Charm Slot").
      const line = (x: TradeRow) =>
        (x.group === "unique" || x.group === "implicit") &&
        (ticks === "all" || (ticks === "rolled" && !!x.range && x.range[0] !== x.range[1]));
      // Totals, defences and DPS follow the same option as on other items.
      checked = r.parts ? totalTicked(r, line) : line(r) && ownRow(r);
    } else if (preset !== "base") {
      if (r.parts) {
        checked = important(r) || totalTicked(r, (part) => isMod(part) && wanted(part));
      } else if (isMod(r)) {
        checked = ownRow(r) && (important(r) || wanted(r));
      } else if (r.group === "open") {
        // A Magic item is a crafting base: its free slots are much of its worth. A Rare one is
        // priced by its modifiers: asking for a free slot would leave out most items like it.
        const open = options.openSlots ?? "magic";
        checked = preset === "exact" || open === "all" || (open === "magic" && found.rarity === "magic");
      } else if (r.group === "trial") {
        checked = true;
      } else if (r.group === "skill" && r.target.id.includes("|")) {
        checked = true;
      } else if (r.group === "implicit") {
        // With any base of its kind: a rolled implicit (a ring's resistance…) tells items apart; a
        // fixed one comes with some bases only ("Bejewelled"), and would search those alone.
        const rolled = !!r.range && r.range[0] !== r.range[1];
        checked = ownRow(r) && !options.sameBase && (preset === "exact" || rolled);
      }
    }
    if (preset !== "base") {
      if (alwaysTicked(r, options.alwaysTick ?? [])) checked = true;
      // "All" or "none" overrides every other setting (Similar and Exact; Base only stays the base).
      if (options.startTicks === "all") checked = true;
      if (options.startTicks === "none") checked = false;
    }
    if (r.flag) {
      picks[r.key] = { checked };
      continue;
    }
    // A trial key's area level: its own or higher, never lowered by the percent.
    if (r.group === "trial") {
      picks[r.key] = { checked, min: r.value };
      continue;
    }
    const min = byFloor && r.floor !== undefined && r.value > 0 ? minimum(r.floor, 100) : minimum(r.value, percent, r.negative);
    picks[r.key] = min < 0 && !r.negative ? { checked, max: min } : { checked, min };
  }
  return picks;
}

// --- Loosening ---------------------------------------------------------------------------------

/** Under this many results, the first search is loosened (`autoLoosen`). */
export const FEW = 3;
/** Searches added at most by the loosening. */
export const MAX_LOOSENING = 2;

/**
 * Loosening order of the rows (lower first: the least telling of the item's price), or undefined
 * for a row the search never does without by itself: totals, defences, DPS (the item's worth),
 * a unique's lines. The panel's filters (item level 4, same base 5, same rarity 6) fit between.
 */
export function looseningRank(r: TradeRow): number | undefined {
  if (r.group === "implicit") return 1;
  if (r.group === "open") return 2;
  if (r.group === "socket" || r.key === "w-aps" || r.key === "w-crit") return 3;
  // A modifier: its worst tier first (T9 before T2).
  if (isMod(r)) return 7 + (r.tier ? (20 - Math.min(r.tier, 19)) / 100 : 0.2);
  return undefined;
}

// --- Search ------------------------------------------------------------------------------------

/** Searched among items of its own rarity at first: a Normal or Magic item (a base), not a Rare one. */
export const sameRarityAtFirst = (rarity: TradeRows["rarity"]) => rarity === "normal" || rarity === "magic";

/** The trade site search for the ticked rows. */
export function tradeQuery(found: TradeRows, picks: Picks, options: TradeOptions, item: ParsedItem): object {
  if(item.gem)return gemQuery(item,SALE_TYPES.some(s=>s.id===options.saleType)?options.saleType:DEFAULT_TRADE_OPTIONS.saleType);
  const filters: object[] = [];
  const either: object[] = [];
  const equipment: Record<string, { min?: number; max?: number }> = {};
  const misc: Record<string, { min?: number; max?: number }> = {};
  for (const r of found.rows) {
    const p = picks[r.key];
    if (!p?.checked) continue;
    const value: { min?: number; max?: number } = {};
    if (p.min !== undefined && Number.isFinite(p.min)) value.min = p.min;
    if (p.max !== undefined && Number.isFinite(p.max)) value.max = p.max;
    if (r.target.kind === "equipment") equipment[r.target.id] = value;
    else if (r.target.kind === "misc") misc[r.target.id] = value;
    else if (r.count)
      either.push({ type: "count", value: { min: r.count.n }, filters: r.count.ids.map((id) => ({ id, value, disabled: false })) });
    else if (r.target.alts)
      either.push({ type: "count", value: { min: 1 }, filters: [r.target.id, ...r.target.alts].map((id) => ({ id, value, disabled: false })) });
    else {
      const [id, option] = r.target.id.split("|");
      filters.push({ id, value: option === undefined ? value : { option: Number(option) }, disabled: false });
    }
  }
  const byCategory = !found.unique && !options.sameBase && !!found.category;
  const sameRarity = !!found.rarity && (options.sameRarity ?? sameRarityAtFirst(found.rarity));
  const rarity = found.unique ? "unique" : sameRarity ? found.rarity : "nonunique";
  // Currency (trial keys…) has no rarity nor corruption to search by.
  const currency = item.rarity === "Currency";
  const typeFilters: Record<string, unknown> = currency ? {} : { rarity: { option: rarity } };
  if (byCategory) typeFilters.category = { option: found.category };
  if (options.minItemLevel) typeFilters.ilvl = { min: options.minItemLevel };
  const listed = LISTED_WITHIN.some((l) => l.id === options.listedWithin) ? options.listedWithin : "";
  const status = SALE_TYPES.some((s) => s.id === options.saleType) ? options.saleType : DEFAULT_TRADE_OPTIONS.saleType;
  const query: Record<string, unknown> = {
    status: { option: status },
    stats: [{ type: "and", filters }, ...either],
    filters: {
      type_filters: { filters: typeFilters },
      // Corruption changes what an item can still become: search the same state.
      misc_filters: { filters: { ...(currency ? {} : { corrupted: { option: item.corrupted ? "true" : "false" } }), ...misc } },
      ...(options.maxRequiredLevel ? { req_filters: { filters: { lvl: { max: options.maxRequiredLevel } } } } : {}),
      ...(Object.keys(equipment).length ? { equipment_filters: { filters: equipment } } : {}),
      ...(listed ? { trade_filters: { filters: { indexed: { option: listed } } } } : {}),
    },
  };
  if (!byCategory) query.type = found.base;
  if (found.unique && item.name) query.name = item.name;
  return { query, sort: { price: "asc" } };
}

/** The search with the "similar" preset (Alt + F before the panel, tests). */
export function tradeSearch(item: ParsedItem, data: ModData, options: Partial<TradeOptions> = {}): { query: object; found: TradeRows } {
  // As the panel at first: the item's profile, and its filters (item level, required level).
  const asSet = { ...DEFAULT_TRADE_OPTIONS, ...options };
  const found = tradeRows(item, data, asSet);
  const opts = withProfile(asSet, profileFor(item, found.itemLevelMatters));
  const start = startFilters(item, opts, found.itemLevelMatters);
  opts.minItemLevel ??= start.minItemLevel;
  opts.maxRequiredLevel ??= start.maxRequiredLevel;
  return { query: tradeQuery(found, presetPicks(found, "similar", opts), opts, item), found };
}

/** Address opening a search on the official trade site, for a league ("Standard"…). */
export function tradeUrl(query: object, league: string): string {
  return `${TRADE_SITE}/${encodeURIComponent(league)}?q=${encodeURIComponent(JSON.stringify(query))}`;
}
