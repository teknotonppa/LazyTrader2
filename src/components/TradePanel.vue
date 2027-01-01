<script setup lang="ts">
// Price check in the overlay: the item as rows to tick (defences or DPS, totals, implicits,
// prefixes, suffixes), each with its lowest value, pre-ticked by tier; then one click opens the
// search on the official trade site. LazyPoe2 sends no request to the trade site itself.
import { latestSearch } from "../item/latest-search";
import { instantBuyoutFromSearch } from "../item/listing-sale-type";
import { hasListingPrice } from "../item/listing-currency-filter";
import { listingItem, type ListingItem } from "../item/listing-item";
import { listingScores, type ListingScores } from "../item/listing-score";
import { comparable } from "../item/compare-listing";
import ListingCompare from "./ListingCompare.vue";
import { gradeColourOf, hasScores, itemMarks, shownScore, verdict, type ItemRules } from "../item/item-rules";
import { tiersTooltip } from "../item/tiers-tooltip";
import { currentModTiers, type PhysicalRune } from "../item/possible-mods";
import { computed, h, nextTick, onUnmounted, ref, shallowRef, toRaw, watch } from "vue";
import { cachedSearch, rememberSearch } from "../item/search-cache";
import { answeredAt, type SearchAnswer } from "../item/trade-listing";
import SearchAge from "./SearchAge.vue";
import LoginNote from "./LoginNote.vue";
import NinjaPrice from "./NinjaPrice.vue";
import GearScore from "./GearScore.vue";
import { chooseState, chosenStates as keptStates } from "../item/item-work";
import { basesTooltip } from "../item/bases-tooltip";
import ListingSortNote from "./ListingSortNote.vue";
import { nextSort, PROPERTY_SORT_NAMES, withSort, type ListingSort } from "../item/listing-sort";
import AppIcon from "./AppIcon.vue";
import { openUrl } from "@tauri-apps/plugin-opener";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { modData } from "../mod-data";
import { t } from "../i18n";
import { isTrialKey, type ParsedItem } from "../item/parser";
import {
  DEFAULT_TRADE_OPTIONS,
  FEW,
  GEM_STATES,
  impliedTotals,
  ITEM_STATES,
  startStates,
  type ItemState,
  type ItemStates,
  type StateChoice,
  LISTED_WITHIN,
  atLeastOf,
  canShareCount,
  looseningRank,
  MAX_LOOSENING,
  profileFor,
  startFilters,
  withProfile,
  type Profile,
  presetPicks,
  sameRarityAtFirst,
  SALE_TYPES,
  tradeQuery,
  tradeRows,
  tradeUrl,
  inputStep,
  withRunes,
  type Picks,
  type Preset,
  type RowGroup,
  type RuneChoice,
  type TradeOptions,
  type TradeRow,
  UNKNOWN_BASE,
  NO_UNIDENTIFIED,
  unidentifiedNotes,
  startSameBase,
} from "../item/trade";
import { possibleUniques, uniqueIcon, UNIQUES_READ_ON, type PossibleUnique } from "../item/possible-uniques";
import { debugLog } from "../debug";
import { age, currencyIcon, currencyName, errorText, isHeavy } from "../item/listing";
import { gemWants, type GemWants } from "../item/gem-trade";
import { confidence, COUNTED, currencyValue, estimatePrice, pickUnit, priceSummary, type Confidence, type Flag } from "../item/estimate";
import { formatPrice, priceLabel, prices, PRICE_UNITS, quotedGem } from "../prices";
import { saveSettings } from "../settings";
import NumberBox from "./NumberBox.vue";
import TradeError from "./TradeError.vue";
import TravelButton from "./TravelButton.vue";
import { watchTravel } from "../travel";
import { LEAGUE_UNKNOWN } from "../league";
import { wraeclastLook } from "../theme";

const props = defineProps<{
  item: ParsedItem;
  options?: Partial<TradeOptions>;
  league: string;
  /** Units chosen for poe.ninja prices (Options → Prices); none: prices off, no estimate. */
  priceUnits?: string[];
  /** Item check rules with points: each listing gets its gear score. */
  rules?: ItemRules;
  /** The item check's rules (its tier marks), for the title bar or border colour. */
  gradeRules?: ItemRules;
  /** The gear score verdicts, for this item's own score (undefined: the score is off). */
  ownLevels?: { min: number | null; max?: number | null; label: string; color?: string; listing?: string }[];
  /** Verdicts the listings are coloured by (undefined: not coloured). */
  scoreLevels?: { min: number | null; max?: number | null; label: string; color?: string; listing?: string }[];
  /** The column beside the filters, where the prices go (none: under the filters). */
  pricesTo?: HTMLElement | null;
  /** Where the prices go isn't decided yet: they aren't shown under the filters for a moment first. */
  placing?: boolean;
}>();
/** Each listed item's score, counted once per rules and item class: by modifier, as the copied item's own. */
const listedScores = computed(() => {
  const { rules, item } = props;
  const known = new Map<ListingItem, ListingScores | undefined>();
  return (x: ListingItem) => {
    if (!known.has(x)) known.set(x, listingScores(x, item.itemClass, rules, modData));
    return known.get(x);
  };
});
const scoresOf = (l: { item?: ListingItem }) => (l.item ? listedScores.value(l.item) : undefined);
/** A listing's gear score (undefined: no points apply, or the score is off). */
const scoreOf = (l: { item?: ListingItem }) => scoresOf(l)?.total;
/** Each line's points of a listing (for the opened item). */
const linePoints = (l: { item?: ListingItem }) => scoresOf(l)?.lines ?? [];
/** No column for unidentified listings only: their hidden modifiers have no score. */
const showScores = computed(() => !!props.rules && hasScores(props.rules) && !!results.value?.listings.some((l) => !l.item?.unidentified));
/** A listing's verdict (its colour; the worst one dimmed, the best one highlighted). */
const verdictOf = (l: { item?: ListingItem }) => {
  const s = scoreOf(l);
  return s === undefined || !props.scoreLevels ? undefined : verdict(s, props.scoreLevels);
};
function scoreClass(l: { item?: ListingItem }) {
  const v = verdictOf(l);
  return v ? { high: v.listing === "highlight", dim: v.listing === "dim" } : {};
}
/** The verdict's colour on the score badge and the row. */
function scoreStyle(l: { item?: ListingItem }) {
  const v = verdictOf(l);
  return v ? { "--verdict": v.color } : {};
}
const emit = defineEmits<{ back: [];
  /** Prices, or why there are none, came: when their search began (null: the listings only changed order). */
  prices: [since: number | null]; layout: []; frame: [colours: { grade?: string; score?: string } | null] }>();

// This item's own gear score and verdict, and its colours for the title bar or border, as in the
// item view. Hidden modifiers have no score.
const ownScore = computed(() => (!props.item.unidentified && props.ownLevels && props.gradeRules ? shownScore(props.item, modData, props.gradeRules, props.ownLevels) : undefined));
const ownGrade = computed(() => (props.gradeRules ? gradeColourOf(itemMarks(props.item, modData, props.gradeRules)) : undefined));
watch(
  () => ({ grade: ownGrade.value, score: ownScore.value?.verdict?.color }),
  (colours) => emit("frame", colours),
  { immediate: true, deep: true },
);
onUnmounted(() => emit("frame", null));

/** The options as set (Options → Price check). */
const baseOpts = computed<TradeOptions>(() => ({ ...DEFAULT_TRADE_OPTIONS, ...props.options }));
/** What the search is for (Sell, Crafting base, Levelling), by the item: its options on top of the user's. */
const profile = ref<Profile>(profileFor(props.item));
const opts = computed<TradeOptions>(() => withProfile(baseOpts.value, profile.value));
// Only the option the rows use: other settings saved (a click in the options) must not make a new
// item of it, and with it a new search on the trade site.
const resistanceSearch = computed(() => baseOpts.value.resistances);
const found = computed(() => tradeRows(props.item, modData, { resistances: resistanceSearch.value }));
/** Iron Runes tried in the empty sockets of a weapon or an armour piece (none at first): shown and searched, `found` unchanged. */
const runeChoice = ref<RuneChoice | undefined>();
/** The rows as shown and searched: `found`, with the runes picked. */
const shown = computed(() => withRunes(found.value, props.item, runeChoice.value));
const sameBase = ref(startSameBase(props.item, opts.value.sameBase));
/** Only items of the item's rarity: on at first for a Normal or Magic item (a crafting base). */
const sameRarity = ref(sameRarityAtFirst(found.value.rarity));
const RARITY_LABELS = { normal: "Only Normal items", magic: "Only Magic items", rare: "Only Rare items" } as const;
/** Only items of at least this item level (what can still roll on them): at first as the profile says. */
const minItemLevel = ref(false);
const ilvlLimit = ref(props.item.itemLevel ?? 1);
function setIlvlLimit(text: string) {
  const n = Math.round(Number(text));
  if (Number.isFinite(n) && n >= 1) ilvlLimit.value = Math.min(n, 100);
  minItemLevel.value = true;
}
/** Only items needing at most this item's character level (levelling gear). */
const maxRequiredLevel = ref(false);
/** The level searched: the item's at first, changed by the user. */
const levelLimit = ref(props.item.requiredLevel ?? 1);
function setLevelLimit(text: string) {
  const n = Math.round(Number(text));
  if (Number.isFinite(n) && n >= 1) levelLimit.value = Math.min(n, 100);
  maxRequiredLevel.value = true;
}
/** Unidentified items: the lowest tier searched, the item's own at first; offered, never on by itself. */
const useTier = ref(false);
const tierLimit = ref(props.item.unidentifiedTier ?? 1);
function setTierLimit(text: string) {
  const n = Math.round(Number(text));
  if (Number.isFinite(n) && n >= 1) tierLimit.value = n;
  useTier.value = true;
}
/** An unidentified unique: what it can be, and the one whose unidentified copies are searched instead (a click only). */
const uniques = computed(() => possibleUniques(props.item, found.value));
/** Pictures that did not load (offline, moved on the CDN): the "?" instead. */
const brokenArt = ref<Record<string, boolean>>({});
const artOf = (name: string) => (brokenArt.value[name] ? undefined : uniqueIcon(name));
const asUnique = shallowRef<PossibleUnique>();
/** Corrupted, Mirrored, Sanctified, Fractured: where the search starts (a unique: on its own Corrupted state),
 *  and what the user chose since, kept as long as the item is the same (LazyTrader 2: chips). */
const firstStates = computed<ItemStates>(() => startStates(props.item, baseOpts.value.uniqueCorrupted));
const handStates = ref<Partial<ItemStates>>(keptStates(props.item));
const states = computed<ItemStates>(() => ({ ...firstStates.value, ...handStates.value }));
const setState = (id: ItemState, value: StateChoice) => { handStates.value = chooseState(props.item, { [id]: value }); };
/** Not for currency (trial keys…): the search has none of these for it. */
const stateChoices = computed(() => (props.item.rarity === "Currency" ? [] : props.item.gem ? GEM_STATES : ITEM_STATES));
/** A click: with or without, then only those, then none of those. */
function nextState(id: ItemState) {
  const now = states.value[id];
  setState(id, now === "any" ? "true" : now === "true" ? "false" : "any");
}
/** "Corrupted", or "Corrupted: Yes" once chosen. */
const stateText = (s: { id: ItemState; label: string }) => (states.value[s.id] === "any" ? t(s.label) : `${t(s.label)}: ${t(states.value[s.id] === "true" ? "Yes" : "No")}`);
/** Why Corrupted filters by itself, else what the choices do. */
const stateTitle = (id: ItemState) =>
  id !== "corrupted" || firstStates.value.corrupted === "any" || handStates.value.corrupted
    ? t("The search starts with every item, whatever its state. Corrupted, Mirrored, Sanctified and Fractured items may sell at other prices: choose Yes or No to filter them.")
    : t("Set by default, like your item. Press it to change: with or without, only those, none of those. To change this default: Options → Price check.");
/** A gem's level, quality and sockets (LazyTrader 2): its own at first, what it doesn't have unticked. */
interface GemFilter { id: "level" | "quality" | "sockets"; label: string; sign: string; on: boolean; value: number; min: number }
function gemFiltersAtFirst(): GemFilter[] {
  const gem = props.item.gem;
  if (!gem) return [];
  const own = gemWants(props.item);
  const all: GemFilter[] = [
    // This level alone: a gem's price jumps from one to the next.
    { id: "level", label: "Gem Level", sign: "=", on: own.level !== undefined, value: own.level ?? 20, min: 1 },
    { id: "quality", label: "Quality", sign: "≥", on: own.quality !== undefined, value: own.quality ?? 20, min: 0 },
    { id: "sockets", label: "Gem Sockets", sign: "≥", on: own.sockets !== undefined, value: own.sockets ?? 5, min: 0 },
  ];
  // Support gems (Lineage ones too) have only what their copy shows.
  return gem.kind === "skill" ? all : all.filter((f) => f.on);
}
const gemFilters = ref<GemFilter[]>(gemFiltersAtFirst());
const wantedOfGem = computed<GemWants>(() => Object.fromEntries(gemFilters.value.filter((f) => f.on).map((f) => [f.id, f.value])));
const gemFilterText = (f: GemFilter) => `${t(f.label)} ${f.sign} ${f.value}`;
/** A number typed ticks its filter. */
function setGemFilter(f: GemFilter, text: string) {
  const n = Number(text);
  if (text.trim() === "" || !Number.isInteger(n) || n < f.min) return;
  f.value = n;
  f.on = true;
}
/** Every filter shown (More filters), else only those in use. */
const moreFilters = ref(false);
/** Filters in use since the item came or the menu was closed: one turned off stays in place under the pointer. */
const keptFilters = ref<string[]>([]);
function toggleMoreFilters() {
  moreFilters.value = !moreFilters.value;
  keptFilters.value = [...filtersOn.value];
}
const chosenStates = () => stateChoices.value.filter((s) => states.value[s.id] !== "any");
/** Its identified copies' prices instead (the Identified prices button): worth identifying, or selling as it is? */
const asIdentified = ref(false);
/**
 * An unidentified unique whose possible uniques are known (LazyTrader 2): the price comes first, its
 * buttons under it. What can be ticked, if anything, is folded away at first.
 */
const compact = computed(() => uniques.value.length > 0);
/** The bases of the item's kind, on its name (as in the mods view). */
const baseTooltip = computed(() => basesTooltip(props.item, modData));
const unidentifiedText = computed(() => (props.item.unidentifiedTier ? t("Unidentified (Tier {tier})", { tier: props.item.unidentifiedTier }) : t("Unidentified")));
/** What the prices shown are of, and what to know about them (on hover). */
const pricesOf = computed(() => {
  const u = asUnique.value;
  if (!u) return { text: t("Unidentified items of this base"), hint: unidentifiedNotes(props.item, true).map((n) => t(n)).join(" ") };
  const text = asIdentified.value ? t("{name}, identified copies", { name: u.name }) : t("{name}, unidentified copies", { name: u.name });
  if (uniques.value.length === 1) return { text, hint: t("The only unique the trade site lists on this base ({date}). The list may be incomplete.", { date: UNIQUES_READ_ON }) };
  return { text, hint: asIdentified.value ? "" : t("Prices of unidentified copies of {name}: your item may be another unique.", { name: u.name }) };
});
const preset = ref<Preset>("similar");
const picks = ref<Picks>({});

function apply(p: Preset) {
  preset.value = p;
  // The rows as shown: with the runes picked, their DPS.
  picks.value = presetPicks(shown.value, p, { ...opts.value, sameBase: sameBase.value, sameRarity: sameRarity.value });
}
/** Picks runes (or none): the DPS or defence rows' lowest values follow, as the preset would set them. */
function chooseRunes(choice: RuneChoice | undefined) {
  runeChoice.value = choice;
  runeMins();
  // The notes ("with 2× … Rune", "now …") can wrap: the overlay fits its height again.
  nextTick(() => emit("layout"));
}
/** The rows runes change: a weapon's DPS, an armour piece's defences. */
const RUNE_ROWS = ["w-pdps", "w-dps", "d-ar", "d-ev", "d-es"];
/** The DPS or defence rows' lowest values for the runes picked (a highest value below it is dropped). */
function runeMins() {
  const fresh = presetPicks(shown.value, preset.value, { ...opts.value, sameBase: sameBase.value, sameRarity: sameRarity.value });
  for (const key of RUNE_ROWS) {
    const p = picks.value[key];
    const min = fresh[key]?.min;
    if (!p || min === undefined) continue;
    picks.value[key] = { ...p, min, max: p.max !== undefined && p.max < min ? undefined : p.max };
  }
}
/** Runes tried: the empty sockets and those an Artificer's Orb can add. */
const runeCount = computed(() => (found.value.runes ? found.value.runes.empty + found.value.runes.added : 0));
/** An Artificer's Orb's price ("0.2 ex each"), or "". */
const artificerPrice = computed(() => {
  const price = priceLabel("Artificer's Orb", props.priceUnits ?? []);
  return price ? t("{price} each", { price }) : "";
});
/** "2× Greater Iron" for "2× Greater Iron Rune + 2× Artificer's Orb": the row's note, the rest in its hover text. */
const shortRunes = (label: string) => label.split(" + ")[0].replace(/ Rune$/, "");
/** "Greater Iron" for "Greater Iron Rune". */
const shortRune = (name: string) => name.replace(/ Rune$/, "");
/** One rune's price in the chosen units ("0.4 ex each"), or "". */
function runePrice(rune: PhysicalRune): string {
  const price = priceLabel(rune.name, props.priceUnits ?? []);
  return price ? t("{price} each", { price }) : "";
}
function runeTitle(rune: PhysicalRune): string {
  const level = rune.level ? ` · ${t("Requires level")} ${rune.level}` : "";
  const effect =
    found.value.runes?.kind === "armour"
      ? t("{increased}% increased Armour, Evasion and Energy Shield each", { increased: rune.defences ?? 0 })
      : t("{increased}% increased Physical Damage each", { increased: rune.increased });
  return effect + level;
}
/** The group the rune choice goes under: the weapon's DPS or the armour's defences. */
const runeGroup = computed(() => (found.value.runes?.kind === "armour" ? "defence" : "weapon"));
/** The Levelling switch (saved in the options): off in the endgame, no "requires level" limit at first. */
const levelling = computed(() => (baseOpts.value.levelFilter ?? "levelling") !== "never");
function setLevelling(on: boolean) {
  const levelFilter = on ? "levelling" : "never";
  // This item too: its level limit as the switch says.
  const start = startFilters(props.item, withProfile({ ...baseOpts.value, levelFilter }, profile.value), found.value.itemLevelMatters);
  maxRequiredLevel.value = start.maxRequiredLevel !== undefined;
  levelLimit.value = start.maxRequiredLevel ?? props.item.requiredLevel ?? 1;
  saveSettings({ trade: { levelFilter } }).catch((e) => debugLog(`Levelling switch not saved: ${e}`));
}
/** The panel's filters and ticks at first, as the options and the profile say. */
function resetFilters() {
  moreFilters.value = false;
  keptFilters.value = [];
  handStates.value = keptStates(props.item);
  const o = opts.value;
  const start = startFilters(props.item, o, found.value.itemLevelMatters);
  sameBase.value = startSameBase(props.item, o.sameBase);
  sameRarity.value = o.sameRarity ?? sameRarityAtFirst(found.value.rarity);
  minItemLevel.value = start.minItemLevel !== undefined;
  ilvlLimit.value = props.item.itemLevel ?? 1;
  maxRequiredLevel.value = start.maxRequiredLevel !== undefined;
  levelLimit.value = start.maxRequiredLevel ?? props.item.requiredLevel ?? 1;
  gemFilters.value = gemFiltersAtFirst();
  useTier.value = false;
  tierLimit.value = props.item.unidentifiedTier ?? 1;
  asUnique.value = undefined;
  runeChoice.value = undefined;
  apply("similar");
}
// A new item: its profile, and back to the options' defaults.
watch(
  found,
  () => {
    profile.value = profileFor(props.item, found.value.itemLevelMatters);
    resetFilters();
  },
  { immediate: true },
);
// Height changes only when a row is ticked or unticked (its slider shows): not on each value typed or slid.
watch(
  () => Object.entries(picks.value).filter(([, p]) => p.checked).map(([k]) => k).join(),
  () => nextTick(() => emit("layout")),
);

/** The order of the rows, by group. */
const GROUPS: RowGroup[] = ["trial", "map", "weapon", "defence", "socket", "total", "implicit", "prefix", "suffix", "open", "unique", "skill", "rune"];
/** Shown with a modifier, in place of its group's heading. */
const KINDS: Partial<Record<RowGroup, string>> = { implicit: "implicit", prefix: "prefix", suffix: "suffix", rune: "rune" };
/** Modifiers already counted in a total or a DPS (unticked): hidden unless shown. */
const showCounted = ref(false);
/** A Fractured one always shows: no total can ask for it fractured. */
const isCounted = (r: TradeRow) => !!r.partOf?.length && !r.fractured && !picks.value[r.key]?.checked;
const countedRows = computed(() => found.value.rows.filter(isCounted).length);
/**
 * LazyTrader 2's Wraeclast theme: the same rows, ticks and search, laid out in another way ("neat" below).
 * Only the drawing may depend on it, never what is searched.
 */
const neat = wraeclastLook;
/** What the item is rather than its modifiers, in one line at the top: sockets, a sceptre's Spirit, its skill's level. */
const isProperty = (r: TradeRow) => r.group === "socket" || r.key === "d-spirit" || (r.group === "skill" && !r.flag);
const propertyRows = computed(() => (neat.value ? shown.value.rows.filter(isProperty) : []));
/** "Grants Skill: Level 19 Purity of Ice" → "Purity of Ice": its level is in the box. */
const propertyName = (r: TradeRow) => rowName(r).replace(/^Grants Skill: Level \d+ /i, "");
const GROUP_TITLES: Partial<Record<RowGroup, string>> = { implicit: "Implicit", prefix: "Prefixes", suffix: "Suffixes" };
/** The socketed augments: folded away at first, how many of them are searched always said. */
const augmentsOpen = ref(false);
const isFolded = (id: RowGroup) => neat.value && id === "rune" && !augmentsOpen.value;
const searchedIn = (rows: TradeRow[]) => rows.filter((r) => picks.value[r.key]?.checked).length;
/** The rows in groups; sockets are a chip at the top. */
const groups = computed(() =>
  GROUPS.filter((g) => g !== "socket")
    .map((id) => ({ id, rows: shown.value.rows.filter((r) => r.group === id && (showCounted.value || !isCounted(r)) && !(neat.value && isProperty(r))) }))
    .filter((g) => g.rows.length),
);
const socketRows = computed(() => found.value.rows.filter((r) => r.group === "socket"));
/** The filters that limit the search now (the chips, by id). */
const filtersOn = computed(() => [
  ...(sameBase.value ? ["base"] : []),
  ...(sameRarity.value ? ["rarity"] : []),
  ...(minItemLevel.value ? ["itemLevel"] : []),
  ...(maxRequiredLevel.value ? ["requiredLevel"] : []),
  ...chosenStates().map((s) => s.id),
  ...socketRows.value.filter((r) => picks.value[r.key]?.checked).map((r) => r.key),
]);
/** An unidentified item has little else to choose: all of its filters. */
const allFilters = computed(() => moreFilters.value || !!props.item.unidentified || !!props.item.gem);
const showsFilter = (id: string) => allFilters.value || filtersOn.value.includes(id) || keptFilters.value.includes(id);
watch(
  filtersOn,
  (on) => {
    const added = on.filter((id) => !keptFilters.value.includes(id));
    if (added.length) keptFilters.value = [...keptFilters.value, ...added];
  },
  { immediate: true },
);
/** No modifier or stat ticked (sockets aside): the base alone is searched. */
const statsIgnored = computed(() => {
  const stats = found.value.rows.filter((r) => r.group !== "socket");
  return stats.length > 0 && stats.every((r) => !picks.value[r.key]?.checked);
});
/** The filters folded away (the Collapse button), the results in view; open again for a new item. */
const collapsed = ref(false);
watch([collapsed, showCounted, moreFilters, keptFilters, augmentsOpen], () => nextTick(() => emit("layout")));

/** A row's name, translated, with its numbers ("Elemental Resistance × 2, each"). */
const rowName = (r: TradeRow) => t(r.label, r.labelVars);
const labelOf = (r: TradeRow) => {
  const row = found.value.rows.find((x) => x.key === r.key);
  return row ? rowName(row) : r.key;
};
/** "counted in Evasion Rating", for a modifier searched through a total or a defence. */
const countedIn = (r: TradeRow) =>
  r.partOf?.length ? t("Counted in {totals}", { totals: r.partOf.map((k) => labelOf({ key: k } as TradeRow)).join(", ") }) : "";
/** Every tier of each of the item's modifiers (as in the item view), for the rows' hover text. */
const modTiers = computed(() => currentModTiers(props.item, modData));
/** A row's hover text: a Total DPS by kind; for a modifier, what it's counted in, then every tier of its family. */
function rowTitle(r: TradeRow): string {
  if (r.detail?.length) return dpsDetail(r);
  if (r.group === "open") return t("Only items with at least this many empty slots: a free slot can still be crafted, a full item can't.");
  if (r.group === "trial") return t("Only keys of this area level or higher. The number of trials can't be searched on the trade site: it is shown with each listing.");
  const m = /^m(\d+)l/.exec(r.key);
  const index = m ? Number(m[1]) : -1;
  const tiers = index >= 0 ? tiersTooltip(props.item, modTiers.value[index], props.item.mods[index]?.tier) : "";
  return [countedIn(r), tiers].filter(Boolean).join("\n\n");
}

/** The Total DPS by kind: "383 phys + 161 fire" (the physical DPS as shown, runes and quality counted). */
function dpsDetail(r: TradeRow): string {
  const pdps = shown.value.rows.find((x) => x.key === "w-pdps");
  const parts = [...(pdps ? [{ label: "phys", value: pdps.value }] : []), ...(r.detail ?? [])];
  return parts.map((p) => `${Math.round(p.value)} ${t(p.label)}`).join(" + ");
}
/** A total or a defence shows its value; a modifier line already has it. */
const isComputed = (r: TradeRow) => r.group === "trial" || r.group === "weapon" || r.group === "defence" || r.group === "total" || r.group === "open" || r.group === "socket" || r.group === "map";
const shownValue = (r: TradeRow) => (r.percent ? `${r.value}%` : Number.isInteger(r.value) ? r.value : r.value.toFixed(1));

/** A Fractured modifier: only items with it fractured, or fractured or not. Ticks the row. */
function toggleFractured(r: TradeRow) {
  const p = picks.value[r.key];
  picks.value[r.key] = { ...p, checked: true, fractured: p?.checked ? !p.fractured : true };
}

/** Slider bounds: the tier's roll range, what the unique can roll (a total, a defence, a DPS), or half the value up to the value. */
function bounds(r: TradeRow): [number, number] | null {
  // Open slots and sockets: a few at most, typed in the boxes. A negative roll with its range
  // ("-13(-15--10)%"): a slider too; a "reduced" line: none.
  if (r.flag || r.group === "open" || r.group === "socket" || r.group === "trial" || (r.value <= 0 && !(r.negative && r.range))) return null;
  const min = picks.value[r.key]?.min ?? r.value;
  const range = r.range ?? r.rolls;
  if (range) return [Math.min(range[0], r.value, min), Math.max(range[1], r.value)];
  return [Math.min(Math.floor(r.value / 2), min), Math.ceil(r.value)];
}
const step = inputStep;

function toggle(r: TradeRow) {
  const p = picks.value[r.key];
  picks.value[r.key] = { ...p, checked: !p.checked };
}
/** The lowest or highest value searched (empty: no bound). Typing one ticks the row. */
function setBound(r: TradeRow, bound: "min" | "max", raw: string) {
  const n = raw.trim() === "" ? undefined : Number(raw.replace(",", "."));
  picks.value[r.key] = { ...picks.value[r.key], [bound]: Number.isFinite(n) ? n : undefined, checked: true };
}

/** How far the slider's handle is, for the coloured part of its bar ("40%"). */
function fill(r: TradeRow): string {
  const b = bounds(r);
  if (!b || b[1] === b[0]) return "100%";
  const v = picks.value[r.key]?.min ?? r.value;
  return `${Math.min(100, Math.max(0, ((v - b[0]) / (b[1] - b[0])) * 100))}%`;
}

/** Ticks or unticks every row at once, values kept. */
function tickAll(on: boolean) {
  const next: Picks = {};
  for (const r of found.value.rows) next[r.key] = { ...picks.value[r.key], checked: on };
  picks.value = next;
}

/** Ticked totals the search leaves to their modifier. */
const implied = computed(() => impliedTotals(shown.value.rows, picks.value));
/** A Lineage Support Gem: poe.ninja follows its price at the game's Currency Exchange. */
const quoted = computed(() => (props.priceUnits?.length ? quotedGem(props.item, props.league) : undefined));
const checkedCount = computed(() => found.value.rows.filter((r) => picks.value[r.key]?.checked).length);
const saleLabel = computed(() => t(SALE_TYPES.find((s) => s.id === opts.value.saleType)?.label ?? ""));
/** "Up to a week ago", when the options limit the listings' age. */
const listedLabel = computed(() => (opts.value.listedWithin ? t(LISTED_WITHIN.find((l) => l.id === opts.value.listedWithin)?.label ?? "") : ""));

const currentQuery = () =>
  tradeQuery(
    shown.value,
    picks.value,
    {
      ...opts.value,
      sameBase: sameBase.value,
      sameRarity: sameRarity.value,
      minItemLevel: minItemLevel.value && props.item.itemLevel ? ilvlLimit.value : undefined,
      maxRequiredLevel: maxRequiredLevel.value ? levelLimit.value : undefined,
      minUnidentifiedTier: useTier.value ? tierLimit.value : undefined,
      asUnique: asUnique.value,
      asIdentified: asIdentified.value,
      atLeast: atLeast.value,
      states: states.value,
      gem: props.item.gem ? wantedOfGem.value : undefined,
    },
    props.item,
  );

/** The loosening: some of these modifiers are enough, instead of all. Kept until Undo or another item. */
const atLeast = ref<{ n: number; keys: string[] }>();

/** Prices, or why there are none. */
const priced = computed(() => !!priceError.value || (!!results.value && !waiting.value));
/** The unidentified uniques' own view (LazyTrader 2): its filters are folded away, its prices stay under them. */
const stacked = compact;
defineExpose({ search, priced, stacked });
let searchedAt: number | null = null;
const arrived = () => nextTick(() => (priced.value ? emit("prices", searchedAt) : emit("layout")));
/** An item whose base and kind are unknown, or no league yet: says so, and no search is sent. */
function refused(): boolean {
  if (found.value.searchable && props.league) return false;
  priceError.value = t(found.value.searchable ? LEAGUE_UNKNOWN : UNKNOWN_BASE);
  searchedAt = performance.now();
  arrived();
  return true;
}
/** Opens the search on the trade site, in the browser. */
async function search() {
  if (refused()) return;
  const query = currentQuery();
  debugLog(`price check search in ${props.league}: ${JSON.stringify(query)}`);
  await openUrl(tradeUrl(query, props.league));
}

// Prices: the same search, sent from the app (the trade site's public API), cheapest first.
interface Listing {
  id: string;
  amount: number;
  currency: string;
  seller: string;
  /** Full account name ("Name#1234"), for the trade site's seller filter. */
  account: string;
  /** Instant Buyout (the trade site's "Travel to Hideout"). */
  instant?: boolean;
  hideoutToken?: string;
  indexed: string;
  ilvl?: number;
  corrupted?: boolean;
  /** The seller is in the game now, when the trade site says so. */
  online?: boolean;
  /** The listed item, from the same fetch answer. */
  item?: ListingItem;
  /** The user's own listing (their account in the options): shown, never counted. */
  own?: boolean;
}
type SearchResults = {
  id: string;
  total: number;
  ids: string[];
  fetched: number;
  listings: Listing[];
  query: string;
  /** What the search asked for, as it was sent ("any Body Armour · # to maximum Life ≥ 80"…). */
  compared: string[];
  /** When the trade site answered. */
  at: number;
  /** The same search made a moment ago, shown again without asking the trade site. */
  reused: boolean;
  /** Fetched listings with no usable price, left out. */
  unpriced?: number;
  /** Their order (null: by price, cheapest first). */
  sort: ListingSort;
};
const results = ref<SearchResults | null>(null);
// Travel to hideout turned on (Options → Price check): Instant Buyout prices get the house button.
watchTravel();
/** "Name#1234" or "Name": the user's own account, whose listings are left out. */
const own = computed(() => opts.value.account?.trim().toLowerCase() ?? "");
const isOwn = (account: string) => {
  if (!own.value) return false;
  const a = account.toLowerCase();
  return own.value.includes("#") ? a === own.value : a.replace(/#\d+$/, "") === own.value;
};
/** The listings whose item is shown under their row. */
const opened = ref<Record<string, boolean>>({});
function toggleItem(l: Listing) {
  opened.value[l.id] = !opened.value[l.id];
  nextTick(() => emit("layout"));
}
const loading = ref(false);
const priceError = ref("");
/** What the running search waits for: the search itself, or its listings. */
const phase = ref<"search" | "fetch">("search");
/** The trade site has taken over `SLOW_MS` for the running request. */
const slow = ref(false);
const SLOW_MS = 3000;
/** LazyTrader 2: the app pauses a few seconds before the next request (trade.rs), the site isn't slow. */
const pausing = ref(false);
let unlistenPause: (() => void) | undefined;
let gone = false;
listen<boolean>("trade-pause", (e) => { pausing.value = e.payload; }).then((stop) => { if (gone) stop(); else unlistenPause = stop; }).catch(() => {});
onUnmounted(() => { gone = true; unlistenPause?.(); });
/** What the running search is doing. */
const doing = computed(() => t(pausing.value ? "Short pause, so that the trade site doesn't block searches…" : slow.value ? "The trade site is answering slowly…" : phase.value === "fetch" ? "Fetching listings…" : "Searching…"));
/** A request to the trade site, with `slow` set while it takes long. */
async function timed<T>(request: Promise<T>): Promise<T> {
  slow.value = false;
  const timer = setTimeout(() => (slow.value = true), SLOW_MS);
  try {
    return await request;
  } finally {
    clearTimeout(timer);
    slow.value = false;
  }
}
/** Something to tick on an unidentified unique (its implicits, its tier, a level). */
const canTick = computed(() => found.value.rows.length > 0 || !!props.item.requiredLevel || (!!props.item.unidentifiedTier && !asUnique.value));
/** The ticks changed since the prices were searched. */
const stale = computed(() => !!results.value && results.value.query !== JSON.stringify(withSort(currentQuery(), results.value.sort)));
const busy = computed(() => loading.value || loosening.value);
/** A search without anything to show yet: one line says so, instead of a half-filled result. */
const waiting = computed(() => busy.value && !priceError.value && !results.value?.listings.length);
/**
 * The height of the prices when a search was asked for, kept until its answer is there: the overlay
 * doesn't shrink and grow again under the cursor. 0: nothing kept.
 */
const held = ref(0);
const pricesBox = ref<HTMLElement>();
/** The same for the lines above the listings: the buttons under them stay in place. */
const summaryBox = ref<HTMLElement>();
/** The listings folded away were asked for. */
const listOpen = ref(false);
const heldSummary = ref(0);
const holdHeight = () => {
  held.value = pricesBox.value?.offsetHeight || 0;
  heldSummary.value = summaryBox.value?.offsetHeight || 0;
};


async function fetchMore() {
  const r = results.value;
  if (!r) return;
  const next = r.ids.slice(r.fetched, r.fetched + 10);
  if (!next.length) return;
  loading.value = true;
  phase.value = "fetch";
  try {
    const raw = await timed(invoke<any[]>("trade_fetch", { searchId: r.id, ids: next, instant: !!instantBuyoutFromSearch(r.query) }));
    // Another item's search started meanwhile: this reply is no longer wanted.
    if (results.value !== r) return;
    r.fetched += next.length;
    const priced = raw.filter((x) => x && hasListingPrice(x));
    r.unpriced = (r.unpriced ?? 0) + raw.filter((x) => x && !hasListingPrice(x)).length;
    const instant = instantBuyoutFromSearch(r.query);
    r.listings.push(...priced.map((x) => toListing(x, instant)));
  } catch (e) {
    if (results.value === r) priceError.value = errorText(e);
  } finally {
    if (results.value === r) loading.value = false;
    arrived();
  }
}

/** A listing as the trade site's fetch gives it; `instant`: the search was for Instant Buyout only. */
function toListing(x: any, instant?: boolean): Listing {
  return {
    id: x.id,
    own: isOwn(x.listing?.account?.name ?? "") || undefined,
    amount: x.listing?.price?.amount ?? 0,
    currency: x.listing?.price?.currency ?? "",
    seller: (x.listing?.account?.name ?? "").replace(/#\d+$/, ""),
    account: x.listing?.account?.name ?? "",
    // From the search's sale type: a listing's whisper doesn't say it (tekijän 0.3.28).
    instant,
    // Only with the user's login: the ticket the trade site's Travel to Hideout button sends.
    hideoutToken: x.listing?.hideout_token,
    indexed: x.listing?.indexed ?? "",
    ilvl: x.item?.ilvl,
    corrupted: x.item?.corrupted,
    online: x.listing?.account?.online === undefined ? undefined : !!x.listing.account.online,
    item: listingItem(x.item),
  };
}

/**
 * A unique's listings whatever its rolls (LazyTrader 2): its cheapest copies, the floor its rolls
 * add to. By name with the options' sale type and age; none when the item's own search was already
 * by name alone. Only from its button: each item's own search already takes from the trade site's limits.
 */
const anyRoll = ref<{ total: number; listings: Listing[] } | null>(null);
/** Bumped by each new item: an any-roll search still running for the one before is dropped. */
let anyRollRun = 0;
const anyRollBusy = ref(false);
const anyRollError = ref("");
/** Its search, or undefined when there is nothing more to learn from it. */
const anyRollQuery = computed(() => {
  // Unidentified: its own search is by base alone already, and its name isn't known.
  if (!found.value.unique || props.item.unidentified || !results.value) return;
  const options = { ...opts.value, sameBase: sameBase.value, sameRarity: sameRarity.value, minItemLevel: undefined, maxRequiredLevel: undefined, states: states.value };
  const query = tradeQuery(shown.value, presetPicks(shown.value, "base", options), options, props.item);
  return JSON.stringify(withSort(query, results.value.sort)) === results.value.query ? undefined : query;
});
async function searchAnyRoll() {
  const query = anyRollQuery.value;
  if (!query || anyRollBusy.value || busy.value) return;
  const run = anyRollRun;
  anyRollError.value = "";
  const key = JSON.stringify([props.league, "any-roll", query]);
  const hit = cachedSearch<Listing>(key);
  if (hit) {
    anyRoll.value = { total: hit.total, listings: hit.listings };
    nextTick(() => emit("layout"));
    return;
  }
  anyRollBusy.value = true;
  try {
    const r = await invoke<{ id: string; total: number; result: string[] }>("trade_search", { league: props.league, query, fresh: false });
    if (run !== anyRollRun) return;
    const ids = (r.result ?? []).slice(0, 10);
    const instantOnly = !!instantBuyoutFromSearch(JSON.stringify(query));
    const raw = ids.length ? await invoke<any[]>("trade_fetch", { searchId: r.id, ids, instant: instantOnly }) : [];
    if (run !== anyRollRun) return;
    const instant = instantBuyoutFromSearch(JSON.stringify(query));
    const listings = raw.filter((x) => x && hasListingPrice(x)).map((x) => toListing(x, instant));
    anyRoll.value = { total: r.total, listings };
    rememberSearch(key, { id: r.id, total: r.total, ids: r.result ?? [], listings, fetched: ids.length });
    nextTick(() => emit("layout"));
  } catch (e) {
    debugLog(`any roll search: ${e}`);
    if (run === anyRollRun) anyRollError.value = errorText(e);
  } finally {
    if (run === anyRollRun) anyRollBusy.value = false;
    nextTick(() => emit("layout"));
  }
}
/** The any-roll listings' estimate, by poe.ninja's values like the main one. */
const anyRollEstimate = computed(() => {
  const s = prices.snapshot;
  if (!anyRoll.value || !s || s.league !== props.league) return undefined;
  return estimatePrice(anyRoll.value.listings, s);
});

/** The search loosened by itself (first search of an item): what it did without, and how to undo it. */
const loosened = ref<{ dropped: string[]; some?: { n: number; of: number; names: string }; restore: () => void } | null>(null);
/** The same in a few words, then in full. */
const loosenedShort = computed(() => {
  const l = loosened.value;
  if (!l) return "";
  return [
    ...(l.dropped.length ? [t(l.dropped.length === 1 ? "Searched without 1 filter" : "Searched without {n} filters", { n: l.dropped.length })] : []),
    ...(l.some ? [t("Searched: at least {n} of {total} modifiers", { n: l.some.n, total: l.some.of })] : []),
  ].join(" · ");
});
const loosenedText = computed(() => {
  const l = loosened.value;
  if (!l) return "";
  return [
    ...(l.dropped.length ? [t("Few results: searched again without {filters}.", { filters: l.dropped.join(", ") })] : []),
    ...(l.some ? [t("Few results: searched again for at least {n} of these {total} modifiers: {names}.", { n: l.some.n, total: l.some.of, names: l.some.names })] : []),
  ].join(" ");
});
/** Running the first search and its loosening: no other search meanwhile. */
const loosening = ref(false);
/** Bumped by each new item: a loosening still running for the one before stops. */
let searchRun = 0;

/** The panel's filters and ticks as they are now, and a function putting them back. */
function saveFilters(): () => void {
  const saved = {
    picks: JSON.parse(JSON.stringify(picks.value)) as Picks,
    sameBase: sameBase.value,
    sameRarity: sameRarity.value,
    minItemLevel: minItemLevel.value,
    maxRequiredLevel: maxRequiredLevel.value,
  };
  return () => {
    atLeast.value = undefined;
    picks.value = saved.picks;
    sameBase.value = saved.sameBase;
    sameRarity.value = saved.sameRarity;
    minItemLevel.value = saved.minItemLevel;
    maxRequiredLevel.value = saved.maxRequiredLevel;
  };
}

/**
 * Searches the ticked rows. `auto` (an item's first search): when it finds under FEW items, it
 * searches again without the least telling filter (or for some of its modifiers, `atLeastOf`), up to
 * MAX_LOOSENING times; the listings are fetched for the last search only.
 */
async function searchPrices(auto = false) {
  // The user's own search waits for the running one; a new item's (auto) replaces it.
  if (!auto && (loading.value || loosening.value)) return;
  if (refused()) return;
  if (!auto) holdHeight();
  loosened.value = null;
  if (auto) atLeast.value = undefined;
  else keepAtLeast();
  const run = ++searchRun;
  const canLoosen = auto && (opts.value.autoLoosen ?? true) && !found.value.unique && !props.item.gem;
  if (!canLoosen) return runSearch(() => true, auto);
  loosening.value = true;
  try {
    const restore = saveFilters();
    const more = (total: number, step: number) => step < MAX_LOOSENING && total < FEW && !!nextLoosening();
    await runSearch((total) => !more(total, 0), true);
    const dropped: string[] = [];
    let some: { n: number; of: number; names: string } | undefined;
    let step = 0;
    while (run === searchRun && results.value && !priceError.value && more(results.value.total, step)) {
      const next = nextLoosening()!;
      next.drop();
      if (next.key === SOME) some = { n: atLeast.value!.n, of: atLeast.value!.keys.length, names: next.label };
      else dropped.push(next.label);
      step++;
      await runSearch((total) => !more(total, step), true);
    }
    if (run === searchRun && step) loosened.value = { dropped, some, restore };
  } finally {
    if (run === searchRun) {
      loosening.value = false;
      arrived();
    }
  }
}

/**
 * A changed value searched by hand: some of the modifiers are still enough, and it is still said, or
 * the changed search would find nothing again. Undo then wants all, and keeps the changes.
 */
function keepAtLeast() {
  const kept = atLeast.value;
  if (!kept) return;
  const rows = shown.value.rows.filter((r) => kept.keys.includes(r.key) && canShareCount(r, picks.value[r.key]));
  atLeast.value = rows.length > kept.n ? { n: kept.n, keys: rows.map((r) => r.key) } : undefined;
  if (atLeast.value)
    loosened.value = {
      dropped: [],
      some: { n: kept.n, of: rows.length, names: rows.map((r) => r.label).join(", ") },
      restore: () => (atLeast.value = undefined),
    };
}

/** The Refresh button: the search shown, sent to the trade site again. What it was loosened by stays said. */
function refreshPrices() {
  if (stale.value || loading.value || loosening.value || refused()) return;
  holdHeight();
  runSearch(() => true);
}

/**
 * A line of an opened listing clicked: highest first, lowest first, then by price again (`key` null:
 * by price at once). The first listing of a new order is opened, to click its line again.
 */
function sortListings(key: string | null) {
  const r = results.value;
  if (!r || busy.value || refused()) return;
  holdHeight();
  runSearch(() => true, true, key === null ? null : nextSort(r.sort, key), key !== null);
}

/** The unidentified item's own prices, kept while a possible unique's are shown: going back sends nothing. */
let ownResults: SearchResults | null = null;
/** The prices of one of the possible uniques, or of the item as copied again. The others' never stay under its name. */
function showUnique(u?: PossibleUnique) {
  if (loading.value || loosening.value || u === asUnique.value || refused()) return;
  if (!asUnique.value) ownResults = results.value;
  if (u || !ownResults) holdHeight();
  asUnique.value = u;
  asIdentified.value = false;
  results.value = null;
  priceError.value = "";
  opened.value = {};
  if (!u && ownResults) {
    results.value = ownResults;
    searchedAt = performance.now();
    arrived();
  } else runSearch(() => true, true);
}

/** The chosen unique's identified copies, or its unidentified ones again. */
function toggleIdentified() {
  if (busy.value || !asUnique.value || refused()) return;
  holdHeight();
  asIdentified.value = !asIdentified.value;
  results.value = null;
  priceError.value = "";
  opened.value = {};
  runSearch(() => true, true);
}

/** Back to the filters before the loosening, searched again (as the user ticked them: not loosened). */
function undoLoosening() {
  const l = loosened.value;
  if (!l || loading.value || loosening.value) return;
  l.restore();
  // The filters were saved before any rune was picked: the DPS values follow the runes again.
  if (runeChoice.value) runeMins();
  loosened.value = null;
  atLeast.value = undefined;
  searchPrices();
}

/** Counts the searches: a newer one (another item) makes the replies of older ones obsolete. */
const latest = latestSearch();

/**
 * One search, then its listings when `fetchIf` says so for the number of results. `reusable`: an
 * item's first search, shown from the same search made less than a minute ago if there is one
 * (the user's own Search prices always asks the trade site). `sort`: the order asked for, that of the
 * listings shown at first; `openFirst`: its first listing is opened.
 */
async function runSearch(fetchIf: (total: number) => boolean, reusable = false, sort: ListingSort = results.value?.sort ?? null, openFirst = false) {
  const before = results.value;
  // Only another order: the view stays on the line clicked.
  searchedAt = sort === (before?.sort ?? null) ? performance.now() : null;
  const query = withSort(currentQuery(), sort);
  // As the search is sent: the ticks may change while it runs.
  const compared = comparedWith();
  // The listings chosen in the options: 10 a request.
  const wanted = opts.value.listings === 20 ? 20 : 10;
  // The same search less than a minute ago (the same item checked again): at once, no request.
  const key = JSON.stringify([props.league, wanted, query]);
  const hit = reusable ? cachedSearch<Listing>(key) : undefined;
  const reuse = hit && (hit.listings.length > 0 || hit.total === 0 || !fetchIf(hit.total)) ? hit : undefined;
  await latest(
    async () => {
      if (reuse) return { id: reuse.id, total: reuse.total, result: reuse.ids } as SearchAnswer;
      phase.value = "search";
      // The user's own Search prices asks the trade site again; the app keeps the same search 2 minutes otherwise.
      return timed(invoke<SearchAnswer>("trade_search", { league: props.league, query, fresh: !reusable }));
    },
    async (r) => {
    results.value = { id: r.id, total: r.total, ids: r.result ?? [], fetched: 0, listings: [], query: JSON.stringify(query), compared, sort, ...(reuse ? { at: reuse.at, reused: true } : answeredAt(r)) };
    // The reactive copy, the one results.value gives back: compared below.
    const res = results.value;
    if (reuse) {
      res.listings.push(...reuse.listings);
      res.fetched = reuse.fetched;
      return;
    }
    if (fetchIf(r.total)) {
      // Your own listings are left out: one more request when they took room (3 at most).
      const others = () => res.listings.filter((l) => !l.own).length;
      for (let i = 0; i < 3 && results.value === res && others() < wanted && res.fetched < res.ids.length && !priceError.value; i++) {
        await fetchMore();
      }
      // The others chosen in the options, and the user's own among them.
      let n = 0;
      res.listings = res.listings.filter((l) => l.own || ++n <= wanted);
    }
    if (results.value === res && !priceError.value)
      rememberSearch(key, { id: res.id, total: res.total, ids: [...res.ids], listings: toRaw(res.listings).map((l) => toRaw(l)), fetched: res.fetched }, res.at);
    },
    { loading: (value) => { loading.value = value; }, error: (error) => { priceError.value = error ? errorText(error) : ""; } },
  );
  const first = openFirst && results.value !== before ? shownListings.value[0]?.l.id : undefined;
  if (first) opened.value = { [first]: true };
  held.value = 0;
  arrived();
}
// Each new item: its prices searched once, right away (two requests).
onUnmounted(() => { latest.invalidate(); results.value = null; });
/** From scratch: no result, the first search (loosened if it finds too few). */
function searchAnew() {
  // The only one it can be: chosen already.
  asUnique.value = uniques.value.length === 1 ? uniques.value[0] : undefined;
  asIdentified.value = false;
  ownResults = null;
  results.value = null;
  loosened.value = null;
  atLeast.value = undefined;
  anyRoll.value = null;
  held.value = 0;
  searchRun++;
  anyRollRun++;
  anyRollBusy.value = false;
  anyRollError.value = "";
  loosening.value = false;
  collapsed.value = compact.value;
  listOpen.value = false;
  searchPrices(true);
}
watch([found, () => props.league], searchAnew, { immediate: true });

// Estimate: the listings in one currency (poe.ninja's values for the same league), misleading ones left out.
const estimate = computed(() => {
  const r = results.value;
  const s = prices.snapshot;
  if (!r || !s || !props.priceUnits?.length || s.league !== props.league) return undefined;
  return estimatePrice(r.listings, s);
});
/** The chosen units poe.ninja has a value for, in the league's primary currency. */
const priceUnits = computed(() => {
  const s = prices.snapshot;
  return PRICE_UNITS.filter((u) => props.priceUnits?.includes(u.id) && s?.units[u.id]).map((u) => ({ id: u.id, value: s!.units[u.id]! }));
});
/** The unit every listing is also shown in, to compare them: the estimate's. */
const listingUnit = computed(() => (estimate.value ? pickUnit(estimate.value.value, priceUnits.value) : undefined));
/**
 * A listing's value in the primary currency, when it is listed in another currency than
 * `listingUnit` (in that one, its own price says it). By poe.ninja's rates, as the estimate: the
 * trade site orders listings by its own, so one further down can be cheaper.
 */
function listingValue(l: { amount: number; currency: string }): number | undefined {
  const s = prices.snapshot;
  const rate = s && listingUnit.value && l.currency !== listingUnit.value.id ? currencyValue(l.currency, s) : undefined;
  return rate === undefined ? undefined : l.amount * rate;
}
/**
 * The listings cheapest first by poe.ninja's rates, as the estimate counts them (the trade site
 * orders them by its own), with their index in the results; those without a known value last.
 */
const sortedListings = computed(() => {
  const r = results.value;
  if (!r) return [];
  // Sorted by a modifier: the trade site's own order.
  if (r.sort) return r.listings.map((l, i) => ({ l, i }));
  const s = prices.snapshot;
  const value = (l: { amount: number; currency: string }) => {
    const rate = estimate.value && s ? currencyValue(l.currency, s) : undefined;
    return rate === undefined ? Infinity : l.amount * rate;
  };
  return r.listings.map((l, i) => ({ l, i, v: value(l) })).sort((a, b) => a.v - b.v || a.i - b.i);
});
/**
 * One row a seller: his cheapest listing (the one the estimate counts), his others folded into it
 * ("×3", their prices on hover).
 */
const shownListings = computed(() => {
  const rows: { l: Listing; i: number; more: Listing[] }[] = [];
  const bySeller = new Map<string, (typeof rows)[number]>();
  for (const { l, i } of sortedListings.value) {
    // Sorted by a modifier: every listing in its place.
    const seller = results.value?.sort ? "" : l.account.toLowerCase();
    const row = seller ? bySeller.get(seller) : undefined;
    if (row) {
      row.more.push(l);
      continue;
    }
    const fresh = { l, i, more: [] as Listing[] };
    rows.push(fresh);
    if (seller) bySeller.set(seller, fresh);
  }
  return rows;
});
/** Wraeclast: the loaded listings cheapest or newest first. Only their order: nothing is searched again. */
const order = ref<"price" | "new">("price");
const orderedListings = computed(() =>
  !neat.value || order.value === "price" || results.value?.sort
    ? shownListings.value
    : [...shownListings.value].sort((a, b) => (Date.parse(b.l.indexed) || 0) - (Date.parse(a.l.indexed) || 0)),
);
/** Wraeclast: what the loaded listings ask. Sorted by a modifier they aren't the cheapest: nothing to sum up. */
const summary = computed(() => {
  const r = results.value;
  const s = prices.snapshot;
  return neat.value && r && !r.sort && s && estimate.value ? priceSummary(r.listings, s, estimate.value.flags) : undefined;
});
/** Every listing counted asks the same: said once. */
const onePrice = computed(() => !!summary.value && Math.max(summary.value.average, summary.value.median) <= summary.value.low * 1.005);
/** Wraeclast: under the user's "not worth listing" limit, the listings wait behind a button (`listOpen`). */
const listFoldable = computed(() => neat.value && notWorth.value && !results.value?.sort && orderedListings.value.length > 0);
const listFolded = computed(() => listFoldable.value && !listOpen.value);
/** What the other look writes over the listings, for the hover text of the one line that replaces it. */
const summaryDetails = computed(() => {
  const r = results.value, e = estimate.value;
  if (!summary.value || !r || !e) return "";
  const money = (value: number) => {
    const unit = pickUnit(value, priceUnits.value);
    return unit ? `${formatPrice(value / unit.value)} ${PRICE_UNITS.find((u) => u.id === unit.id)!.short}` : "?";
  };
  const top = e.used >= COUNTED
    ? `${t("Top {n}:", { n: COUNTED })} ${money(e.high)} ${t("or less")} · ${t("cheapest")} ${money(e.low)}`
    : `${t("Only {n} listings:", { n: e.used })} ${t("cheapest")} ${money(e.low)}`;
  return [
    oldestCounted.value ? `${top} · ${t("oldest {age}", { age: oldestCounted.value })}` : top,
    t("{n} of {total} loaded", { n: r.fetched, total: r.total.toLocaleString() }),
    ...(rates.value ? [["1 Divine", ...rates.value.map((x) => `${x.amount} ${currencyName(x.id)}`)].join(" = ")] : []),
    ...(trustTitle.value ? ["", trustTitle.value] : []),
  ].join("\n");
});
/** Why a listing isn't counted in the estimate; not said when they aren't by price (no estimate shown). */
const flagOf = (i: number) => (results.value?.sort ? undefined : estimate.value?.flags[i]);
/** The order a line of an opened listing has put the listings in, if it is the one. */
const sortedBy = (key: string | undefined) => (key && results.value?.sort?.key === key ? results.value.sort.dir : undefined);
function sortTitle(key: string): string {
  const dir = sortedBy(key);
  const next = dir === "desc" ? t("Highest first. Click: lowest first.") : dir === "asc" ? t("Lowest first. Click: back to price order.") : t("Click: highest first.");
  return `${next} ${t("Each click searches the trade site again, unless the same order was answered in the last 2 minutes.")}`;
}
/** The value the site sorts by, when it isn't the one written on the line (20% quality, DPS). */
const sortedValue = (l: Listing, key: string | undefined) => (key && sortedBy(key) ? l.item?.sortValues?.[key] : undefined);
/** "Listed 3 times by this seller: 9 Chaos, 10 Chaos, 1 Divine". */
const moreTitle = (row: { l: Listing; more: Listing[] }) =>
  t("Listed {n} times by this seller: {prices}", {
    n: row.more.length + 1,
    prices: [row.l, ...row.more].map((x) => `${x.amount} ${currencyName(x.currency)}`).join(", "),
  });
/** "12 [Exalted Orb icon]", "1.5 [Divine Orb icon]": a value of the league's primary currency in the chosen unit that suits it (or the one given). */
function Money({ value, unit: id }: { value: number; unit?: string }) {
  const unit = priceUnits.value.find((u) => u.id === id) ?? pickUnit(value, priceUnits.value);
  if (!unit) return null;
  const def = PRICE_UNITS.find((u) => u.id === unit.id)!;
  const icon = currencyIcon(unit.id);
  return h("span", { class: "money", title: def.name }, [
    formatPrice(value / unit.value),
    icon ? h("img", { src: icon, alt: def.short }) : ` ${def.short}`,
  ]);
}
/** How long the longest listed of the listings counted has been for sale ("2 d"). */
/**
 * poe.ninja's rates of the league (1 Divine = 20.2 Chaos = 145 Exalted), as the "≈" values count
 * them: to see at a glance whether 10 Chaos is more than 1 Divine.
 */
const rates = computed(() => {
  const s = prices.snapshot;
  const div = s?.league === props.league ? s.units.divine : undefined;
  if (!s || !div) return undefined;
  const others = (["chaos", "exalted"] as const).filter((id) => s.units[id]).map((id) => ({ id, amount: formatPrice(div / s.units[id]!) }));
  return others.length ? others : undefined;
});
/** A currency's icon, or its name when there is none. */
function CurrencyMark({ id }: { id: string }) {
  const icon = currencyIcon(id);
  return icon ? h("img", { src: icon, alt: currencyName(id), title: currencyName(id) }) : ` ${currencyName(id)}`;
}
/** "fresh" under an hour, "old" over two days: an old cheap listing is probably not selling at its price. */
function ageClass(iso: string): string | undefined {
  const mins = (Date.now() - Date.parse(iso)) / 60000;
  if (!Number.isFinite(mins)) return undefined;
  return mins < 60 ? "fresh" : mins > 48 * 60 ? "old" : undefined;
}
function ageTitle(iso: string): string | undefined {
  const c = ageClass(iso);
  if (c === "fresh") return t("Listed under an hour ago");
  if (c === "old") return t("Listed over two days ago: probably not selling at this price");
  return undefined;
}
/**
 * The user's cheapest own listing among the shown rows, and how many other sellers are cheaper
 * (by poe.ninja's values, as the rows are ordered). Shown only when it was among those fetched.
 */
const ownRank = computed(() => {
  const rows = shownListings.value;
  const at = rows.findIndex((r) => r.l.own);
  if (at < 0) return undefined;
  return { listing: rows[at]!.l, cheaper: rows.slice(0, at).filter((r) => !r.l.own).length };
});
const oldestCounted = computed(() => {
  const r = results.value;
  const times = (estimate.value?.counted ?? []).map((i) => Date.parse(r?.listings[i]?.indexed ?? "")).filter(Number.isFinite);
  return times.length ? age(new Date(Math.min(...times)).toISOString()) : "";
});
/** How far the estimate can be trusted, with why. */
const trust = computed(() => {
  if (!estimate.value || !results.value) return undefined;
  const c = confidence(estimate.value, results.value.total);
  // Items with only some of the modifiers: many, and close in price, but not items like this one.
  return atLeast.value ? { ...c, level: "poor" as const } : c;
});
const TRUST_LABELS: Record<Confidence, string> = { good: "reliable", fair: "fairly reliable", poor: "rough estimate" };
const trustTitle = computed(() =>
  trust.value && estimate.value && results.value
    ? t("{total} results, {used} listings counted, the dearest {spread}× the cheapest. Reliable: 20 results or more, 5 listings counted, within 1.5×. Rough: under 5 results, under 3 listings or 3× apart.", {
        total: results.value.total.toLocaleString(),
        used: estimate.value.used,
        spread: Number.isFinite(trust.value.spread) ? trust.value.spread.toFixed(1) : "?",
      })
    : "",
);

/**
 * What the search asks for, in short: the items searched (base or kind, rarity, levels) and each
 * ticked row with its bounds, a modifier as the trade site writes it ("# to maximum Life ≥ 80").
 */
function comparedWith(): string[] {
  const f = found.value;
  const out: string[] = [];
  if (asUnique.value) out.push(asUnique.value.name);
  else if (f.unique) out.push(props.item.unidentified ? f.base : (props.item.name ?? f.base));
  else if (sameBase.value || !f.category) out.push(f.base);
  else out.push(t("any {kind}", { kind: props.item.itemClassLabel ?? props.item.itemClass }));
  // An unidentified item is always searched among unidentified ones of its rarity.
  if (props.item.unidentified) {
    if (!asIdentified.value) out.push(t("Unidentified"));
    if (!asUnique.value) out.push(t(props.item.rarity));
  } else if (sameRarity.value && f.rarity) out.push(t(props.item.rarity));
  if (minItemLevel.value && props.item.itemLevel) out.push(t("Item level {n} or more", { n: ilvlLimit.value }));
  if (maxRequiredLevel.value) out.push(t("Requires level {n} or less", { n: levelLimit.value }));
  out.push(...gemFilters.value.filter((f) => f.on).map(gemFilterText));
  out.push(...chosenStates().map(stateText));
  if (atLeast.value) out.push(t("at least {n} of {total} modifiers", { n: atLeast.value.n, total: atLeast.value.keys.length }));
  for (const r of f.rows) {
    const p = picks.value[r.key];
    if (!p?.checked) continue;
    const name = isComputed(r) ? rowName(r) : r.label.replace(/[+-]?\d+(?:[.,]\d+)?(?:\([^)]*\))?/g, "#");
    const bounds = r.flag ? "" : `${p.min !== undefined ? ` ≥ ${p.min}` : ""}${p.max !== undefined ? ` ≤ ${p.max}` : ""}`;
    out.push(name + bounds);
  }
  return out;
}

/** The estimate is under the user's "not worth listing" limit (Exalted Orbs). */
const notWorth = computed(() => {
  const limit = opts.value.minWorth ?? 0;
  const ex = prices.snapshot?.units.exalted;
  // An unidentified unique may be a dear one: what its unidentified copies sell for doesn't say.
  if (props.item.unidentified && found.value.unique) return false;
  return !!estimate.value && limit > 0 && !!ex && estimate.value.value / ex < limit;
});

/**
 * No result: what the search could do without, each one click (one search). The panel's own
 * filters first, then the ticked rows, in the panel's order.
 */
interface Filter {
  key: string;
  label: string;
  drop: () => void;
  /** Loosening order (lower first); undefined: never dropped by itself. */
  rank?: number;
}
/** Every filter in use: the panel's own first, then the ticked rows, in the panel's order. */
function activeFilters(): Filter[] {
  const out: Filter[] = [];
  if (sameRarity.value && found.value.rarity && !props.item.unidentified)
    out.push({ key: "rarity", label: t(RARITY_LABELS[found.value.rarity]), drop: () => (sameRarity.value = false), rank: 6 });
  if (minItemLevel.value && props.item.itemLevel)
    out.push({ key: "ilvl", label: t("Item level {n} or more", { n: ilvlLimit.value }), drop: () => (minItemLevel.value = false), rank: 4 });
  // An unidentified item is known by its base alone: never dropped by itself. A unique is always searched on its base.
  if (sameBase.value && found.value.category && !found.value.unique)
    out.push({ key: "base", label: t("Only {base}", { base: found.value.base }), drop: () => (sameBase.value = false), rank: props.item.unidentified ? undefined : 5 });
  for (const f of gemFilters.value) if (f.on) out.push({ key: `gem-${f.id}`, label: gemFilterText(f), drop: () => (f.on = false) });
  if (useTier.value && props.item.unidentifiedTier && !asUnique.value)
    out.push({ key: "tier", label: `${t("Unidentified tier minimum")} ${tierLimit.value}`, drop: () => (useTier.value = false) });
  // Levelling gear: the first one dropped when the search finds too few (LazyTrader 2).
  if (maxRequiredLevel.value)
    out.push({ key: "level", label: t("Requires level {n} or less", { n: levelLimit.value }), drop: () => (maxRequiredLevel.value = false), rank: 0 });
  // Chosen by hand: offered, never dropped by itself.
  for (const s of chosenStates()) out.push({ key: `state-${s.id}`, label: stateText(s), drop: () => setState(s.id, "any") });
  for (const row of shown.value.rows) {
    if (!picks.value[row.key]?.checked) continue;
    const label = isComputed(row) ? `${rowName(row)}: ${shownValue(row)}` : row.label;
    out.push({ key: row.key, label, drop: () => toggle(row), rank: looseningRank(row) });
  }
  return out;
}
/** Wraeclast: how many filters the search has, by kind. */
const filterCount = computed(() => {
  const keys = activeFilters().map((f) => f.key);
  const row = new Map(shown.value.rows.map((r) => [r.key, r]));
  const properties = keys.filter((k) => k === "ilvl" || (row.has(k) && isProperty(row.get(k)!))).length;
  const modifiers = keys.filter((k) => row.has(k)).length - keys.filter((k) => row.has(k) && isProperty(row.get(k)!)).length;
  return { all: keys.length, modifiers, properties, others: keys.length - modifiers - properties };
});
/** Wraeclast: the panel's own filters in use, said beside "More filters" while it is folded. */
const filtersInUse = computed(() => {
  const rows = new Set(shown.value.rows.map((r) => r.key));
  return activeFilters().filter((f) => f.key !== "ilvl" && !rows.has(f.key)).map((f) => f.label).join(" · ");
});
/** The filter the loosening drops next: the least telling one. */
function nextLoosening(): Filter | undefined {
  const left = activeFilters()
    .filter((f) => f.rank !== undefined)
    .sort((a, b) => a.rank! - b.rank!);
  const rows = shown.value.rows.filter((r) => canShareCount(r, picks.value[r.key]));
  const n = atLeastOf(rows.length, atLeast.value?.n);
  if (!n || !rows.some((r) => r.key === left[0]?.key)) return left.find((f) => !atLeast.value?.keys.includes(f.key));
  return { key: SOME, label: rows.map((r) => r.label).join(", "), drop: () => (atLeast.value = { n, keys: rows.map((r) => r.key) }) };
}
/** Not a filter left out: some of the modifiers instead of all. */
const SOME = "some-modifiers";
/** No result: every filter in use, to search again without one (one click, one search). */
const loosen = computed(() => {
  const r = results.value;
  if (!r || r.total > 0 || stale.value || loading.value || loosening.value) return [];
  return activeFilters();
});
function searchWithout(x: { drop: () => void }) {
  x.drop();
  searchPrices();
}

const FLAG_TITLES: Record<Flag, string> = {
  seller: "The same seller again: counted once in the estimate",
  cheap: "Far cheaper than the others and not Instant Buyout: often not a real offer, left out of the estimate",
};

/** The search on the trade site (to see the item, or use its Travel to Hideout button). */

/**
 * One listing on the trade site: the trade site can't open a single listing, so the search is
 * opened limited to its seller (their item first, with its Travel to Hideout or whisper button).
 */
/** A trial key's listing (LazyTrader 2): its number of trials, and its area level when not the item's own. */
function trialNote(l: Listing): string {
  if (!isTrialKey(props.item)) return "";
  const prop = (re: RegExp) => Number(l.item?.properties.map((p) => re.exec(p)?.[1]).find(Boolean) ?? 0);
  const trials = prop(/^Number of Trials: (\d+)/);
  const area = prop(/^Area Level: (\d+)/);
  return [trials ? t("{n} trials", { n: trials }) : "", area && area !== props.item.areaLevel ? t("lvl {n}", { n: area }) : ""].filter(Boolean).join(" · ");
}

function openListing(l: Listing) {
  const query = currentQuery() as { query: { filters?: Record<string, any> } };
  const filters = (query.query.filters ??= {});
  filters.trade_filters = { filters: { ...filters.trade_filters?.filters, account: { input: l.account } } };
  openUrl(tradeUrl(query, props.league));
}

</script>

<template>
  <section class="trade" :class="{ neat }">
    <header class="head item-head">
      <h2 :class="{ hint: baseTooltip }" :title="baseTooltip || undefined">{{ item.name ?? item.baseLabel ?? item.baseType }}</h2>
      <p class="meta">{{ t("Price check") }} · {{ league }} · {{ saleLabel }}<template v-if="listedLabel"> · {{ listedLabel }}</template><template v-if="compact"> · {{ unidentifiedText }}</template></p>
    </header>
    <!-- Whatever the trade site answers: from the prices already loaded. -->
    <NinjaPrice v-if="quoted" :name="quoted" :units="props.priceUnits" :league="league" @layout="emit('layout')" />
    <GearScore v-if="ownScore" class="own-score" :score="ownScore" />

    <!-- One of these: the picture pressed gives its price. A single one is chosen already. -->
    <section v-if="uniques.length > 1" class="uniques">
      <h3 :title="t('The uniques the trade site lists on this base ({date}). LazyPoe2 can\'t tell which one it is, nor how likely each one is, and the list may be incomplete.', { date: UNIQUES_READ_ON })">{{ t("Uniques it can be") }} ({{ uniques.length }})</h3>
      <p class="look">{{ t("Press the picture that matches your item, for its own price.") }}</p>
      <ul>
        <li v-for="u in uniques" :key="u.name + u.disc">
          <button
            type="button" class="tile" :class="{ active: u === asUnique }" :aria-pressed="u === asUnique" :disabled="busy"
            :title="u === asUnique ? t('Back to all unidentified') : t('Searches the trade site for unidentified copies of {name}. It counts towards the site\'s limit.', { name: u.name })"
            @click="showUnique(u === asUnique ? undefined : u)"
          >
            <span class="art" :title="artOf(u.name) ? undefined : t('No picture of this unique')">
              <img v-if="artOf(u.name)" :src="artOf(u.name)" :alt="u.name" @error="brokenArt[u.name] = true" />
              <template v-else>?</template>
            </span>
            <span class="unique-name">{{ u.name }}<small v-if="u.disc" :title="t('An old version, marked legacy by the trade site')"> ({{ t("legacy") }})</small></span>
          </button>
        </li>
      </ul>
    </section>
    <div v-if="item.unidentified && !compact" class="hidden-mods">
      <b>{{ unidentifiedText }}</b>
      <p v-for="note in unidentifiedNotes(item, sameBase || found.unique || !found.category)" :key="note">{{ t(note) }}</p>
    </div>

    <template v-if="!collapsed">
    <!-- Nothing to tick from hidden modifiers, nor on a gem. -->
    <div v-if="!item.unidentified && !item.gem" class="presets">
      <button :class="{ active: preset === 'similar' }" :title="t('The good tiers, values a bit lowered (Options → Price check)')" @click="apply('similar')">
        {{ t("Similar") }}
      </button>
      <button :class="{ active: preset === 'exact' }" :title="t('Every modifier, at its exact value')" @click="apply('exact')">{{ t("Exact") }}</button>
      <button :class="{ active: preset === 'base' }" :title="t('Nothing ticked: the base alone')" @click="apply('base')">{{ t("Base only") }}</button>
      <button
        v-if="!neat" class="more-filters" :class="{ active: moreFilters }" :aria-expanded="moreFilters"
        :title="t('Base, rarity, item level, required level, sockets, corrupted and others. Those in use always show.')"
        @click="toggleMoreFilters"
      >{{ moreFilters ? t("Fewer filters") : t("More filters") }} {{ moreFilters ? "▴" : "▾" }}</button>
    </div>
    <div v-if="neat && (propertyRows.length || (item.itemLevel && !found.unique && found.itemLevelMatters))" class="properties">
      <div
        v-if="item.itemLevel && !found.unique && found.itemLevelMatters" class="property" :class="{ on: minItemLevel }"
        :title="t('Only items of this item level or more: the item level decides which tiers can still roll, so a base is priced by it.')"
      >
        <label><input v-model="minItemLevel" type="checkbox" /> <span>{{ t("Item level") }}</span></label>
        <NumberBox class="level" :min="1" :max="100" :value="ilvlLimit" @change="setIlvlLimit" @enter="searchPrices()" />
      </div>
      <div v-for="r in propertyRows" :key="r.key" class="property" :class="{ on: picks[r.key]?.checked }" :title="rowTitle(r) || rowName(r)">
        <label><input type="checkbox" :checked="picks[r.key]?.checked" @change="toggle(r)" /> <span>{{ propertyName(r) }}</span></label>
        <NumberBox class="level" :min="0" :step="step(r)" :value="picks[r.key]?.min" :from="r.value" :title="t('Lowest value searched')" @change="(v) => setBound(r, 'min', v)" @enter="searchPrices()" />
      </div>
    </div>
    <button v-if="neat && !item.unidentified && !item.gem" class="fold-line more-filters" :aria-expanded="moreFilters" :title="t('Base, rarity, item level, required level, sockets, corrupted and others. Those in use always show.')" @click="toggleMoreFilters">
      <span>{{ moreFilters ? "▾" : "▸" }} {{ t("More filters") }}</span><span v-if="!moreFilters" class="in-use">{{ filtersInUse }}</span>
    </button>
    <div v-if="moreFilters" class="presets all-or-none">
      <button @click="tickAll(true)">{{ t("Tick all") }}</button>
      <button @click="tickAll(false)">{{ t("Untick all") }}</button>
    </div>
    <div v-if="!neat || allFilters" class="chips own-filters">
      <label v-if="!found.unique && found.category && showsFilter('base')" class="chip" :class="{ on: sameBase }">
        <input v-model="sameBase" type="checkbox" />
        {{ t("Only {base}", { base: found.base }) }}
      </label>
      <label
        v-if="found.rarity && !item.unidentified && showsFilter('rarity')"
        class="chip"
        :class="{ on: sameRarity }"
        :title="t('A Normal or Magic item is a crafting base: items of another rarity with the same modifiers are priced differently.')"
      >
        <input v-model="sameRarity" type="checkbox" />
        {{ t(RARITY_LABELS[found.rarity]) }}
      </label>
      <label
        v-if="item.itemLevel && !found.unique && found.itemLevelMatters && !neat && showsFilter('itemLevel')"
        class="chip"
        :class="{ on: minItemLevel }"
        :title="t('Only items of this item level or more: the item level decides which tiers can still roll, so a base is priced by it.')"
      >
        <input v-model="minItemLevel" type="checkbox" />
        {{ t("Item level") }} ≥
        <NumberBox class="level" :min="1" :max="100" :value="ilvlLimit" @change="setIlvlLimit" @enter="searchPrices()" />
      </label>
      <label
        v-if="item.requiredLevel && !item.gem && allFilters"
        class="chip"
        :class="{ on: levelling }"
        :title="t('Levelling: items needing under level 65 get a level limit at first. Turn it off in the endgame; it stays as you leave it.')"
      >
        <input type="checkbox" :checked="levelling" @change="setLevelling(($event.target as HTMLInputElement).checked)" />
        {{ t("Levelling") }}
      </label>
      <label v-if="item.requiredLevel && !item.gem && showsFilter('requiredLevel')" class="chip" :class="{ on: maxRequiredLevel }" :title="t('Only items your character can use at the same level: for levelling gear.')">
        <input v-model="maxRequiredLevel" type="checkbox" />
        {{ t("Requires level") }} ≤
        <NumberBox class="level" :min="1" :max="100" :value="levelLimit" @change="setLevelLimit" @enter="searchPrices()" />
      </label>
      <label v-if="item.unidentifiedTier && !asUnique" class="chip" :class="{ on: useTier }" :title="t('Unidentified items show a tier: only those of this tier or higher.')">
        <input v-model="useTier" type="checkbox" />
        {{ t("Unidentified tier minimum") }}
        <NumberBox class="level" :min="1" :value="tierLimit" @change="setTierLimit" @enter="searchPrices()" />
      </label>
      <label v-for="f in gemFilters" :key="f.id" class="chip" :class="{ on: f.on }">
        <input v-model="f.on" type="checkbox" />
        {{ t(f.label) }} {{ f.sign }}
        <NumberBox class="level" :min="f.min" :value="f.value" @change="(v) => setGemFilter(f, v)" @enter="searchPrices()" />
      </label>
      <button
        v-for="s in stateChoices.filter((c) => showsFilter(c.id))" :key="s.id" type="button" class="chip state" :class="{ on: states[s.id] !== 'any', without: states[s.id] === 'false' }"
        :title="stateTitle(s.id)"
        @click="nextState(s.id)"
      >{{ stateText(s) }}</button>
      <span v-if="statsIgnored" class="chip ignored" :title="t('No modifier or stat is ticked: the search is for the base alone.')">{{ t("Stats ignored") }}</span>
      <label v-for="r in neat ? [] : socketRows.filter((s) => showsFilter(s.key))" :key="r.key" class="chip" :class="{ on: picks[r.key]?.checked }">
        <input type="checkbox" :checked="picks[r.key]?.checked" @change="toggle(r)" />
        {{ rowName(r) }} ≥
        <NumberBox class="level" :min="0" :value="picks[r.key]?.min" :from="r.value" @change="(v) => setBound(r, 'min', v)" @enter="searchPrices()" />
      </label>
    </div>

    <div v-for="g in groups" :key="g.id" class="group">
      <h3 v-if="neat && GROUP_TITLES[g.id]" class="group-title">{{ t(GROUP_TITLES[g.id]!) }}</h3>
      <button v-if="neat && g.id === 'rune'" class="fold-line augments" :aria-expanded="augmentsOpen" @click="augmentsOpen = !augmentsOpen">
        <span>{{ augmentsOpen ? "▾" : "▸" }} {{ t("Augments") }}</span><span class="in-use">{{ t("{n} of {total} searched", { n: searchedIn(g.rows), total: g.rows.length }) }}</span>
      </button>
      <div
        v-for="r in isFolded(g.id) ? [] : g.rows"
        :key="r.key"
        class="row"
        :class="{ on: picks[r.key]?.checked, covered: isCounted(r) }"
        :title="rowTitle(r)"
      >
        <label class="line">
          <input type="checkbox" :checked="picks[r.key]?.checked" @change="toggle(r)" />
          <span class="text">
            <template v-if="isComputed(r)">{{ rowName(r) }}: <strong>{{ shownValue(r) }}</strong><span v-if="r.rolls" class="now" :title="t('The lowest and highest this unique can roll')">({{ r.rolls[0] }}–{{ r.rolls[1] }})</span></template>
            <template v-else>{{ r.label }}</template>
            <span
              v-if="r.note === 'Q20'"
              class="note q20"
              :title="t('Searched at 20% quality, as the trade site counts it. The item has less quality: {now} now.', { now: Math.round((r.now ?? 0) * 10) / 10 })"
            >{{ t("Q 20%") }}</span>
            <span
              v-if="r.runes"
              class="note runes"
              :title="t('Searched with {runes} in the empty sockets. The item as it is: {now}.', { runes: r.runes, now: Math.round((r.now ?? 0) * 10) / 10 })"
            >+{{ shortRunes(r.runes) }}</span>
            <span v-if="KINDS[r.group] && !neat" class="kind">{{ t(KINDS[r.group]!) }}</span>
            <button
              v-if="r.fractured" type="button" class="fractured" :class="{ on: picks[r.key]?.checked && picks[r.key]?.fractured }" :aria-pressed="!!(picks[r.key]?.checked && picks[r.key]?.fractured)"
              :title="picks[r.key]?.checked && !picks[r.key]?.fractured ? t('Searched fractured or not. Click: only items with this modifier fractured.') : t('Fractured: ticked, only items with this very modifier fractured are searched. Click to change it.')"
              @click.prevent.stop="toggleFractured(r)"
            >◈ {{ t("Fractured") }}</button>
          </span>
          <span v-if="r.tier" class="tier" :class="{ best: r.tier === 1 }">T{{ r.tier }}</span>
          <span v-if="!r.flag" class="pair">
            <NumberBox
              class="min"
              :step="step(r)"
              :value="picks[r.key]?.min"
              :from="r.value"
              :title="t('Lowest value searched')"
              @change="(v) => setBound(r, 'min', v)"
              @enter="searchPrices()"
            />
            <NumberBox
              class="min"
              :step="step(r)"
              :value="picks[r.key]?.max"
              :from="picks[r.key]?.min ?? r.value"
              :placeholder="t('max')"
              :title="t('Highest value searched')"
              @change="(v) => setBound(r, 'max', v)"
              @enter="searchPrices()"
            />
          </span>
        </label>
        <input
          v-if="picks[r.key]?.checked && bounds(r)"
          class="slider"
          type="range"
          :min="bounds(r)![0]"
          :max="bounds(r)![1]"
          :step="step(r)"
          :value="picks[r.key]?.min"
          :style="{ '--fill': fill(r) }"
          @input="setBound(r, 'min', ($event.target as HTMLInputElement).value)"
        />
        <p v-if="isCounted(r)" class="counted">{{ countedIn(r) }}</p>
        <p v-if="r.target.id === 'map_revives' && r.value === 0" class="counted">{{ t("Not ticked at first: a minimum of 0 leaves nothing out. For waystones without revives only, type 0 in the second box.") }}</p>
        <p v-if="implied.has(r.key)" class="counted">{{ t("Already asked by its modifier, ticked below: sent only once.") }}</p>
      </div>
      <div
        v-if="found.runes && g.id === runeGroup"
        class="chips runes"
        :title="found.runes.kind === 'armour' ? t('Try runes in the empty sockets: the defences and the search count them.') : t('Try runes in the empty sockets: the DPS and the search count them.')"
      >
        <span class="runes-label">{{ t("Runes") }}:</span>
        <button class="chip" :class="{ on: !runeChoice }" @click="chooseRunes(undefined)">{{ t("None") }}</button>
        <button
          v-for="rune in found.runes.options"
          :key="rune.name"
          class="chip"
          :class="{ on: runeChoice?.rune.name === rune.name }"
          :title="runeTitle(rune)"
          @click="chooseRunes({ rune, count: runeCount })"
        >
          {{ runeCount }}× {{ shortRune(rune.name) }}
          <span v-if="runePrice(rune)" class="price">{{ runePrice(rune) }}</span>
        </button>
        <span v-if="found.runes.added" class="artificer" :title="t('The sockets missing up to the most this base can have: one Artificer\'s Orb each.')">
          {{ t("+ {n}× Artificer's Orb", { n: found.runes.added }) }}
          <span v-if="artificerPrice" class="price">{{ artificerPrice }}</span>
        </span>
      </div>
    </div>

    <p v-if="found.unknown.length" class="unknown">{{ t("Not on the trade site:") }} {{ found.unknown.join(" · ") }}</p>
    </template>

    <div v-if="!compact || canTick" class="fold">
      <button v-if="collapsed" class="open" @click="collapsed = false">▾ {{ t("Filters ({n} / {total})", { n: checkedCount, total: found.rows.length }) }}</button>
      <button v-else-if="results && !neat" @click="collapsed = true">▴ {{ t("Collapse") }}</button>
      <button
        v-if="!collapsed && (countedRows || showCounted)"
        class="counted-toggle"
        :class="{ on: showCounted }"
        :title="t('Modifiers already counted in a total or a DPS above: searching the total is enough.')"
        @click="showCounted = !showCounted"
      >
        {{ showCounted ? t("Hide the counted modifiers") : t("Show {n} counted modifiers", { n: countedRows }) }}
      </button>
    </div>

    <p v-if="neat && !compact && !collapsed" class="filter-count">
      <b>{{ t(filterCount.all === 1 ? "1 active filter" : "{n} active filters", { n: filterCount.all }) }}</b>
      <template v-if="filterCount.modifiers"> · {{ t("Modifiers") }}: {{ filterCount.modifiers }}</template><template v-if="filterCount.properties"> · {{ t("Properties") }}: {{ filterCount.properties }}</template><template v-if="filterCount.others"> · {{ t("Others") }}: {{ filterCount.others }}</template>
    </p>
    <footer v-if="!compact" class="actions">
      <button class="primary" :disabled="loading || loosening" @click="searchPrices()">
        <template v-if="busy && (slow || pausing)">{{ doing }}</template>
        <template v-else>{{ busy ? doing : t("Search prices") }}<template v-if="!item.gem && !neat"> ({{ checkedCount }})</template></template>
      </button>
      <button :title="t('Search on the trade site (opens your browser)')" @click="search">{{ t("Trade site") }} ↗</button>
      <button v-if="neat && results && !collapsed" @click="collapsed = true">{{ t("Collapse") }}</button>
      <button @click="emit('back')">{{ t("Back to the mods") }}</button>
    </footer>

    <!-- Beside the filters when the game has the room for it (OverlayView), else under them. -->
    <Teleport :to="pricesTo" :disabled="!pricesTo || compact">
    <section v-if="results || priceError || busy || compact || pricesTo" v-show="compact || !placing" ref="pricesBox" class="prices" :class="{ busy: busy && !waiting, compact, neat }" :style="{ minHeight: held ? `${held}px` : undefined }">
      <LoginNote v-if="!isHeavy(priceError)" :busy="loading || loosening" @again="refreshPrices" />
      <TradeError v-if="priceError" :key="priceError" :error="priceError" @site="search" />
      <div class="hero">
      <span v-if="compact && uniques.length === 1" class="art" :title="artOf(uniques[0]!.name) ? undefined : t('No picture of this unique')">
        <img v-if="artOf(uniques[0]!.name)" :src="artOf(uniques[0]!.name)" :alt="uniques[0]!.name" @error="brokenArt[uniques[0]!.name] = true" />
        <template v-else>?</template>
      </span>
      <div ref="summaryBox" class="summary" :style="{ minHeight: held && heldSummary ? `${heldSummary}px` : undefined }">
      <p v-if="compact" class="prices-of" :title="pricesOf.hint || undefined">{{ pricesOf.text }}</p>
      <p v-if="waiting" class="searching">{{ doing }}</p>
      <template v-else-if="results">
        <div v-if="summary" class="price-summary" :title="t('What the {n} listings loaded ask, by poe.ninja currency values. Left out: your own, those marked ? and a seller\'s dearer ones.', { n: summary.used })">
          <!-- The middle price first: the cheapest one is often a mistake or a bait. -->
          <div class="lead"><small>{{ t(onePrice ? "Price" : "Median") }}</small><strong><Money :value="summary.median" /></strong></div>
          <div v-if="!onePrice"><small>{{ t("Cheapest") }}</small><strong><Money :value="summary.low" /></strong></div>
          <div v-if="!onePrice"><small>{{ t("Average") }}</small><strong><Money :value="summary.average" /></strong></div>
          <div><small>{{ t("Matches") }}</small><strong>{{ results.total.toLocaleString() }}</strong></div>
        </div>
        <!-- One line for all that is written below in the other look: the rest in its hover text. -->
        <div v-if="summary" class="brief">
          <span v-if="loosened" class="without" :title="loosenedText">{{ loosenedShort }}</span>
          <button v-if="loosened" class="link" :title="t('Search again with your ticks as they were')" @click="undoLoosening">{{ t("Undo") }}</button>
          <span v-if="trust" class="trust" :class="trust.level" :title="summaryDetails">{{ t(TRUST_LABELS[trust.level]) }}</span>
          <span v-if="stale" class="stale">{{ t("ticks changed: search again") }}</span>
          <span v-if="results.unpriced" :title="t('Listings with no usable price are left out.')">{{ t("{n} without a price", { n: results.unpriced }) }}</span>
          <SearchAge brief :at="results.at" :reused="results.reused" :busy="loading || loosening" :stale="stale" @refresh="refreshPrices" />
        </div>
        <p v-if="!summary" class="total">
          {{ t("{n} results", { n: results.total.toLocaleString() }) }}
          <span v-if="rates" class="rates" :title="t('poe.ninja rates, as the ≈ values count them')"
            >· 1<CurrencyMark id="divine" /><template v-for="r in rates" :key="r.id"> = {{ r.amount }}<CurrencyMark :id="r.id" /></template
          ></span>
          <span v-if="results.unpriced" :title="t('Listings with no usable price are left out.')">· {{ t("{n} without a price", { n: results.unpriced }) }}</span>
          <span v-if="stale" class="stale">· {{ t("ticks changed: search again") }}</span>
        </p>
        <SearchAge v-if="!summary" :at="results.at" :reused="results.reused" :busy="loading || loosening" :stale="stale" @refresh="refreshPrices" />
        <ListingSortNote v-if="results.sort" :sort="results.sort" :busy="busy" @price="sortListings(null)" />
        <p v-if="item.unidentified && !results.total && !loading && !loosening" class="none-listed">{{ asIdentified ? t("No identified copy of this unique is listed with these filters. Remove a filter, or choose another listing type in Options → Price check.") : asUnique ? t("No unidentified copy of this unique is listed with these filters. Remove a filter, or choose another listing type in Options → Price check.") : t(NO_UNIDENTIFIED) }}</p>
        <p
          v-if="estimate && !results.sort && !summary"
          class="estimate"
          :title="t('The {n} cheapest listings, by poe.ninja currency values (listings marked ? are left out): to be among them, list at their dearest price or less. Oldest: how long the longest listed of them has been for sale.', { n: COUNTED })"
        >
          <template v-if="estimate.used >= COUNTED">
            {{ t("Top {n}:", { n: COUNTED }) }} <strong><Money :value="estimate.high" /> {{ t("or less") }}</strong>
            <span class="range">· {{ t("cheapest") }} <Money :value="estimate.low" /></span>
          </template>
          <template v-else>
            {{ t("Only {n} listings:", { n: estimate.used }) }} {{ t("cheapest") }} <strong><Money :value="estimate.low" /></strong>
          </template>
          <span v-if="oldestCounted" class="range">· {{ t("oldest {age}", { age: oldestCounted }) }}</span>
          <span v-if="trust" class="trust" :class="trust.level" :title="trustTitle">· {{ t(TRUST_LABELS[trust.level]) }}</span>
        </p>
        <p
          v-if="anyRoll || anyRollQuery"
          class="any-roll"
          :title="t('This unique whatever its rolls (by name only, the same sale type and age): the price its rolls add to.')"
        >
          {{ t("Any roll:") }}
          <button v-if="!anyRoll" type="button" class="link" :disabled="anyRollBusy || busy" @click="searchAnyRoll">{{ anyRollBusy ? t("Searching…") : t("See the price") }}</button>
          <template v-else>
            <template v-if="anyRollEstimate">{{ t("cheapest") }} <strong><Money :value="anyRollEstimate.low" /></strong> · </template>
            <span class="range">{{ t("{n} listed", { n: anyRoll.total }) }}</span>
          </template>
        </p>
        <TradeError v-if="anyRollError" :key="anyRollError" :error="anyRollError" @site="search" />
        <p v-if="ownRank && !results.sort" class="own-rank">
          {{ t("Your listing:") }} <strong>{{ ownRank.listing.amount }}</strong>
          <img v-if="currencyIcon(ownRank.listing.currency)" class="cur" :src="currencyIcon(ownRank.listing.currency)" :alt="currencyName(ownRank.listing.currency)" /><template v-else> {{ currencyName(ownRank.listing.currency) }}</template>
          · <span :class="{ behind: ownRank.cheaper >= COUNTED }">{{ ownRank.cheaper ? t("{n} cheaper than yours", { n: ownRank.cheaper }) : t("the cheapest") }}</span>
        </p>
        <p v-if="results.compared.length && collapsed && (!compact || checkedCount)" class="compared" :title="results.compared.join('\n')">
          <span class="label">{{ t("Compared with:") }}</span> {{ results.compared.join(" · ") }}
        </p>
        <p v-if="loosened && !summary" class="loosened">
          {{ loosenedText }}
          <button :title="t('Search again with your ticks as they were')" @click="undoLoosening">{{ t("Undo") }}</button>
        </p>
        <p v-if="notWorth && !results.sort" class="not-worth" :title="t('Under the limit set in Options → Price check')">
          {{ t("Not worth listing: under {limit} Exalted Orbs. Sell it to a vendor.", { limit: opts.minWorth ?? 0 }) }}
        </p>
      </template>
      </div>
      </div>
      <div v-if="compact" class="actions">
        <button v-if="!busy && (stale || !results)" class="primary" @click="searchPrices()">{{ t("Search prices") }} ({{ checkedCount }})</button>
        <button
          v-if="asUnique" :disabled="busy"
          :title="asIdentified ? t('What its unidentified copies sell for. One search.') : t('What it sells for once identified, whatever its rolls: to choose between identifying it and selling it as it is. One search.')"
          @click="toggleIdentified"
        >{{ asIdentified ? t("Unidentified prices") : t("Identified prices") }}</button>
        <button v-if="asUnique && uniques.length > 1" :disabled="busy" @click="showUnique()">{{ t("Back to all unidentified") }}</button>
        <button :title="t('Search on the trade site (opens your browser)')" @click="search">{{ t("Trade site") }} ↗</button>
        <button @click="emit('back')">{{ t("Back to the mods") }}</button>
      </div>
      <template v-if="results && !waiting">
        <p v-if="quoted && !results.total" class="none-listed">{{ t("This gem is traded at the game's Currency Exchange, which the trade site doesn't list. The poe.ninja price shown comes from there.") }}</p>
        <p v-if="item.gem && !quoted && !results.total && (item.gem.level || item.quality)" class="none-listed">{{ t("Advanced Trading can look for other levels, qualities and sockets of this gem.") }}</p>
        <div v-if="loosen.length" class="loosen">
          <p>{{ t("No results. Search again without:") }}</p>
          <button v-for="x in loosen" :key="x.key" :title="x.label" @click="searchWithout(x)">✕ {{ x.label }}</button>
        </div>
        <button v-if="listFoldable" class="fold-line listings-fold" :aria-expanded="listOpen" @click="listOpen = !listOpen; nextTick(() => emit('layout'))">
          <span>{{ t(listOpen ? "Hide the listings" : orderedListings.length === 1 ? "Show 1 listing" : "Show {n} listings", { n: orderedListings.length }) }} {{ listOpen ? "▴" : "▾" }}</span>
        </button>
        <div v-if="neat && !listFolded && !results.sort && results.listings.length > 1" class="order">
          <button :class="{ active: order === 'price' }" :aria-pressed="order === 'price'" @click="order = 'price'">{{ t("Cheapest") }}</button>
          <button :class="{ active: order === 'new' }" :aria-pressed="order === 'new'" @click="order = 'new'">{{ t("Newest") }}</button>
        </div>
        <table v-if="results.listings.length && !listFolded">
          <template v-for="{ l, i, more } in orderedListings" :key="l.id">
          <tr :class="{ open: opened[l.id], flagged: flagOf(i), own: l.own, ...scoreClass(l) }" :style="scoreStyle(l)">
            <td v-if="showScores" class="score" :title="verdictOf(l) ? `${t(verdictOf(l)!.label)} · ${t('Gear score of this listing, by your item check points')}` : t('Gear score of this listing, by your item check points')">{{ scoreOf(l) ?? "–" }}</td>
            <td class="amount">
              <span v-if="flagOf(i)" class="flag" :title="t(FLAG_TITLES[flagOf(i)!])">?</span>{{ l.amount }}
            </td>
            <td class="currency" :title="currencyName(l.currency)">
              <img v-if="currencyIcon(l.currency)" :src="currencyIcon(l.currency)" :alt="currencyName(l.currency)" /><template v-else>{{ currencyName(l.currency) }}</template>
            </td>
            <td class="value" :title="listingValue(l) !== undefined ? t('Its value by poe.ninja\'s rates, as the estimate counts it') : undefined">
              <template v-if="listingValue(l) !== undefined">≈ <Money :value="listingValue(l)!" :unit="listingUnit!.id" /></template>
            </td>
            <td class="age" :class="ageClass(l.indexed)" :title="ageTitle(l.indexed)">{{ age(l.indexed) }}</td>
            <td class="seller" :title="l.own ? t('Your own listing: not counted in the Top {n}', { n: COUNTED }) : l.seller">
              <i v-if="neat && l.online !== undefined" :class="l.online ? 'online' : 'offline'" :title="t(l.online ? 'Online' : 'Offline')"></i><span v-if="trialNote(l)" class="trials">{{ trialNote(l) }}</span><span v-if="l.instant" class="instant" :title="t('Instant Buyout')">⚡</span><template v-if="l.own"><b class="you">{{ t("You") }}</b></template><template v-else>{{ l.seller }}</template>
            </td>
            <td class="more">
              <span v-if="more.length" :title="moreTitle({ l, more })">×{{ more.length + 1 }}</span>
            </td>
            <td class="go">
              <button
                v-if="l.item"
                class="see"
                :class="{ on: opened[l.id] }"
                :title="t(opened[l.id] ? 'Hide the item' : 'Show the item')"
                @click="toggleItem(l)"
              >
                <AppIcon v-if="neat" :name="opened[l.id] ? 'chevron-up' : 'chevron-down'" />
                <svg v-else viewBox="0 0 24 24" width="13" height="13" aria-hidden="true">
                  <path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" />
                  <circle cx="12" cy="12" r="2.8" fill="currentColor" />
                </svg>
              </button>
              <TravelButton v-if="l.instant && !(neat && l.item)" :ticket="l.hideoutToken" @error="(text) => (priceError = text)" @layout="emit('layout')" />
              <button
                class="open-site"
                :title="t('Open on the trade site, to see the item or travel to the seller\'s hideout')"
                @click="openListing(l)"
              >
                ↗
              </button>
            </td>
          </tr>
          <tr v-if="opened[l.id] && l.item" class="item">
            <td :colspan="showScores ? 8 : 7">
              <div class="listed">
                <p class="title">
                  <span v-if="l.item.name">{{ l.item.name }} · </span>{{ l.item.base }}
                  <span v-if="l.item.ilvl" class="ilvl">{{ t("ilvl {n}", { n: l.item.ilvl }) }}</span>
                </p>
                <p v-if="neat && !l.own" class="by">{{ l.seller }}</p>
                <p v-if="l.item.unidentified" class="prop">{{ t("Unidentified") }}</p>
                <p v-for="(p, i) in l.item.properties" :key="'p' + i" class="prop">
                  <button
                    v-if="l.item.propertySorts?.[i]" type="button" class="sort-line" :class="{ sorted: sortedBy(l.item.propertySorts[i]) }"
                    :disabled="busy" :aria-pressed="!!sortedBy(l.item.propertySorts[i])" :title="sortTitle(l.item.propertySorts[i]!)" @click="sortListings(l.item.propertySorts[i]!)"
                  >{{ p }}<AppIcon v-if="sortedBy(l.item.propertySorts[i])" class="sort-arrow" :name="sortedBy(l.item.propertySorts[i]) === 'asc' ? 'chevron-up' : 'chevron-down'" /></button>
                  <template v-else>{{ p }}</template>
                  <span v-if="sortedValue(l, l.item.propertySorts?.[i]) !== undefined" class="sorted-value">{{ t(PROPERTY_SORT_NAMES[l.item.propertySorts[i]!]!) }}: {{ sortedValue(l, l.item.propertySorts[i]) }}</span>
                </p>
                <p v-if="scoreOf(l) !== undefined" class="listed-score" :style="scoreStyle(l)">
                  {{ t("Gear score") }} {{ scoreOf(l) }}<template v-if="verdictOf(l)"> · {{ t(verdictOf(l)!.label) }}</template>
                </p>
                <div v-for="(s, si) in l.item.sections" :key="s.kind" class="mods" :class="s.kind">
                  <p v-for="(m, i) in s.lines" :key="i">
                    <span v-if="m.tier" class="tier">{{ m.tier }}</span>
                    <button
                      v-if="m.sort" type="button" class="sort-line" :class="{ sorted: sortedBy(m.sort) }"
                      :disabled="busy" :aria-pressed="!!sortedBy(m.sort)" :title="sortTitle(m.sort)" @click="sortListings(m.sort)"
                    >{{ m.text }}<AppIcon v-if="sortedBy(m.sort)" class="sort-arrow" :name="sortedBy(m.sort) === 'asc' ? 'chevron-up' : 'chevron-down'" /></button>
                    <template v-else>{{ m.text }}</template>
                    <span v-if="linePoints(l)[si]?.[i] != null" class="pts">+{{ linePoints(l)[si][i] }}</span>
                  </p>
                </div>
                <p v-if="l.item.corrupted" class="corrupted">{{ t("Corrupted") }}</p>
                <div v-if="neat && l.instant" class="travel"><TravelButton :ticket="l.hideoutToken" :label="t('Travel to Hideout')" @error="(text) => (priceError = text)" @layout="emit('layout')" /></div>
                <ListingCompare v-if="l.item.copy && comparable(item)" :copy="l.item.copy" :item="item" :score="scoreOf(l)" :rules="rules" @layout="emit('layout')" />
              </div>
            </td>
          </tr>
          </template>
        </table>

      </template>
    </section>
    </Teleport>
  </section>
</template>

<style scoped>
.rarity { margin-left: 0.4em; background: var(--raised); color: var(--text); border: 1px solid var(--line); border-radius: 4px; padding: 0.1rem 0.3rem; font: inherit; }
.trade { display: flex; flex-direction: column; gap: 0.3rem; }
.head h2 { margin: 0; font-size: 1.15em; color: var(--accent); }
.head h2.hint { width: fit-content; cursor: help; text-decoration: underline dotted 1px; text-underline-offset: 3px; }
.meta { margin: 0.1rem 0 0.2rem; color: var(--muted); font-size: 0.8em; }
.presets { display: flex; gap: 0.3rem; }
/* Their colours are the theme's (glass.css): a colour here would win over it, on any background. */
.presets button, .actions button { padding: 0.2rem 0.6rem; font-size: 0.85em; }
.presets .more-filters { margin-left: auto; }
/* The panel's own filters: chips, lit when on; a click on the chip (not its number) switches it. */
.chips { display: flex; flex-wrap: wrap; gap: 0.3rem; margin: 0.35rem 0 0.2rem; }
.chips:empty { display: none; }
.chip {
  display: inline-flex; align-items: center; gap: 0.3rem; padding: 0.1rem 0.45rem; border: 1px solid var(--line); border-radius: 4px;
  background: var(--field); color: var(--muted); font-size: 0.8em; cursor: pointer; user-select: none;
}
.chip.on { border-color: var(--good); color: var(--text); background: var(--good-pane); }
/* Without them ("Corrupted: No"): lit too, in another colour than only those. */
.chip.state.without { border-color: var(--warn); background: var(--field); }
.chip.ignored { border-color: var(--line2); color: var(--warn); cursor: help; }
/* The tick says whether it filters. Without it: no lit edge (slate.css gives one to every chip), and dimmed. */
.chip input[type="checkbox"] { width: 1.15em; height: 1.15em; }
.chip:not(.on, .ignored) { box-shadow: none; border-color: transparent; }
.chip:not(.on) .level { opacity: 0.55; }
.chip .level { width: 4.3em; background: var(--field); }
.hidden-mods, .uniques { color: var(--text2); font-size: 0.85em; line-height: 1.25; }
.hidden-mods b { color: var(--warn); }
.hidden-mods p, .uniques p, .uniques h3, .prices-of, .none-listed { margin: 0; }
.uniques h3, .prices-of { color: var(--text); font-size: inherit; font-weight: 700; }
.uniques ul { display: grid; grid-template-columns: repeat(auto-fill, minmax(14em, 1fr)); gap: 0.35em 0.9em; max-height: 22em; margin: 0.35em 0 0; padding: 0; overflow-y: auto; list-style: none; }
.uniques li { min-width: 0; }
.uniques h3 { cursor: help; }
/* The last prices stay, dimmed, until the new ones are there; the height kept includes the borders. */
.prices { box-sizing: border-box; }
.prices.busy { opacity: 0.6; }
.searching { margin: 0; color: var(--text2); font-size: 0.9em; }
.uniques .look { color: var(--text); }
/* The same room with or without a picture, loaded or not: the overlay's height never jumps. */
.art { flex: none; display: flex; align-items: center; justify-content: center; width: 4em; height: 4em; background: var(--field); border: 1px solid var(--line); border-radius: 4px; color: var(--muted); }
.art img { max-width: 100%; max-height: 100%; object-fit: contain; }
.uniques .tile { display: flex; align-items: center; gap: 0.5em; width: 100%; padding: 0.2em; background: var(--raised); color: var(--text2); border: 1px solid var(--line); border-radius: 4px; cursor: pointer; font: inherit; text-align: left; }
.uniques .tile:hover:not(:disabled) { border-color: var(--good); }
.uniques .tile.active { border-color: var(--good); background: var(--good-pane); }
.uniques .tile:disabled { cursor: progress; }
.unique-name { flex: 1; min-width: 0; overflow-wrap: anywhere; color: var(--text); }
.uniques .tile.active .unique-name { font-weight: 700; }
/* An unidentified unique: its picture and price first, the details under them. */
.compact .hero { display: flex; align-items: flex-start; gap: 0.6em; }
.compact .summary { display: flex; flex: 1; flex-direction: column; gap: 0.1rem; min-width: 0; }
.compact .summary > * { order: 1; }
.compact .summary > .prices-of { order: -2; }
.compact .summary > .estimate { order: -1; margin: 0; font-size: 1.1em; }
.compact .prices-of { cursor: help; }
.compact .actions { position: static; box-shadow: none; background: none; flex-wrap: wrap; margin: 0.4rem 0; }
.none-listed { color: var(--warn); font-size: 0.85em; }
.group + .group { border-top: 1px solid var(--line); margin-top: 0.15rem; padding-top: 0.15rem; }
.kind { margin-left: 0.35rem; font-size: 0.72em; color: var(--muted); font-variant: small-caps; }
.text .fractured { margin-left: 0.35rem; padding: 0 0.3rem; background: none; border: 1px solid var(--line); border-radius: 3px; color: var(--muted); font: inherit; font-size: 0.75em; cursor: pointer; }
.text .fractured.on { color: var(--fractured); border-color: var(--fractured); }
.fold { display: flex; gap: 0.4rem; margin-top: 0.3rem; }
.fold button {
  background: var(--field); color: var(--muted); border: 1px solid var(--line); border-radius: 4px; padding: 0.1rem 0.5rem; cursor: pointer; font: inherit; font-size: 0.8em;
}
.fold button:hover { border-color: var(--good); color: var(--good); }
.fold .open { flex: 1; text-align: left; }
.fold .counted-toggle { margin-left: auto; }
.fold .counted-toggle.on { color: var(--good); }
.row { padding: 0.15rem 0.3rem; border-radius: 3px; }
.row + .row { border-top: 1px solid var(--line); border-radius: 0; }
.row.on { background: var(--good-pane); }
.row.covered { opacity: 0.55; }
.line { display: flex; align-items: center; gap: 0.4rem; cursor: pointer; }
.text { flex: 1; color: var(--current-mods); font-size: 0.9em; line-height: 1.25; }
.row .text strong { color: var(--text); }
.row:not(.on) .text { color: var(--muted); }
.note { margin-left: 0.3rem; font-size: 0.75em; color: var(--muted); border: 1px solid var(--line); border-radius: 3px; padding: 0 0.2rem; }
.note.q20 { color: var(--accent); border-color: var(--line2); cursor: help; white-space: nowrap; }
.note.runes { color: var(--info); border-color: var(--line2); cursor: help; white-space: nowrap; }
.chips.runes { align-items: center; margin: 0.1rem 0 0.4rem; }
.runes-label { font-size: 0.85em; color: var(--muted); }
button.chip { font-family: inherit; cursor: pointer; }
.chip .price { margin-left: 0.3rem; font-size: 0.8em; color: var(--muted); }
.artificer { font-size: 0.8em; color: var(--muted); cursor: help; }
.artificer .price { margin-left: 0.3rem; color: var(--muted); }
.now { margin-left: 0.3rem; font-size: 0.75em; color: var(--muted); white-space: nowrap; }
.tier + .tier { margin-left: -0.25rem; }
.tier { font-size: 0.75em; color: var(--warn); border: 1px solid var(--line2); border-radius: 3px; padding: 0 0.25rem; }
/* The lowest and highest value: one box in two halves, in a column of its own. */
.pair { display: inline-flex; flex: none; }
.min { width: 5rem; font-size: 0.85em; }
.pair .min:first-child { border-radius: 3px 0 0 3px; }
.pair .min + .min { margin-left: -1px; border-radius: 0 3px 3px 0; }
/* A thin bar in the user's colour (Options → Overlay), filled up to the handle. */
.slider {
  --bar: var(--price-bars);
  -webkit-appearance: none;
  appearance: none;
  display: block;
  width: calc(100% - 1.6rem);
  height: 0.7rem;
  margin: 0 0 0.05rem 1.4rem;
  background: transparent;
  cursor: pointer;
}
.slider::-webkit-slider-runnable-track {
  height: 3px;
  border-radius: 2px;
  background: linear-gradient(to right, var(--bar) var(--fill, 0%), var(--line) var(--fill, 0%));
}
.slider::-webkit-slider-thumb {
  -webkit-appearance: none;
  width: 9px;
  height: 9px;
  margin-top: -3px;
  border-radius: 50%;
  background: var(--bar);
  border: 1px solid var(--page);
}
.slider:hover::-webkit-slider-thumb { filter: brightness(1.25); }
.counted { margin: 0 0 0 1.6rem; font-size: 0.72em; color: var(--muted); }
.unknown { color: var(--muted); font-size: 0.75em; margin: 0.3rem 0 0; }
.actions { position: sticky; bottom: var(--above-donate, 0px); z-index: 2; display: flex; gap: 0.4rem; margin-top: 0.5rem; border-radius: 5px; background: var(--cover, var(--lead)); box-shadow: 0 0.2em 0 0.25em var(--cover, var(--lead)); }
.actions .primary { flex: 1; }
.prices { margin-top: 0.4rem; border-top: 1px solid var(--line); padding-top: 0.3rem; }
.prices .total { margin: 0 0 0.2rem; color: var(--text2); font-size: 0.85em; }
.prices .stale { color: var(--warn); }
.prices .estimate { margin: 0 0 0.3rem; color: var(--text2); font-size: 0.9em; cursor: help; }
.prices .estimate strong { color: var(--good); font-size: 1.1em; }
.prices .estimate .range { color: var(--muted); font-size: 0.9em; }
/* Every price icon text-sized (the any-roll line's too); the estimate's a bit bigger. */
.prices :deep(.money img) { width: 1.15em; height: 1.15em; vertical-align: middle; margin-left: 0.1rem; }
.prices .estimate :deep(.money img) { width: 1.35em; height: 1.35em; vertical-align: middle; margin-left: 0.1rem; }
.prices .estimate .range :deep(.money img) { width: 1.15em; height: 1.15em; }
.prices .trust { font-size: 0.9em; }
.prices .trust.good { color: var(--good); }
.prices .trust.fair { color: var(--warn); }
.prices .trust.poor { color: var(--bad); }
.prices .compared { margin: 0 0 0.3rem; color: var(--muted); font-size: 0.78em; line-height: 1.3; cursor: help; }
.prices .compared .label { color: var(--muted); }
.prices tr.flagged td { opacity: 0.5; }
.prices .loosened { margin: 0 0 0.3rem; color: var(--warn); font-size: 0.85em; }
.prices .loosened button {
  margin-left: 0.3rem; background: var(--raised); color: var(--text2); border: 1px solid var(--line); border-radius: 3px; padding: 0 0.4rem; cursor: pointer; font: inherit; font-size: 0.9em;
}
.prices .loosened button:hover { border-color: var(--good); color: var(--good); }
.prices .not-worth { margin: 0 0 0.3rem; color: var(--warn); font-size: 0.85em; }
.prices .loosen { display: flex; flex-wrap: wrap; gap: 0.25rem; margin: 0.1rem 0 0.3rem; }
.prices .loosen p { flex-basis: 100%; margin: 0; color: var(--text2); font-size: 0.85em; }
.prices .loosen button {
  max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  background: var(--raised); color: var(--text2); border: 1px solid var(--line); border-radius: 3px; padding: 0.1rem 0.45rem; cursor: pointer; font: inherit; font-size: 0.8em;
}
.prices .loosen button:hover { border-color: var(--good); color: var(--good); }
.prices .flag { margin-right: 0.3rem; color: var(--warn); font-weight: 600; cursor: help; }
.prices .error { margin: 0; color: var(--bad); font-size: 0.85em; }
.prices table { width: 100%; border-collapse: collapse; font-size: 0.85em; }
.prices td { padding: 0.12rem 0.25rem; border-bottom: 1px solid var(--line); color: var(--text2); }
.prices .amount { text-align: right; color: var(--text); font-weight: 600; width: 3.5rem; }
.prices .currency { white-space: nowrap; }
.prices .currency img { width: 1.4em; height: 1.4em; vertical-align: middle; margin-right: 0.25rem; }
.prices .value { color: var(--muted); white-space: nowrap; font-size: 0.9em; }
.prices .value :deep(.money img) { width: 1.15em; height: 1.15em; vertical-align: middle; margin-left: 0.1rem; }
.prices .age { color: var(--muted); white-space: nowrap; }
.prices .trials { margin-right: 0.35rem; color: var(--accent); }
.prices .seller { max-width: 9rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--muted); }
.prices .instant { margin-right: 0.2rem; }
.prices td.more { padding: 0; width: 1.6rem; color: var(--warn); font-size: 0.85em; white-space: nowrap; cursor: help; }
.prices .go { width: 5rem; text-align: right; white-space: nowrap; }
.prices .go button { vertical-align: middle; line-height: 1; }
.prices .go .see { color: var(--muted); padding: 0.1rem 0.3rem; }
.prices .go .see.on { color: var(--accent); border-color: var(--line2); }
.prices tr.open td { border-bottom-color: transparent; }
.prices tr.item td { padding: 0 0.25rem 0.35rem; }
.listed { background: var(--raised); border: 1px solid var(--line); border-radius: 3px; padding: 0.3rem 0.45rem; }
.listed p { margin: 0; line-height: 1.35; }
.listed .title { color: var(--accent); font-weight: 600; }
.listed .ilvl { margin-left: 0.4rem; color: var(--muted); font-weight: 400; font-size: 0.9em; }
.listed .prop { color: var(--muted); font-size: 0.95em; }
.listed .mods { margin-top: 0.2rem; padding-top: 0.2rem; border-top: 1px solid var(--line); color: var(--current-mods); }
.listed .mods.implicit, .listed .mods.enchant, .listed .mods.rune { color: var(--implicit-text); }
.listed .mods.fractured { color: var(--fractured); }
.listed .mods.desecrated { color: var(--abyssal); }
.listed .tier { margin-right: 0.35rem; font-size: 0.8em; color: var(--muted); border: 1px solid var(--line); border-radius: 3px; padding: 0 0.2rem; }
/* A line that sorts the listings: its own text and colour, underlined on hover, with the order's arrow. */
.listed .sort-line { display: inline; padding: 0; border: 0; border-radius: 3px; background: none; box-shadow: none; color: inherit; font: inherit; font-weight: inherit; line-height: inherit; text-align: left; cursor: pointer; }
.listed .sort-line:hover:not(:disabled) { text-decoration: underline dotted 1px; text-underline-offset: 3px; }
.listed .sort-line:disabled { cursor: progress; opacity: 1; }
.listed .sort-line.sorted { color: var(--accent); font-weight: 700; }
.listed .sort-arrow { margin-left: 0.3em; }
.listed .sorted-value { margin-left: 0.5em; color: var(--muted); font-size: 0.9em; }
.listed .corrupted { margin-top: 0.2rem; color: var(--bad); }
.prices .go button + button { margin-left: 0.2rem; }
.prices .go .hideout { color: var(--accent); vertical-align: middle; line-height: 1; padding: 0.1rem 0.3rem; }
.prices .go .hideout.off { opacity: 0.45; }
.prices .go button, .prices button.more { background: var(--raised); color: var(--good); border: 1px solid var(--line); border-radius: 3px; cursor: pointer; font: inherit; padding: 0 0.35rem; }
.prices button.more { margin-top: 0.3rem; color: var(--text2); padding: 0.1rem 0.6rem; }
td.score {
  --c: var(--verdict, var(--info));
  color: var(--c); font-size: 0.85em; font-weight: 700; text-align: center; padding: 0 0.3em;
  border: 1px solid var(--c); border-radius: 3px; background: var(--raised);
}
tr.high td:first-child { box-shadow: inset 3px 0 0 var(--verdict); }
tr.dim { opacity: 0.45; }
.listed-score { margin: 0.1rem 0 0.2rem; color: var(--verdict, var(--info)); font-weight: 600; }
.listed .pts { color: var(--info); font-size: 0.85em; margin-left: 0.4em; }
.own-score { margin: 0.2rem 0 0.3rem; font-size: 0.95em; }
.prices td.age.fresh { color: var(--good); }
.prices td.age.old { color: var(--muted); }
.prices tr.own td { background: var(--good-pane); }
.prices .you { color: var(--good); }
.own-rank { margin: 0.15rem 0; font-size: 0.9em; }
.any-roll { margin: 0.15rem 0; font-size: 0.9em; color: var(--text2); cursor: help; }
.own-rank .cur { height: 1em; vertical-align: -0.15em; margin-left: 0.15em; }
.own-rank .behind { color: var(--warn); }
.rates { opacity: 0.75; font-weight: normal; margin-left: 0.2em; }
.rates img { height: 1.05em; vertical-align: -0.2em; margin-left: 0.1em; }
/* ---- LazyTrader 2's Wraeclast theme: the same rows and listings, laid out in another way. ---- */
.trade.neat { gap: 0; padding: 0 0.7em; }
.neat .head { margin: 0 -0.7em 0.5em; padding-left: 1.1em; }
.neat .head h2 { order: 1; margin-top: 0.25em; font-size: 1.5em; line-height: 1.15; }
.neat .head .meta { margin: 0; font-size: 0.85em; }
/* Drawn after the rows, in the page's own order for the old look. */
.neat .group, .neat .unknown { order: 1; }
.neat .more-filters { order: 2; }
.neat .all-or-none, .neat .own-filters { order: 3; }
.neat .fold { order: 4; }
.neat .filter-count { order: 5; }
.neat .actions { order: 6; }
.neat .prices { order: 7; }
/* The presets: words, a gold line under the chosen one. */
.neat .presets:not(.all-or-none), .neat .order { display: flex; gap: 1.4em; }
.neat .presets:not(.all-or-none) { justify-content: flex-end; }
.neat .presets:not(.all-or-none) button, .neat .order button { padding: 0.1em 0 0.25em; border-radius: 0; background: none; box-shadow: inset 0 -2px 0 transparent; color: var(--muted); font-size: 0.93em; }
.neat .presets:not(.all-or-none) button.active, .neat .order button.active { box-shadow: inset 0 -2px 0 var(--accent); color: var(--text); font-weight: 600; }
.neat .presets:not(.all-or-none) button:hover, .neat .order button:hover { color: var(--text); }
.neat .all-or-none { margin: 0.1em 0 0.3em; }
/* What the item is: its name over its number, which is typed in place. */
.properties { display: flex; flex-wrap: wrap; gap: 0.5em 1.6em; margin: 0.6em 0 0.2em; }
.property { min-width: 0; }
.property label { display: flex; align-items: center; gap: 0.35em; color: var(--muted); font-size: 0.85em; cursor: pointer; }
.property label span { max-width: 16em; line-height: 1.2; }
.property label input { width: 1.05em; height: 1.05em; }
.property .level { width: 4.2em; margin-top: 0.15em; font-weight: 600; }
.property:not(.on) .level { opacity: 0.6; }
/* A group: its name, then one line a modifier. */
.neat .group { container-type: inline-size; }
.neat .group + .group { margin-top: 0; padding-top: 0; border-top: 0; }
.group-title { margin: 0.9em 0 0.15em; color: var(--muted); font-size: 0.9em; font-weight: 600; }
.neat .row { position: relative; padding: 0.22em 0; border: 0; border-radius: 0; background: none; }
.neat .line { gap: 0.6em; min-height: 1.9em; }
.neat .text { font-size: 0.95em; }
.neat .row.on .text { color: var(--text); }
.neat .line > .tier { min-width: 0; height: auto; margin: 0; padding: 0; border: 0; background: none; box-shadow: none; color: var(--muted); font-size: 0.9em; font-weight: 700; }
.neat .line > .tier.best { color: var(--accent); }
/* The lowest value: a box of its own, easy to click. The highest: quiet until it is used. */
.neat .pair { gap: 0.3em; }
.neat .pair .min { width: 4em; margin: 0; border: 0; border-radius: 4px; box-shadow: inset 0 -1px 0 var(--line2); font-size: 0.95em; font-weight: 600; }
.neat .pair .min + .min { width: 3.4em; background: none; box-shadow: none; font-weight: 400; }
.neat .pair .min:focus-within { background: var(--field); box-shadow: 0 0 0 1.5px var(--sel); }
/* The number in the middle; the arrows come over the end of the box, without moving it. */
.neat .number-box { position: relative; }
.neat .number-box :deep(input) { text-align: center; }
.neat .number-box :deep(.arrows) { position: absolute; top: 0; right: 0; bottom: 0; border-left: 0; background: var(--raised); }
.neat .number-box :deep(.arrows button) { width: 0.95rem; border: 0; border-radius: 0; background: none; }
.neat .number-box:not(:hover, :focus-within) :deep(.arrows) { display: none; }
.neat .properties .level { border: 0; border-radius: 4px; box-shadow: inset 0 -1px 0 var(--line2); }
.neat .properties .level:focus-within { box-shadow: 0 0 0 1.5px var(--sel); }
/* The slider keeps its place, and shows under the pointer. */
.neat .slider { position: absolute; left: 1.8em; bottom: -0.3em; z-index: 1; width: calc(100% - 1.8em); margin: 0; opacity: 0; }
.neat .row:is(:hover, :focus-within) .slider { opacity: 1; }
.neat .counted { margin-left: 2.4em; }
/* What is folded away: a line to open it, and what it holds. */
.fold-line { display: flex; justify-content: space-between; gap: 1em; width: 100%; padding: 0.55em 0; border-top: 1px solid var(--line); border-radius: 0; background: none; color: var(--text2); font-weight: 400; text-align: left; }
.fold-line:hover:not(:disabled) { background: none; color: var(--text); }
.fold-line .in-use { min-width: 0; overflow: hidden; color: var(--muted); text-overflow: ellipsis; white-space: nowrap; }
.neat .augments { margin-top: 0.9em; }
.neat .presets + .more-filters, .neat > .more-filters { margin: 0; }
.neat .fold button { border-color: transparent; background: none; }
.neat .fold .open { border-top: 1px solid var(--line); border-radius: 0; padding: 0.5em 0; color: var(--text2); }
.filter-count { margin: 0.7em 0 0; color: var(--muted); font-size: 0.88em; }
.filter-count b { color: var(--text); font-weight: 600; }
.trade.neat > .actions { align-items: center; gap: 1em; margin-top: 0.4em; padding-bottom: 0.3em; }
.trade.neat > .actions .primary { padding: 0.55em 1em; font-size: 1em; }
.trade.neat > .actions button:not(.primary) { padding: 0.3em 0; background: none; color: var(--text2); font-weight: 400; }
.trade.neat > .actions button:not(.primary):hover { color: var(--accent); }
/* The prices: the middle one first and largest, then one line a listing. */
.prices.neat { margin-top: 0.6em; padding: 0.5em 0.7em; }
.trade > .prices.neat { padding-inline: 0; }
.price-summary { display: flex; align-items: flex-end; gap: 1.7em; margin: 0.2em 0 0.7em; cursor: help; }
.price-summary .lead { margin-right: auto; }
.price-summary small { display: block; color: var(--muted); font-size: 0.85em; }
.price-summary strong { font-size: 1.2em; font-weight: 600; line-height: 1.15; white-space: nowrap; }
.price-summary .lead strong { color: var(--accent); font-size: 2.1em; line-height: 1; }
.brief { display: flex; flex-wrap: wrap; align-items: center; gap: 0.1em 0.9em; color: var(--muted); font-size: 0.9em; }
.brief > span { cursor: help; }
.brief .without { color: var(--warn); }
.brief .trust { text-decoration: underline dotted 1px; text-underline-offset: 3px; }
.brief .search-age { margin-left: auto; }
.listed .by { margin: 0; color: var(--text2); }
.prices.neat .estimate strong { color: var(--text); font-size: 1em; }
.neat .order { margin: 0.5em 0 0.35em; }
.prices.neat table { display: block; font-size: 0.95em; }
.prices.neat tr { display: flex; align-items: center; gap: 0.5em; min-height: 2em; border-top: 1px solid var(--line); }
.prices.neat td { padding: 0; border-bottom: 0; }
.prices.neat td.score { box-sizing: border-box; flex: none; order: -2; width: 2.9em; padding: 0; line-height: 1.35; text-align: center; border: 1px solid var(--c); }
.prices.neat .currency { order: -1; flex: none; }
.prices.neat .currency img { display: block; width: 1.45em; height: 1.45em; margin: 0; }
.prices.neat .amount { flex: none; width: auto; min-width: 2.4em; font-size: 1.1em; text-align: left; }
.prices.neat .value { flex: none; width: 4.6em; }
.prices.neat .seller { flex: 1; max-width: none; min-width: 0; }
.prices.neat .age { flex: none; order: 1; width: 2.9em; }
.prices.neat td.more { flex: none; width: 1.5em; }
.prices.neat .go { display: flex; flex: none; align-items: center; justify-content: flex-end; order: 2; width: auto; }
.prices.neat .go .open-site { padding: 0.15em 0.55em; border: 0; background: none; color: var(--accent); font-weight: 600; line-height: 1.2; }
.prices.neat .go .open-site:hover { background: var(--btn-hover); }
.prices.neat .go .see { order: 1; margin-left: 0.1em; padding: 0.15em 0.2em; border: 0; background: none; }
.seller .online, .seller .offline { display: inline-block; width: 0.5em; height: 0.5em; margin-right: 0.5em; border-radius: 50%; background: var(--good); vertical-align: 0.08em; }
.seller .offline { background: var(--line2); opacity: 0.6; }
.prices.neat tr:is(.open, .item) { margin: 0 -0.7em; padding: 0 0.7em; background: var(--raised); }
.prices.neat tr.item { border-top: 0; padding-bottom: 0.7em; }
.prices.neat tr.item td { flex: 1; min-width: 0; }
.prices.neat tr.own { background: var(--good-pane); }
.prices.neat tr.own td { background: none; }
.prices.neat .listed { display: flow-root; padding: 0; border: 0; background: none; }
.prices.neat .listed .title { font-size: 1.05em; }
.prices.neat .listed .mods { border-top: 0; }
.prices.neat .listed .tier { border: 0; color: var(--accent); background: none; }
.listed .travel:not(:empty) { float: left; margin: 0.4em 1.4em 0 0; }
.prices.neat .listed :deep(:is(.compare-button, .hideout)) { margin: 0.4em 0 0; padding: 0.15em 0; border: 0; outline: 0; background: none; color: var(--accent); font-size: 0.95em; }
.prices.neat .listed :deep(.hideout.off) { color: var(--muted); }
.prices.neat .listed .travel :deep(.hideout) { margin-top: 0; }
.prices.neat .listed :deep(:is(.compare-button, .hideout):hover) { text-decoration: underline; text-underline-offset: 3px; }
.prices.neat .listed :deep(.against) { clear: both; }
</style>
