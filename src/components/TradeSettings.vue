<script setup lang="ts">
// Price check: how "Search on the trade site" (Alt + F, the magnifier in the overlay) builds its search.
import { onMounted, onUnmounted, ref } from "vue";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getSettings, saveSettings, type Settings } from "../settings";
import {
  DEFAULT_TRADE_OPTIONS,
  LISTED_WITHIN,
  SALE_TYPES,
  type AlwaysTick,
  type ListedWithin,
  type ResistanceSearch,
  type StartTicks,
  type TotalsMode,
  type UniqueCorrupted,
  type UniqueTicks,
  type WaystoneTicks,
} from "../item/trade";
import type { SaleType } from "../settings";
import { t } from "../i18n";
import TradeAccountSettings from "./TradeAccountSettings.vue";
import TravelSettings from "./TravelSettings.vue";

const settings = ref<Settings | null>(null);
/** The "close to it" share, kept while "exact" is picked so switching back restores it. */
const closePercent = ref(90);

const trade = () => ({ ...DEFAULT_TRADE_OPTIONS, ...settings.value?.trade });

/** "Always ticked" rows: the user's choice, in a fixed order. */
const ALWAYS: { kind: AlwaysTick; label: string }[] = [
  { kind: "defences", label: "The item's defences (Armour, Evasion, Energy Shield)" },
  { kind: "resistances", label: "Resistance totals" },
  { kind: "life", label: "Total maximum Life" },
  { kind: "attributes", label: "Attribute totals (Strength, Dexterity, Intelligence)" },
  { kind: "dps", label: "Total DPS" },
  { kind: "pdps", label: "Physical DPS" },
  { kind: "edps", label: "Elemental DPS" },
];

function setAlways(kind: AlwaysTick, on: boolean) {
  const current = trade().alwaysTick ?? [];
  update({ alwaysTick: ALWAYS.map((a) => a.kind).filter((k) => (k === kind ? on : current.includes(k))) });
}

async function update(change: Partial<Settings["trade"]>) {
  if (!settings.value) return;
  settings.value = { ...settings.value, trade: { ...trade(), ...change } };
  await saveSettings({ trade: change });
}


function setClose(event: Event) {
  closePercent.value = Number((event.target as HTMLInputElement).value);
  update({ minPercent: closePercent.value });
}

/** How modifier values are searched: the item's value, a share of it, or the tier's floor. */
type ValueMode = "exact" | "close" | "tier";
const valueMode = (): ValueMode => (trade().tierFloor ? "tier" : trade().minPercent < 100 ? "close" : "exact");
function setValueMode(mode: ValueMode) {
  if (mode === "tier") update({ tierFloor: true });
  else update({ tierFloor: false, minPercent: mode === "close" ? closePercent.value : 100 });
}

let unlisten: UnlistenFn | undefined;
onMounted(async () => {
  settings.value = await getSettings();
  if (trade().minPercent < 100) closePercent.value = trade().minPercent;
  unlisten = await listen<Settings>("settings-changed", ({ payload }) => (settings.value = payload));
});
onUnmounted(() => unlisten?.());
</script>

<template>
  <section v-if="settings" class="trade-settings">
    <h2>{{ t("Price check") }}</h2>
    <p
      class="help"
      :title="t('Price check: press Alt + F on an item in game (or click the magnifier at the top of the overlay) and tick, in the overlay, what to search; then open it on the trade site. Alt + T opens the search straight in your browser. Both search in the league chosen at the top of the options.')"
    >
      {{ t("Alt + F: the price check in the overlay. Alt + T: the search on the trade site, in your browser.") }}
    </p>

    <div class="row">
      <span class="name" :title="t('As on the trade site. Instant Buyout: items you can buy right away, without whispering the seller.')">{{ t("Listings") }}</span>
      <select :value="trade().saleType" @change="update({ saleType: ($event.target as HTMLSelectElement).value as SaleType })">
        <option v-for="s in SALE_TYPES" :key="s.id" :value="s.id">{{ t(s.label) }}</option>
      </select>
    </div>
    <div class="row">
      <span class="name" :title="t('Old listings are often overpriced and don\'t sell: leaving them out gives a truer price.')">{{ t("Listed") }}</span>
      <select :value="trade().listedWithin ?? ''" @change="update({ listedWithin: ($event.target as HTMLSelectElement).value as ListedWithin })">
        <option v-for="l in LISTED_WITHIN" :key="l.id" :value="l.id">{{ t(l.label) }}</option>
      </select>
    </div>
    <div class="row">
      <span class="name">{{ t("Modifier values searched") }}</span>
      <select :value="valueMode()" @change="setValueMode(($event.target as HTMLSelectElement).value as ValueMode)">
        <option value="tier" :title="t('Any roll of the same tier: from the bottom of the modifier\'s tier')">{{ t("Any roll of the same tier") }}</option>
        <option value="close" :title="t('Close to it: from a share of the item\'s value')">{{ t("A share of the item's value") }}</option>
        <option value="exact" :title="t('At least the item\'s exact value')">{{ t("The item's value") }}</option>
      </select>
      <template v-if="valueMode() === 'close'">
        <input type="range" min="50" max="99" step="1" :value="trade().minPercent" @change="setClose" @input="closePercent = Number(($event.target as HTMLInputElement).value)" />
        <span class="value">{{ t("{percent}% of it", { percent: closePercent }) }}</span>
      </template>
    </div>
    <p class="help indent">{{
      valueMode() === "tier"
        ? t("For example, +97(80-99) to maximum Life is searched from 80. Totals from their modifiers' tiers; defences, DPS and uniques as with the item's exact value.")
        : t("For example, +100 to maximum Life is searched from {value}. Small values (under 10) are always searched as they are.", { value: valueMode() === "exact" ? 100 : closePercent })
    }}</p>
    <div class="row">
      <span class="name" :title="t('When the estimate is under it, the price check says so: sell it to a vendor instead. 0: never. Needs the poe.ninja prices (Options → Prices).')">{{ t("Not worth listing under") }}</span>
      <input
        class="count"
        type="number"
        min="0"
        step="0.5"
        :value="trade().minWorth ?? 2"
        @change="update({ minWorth: Math.max(0, Number(($event.target as HTMLInputElement).value) || 0) })"
      />
      <span>{{ t("Exalted Orbs") }}</span>
    </div>

    <details class="advanced">
      <summary>{{ t("Advanced") }}</summary>
      <p class="help">{{ t("The search is picked by the item. Rare and Unique: to sell it, with the settings below; needing under level 65, only against what the same level can wear. Normal and Magic from item level 65: a crafting base (the same base and rarity, item level or more, open slots, the modifiers themselves). Normal and Magic under it: levelling gear (any base or rarity, needing its level or less). Change the ticks in the price check at any time.") }}</p>

      <div class="row">
        <span class="name">{{ t("Items searched") }}</span>
        <select :value="trade().sameBase ? 'base' : 'kind'" @change="update({ sameBase: ($event.target as HTMLSelectElement).value === 'base' })">
          <option value="kind" :title="t('Any item of the same kind (any body armour, any ring…): more results, a better idea of the price')">{{ t("Any item of the same kind") }}</option>
          <option value="base" :title="t('Only the same base (Adorned Coat…)')">{{ t("Only the same base") }}</option>
        </select>
      </div>
      <div class="row">
        <span class="name" :title="t('Each price check is one search on the trade site, plus one request per 10 prices. The site limits how many it accepts: LazyPoe2 keeps within its limits and says when to wait. For more, open the search on the trade site.')">{{ t("Prices shown in the overlay") }}</span>
        <select :value="trade().listings" @change="update({ listings: Number(($event.target as HTMLSelectElement).value) })">
          <option :value="10">{{ t("The 10 cheapest (recommended)") }}</option>
          <option :value="20">{{ t("The 20 cheapest") }}</option>
        </select>
      </div>
      <div class="row">
        <span class="name" :title="t('All or None overrides every price check setting below: tiers, totals, always-ticked totals and uniques are then ignored. Base only still searches the base alone.')">{{ t("Rows ticked at first") }}</span>
        <select :value="trade().startTicks ?? 'settings'" @change="update({ startTicks: ($event.target as HTMLSelectElement).value as StartTicks })">
          <option value="settings">{{ t("As the settings below say (tiers, totals, uniques)") }}</option>
          <option value="all">{{ t("All of them") }}</option>
          <option value="none">{{ t("None of them") }}</option>
        </select>
      </div>
      <div class="row">
        <span class="name">{{ t("Totals, defences and DPS are searched") }}</span>
        <select :value="trade().totals ?? 'total'" @change="update({ totals: ($event.target as HTMLSelectElement).value as TotalsMode })">
          <option value="total" :title="t('By total: life, resistances, Evasion, DPS… as the trade site adds them up (any item with as much, however it gets it)')">{{ t("By total") }}</option>
          <option value="mods" :title="t('By modifier: the same modifiers as the item')">{{ t("By modifier") }}</option>
          <option value="both" :title="t('Both: the total and the modifiers (fewest results)')">{{ t("Both (fewest results)") }}</option>
        </select>
      </div>
      <div class="row">
        <span class="name" :title="t('The elements sell alike. Chaos Resistance is always searched on its own.')">{{ t("Fire, cold and lightning resistances") }}</span>
        <select :value="trade().resistances ?? 'any'" @change="update({ resistances: ($event.target as HTMLSelectElement).value as ResistanceSearch })">
          <option value="any" :title="t('Any element: as many resistances as the item, each at least its weakest one (30% Lightning finds 30% Fire too)')">{{ t("Any element") }}</option>
          <option value="same">{{ t("The same elements as the item") }}</option>
        </select>
      </div>
      <div class="row">
        <span class="name">{{ t("A unique's lines ticked at first") }}</span>
        <select :value="trade().uniqueTicks ?? 'rolled'" @change="update({ uniqueTicks: ($event.target as HTMLSelectElement).value as UniqueTicks })">
          <option value="rolled" :title="t('Those whose value was rolled, e.g. 295(200-300)% increased Armour (the others are the same on every copy)')">{{ t("The rolled ones") }}</option>
          <option value="all">{{ t("All of them") }}</option>
          <option value="none">{{ t("None: searched by its name only") }}</option>
        </select>
      </div>
      <div class="row">
        <span class="name" :title="t('Same as the item: a corrupted unique is priced among corrupted copies, any other among uncorrupted ones, unidentified uniques included. You can change it in each price check. “Rows ticked at first” and “Base only” don\'t change it.')">{{ t("Corrupted, for uniques, at first") }}</span>
        <select :value="trade().uniqueCorrupted === 'any' ? 'any' : 'item'" @change="update({ uniqueCorrupted: ($event.target as HTMLSelectElement).value as UniqueCorrupted })">
          <option value="item">{{ t("Same as the item (default)") }}</option>
          <option value="any">{{ t("Any: corrupted or not") }}</option>
        </select>
      </div>
      <div class="row">
        <span class="name" :title="t('The stats are what the waystone shows: item rarity, pack size, monster rarity, monster effectiveness, waystone drop chance, revives. The tier is searched exactly, each stat from its value. What isn\'t ticked stays in the list. “Base only” unticks everything, the tier included.')">{{ t("Waystones: ticked at first") }}</span>
        <select :value="['tier', 'mods'].includes(trade().waystoneTicks) ? trade().waystoneTicks : 'stats'" @change="update({ waystoneTicks: ($event.target as HTMLSelectElement).value as WaystoneTicks })">
          <option value="stats">{{ t("Tier and all its stats (default)") }}</option>
          <option value="tier">{{ t("Tier only") }}</option>
          <option value="mods">{{ t("Its modifiers, as other items") }}</option>
        </select>
      </div>
      <p class="name next" :title="t('Only these total rows, never the modifiers themselves. Unticked: a total is ticked when one of its modifiers is.')">{{ t("Totals always ticked, whatever the tiers of their modifiers") }}</p>
      <div class="checks">
        <label v-for="a in ALWAYS" :key="a.kind" class="check">
          <input type="checkbox" :checked="(trade().alwaysTick ?? []).includes(a.kind)" @change="setAlways(a.kind, ($event.target as HTMLInputElement).checked)" />
          {{ t(a.label) }}
        </label>
      </div>
      <label class="check next" :title="t('Only the first search of an item: an implicit, open slots, sockets, item level, same base, same rarity, then the modifiers (three ticked or more: at least three in four of them are enough, then half, two at the fewest; otherwise the worst one is left out); never totals, defences or DPS. Up to 2 more searches. The panel says what it left out, with a button to undo it.')">
        <input type="checkbox" :checked="trade().autoLoosen ?? true" @change="update({ autoLoosen: ($event.target as HTMLInputElement).checked })" />
        {{ t("Under 3 results, search again without the least telling filters") }}
      </label>
    </details>

    <details class="advanced">
      <summary>{{ t("Account and hideout travel") }}</summary>
      <TradeAccountSettings />
      <TravelSettings />
    </details>
  </section>
</template>

<style scoped>
/* LazyTrader 2: the pruned page (main choices in rows, the rest under Advanced), in the theme's colours. */
.name { margin: 0.3em 0; }
.row .name { flex: 0 0 15em; margin: 0; font-weight: 600; }
.next { margin-top: 0.8em; }
.check { display: flex; align-items: center; gap: 0.5em; cursor: pointer; margin: 0.25em 0; }
.checks { display: grid; grid-template-columns: repeat(auto-fill, minmax(17em, 1fr)); gap: 0 1em; }
.row { display: flex; flex-wrap: wrap; align-items: center; gap: 0.6em; margin: 0.35em 0; }
.row input[type="range"] { width: 9em; }
.count { width: 3.8em; text-align: center; }
.help.indent { margin-left: 15.6em; }
.advanced { margin-top: 0.6em; border-top: 1px solid var(--line); padding-top: 0.5em; }
.advanced + .advanced { margin-top: 0.4em; }
.advanced[open] { padding-bottom: 0.4em; }
.advanced summary { cursor: pointer; color: var(--muted); font-size: 0.9em; }
.advanced summary:hover { color: var(--accent); }
.advanced[open] summary { margin-bottom: 0.4em; }
.name[title], .help[title] { cursor: help; }
</style>
