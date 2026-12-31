<script setup lang="ts">
// Map check: a waystone's or tablet's modifiers, the ones the profile marks dangerous in red,
// the wanted ones in green. Clicking a modifier changes its mark (saved in the profile). A waystone's
// stats, above them, open a menu instead: their marks go by the value.
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { modData } from "../mod-data";
import { t } from "../i18n";
import { knownStat } from "../item/french";
import type { ParsedItem } from "../item/parser";
import type { MapCheck, StatColors, StatMarks } from "../settings";
import { activeProfile, mapLines, mapSummary, markCount, nextMark, withMark, withProfile, type MapLine } from "../item/map-check";
import { DEFAULT_LIMITS, marksOf, STAT_ICONS, statMarkCount, STATS, summaryStat, withStat, withStats, type StatMark, type WaystoneStat } from "../item/waystone-stats";
import { rangeTooltip } from "../item/waystone-range";
import StatLimits from "./StatLimits.vue";

const props = defineProps<{ item: ParsedItem; check: MapCheck; colors: Required<StatColors> }>();
const emit = defineEmits<{ change: [check: MapCheck]; layout: [] }>();

const profile = computed(() => activeProfile(props.check));
const lines = computed(() => mapLines(props.item, profile.value, (line) => knownStat(line, modData, props.item)));
const statsOn = computed(() => !!props.check.stats?.enabled);
/** The waystone's top; a line that isn't a stat it shows today ("Waystone Tier") has no key. */
const summary = computed(() => mapSummary(props.item).map((s) => ({ ...s, ...(({ key, mark, value }) => ({ key, mark, title: key && [statTitle(mark), rangeTooltip(props.item, key, value)].filter(Boolean).join("\n\n") }))(summaryStat(s, statsOn.value ? profile.value : undefined) ?? { key: undefined, mark: undefined, value: 0 }) })));
const marked = (mark: "brick" | "danger") => lines.value.filter((l) => l.mark === mark).length + summary.value.filter((s) => s.mark === mark).length;
const bricks = computed(() => marked("brick"));
const dangers = computed(() => marked("danger"));
const wanted = computed(() => lines.value.filter((l) => l.mark === "wanted").length);
const noMarks = computed(() => !markCount(profile.value) && !(statsOn.value && statMarkCount(profile.value)));

/** The stat whose menu is open. */
const open = ref<WaystoneStat | null>(null);
const toggle = (key: WaystoneStat) => (open.value = open.value === key ? null : key);
const isPercent = (key: WaystoneStat) => STATS.find((s) => s.key === key)!.percent;
const setStat = (key: WaystoneStat, marks: StatMarks) => emit("change", withProfile(props.check, withStat(profile.value, key, marks)));
const STAT_TITLES: Record<StatMark, string> = { brick: "Brick for this profile.", danger: "Dangerous for this profile.", best: "Best for this profile.", good: "Good for this profile." };
const statTitle = (mark: StatMark | undefined) => [...(mark ? [t(STAT_TITLES[mark])] : []), t("Click: its limits.")].join(" ");

function cycle(line: MapLine) {
  emit("change", withProfile(props.check, withMark(profile.value, line.key, nextMark(line.mark))));
}

function pickProfile(index: number) {
  emit("change", { ...props.check, active: index });
}

const markTitle = (l: MapLine) =>
  l.mark === "brick"
    ? t("Brick for this profile: can't run it. Click: wanted.")
    : l.mark === "danger"
    ? t("Dangerous for this profile. Click: brick.")
    : l.mark === "wanted"
      ? t("Wanted for this profile. Click: no mark.")
      : t("Click: dangerous.");

watch([lines, summary, open, () => props.check.active], () => nextTick(() => emit("layout")));
onMounted(() => nextTick(() => emit("layout")));
</script>

<template>
  <section class="map-check">
    <header class="item-head">
      <h2>{{ item.name || item.baseType }}</h2>
      <label v-if="check.profiles.length > 1" class="profile">
        {{ t("Profile") }}
        <select :value="Math.min(check.active, check.profiles.length - 1)" @change="pickProfile(Number(($event.target as HTMLSelectElement).value))">
          <option v-for="(p, i) in check.profiles" :key="i" :value="i">{{ p.name }}</option>
        </select>
      </label>
    </header>

    <p v-if="bricks" class="banner brick">⛔ {{ t("Don't run this map") }} · {{ t(bricks === 1 ? "1 brick modifier" : "{n} brick modifiers", { n: bricks }) }}</p>
    <p v-if="dangers" class="banner danger">⚠ {{ t(dangers === 1 ? "1 dangerous modifier" : "{n} dangerous modifiers", { n: dangers }) }}</p>
    <p v-else-if="!noMarks && !bricks" class="banner safe">✓ {{ t("No dangerous modifier") }}</p>
    <p v-if="wanted" class="banner wanted">★ {{ t(wanted === 1 ? "1 wanted modifier" : "{n} wanted modifiers", { n: wanted }) }}</p>

    <div v-if="summary.length" class="pane summary">
      <template v-for="s in summary" :key="s.label">
        <button v-if="s.key" type="button" class="stat" :class="{ marked: s.mark, open: open === s.key }" :style="s.mark && { '--mark': colors[s.mark] }" :title="s.title" :data-tip-above="open === s.key ? '' : undefined" :aria-expanded="open === s.key" @click="toggle(s.key)">
          <span class="icon">{{ s.mark ? STAT_ICONS[s.mark] : "" }}</span><span class="label">{{ s.label }}</span><span class="value">{{ s.value }}</span>
        </button>
        <div v-else class="stat"><span class="icon"></span><span class="label">{{ s.label }}</span><span class="value">{{ s.value }}</span></div>
        <div v-if="s.key && open === s.key" class="stat-menu">
          <label class="switch"><input type="checkbox" :checked="statsOn" @change="emit('change', withStats(check, { enabled: !statsOn }))" /> {{ t("Colour a waystone's stats by their values") }}</label>
          <StatLimits v-if="statsOn" named :name="s.label" :marks="marksOf(profile, s.key)" :percent="isPercent(s.key)" @change="setStat(s.key, $event)" />
          <p v-if="statsOn && s.key in DEFAULT_LIMITS" class="from">{{ t("The first limits are only an estimate, from every possible set of 6 modifiers: change them as you like.") }}</p>
        </div>
      </template>
    </div>

    <ul v-if="lines.length" class="lines">
      <li v-for="(l, i) in lines" :key="i">
        <!-- A button: clicking it marks the line (the overlay's drag leaves buttons alone). -->
        <button type="button" :class="[l.mark, l.kind]" :title="markTitle(l)" @click="cycle(l)">
          <span class="icon">{{ l.mark === "brick" ? "⛔" : l.mark === "danger" ? "⚠" : l.mark === "wanted" ? "★" : "" }}</span>
          <span class="text">{{ l.text }}</span>
        </button>
      </li>
    </ul>
    <p v-else class="pane none">{{ t("No modifier: copy it with the mod check shortcut (advanced copy) to see them.") }}</p>
    <p v-if="item.corrupted" class="pane corrupted">{{ t("Corrupted") }}</p>

    <p v-if="noMarks && lines.length" class="pane hint">
      {{ t("Click a modifier to mark it dangerous for your build, again for brick (can't run it), again for wanted, again to clear it. Your marks are kept for every waystone.") }}
    </p>
  </section>
</template>

<style scoped>
.map-check { display: flex; flex-direction: column; gap: 0.25em; }
/* The profile sits beside the name. (Doubled: the overlay stacks what is in a header.) */
.item-head.item-head.item-head { flex-flow: row wrap; align-items: center; justify-content: flex-start; gap: 0.2em 0.9em; margin: 0; }
h2 { font-size: calc(var(--u) * 1.3); }
.profile { display: flex; gap: 0.45em; align-items: center; font-size: calc(var(--u) * 0.9); }
/* The verdict on the map: a full pane, its sign and its words. */
.banner { margin: 0; padding: 0.35em 0.8em; border-radius: 9px; font-weight: 700; color: var(--text); }
.banner.brick { background: var(--bad-pane); box-shadow: inset 0 0 0 2px var(--bad-line); }
.banner.danger { background: var(--defence-lit); }
.banner.safe { background: var(--implicit-lit); }
.banner.wanted { background: var(--good-pane); }
.summary { display: grid; grid-template-columns: auto auto 1fr; gap: 0.1em 0.5em; margin: 0; font-size: calc(var(--u) * 0.93); }
.stat { display: grid; grid-column: 1 / -1; grid-template-columns: 1.6em 14em 1fr; grid-template-columns: subgrid; align-items: baseline; padding: 0.05em 0.3em; border-radius: 5px; background: none; text-align: left; font-weight: 400; font-size: inherit; box-shadow: none; }
.stat .label { color: var(--muted); }
.stat .value { padding-left: 0.4em; color: var(--text); font-weight: 600; }
button.stat:hover:not(:disabled), button.stat.open { background: var(--btn); }
/* In the colour chosen in the options, as on the game's tooltip. */
.stat.marked { position: relative; isolation: isolate; }
.stat.marked::before { content: ""; position: absolute; z-index: -1; inset: 0; border-radius: inherit; background: var(--mark); opacity: 0.14; }
.stat.marked :is(.label, .value, .icon) { color: var(--mark); font-weight: 600; }
.stat-menu { grid-column: 1 / -1; display: grid; gap: 0.45em; margin: 0.1em 0 0.35em; padding: 0.45em 0.7em; border-radius: 5px; background: var(--raised); }
.from { margin: 0; color: var(--muted); font-size: calc(var(--u) * 0.85); }
.switch { display: flex; align-items: center; gap: 0.5em; }
.lines { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.15em; }
.lines button { display: flex; gap: 0.5em; align-items: baseline; width: 100%; padding: 0.3em 0.7em; border-radius: 5px; background: var(--pane); color: var(--current-mods); font-weight: 400; font-size: calc(var(--u) * 0.94); text-align: left; }
.lines button:hover:not(:disabled) { background: var(--btn); }
.lines button.implicit { color: var(--text2); }
.lines button:is(.brick, .danger, .wanted) { color: var(--text); font-weight: 600; box-shadow: none; }
.lines button.brick { background: var(--bad-pane); }
.lines button.danger { background: var(--defence); color: var(--defence-text); }
.lines button.wanted { background: var(--implicit); color: var(--implicit-text); }
.icon { width: 1.1em; flex: none; text-align: center; }
.none, .hint { margin: 0; color: var(--text2); font-size: calc(var(--u) * 0.9); }
.corrupted { margin: 0; color: var(--bad); font-weight: 600; }
</style>
