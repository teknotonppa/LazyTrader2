<script setup lang="ts">
// Price labels over the game, at the right of each line a screen read priced (the Runeshape
// tome's runes…). The mouse goes through. labels.rs hides them at the next key,
// click or scroll, after a while, or when the game is left; the screen is not read again meanwhile.
// A gem without a quote has a button: labels.rs keeps the click made on it from the game and tells it
// here (this window never gets the mouse), and that one gem is searched on the trade site.
// The Runeshape window's prices and the Well of Souls' tiers are in one panel past its edge instead: LabelColumn.vue.
import { computed, defineAsyncComponent, nextTick, onMounted, onUnmounted, ref, shallowRef, watch, type ComponentPublicInstance } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { chosenBestColor, getSettings, themeColor, type Settings } from "../settings";
import { bestOnTheme, chosenColumnColor, columnColors } from "../column-colors";
import type { Asked, GemAsk, GemPrice } from "../item/gem-asking-price";
import { applyLanguage, language, t } from "../i18n";
import { PRICE_UNITS, prices, valueLabel } from "../prices";
import { glassOf } from "../see-through";
import { wraeclastLook } from "../theme";
import LabelColumn, { type Column, type Line } from "../components/LabelColumn.vue";

// Beta only (src/ritual): a released version has none of it.
const RitualLayer = import.meta.env.DEV ? defineAsyncComponent(() => import("../ritual/RitualLayer.vue")) : null;
/** Counts what takes its place: other labels, or none anymore. */
const replaced = ref(0);

interface Label {
  x: number;
  y: number;
  height: number;
  text: string;
  /** A reward without a price: greyed. */
  muted?: boolean;
  /** The most expensive line: in the chosen colour. */
  best?: boolean;
  /** The width of the stash cell the price is written in; 0: beside a line. */
  cell?: number;
  /** A gem without a quote: "See the price". */
  gem?: GemAsk | null;
  /** The currency's picture, after the price. */
  icon?: string;
  /** Smaller, under the text. */
  detail?: string;
  /** The Runeshape column: the reward, and its worth in Exalted Orbs (0: unknown). */
  name?: string;
  worth?: number;
}
const settings = ref<Settings | null>(null);
const labels = ref<Label[]>([]);
const column = ref<Column | null>(null);
const glass = ref(1);
let enabled = false;
/** Beside the line read, or along the bottom of its cell, small enough to stay in it. */
const place = (l: Label) =>
  l.cell
    ? { left: `${l.x / dpr()}px`, width: `${l.cell / dpr()}px`, top: `${(l.y + l.height) / dpr()}px`, fontSize: `${(l.cell * 0.17) / dpr()}px` }
    : { left: `${l.x / dpr() + 10}px`, top: `${(l.y + l.height / 2) / dpr()}px`, ...(l.gem ? { maxWidth: `calc(100vw - ${l.x / dpr() + 20}px)` } : {}) };
const bestColor = ref("var(--accent)");
const background = ref<string>();
/** The column is as see-through as the overlay; the labels over the game's own texts stay solid. */
watch([column, glass], () => {
  const { style } = document.documentElement;
  if (column.value) style.setProperty("--glass", String(glass.value));
  else style.removeProperty("--glass");
});
const colors = computed<Record<string, string>>(() => {
  if (!background.value) return { "--best": bestColor.value };
  const accent = themeColor("--accent");
  return columnColors(background.value, glass.value, chosenBestColor(settings.value?.screenReadBestColor) ?? accent, accent);
});
let unlisten: UnlistenFn | undefined;
let unlistenSettings: UnlistenFn | undefined;
let unlistenPress: UnlistenFn | undefined;
let unlistenHover: UnlistenFn | undefined;
const dpr = () => window.devicePixelRatio || 1;

/** The read these labels are of (labels.rs). */
let session = 0;
/** The button under the mouse, by its place in `labels`. */
const hovered = ref<string | null>(null);
const now = ref(Date.now());
let timer: ReturnType<typeof setInterval> | undefined;

/**
 * What searches a gem's price, with the game data it needs (12 MB): loaded with the first gem without a
 * quote, not with this window, which mostly writes texts it is given.
 */
async function loadAsking() {
  const { askGemPrice, gemPrice, worth } = await import("../item/gem-asking-price");
  const { age, currencyName } = await import("../item/listing");
  return { askGemPrice, gemPrice, worth, age, currencyName };
}
type Asking = Awaited<ReturnType<typeof loadAsking>>;
const asking = shallowRef<Asking>();
let loading: Promise<Asking> | undefined;
const needAsking = async () => asking.value ?? (loading ??= loadAsking().then((loaded) => (asking.value = loaded)).finally(() => (loading = undefined)));

const amountText = ({ amount, currency }: Asked) => `${Number(amount.toFixed(amount < 1 ? 3 : 2))} ${asking.value!.currencyName(currency)}`;
/** "asked ≈ 1 Regal (0.02 ex)": in the currency it is asked in, then in the first of the chosen units. */
function askedText(price: Asked, gem: GemAsk) {
  const units = settings.value?.prices?.units ?? [];
  const value = asking.value!.worth(price, gem.league);
  const converted = value !== undefined && PRICE_UNITS.find((u) => units.includes(u.id))?.id !== price.currency ? valueLabel(value, units) : "";
  return t("asked ≈ {price}", { price: amountText(price) + (converted && ` (${converted})`) });
}
/** Fewer listings than this don't make a price: the column says how many. */
const FEW = 10;
/** The same answer in the Runeshape column: in the unit of the other prices, so that they compare at a glance. */
function columnPrice({ price, lowest, total, at }: Extract<GemPrice, { state: "price" }>, gem: GemAsk): Pick<Line, "price" | "notes" | "worth"> {
  const units = settings.value?.prices?.units ?? [];
  const money = (p: Asked) => valueLabel(asking.value!.worth(p, gem.league) ?? 0, units) || amountText(p);
  const value = asking.value!.worth(price, gem.league);
  const other = value !== undefined && PRICE_UNITS.find((u) => units.includes(u.id))?.id !== price.currency;
  const notes = [
    total < FEW && (total === 1 ? t("1 listing") : t("{n} listings", { n: total })),
    other && amountText(price),
    !other && money(lowest) !== money(price) && t("from {price}", { price: money(lowest) }),
    now.value - at >= 10 * 60_000 && t("{age} ago", { age: asking.value!.age(new Date(at).toISOString()) }),
  ].filter((n) => typeof n === "string");
  const exalted = prices.snapshot?.units.exalted;
  // One line: the first two.
  return { price: `≈ ${money(price)}`, notes: notes.slice(0, 2).join(" · "), worth: value !== undefined && exalted ? value / exalted : 0 };
}
/** What a gem's label says; `press`: it is a button, a click on it searches. */
function gemLabel(gem: GemAsk): { text: string; more?: string; press?: boolean; busy?: boolean; asked?: boolean } {
  const levels = gem.level == null ? [t("all levels")] : [];
  // A moment without its button, the first time.
  if (!asking.value) return { text: t("See the price"), more: levels[0] };
  const found = asking.value.gemPrice(gem, settings.value?.trade, now.value);
  if (!found) return { text: t("See the price"), more: levels[0], press: true };
  switch (found.state) {
    case "searching":
      return { text: t("Searching…"), busy: true };
    case "none":
      return { text: [t("no listing"), ...levels].join(" · ") };
    case "wait":
      return { text: t("trade site limit: wait {secs} s", { secs: Math.max(1, Math.ceil((found.until - now.value) / 1000)) }) };
    case "error":
      return { text: found.login ? t("the trade site wants your login: Options → Price check") : t("search failed: try again"), press: true };
    case "price": {
      const { price, lowest, total, at } = found;
      // Kept from an earlier search: how old it is.
      const old = now.value - at >= 10 * 60_000 ? [t("{age} ago", { age: asking.value.age(new Date(at).toISOString()) })] : [];
      const same = price.amount === lowest.amount && price.currency === lowest.currency;
      const count = total === 1 ? t("1 listing") : t("{n} listings", { n: total.toLocaleString(language.value) });
      return { text: askedText(price, gem), asked: true, more: [...(same ? [] : [t("from {price}", { price: amountText(lowest) })]), count, ...old, ...levels].join(" · ") };
    }
  }
}
/** LazyTrader 2: the gems clicked and not answered yet, by their place in `labels`, searched one after the other. */
const queue = ref<string[]>([]);
/** A longer wait than this empties the queue: the countdown and the buttons are back. In ms. */
const LONGEST_TURN = 35_000;
/** A gem of the queue that isn't being searched. */
function queuedLabel(gem: GemAsk): ReturnType<typeof gemLabel> {
  const found = asking.value?.gemPrice(gem, settings.value?.trade, now.value);
  if (found && found.state !== "wait") return gemLabel(gem);
  return { text: t("in the queue"), busy: true, ...(found ? { more: `${Math.max(1, Math.ceil((found.until - now.value) / 1000))} s` } : {}) };
}
const shown = computed(() => labels.value.map((label, i) => {
  const id = String(i);
  return { label, id, gem: label.gem ? (queue.value.includes(id) ? queuedLabel(label.gem) : gemLabel(label.gem)) : undefined };
}));
/** Exalted Orbs from which a price stands out from the small ones. */
const GOOD = 5;
/** The Runeshape column's boxes. Undefined: the Well of Souls' tiers, or labels beside their line. */
const lines = computed<Line[] | undefined>(() => {
  if (!column.value || column.value.size) return undefined;
  const all = shown.value.map(({ label, gem }): Line => {
    if (!label.gem) return { name: label.name ?? "", sub: label.muted || wraeclastLook.value ? "" : "poe.ninja", price: label.text, worth: label.worth ?? 0 };
    const found = gem?.asked ? asking.value?.gemPrice(label.gem, settings.value?.trade, now.value) : undefined;
    return {
      name: label.gem.name, sub: label.gem.level == null ? t("all levels") : t("lvl {n}", { n: label.gem.level }),
      ...(found?.state === "price" ? columnPrice(found, label.gem) : { price: gem?.text ?? "", notes: gem?.busy ? gem.more : "", worth: 0, answer: true }),
    };
  });
  const top = Math.max(...all.map((l) => l.worth));
  const best = !!settings.value?.screenReadBest && all.filter((l) => l.worth > 0).length > 1;
  return all.map((l) => ({ ...l, best: best && l.worth === top, good: l.worth >= GOOD }));
});
/** The id of "Search all", among the buttons. */
const ALL = "all";
/** "Search all", in the column only. Undefined: fewer than two gems. Without a text: nothing left to search. */
const searchAll = computed(() => {
  if (!column.value || labels.value.filter((l) => l.gem).length < 2) return undefined;
  if (queue.value.length) return { text: t("Searching…"), busy: true };
  const n = shown.value.filter((s) => s.gem?.press).length;
  return n ? { text: t("Search all ({n})", { n }), press: true } : { text: "" };
});

const elements = new Map<string, Element>();
const keep = (id: string) => (el: Element | ComponentPublicInstance | null) => { el ? elements.set(id, el as Element) : elements.delete(id); };
/** Tells labels.rs where the buttons are. A second click while one searches still isn't for the game. */
function placeButtons() {
  if (!shown.value.some((s) => s.gem)) return;
  const ids = shown.value.filter((s) => s.gem?.press || s.gem?.busy).map((s) => s.id);
  if (searchAll.value?.text) ids.push(ALL);
  const buttons = ids.flatMap((id) => {
    const box = elements.get(id)?.getBoundingClientRect();
    return box ? [{ id, x: Math.round(box.left * dpr()), y: Math.round(box.top * dpr()), width: Math.round(box.width * dpr()), height: Math.round(box.height * dpr()) }] : [];
  });
  invoke("label_buttons", { session, buttons, busy: queue.value.length > 0 || shown.value.some((s) => s.gem?.busy) }).catch(() => {});
}
watch(shown, (list) => {
  clearInterval(timer);
  // Seconds to count down, or an answer to forget: only while labels are on screen.
  if (list.some((s) => s.gem)) timer = setInterval(() => (now.value = Date.now()), 1000);
}, { flush: "post" });
watch(() => shown.value.map((s) => [s.gem?.text, s.gem?.more, s.gem?.press, s.gem?.busy].join()).join("|") + searchAll.value?.text, () => void nextTick(placeButtons), { flush: "post" });

function press(id: string) {
  now.value = Date.now();
  const wanted = shown.value.filter((s) => s.gem?.press && (id === ALL ? searchAll.value?.press : s.id === id)).map((s) => s.id);
  queue.value = [...queue.value, ...wanted.filter((i) => !queue.value.includes(i))];
  // Nothing to ask (already asked, or under way): labels.rs hears that nothing waits.
  void nextTick(placeButtons);
  void searchQueue();
}
let searching = false;
/** One search at a time, at the pace of trade.rs. A failure or a long wait stops it, and so do labels that leave. */
async function searchQueue() {
  if (searching) return;
  searching = true;
  try {
    while (queue.value.length) {
      const read = replaced.value;
      const gem = labels.value[Number(queue.value[0])]?.gem;
      if (!gem || !asking.value) { queue.value = []; break; }
      const { askGemPrice, gemPrice } = asking.value;
      await askGemPrice(gem, settings.value?.trade);
      now.value = Date.now();
      // Other labels took their place, with their own queue.
      if (read !== replaced.value) continue;
      const found = gemPrice(gem, settings.value?.trade);
      if (found?.state === "wait" && found.until - Date.now() <= LONGEST_TURN) {
        while (read === replaced.value && Date.now() < found.until) await new Promise((r) => setTimeout(r, 100));
      } else if (found?.state === "wait" || found?.state === "error") queue.value = [];
      else queue.value = queue.value.slice(1);
    }
  } finally {
    searching = false;
    void nextTick(placeButtons);
  }
}

function close() {
  replaced.value++;
  queue.value = [];
  labels.value = [];
  column.value = null;
  invoke("hide_labels").catch(() => {});
}

onMounted(async () => {
  document.documentElement.classList.add("labels");
  const applySettings = (s: Settings | null) => {
    settings.value = s;
    if (s) applyLanguage(s.language);
    enabled = s?.screenRead ?? false;
    if (!enabled) close();
    const own = chosenBestColor(s?.screenReadBestColor);
    bestColor.value = bestOnTheme(own);
    glass.value = glassOf(s?.overlay?.opacity);
    background.value = chosenColumnColor(s?.screenReadColumnColor);
  };
  applySettings(await getSettings().catch(() => null));
  unlistenSettings = await listen<Settings>("settings-changed", ({ payload }) => applySettings(payload));
  unlistenPress = await listen<string>("label-press", ({ payload }) => press(payload));
  unlistenHover = await listen<string | null>("label-hover", ({ payload }) => (hovered.value = payload));
  window.addEventListener("resize", placeButtons);
  unlisten = await listen<{ session: number; labels: Label[]; names: string[]; column?: Column | null }>("labels", ({ payload }) => {
    replaced.value++;
    queue.value = [];
    if (!enabled) return;
    session = payload.session;
    hovered.value = null;
    now.value = Date.now();
    if (payload.labels.some((l) => l.gem)) void needAsking();
    labels.value = payload.labels;
    column.value = payload.column ?? null;
    // Also when they read as the last ones: labels.rs forgot those.
    void nextTick(placeButtons);
    void document.fonts?.ready.then(placeButtons);
  });
});
onUnmounted(() => {
  unlisten?.();
  unlistenSettings?.();
  unlistenPress?.();
  unlistenHover?.();
  window.removeEventListener("resize", placeButtons);
  clearInterval(timer);
});
</script>

<template>
  <div class="layer">
    <component :is="RitualLayer" v-if="RitualLayer" :glass :colors :replaced />
    <LabelColumn v-if="column" :column :rows="shown" :lines :all="searchAll" :hovered :keep :glass :colors @placed="placeButtons" />
    <template v-else>
    <span
      v-for="{ label: l, id, gem } in shown"
      :key="id"
      :ref="gem && keep(id)"
      class="tag"
      :class="{ muted: gem ? !gem.press && !gem.more : l.muted, best: l.best, cell: l.cell, gem, press: gem?.press, hover: gem?.press && hovered === id }"
      :role="gem?.press ? 'button' : undefined"
      :style="{ '--best': bestColor, ...place(l) }"
      ><template v-if="gem">{{ gem.text }}<span v-if="gem.more" class="more"> · {{ gem.more }}</span></template
      ><template v-else>{{ l.text }}</template></span
    >
    </template>
  </div>
</template>

<style>
html.labels, html.labels body { background: transparent !important; overflow: hidden; }
</style>

<style scoped>
.layer { position: fixed; inset: 0; pointer-events: none; }
.tag { position: absolute; transform: translateY(-50%); padding: 0.1em 0.6em; border-radius: 0.5em; background: var(--raised); border: 1px solid var(--line2); box-shadow: 0 0 0 2px var(--lead-solid); color: var(--text); font-weight: 600; font-size: calc(var(--u) * 1); white-space: nowrap; }
/* A gem's label: cut at the edge of the screen rather than drawn outside. */
.tag.gem { overflow: hidden; text-overflow: ellipsis; }
.tag.press { background: var(--btn); border-color: var(--accent); }
.tag.press.hover { background: var(--btn-hover); box-shadow: 0 0 0 2px var(--accent); }
.more { color: var(--muted); font-weight: 400; }
/* The best one: its colour, a thick rim and a heavier text. */
.tag.best { color: var(--best); border: 2px solid var(--best); font-weight: 800; background: var(--lead-solid); }
.tag.cell { box-sizing: border-box; transform: translateY(-100%); padding: 0.05em 0; border-radius: 0.3em; text-align: center; box-shadow: none; }
.tag.muted { color: var(--muted); background: var(--pane-solid); font-weight: 400; font-size: calc(var(--u) * 0.9); }
</style>
