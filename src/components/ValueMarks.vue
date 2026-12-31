<script setup lang="ts">
// The item check's three marks on an implicit (⛔ low, ⚠ fair, ★ good), as TierMarks for a prefix or
// a suffix. An implicit has no tier: each mark takes the values it is for ("from" and "to" boxes, an
// empty one has no limit) and its gear score points. Without a range to choose from, one mark at most
// and one number of points, whatever the value. No points unless typed. Each keystroke saves.
import { ref, watch } from "vue";
import { GRADES, type Grade, type RuleRanges, type ValueMark, type ValueMarks } from "../item/item-rules";
import { t } from "../i18n";

const props = defineProps<{
  ranges?: RuleRanges;
  /** The marks go by the value; otherwise one colour for any value. */
  byValue: boolean;
  /** What this item's implicit can roll, and which end is the better one: a help, not a limit. */
  roll?: [number, number];
  higherBetter?: boolean;
}>();
const emit = defineEmits<{ change: [ranges: RuleRanges] }>();

const ICONS: Record<Grade, string> = { low: "⛔", fair: "⚠", good: "★" };
const TITLES: Record<Grade, string> = {
  low: "Red: values too low for this build",
  fair: "Orange: fair values",
  good: "Green: the values you want",
};
type Box = "from" | "to" | "points";
const BOXES: Box[] = ["from", "to", "points"];

/** Our own copy, changed at once: a click right after typing builds on it, not on the saved rule. */
const current = ref<ValueMarks>({});
/** The boxes' text, as typed. */
const texts = ref<Record<Grade, Record<Box, string>>>({ low: blank(), fair: blank(), good: blank() });
const scoreText = ref("");
const root = ref<HTMLElement>();
function blank(): Record<Box, string> {
  return { from: "", to: "", points: "" };
}
function load(r: RuleRanges | undefined) {
  current.value = { ...r?.values };
  scoreText.value = r?.score != null ? String(r.score) : "";
  for (const g of GRADES) for (const box of BOXES) texts.value[g][box] = String(r?.values?.[g]?.[box] ?? "");
}
load(props.ranges);
// The saved rule came back (or another one is shown): reload, unless the user is typing here.
watch(
  () => props.ranges,
  (r) => {
    if (!root.value?.contains(document.activeElement)) load(r);
  },
);

const parse = (v: string) => {
  const n = Number(v.trim().replace(",", "."));
  return v.trim() && Number.isFinite(n) ? n : null;
};
const save = () => emit("change", { values: current.value, score: parse(scoreText.value) });
function toggle(g: Grade) {
  const on = !current.value[g];
  texts.value[g] = blank();
  // One colour whatever the value: another mark takes its place.
  current.value = { ...(props.byValue ? current.value : {}), [g]: on ? {} : null };
  save();
}
/** A box typed in (turns the mark on). */
function edit(g: Grade, box: Box, value: string) {
  texts.value[g][box] = value;
  const mark: ValueMark = Object.fromEntries(BOXES.map((b) => [b, parse(texts.value[g][b])]));
  current.value = { ...current.value, [g]: mark };
  save();
}
function editScore(value: string) {
  scoreText.value = value;
  save();
}
const typed = (event: Event) => (event.target as HTMLInputElement).value;
</script>

<template>
  <span ref="root" class="value-marks">
    <span v-if="roll" class="roll">{{ t("Can roll {from} to {to} here", { from: roll[0], to: roll[1] }) }}<template v-if="higherBetter !== undefined"> · {{ t(higherBetter ? "higher is better" : "lower is better") }}</template></span>
    <span v-for="g in GRADES" :key="g" class="mark" :class="[g, { on: current[g] }]">
      <button type="button" :title="t(TITLES[g])" :aria-pressed="!!current[g]" @click.stop="toggle(g)">{{ ICONS[g] }}</button>
      <template v-if="byValue">
        <input type="text" inputmode="decimal" :value="texts[g].from" :placeholder="t('min')" :title="t('From this value (empty: no lower limit)')" @input="edit(g, 'from', typed($event))" />
        <input type="text" inputmode="decimal" :value="texts[g].to" :placeholder="t('max')" :title="t('To this value (empty: no upper limit)')" @input="edit(g, 'to', typed($event))" />
        <input type="text" inputmode="decimal" class="points" :value="texts[g].points" :placeholder="t('pts')" :title="t('Gear score: points of these values. Empty: those of any value.')" @input="edit(g, 'points', typed($event))" />
      </template>
    </span>
    <span class="score" :class="{ on: scoreText }">
      <span v-if="byValue" class="any">{{ t("any value") }}</span>
      <input type="text" inputmode="decimal" class="points" :value="scoreText" :placeholder="t('{n} pts', { n: 0 })" :title="t('Gear score: points of this implicit, whatever its value. None when empty.')" @input="editScore(typed($event))" />
    </span>
  </span>
</template>

<style scoped>
.value-marks { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 0.35em 0.7em; flex: 0 1 auto; max-width: 100%; }
.roll { flex-basis: 100%; color: var(--text2); font-size: calc(var(--u) * 0.87); }
.score, .mark { display: inline-flex; align-items: center; gap: 0.15em; }
.any { color: var(--text2); font-size: calc(var(--u) * 0.87); margin-right: 0.2em; }
input { text-align: center; padding: 0.05em 0.15em; font-size: calc(var(--u) * 0.87); }
.mark input { width: 2.9em; }
.mark input.points, .score input { width: 3.6em; }
.mark input.points { margin-left: 0.15em; }
.score.on input { border-color: var(--sel); font-weight: 700; }
.mark button { min-width: 2em; padding: 0.1em 0.25em; background: var(--field); box-shadow: inset 0 0 0 1px var(--line2); line-height: 1.3; }
.mark:not(.on) button { filter: grayscale(1); color: var(--muted); }
/* A mark that is on: its pane, a thick rim, and its own sign (as in TierMarks). */
.mark.low.on button { background: var(--bad-pane); box-shadow: inset 0 0 0 2px var(--bad-line); color: var(--bad-text); }
.mark.fair.on button { background: var(--warn-pane); box-shadow: inset 0 0 0 2px var(--warn); color: var(--warn); }
.mark.good.on button { background: var(--good-pane); box-shadow: inset 0 0 0 2px var(--good-line); color: var(--good); }
.mark.on input { border-color: var(--muted); }
</style>
