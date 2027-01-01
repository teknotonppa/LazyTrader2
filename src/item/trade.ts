// Price check: the item as rows you can tick (its modifiers, the totals the trade site adds up,
// its defences or weapon DPS), pre-ticked by tier, and the official trade site search they make.
// Here only the search is built: TradePanel.vue sends it (trade_search), or opens it in the browser.

import skillsEs from "../data/granted-skills-es.json";
import skillsFr from "../data/granted-skills-fr.json";
import tradeData from "../data/trade-data.json";
import { classLabel, englishOrder, knownStat, otherStats, statKey } from "./french";
import { bareLine, everyWord, WAYSTONE_STATS } from "./game-words";
import { readInstilled } from "./instilling";
import { affixSlots, grantedSkill, isDesecrated, isFractured, isSimpleCopy, isTrialKey, type Defences, type ParsedItem } from "./parser";
import { findBaseName, isRelic, itemLevelMatters, tierCount, type ModData, type PhysicalRune, type TradeStatIds } from "./possible-mods";
import { ELEMENTS, elementalDps, physicalDpsWith, weaponDps, type Element, type Range, type WeaponDps } from "./weapon";
import type { SaleType } from "../settings";
import { gemQuery, type GemWants } from "./gem-trade";
import type { PossibleUnique } from "./possible-uniques";
import { isCraftingBase, normalQuality, normalSockets } from "./exceptional";
import { everyKind, itemKinds, remarkedKeys, siteKeys } from "./site-remarks";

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
  /** Only items of this rarity (not uniques: "any"). Set by Advanced Trading and for an unidentified
   *  item; the price check's own chip is `sameRarity` (LazyTrader 2). */
  rarity?: SearchRarity;
  /** Corrupted, Mirrored…: with, without, or either; set in the panel (see startStates). */
  states?: ItemStates;
  /** A gem's level, quality and sockets as the panel has them; left out: the gem's own. */
  gem?: GemWants;
  /** Only items needing at most this character level (levelling gear); set in the panel. */
  maxRequiredLevel?: number;
  /** Unidentified items only: the lowest tier shown on them; set in the panel. */
  minUnidentifiedTier?: number;
  /** An unidentified unique: unidentified copies of this unique only (LazyTrader 2; LazyPoe2: identified ones); chosen in the panel. */
  asUnique?: PossibleUnique;
  /** With `asUnique`: its identified copies instead of the unidentified ones. */
  asIdentified?: boolean;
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
  /** The Corrupted state a unique is searched in at first: its own, or any. */
  uniqueCorrupted: UniqueCorrupted;
  /** What of a waystone is ticked at first. */
  waystoneTicks: WaystoneTicks;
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
  /** Of these ticked modifiers (row keys), at least `n` are enough (the loosening, LazyTrader 2). */
  atLeast?: { n: number; keys: string[] };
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
  // A relic can't be crafted nor worn for levelling: sold as it is.
  if (/^Relics?$/.test(item.itemClass)) return "sell";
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
  // An unidentified item: its item level is offered, asked at first for a Magic one only (LazyPoe2 0.3.61).
  return {
    minItemLevel: !unique && (!item.unidentified || item.rarity === "Magic") && ilvlMatters && item.itemLevel && (ilvl === "always" || (ilvl === "bases" && base)) ? item.itemLevel : undefined,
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

/** "item": corrupted copies for a corrupted unique, uncorrupted ones for another. */
export type UniqueCorrupted = "item" | "any";
export type TotalsMode = "total" | "mods" | "both";
/** "unique": only for an unidentified unique, whose name isn't known; the others are always searched as one. */
export type SearchRarity = "any" | "normal" | "magic" | "rare" | "unique";
/**
 * The rarity searched at first: the item's own when it is Normal or Magic (a crafting base), else
 * every rarity but unique. LazyTrader 2 has no option for it (the price check's profiles and its
 * rarity chip decide); this is the rule of LazyPoe2's default ("normal-magic").
 */
export function startRarity(item: ParsedItem): SearchRarity {
  // Its modifiers are hidden: the rarity is, with the base, all that is known of it.
  if (item.unidentified) return item.rarity === "Unique" ? "unique" : itemRarity(item);
  // Only for the kinds of items that come in several rarities: a key or a coin is searched as before.
  if (!COPIED_CATEGORIES.has(item.itemClass)) return "any";
  return item.rarity === "Normal" || item.rarity === "Magic" ? itemRarity(item) : "any";
}
/** The item's own rarity. */
export const itemRarity = (item: ParsedItem): SearchRarity =>
  item.rarity === "Normal" ? "normal" : item.rarity === "Magic" ? "magic" : item.rarity === "Rare" ? "rare" : "any";

/** Only the item's base at first: as the options say, and always for an unidentified item, known by nothing else. */
export const startSameBase = (item: ParsedItem, sameBase: boolean) => sameBase || item.unidentified;
/** The options a search starts with, for an item just copied. */
export function startOptions(item: ParsedItem, options: Partial<TradeOptions> = {}): TradeOptions {
  const opts = { ...DEFAULT_TRADE_OPTIONS, ...options };
  return {
    ...opts,
    rarity: opts.rarity ?? startRarity(item),
    states: opts.states ?? startStates(item, opts.uniqueCorrupted),
    sameBase: startSameBase(item, opts.sameBase),
    minItemLevel: opts.minItemLevel ?? startItemLevel(item, opts.startTicks),
  };
}
/** The kinds whose modifiers depend on the item level. Not jewels, waystones nor tablets: all of theirs are
 *  open from item level 1 (mod data, December 2026). */
const LEVELLED = /^(?:weapon|armour|accessory|flask)\.|^sanctum\.relic$/;
/** The lowest item level searched at first: the item's own, for a base still to be crafted. Undefined: not asked. */
export function startItemLevel(item: ParsedItem, startTicks?: StartTicks): number | undefined {
  if (startTicks === "none" || !isCraftingBase(item) || !LEVELLED.test(COPIED_CATEGORIES.get(item.itemClass) ?? "")) return undefined;
  return item.itemLevel;
}

/** Said with the prices of an unidentified item (texts for t()). `sameBase`: only its base is searched. */
export function unidentifiedNotes(item: ParsedItem, sameBase: boolean): string[] {
  return [
    sameBase
      ? "This item's modifiers are hidden: these are the prices of unidentified items of the same base."
      : "This item's modifiers are hidden: these are the prices of unidentified items of the same type, whatever their base.",
    ...(item.rarity === "Unique" ? ["Several uniques can share this base: the one you get may be worth much more, or much less."] : []),
  ];
}
export const NO_UNIDENTIFIED = "No unidentified item like this one is listed with these filters. Remove a filter, or choose another listing type in Options → Price check.";

/** What was done to an item for good, each a filter of the trade site ("misc_filters"). */
export type ItemState = "corrupted" | "mirrored" | "sanctified" | "fractured_item";
export type StateChoice = "any" | "true" | "false";
export type ItemStates = Record<ItemState, StateChoice>;
export const ITEM_STATES: { id: ItemState; label: string }[] = [
  { id: "corrupted", label: "Corrupted" },
  { id: "mirrored", label: "Mirrored" },
  { id: "sanctified", label: "Sanctified" },
  { id: "fractured_item", label: "Fractured" },
];
/** The states searched at first: no item is left out, whatever the state of the copied one, except for a
 *  unique (unidentified ones too): corrupted copies and the others don't sell at the same price, so it starts
 *  on its own Corrupted state. Only `uniqueCorrupted` decides it, not the rows ticked at first nor Base only. */
export const startStates = (item: ParsedItem, uniqueCorrupted: UniqueCorrupted = "item"): ItemStates => ({
  corrupted: item.rarity !== "Unique" || item.gem || uniqueCorrupted === "any" ? "any" : item.corrupted ? "true" : "false",
  mirrored: "any", sanctified: "any", fractured_item: "any",
});
/** The states a gem can be filtered by. */
export const GEM_STATES = ITEM_STATES.filter((s) => s.id === "corrupted");
export type UniqueTicks = "rolled" | "all" | "none";
/** "stats": its tier and all it shows (item rarity, pack size…); "tier": its tier; "mods": its modifiers, by their tiers as on other items. */
export type WaystoneTicks = "stats" | "tier" | "mods";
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
  uniqueCorrupted: "item",
  waystoneTicks: "stats",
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
  Relic: "sanctum.relic",
};

/** The same categories by the item class as copied ("Boots", "Relics"), for a base the data doesn't know. */
const COPIED_CATEGORIES = new Map(Object.entries(CATEGORIES).map(([cls, category]) => [classLabel(cls), category]));

const EVERY_KIND = everyKind(CATEGORIES);
/** What the site's remarks ("(Jewel)") call an item, by its base or, for one the data doesn't know, its class. */
function kindsOf(item: ParsedItem, base: string, data: ModData): Set<string> {
  const known = data.bases[base]?.itemClass;
  return itemKinds(known ? CATEGORIES[known] : COPIED_CATEGORIES.get(item.itemClass), known ?? item.itemClass);
}

/** Shown instead of searching for an item whose base and kind are both unknown. */
export const UNKNOWN_BASE = "LazyPoe2 doesn't know this item's base type, so no search was sent.";

export type RowGroup = "weapon" | "defence" | "total" | "socket" | "implicit" | "prefix" | "suffix" | "open" | "unique" | "enchant" | "skill" | "rune" | "trial" | "map";

/** One thing the search can ask for. */
export interface TradeRow {
  /** Original copied lines, including contributions merged into this row. */
  sourceKeys?: string[];
  key: string;
  group: RowGroup;
  /** What is shown: the modifier line as copied, or a total ("Evasion Rating", "total maximum Life"). */
  label: string;
  /** Trade filter: a stat id ("explicit.stat_…", "pseudo.…"), an equipment filter ("ev", "pdps"…), a misc one ("area_level") a type one ("quality") or a waystone one ("map_iir"). */
  /** alts: the same text's other stat ids, searched with id as one ("at least one of them"). */
  target: { kind: "stat"; id: string; alts?: string[] } | { kind: "equipment"; id: string } | { kind: "misc"; id: string } | { kind: "type"; id: string } | { kind: "map"; id: string };
  /** A Fractured modifier's own stat ("fractured.stat_…", LazyTrader 2): `target` finds it fractured or not. */
  fractured?: { id: string; alts?: string[] };
  /** The item's value (negative for a "reduced" line searched as "increased"). */
  value: number;
  /** Negative as written on the item ("-13% to Cold Resistance"): searched as a minimum. */
  negative?: boolean;
  /** The tier's roll range, for a modifier from the advanced copy. */
  range?: [number, number];
  /** A unique's total, defence or DPS (LazyTrader 2): its lowest and highest value over the unique's rolls. */
  rolls?: [number, number];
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
  /** The value is a percentage, shown with its sign. */
  percent?: boolean;
  /** No value to compare ("You are Immune to Bleeding"): searched as present or not. */
  flag?: boolean;
  /** More sockets than an Artificer's Orb can give (LazyTrader 2): much of the price, searched at first. */
  extraSockets?: boolean;
  /** Exceptional quality: what this kind of item normally stops at, the value being higher. */
  usual?: number;
}

/** What the user picked on a row. */
export interface RowPick {
  checked: boolean;
  min?: number;
  max?: number;
  /** A Fractured modifier: only items with it fractured (`TradeRow.fractured`). */
  fractured?: boolean;
}
export type Picks = Record<string, RowPick>;

export interface TradeRows {
  rows: TradeRow[];
  /** Modifier lines the trade site doesn't know (left out). */
  unknown: string[];
  /** The base to search, or the copied name line when the base isn't known (`resolved` false: never searched). */
  base: string;
  resolved: boolean;
  /** Something to search by: the base or the kind of item (otherwise no search is sent). */
  searchable: boolean;
  /** Trade category of the base, when known (searching "any item of its kind"). */
  category?: string;
  unique: boolean;
  /** A Normal, Magic or Rare item's rarity, as the trade site's rarity filter names it. */
  rarity?: "normal" | "magic" | "rare";
  /** The item level decides what can roll on the base (not on jewels): worth searching by. */
  itemLevelMatters: boolean;
  /** A weapon's or an armour piece's empty rune sockets and the Iron Runes to try in them (LazyTrader 2). */
  runes?: RuneSlots;
  /** Its modifiers are hidden: nothing ticked by itself, and no total or DPS, which they would change. */
  unidentified: boolean;
  /** Normal or Magic and still to be crafted: its Exceptional quality is searched at first. */
  craftable?: boolean;
  /** Known by its tier and what it shows rather than by its modifiers. */
  waystone?: boolean;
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
  // Caster staves have the "twohand" tag only.
  return ["two_hand_weapon", "twohand", "body_armour"].some((t) => tags.includes(t)) ? 2 : 1;
}

/**
 * Runes on one copied rune line: the game shows the same stat of several runes as one line, their
 * sum. Iron Runes are told apart by it (one gives 14–20%, two 28–40%: "36% increased Physical
 * Damage" is two; on armour, "increased Armour, Evasion and Energy Shield"); any other line
 * counts as one rune.
 */
function runesOnLine(line: string, data: ModData): number {
  const iron = data.physicalRunes ?? [];
  const value = lineValue(line, data).value;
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

/** Flat local defences: "# to Armour", "# to maximum Energy Shield", "# to Armour and Evasion Rating". */
const DEFENCE_FLAT = /^# to (?:maximum )?(?:armour|evasion rating|energy shield)(?: and (?:maximum )?(?:armour|evasion rating|energy shield))*$/;
/**
 * A modifier an armour piece's defence values already show. Others only name a defence ("#% of
 * Armour also applies to Elemental Damage", Deflection from Evasion Rating…): searched themselves.
 */
const changesDefence = (english: string) => DEFENCE_INCREASE.test(english) || DEFENCE_FLAT.test(english);

/** An armour piece's own local "#% increased" to one defence (`word`), its modifiers and runes together; "reduced" counts down. */
function increasedDefence(item: ParsedItem, word: RegExp, data: ModData): number {
  let sum = 0;
  for (const line of [...item.mods.flatMap((m) => m.lines), ...item.runes]) {
    const m = DEFENCE_INCREASE.exec(englishStat(line, data));
    const value = lineValue(line, data).value;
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
const ADDS = everyWord((w) => w.adds);
/** Any other line with a hit's lowest and highest: "Allies in your Presence deal # to # added…", Thorns. */
const FROM_TO = /(?:^|\s)# to #(?:\s|$)/;
const QUALITY = everyWord((w) => w.quality);
function lineValue(line: string, data: ModData, english?: string): { value?: number; range?: [number, number] } {
  const found = englishOrder(line, [...line.matchAll(VALUE)], data, english).map((m) => {
    const afterDigit = /\d/.test(line[(m.index ?? 0) - 1] ?? "");
    return {
      v: afterDigit ? Math.abs(num(m[1])) : num(m[1]),
      lo: m[2] !== undefined ? num(m[2]) : undefined,
      hi: m[3] !== undefined ? num(m[3]) : undefined,
    };
  });
  if (!found.length) return {};
  const pick = found.length >= 2 && (ADDS.some((re) => re.test(line)) || FROM_TO.test(english ?? englishStat(line, data))) ? found.slice(0, 2) : found.slice(0, 1);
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
  if (negative) return percent >= 100 ? Math.trunc(value) : Math.floor((value * (200 - percent)) / 100);
  // Whole numbers from 10 up (83.22 DPS → 83), toward zero so the item itself still matches.
  if (percent >= 100) return Math.trunc(value);
  // Multiplied first: 57% of 100 is 57, not the 56.99… of 100 × 0.57.
  return Math.floor((value * percent) / 100);
}

const round = (n: number) => Math.round(n * 100) / 100;

// --- Rows ------------------------------------------------------------------------------------

interface StatLine {
  /** The modifier is Fractured, and the trade site has it as such. */
  fractured?: { id: string; alts?: string[] };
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

/** A line's lowest and highest roll (its value when it isn't rolled). */
function rollsOf(x: StatLine): [number, number] {
  if (!x.range) return [x.value, x.value];
  const ends = x.range.map((n) => (x.reduced ? -n : n));
  return [Math.min(...ends, x.value), Math.max(...ends, x.value)];
}
const isRolled = (x: StatLine) => rollsOf(x)[0] !== rollsOf(x)[1];
/**
 * A value made of a base and `flat` lines, raised by the "increased" ones, at one end of the rolls
 * (0 lowest, 1 highest). `now`: all its increased as it is, runes too; `each`: what 1 of a flat line
 * adds before them (quality, attacks per second).
 */
function atRolls(value: number, end: 0 | 1, flat: StatLine[], increased: StatLine[], now: number, each: number): number {
  if (100 + now <= 0) return value;
  const shift = (list: StatLine[]) => list.reduce((sum, x) => sum + rollsOf(x)[end] - x.value, 0);
  return ((value * 100) / (100 + now) + shift(flat) * each) * ((100 + now + shift(increased)) / 100);
}

/** A stat with a choice: the site has one entry for each, "<stat>|<option>" ("Grants Lesser Molten Affinity"). */
const isChoice = (id: string | undefined) => !!id?.includes("|");
/** Whether a line has a value to compare. The number of a jewel that conquers its passives is a seed: neither
 *  more nor less is better. */
const hasValue = (value: number | undefined, id: string | undefined, english: string) => value !== undefined && !(isChoice(id) && /\bconquered by\b/.test(english));
/** A tablet's "10 uses remaining", a belt's "Has 2 Charm Slots": the trade site lists the singular text only. */
const oneUse = (key: string) => key.replace(/# uses remaining$/, "# use remaining").replace(/# charm slots$/, "# charm slot");
/** The numbers the site lists as Desecrated ("stat_1604736568"). */
let desecratedStats: Set<string> | undefined;
function listedDesecrated(ids: TradeStatIds | undefined): boolean {
  if (!desecratedStats) {
    const group = tradeData.statGroups.findIndex((g) => g.id === "desecrated");
    desecratedStats = new Set((tradeData.stats as [string, string, number[]][]).filter(([, , groups]) => groups.includes(group)).map(([id]) => id));
  }
  return !!ids?.e && desecratedStats.has(`stat_${ids.e}`);
}

/** What tells apart the site's entries with one text: the item's kinds (see site-remarks.ts), and whether the modifier is Desecrated. */
interface StatPlace { kinds: ReadonlySet<string>; local: boolean; desecrated?: boolean }

/** The site's entries a stat can be, the right one first, and -1 when it is listed as its opposite. */
function siteEntries(table: Record<string, TradeStatIds>, english: string, place: StatPlace): { entries: TradeStatIds[]; sign: number } {
  const find = (key: string) => siteKeys(table, key, place.kinds, EVERY_KIND);
  let keys = find(english);
  if (!keys.length) keys = find(oneUse(english));
  let sign = 1;
  if (!keys.length) {
    // The trade site lists "#% increased X" only: a "reduced" line is a negative "increased".
    const opposite = english.replace(/\breduced\b/, "increased").replace(/\bless\b/, "more");
    if (opposite !== english) {
      keys = find(opposite);
      sign = -1;
    }
  }
  // The remark isn't always the item's: an amulet's Desecrated "Recover #% of maximum Mana on Kill" is the one
  // marked "(Jewel)", the only one listed as Desecrated (checked against the site's answers, 29 December 2026).
  if (place.desecrated && keys[0] && !listedDesecrated(table[keys[0]])) {
    const own = remarkedKeys(table, keys[0]).filter((k) => listedDesecrated(table[k]));
    if (own.length === 1) keys = [own[0]!, ...keys];
  }
  return { entries: keys.map((k) => table[k]!), sign };
}

function statId(english: string, kind: "explicit" | "implicit" | "rune", place: StatPlace, data: ModData): { id?: string; sign: number; alts?: string[] } {
  const { entries, sign } = siteEntries(data.trade ?? {}, english, place);
  // "Grants Skill: Level # X": the skill's own filter. Runes: the explicit stat, as an augment.
  const skill = entries.find((ids) => ids.s)?.s;
  if (skill) return { id: skill, sign };
  if (kind === "rune") {
    // A rune's local stat has the same number as the explicit one ("rune.stat_210067635").
    const rune = entries.map((ids) => (place.local && ids.el) || ids.e).find(Boolean);
    return { id: rune && !rune.includes(".") ? `rune.stat_${rune}` : undefined, sign };
  }
  for (const ids of entries) {
    const short = kind === "explicit" ? (place.local && ids.el) || ids.e : (place.local && ids.il) || ids.i;
    if (!short) continue;
    // The same text with other ids: any of them may be the item's, so all are searched.
    const alts = kind === "explicit" && short === ids.e && ids.ex?.length ? ids.ex.map((x) => `explicit.stat_${x}`) : undefined;
    return { id: short.includes(".") ? short : `${kind}.stat_${short}`, sign, ...(alts ? { alts } : {}) };
  }
  return { sign };
}

/** The trade site's enchantments by text (see statKey), without the passives, whole ids; `el`: its "(Local)" ones. */
let enchantStats: Record<string, TradeStatIds> | undefined;
function readEnchantStats() {
  const group = tradeData.statGroups.findIndex((g) => g.id === "enchant");
  const found: Record<string, TradeStatIds> = {};
  for (const [id, text, groups] of tradeData.stats as [string, string, number[]][]) {
    if (!groups.includes(group) || id.includes("|")) continue;
    (found[statKey(text.replace(/ \(Local\)$/, ""))] ??= {})[/ \(Local\)$/.test(text) ? "el" : "e"] = `enchant.${id}`;
  }
  return found;
}
/** The trade site's stats a Fractured modifier can be searched by. */
let fracturedStats: Set<string> | undefined;
function fracturedTarget(id: string, alts?: string[]): { id: string; alts?: string[] } | undefined {
  if (!fracturedStats) {
    const group = tradeData.statGroups.findIndex((g) => g.id === "fractured");
    fracturedStats = new Set((tradeData.stats as [string, string, number[]][]).filter(([, , groups]) => groups.includes(group)).map(([stat]) => `fractured.${stat}`));
  }
  const [first, ...rest] = [id, ...(alts ?? [])].map((x) => x.replace(/^explicit\./, "fractured.")).filter((x) => fracturedStats!.has(x));
  return first ? { id: first, ...(rest.length ? { alts: rest } : {}) } : undefined;
}
/** What a row is searched by, as picked: a Fractured modifier as fractured, unless turned off. */
export const searchedTarget = (r: TradeRow, p: RowPick | undefined): TradeRow["target"] => (r.fractured && p?.fractured ? { kind: "stat", ...r.fractured } : r.target);

/** Enchantments the trade site lists under their other number only. */
const ENCHANT_NUMBER: Record<string, string> = {
  "bow attacks fire an additional arrow": "bow attacks fire # additional arrows",
  "charms gain # charges per second": "charms gain # charge per second",
};
/** An enchantment's stat: an instilled passive (by its number in the tree), or a corruption's. */
function enchantId(line: string, english: string, place: StatPlace): { id?: string; sign: number; alts?: string[] } {
  const instilled = readInstilled(line);
  if (instilled) {
    // Two passives can have the same name: either one may be the item's.
    const [id, ...alts] = instilled.passives.map((p) => `enchant.stat_2954116742|${p.skill}`);
    return { id, sign: 1, ...(alts.length ? { alts } : {}) };
  }
  const { entries, sign } = siteEntries((enchantStats ??= readEnchantStats()), ENCHANT_NUMBER[english] ?? english, place);
  return { id: place.local ? entries[0]?.el ?? entries[0]?.e : entries[0]?.e ?? entries[0]?.el, sign };
}

/** Relic lines the trade site lists under their singular text only. */
const RELIC_SINGULAR: Record<string, string> = {
  "# additional rooms are revealed on the trial map": "an additional room is revealed on the trial map",
  "# metres to dodge roll distance": "# metre to dodge roll distance",
};

/** A relic's stat, in the trade site's own relic group. */
function relicStatId(english: string, data: ModData): { id?: string; sign: number; alts?: string[] } {
  const relics = data.tradeRelics ?? {};
  const key = RELIC_SINGULAR[english] ?? english;
  if (relics[key]) return { id: relics[key], sign: 1 };
  return { id: relics[key.replace(/\breduced\b/, "increased").replace(/\bless\b/, "more")], sign: -1 };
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
  const bare = bareLine(line);
  return knownStat(bare, data) ?? statKey(bare);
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
  const value = lineValue(line, data).value ?? 0;
  return RESISTANCES.filter((r) => ids.includes(`pseudo.pseudo_total_${r}_resistance`)).map((resistance) => ({ resistance, value }));
}

/** Local name of a granted skill, in small letters, to its English one: from the official site's lists. */
const SKILL_NAMES: Partial<Record<string, Record<string, string>>> = { fr: skillsFr.skills, es: skillsEs.skills };
/** The English stat key of a granted skill's line, for the languages with a list of names; undefined for an unknown name. */
function skillStat(line: string, item: ParsedItem, data: ModData): string | undefined {
  const skill = grantedSkill(line);
  const name = skill?.name.toLowerCase().replace(/’/g, "'").replace(/ \((?:augmented|augmenté|aumentado)\)$/, "");
  const english = name && SKILL_NAMES[item.language ?? "en"]?.[name]?.toLowerCase();
  if (!english) return undefined;
  // A few skills have a stat without a level too.
  const bare = `grants skill: ${english}`;
  return item.language === "es" && skill!.level === undefined && data.trade?.[bare] ? bare : `grants skill: level # ${english}`;
}

/** The item as rows to tick, nothing ticked yet (see `preTick`). */
export function tradeRows(item: ParsedItem, data: ModData, options: { resistances?: ResistanceSearch } = {}): TradeRows {
  // A trial key: its type, and its area level (higher, better rewards). The number of trials
  // has no filter on the trade site: it shows in the listings.
  if (isTrialKey(item)) {
    const rows: TradeRow[] = item.areaLevel
      ? [{ key: "a-area", group: "trial", label: "Area Level", target: { kind: "misc", id: "area_level" }, value: item.areaLevel }]
      : [];
    return { rows, unknown: [], base: item.baseType, resolved: true, searchable: true, unique: false, unidentified: false, itemLevelMatters: false };
  }
  // A magic item's name line wraps its base ("Swift Urn Relic of Saturating"): never searched as a
  // base. On the others, that line is the base itself, even one the data doesn't know yet.
  const known = findBaseName(item, data) ?? tradeBaseName(item.baseType, data);
  // An unidentified one has no affix name yet: its line is the base alone.
  const plain = (item.rarity !== "Magic" || item.unidentified) && (item.language === "en" || item.baseLabel) ? item.baseType.replace(item.rarity === "Normal" ? /^(?:Superior|Exceptional) / : /^Superior /, "") : "";
  const base = known ?? (plain || item.baseType);
  const resolved = !!(known || plain);
  const relic = isRelic(item, data);
  const category = CATEGORIES[data.bases[base]?.itemClass ?? ""] ?? (data.bases[base] ? undefined : COPIED_CATEGORIES.get(item.itemClass));
  const kinds = kindsOf(item, base, data);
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
    const joined = mod.lines.join(" ");
    const whole = bareLine(joined);
    const modLines = knownStat(whole, data) || siteEntries(data.trade ?? {}, statKey(whole), { kinds, local: false }).entries.length ? [joined] : mod.lines;
    modLines.forEach((line, l) => {
      // "(implicit)", "(rune)"…, and " — Unscalable Value" (a unique's fixed line): added by the game.
      const bare = bareLine(line);
      const english = knownStat(bare, data, item) ?? statKey(bare).replace(/\u2019/g, "'");
      const idOf = (key: string) => (relic ? relicStatId(key, data) : statId(key, /^allocates /.test(key) ? "explicit" : group === "implicit" ? "implicit" : "explicit", { kinds, local: localStat(key), desecrated: isDesecrated(mod) }, data));
      const { id, sign, alts: own } = idOf(english);
      // The same text for several stats, and nothing on the item to tell them apart: any of them.
      const others = relic ? [] : otherStats(bare, data, item).map(idOf).filter((x) => x.id && x.id !== id && x.sign === sign).map((x) => x.id!);
      const alts = others.length ? [...new Set([...(own ?? []), ...others])] : own;
      const { value, range } = lineValue(line, data, english);
      if (!id) unknown.push(line);
      // A Fractured one stays a row of its own: it is searched as such.
      const fractured = id && isFractured(mod) ? fracturedTarget(id, alts) : undefined;
      const same = id ? lines.find((x) => x.id === id && x.group === group && !x.fractured && !fractured) : undefined;
      if (same && value !== undefined) {
        same.sourceKeys = [...(same.sourceKeys ?? [same.key]), `m${m}l${l}`];
        same.value = round(same.value + value * sign);
        same.line += ` + ${line}`;
        same.range = same.range && range ? [same.range[0] + range[0], same.range[1] + range[1]] : undefined;
        same.tier = Math.min(same.tier ?? 99, mod.tier ?? 99);
        same.single = false;
        return;
      }
      // In English, as the data's texts are: a copy in another language is put in English first
      // (a one-value stat: its value and range in place of its #).
      const inEnglish = item.language === "en" || !range ? bare : english.split("#").length === 2 ? english.replace("#", `${value}(${range[0]}-${range[1]})`) : undefined;
      const single = range && inEnglish ? tierCount(item, data, inEnglish) === 1 : false;
      lines.push({ key: `m${m}l${l}`, line, english, group, id, alts, value: (value ?? 0) * sign, flag: !hasValue(value, id, english), range, tier: mod.tier, reduced: sign < 0, single, ...(fractured ? { fractured } : {}) });
    });
  });

  // Granted skills (their level) and socketed runes: shown with the modifiers, searched if ticked.
  // Keys: the line's place in its own list (compare-effects.ts finds the lines again with them).
  const extra = (prefix: string, group: "skill" | "rune" | "enchant", list: string[] | undefined, kind: "explicit" | "rune" | "enchant") =>
    (list ?? []).forEach((line, l) => {
      const allocated = prefix === "alloc" ? readInstilled(line)?.passives : undefined;
      const english = (allocated?.length === 1 && statKey(`Allocates ${allocated[0]!.name}`)) || (group === "skill" && skillStat(line, item, data)) || (knownStat(bareLine(line), data, item) ?? statKey(bareLine(line)).replace(/’/g, "'"));
      const { id, sign, alts } = kind === "enchant" ? enchantId(line, english, { kinds, local: localStat(english) }) : relic ? relicStatId(english, data) : statId(english, kind, { kinds, local: localStat(english) }, data);
      const { value, range } = lineValue(line, data, english);
      if (!id) return unknown.push(line);
      const more = kind === "enchant" ? { range, alts, reduced: sign < 0 } : {};
      lines.push({ key: `${prefix}${l}`, line, english, group, id, value: (value ?? 0) * sign, flag: !hasValue(value, id, english), ...more });
    });
  // Allocations use the official explicit stat with a discrete option, never an invented ID.
  extra("alloc", "skill", item.allocations, "explicit");
  extra("ench", "enchant", item.enchants, "enchant");
  extra("skill", "skill", item.grantedSkills, "explicit");
  extra("rune", "rune", item.runes, "rune");

  const rows: TradeRow[] = [];
  // A waystone's tier, then what it shows, by the name in the copy. Unidentified, it shows nothing and its base
  // is searched, which says the tier. Its Monster Level is left out: the tier gives it.
  const waystone = category === "map.waystone" && !item.unidentified;
  if (waystone) {
    const tier = /[(（]\D*(\d+)\D*[)）]\s*$/.exec(base)?.[1];
    if (tier) rows.push({ key: "p-map_tier", group: "map", label: "Waystone Tier", target: { kind: "map", id: "map_tier" }, value: Number(tier) });
    for (const line of item.properties ?? []) {
      const [, label, value, percent] = /^(.+?)\s*[:：]\s*([+-]?\d+)(%?)(?:\s|\(|$)/.exec(line.trim()) ?? [];
      const id = label && WAYSTONE_STATS.get(label);
      if (id && !rows.some((r) => r.target.id === id)) rows.push({ key: `p-${id}`, group: "map", label, target: { kind: "map", id }, value: Number(value), ...(percent ? { percent: true } : {}) });
      else if (!id && percent && !QUALITY.some((re) => re.test(line))) unknown.push(line.replace(/\s*\([^)]*\)$/, ""));
    }
  }
  const modRows: TradeRow[] = lines
    .filter((x) => x.id)
    .map((x) => ({
      key: x.key,
      sourceKeys: x.sourceKeys ?? [x.key],
      group: x.group,
      label: x.line,
      target: { kind: "stat", id: x.id!, ...(x.alts ? { alts: x.alts } : {}) },
      ...(x.fractured ? { fractured: x.fractured } : {}),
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
  // Not for an unidentified item: its hidden modifiers count in them, so the values shown aren't its own.
  const dps = isWeapon && !item.unidentified ? weaponDps(item) : undefined;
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
    // What the unique's rolls make of them (LazyTrader 2).
    if (unique && [...physical, ...elemental].some(isRolled)) {
      const increased = dmg(/^#% (?:increased|reduced) physical damage$/), added = dmg(/^adds # to # physical damage$/);
      const sum = (list: StatLine[]) => list.reduce((n, x) => n + x.value, 0);
      const perSecond = item.weapon!.attacksPerSecond;
      const ends = ([0, 1] as const).map((end) => {
        const faster = (100 + speed.reduce((n, x) => n + rollsOf(x)[end], 0)) / (100 + sum(speed));
        const p = atRolls(dps.physicalAtQ20 ?? dps.physical, end, added, increased, sum(increased), perSecond * (q20 ? 1.2 : (100 + (item.quality ?? 0)) / 100)) * faster;
        const e = atRolls(dps.elemental, end, dmg(/^adds # to # (?:fire|cold|lightning) damage$/), [], 0, perSecond) * faster;
        return { "w-pdps": p, "w-edps": e, "w-dps": p + e + dps.chaos * faster } as Record<string, number>;
      });
      for (const row of rows) {
        const low = ends[0]![row.key], high = ends[1]![row.key];
        if (low !== undefined && high !== undefined) row.rolls = [Math.floor(low * 10 + 1e-6) / 10, Math.ceil(high * 10 - 1e-6) / 10];
      }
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
  if (isArmour && item.defences && !item.unidentified) {
    const quality = item.quality ?? 0;
    const canQuality = quality < 20 && !item.corrupted && !item.mirrored && !item.sanctified;
    for (const d of DEFENCES) {
      const shown = item.defences[d.key];
      if (!shown) continue;
      const parts = lines.filter((x) => x.group !== "implicit" && x.id && d.word.test(x.english) && changesDefence(x.english));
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
      const increasedNow = increasedDefence(item, d.word, data);
      if (unique && parts.some(isRolled)) {
        const flat = parts.filter((x) => DEFENCE_FLAT.test(x.english)), increased = parts.filter((x) => DEFENCE_INCREASE.test(x.english));
        const at = (end: 0 | 1) => Math.round(atRolls(value, end, flat, increased, increasedNow, canQuality ? 1.2 : (100 + quality) / 100));
        row.rolls = [at(0), at(1)];
      }
      linkTo(row, parts);
      rows.push(row);
      runeDefences.push({ key: row.key, value, now: shown, increasedNow });
    }
  }
  // A sceptre's Spirit, its own "increased Spirit" in it: what it is bought for (LazyTrader 2).
  if (item.spirit && !item.unidentified) {
    const parts = lines.filter((x) => x.group !== "implicit" && x.id && /^#% increased spirit$/.test(x.english));
    const row: TradeRow = { key: "d-spirit", group: "defence", label: "Spirit", target: { kind: "equipment", id: "spirit" }, value: item.spirit };
    if (unique && parts.some(isRolled)) {
      const now = parts.reduce((sum, x) => sum + x.value, 0);
      const at = (end: 0 | 1) => Math.round(atRolls(item.spirit!, end, [], parts, now, 1));
      row.rolls = [at(0), at(1)];
    }
    linkTo(row, parts);
    rows.push(row);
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
    if (!x.id || relic || item.unidentified) continue;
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
  /** A unique's total over its rolls (LazyTrader 2); undefined when nothing in it is rolled. */
  const totalRolls = (t: { parts: StatLine[] }, id: string): [number, number] | undefined => {
    if (!unique || !t.parts.some(isRolled)) return undefined;
    const at = (end: 0 | 1) =>
      round(t.parts.reduce((sum, x) => sum + rollsOf(x)[end] * (pseudoTargets(x.english, false).find((p) => p.id === id)?.times ?? 1), 0));
    return [at(0), at(1)];
  };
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
    const rolled = elementIds.map((id, i) => totalRolls(each[i]!, id) ?? [each[i]!.value, each[i]!.value]);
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
    if (unique && parts.some(isRolled)) elemental.rolls = [Math.min(...rolled.map((r) => r[0]!)), Math.min(...rolled.map((r) => r[1]!))];
    linkTo(elemental, parts);
  }
  for (const [id, t] of totals) {
    const row: TradeRow = { key: `t-${id}`, group: "total", label: t.label, target: { kind: "stat", id }, value: round(t.value), floor: round(t.floor) };
    const rolls = totalRolls(t, id);
    if (rolls) row.rolls = rolls;
    linkTo(row, t.parts);
    rows.push(row);
  }
  if (elemental) rows.push(elemental);

  // (LazyTrader 2's own "Sockets" row gave way to LazyPoe2's two filters below, 0.3.50.)
  // The copy counts the sockets without saying which hold a Socket-Bound augment: only the site's
  // total counts those, so both filters are offered with the same number.
  // More of them than the base can be given (a corruption, an exceptional base): the total one is
  // searched at first, as it is the one always true of the item (LazyTrader 2).
  // Quality (LazyPoe2 0.3.61's rule): on a base still to be crafted, or above the usual maximum. A
  // finished item's ordinary quality has no row: its defences and DPS are already searched at 20%.
  const cap = /^(?:weapon|armour)\.(?!quiver)/.test(category ?? "") && item.quality && !item.qualityType ? normalQuality(item, base) : undefined;
  const craftable = isCraftingBase(item);
  if (cap !== undefined && (craftable || item.quality! > cap))
    rows.push({ key: "s-quality", group: "socket", label: "Item Quality", target: { kind: "type", id: "quality" }, value: item.quality!, ...(item.quality! > cap ? { usual: cap } : {}) });
  if (item.augmentSockets) {
    // Unknown for a base or a unique made with its own number of sockets: not judged.
    const usual = normalSockets(item, base, data);
    const extra = usual !== undefined && item.augmentSockets > usual;
    for (const [id, label] of [["total_augment_sockets", "Total Augment Sockets"], ["rune_sockets", "Augmentable Sockets"]] as const)
      rows.push({ key: `s-${id}`, group: "socket", label, target: { kind: "equipment", id }, value: item.augmentSockets, ...(extra && id === "total_augment_sockets" ? { extraSockets: true } : {}) });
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
  return {
    rows, unknown, base, resolved, searchable: resolved || !!category || !!item.gem, category, unique, unidentified: item.unidentified, waystone, craftable,
    rarity, itemLevelMatters: itemLevelMatters(item, data), runes,
  };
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
  // The runes' part of a value is the same whatever the unique's "increased" rolled.
  const moved = (r: TradeRow, value: number) => (r.rolls ? { rolls: r.rolls.map((n) => round(n + value - r.value)) as [number, number] } : {});
  const added = found.runes.added ? ` + ${found.runes.added}× Artificer's Orb` : "";
  const label = `${choice.count}× ${choice.rune.name}${added}`;
  if (found.runes.kind === "armour") {
    const more = (choice.rune.defences ?? 0) * choice.count;
    const by = new Map((found.runes.defences ?? []).map((d) => [d.key, d]));
    const rows = found.rows.map((r) => {
      const d = by.get(r.key);
      if (!d || 100 + d.increasedNow <= 0) return r;
      const value = Math.round((d.value * (100 + d.increasedNow + more)) / (100 + d.increasedNow));
      return { ...r, value, ...moved(r, value), runes: label, now: d.now };
    });
    return { ...found, rows };
  }
  const now = weaponDps(item);
  const next = physicalDpsWith(item, found.runes.increasedNow, choice.rune.increased * choice.count);
  if (!now || !next) return found;
  const atQ20 = (d: WeaponDps) => d.physicalAtQ20 ?? d.physical;
  const rows = found.rows.map((r) => {
    if (r.key === "w-pdps") return { ...r, value: round(atQ20(next)), ...moved(r, round(atQ20(next))), runes: label, now: round(now.physical) };
    if (r.key === "w-dps") return { ...r, value: round(next.total - next.physical + atQ20(next)), ...moved(r, round(next.total - next.physical + atQ20(next))), runes: label, now: round(now.total) };
    return r;
  });
  return { ...found, rows };
}

// --- Picks ------------------------------------------------------------------------------------

export type Preset = "similar" | "exact" | "base";

const isMod = (r: TradeRow) => r.group === "prefix" || r.group === "suffix";

/** The tiers ticked by "similar": T`tickTierMin` to T`tickTier`, or the item's `bestTiers` best tiers when it has none of those. */
export function tickedTiers(rows: TradeRow[], options: TradeOptions): Set<number> {
  const tiers = [...new Set(rows.filter(isMod).map((r) => r.tier).filter((t): t is number => !!t))].sort((a, b) => a - b);
  const min = Math.min(options.tickTierMin ?? 1, options.tickTier);
  const good = tiers.filter((t) => t >= min && t <= options.tickTier);
  return new Set(good.length ? good : tiers.slice(0, Math.max(0, options.bestTiers)));
}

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
  /^#% of armour also applies to elemental damage$/,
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

/** The lowest share of the item's values the price check's slider goes down to, as in the options. */
export const LOWEST_PERCENT = 50;

/** The share a preset starts with: the exact values, or the options' share. */
export const startPercent = (preset: Preset, options: Pick<TradeOptions, "minPercent">) =>
  preset === "exact" ? 100 : Math.min(100, Math.max(1, options.minPercent));

/** What a row is searched from, at this share of the item's value. */
export function boundsAt(r: TradeRow, percent: number): Pick<RowPick, "min" | "max"> {
  if (r.flag) return {};
  // Another tier is another waystone: this one alone.
  if (r.target.id === "map_tier") return { min: r.value, max: r.value };
  // An Exceptional value lowered by a share would be an ordinary one.
  const min = r.group === "socket" ? r.value : minimum(r.value, percent, r.negative);
  return min < 0 && !r.negative ? { max: min } : { min };
}

/** Whether the share changes what a row is searched from (not a small value, a waystone's tier, sockets…). */
export function followsPercent(r: TradeRow): boolean {
  const low = boundsAt(r, LOWEST_PERCENT), exact = boundsAt(r, 100);
  return low.min !== exact.min || low.max !== exact.max;
}

/** The same ticks, every value searched from this share of the item's, except on the rows set by hand. */
export function picksAt(rows: TradeRow[], picks: Picks, percent: number, byHand: ReadonlySet<string>): Picks {
  const next: Picks = { ...picks };
  for (const r of rows) if (!byHand.has(r.key)) next[r.key] = { checked: !!picks[r.key]?.checked, ...boundsAt(r, percent) };
  return next;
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
      : importantRow(r, found.rows) || (totals !== "total" && !!r.partOf?.some((k) => insteadOf(byKey.get(k)) && importantRow(byKey.get(k)!, found.rows)));
  // LazyTrader 2: with the modifiers only (a crafting base), also those of the defences and of the larger kind of
  // DPS, whatever their tier. Not through the total DPS: it would bring the smaller kind's too.
  const insteadOf = (whole?: TradeRow) =>
    whole?.group === "total" || (totals === "mods" && (whole?.group === "defence" || (whole?.group === "weapon" && whole.key !== "w-dps")));
  const totals = options.totals ?? "total";
  /** A modifier is ticked itself when it counts in nothing, or when the user wants the modifiers too. */
  // Any element: a fire, cold or lightning modifier isn't ticked itself with "both" in Similar,
  // or the search would ask for its element again.
  const anyElement = preset === "similar" && (options.resistances ?? "any") === "any";
  const elementalOnly = (r: TradeRow) => anyElement && !!r.partOf?.includes("t-pseudo.pseudo_total_elemental_resistance");
  const ownRow = (r: TradeRow) => !r.partOf?.length || (totals !== "total" && !(totals === "both" && elementalOnly(r)));
  const ticksOf = options.waystoneTicks ?? "stats";
  const byKey = new Map(found.rows.map((r) => [r.key, r]));
  /** A total, a defence or a DPS: ticked when one of its modifiers is, unless the user searches the modifiers alone. */
  const totalTicked = (r: TradeRow, partTicked: (part: TradeRow) => boolean) =>
    totals !== "mods" && !!r.parts?.some((k) => {
      const part = byKey.get(k);
      return !!part && partTicked(part);
    });
  for (const r of found.rows) {
    let checked = false;
    if (found.unidentified) {
      // Its base says what is visible on it (its implicits): up to the user.
      checked = false;
    } else if (r.group === "map") {
      // No revive left: a minimum of 0 would ask nothing.
      checked = preset !== "base" && (ticksOf === "tier" ? r.target.id === "map_tier" : ticksOf === "stats" && (r.target.id !== "map_revives" || r.value > 0));
    } else if (preset === "similar" && found.waystone && ticksOf !== "mods") {
      // They are what these values come from: up to the user.
      checked = false;
    } else if (preset !== "base" && found.unique) {
      // A unique: its name fixes the item, so the lines whose value was rolled are what tell copies apart.
      // Granted skills and runes stay unticked (runes can be swapped).
      const ticks = preset === "exact" ? "all" : (options.uniqueTicks ?? "rolled");
      // Drawn from a list ("Grants Lesser Molten Affinity"): rolled too, though it has no range.
      // Its implicits too: a unique's implicit can be rolled ("Has 1(1-2) Charm Slot").
      const line = (x: TradeRow) =>
        (x.group === "unique" || x.group === "implicit" || (x.group === "enchant" && preset === "exact")) &&
        (ticks === "all" || (ticks === "rolled" && (isChoice(x.target.id) || (!!x.range && x.range[0] !== x.range[1]))));
      // Totals, defences and DPS follow the same option as on other items.
      checked = r.parts ? totalTicked(r, line) : line(r) && ownRow(r);
    } else if (preset !== "base") {
      if (r.parts) {
        checked = important(r) || totalTicked(r, (part) => isMod(part) && wanted(part));
      } else if (isMod(r)) {
        // A Fractured one whatever its tier, even when a total counts it: it can't be changed, so a poor
        // one sets the price as well, and a total can't ask for it fractured.
        checked = !!r.fractured || (ownRow(r) && (important(r) || wanted(r)));
      } else if (r.group === "open") {
        // A Magic item is a crafting base: its free slots are much of its worth. A Rare one is
        // priced by its modifiers: asking for a free slot would leave out most items like it.
        const open = options.openSlots ?? "magic";
        checked = preset === "exact" || open === "all" || (open === "magic" && found.rarity === "magic");
      } else if (r.group === "trial") {
        checked = true;
      } else if (r.group === "skill" && isChoice(r.target.id)) {
        checked = true;
      } else if (r.group === "enchant") {
        // Added to the item after it dropped, and few share it: up to the user, unless everything is asked.
        checked = preset === "exact" && ownRow(r);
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
    // Sockets: up to the user, whatever the preset and the options tick, unless the item has more
    // than its base can be given: those are searched at first, all of them (LazyTrader 2).
    if (r.group === "socket") checked = !!r.extraSockets && options.startTicks !== "none";
    // Exceptional quality on a base: its own value, a share of it would be an ordinary one.
    if (r.target.id === "quality") {
      picks[r.key] = { checked: !!found.craftable && r.usual !== undefined && options.startTicks !== "none", min: r.value };
      continue;
    }
    if (r.extraSockets) {
      picks[r.key] = { checked, min: r.value };
      continue;
    }
    // A waystone's tier (this one alone) and what it shows.
    if (r.group === "map") {
      picks[r.key] = { checked, ...boundsAt(r, percent) };
      continue;
    }
    if (r.flag) {
      picks[r.key] = { checked, ...(r.fractured ? { fractured: true } : {}) };
      continue;
    }
    // A trial key's area level: its own or higher, never lowered by the percent.
    if (r.group === "trial") {
      picks[r.key] = { checked, min: r.value };
      continue;
    }
    // An enchantment has no tiers: its own value.
    const min = byFloor && r.group !== "enchant" && r.floor !== undefined && r.value > 0 ? minimum(r.floor, 100) : minimum(r.value, percent, r.negative);
    picks[r.key] = { ...(min < 0 && !r.negative ? { checked, max: min } : { checked, min }), ...(r.fractured ? { fractured: true } : {}) };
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
  if (r.extraSockets || r.usual !== undefined) return undefined;
  if (r.group === "implicit") return 1;
  if (r.group === "open") return 2;
  if (r.group === "socket" || r.key === "w-aps" || r.key === "w-crit") return 3;
  // A modifier: its worst tier first (T9 before T2).
  if (isMod(r)) return 7 + (r.tier ? (20 - Math.min(r.tier, 19)) / 100 : 0.2);
  return undefined;
}

/**
 * LazyTrader 2: with three ticked modifiers or more, none is left out: at least three in four of them
 * are asked for instead of all, then half (two at the fewest): half at once finds far cheaper items. Dropped one by one, equal tiers went by their place on the
 * item, and a T1 damage line counted for nothing.
 */
export const canShareCount = (r: TradeRow, p: RowPick | undefined): boolean => {
  const target = searchedTarget(r, p);
  return isMod(r) && !!p?.checked && looseningRank(r) !== undefined && !r.count && target.kind === "stat" && !target.alts;
};
/** How many of the ticked modifiers to ask for, after `tried` found too few. Undefined: nothing looser to try. */
export function atLeastOf(ticked: number, tried?: number): number | undefined {
  if (ticked < 3) return undefined;
  const half = Math.max(2, Math.ceil(ticked / 2));
  if (tried !== undefined) return tried > half ? half : undefined;
  return Math.max(half, Math.min(ticked - 1, Math.ceil(ticked * 0.75)));
}

// --- Search ------------------------------------------------------------------------------------

/** Searched among items of its own rarity at first: a Normal or Magic item (a base), not a Rare one. */
export const sameRarityAtFirst = (rarity: TradeRows["rarity"]) => rarity === "normal" || rarity === "magic";
/** Ticked totals that ask nothing more than a ticked modifier: a total made of one line, both from the same
 *  value ("total maximum Mana: 276" and "+276 to maximum Mana"). Whatever has the modifier has the total, so
 *  only the modifier is sent: the trade site refuses searches with too many filters. */
export function impliedTotals(rows: TradeRow[], picks: Picks): Set<string> {
  const implied = new Set<string>();
  for (const total of rows) {
    const pick = picks[total.key];
    if (total.group !== "total" || !pick?.checked || pick.min === undefined || pick.max !== undefined || total.parts?.length !== 1) continue;
    const part = rows.find((r) => r.key === total.parts![0]);
    const own = part && picks[part.key];
    // Counted once in it (not Strength for Life, nor "all Elemental Resistances"), and a gain.
    if (!part || part.value !== total.value || part.value <= 0 || (part.target.kind === "stat" && part.target.alts)) continue;
    if (own?.checked && own.min !== undefined && own.min >= pick.min) implied.add(total.key);
  }
  return implied;
}

/** The trade site search for the ticked rows. */
export function tradeQuery(found: TradeRows, picks: Picks, options: TradeOptions, item: ParsedItem): object {
  if(item.gem)return gemQuery(item,SALE_TYPES.some(s=>s.id===options.saleType)?options.saleType:DEFAULT_TRADE_OPTIONS.saleType,options.states?.corrupted,options.gem);
  const filters: object[] = [];
  /** A stat with a choice ("Allocates …") is asked by the site's whole id, "<stat>|<option>". With the option as
   *  the value, the site finds nothing (28 December 2026: 0 listings, against 990 for Lesser Molten Affinity). */
  const statFilter = (id: string, value: object) => ({ id, value, disabled: false });
  const either: object[] = [];
  /** The modifiers of which some are enough. */
  const some: object[] = [];
  const equipment: Record<string, { min?: number; max?: number }> = {};
  const misc: Record<string, { min?: number; max?: number }> = {};
  const byType: typeof equipment = {}, byMap: typeof equipment = {};
  const implied = impliedTotals(found.rows, picks);
  for (const r of found.rows) {
    const p = picks[r.key];
    if (!p?.checked || implied.has(r.key)) continue;
    const value: { min?: number; max?: number } = {};
    if (p.min !== undefined && Number.isFinite(p.min)) value.min = p.min;
    if (p.max !== undefined && Number.isFinite(p.max)) value.max = p.max;
    const target = searchedTarget(r, p);
    if (target.kind === "equipment") equipment[target.id] = value;
    else if (target.kind === "misc") misc[target.id] = value;
    else if (target.kind === "type") byType[target.id] = value;
    else if (target.kind === "map") byMap[target.id] = value;
    else if (r.count)
      either.push({ type: "count", value: { min: r.count.n }, filters: r.count.ids.map((id) => ({ id, value, disabled: false })) });
    else if (target.alts)
      either.push({ type: "count", value: { min: 1 }, filters: [target.id, ...target.alts].map((id) => statFilter(id, value)) });
    else if (options.atLeast?.keys.includes(r.key) && canShareCount(r, p)) some.push(statFilter(target.id, value));
    else filters.push(statFilter(target.id, value));
  }
  if (some.length) either.push({ type: "count", value: { min: Math.min(options.atLeast!.n, some.length) }, filters: some });
  const asUnique = item.unidentified && found.unique && found.resolved ? options.asUnique : undefined;
  const byCategory = !!found.category && (!found.resolved || (!found.unique && !options.sameBase));
  // The price check's rarity chip (LazyTrader 2): a Normal or Magic item among its own rarity at
  // first. An unidentified item: its own rarity unless another is asked for, uniques included.
  const sameRarity = !!found.rarity && (options.sameRarity ?? sameRarityAtFirst(found.rarity));
  const wanted = options.rarity ?? (item.unidentified ? startRarity(item) : sameRarity && found.rarity ? found.rarity : "any");
  // Currency (trial keys…) has no rarity nor corruption to search by.
  const currency = item.rarity === "Currency";
  const rarity = currency ? undefined : asUnique || (found.unique && !item.unidentified) ? "unique" : wanted !== "any" ? wanted : found.unique ? undefined : "nonunique";
  const typeFilters: Record<string, unknown> = rarity ? { rarity: { option: rarity } } : {};
  if (byCategory) typeFilters.category = { option: found.category };
  const listed = LISTED_WITHIN.some((l) => l.id === options.listedWithin) ? options.listedWithin : "";
  const status = SALE_TYPES.some((s) => s.id === options.saleType) ? options.saleType : DEFAULT_TRADE_OPTIONS.saleType;
  const states = options.states ?? startStates(item, options.uniqueCorrupted);
  const asked: [string, object][] = ITEM_STATES.filter((s) => states[s.id] !== "any").map((s) => [s.id, { option: states[s.id] }]);
  // One of the uniques it can be too: the site finds unidentified copies by name (checked on 30 December
  // 2026), and theirs is this item's price (LazyTrader 2; LazyPoe2 searches identified ones).
  if (item.unidentified) {
    asked.push(["identified", { option: asUnique && options.asIdentified ? "true" : "false" }]);
    if (!asUnique && options.minUnidentifiedTier) asked.push(["unidentified_tier", { min: options.minUnidentifiedTier }]);
  }
  // The states asked, then the rows' own (a trial key's area level, LazyTrader 2).
  const miscFilters: Record<string, object> = { ...Object.fromEntries(asked), ...misc };
  const query: Record<string, unknown> = {
    status: { option: status },
    stats: [{ type: "and", filters }, ...either],
    filters: {
      type_filters: { filters: { ...typeFilters, ...(Number.isInteger(options.minItemLevel) && options.minItemLevel! >= 1 && options.minItemLevel! <= 100 ? { ilvl: { min: options.minItemLevel } } : {}), ...byType } },
      ...(Object.keys(miscFilters).length ? { misc_filters: { filters: miscFilters } } : {}),
      ...(options.maxRequiredLevel ? { req_filters: { filters: { lvl: { max: options.maxRequiredLevel } } } } : {}),
      ...(Object.keys(equipment).length ? { equipment_filters: { filters: equipment } } : {}),
      ...(Object.keys(byMap).length ? { map_filters: { filters: byMap } } : {}),
      ...(listed ? { trade_filters: { filters: { indexed: { option: listed } } } } : {}),
    },
  };
  if (!byCategory && found.resolved) query.type = found.base;
  if (asUnique) query.name = asUnique.disc ? { option: asUnique.name, discriminator: asUnique.disc } : asUnique.name;
  // An unidentified unique's name isn't known: whatever the copy has there is never sent as one.
  if (found.unique && item.name && !item.unidentified) query.name = item.englishName ?? item.name;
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
  // An unidentified item is known by its base alone (LazyPoe2 0.3.48).
  opts.sameBase = startSameBase(item, opts.sameBase);
  return { query: tradeQuery(found, presetPicks(found, "similar", opts), opts, item), found };
}

/** Address opening a search on the official trade site, for a league ("Standard"…). */
export function tradeUrl(query: object, league: string): string {
  return `${TRADE_SITE}/${encodeURIComponent(league)}?q=${encodeURIComponent(JSON.stringify(query))}`;
}
