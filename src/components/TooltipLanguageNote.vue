<script setup lang="ts">
// The colours with Alt were only tested in a game in English. In another language: says so, and asks for a report on
// Discord. Always there in the options; in the overlay, once per language, until it is closed.
import { openUrl } from "@tauri-apps/plugin-opener";
import { LANGUAGES, t, type Language } from "../i18n";
import { DISCORD_URL } from "../links";
import AppIcon from "./AppIcon.vue";

/** `readable`: Windows can read this language here. `closable`: with its own buttons, in the overlay. */
defineProps<{ game: Exclude<Language, "en">; readable: boolean; closable?: boolean }>();
const emit = defineEmits<{ close: []; options: [] }>();
const report = () => {
  void openUrl(DISCORD_URL);
  emit("close");
};
</script>

<template>
  <div class="note-warn untested" role="note">
    <p class="title">{{ t("Colours with Alt: {language}", { language: LANGUAGES[game] }) }}</p>
    <p v-if="closable && !readable">{{ t("Nothing can be coloured yet: Windows can't read this language on this computer. What to do is in Options → Item check.") }}</p>
    <p>{{ t("This language couldn't be tested in the game: colours may be missing or wrong. Tell us on Discord whether it works or not, with a screenshot of the item's tooltip if you can.") }}</p>
    <div class="buttons">
      <button type="button" @click="report">{{ t("Report on Discord") }} <AppIcon name="external-link" /></button>
      <button v-if="closable && !readable" type="button" @click="emit('options')">{{ t("Open the options") }}</button>
      <button v-if="closable" type="button" @click="emit('close')">{{ t("Close") }}</button>
    </div>
  </div>
</template>

<style scoped>
.untested { margin-bottom: 0.8em; line-height: 1.4; }
.untested p { margin: 0 0 0.4em; color: inherit; overflow-wrap: anywhere; }
.untested .title { font-weight: 700; }
.buttons { display: flex; flex-wrap: wrap; gap: 0.4em; }
</style>
