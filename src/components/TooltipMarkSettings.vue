<script setup lang="ts">
// The tier marks coloured on the game's own tooltip while Alt is held (tooltip-marks.ts).
import { onMounted, onUnmounted, ref } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { saveSettings, type Settings } from "../settings";
import { LANGUAGES, t, type Language } from "../i18n";
import TooltipLanguageNote from "./TooltipLanguageNote.vue";

type Marks = Settings["tooltipMarks"];
const props = defineProps<{ marks: Marks }>();
const emit = defineEmits<{ saved: [settings: Settings] }>();

const DEFAULT_COLOURS = { tierColor: "#ffc53d", good: "#8fd6a8", fair: "#f0a65a", low: "#ff7a6b" };
/** The most tiers a modifier has. */
const TIERS = Array.from({ length: 13 }, (_, i) => i + 1);
const GRADES = [
  { key: "good", name: "★ good tiers" },
  { key: "fair", name: "⚠ fair tiers" },
  { key: "low", name: "⛔ low tiers" },
] as const;

/** The languages Windows only reads with a text recognition of their own, by its name in Windows. */
const OWN_RECOGNITION: Partial<Record<Language, string>> = { ru: "ru-RU", ko: "ko-KR", "zh-Hant": "zh-TW" };
/** From Microsoft's documentation: adds Windows' text recognition for a language. */
const addRecognition = (language: Language | null) =>
  `Get-WindowsCapability -Online | Where-Object { $_.Name -Like 'Language.OCR*${(language && OWN_RECOGNITION[language]) ?? "en-US"}*' } | Add-WindowsCapability -Online`;
/** The game's language, null before the first item copied, and whether Windows can read it; looked at again when the
 *  user comes back from Windows' settings or from the game. */
const game = ref<{ language: Language | null; readable: boolean }>({ language: null, readable: true });
const look = async () => {
  game.value = await invoke<typeof game.value>("tooltip_readable").catch(() => ({ language: null, readable: true }));
};
onMounted(() => {
  void look();
  window.addEventListener("focus", look);
});
onUnmounted(() => window.removeEventListener("focus", look));

const save = async (tooltipMarks: Partial<Marks>) => emit("saved", await saveSettings({ tooltipMarks }));
const picked = (e: Event) => (e.target as HTMLInputElement).value;
/** What is being typed as the delay, and its save to come: the box only tells it is done when it is left, and going back
 *  to the game to try it isn't always leaving it. */
const typed = ref<string | null>(null);
let later: ReturnType<typeof setTimeout> | undefined;
const saveDelay = () => {
  clearTimeout(later);
  later = undefined;
  if (typed.value === null) return;
  const ms = Number(typed.value);
  const delayMs = typed.value.trim() === "" || !Number.isFinite(ms) ? 50 : Math.min(500, Math.max(0, Math.round(ms)));
  if (delayMs !== props.marks.delayMs) return save({ delayMs });
};
const typeDelay = (e: Event) => {
  typed.value = picked(e);
  clearTimeout(later);
  // Emptied to type another one: nothing to save yet.
  later = typed.value.trim() === "" ? undefined : setTimeout(saveDelay, 500);
};
const leaveDelay = async (e: Event) => {
  typed.value ??= picked(e);
  await saveDelay();
  typed.value = null;
  (e.target as HTMLInputElement).value = String(props.marks.delayMs);
};
onUnmounted(() => {
  if (later) void saveDelay();
});
const toggleTier = (tier: number) => {
  const { tiers } = props.marks;
  return save({ tiers: tiers.includes(tier) ? tiers.filter((n) => n !== tier) : [...tiers, tier].sort((a, b) => a - b) });
};
</script>

<template>
  <div v-if="!game.readable" class="note-warn unreadable" role="status">
    <p v-if="game.language && OWN_RECOGNITION[game.language]">{{ t("Nothing can be coloured in this language yet: Windows has no text recognition for it on this computer. To add it, open Windows Settings → Time & language → Language & region → Add a language, choose {language} and install it with its optional features. This message goes away once it is there.", { language: LANGUAGES[game.language] }) }}</p>
    <p v-else>{{ t("Nothing can be coloured on this computer yet: Windows has no text recognition for English, French or Spanish. To add it, open Windows Settings → Time & language → Language & region → Add a language, choose one of the three and install it with its optional features. This message goes away once it is there.") }}</p>
    <p>{{ t("Or open PowerShell as administrator and run this line (it can take several minutes):") }}</p>
    <code>{{ addRecognition(game.language) }}</code>
  </div>
  <TooltipLanguageNote v-if="game.language && game.language !== 'en'" :game="game.language" :readable="game.readable" />
  <label class="check">
    <input type="checkbox" :checked="marks.enabled" @change="save({ enabled: !marks.enabled })" />
    <span>
      <span class="name">{{ t("Colour the game's own tooltip while Alt is held") }}</span>
      <span class="help">{{
        t(
          "Hold Alt over an item: each modifier marked in Options → Item check takes its mark's colour on the game's tooltip. For rare and magic items, in a game in English, French, Spanish, Russian, Korean or Traditional Chinese. A line that isn't recognised for certain keeps the game's colour. Each press of Alt reads the screen once: for another item, release Alt and press it again. LazyPoe2 sends no key and never touches the clipboard.",
        )
      }}</span>
      <span class="help">{{ t("The game's language is the one of the last item you copied with LazyPoe2: after each start, copy one first, with the price check for example. Russian, Korean and Traditional Chinese also need Windows' text recognition for that language: without it, nothing is coloured, and Options → Item check says how to add it.") }}</span>
      <span class="help">{{ t("Only English was tested in the game. In the other languages, colours may be missing or wrong: tell us on Discord whether it works or not, with a screenshot of the item's tooltip if you can.") }}</span>
      <span class="help">{{ t("Waystones and tablets too: each line you marked in the map check takes its mark's colour, brick as low tiers, dangerous as fair, wanted as good. Nothing is coloured on them when the map check is turned off, and their tier labels keep the game's colour.") }}</span>
      <span class="help">{{ t("Not for unique or normal items. Jewels, flasks, charms and relics were never tried on a real screen. If nothing is coloured, click in the game first: it must be the active window.") }}</span>
      <span class="help">{{ t("Print Screen leaves the colours on: keep Alt held to take a picture of them.") }}</span>
      <span class="help">{{ t("Nothing is kept on your computer, except while you record a problem (Options → About).") }}</span>
    </span>
  </label>
  <div class="more" :class="{ off: !marks.enabled }">
    <label class="delay">
      <span class="name">{{ t("Delay before reading the tooltip") }}</span>
      <input type="number" min="0" max="500" step="10" :value="typed ?? marks.delayMs" :disabled="!marks.enabled" @input="typeDelay" @change="leaveDelay" />
      <span class="help">{{
        t("ms (50 by default). Shorter, the colours come sooner. If nothing is coloured, or if the colours are out of place, make it longer: a slower computer needs more time to show the game's detailed tooltip. Applies from the next press.")
      }}</span>
    </label>
    <label class="check">
      <input type="checkbox" :checked="marks.tierLabels" :disabled="!marks.enabled" @change="save({ tierLabels: !marks.tierLabels })" />
      <span>
        <span class="name"
          >{{ t("Highlight the tier labels (T1, T2…)") }}
          <input type="color" :value="marks.tierColor" :disabled="!marks.enabled || !marks.tierLabels" :title="t('Colour of the tier labels')" @click.stop @change="save({ tierColor: picked($event) })"
        /></span>
        <span class="help">{{ t("At the right of the game's tooltip, whether the modifier is marked or not. Tiers to highlight:") }}</span>
      </span>
    </label>
    <div class="tiers">
      <label v-for="n in TIERS" :key="n"><input type="checkbox" :checked="marks.tiers.includes(n)" :disabled="!marks.enabled || !marks.tierLabels" @change="toggleTier(n)" /> T{{ n }}</label>
    </div>
    <p class="name">{{ t("Colours of your marks on the game's tooltip") }}</p>
    <div class="colors">
      <label v-for="g in GRADES" :key="g.key"><input type="color" :value="marks[g.key]" :disabled="!marks.enabled" @change="save({ [g.key]: picked($event) })" /> {{ t(g.name) }}</label>
      <button type="button" :disabled="!marks.enabled" @click="save({ ...DEFAULT_COLOURS })">{{ t("Default colours") }}</button>
    </div>
  </div>
</template>

<style scoped>
.unreadable { margin-bottom: 0.8em; }
.unreadable p { margin: 0 0 0.4em; }
.unreadable code { user-select: text; overflow-wrap: anywhere; }
.more { margin: 0.5em 0 0.8em 1.7em; }
.more.off { opacity: 0.55; }
.more input[type="color"] { vertical-align: middle; }
.delay { display: block; margin-bottom: 0.6em; }
.delay input { width: 5em; margin: 0 0.5em; }
.tiers { display: flex; flex-wrap: wrap; gap: 0.3em 0.9em; margin: 0.4em 0 0.7em 1.7em; }
.tiers label { white-space: nowrap; }
.colors { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5em 1.2em; margin-top: 0.4em; }
</style>
