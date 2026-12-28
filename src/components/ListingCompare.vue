<script setup lang="ts">
// LazyTrader 2's price panel: an opened listing against the copied item, on request. Read from the
// answer already here: nothing is sent to the trade site.
import { computed, nextTick, ref } from "vue";
import ItemCompare from "./ItemCompare.vue";
import { t } from "../i18n";
import { compareListing } from "../item/compare-listing";
import { itemScore, type ItemRules } from "../item/item-rules";
import { listingAsItem, type ListingCopy } from "../item/listing-copy";
import type { ParsedItem } from "../item/parser";
import { modData } from "../mod-data";

const props = defineProps<{
  copy: ListingCopy;
  item: ParsedItem;
  /** The listing's gear score, as on its row (undefined: the score is off). */
  score?: number;
  rules?: ItemRules;
}>();
const emit = defineEmits<{ layout: [] }>();
const open = ref(false);
function toggle() {
  open.value = !open.value;
  nextTick(() => emit("layout"));
}
const result = computed(() => (open.value ? compareListing(listingAsItem(props.copy, modData), props.item, modData) : undefined));
const scores = computed(() =>
  open.value && props.rules && props.score !== undefined ? { here: props.score, mine: itemScore(props.item, modData, props.rules).total } : undefined,
);
</script>

<template>
  <button
    type="button" class="compare-button" :class="{ on: open }" :aria-expanded="open"
    :title="t('Compare this listing with the item you copied: what you gain and lose by taking it.')" @click="toggle()"
  >⇄ {{ t("Compare with my item") }}</button>
  <ItemCompare
    v-if="result" class="against" :here="t('This listing')" :mine="t('Your item: {name}', { name: item.name || item.baseType })"
    :scores="scores" :rows="result.rows" :effects="result.effects"
  >
    <p v-if="!result.effects.length && !result.unread.length && result.rows.every((r) => !r.diff)" class="none">{{ t("No difference between these two items.") }}</p>
    <div v-if="result.unread.length" class="unread">
      <b>{{ t("Not compared: lines of your item LazyPoe2 doesn't recognise. A gain above can be one of them.") }}</b>
      <p v-for="(line, i) in result.unread" :key="i">{{ line }}</p>
    </div>
    <p class="manual">{{ t("The difference is this listing − your item. Defences and DPS are those at 20% quality while the item can still be improved. Nothing here says which one is better for your character.") }}</p>
  </ItemCompare>
</template>

<style scoped>
.compare-button {
  margin-top: 0.4em; padding: 0.1rem 0.5rem; background: var(--raised); color: var(--text2); border: 1px solid var(--line); border-radius: 4px;
  cursor: pointer; font: inherit; font-size: 0.9em;
}
.compare-button:hover, .compare-button.on { border-color: var(--good); color: var(--good); }
.against { margin-top: 0.4em; padding-top: 0.35em; border-top: 1px solid var(--line); }
.against .none { color: var(--good); font-weight: 600; }
.against .unread { margin-top: 0.4em; color: var(--warn); }
</style>
