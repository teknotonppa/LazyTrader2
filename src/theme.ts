import { computed, ref } from "vue";

/** In the picker's order, the default first. Stained Glass is the look itself (theme.css, no attribute); the others only change its colours, and the two of slate its material (slate.css). */
export const THEMES = ["stained-slate", "glass", "slate", "amethyst", "minimal", "wraeclast", "wraeclast-night"] as const;
export type Theme = (typeof THEMES)[number];

/** The settings' own default (settings.rs) and the page's (index.html). */
export const DEFAULT_THEME: Theme = "stained-slate";

/** Last theme read from the settings, shared by every window (same origin), read before the first render. */
export const THEME_CACHE_KEY = "lazypoe2.theme.2";
/** Its name until 0.3.62, when Stained glass was the default: the settings then move it once (settings.rs). */
export const OLD_THEME_CACHE_KEY = "lazypoe2.theme";

/** Missing and unsupported settings use the default theme. */
export function normalizeTheme(value: unknown): Theme {
  return THEMES.find((theme) => theme === value) ?? DEFAULT_THEME;
}

function cache(): Storage | undefined {
  try { return typeof localStorage === "undefined" ? undefined : localStorage; } catch { return undefined; }
}

/** The theme this window shows: Wraeclast (LazyTrader 2) also lays the price check out in its own way (TradePanel). */
export const shownTheme = ref<Theme>(DEFAULT_THEME);
/** Either colour of Wraeclast: the same layout, in brown or night blue. */
export const wraeclastLook = computed(() => shownTheme.value.startsWith("wraeclast"));

/** Shows a theme in this window only, without remembering it. */
export function setRootTheme(theme: Theme) {
  shownTheme.value = theme;
  if (theme === "glass") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
}

/** Applies the theme saved in the settings and remembers it for the next window that opens. */
export function applyTheme(value: unknown) {
  const theme = normalizeTheme(value);
  setRootTheme(theme);
  try { cache()?.setItem(THEME_CACHE_KEY, theme); } catch { /* Storage unavailable: the settings still apply. */ }
}

/**
 * Before the settings arrive (they load asynchronously): the theme last saved, so a Minimal window
 * never paints Stained slate first. Without a remembered value, the default. Neither does the first start
 * after an update paint the Stained glass the settings are about to leave.
 */
export function applyStartupTheme() {
  let remembered: string | null = null;
  try {
    const old = cache()?.getItem(OLD_THEME_CACHE_KEY) ?? null;
    remembered = cache()?.getItem(THEME_CACHE_KEY) ?? (old === "glass" ? null : old);
  } catch { /* Storage unavailable. */ }
  setRootTheme(normalizeTheme(remembered));
}
