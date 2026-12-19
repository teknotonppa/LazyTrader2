// LazyTrader 2 (the local version): the newest LazyPoe2 its author has released, for the admin's
// copy only (settings.admin), so that he knows when to merge it in. Nothing is installed.

import { reactive } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { debugLog } from "./debug";

export interface UpstreamRelease {
  version: string;
  notes: string;
  date: string;
  /** The LazyPoe2 version this one is based on. */
  base: string;
}

export const upstreamState = reactive({
  latest: null as UpstreamRelease | null,
  checking: false,
  error: "",
});

/** "0.3.28" over "0.3.27": compared part by part, as numbers. */
export function isNewer(version: string, than: string): boolean {
  const a = version.split(/[.-]/).map((x) => Number(x) || 0);
  const b = than.split(/[.-]/).map((x) => Number(x) || 0);
  for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return false;
}

/** A newer LazyPoe2 than the one this is based on, once looked up. */
export const upstreamNewer = () => !!upstreamState.latest && isNewer(upstreamState.latest.version, upstreamState.latest.base);

export async function checkUpstream(): Promise<void> {
  if (upstreamState.checking) return;
  upstreamState.checking = true;
  upstreamState.error = "";
  try {
    upstreamState.latest = await invoke<UpstreamRelease>("upstream_release");
    debugLog(`upstream: LazyPoe2 ${upstreamState.latest.version}, based on ${upstreamState.latest.base}`);
  } catch (e) {
    upstreamState.error = String(e);
  } finally {
    upstreamState.checking = false;
  }
}

let timer: number | undefined;
/** The admin's copy: looks at start, then once a day while it runs. */
export function watchUpstream(admin: boolean | undefined): void {
  if (!admin || timer !== undefined) return;
  checkUpstream();
  timer = window.setInterval(checkUpstream, 24 * 60 * 60 * 1000);
}
