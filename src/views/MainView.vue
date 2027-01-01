<script setup lang="ts">
import AppIcon from "../components/AppIcon.vue";
import { computed, nextTick, onMounted, onUnmounted, provide, ref, watch } from "vue";
import { OPEN_OPTIONS } from "../options-place";
import { applyLanguage, languageFailed, languageReady, LANGUAGES, t } from "../i18n";
import { debugState, watchDebugState } from "../debug";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import OptionsPanel from "../components/OptionsPanel.vue";
import ItemView from "../components/ItemView.vue";
import { scoreSkipped, type ItemRules } from "../item/item-rules";
import TitleBar from "../components/TitleBar.vue";
import DonateBar from "../components/DonateBar.vue";
import GggNotice from "../components/GggNotice.vue";
import CrashDialog from "../components/CrashDialog.vue";
import WhatsNew from "../components/WhatsNew.vue";
import HelpGuide from "../components/HelpGuide.vue";
import HelpPage from "../components/HelpPage.vue";
import NotepadPanel from "../components/NotepadPanel.vue";
import { createPlayedReturn } from "../wealth/played-return";
import WealthPanel from "../components/WealthPanel.vue";
import SpanishNote from "../components/SpanishNote.vue";
import SetupView from "../components/SetupView.vue";
import { useFirstSetup } from "../first-setup";
import { spanishNoteHeld } from "../spanish-note";
import { invoke } from "@tauri-apps/api/core";
import { onPageScale, pageScale } from "../page-scale";
import { followUpdates, installUpdate, updateState } from "../updates";
import { APP_NAME } from "../app-name";
import { wraeclastLook } from "../theme";
import { dataOutdated, upstreamNewer, upstreamState, watchUpstream } from "../upstream";
import { applyStrikeRemoved, applyTextColors, getSettings, saveSettings, type Settings } from "../settings";
import { prices, keepPricesFresh, refreshPrices } from "../prices";
import { followLeague } from "../league";
import { marketName } from "../item/market";
import MarketView from "../components/MarketView.vue";
import ExchangeScanner from "../components/ExchangeScanner.vue";
import FlipPanel from "../components/FlipPanel.vue";
import type { ParsedItem } from "../item/parser";
import type { ItemCopyEvent } from "../events";
import { modData, modDataVersion, readCopied, readItem, refreshModData } from "../mod-data";
import { canRead } from "../item/local-data";
import { profileRules, saveProfileRules } from "../profiles";

const item = ref<ParsedItem | null>(null);
// Each item shown: prices refreshed if they're over an hour old (one request at most).
watch(item, () => {
  if (settings.value?.prices) refreshPrices(settings.value.prices);
});
/** Currency, runes, essences…: their price (as in the overlay), not the crafting view. */
const market = computed(() => (item.value ? marketName(item.value, modData, prices.snapshot?.values) : undefined));
const error = ref<string | null>(null);
const pasted = ref("");
const settings = ref<Settings | null>(null);
/** Options view (gear button in the title bar) instead of the item tester. */
const optionsOpen = ref(false);
/** The league of the prices, as in the overlay: "" while unknown. Asked for only when a price is shown. */
const leagues = followLeague(
  () => (settings.value ? (settings.value.prices?.league ?? "") : undefined),
  () => refreshPrices(settings.value?.prices),
);
const league = leagues.league;
watch([market, () => settings.value?.prices?.league], ([shown]) => shown && leagues.check());
/** Help view ("?" in the title bar): each feature and how to use it. */
const helpOpen = ref(false);
const wealthOpen = ref(false);
const playedPending = ref(false);
const playedReturn = createPlayedReturn(
  (pending) => { playedPending.value = pending; },
  () => invoke("send_played", { windowAction: "return" }),
);
watch([wealthOpen, optionsOpen, helpOpen], () => playedReturn.cancel(), { flush: "sync" });
const notepadOpen = ref(false);
/** LazyTrader 2: what to buy on the Currency Exchange with a budget. */
const flipsOpen = ref(false);
function openFlips() {
  openedFrom = null;
  optionsOpen.value = false;
  helpOpen.value = false;
  flipsOpen.value = true;
}
/**
 * LazyTrader 2's Wraeclast theme: the views are tabs in the title bar, and what is rarely needed (the
 * paste test, the data's version) is under the options. Only the drawing depends on it.
 */
const neat = wraeclastLook;
const tabs = computed(() => (neat.value && !setupShown.value ? [
  { id: "item", label: t("Item") }, { id: "market", label: t("Market") }, { id: "wealth", label: t("Wealth") }, { id: "notepad", label: t("Notepad") },
] : undefined));
const tab = computed(() =>
  optionsOpen.value || helpOpen.value ? undefined : notepadOpen.value ? "notepad" : wealthOpen.value ? "wealth" : flipsOpen.value ? "market" : "item");
function openTab(id: string) {
  if (id === tab.value) return;
  if (id === "notepad") return openNotepad();
  openedFrom = null;
  optionsOpen.value = helpOpen.value = notepadOpen.value = enterCode.value = false;
  wealthOpen.value = id === "wealth";
  flipsOpen.value = id === "market";
}
/** The note to open for editing (double-click on a screen note); `seq` refocuses the same note again. */
const noteToEdit = ref<{ id: number; seq: number }>();
function openNotepad(event?: { payload?: unknown }) {
  const id = event?.payload;
  // Opened without one: the last note double-clicked isn't opened again.
  noteToEdit.value = typeof id === "number" ? { id, seq: (noteToEdit.value?.seq ?? 0) + 1 } : undefined;
  openedFrom = null;
  optionsOpen.value = false;
  helpOpen.value = false;
  wealthOpen.value = false;
  flipsOpen.value = false;
  notepadOpen.value = true;
}
watch([optionsOpen, helpOpen, wealthOpen], (views) => { if (views.some(Boolean)) notepadOpen.value = false; });
/** The first setup: in the place of the main page, until it is over. */
const setup = useFirstSetup(settings, () => optionsOpen.value || helpOpen.value || wealthOpen.value || notepadOpen.value || flipsOpen.value);
const { open: setupOpen, shown: setupShown, reopened: setupReopened, place: setupPlace } = setup;
watch(setupShown, (on) => (spanishNoteHeld.value = on));
// Left for the options, one opened from there is over.
watch([optionsOpen, helpOpen], ([options, help]) => { if ((options || help) && setupReopened.value) void setup.end(); });
async function endSetup() {
  if (await setup.end()) optionsOpen.value = true;
}
function openSetup() {
  openedFrom = null;
  optionsOpen.value = false;
  // After the watch above, which only knows of views that open.
  setup.reopen();
}
const crashShown = ref(false);
/** The title bar's pin. */
const pinned = ref(false);
watch([optionsOpen, helpOpen], ([options, help]) => { if (options || help) wealthOpen.value = flipsOpen.value = false; });
watch(optionsOpen, (open) => open && (helpOpen.value = false));
watch(helpOpen, (open) => open && (optionsOpen.value = false));
// Until the settings are there: the language last shown (main.ts).
watch(() => settings.value?.language, (setting) => setting && applyLanguage(setting), { immediate: true });
watch(() => settings.value?.textColors, applyTextColors, { immediate: true, deep: true });
watch(() => settings.value?.overlay.strikeRemoved, applyStrikeRemoved, { immediate: true });
/** Donors don't see the donate bar. */
const supporter = ref(true);
/** "I have a code" in the donate bar: options open on the donor code form. */
const enterCode = ref(false);
const refreshSupporter = async () => (supporter.value = await invoke<boolean>("supporter_status"));
function openCodeForm() {
  enterCode.value = true;
  optionsOpen.value = true;
}

/** Options or help opened from the overlay's buttons: "Back" goes back to the overlay. */
interface OpenedFrom {
  fromOverlay: boolean;
  wasVisible: boolean;
}
let openedFrom: OpenedFrom | null = null;
watch([optionsOpen, helpOpen], ([options, help]) => {
  if (options || help || !openedFrom) return;
  const hideMain = !openedFrom.wasVisible;
  openedFrom = null;
  invoke("back_to_overlay", { hideMain }).catch(() => {});
});

const itemText = ref("");
/** The tiers wanted on a modifier, set on an item. */
const saveRules = (rules: ItemRules) => saveProfileRules(settings, rules);
/** "This is my gear": the item saved in the settings, by hand only. */
async function saveGear(slot: string, text: string | null) {
  settings.value = await saveSettings({ myGear: { [slot]: text || null } });
}
/** Admin: the order book reads saved for measuring (on by default). */
async function toggleBookCaptures() {
  settings.value = await saveSettings({ saveBookCaptures: settings.value?.saveBookCaptures === false });
}

/**
 * Shows an item. A copy in game (fromGame) keeps the options or help open: the overlay shows the
 * item, and the main window (often pinned on the options) stays where it was, the item ready behind.
 */
async function showItem(text: string, fromGame = false) {
  if (!fromGame) {
    openedFrom = null;
    optionsOpen.value = false;
  }
  const asked = ++shows;
  let read: ParsedItem | null = null;
  let failed = "";
  // The first item in its language: shown once its words are there, unless another one was copied meanwhile.
  if (canRead(text)) read = readItem(text);
  else {
    try { read = await readCopied(text); } catch (e) { failed = String(e); }
    if (asked !== shows) return;
  }
  itemText.value = text;
  item.value = read;
  error.value = read ? null : t(failed || "This text is not a Path of Exile 2 item.");
}
/** Items asked for, and copies that failed: only the last one is shown. */
let shows = 0;

let stopUpdates: (() => void) | undefined;
let unlisten: UnlistenFn | undefined;
let unlistenSettings: UnlistenFn | undefined;
let unlistenOptions: UnlistenFn | undefined;
let unlistenHelp: UnlistenFn | undefined;
let unlistenNotepad: UnlistenFn | undefined;
let unlistenGame: UnlistenFn | undefined;
let unlistenSearch: UnlistenFn | undefined;
// The admin's copy: RePoE newer than the data in use → maybe published already (scripts\julkaise-data.ps1),
// looked up now rather than within a day, so that the banner goes as soon as the data is there.
watch(
  () => upstreamState.repoe,
  (repoe) => {
    if (settings.value?.admin && dataOutdated(repoe, modDataVersion.version)) refreshModData(true);
  },
);
/** A search for the options, from a line of the overlay (a new object each time, so it runs again). */
const optionsSearch = ref<{ text: string } | null>(null);
provide(OPEN_OPTIONS, (text) => { optionsSearch.value = { text }; optionsOpen.value = true; });
function dismissMainView(byCross = false) {
  // The cross ends the setup, as Skip setup does; the game coming in front leaves it for later.
  if (setupShown.value) {
    if (byCross) void setup.end();
    else setup.leave();
  }
  playedReturn.cancel();
  notepadOpen.value = false;
  // Clear the return route first: closing must never reopen an overlay.
  openedFrom = null;
  optionsOpen.value = false;
  helpOpen.value = false;
  enterCode.value = false;
  optionsSearch.value = null;
}
/** Windows' text size enlarges the page but not the window: the window follows it. */
const fitMainWindow = () => { invoke("fit_main_window", { pageScale: pageScale() }).catch(() => {}); };
const stopPageScale = onPageScale(fitMainWindow);
const stopPrices = keepPricesFresh(() => settings.value?.prices);
onMounted(async () => {
  watchDebugState();
  fitMainWindow();
  try {
    settings.value = await getSettings();
    stopUpdates = followUpdates();
    watchUpstream(settings.value.admin);
    refreshPrices(settings.value.prices);
    refreshModData();
    refreshSupporter();
    unlistenSettings = await listen<Settings>("settings-changed", ({ payload }) => {
      settings.value = payload;
      watchUpstream(payload.admin);
      refreshSupporter();
      refreshPrices(payload.prices);
    });
    unlistenHelp = await listen<OpenedFrom | null>("open-help", ({ payload }) => {
      helpOpen.value = true;
      openedFrom = payload?.fromOverlay ? payload : null;
    });
    unlistenOptions = await listen<OpenedFrom | null>("open-options", ({ payload }) => {
      openedFrom = payload?.fromOverlay ? payload : null;
      optionsOpen.value = true;
      enterCode.value = false;
    });
    unlistenNotepad = await listen("open-notepad", openNotepad);
    unlistenSearch = await listen<string>("options-search", ({ payload }) => (optionsSearch.value = { text: payload }));
    unlisten = await listen<ItemCopyEvent>("item-copy", ({ payload }) => {
      if (payload.status === "copied") showItem(payload.text, true);
      else { shows++; error.value = t(payload.error); }
    });
    unlistenGame = await listen("game-closed", () => void setup.openWindow().catch(() => {}));
    // On the page before the window shows.
    await nextTick();
    await setup.openWindow();
  } catch {
    // Running in a plain browser (frontend development): no Tauri events.
  }
});
onUnmounted(() => {
  stopPageScale();
  stopPrices();
  leagues.stop();
  playedReturn.cancel();
  stopUpdates?.();
  unlisten?.();
  unlistenSettings?.();
  unlistenOptions?.();
  unlistenHelp?.();
  unlistenSearch?.();
  unlistenNotepad?.();
  unlistenGame?.();
});
</script>

<template>
  <div class="window" :class="{ neat }">
  <TitleBar
    :played-pending="playedPending"
    @closing="dismissMainView"
    @abandon-played="playedReturn.cancel()"
    @pinned="(on) => (pinned = on)"
    :options-open="optionsOpen"
    :help-open="helpOpen"
    :back-open="wealthOpen || notepadOpen || flipsOpen"
    :tabs="tabs"
    :tab="tab"
    @tab="openTab"
    :setup-open="setupOpen"
    :staying="setupShown"
    @toggle-options="optionsOpen = !optionsOpen; enterCode = false"
    @toggle-help="helpOpen = !helpOpen"
    @back="wealthOpen = false; notepadOpen = false; flipsOpen = false"
  />
  <SetupView v-if="setupShown && settings" v-model:place="setupPlace" :settings="settings" :again="setupReopened" @saved="settings = $event" @end="endSetup" />
  <main v-else class="container">
    <!-- Wealth, Notepad and Market are left through the title bar's back arrow, so their buttons only show elsewhere. -->
    <template v-if="!wealthOpen && !notepadOpen && !flipsOpen">
    <button class="wealth-access" @click="wealthOpen = true; optionsOpen = false; helpOpen = false"><AppIcon name="vault" /> {{ t("Wealth") }}</button>
    <button class="wealth-access" @click="openNotepad()"><AppIcon name="notebook-pen" /> {{ t("Notepad") }}</button>
    <button class="wealth-access" @click="openFlips()"><AppIcon name="coins" /> {{ t("Market") }}</button>
    </template>
    <NotepadPanel v-if="notepadOpen && settings" :settings="settings" :focus-note="noteToEdit" @saved="settings = $event" />
    <WealthPanel v-else-if="wealthOpen" :settings="settings" :pinned="pinned" @played-sending="playedReturn.begin()" @played-finished="playedReturn.finish()" @chat-options="optionsSearch = { text: t('Send /played') }; optionsOpen = true" />
    <FlipPanel v-else-if="flipsOpen && settings" :league="settings.prices?.league ?? ''" :book-key="settings.admin ? settings.shortcuts.bookRead.label : ''" />
    <template v-else>
    <div v-if="debugState.recording" class="note-bad recording-banner">
      <span class="dot"></span> {{ t("Recording a problem") }}
      <button @click="optionsOpen = true">{{ t("Options") }}</button>
    </div>
    <div v-if="languageFailed" class="note-bad update-banner" role="alert">
      {{ t("{language} couldn't be loaded.", { language: LANGUAGES[languageFailed] }) }}
      <button @click="languageReady()">{{ t("Try again") }}</button>
    </div>
    <div v-if="updateState.available" class="note-good update-banner">
      {{ t("{app} {version} is available.", { app: APP_NAME, version: updateState.available.version }) }}
      <button v-if="updateState.progress === null" class="primary" @click="installUpdate">{{ t("Install and restart") }}</button>
      <span v-else>{{ t("Downloading… {percent}%", { percent: updateState.progress }) }}</span>
    </div>
    <div v-if="settings?.admin && upstreamNewer()" class="note-warn update-banner">
      {{ t("Admin: LazyPoe2 {version} is out (this one is based on {base}): time to merge it in.", { version: upstreamState.latest!.version, base: upstreamState.latest!.base }) }}
    </div>
    <div v-if="settings?.admin && dataOutdated(upstreamState.repoe, modDataVersion.version)" class="note-warn update-banner">
      {{ t("Admin: the game data is out of date (RePoE {repoe}, this app {version}): run scripts\\julkaise-data.ps1.", { repoe: upstreamState.repoe!, version: modDataVersion.version }) }}
    </div>
    <template v-if="optionsOpen">
      <h1 class="options-title">{{ t("Options") }}</h1>
      <OptionsPanel :start-unlock="enterCode" :start-search="optionsSearch" @open-setup="openSetup" />
    </template>
    <HelpPage v-else-if="helpOpen" :settings="settings" @open-options="optionsOpen = true" />
    <template v-else>
    <HelpGuide v-if="!item" :settings="settings" @open-options="optionsOpen = true" @open-help="helpOpen = true" />
    <details v-else-if="!neat" class="guide-folded">
      <summary>{{ t("What LazyPoe2 does") }}</summary>
      <HelpGuide :settings="settings" @open-options="optionsOpen = true" @open-help="helpOpen = true" />
    </details>

    <p v-if="error" class="error note-bad">{{ error }}</p>
    <MarketView
      v-if="item && market"
      :item="item"
      :name="market"
      :units="settings?.prices?.units"
      :league="league"
      :sellers="false"
      :options="settings?.trade"
    />
    <ItemView v-else-if="item" :item="item" currency-bar :default-currencies="settings?.defaultCurrencies" :multi-currency="settings?.currencyMulti" :show-chances="settings?.showChances"
      :price-units="settings?.prices?.enabled ? settings.prices.units : []"
      :rules="profileRules(settings)"
      :score-levels="settings?.itemCheck?.showScore && !scoreSkipped(item, settings.itemCheck.scoreSkip) ? settings?.itemCheck?.levels : undefined"
      :show-shares="settings?.itemCheck?.enabled !== false && !!settings?.itemCheck?.showShares"
      :my-gear="settings?.myGear"
      :item-text="itemText"
      :compare="settings?.itemCheck?.compare !== false"
      @rules="saveRules"
      @save-gear="saveGear"
      :weapon-sets="settings?.itemCheck?.weaponSets"
      :active-set="settings?.itemCheck?.activeSet" />
    </template>
    <template v-if="neat ? optionsOpen : !optionsOpen && !helpOpen">
    <details v-if="settings?.admin" class="pane exchange-admin">
      <summary>{{ t("Admin: Currency Exchange candidates") }}</summary>
      <label class="check">
        <input type="checkbox" :checked="settings?.saveBookCaptures !== false" @change="toggleBookCaptures" />
        {{ t("Save each order book read for measuring the reading") }}
      </label>
      <ExchangeScanner :league="settings?.prices?.league ?? ''" />
    </details>
    <details class="pane debug">
      <summary>{{ t("Test without the game: paste item text") }}</summary>
      <textarea v-model="pasted" rows="10" :placeholder="t('Paste the text copied with Ctrl+C')"></textarea>
      <button @click="showItem(pasted)">{{ t("Parse") }}</button>
    </details>
    <p class="hint data">{{ t("Mod data: RePoE PoE2 {version} ({date})", { version: modDataVersion.version, date: modDataVersion.date }) }}</p>
    </template>
    </template>
  </main>
  <DonateBar v-if="!supporter && !setupShown" @enter-code="openCodeForm" />
  <!-- Outside the scrolling content and the donate bar: always visible, for supporters too. -->
  <GggNotice class="window-notice" />
  <WhatsNew :setup="!settings || setupOpen" :crash="crashShown" />
  <SpanishNote />
  <CrashDialog @shown="(on) => (crashShown = on)" />
  </div>
</template>

<style scoped>
/* LazyTrader 2's Wraeclast theme: one surface, its parts told apart by thin lines. */
.window.neat { position: relative; gap: 0; padding: 1px; box-shadow: inset 0 0 0 1px var(--edge); }
.neat > :deep(.titlebar) { border-radius: 0; border-bottom: 1px solid var(--line); }
.neat > .container { padding: 1.1em 1.5em; background: none; border-radius: 0; }
.neat .wealth-access { display: none; }
.neat > .window-notice { border-top: 1px solid var(--line); border-radius: 0; background: none; color: var(--muted); text-align: left; }
.neat > :deep(.donate-bar) + .window-notice { padding-right: 15em; }
/* Admin (LazyTrader 2): the order book capture switch. */
.exchange-admin .check { display: flex; gap: 0.5rem; align-items: center; margin: 0.4rem 0; }
/* The title bar stays put; only the content scrolls. */
.window { display: flex; flex-direction: column; gap: 4px; height: 100vh; box-sizing: border-box; padding: 6px; background: var(--lead-solid); }
.container { flex: 1; min-height: 0; overflow-y: auto; padding: 1em 1.1em; background: var(--page); border-radius: 5px; }
.wealth-access { margin: 0 0.4em 0.8em 0; padding: 0.4em 0.9em; }
.window-notice { flex: none; padding: 0.35em 1em 0.4em; background: var(--page); border-radius: 5px 5px 11px 11px; text-align: center; }
.recording-banner, .update-banner { display: flex; flex-wrap: wrap; align-items: center; gap: 0.4em 0.6em; margin-bottom: 0.6em; }
.recording-banner button { margin-left: auto; }
.recording-banner .dot { width: 0.7em; height: 0.7em; border-radius: 50%; background: var(--rec); box-shadow: 0 0 0 1.5px var(--text); }
.guide-folded { margin-bottom: 0.6em; }
.guide-folded summary { margin-bottom: 0.4em; font-weight: 600; }
.data { margin: 1em 0 0; color: var(--muted); font-size: calc(var(--u) * 0.88); }
.options-title { margin: 0 0 0.3em; }
.debug { margin-top: 1em; background: var(--pane-solid); }
.debug textarea { width: 100%; margin: 0.5em 0; }
</style>
