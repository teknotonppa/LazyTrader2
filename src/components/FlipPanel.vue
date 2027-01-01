<script setup lang="ts">
// LazyTrader 2: what to buy with a budget, from the last hours' prices (GGG's public Currency
// Exchange API). Estimates only: nothing is read from the game or sent to it, every order is the player's.
import { computed, watch } from "vue";
import { t } from "../i18n";
import { gameName } from "../i18n-game";
import { budget, exchangeState, fees, refreshExchange, resetExchange, setBudget } from "../exchange";
import { exchangePicture } from "../exchange-items";
import { planFlips } from "../flip-plan";

/** The league setting ("" = the current league), and the shortcut that reads the order book ("" = none: the admin's only). */
const props = defineProps<{ league: string; bookKey: string }>();
// The prices belong to one league: another one empties them.
watch(() => props.league, (setting) => { if (setting !== exchangeState.setting) resetExchange(setting); }, { immediate: true });

const ORB = { exalted: "Exalted Orb", chaos: "Chaos Orb", divine: "Divine Orb" } as const;
const CONFIDENCE = { high: "high", medium: "medium" } as const;
const TREND = { growing: "Gap growing", steady: "Gap steady", closing: "Gap closing" } as const;

const plan = computed(() => planFlips(exchangeState.flips, budget.exalted, budget.gold, fees));
const sum = (key: "cost" | "gold" | "profit") => plan.value.reduce((n, p) => n + p[key], 0);
const used = computed(() => ({ exalted: sum("cost"), gold: sum("gold"), profit: sum("profit") }));
/** "7 × Chaos Orb + 1 × Divine Orb" */
const received = computed(() =>
  (["divine", "chaos"] as const)
    .map((base) => ({ base, n: plan.value.reduce((n, p) => n + (p.flip.sellIn === base ? p.receive : 0), 0) }))
    .filter((r) => r.n)
    .map((r) => `${r.n} × ${gameName(ORB[r.base])}`)
    .join(" + "));
const meter = (part: number, whole: number) => ({ width: `${whole > 0 ? Math.min(100, (part / whole) * 100) : 0}%` });

const number = (n: number) => Math.round(n).toLocaleString();
const percent = (n: number) => Math.round(n * 100);
const typed = (event: Event) => Number((event.target as HTMLInputElement).value.replace(/\D/g, ""));

/** The end of the newest hour stored. */
const until = computed(() => (exchangeState.latestHour === null ? null : (exchangeState.latestHour + 3600) * 1000));
const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
/** Full hours since then: an hour's prices come out once it is over, so up to one is normal. */
const hoursOld = () => (until.value === null ? 0 : Math.floor((Date.now() - until.value) / 3_600_000));

/** The gap's line, in a 92 × 26 drawing; the zero line is its bottom unless a gap is under it. */
function line(gaps: number[]) {
  const low = Math.min(0, ...gaps);
  const high = Math.max(0.1, ...gaps);
  const points = gaps.map((gap, i) => ({ gap, ago: gaps.length - 1 - i, x: 4 + (i * 84) / Math.max(1, gaps.length - 1), y: 22 - ((gap - low) / (high - low)) * 18 }));
  return { points, path: points.map((p) => `${p.x},${p.y}`).join(" "), last: points[points.length - 1] };
}
const pointText = (p: { gap: number; ago: number }) =>
  p.ago ? t("{hours} h earlier: gap {gap} %", { hours: p.ago, gap: percent(p.gap) }) : t("Latest hour: gap {gap} %", { gap: percent(p.gap) });
const rows = computed(() => plan.value.map((p) => ({ ...p, name: gameName(p.flip.name), picture: exchangePicture(p.flip.name), orb: ORB[p.flip.sellIn as "chaos" | "divine"], line: line(p.flip.gaps) })));
</script>

<template>
  <div class="flips">
    <div class="top">
      <div>
        <h1>{{ t("Market") }}</h1>
        <p v-if="until !== null" class="sub">{{ t("Prices up to {time} ({league}), hourly averages", { time: clock(until), league: exchangeState.league }) }}</p>
      </div>
      <button class="refresh" :disabled="exchangeState.busy" @click="refreshExchange(props.league)">{{ t(exchangeState.busy ? "Fetching hours…" : "Refresh") }}</button>
    </div>
    <p v-if="exchangeState.error" class="note-bad" role="alert">{{ exchangeState.error }}</p>
    <p v-if="hoursOld() >= 2" class="note-warn old">{{ t("These prices are {hours} h old.", { hours: hoursOld() }) }}</p>

    <div class="pane budget">
      <div class="cell">
        <label class="sub" for="flip-exalted">{{ t("Exalted to spend") }}</label>
        <div class="amount"><img :src="exchangePicture(ORB.exalted)" alt="" /><input id="flip-exalted" inputmode="numeric" autocomplete="off" :value="budget.exalted" @input="setBudget('exalted', typed($event))" /></div>
        <div class="meter"><i :style="meter(used.exalted, budget.exalted)"></i></div>
        <p class="sub">{{ t("{used} used · {left} left", { used: number(used.exalted), left: number(budget.exalted - used.exalted) }) }}</p>
      </div>
      <div class="cell">
        <label class="sub" for="flip-gold">{{ t("Gold to spend") }}</label>
        <div class="amount">
          <svg viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="11" fill="#c8922e" stroke="#ffd257" stroke-width="1.5" /><circle cx="14" cy="14" r="7" fill="none" stroke="#7d5614" stroke-width="1.5" /></svg>
          <input id="flip-gold" inputmode="numeric" autocomplete="off" :value="budget.gold" @input="setBudget('gold', typed($event))" />
        </div>
        <div class="meter"><i :style="meter(used.gold, budget.gold)"></i></div>
        <p class="sub">{{ t("{used} used · {left} left", { used: number(used.gold), left: number(budget.gold - used.gold) }) }}</p>
      </div>
      <div class="cell">
        <span class="sub">{{ t("Estimated profit") }}</span>
        <p class="total">+{{ number(used.profit) }} <small>ex</small></p>
        <p v-if="received" class="sub">{{ t("You end up with {what}", { what: received }) }}</p>
      </div>
    </div>

    <p v-if="!rows.length" class="pane empty">{{ t(until === null ? "Press Refresh to get the newest prices." : "No flip fits this budget. Try more Exalted or more gold.") }}</p>
    <details v-for="(row, i) in rows" :key="row.flip.id" class="pane flip" :open="i === 0">
      <summary>
        <span class="tile"><img v-if="row.picture" :src="row.picture" alt="" /><template v-else>{{ row.name.slice(0, 1) }}</template></span>
        <span class="what">
          <span class="name">{{ t("Buy") }} <b>{{ row.count }}</b> × {{ row.name }}</span>
          <span class="route">
            <img :src="exchangePicture(ORB.exalted)" alt="" />{{ number(row.cost) }} {{ gameName(ORB.exalted) }}
            <span class="sub">→</span> <img :src="exchangePicture(row.orb)" alt="" />{{ row.receive }} {{ gameName(row.orb) }} <span class="sub">({{ number(row.receiveEx) }} ex)</span>
          </span>
        </span>
        <span class="trend">
          <svg viewBox="0 0 92 26" aria-hidden="true">
            <polyline :points="row.line.path" />
            <circle v-if="row.line.last" :cx="row.line.last.x" :cy="row.line.last.y" r="4" />
            <rect v-for="p in row.line.points" :key="p.ago" :x="p.x - 8" y="0" width="16" height="26"><title>{{ pointText(p) }}</title></rect>
          </svg>
          {{ t(TREND[row.trend]) }}
        </span>
        <span class="gain"><b>+{{ number(row.profit) }} ex</b><span class="sub">{{ t("{n} gold", { n: number(row.gold) }) }}</span></span>
      </summary>
      <div class="steps">
        <div class="step">
          <h2>1. {{ t("Buy") }}</h2>
          <p><span class="sub">{{ t("I want") }}</span><img v-if="row.picture" :src="row.picture" alt="" />{{ row.count }} {{ row.name }}</p>
          <p><span class="sub">{{ t("I have") }}</span><img :src="exchangePicture(ORB.exalted)" alt="" />{{ number(row.cost) }} {{ gameName(ORB.exalted) }}</p>
        </div>
        <div class="step">
          <h2>2. {{ t("Sell") }}</h2>
          <p><span class="sub">{{ t("I want") }}</span><img :src="exchangePicture(row.orb)" alt="" />{{ row.receive }} {{ gameName(row.orb) }}</p>
          <p><span class="sub">{{ t("I have") }}</span><img v-if="row.picture" :src="row.picture" alt="" />{{ row.count }} {{ row.name }}</p>
        </div>
      </div>
      <p class="facts">
        <span><span class="sub">{{ t("Return") }}</span> {{ percent(row.profit / row.cost) }} %</span>
        <span><span class="sub">{{ t("Traded") }}</span> {{ t("{n} per hour", { n: number(row.unitsPerHour) }) }}</span>
        <span><span class="sub">{{ t("Confidence") }}</span> {{ t(CONFIDENCE[row.confidence]) }}</span>
        <span><span class="sub">{{ t("Gap held") }}</span> {{ t("{held} of {hours} hours", { held: row.flip.held, hours: row.flip.hours }) }}</span>
      </p>
      <p class="check">{{ props.bookKey ? t("Before buying, open the sell order in game and press {key} to check the price still holds.", { key: props.bookKey }) : t("Before buying, open the sell order in game and check that the price still holds.") }}</p>
    </details>
    <p class="sub foot">{{ t("Estimates from hourly averages, not live offers. You place every order yourself.") }}</p>
  </div>
</template>

<style scoped>
.flips { font-variant-numeric: tabular-nums; }
.flips p, h1, h2 { margin: 0; }
.sub { color: var(--muted); font-size: 0.9em; font-weight: 400; }
.top { display: flex; align-items: center; justify-content: space-between; gap: 1em; margin-bottom: 0.9em; }
h1 { font-size: 1.4em; line-height: 1.2; }
.old { margin-bottom: 0.7em !important; }
.budget { display: grid; grid-template-columns: repeat(auto-fit, minmax(13em, 1fr)); padding: 0; margin-bottom: 0.9em; }
.cell { min-width: 0; padding: 0.8em 1em; }
.cell + .cell { border-left: 1px solid var(--line); }
.amount { display: flex; align-items: center; gap: 0.5em; }
.amount img, .amount svg { flex: none; width: 1.9em; height: 1.9em; object-fit: contain; }
.amount input { width: 100%; min-width: 0; padding: 0 0.1em; background: none; border: 0; border-bottom: 1px solid var(--muted); border-radius: 0; color: var(--text); font: inherit; font-size: 1.4em; font-weight: 800; }
.meter { height: 4px; margin: 0.65em 0 0.3em; overflow: hidden; border-radius: 2px; background: var(--line); }
.meter i { display: block; height: 100%; border-radius: 2px; background: var(--accent); }
.total { margin: 0.1em 0 0.3em !important; color: var(--good); font-size: 2em; font-weight: 800; line-height: 1.15; }
.total small { font-size: 0.5em; }
.flip { padding: 0; margin-bottom: 0.5em; }
.flip summary { display: grid; grid-template-columns: 3em minmax(0, 1fr) 6em minmax(5.5em, auto); gap: 0.8em; align-items: center; padding: 0.7em 0.9em; list-style: none; cursor: pointer; }
.flip summary::-webkit-details-marker { display: none; }
.flip summary:hover .name { text-decoration: underline; text-underline-offset: 0.2em; }
.tile { display: grid; place-items: center; width: 3em; height: 3em; border: 1px solid var(--line); border-radius: 0.5em; background: var(--raised); color: var(--muted); font-weight: 800; }
.tile img { max-width: 2.5em; max-height: 2.5em; }
.what, .gain { display: flex; flex-direction: column; min-width: 0; }
.name { font-size: 1.1em; font-weight: 800; line-height: 1.25; overflow-wrap: anywhere; }
.name b { color: var(--accent); }
.route { display: flex; flex-wrap: wrap; align-items: center; gap: 0.1em 0.35em; margin-top: 0.15em; font-size: 0.95em; }
.route img, .step img { width: 1.35em; height: 1.35em; object-fit: contain; }
.trend { color: var(--muted); font-size: 0.85em; text-align: center; }
.trend svg { display: block; width: 100%; height: 1.9em; overflow: visible; }
.trend polyline { fill: none; stroke: var(--muted); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
.trend circle { fill: var(--accent); stroke: var(--pane-solid); stroke-width: 2; }
.trend rect { fill: transparent; }
.gain { text-align: right; }
.gain b { color: var(--good); font-size: 1.2em; line-height: 1.25; }
.steps { display: grid; grid-template-columns: repeat(auto-fit, minmax(16em, 1fr)); gap: 0.6em; padding: 0.8em 0.9em 0; border-top: 1px solid var(--line); }
.step { padding: 0.6em 0.8em; border-radius: 0.5em; background: var(--raised); }
.step h2 { margin-bottom: 0.3em; font-size: 1em; }
.step p { display: flex; align-items: center; gap: 0.4em; padding: 0.1em 0; font-weight: 600; }
.step .sub { flex: none; width: 5em; }
.facts { display: flex; flex-wrap: wrap; gap: 0.2em 1.2em; padding: 0.7em 0.9em 0; }
.check { padding: 0.5em 0.9em 0.8em; color: var(--warn); }
.empty { padding: 1.4em; text-align: center; }
.foot { margin-top: 0.8em !important; }
</style>
