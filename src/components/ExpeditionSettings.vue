<script setup lang="ts">
// Expedition: the island rumours, the runes of the Remnants and the Sagas, each with its tier and description.
// All of them can be changed, added or deleted; only what differs from the app's list is saved (expedition.ts).
import { computed, nextTick, onMounted, onUnmounted, ref } from "vue";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { openUrl } from "@tauri-apps/plugin-opener";
import { applyChanges, getSettings, saveSettings, type Settings } from "../settings";
import {
  EXPEDITION,
  EXPEDITION_SOURCE,
  EXPEDITION_TIERS,
  entryChange,
  expeditionEntries,
  isChanged,
  newEntry,
  removeEntry,
  resetEntry,
  restoreEntry,
  tierRank,
  type ExpeditionChange,
  type ExpeditionEntry,
  type ExpeditionFields,
  type ExpeditionKind,
  type ExpeditionTier,
} from "../item/expedition";
import { remembered } from "../options-place";
import { t } from "../i18n";

const settings = ref<Settings | null>(null);
const search = remembered("expedition.search", "");
const onlyChanged = remembered("expedition.onlyChanged", false);
const failed = ref(false);

const GROUPS: { kind: ExpeditionKind; title: string; detail: string; add: string }[] = [
  { kind: "rumour", title: "Island rumours", detail: "Zone", add: "Add a rumour" },
  { kind: "rune", title: "Remnant runes", detail: "Effect", add: "Add a rune" },
  { kind: "saga", title: "Sagas", detail: "Zone", add: "Add a Saga" },
];

const edits = computed(() => settings.value?.expedition ?? {});
const entries = computed(() => expeditionEntries(edits.value));
const deleted = computed(() => EXPEDITION.filter((e) => edits.value[e.id]?.removed));
/** Best tier first, as it was when the list was shown: a row doesn't move away while its tier is being changed. */
const order = ref(new Map<string, number>());
const sortAgain = () => (order.value = new Map(entries.value.map((e) => [e.id, tierRank(e.tier)])));
const rankOf = (e: ExpeditionEntry) => order.value.get(e.id) ?? tierRank(e.tier);

const groups = computed(() => {
  const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
  const wanted = (e: ExpeditionEntry) => {
    const text = `${e.name} ${e.detail} ${e.text}`.toLowerCase();
    return (!onlyChanged.value || isChanged(edits.value, e.id)) && words.every((w) => text.includes(w));
  };
  return GROUPS.map((g) => ({
    ...g,
    rows: entries.value.filter((e) => e.kind === g.kind && (wanted(e) || e.id === editing.value)).sort((a, b) => rankOf(a) - rankOf(b)),
    deleted: deleted.value.filter((e) => e.kind === g.kind),
  }));
});

/** One save at a time, in order. */
let queue: Promise<unknown> = Promise.resolve();
async function save(change: ExpeditionChange) {
  if (!settings.value || !Object.keys(change).length) return;
  settings.value = { ...settings.value, expedition: applyChanges(edits.value, change) };
  const run = queue.then(() => saveSettings({ expedition: change }));
  queue = run.catch(() => undefined);
  try {
    await run;
    failed.value = false;
  } catch {
    // Not saved: shown as it really is.
    settings.value = await getSettings();
    failed.value = true;
  }
}

/** The entry whose fields are open: its id, or "new:" and a kind. */
const editing = ref<string | null>(null);
const draft = ref<ExpeditionFields>({ name: "", detail: "", tier: "B", text: "" });
const form = ref<HTMLElement[]>([]);
async function open(id: string, fields: ExpeditionFields) {
  editing.value = id;
  draft.value = { name: fields.name, detail: fields.detail, tier: fields.tier, text: fields.text };
  await nextTick();
  form.value[0]?.querySelector("input")?.focus?.();
}
const openNew = (kind: ExpeditionKind) => open(`new:${kind}`, { name: "", detail: "", tier: "B", text: "" });
function saveDraft(kind: ExpeditionKind) {
  if (!draft.value.name.trim() || !editing.value) return;
  save(editing.value.startsWith("new:") ? newEntry(edits.value, kind, draft.value) : entryChange(edits.value, editing.value, draft.value));
  editing.value = null;
}
const setTier = (id: string, tier: string) => save(entryChange(edits.value, id, { tier: tier as ExpeditionTier }));
function putBack(id: string) {
  if (editing.value === id) editing.value = null;
  save(resetEntry(id));
}

/** Deleting an entry of the user's own, or every change, asks for a second click. */
const armed = ref<string | null>(null);
let disarm: number | undefined;
function confirmed(action: string): boolean {
  window.clearTimeout(disarm);
  if (armed.value === action) {
    armed.value = null;
    return true;
  }
  armed.value = action;
  disarm = window.setTimeout(() => (armed.value = null), 4000);
  return false;
}
const isOwn = (id: string) => id.startsWith("own-");
function remove(id: string) {
  // One of the app's can be brought back: no question asked.
  if (isOwn(id) && !confirmed(id)) return;
  if (editing.value === id) editing.value = null;
  save(removeEntry(id));
}
async function resetAll() {
  if (!confirmed("all")) return;
  editing.value = null;
  await save(Object.fromEntries(Object.keys(edits.value).map((id) => [id, null])));
  sortAgain();
}

let unlisten: UnlistenFn | undefined;
onMounted(async () => {
  settings.value = await getSettings();
  sortAgain();
  unlisten = await listen<Settings>("settings-changed", ({ payload }) => (settings.value = payload));
});
onUnmounted(() => {
  unlisten?.();
  window.clearTimeout(disarm);
});
</script>

<template>
  <section v-if="settings" class="expedition">
    <h2>{{ t("Expedition") }}</h2>
    <p class="help">
      {{ t("A tier and a short description for the island rumours, the runes of the Remnants and the Sagas. Change any of them, delete the ones you don't want, add your own. Your changes stay when LazyPoe2 is updated, and are in the backup of your settings.") }}
    </p>
    <p class="help">
      {{ t("In the game, open Uncharted Waters and press {key}: the tier, the zone and the description of each rumour show, and the best one stands out. The runes and the Sagas are only listed here: the screen isn't read for them.", { key: settings.shortcuts.screenRead?.label || t("Not set") }) }}
    </p>
    <p class="help">
      {{ t("The tiers come from ConquestCapped's Expedition tier list; the descriptions are in our own words.") }}
      <button class="link" @click="openUrl(EXPEDITION_SOURCE)">{{ t("Open the guide") }}</button>
    </p>
    <p class="help">
      {{ t("The zones are the ones of the game's files. For “Somethin' fishy...” and “Bleak and awful...”, the guide has them the other way round: here, each tier follows its zone. Correct them if the game shows you otherwise.") }}
    </p>

    <div class="row">
      <input v-model="search" class="search" type="search" :placeholder="t('Search a rumour, a rune, a zone…')" />
      <label class="check small"><input v-model="onlyChanged" type="checkbox" /> {{ t("Only the ones I changed") }}</label>
      <button :disabled="!Object.keys(edits).length" :class="{ armed: armed === 'all' }" @click="resetAll">
        {{ t(armed === "all" ? "Click again to lose all your changes" : "Reset the whole section") }}
      </button>
    </div>
    <p v-if="failed" class="note-bad">{{ t("The change couldn't be saved.") }}</p>

    <div v-for="g in groups" :key="g.kind" class="group" :data-kind="g.kind">
      <h3>{{ t(g.title) }} <span class="count">{{ g.rows.length }}</span></h3>
      <ul v-if="g.rows.length">
        <li v-for="e in g.rows" :key="e.id" class="entry">
          <div class="line">
            <select class="grade" :data-tier="e.tier" :value="e.tier" :title="t('Tier')" :aria-label="t('Tier of {name}', { name: e.name })" @change="setTier(e.id, ($event.target as HTMLSelectElement).value)">
              <option v-for="tier in EXPEDITION_TIERS" :key="tier" :value="tier">{{ tier }}</option>
            </select>
            <span class="body">
              <span class="title"><strong>{{ e.name }}</strong><span v-if="e.detail" class="detail"> · {{ e.detail }}</span></span>
              <span v-if="e.text" class="text">{{ e.text }}</span>
            </span>
            <span class="actions">
              <button v-if="!isOwn(e.id) && isChanged(edits, e.id)" class="reset" :title="t('Put back the tier and the texts of the original list')" @click="putBack(e.id)">{{ t("Reset") }}</button>
              <button class="edit" :aria-expanded="editing === e.id" @click="editing === e.id ? (editing = null) : open(e.id, e)">{{ t("Edit") }}</button>
              <button class="delete" :class="{ armed: armed === e.id }" @click="remove(e.id)">{{ t(armed === e.id ? "Click again to delete" : "Delete") }}</button>
            </span>
          </div>
          <form v-if="editing === e.id" ref="form" class="fields" @submit.prevent="saveDraft(g.kind)">
            <label><span>{{ t("Name") }}</span><input v-model="draft.name" type="text" maxlength="80" /></label>
            <label><span>{{ t(g.detail) }}</span><input v-model="draft.detail" type="text" maxlength="200" /></label>
            <label><span>{{ t("Description") }}</span><textarea v-model="draft.text" rows="3" maxlength="600" /></label>
            <p v-if="g.kind === 'rumour'" class="help">{{ t("The name is what the rumour is recognised by on screen: write it as the game does.") }}</p>
            <div class="row">
              <button type="submit" class="primary" :disabled="!draft.name.trim()">{{ t("Save") }}</button>
              <button type="button" @click="editing = null">{{ t("Cancel") }}</button>
            </div>
          </form>
        </li>
      </ul>
      <p v-else class="help">{{ t("Nothing to show here.") }}</p>

      <form v-if="editing === `new:${g.kind}`" ref="form" class="fields new" @submit.prevent="saveDraft(g.kind)">
        <label>
          <span>{{ t("Tier") }}</span>
          <select v-model="draft.tier" class="grade" :data-tier="draft.tier">
            <option v-for="tier in EXPEDITION_TIERS" :key="tier" :value="tier">{{ tier }}</option>
          </select>
        </label>
        <label><span>{{ t("Name") }}</span><input v-model="draft.name" type="text" maxlength="80" /></label>
        <label><span>{{ t(g.detail) }}</span><input v-model="draft.detail" type="text" maxlength="200" /></label>
        <label><span>{{ t("Description") }}</span><textarea v-model="draft.text" rows="3" maxlength="600" /></label>
        <p v-if="g.kind === 'rumour'" class="help">{{ t("The name is what the rumour is recognised by on screen: write it as the game does.") }}</p>
        <div class="row">
          <button type="submit" class="primary" :disabled="!draft.name.trim()">{{ t("Save") }}</button>
          <button type="button" @click="editing = null">{{ t("Cancel") }}</button>
        </div>
      </form>
      <button v-else class="add" @click="openNew(g.kind)">+ {{ t(g.add) }}</button>

      <div v-if="g.deleted.length" class="row deleted">
        <span class="help inline">{{ t("Deleted:") }}</span>
        <button v-for="e in g.deleted" :key="e.id" :title="t('Bring it back')" @click="save(restoreEntry(edits, e.id))">↩ {{ e.name }}</button>
      </div>
    </div>
  </section>
</template>

<style scoped>
input.search { width: 17em; }
.group { display: grid; gap: 0.25em; margin-top: 0.9em; }
h3 { margin: 0; }
.count { color: var(--muted); font-weight: 400; font-size: calc(var(--u) * 0.88); }
ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.15em; }
.entry { padding: 0.35em 0.6em; border-radius: 5px; background: var(--raised); }
.line { display: flex; align-items: flex-start; gap: 0.6em; }
.body { flex: 1; min-width: 0; display: flex; flex-direction: column; overflow-wrap: anywhere; }
.detail { color: var(--text2); }
.text { color: var(--muted); font-size: calc(var(--u) * 0.88); line-height: 1.35; }
.actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 0.25em; flex: none; max-width: 45%; }
.actions button, .deleted button { padding: 0.15em 0.6em; font-size: calc(var(--u) * 0.85); }
.fields { display: grid; gap: 0.35em; margin: 0.5em 0 0.2em; }
.fields.new { padding: 0.5em 0.7em; border-radius: 5px; background: var(--raised); }
.fields label { display: grid; grid-template-columns: 6.5em 1fr; align-items: center; gap: 0.5em; }
.fields label .grade { justify-self: start; }
.fields textarea { resize: vertical; font: inherit; }
.fields .row { margin: 0; }
.add { justify-self: start; }
.deleted { margin: 0; }
</style>
