<script setup lang="ts">
// The marks of one waystone stat for the active profile: good and best from a value, dangerous and brick in a range.
// The same boxes in the options' table (Options → Map check) and in the map check's own menu. Each keystroke saves.
import { ref, watch } from "vue";
import type { StatMarks, StatRange } from "../settings";
import { STAT_ICONS, type StatMark } from "../item/waystone-stats";
import { t } from "../i18n";

const props = defineProps<{
  marks: StatMarks;
  /** The stat, for screen readers. */
  name: string;
  percent: boolean;
  /** The names of the marks beside their boxes; without it, a table's columns say them, unless it is too narrow for them. */
  named?: boolean;
}>();
const emit = defineEmits<{ change: [marks: StatMarks] }>();

const MARKS: { mark: StatMark; title: string; ends: ("" | "from" | "to")[] }[] = [
  { mark: "good", title: "Good from", ends: [""] },
  { mark: "best", title: "Best from", ends: [""] },
  { mark: "danger", title: "Dangerous", ends: ["from", "to"] },
  { mark: "brick", title: "Brick", ends: ["from", "to"] },
];
/** The boxes' text as typed: a save coming back while typing doesn't change it. */
const texts = ref<Record<string, string>>({});
const root = ref<HTMLElement>();
function load({ good, best, danger, brick }: StatMarks) {
  const text = (n: number | null | undefined) => (n == null ? "" : String(n));
  texts.value = { good: text(good || null), best: text(best || null), dangerfrom: text(danger?.from), dangerto: text(danger?.to), brickfrom: text(brick?.from), brickto: text(brick?.to) };
}
load(props.marks);
watch(
  () => props.marks,
  (marks) => {
    if (!root.value?.contains(document.activeElement)) load(marks);
  },
);

/** A whole number of 0 or more; null: empty. */
const parse = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text) : null);
function edit(mark: StatMark, end: string, text: string) {
  texts.value[mark + end] = text;
  const range: StatRange = { from: parse(texts.value[mark + "from"] ?? ""), to: parse(texts.value[mark + "to"] ?? "") };
  emit("change", { [mark]: end ? range : (parse(text) ?? 0) });
}
const typed = (event: Event) => (event.target as HTMLInputElement).value;
const TITLES = { "": "From this value (empty or 0: never)", from: "From this value (empty: no lower limit)", to: "To this value (empty: no upper limit)" };
</script>

<template>
  <span ref="root" class="stat-limits" :class="{ named }">
    <span v-for="m in MARKS" :key="m.mark" class="cell" :class="m.mark">
      <span class="mark-name">{{ STAT_ICONS[m.mark] }} {{ t(m.title) }}</span>
      <span class="boxes">
        <template v-for="end in m.ends" :key="end">
          <input
            type="text"
            inputmode="numeric"
            :value="texts[m.mark + end]"
            :placeholder="end ? t(end === 'from' ? 'min' : 'max') : '0'"
            :title="t(TITLES[end])"
            :aria-label="`${name}, ${t(m.title)}: ${t(TITLES[end])}`"
            @input="edit(m.mark, end, typed($event))"
          />
        </template>
        <span v-if="percent" class="unit">%</span>
      </span>
    </span>
  </span>
</template>

<style scoped>
/* In the options' table, each mark is a cell of the table's own grid. */
.stat-limits:not(.named) { display: contents; }
.stat-limits:not(.named) .mark-name { display: none; color: var(--text2); font-size: calc(var(--u) * 0.87); }
@container (max-width: 46em) {
  .stat-limits:not(.named) .cell { display: grid; gap: 0.1em; }
  .stat-limits:not(.named) .mark-name { display: block; }
}
.named { display: grid; grid-template-columns: auto 1fr; gap: 0.3em 0.9em; align-items: center; }
.named .cell { display: contents; }
.boxes { display: inline-flex; align-items: center; gap: 0.25em; white-space: nowrap; }
input { width: 3.4em; padding: 0.1em 0.25em; text-align: center; font-size: calc(var(--u) * 0.92); }
.unit { color: var(--text2); }
</style>
