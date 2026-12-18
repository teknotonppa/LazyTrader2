<script setup lang="ts">
// Price check: how "Search on the trade site" (Alt + F, the magnifier in the overlay) builds its search.
import { onMounted, onUnmounted, ref } from "vue";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getSettings, saveSettings, type Settings } from "../settings";
import { DEFAULT_TRADE_OPTIONS, LISTED_WITHIN, PROFILES, SALE_TYPES, type AlwaysTick, type ListedWithin, type ProfileSetting } from "../item/trade";
import type { SaleType } from "../settings";
import { t } from "../i18n";
import TradeLoginSettings from "./TradeLoginSettings.vue";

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
  const next: Settings = { ...settings.value, trade: { ...trade(), ...change } };
  settings.value = next;
  await saveSettings(next);
}

/** From / to: kept in order (from T4 to T2 becomes T2 to T4). */
function setTierRange(from: number, to: number) {
  update({ tickTierMin: Math.min(from, to), tickTier: Math.max(from, to) });
}

function setClose(event: Event) {
  closePercent.value = Number((event.target as HTMLInputElement).value);
  update({ minPercent: closePercent.value });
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
    <p class="help">
      {{ t("Price check: press Alt + F on an item in game (or click the magnifier at the top of the overlay) and tick, in the overlay, what to search; then open it on the trade site. Alt + T opens the search straight in your browser. Both search in the league chosen at the top of the options.") }}
    </p>

    <div class="row">
      <span class="name">{{ t("Profile at first") }}</span>
      <select :value="trade().profile ?? 'auto'" @change="update({ profile: ($event.target as HTMLSelectElement).value as ProfileSetting })">
        <option value="auto">{{ t("Auto: Crafting base for Normal and Magic items, Sell otherwise") }}</option>
        <option v-for="p in PROFILES" :key="p.id" :value="p.id">{{ t(p.label) }}</option>
      </select>
    </div>
    <p v-for="p in PROFILES" :key="p.id" class="help">{{ t(p.label) }}: {{ t(p.help) }}.</p>
    <p class="help">{{ t("Switch it in the price check at any time. The settings below are those of Sell; the other profiles change some of them.") }}</p>

    <p class="name next">{{ t("Items searched") }}</p>
    <label class="check">
      <input type="radio" name="trade-base" :checked="!trade().sameBase" @change="update({ sameBase: false })" />
      {{ t("Any item of the same kind (any body armour, any ring…): more results, a better idea of the price") }}
    </label>
    <label class="check">
      <input type="radio" name="trade-base" :checked="trade().sameBase" @change="update({ sameBase: true })" />
      {{ t("Only the same base (Adorned Coat…)") }}
    </label>

    <p class="name next">{{ t("Modifier values searched") }}</p>
    <label class="check">
      <input type="radio" name="trade-values" :checked="!trade().tierFloor && trade().minPercent >= 100" @change="update({ minPercent: 100, tierFloor: false })" />
      {{ t("At least the item's exact value") }}
    </label>
    <label class="check">
      <input type="radio" name="trade-values" :checked="!trade().tierFloor && trade().minPercent < 100" @change="update({ minPercent: closePercent, tierFloor: false })" />
      {{ t("Close to it: from a share of the item's value") }}
    </label>
    <label class="check">
      <input type="radio" name="trade-values" :checked="!!trade().tierFloor" @change="update({ tierFloor: true })" />
      {{ t("Any roll of the same tier: from the bottom of the modifier's tier") }}
    </label>
    <label v-if="!trade().tierFloor && trade().minPercent < 100" class="slider">
      <span class="name">{{ t("From") }}</span>
      <input type="range" min="50" max="99" step="1" :value="trade().minPercent" @change="setClose" @input="closePercent = Number(($event.target as HTMLInputElement).value)" />
      <span class="value">{{ t("{percent}% of it", { percent: closePercent }) }}</span>
    </label>
    <p class="help">{{
      trade().tierFloor
        ? t("For example, +97(80-99) to maximum Life is searched from 80. Totals from their modifiers' tiers; defences, DPS and uniques as with the item's exact value.")
        : t("For example, +100 to maximum Life is searched from {value}. Small values (under 10) are always searched as they are.", { value: trade().minPercent >= 100 ? 100 : closePercent })
    }}</p>

    <div class="row next">
      <span class="name">{{ t("Listings") }}</span>
      <select :value="trade().saleType" @change="update({ saleType: ($event.target as HTMLSelectElement).value as SaleType })">
        <option v-for="s in SALE_TYPES" :key="s.id" :value="s.id">{{ t(s.label) }}</option>
      </select>
    </div>
    <p class="help">{{ t("As on the trade site. Instant Buyout: items you can buy right away, without whispering the seller.") }}</p>

    <div class="row next">
      <span class="name">{{ t("Listed") }}</span>
      <select :value="trade().listedWithin ?? ''" @change="update({ listedWithin: ($event.target as HTMLSelectElement).value as ListedWithin })">
        <option v-for="l in LISTED_WITHIN" :key="l.id" :value="l.id">{{ t(l.label) }}</option>
      </select>
    </div>
    <p class="help">{{ t("Old listings are often overpriced and don't sell: leaving them out gives a truer price.") }}</p>

    <div class="row next">
      <span class="name">{{ t("Prices shown in the overlay") }}</span>
      <select :value="trade().listings" @change="update({ listings: Number(($event.target as HTMLSelectElement).value) })">
        <option :value="10">{{ t("The 10 cheapest (recommended)") }}</option>
        <option :value="20">{{ t("The 20 cheapest") }}</option>
      </select>
    </div>
    <p class="help">{{ t("Each price check is one search on the trade site, plus one request per 10 prices. The site limits how many it accepts: LazyPoe2 keeps within its limits and says when to wait. For more, open the search on the trade site.") }}</p>

    <label class="check next">
      <input type="checkbox" :checked="trade().autoLoosen ?? true" @change="update({ autoLoosen: ($event.target as HTMLInputElement).checked })" />
      {{ t("Under 3 results, search again without the least telling filters") }}
    </label>
    <p class="help">{{ t("Only the first search of an item: an implicit, open slots, sockets, item level, same base, same rarity, then the worst modifier; never totals, defences or DPS. Up to 2 more searches. The panel says what it left out, with a button to undo it.") }}</p>

    <div class="row next">
      <span class="name">{{ t("Not worth listing under") }}</span>
      <input
        class="worth"
        type="number"
        min="0"
        step="0.5"
        :value="trade().minWorth ?? 2"
        @change="update({ minWorth: Math.max(0, Number(($event.target as HTMLInputElement).value) || 0) })"
      />
      <span>{{ t("Exalted Orbs") }}</span>
    </div>
    <p class="help">{{ t("When the estimate is under it, the price check says so: sell it to a vendor instead. 0: never. Needs the poe.ninja prices (Options → Prices).") }}</p>

    <p class="name next">{{ t("Rows ticked at first") }}</p>
    <label class="check">
      <input type="radio" name="trade-start" :checked="(trade().startTicks ?? 'settings') === 'settings'" @change="update({ startTicks: 'settings' })" />
      {{ t("As the settings below say (tiers, totals, uniques)") }}
    </label>
    <label class="check">
      <input type="radio" name="trade-start" :checked="trade().startTicks === 'all'" @change="update({ startTicks: 'all' })" />
      {{ t("All of them") }}
    </label>
    <label class="check">
      <input type="radio" name="trade-start" :checked="trade().startTicks === 'none'" @change="update({ startTicks: 'none' })" />
      {{ t("None of them") }}
    </label>
    <p class="help">{{ t("All or None overrides every price check setting below: tiers, totals, always-ticked totals and uniques are then ignored. Base only still searches the base alone.") }}</p>

    <p class="name next">{{ t("Totals, defences and DPS are searched") }}</p>
    <label class="check">
      <input type="radio" name="trade-totals" :checked="(trade().totals ?? 'total') === 'total'" @change="update({ totals: 'total' })" />
      {{ t("By total: life, resistances, Evasion, DPS… as the trade site adds them up (any item with as much, however it gets it)") }}
    </label>
    <label class="check">
      <input type="radio" name="trade-totals" :checked="trade().totals === 'mods'" @change="update({ totals: 'mods' })" />
      {{ t("By modifier: the same modifiers as the item") }}
    </label>
    <label class="check">
      <input type="radio" name="trade-totals" :checked="trade().totals === 'both'" @change="update({ totals: 'both' })" />
      {{ t("Both: the total and the modifiers (fewest results)") }}
    </label>

    <p class="name next">{{ t("Fire, cold and lightning resistances") }}</p>
    <label class="check">
      <input type="radio" name="trade-res" :checked="(trade().resistances ?? 'any') === 'any'" @change="update({ resistances: 'any' })" />
      {{ t("Any element: searched as total Elemental Resistance (30% Lightning finds 30% Fire too)") }}
    </label>
    <label class="check">
      <input type="radio" name="trade-res" :checked="trade().resistances === 'same'" @change="update({ resistances: 'same' })" />
      {{ t("The same elements as the item") }}
    </label>
    <p class="help">{{ t("The elements sell alike. Chaos Resistance is always searched on its own.") }}</p>

    <p class="name next">{{ t("Totals always ticked, whatever the tiers of their modifiers") }}</p>
    <label v-for="a in ALWAYS" :key="a.kind" class="check">
      <input type="checkbox" :checked="(trade().alwaysTick ?? []).includes(a.kind)" @change="setAlways(a.kind, ($event.target as HTMLInputElement).checked)" />
      {{ t(a.label) }}
    </label>
    <p class="help">{{ t("Only these total rows, never the modifiers themselves. Unticked: a total is ticked when one of its modifiers is.") }}</p>

    <p class="name next">{{ t("A unique's lines ticked at first") }}</p>
    <label class="check">
      <input type="radio" name="trade-unique" :checked="(trade().uniqueTicks ?? 'rolled') === 'rolled'" @change="update({ uniqueTicks: 'rolled' })" />
      {{ t("Those whose value was rolled, e.g. 295(200-300)% increased Armour (the others are the same on every copy)") }}
    </label>
    <label class="check">
      <input type="radio" name="trade-unique" :checked="trade().uniqueTicks === 'all'" @change="update({ uniqueTicks: 'all' })" />
      {{ t("All of them") }}
    </label>
    <label class="check">
      <input type="radio" name="trade-unique" :checked="trade().uniqueTicks === 'none'" @change="update({ uniqueTicks: 'none' })" />
      {{ t("None: searched by its name only") }}
    </label>

    <p class="name next">{{ t("Modifiers ticked at first (price check, Alt + F)") }}</p>
    <div class="row">
      <span class="name">{{ t("Tier") }}</span>
      <span>{{ t("from") }}</span>
      <select :value="trade().tickTierMin" @change="setTierRange(Number(($event.target as HTMLSelectElement).value), trade().tickTier)">
        <option v-for="n in 10" :key="n" :value="n">T{{ n }}</option>
      </select>
      <span>{{ t("to") }}</span>
      <select :value="trade().tickTier" @change="setTierRange(trade().tickTierMin, Number(($event.target as HTMLSelectElement).value))">
        <option v-for="n in 10" :key="n" :value="n">T{{ n }}</option>
      </select>
    </div>
    <div class="row">
      <span class="name">{{ t("Otherwise") }}</span>
      <span>{{ t("the item's") }}</span>
      <input
        class="count"
        type="number"
        min="0"
        max="20"
        :value="trade().bestTiers"
        @change="update({ bestTiers: Math.max(0, Math.min(20, Math.round(Number(($event.target as HTMLInputElement).value) || 0))) })"
      />
      <span>{{ t("best tiers (0: none)") }}</span>
    </div>
    <p class="help">{{ t("When the item has no modifier of these tiers. For example with 2 best tiers, an item with T4, T3 and T9 modifiers gets its T3 and T4 ones ticked.") }}</p>

    <TradeLoginSettings />
  </section>
</template>

<style scoped>
.worth { width: 4.5em; }
.trade-settings { margin-top: 1.2rem; }
h2 { font-size: 1.1rem; color: #d8b36a; margin: 0 0 0.4rem; }
.name { color: #e8e2d0; margin: 0.3rem 0; }
.next { margin-top: 0.8rem; }
.check { display: flex; align-items: center; gap: 0.5rem; cursor: pointer; color: #c9c2ad; margin: 0.25rem 0; }
.slider { display: grid; grid-template-columns: 4rem 1fr 6rem; align-items: center; gap: 0.6rem; max-width: 32rem; margin: 0.3rem 0 0 1.6rem; }
.slider input { accent-color: #2fd6a6; }
.value { color: #c9c2ad; text-align: right; }
.row { display: flex; align-items: center; gap: 0.8rem; }
.count { width: 3.5rem; background: #1e1a15; color: #e8e2d0; border: 1px solid #3a342a; border-radius: 4px; padding: 0.2rem 0.4rem; font: inherit; }
select { background: #1e1a15; color: #e8e2d0; border: 1px solid #3a342a; border-radius: 4px; padding: 0.2rem 0.4rem; }
.help { color: #8a8170; font-size: 0.85em; margin: 0.2rem 0 0.6rem; }
</style>
