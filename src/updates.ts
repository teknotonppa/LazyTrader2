// New versions of LazyPoe2 on its GitHub releases (Tauri updater's check).
//
// Local version: found, never installed. The author's installer would replace this build (and
// its changes) by his: a new version is merged into the local one and built here instead
// (PAIKALLISET-MUUTOKSET.md). Its window may only check (capabilities/main.json).

import { markRaw, reactive } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { getSettings, saveSettings } from "./settings";
import { debugLog } from "./debug";

const DAY = 24 * 60 * 60;

export const updateState = reactive({
  /** A newer version, once found. */
  available: null as Update | null,
  checking: false,
  /** Result of the last check, shown in the settings. */
  message: "",
});

export const logMessage = (message: string) => invoke("log_message", { message }).catch(() => {});

export async function checkForUpdate(manual: boolean): Promise<void> {
  if (updateState.checking) return;
  updateState.checking = true;
  updateState.message = "";
  try {
    const update = await check();
    // markRaw: the Update object uses private class fields, which fail through Vue's proxy
    // ("Cannot read private member…": the 0.1.0 and 0.2.0 updates failed so).
    updateState.available = update ? markRaw(update) : null;
    updateState.message = update ? `LazyPoe2 ${update.version} is out: not installed here, it is merged into this version.` : "No newer LazyPoe2.";
    debugLog(`updates: ${manual ? "checked by the user" : "daily check"}: ${update ? `${update.version} available` : "up to date"}`);
    await saveSettings({ lastUpdateCheck: Math.floor(Date.now() / 1000) });
  } catch (e) {
    updateState.message = "Couldn't check for updates.";
    logMessage(`Update check failed: ${e}`);
    debugLog(`updates: check failed: ${e}`);
    if (!manual) updateState.message = "";
  } finally {
    updateState.checking = false;
  }
}

/** At startup: checks once a day, unless turned off in the settings. */
export async function dailyUpdateCheck(): Promise<void> {
  const settings = await getSettings();
  if (!settings.checkUpdates) return;
  if (Date.now() / 1000 - settings.lastUpdateCheck < DAY) return;
  await checkForUpdate(false);
}
