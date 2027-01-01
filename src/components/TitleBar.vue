<!-- Lucide icons: ISC / Feather MIT; see public/lucide-LICENSE.txt. -->
<script setup lang="ts">
import AppIcon from "./AppIcon.vue";
// Title bar of the main window, which has no system frame (decorations: false).
// Dragging the bar moves the window; double-clicking it maximises.
import { closeOptionsWindow, onOutsideFocus } from "../options-window";
import { pinRemembered, rememberPin } from "../main-window-pin";
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getVersion } from "@tauri-apps/api/app";
import { getCurrentWindow } from "@tauri-apps/api/window";
import LanguagePicker from "./LanguagePicker.vue";
import { t } from "../i18n";
import { APP_ICON as icon, APP_NAME } from "../app-name";
import { invoke } from "@tauri-apps/api/core";

// backOpen: a view without its own title bar button (Wealth, Notepad) is open; the back arrow closes it.
const props = defineProps<{ optionsOpen?: boolean; helpOpen?: boolean; backOpen?: boolean; playedPending?: boolean;
  /** The first setup is open: What's new waits for its end. On screen (`staying`), it stays while another program than the game is in front. */
  setupOpen?: boolean; staying?: boolean;
  /** LazyTrader 2's Wraeclast theme: the window's views as tabs, in the place of the name; the open one (none: options or help). */
  tabs?: { id: string; label: string }[]; tab?: string }>();
const emit = defineEmits<{ toggleOptions: []; toggleHelp: []; back: []; closing: [byCross: boolean]; abandonPlayed: []; pinned: [on: boolean]; tab: [id: string] }>();

const edition = __EDITION__;
const version = ref("");
/** "Beta 1.2.3" on the beta branch, "1.2.3" on main; whichever part is missing is left out. */
const release = computed(() => [edition, version.value].filter(Boolean).join(" "));
onMounted(async () => {
  try {
    version.value = await getVersion();
  } catch {
    // The browser demo has no application version.
  }
});
const showWhatsNew = () => window.dispatchEvent(new Event("show-whats-new"));
const win = () => getCurrentWindow();
/** Pinned: the window stays above the game (and every other window) until unpinned, also after a close or a restart (LazyTrader 2). */
const pinned = ref(false);
watch(pinned, (on) => emit("pinned", on));
async function togglePin() {
  pinned.value = !pinned.value;
  rememberPin(pinned.value);
  await win().setAlwaysOnTop(pinned.value);
}
onMounted(async () => {
  if (!pinRemembered()) return;
  try {
    await win().setAlwaysOnTop(true);
    pinned.value = true;
  } catch {
    // Refused: shown unpinned, as it is.
  }
});
const minimize = () => { emit("abandonPlayed"); return win().minimize(); };
const toggleMaximize = () => win().toggleMaximize();
// Closing hides the window to the tray (handled in tray.rs). LazyTrader 2: it comes back pinned if it was.
const keepPin = async () => {};
async function close(byCross = false) {
  await closeOptionsWindow(() => emit("closing", byCross), keepPin, () => win().close());
}
let unlistenGame: UnlistenFn | undefined;
let unlistenFront: UnlistenFn | undefined;
onMounted(async () => {
  unlistenGame = await listen("outside-focused", () => {
    // Ignore a queued notification once this webview has already regained focus.
    if (document.hasFocus()) return;
    // /played temporarily gives the game focus; preserve Wealth and its result.
    if (props.playedPending) {
      invoke("send_played", { windowAction: "hide" }).catch(() => {});
      return;
    }
    // Looking at another overlay's keys doesn't close the setup: only the game does, below.
    if (props.staying) return;
    onOutsideFocus(pinned.value, close);
  });
  unlistenFront = await listen("game-in-front", () => { if (props.staying) onOutsideFocus(pinned.value, close); });
});
onUnmounted(() => { unlistenGame?.(); unlistenFront?.(); });
</script>

<template>
  <header class="titlebar" data-tauri-drag-region>
    <img :src="icon" alt="" class="icon" data-tauri-drag-region />
    <nav v-if="tabs" class="tabs">
      <button v-for="view in tabs" :key="view.id" type="button" :class="{ on: view.id === tab }" :title="view.label" :aria-current="view.id === tab ? 'page' : undefined" @click="$emit('tab', view.id)">{{ view.label }}</button>
    </nav>
    <div class="title" :class="{ small: tabs }" data-tauri-drag-region>{{ tabs ? "" : APP_NAME }}<template v-if="release">{{ tabs ? "" : " - " }}<button
      type="button"
      class="release"
      :class="{ edition }"
      :disabled="setupOpen"
      :title="t('What\'s new')"
      :aria-label="t('What\'s new')"
      @click="showWhatsNew"
    >{{ release }}</button></template><LanguagePicker compact /></div>
    <div class="buttons">
      <button
        v-if="backOpen"
        class="back on"
        :title="t('Back')"
        :aria-label="t('Back')"
        @click="$emit('back')"
      >
        <AppIcon name="chevron-left"/>
      </button>
      <button
        class="help"
        :class="{ on: helpOpen }"
        :title="t(helpOpen ? 'Back' : 'Help')"
        :aria-label="t(helpOpen ? 'Back' : 'Help')"
        @click="$emit('toggleHelp')"
      >
        <AppIcon v-if="!helpOpen" name="circle-question-mark" class="big"/>
        <AppIcon v-else name="chevron-left"/>
      </button>
      <button
        class="gear"
        :class="{ on: optionsOpen }"
        :title="t(optionsOpen ? 'Back' : 'Options')"
        :aria-label="t(optionsOpen ? 'Back' : 'Options')"
        @click="$emit('toggleOptions')"
      >
        <AppIcon v-if="!optionsOpen" name="settings" class="big"/>
        <AppIcon v-else name="chevron-left"/>
      </button>
      <button
        class="pin"
        :class="{ on: pinned }"
        :title="t(pinned ? 'Unpin (other windows can cover it again)' : 'Pin: keep this window above the game')"
        :aria-label="t('Pin')"
        @click="togglePin"
      >
        <AppIcon :name="pinned ? 'pin-off' : 'pin'" class="big"/>
      </button>
      <button :title="t('Minimize')" :aria-label="t('Minimize')" @click="minimize">
        <AppIcon name="minus"/>
      </button>
      <button :title="t('Maximize')" :aria-label="t('Maximize')" @click="toggleMaximize">
        <AppIcon name="maximize"/>
      </button>
      <button class="close" :title="t('Close to the tray')" :aria-label="t('Close')" @click="close(true)">
        <AppIcon name="x"/>
      </button>
    </div>
  </header>
</template>

<style scoped>
.titlebar { display: flex; align-items: center; gap: 0.6em; height: 2.9em; flex: none; padding-left: 0.8em; border-radius: 11px 11px 5px 5px; user-select: none; }
.icon { width: 1.4em; height: 1.4em; }
.title { display: flex; align-items: center; gap: 0.35em; flex: 1; min-width: 0; white-space: nowrap; color: var(--text); font-weight: 800; font-size: calc(var(--u) * 1.08); }
.tabs { display: flex; flex: 0 1 auto; min-width: 0; height: 100%; }
.tabs button { min-width: 0; height: 100%; padding: 0 0.9em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; border-radius: 0; background: none; box-shadow: inset 0 -2px 0 transparent; color: var(--muted); font-weight: 600; }
.tabs button:hover { color: var(--text); }
.tabs button.on { box-shadow: inset 0 -2px 0 var(--accent); color: var(--text); }
.tabs button:focus-visible { outline-offset: -3px; }
.title.small .release { color: inherit; }
.tabs ~ .buttons button:not(.on, :hover) svg { background: none; box-shadow: none; }
/* A narrow window: the version is in the options too. */
@media (max-width: 660px) {
  .tabs button { padding: 0 0.4em; font-size: calc(var(--u) * 0.93); }
  .icon:has(+ .tabs) { display: none; }
  .title.small .release { display: none; }
}
/* The tabs leave a view too. */
.tabs ~ .buttons .back { display: none; }
.title.small { flex: 1 0 auto; justify-content: flex-end; color: var(--muted); font-family: var(--font); font-size: calc(var(--u) * 0.85); font-weight: 400; }
.release { padding: 0 0.2em; margin: 0 -0.2em; font: inherit; background: none; border-radius: 3px; white-space: nowrap; }
.release.edition { color: var(--accent); }
.release:disabled { color: inherit; background: none; }
.release.edition:disabled { color: var(--accent); }
.release:hover:not(:disabled) { background: none; text-decoration: underline; text-underline-offset: 3px; }
/* Dark discs: readable on any colour of the glass. The whole height of the bar is clickable. */
.buttons { display: flex; height: 100%; padding-right: 0.35em; }
.buttons button { display: grid; place-items: center; width: calc(var(--u) * 2.35); height: 100%; padding: 0; background: none; border-radius: 9px; font-size: calc(var(--u) * 0.93); }
.buttons button:focus-visible { outline-offset: -3px; }
.buttons svg { box-sizing: content-box; width: 0.85em; height: 0.85em; padding: 0.55em; border-radius: 50%; background: var(--disc); box-shadow: inset 0 0 0 1px var(--line2); }
.buttons svg.big { width: 1.05em; height: 1.05em; padding: 0.45em; }
.buttons button:hover svg { background: var(--btn-hover); }
.buttons button.on svg { background: var(--sel); color: var(--sel-ink); }
.buttons button.close:hover svg { background: var(--close); }
</style>
