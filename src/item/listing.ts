// Shared by the price check and the market view: how a trade listing's price reads.
import { CDN, CURRENCIES as CRAFT_CURRENCIES } from "./currency";
import { modData } from "../mod-data";
import { short, t } from "../i18n";

const CURRENCIES: Record<string, string> = {
  divine: "Divine", exalted: "Exalted", chaos: "Chaos", annul: "Annul", regal: "Regal", alch: "Alch", aug: "Aug",
  transmute: "Transmute", vaal: "Vaal", mirror: "Mirror", chance: "Chance", "greater-exalted": "Greater Exalted",
  "perfect-exalted": "Perfect Exalted", "greater-chaos": "Greater Chaos", "perfect-chaos": "Perfect Chaos",
};
export const currencyName = (id: string) => (id in CURRENCIES ? short(CURRENCIES[id]!) : id);
/** Full game names, for the icons of currencies the crafting list doesn't have. */
const FULL_NAMES: Record<string, string> = {
  "greater-exalted": "Greater Exalted Orb", "perfect-exalted": "Perfect Exalted Orb",
  "greater-chaos": "Greater Chaos Orb", "perfect-chaos": "Perfect Chaos Orb", mirror: "Mirror of Kalandra",
};
/** The same icons as the currencies to craft with (official CDN). */
export const currencyIcon = (id: string): string | undefined => {
  const icon = modData.icons?.[FULL_NAMES[id] ?? ""];
  return CRAFT_CURRENCIES.find((c) => c.id === id)?.icon ?? (icon && CDN + icon);
};
/** "3 min", "5 h", "2 d": how long ago the item was listed. */
export function age(iso: string) {
  const mins = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (!Number.isFinite(mins)) return "";
  if (mins < 60) return `${mins} ${short("min")}`;
  if (mins < 48 * 60) return `${Math.round(mins / 60)} ${short("h")}`;
  return `${Math.round(mins / 1440)} ${short("d")}`;
}

/** "45 s", then as `age`: how long ago, from milliseconds. */
export const elapsed = (ms: number) => (ms < 60_000 ? `${Math.max(0, Math.floor(ms / 1000))} ${short("s")}` : age(new Date(Date.now() - ms).toISOString()));

/** The search was refused as too heavy (`too_heavy` in trade.rs): sent without a login, with one the site no
 *  longer knows, or with one it knows. */
const say = (text: string) => text;
export const HEAVY: Record<string, string> = {
  "heavy:visitor": say("The trade site refused this search because it was sent without an account. Since 30 December 2026, it only accepts very light searches from visitors: about two modifiers, and no DPS. Save your trade-site login in LazyPoe2 and search again, or press Trade site: the same search opens in your browser, where you can log in."),
  "heavy:login": say("Your saved login has most likely expired: the trade site no longer recognises it, and refused this search as if you had no account. Log in on pathofexile.com, save your new POESESSID in LazyPoe2, then search again."),
  "heavy:exchange": say("The trade site only shows its Bulk Item Exchange when you are logged in. Save your trade-site login, or open this exchange in your browser, where you can log in."),
  "heavy:account": say("The trade site finds this search too heavy, even with your account. Untick some modifiers or filters, then search again."),
};
export const isHeavy = (error: string) => error in HEAVY;

/** A trade-site error for TradeError.vue: as the user reads it, or when the wait the site asks for ends. */
export function errorText(e: unknown) {
  const text = String(e);
  const wait = /^wait:(\d+)/.exec(text);
  if (isHeavy(text)) return text;
  return wait ? `until:${Date.now() + Number(wait[1]) * 1000}` : t("Prices unavailable: {error}", { error: t(text) });
}
/** The end of the wait in an errorText (ms); undefined for any other error. */
export const waitEnd = (error: string) => (/^until:\d+$/.test(error) ? Number(error.slice(6)) : undefined);
