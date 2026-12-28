<script setup lang="ts">
// LazyTrader 2 (admin): the order book read from the screen (Alt+X), read-only: what the OCR saw,
// to compare with the game. Rows it couldn't trust are struck out, with why.
import { computed, onMounted } from "vue";
import { t } from "../i18n";
import { thousands, type BookLevel, type BookRead } from "../book";

const props = defineProps<{ read: BookRead }>();
const emit = defineEmits<{ layout: [] }>();
onMounted(() => emit("layout"));

const sides = computed(() =>
  props.read.book
    ? [
        { title: "Available Trades", mark: "‹", levels: props.read.book.available },
        { title: "Competing Trades", mark: "›", levels: props.read.book.competing },
      ]
    : [],
);
const rowTitle = (l: BookLevel) =>
  l.rejected ? `${t(l.rejected)}\n${t("Read: {raw}", { raw: l.raw })}` : l.tail ? t("Beyond the levels shown, in total.") : undefined;
</script>

<template>
  <section class="book">
    <header>
      <h2>{{ t("Order book") }}</h2>
      <span class="time">{{ read.readAt }}</span>
    </header>
    <p v-if="read.reading" class="muted">{{ t("Reading…") }}</p>
    <p v-if="read.error" class="error">{{ t(read.error) }}</p>
    <template v-if="read.book">
      <p class="pair">
        {{ t("I want") }} <b>{{ read.book.want || "?" }}</b> · {{ t("I have") }} <b>{{ read.book.have || "?" }}</b>
      </p>
      <p v-if="read.book.rejected" class="error">{{ t(read.book.rejected) }}</p>
      <div class="sides">
        <table v-for="side in sides" :key="side.title">
          <caption>{{ t(side.title) }}</caption>
          <thead>
            <tr><th>{{ t("Ratio") }}</th><th>{{ t("Stock") }}</th></tr>
          </thead>
          <tbody>
            <tr v-for="(l, i) in side.levels" :key="i" :class="{ tail: l.tail, rejected: !!l.rejected }" :title="rowTitle(l)">
              <td class="ratio">{{ l.tail ? `${side.mark} ` : "" }}{{ l.ratio }}</td>
              <td>{{ thousands(l.stock) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
    <p v-if="read.file" class="file">{{ t("Saved for measurement: {file}", { file: read.file }) }}</p>
  </section>
</template>

<style scoped>
.book { padding: 0.2rem 0.1rem; }
header { display: flex; align-items: baseline; gap: 0.6rem; }
h2 { margin: 0; font-size: 1em; color: var(--text); }
.time { color: var(--muted); font-size: 0.85em; }
.pair { margin: 0.3rem 0; color: var(--text2); }
.pair b { color: var(--text); }
.sides { display: flex; flex-wrap: wrap; gap: 1.2rem; }
table { border-collapse: collapse; font-variant-numeric: tabular-nums; }
caption { text-align: left; color: var(--accent); font-size: 0.85em; padding-bottom: 0.15rem; }
th { color: var(--muted); font-weight: normal; font-size: 0.8em; text-align: right; padding: 0 0.4rem; }
td { text-align: right; padding: 0.05rem 0.4rem; color: var(--text); white-space: nowrap; }
td.ratio { max-width: 14em; overflow: hidden; text-overflow: ellipsis; }
tr.tail td { color: var(--muted); }
tr.rejected td { color: var(--bad); text-decoration: line-through; }
tr[title] { cursor: help; }
.error { color: var(--bad); margin: 0.3rem 0; }
.muted { color: var(--muted); }
.file { margin: 0.4rem 0 0; color: var(--line2); font-size: 0.8em; }
</style>
