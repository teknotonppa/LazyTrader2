<script setup lang="ts">
// The gear score line of the item on screen, the same in the item check and the price check: the
// score, the potential of an unfinished item, then the verdict (the potential's when there is one).
import { t } from "../i18n";
import type { shownScore } from "../item/item-rules";
import { readable } from "../readable-color";

defineProps<{ score: NonNullable<ReturnType<typeof shownScore>> }>();
const POTENTIAL_HELP =
  "The score this item would have if its free slots were filled with modifiers as good, on average, as the ones it has. The verdict follows it. It is an estimate, not a promise of what crafting will give.";
</script>

<template>
  <p :style="{ color: readable(score.verdict?.color ?? 'var(--muted)') }">
    <b>{{ t("Gear score") }} {{ score.total }}</b><template v-if="score.potential"> · <b class="potential" :title="t(POTENTIAL_HELP)">{{ t("Potential {n} ({free} free)", { n: score.potential.total, free: score.potential.free }) }}</b></template><template v-if="score.verdict"> · {{ t(score.verdict.label) }}</template>
  </p>
</template>

<style scoped>
p { margin: 0; min-width: 0; overflow-wrap: anywhere; }
.potential { cursor: help; text-decoration: underline dotted 1px; text-underline-offset: 3px; }
</style>
