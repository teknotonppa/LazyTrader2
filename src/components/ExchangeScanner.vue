<script setup lang="ts">
// Admin (LazyTrader 2): currencies whose price differs between the Exalted, Chaos and Divine
// markets over the last hours (GGG's public Currency Exchange API). What to look at in the game's
// book, never what to trade without checking it.
import { computed, watch } from "vue";
import { t } from "../i18n";
import { byGold, exchangeState, fees, flipEconomics, refreshExchange, resetExchange, setFee, type Base } from "../exchange";

/** The league setting ("" = the current softcore trade league); resolved when Refresh is pressed. */
const props = defineProps<{ league: string }>();
// The list belongs to one league: another one empties it.
watch(
  () => props.league,
  (setting) => {
    if (setting !== exchangeState.setting) resetExchange(setting);
  },
  { immediate: true },
);
const UNIT: Record<Base, string> = { exalted: "ex", chaos: "c", divine: "div" };
const CONFIDENCE = { high: "high", medium: "medium", low: "low" } as const;
const price = (n: number) => (n >= 10 ? n.toFixed(1) : n >= 1 ? n.toFixed(2) : n.toPrecision(2));
/** The end of the newest hour stored ("21:00"). */
const until = (hour: number) => new Date((hour + 3600) * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
/** The list with each flip's gold, the best Exalted per gold first. */
const rows = computed(() => byGold(exchangeState.candidates, fees).map((c) => ({ c, e: flipEconomics(c, fees) })));
const typed = (event: Event) => Number((event.target as HTMLInputElement).value);
</script>

<template>
  <div class="exchange">
    <p class="bar">
      <button :disabled="exchangeState.busy" @click="refreshExchange(props.league)">
        {{ t(exchangeState.busy ? "Fetching hours…" : "Refresh") }}
      </button>
      <span v-if="exchangeState.latestHour !== null" class="muted">
        {{ t("Trades up to {time} ({league})", { time: until(exchangeState.latestHour), league: exchangeState.league }) }}
      </span>
    </p>
    <p v-if="exchangeState.error" class="error">{{ exchangeState.error }}</p>
    <p v-if="!exchangeState.candidates.length && !exchangeState.error" class="muted">
      {{ t(exchangeState.latestHour !== null ? "No price gaps in the last 6 hours." : "No candidates yet: press Refresh.") }}
    </p>
    <div v-else-if="exchangeState.candidates.length" class="scroll">
    <table>
      <thead>
        <tr>
          <th>{{ t("Item") }}</th>
          <th>{{ t("Buy with") }}</th>
          <th>{{ t("Sell for") }}</th>
          <th>{{ t("Gap") }}</th>
          <th :title="t('Hours the gap held, of the hours both markets traded')">{{ t("Held") }}</th>
          <th :title="t('Gold of one item\'s flip from Exalted back to Exalted: the item, the currency it sells for, and Exalted asked for with that currency')">{{ t("Gold") }}</th>
          <th :title="t('Exalted gained per 1 000 gold spent: gold is what limits these flips')">{{ t("Ex / 1k gold") }}</th>
          <th>{{ t("Confidence") }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="{ c, e } in rows" :key="c.id" :class="c.confidence">
          <td :title="c.id">{{ c.name }}</td>
          <td>
            {{ price(c.buyPrice) }} {{ UNIT[c.buyIn] }}<span v-if="c.buyIn !== 'exalted'" class="muted"> ≈ {{ price(c.buyPriceEx) }} ex</span>
          </td>
          <td>
            {{ price(c.sellPrice) }} {{ UNIT[c.sellIn] }}<span v-if="c.sellIn !== 'exalted'" class="muted"> ≈ {{ price(c.sellPriceEx) }} ex</span>
          </td>
          <td>+{{ Math.round(c.gap * 100) }} %</td>
          <td :title="t('Units traded an hour: buy market / sell market') + `: ${Math.round(c.buyUnitsPerHour)} / ${Math.round(c.sellUnitsPerHour)}`">{{ c.held }}/{{ c.hours }} h</td>
          <td v-if="e.gold !== undefined" :title="t('+{profit} ex per item', { profit: price(e.profitEx) })">{{ Math.round(e.gold).toLocaleString() }}</td>
          <td v-else>
            <input
              class="fee"
              type="number"
              min="0"
              :placeholder="`${e.missing}?`"
              :title="t('Gold per {name} asked for, as the game shows it before you place an order', { name: e.missing! })"
              @change="setFee(e.missing!, typed($event))"
            />
          </td>
          <td>{{ e.exPer1000Gold !== undefined ? price(e.exPer1000Gold) : "–" }}</td>
          <td>{{ t(CONFIDENCE[c.confidence]) }}</td>
        </tr>
      </tbody>
    </table>
    </div>
  </div>
</template>

<style scoped>
.bar { display: flex; gap: 0.6rem; align-items: center; }
.muted { opacity: 0.8; }
.scroll { overflow-x: auto; }
table { width: 100%; border-collapse: collapse; font-size: 0.85em; }
th, td { text-align: left; padding: 0.2rem 0.4rem; border-bottom: 1px solid rgba(255, 255, 255, 0.08); }
th { opacity: 0.7; font-weight: normal; }
td { white-space: nowrap; }
td:first-child { white-space: normal; }
.fee { width: 9rem; font-size: 0.9em; }
tr.high td:last-child { color: #8fd6a8; }
tr.medium td:last-child { color: #f0a65a; }
tr.low td:last-child { opacity: 0.6; }
</style>
