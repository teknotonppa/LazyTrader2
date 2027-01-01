<script setup lang="ts">
// The Runeshape window's prices or the Well of Souls' tiers, in the overlay's own panel past the edge of the
// game's window: one pane level with each line of the game. A line that wasn't read leaves its place empty. Every
// size comes from the game's own, so it fits a game of any height; every colour is the theme's, or follows the background chosen.
// Its place and width never change once it shows: an answer longer than the button it replaces stays in its pane.
import { t } from "../i18n";
import { computed, nextTick, onMounted, ref, watch, type ComponentPublicInstance } from "vue";

/** In physical pixels, from the game's top-left corner, as the labels. */
export interface Column {
  x: number;
  /** Where it must end when there is no room past the window: before what it is about. */
  left: number;
  row: number;
  /** Something is in the way past the window: it goes before it. */
  before?: boolean;
  /** The height of its letters; from the space between two lines when left out. */
  size?: number;
  title: string;
  /** Beside the title, or beside the note when `tagBelow`. */
  tag: string;
  tagBelow?: boolean;
  note: string;
}
export interface Row {
  id: string;
  label: { y: number; height: number; text: string; muted?: boolean; best?: boolean; icon?: string; detail?: string };
  /** A gem without a quote: its button, then what it answers. */
  gem?: { text: string; more?: string; press?: boolean; busy?: boolean; asked?: boolean };
}
/** LazyTrader 2: a box of the Runeshape column, with an arrow to its reward. */
export interface Line {
  name: string;
  /** Under the name: the gem's level, or where the price comes from. */
  sub: string;
  price: string;
  /** Under the price. */
  notes?: string;
  /** In Exalted Orbs; 0: unknown. */
  worth: number;
  /** A button or what a search says, not a price. */
  answer?: boolean;
  best?: boolean;
  good?: boolean;
}
const props = defineProps<{
  column: Column;
  rows: Row[];
  /** The Runeshape column's boxes, one for each row. */
  lines?: Line[];
  /** LazyTrader 2: "Search all", under the header's words. Without a text its place stays, empty. */
  all?: { text: string; press?: boolean; busy?: boolean };
  /** The button under the mouse. */
  hovered: string | null;
  /** Keeps the elements of the buttons. */
  keep: (id: string) => (el: Element | ComponentPublicInstance | null) => void;
  /** How solid its background is, from 0 to 1. */
  glass: number;
  /** Its colours (column-colors.ts), or the best price's alone. */
  colors: Record<string, string>;
}>();
const emit = defineEmits<{ placed: [] }>();
/** A pane's height, in rows: the space between two panes is left out. */
const PANE = 0.86;
/** The header's height, and the space around the panes, in letters. */
const [HEADER, MARGIN] = [3.33, 0.63];
/** The width kept for a gem's answers, in letters. */
const ANSWERS = 20.5;
/** Letters smaller than this part of their size are too small: the column goes to the other side. */
const SMALLEST = 0.6;

const panel = ref<HTMLElement | null>(null);
/** Its width with letters of their usual size; 0 until it is known. */
const width = ref(0);
/** What the header's words take: a sentence needs more than two lines. */
const words = ref<HTMLElement | null>(null);
const tall = ref(0);
const gems = computed(() => !!props.lines || props.rows.some((r) => r.gem));
const size = computed(() => {
  const dpr = window.devicePixelRatio || 1;
  const row = props.column.row / dpr;
  const middles = props.rows.map(({ label: l }) => (l.y + l.height / 2) / dpr);
  const letter = props.column.size ? props.column.size / dpr : row * 0.3;
  const header = Math.max(HEADER * letter, tall.value + 0.6 * letter);
  const around = (PANE / 2) * row + MARGIN * letter;
  const top = Math.max(0, Math.min(...middles) - around - header);
  return { x: props.column.x / dpr, left: props.column.left / dpr, row, letter, middles, header, top, height: Math.max(...middles) + around - top };
});
/** Beside the window, smaller if the game ends close to it; else before the rewards: never over them. */
const beside = computed(() => {
  const { x, left } = size.value;
  const room = window.innerWidth - x - 2;
  return !width.value || (!props.column.before && (room >= width.value * SMALLEST || room >= left));
});
const place = computed(() => {
  const { x, left, top, height } = size.value;
  const room = window.innerWidth - x - 2;
  const scale = width.value ? Math.max(0.3, Math.min(1, (beside.value ? room : left) / width.value)) : 1;
  const letter = size.value.letter * scale;
  return {
    left: `${beside.value ? x : Math.max(0, left - width.value * scale)}px`, visibility: width.value ? undefined : "hidden",
    top: `${top}px`, height: `${height}px`, fontSize: `${letter}px`,
    ...(gems.value ? { width: `${letter * ANSWERS}px` } : { minWidth: `${letter * 12}px` }),
    "--best": "var(--accent)", ...props.colors,
  } as Record<string, string>;
});
async function measure() {
  width.value = tall.value = 0;
  await nextTick();
  width.value = Math.ceil(panel.value?.offsetWidth ?? 0);
  await nextTick();
  tall.value = words.value?.offsetHeight ?? 0;
  await nextTick();
  emit("placed");
}
onMounted(measure);
// Another read: not an answer to one of its buttons.
watch(() => props.column, measure);
</script>

<template>
  <section ref="panel" class="panel column" :class="{ 'see-through': glass < 1, own: colors.background, arrows: lines, right: !beside }" :style="place">
    <header class="item-head" :style="{ height: `${size.header}px` }">
      <div ref="words">
        <h2>{{ column.title }} <span v-if="column.tag && !column.tagBelow" class="badge">{{ column.tag }}</span></h2>
        <p :class="{ sentence: !column.tag }">{{ lines && rows.some((r) => r.gem) ? `${t("≈ asked by sellers")} · ${column.note}` : column.note }} <span v-if="column.tag && column.tagBelow" class="badge">{{ column.tag }}</span></p>
        <div v-if="all" :ref="keep('all')" class="all" :class="{ press: all.press, hover: all.press && hovered === 'all' }" :role="all.press ? 'button' : undefined">{{ all.text }}</div>
      </div>
    </header>
    <template v-for="({ id, label: l, gem }, i) in rows" :key="id">
    <svg v-if="lines" class="arrow" aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" :class="{ best: lines[i]!.best, press: gem?.press, hover: gem?.press && hovered === id }" :style="{ top: `${size.middles[i]! - size.top - (size.row * PANE) / 2}px`, height: `${size.row * PANE}px` }"><path d="M7.5 1H99.5V99H7.5L0.5 50Z" vector-effect="non-scaling-stroke" /></svg>
    <div
      :ref="gem && keep(id)"
      class="pane"
      :data-large="column.size ? '' : undefined"
      :class="lines ? { line: true, best: lines[i]!.best, good: lines[i]!.good, says: lines[i]!.answer, press: gem?.press, hover: gem?.press && hovered === id } : gem ? { gem: true, press: gem.press, hover: gem.press && hovered === id, asked: gem.asked, muted: !gem.press && !gem.asked } : { muted: l.muted, best: l.best }"
      :role="gem?.press ? 'button' : undefined"
      :style="{ top: `${size.middles[i]! - size.top - (size.row * PANE) / 2}px`, height: `${size.row * PANE}px` }"
    >
      <template v-if="lines"><span class="what"><span>{{ lines[i]!.name }}</span><small v-if="lines[i]!.sub">{{ lines[i]!.sub }}</small></span><span class="price"><span>{{ lines[i]!.price }}</span><small v-if="lines[i]!.notes">{{ lines[i]!.notes }}</small></span></template>
      <template v-else-if="gem"><span class="answer"><span>{{ gem.text }}</span><small v-if="gem.more">{{ gem.more }}</small></span></template>
      <template v-else><span v-if="l.best" class="star" aria-hidden="true">★</span><span class="text">{{ l.text }}<small v-if="l.detail">{{ l.detail }}</small></span><span v-if="!column.size" class="unit"><img v-if="l.icon" :src="l.icon" alt="" /></span></template>
    </div>
    </template>
  </section>
</template>

<style scoped>
.panel { position: absolute; box-sizing: border-box; padding: 0.4em; background: var(--lead); border: 1px solid var(--edge); border-radius: 16px; line-height: 1.25; color: var(--text); --actions-room: 6em; }
/* As the overlay: letters keep a dark edge over a bright scene. */
.panel.see-through { text-shadow: 0 0 2px var(--edge-ink), 0 0 3px var(--edge-ink), 0 1px 2px var(--edge-ink); }
.panel .badge { text-shadow: none; }
.panel .item-head { position: relative; isolation: isolate; box-sizing: border-box; display: flex; flex-direction: column; justify-content: center; padding: 0 0.7em; border-radius: 12px 12px 5px 5px; white-space: nowrap; }
h2, p { display: flex; justify-content: space-between; align-items: center; gap: 0.6em; margin: 0; }
h2 { font-size: 1.05em; }
/* It never makes the panel wider. */
p.sentence { width: 0; min-width: 100%; white-space: normal; }
p { color: var(--text2); font-size: 0.85em; }
.panel .pane { position: absolute; left: 0.4em; right: 0.4em; box-sizing: border-box; display: flex; align-items: center; justify-content: flex-end; padding: 0 0.6em; font-size: 1.05em; font-weight: 600; white-space: nowrap; }
/* The Runeshape column: a box for each reward, pointing at it. Box and arrow are one shape, behind the texts. */
.panel .pane.line { left: 1.15em; justify-content: space-between; gap: 0.8em; padding: 0 0.7em 0 0.35em; border: none; border-radius: 0; background: none; box-shadow: none; font-size: 1em; line-height: 1.15; }
.arrow { position: absolute; left: -0.45em; width: calc(100% + 0.05em); overflow: visible; }
.arrow path { fill: var(--pane); stroke: var(--line2); stroke-width: 1px; stroke-linejoin: round; }
.arrow.best path { stroke: var(--best); stroke-width: 2px; }
.arrow.press path { fill: var(--btn); stroke: var(--accent); }
.arrow.press.hover path { fill: var(--btn-hover); stroke-width: 2.5px; }
.panel .pane.line.press, .panel .pane.line.press.hover { background: none; box-shadow: none; }
/* Before the rewards: the other way. */
.right .arrow { left: 0.4em; transform: scaleX(-1); }
.panel.right .pane.line { left: 0.4em; right: 1.15em; padding: 0 0.35em 0 0.7em; }
.what, .price { display: flex; flex-direction: column; min-width: 0; }
.what { flex: 0 1 auto; }
.price { flex: 0 0 auto; max-width: 62%; align-items: flex-end; text-align: right; font-size: 1.15em; font-weight: 800; color: var(--text2); }
.line.says .price { font-size: 1em; font-weight: 600; white-space: normal; }
.what > *, .price small { overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
.line small { font-size: 0.8em; font-weight: 400; color: var(--text2); white-space: nowrap; }
.price small { font-size: 0.7em; }
.line.says .price small { font-size: 0.8em; }
.line.good .price, .line.press .price { color: var(--text); }
.line.best .price { color: var(--best); }
.panel .pane.line.best { box-shadow: none; font-weight: 600; color: var(--text); }
.all { box-sizing: border-box; height: 1.75em; margin: 0.3em 0; display: flex; align-items: center; justify-content: center; border-radius: 0.5em; font-size: 0.94em; font-weight: 600; color: var(--muted); }
.all.press { color: var(--text); background: var(--btn); box-shadow: inset 0 0 0 1.5px var(--accent); }
.all.press.hover { background: var(--btn-hover); box-shadow: inset 0 0 0 3px var(--accent); }
.pane.muted { color: var(--muted); font-weight: 400; }
.panel .pane.muted:not([data-large]) { font-size: 0.9em; }
.panel .pane.best { color: var(--best); font-weight: 800; box-shadow: inset 0 0 0 2px var(--best); }
.panel .pane[data-large] { padding: 0 0.7em; font-size: 1.35em; }
.star { margin-right: auto; }
.text { display: flex; flex-direction: column; align-items: flex-end; }
.text small { color: var(--text2); font-size: 0.63em; font-weight: 400; }
.unit { display: flex; justify-content: center; width: 1.5em; margin-left: 0.35em; }
.unit img { height: 1.2em; }
/* A gem's answer, on as many lines as its pane has: what is longer is cut there. */
.panel .pane.gem { overflow: hidden; font-size: 0.94em; line-height: 1.12; }
.answer { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden; text-align: right; white-space: normal; }
.answer small { display: block; font-size: 0.8em; font-weight: 400; color: var(--text2); }
.panel .pane.press { background: var(--btn); box-shadow: inset 0 0 0 1.5px var(--accent); }
.panel .pane.press.hover { background: var(--btn-hover); box-shadow: inset 0 0 0 3px var(--accent); }
/* Asked by sellers: not one of poe.ninja's prices, which the header names. */
.panel .pane.asked { box-shadow: inset 0 0 0 1px var(--muted); font-style: italic; }
.asked small { font-style: normal; }
/* The art of the header stays under its word "Experimental": the age of the prices is read on a calm ground. */
.panel .item-head, .panel.see-through .item-head::before { background: linear-gradient(90deg, var(--head) 0 66%, transparent 140%), var(--head-art) var(--head-art-place) / var(--head-art-size) no-repeat, var(--head); }
:root[data-theme="slate"] .panel .item-head::after, :root[data-theme="stained-slate"] .panel.see-through .item-head::before, :root[data-theme="slate"] .panel.see-through .item-head::before { background: none; box-shadow: none; }
:root[data-theme$="slate"] .panel .item-head { background: none; }
:root[data-theme="stained-slate"] .panel .item-head::after { width: 7.5em; }
/* The background chosen, in every theme: no stone, no art under the texts. */
.panel.own { text-shadow: 0 0 2px var(--edge-ink), 0 0 3px var(--edge-ink); }
.panel.own .item-head { background: var(--pane); text-shadow: inherit; }
.panel.own h2 { text-shadow: inherit; }
.panel.own .item-head::before, .panel.own .item-head::after { content: none !important; }
/* LazyTrader 2's Wraeclast: thin lines, and gold on the best price alone. */
:root[data-theme^="wraeclast"] .column.arrows {
  border-color: var(--line);
  /* Its arrows go past its edge, so nothing is clipped: the header stops at the edge itself. */
  .item-head { background: var(--band); box-shadow: 0 -0.4em 0 0.4em var(--band); }
  .badge { padding: 0; background: none; color: var(--muted); font-family: var(--font); font-size: 0.8em; font-weight: 400; }
  .arrow path { stroke: var(--line); }
  .arrow.best path { stroke: var(--best); stroke-width: 1.25px; }
  .arrow.press path { stroke: var(--line2); }
  .arrow.press.hover path { stroke: var(--text2); stroke-width: 1.25px; }
  .price { font-weight: 600; }
  .all.press { box-shadow: inset 0 0 0 1px var(--line2); }
  .all.press.hover { box-shadow: inset 0 0 0 1px var(--text2); }
}
</style>
