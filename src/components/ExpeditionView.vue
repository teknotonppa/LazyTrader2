<script setup lang="ts">
// Alt + B on the Atlas' Uncharted Waters: the tier, zone and description of each island rumour read, in the order
// of the screen. A line that could be two rumours, or none, is said not to be recognised: never guessed.
import { computed, inject, nextTick, onMounted, watch } from "vue";
import { bestRumours, expeditionEntries, readRumour, type ExpeditionEdits } from "../item/expedition";
import { OPEN_OPTIONS } from "../options-place";
import { t } from "../i18n";

const props = defineProps<{
  /** Every read of each rumour, from the top. */
  rows: string[][];
  edits?: ExpeditionEdits;
  /** An item to go back to. */
  back?: boolean;
}>();
const emit = defineEmits<{ back: []; layout: [] }>();
const openOptions = inject(OPEN_OPTIONS, undefined);

const rumours = computed(() => {
  const entries = expeditionEntries(props.edits);
  return props.rows.map((reads) => readRumour(reads, entries));
});
const best = computed(() => bestRumours(rumours.value));
const unknown = computed(() => rumours.value.some((r) => !r.entry));

watch(rumours, () => nextTick(() => emit("layout")));
onMounted(() => nextTick(() => emit("layout")));
</script>

<template>
  <section class="expedition-read">
    <header class="item-head">
      <h2>{{ t("Island rumours") }}</h2>
      <p class="experimental">{{ t("Experimental OCR: a line may be missed or misread") }}</p>
    </header>
    <ul v-if="rumours.length">
      <li v-for="(r, i) in rumours" :key="i" :class="{ best: best.has(i), unknown: !r.entry }">
        <span class="grade" :data-tier="r.entry?.tier">{{ r.entry?.tier ?? "?" }}</span>
        <span v-if="r.entry" class="body">
          <span class="title"><strong>{{ r.entry.name }}</strong> <span v-if="best.has(i)" class="badge">★ {{ t(unknown ? "Best of those recognised" : "Best") }}</span></span>
          <span v-if="r.entry.detail" class="detail">{{ r.entry.detail }}</span>
          <span v-if="r.entry.text" class="text">{{ r.entry.text }}</span>
        </span>
        <span v-else class="body">
          <strong>{{ t("Rumour not recognised") }}</strong>
          <span class="text">{{ t("Read on screen: “{text}”", { text: r.text }) }}</span>
        </span>
      </li>
    </ul>
    <p v-else class="pane">{{ t("Uncharted Waters is open, but no rumour could be read. Press the shortcut again.") }}</p>
    <footer class="actions">
      <button v-if="back" @click="emit('back')">{{ t("Back to the item") }}</button>
      <button class="options" @click="openOptions?.(t('Island rumours'))">{{ t("Change the tiers and descriptions") }}</button>
    </footer>
  </section>
</template>

<style scoped>
.expedition-read { display: flex; flex-direction: column; gap: 0.25em; }
.item-head { margin: 0; }
h2 { font-size: calc(var(--u) * 1.3); }
p { margin: 0; }
.experimental { font-size: calc(var(--u) * 0.87); }
ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.25em; }
li { display: flex; gap: 0.7em; align-items: flex-start; padding: 0.45em 0.7em; background: var(--pane); border-radius: 5px; }
li.best { box-shadow: inset 0 0 0 2px var(--accent); }
.body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 0.1em; overflow-wrap: anywhere; }
.grade { font-size: calc(var(--u) * 1.25); }
.detail { color: var(--accent); font-weight: 600; }
.text { color: var(--text2); font-size: calc(var(--u) * 0.93); line-height: 1.35; }
.actions { display: flex; flex-wrap: wrap; gap: 0.25em; }
.actions button { padding: 0.5em 0.9em; }
</style>
