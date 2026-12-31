<script setup lang="ts">
// Why the trade site gave no price. When it asks to wait, the seconds left are counted down; at the
// end it only says so: the user searches again, nothing is sent by itself.
// Refused as too heavy: why, and the way to the login's setting and to the trade site.
import { computed, inject } from "vue";
import AppIcon from "./AppIcon.vue";
import { t } from "../i18n";
import { OPEN_OPTIONS } from "../options-place";
import { HEAVY, isHeavy, waitEnd } from "../item/listing";
import { useClock } from "../clock";

/** From errorText(). Key it by its text: a new wait starts a new countdown. */
const props = defineProps<{ error: string }>();
/** The same search on the trade site. */
const emit = defineEmits<{ site: [] }>();
const openOptions = inject(OPEN_OPTIONS, undefined);
const heavy = isHeavy(props.error);
const end = waitEnd(props.error);
const now = useClock(1000, (time) => end === undefined || time >= end);
const left = computed(() => (end === undefined ? 0 : Math.max(0, Math.ceil((end - now.value) / 1000))));
const text = computed(() => {
  if (!left.value) return t("The wait asked by the trade site is over: you can search again.");
  if (left.value < 60) return t("The trade site limits searches: try again in {secs} s.", { secs: left.value });
  return t("The trade site limits searches: try again in {min} min {secs} s.", { min: Math.floor(left.value / 60), secs: left.value % 60 });
});
</script>

<template>
  <div v-if="heavy" class="error note-bad heavy" role="alert">
    <p>{{ t(HEAVY[error]!) }}</p>
    <div class="ways">
      <button v-if="openOptions && error !== 'heavy:account'" type="button" class="to-login" @click="openOptions(t('Trade-site login'))"><AppIcon name="settings" /> {{ t("Open the login setting") }}</button>
      <button type="button" class="to-site" :title="t('Search on the trade site (opens your browser)')" @click="emit('site')">{{ t("Trade site") }} <AppIcon name="external-link" /></button>
    </div>
  </div>
  <p v-else-if="end === undefined" class="error note-bad" role="alert">{{ error }}</p>
  <p v-else class="error note-bad" role="timer">{{ text }}</p>
</template>

<style scoped>
.heavy p { margin: 0 0 0.45em; }
.ways { display: flex; flex-wrap: wrap; gap: 0.4em; }
</style>
