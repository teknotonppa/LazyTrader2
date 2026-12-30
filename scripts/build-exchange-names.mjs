// LazyTrader 2: builds src-tauri/src/exchange/names.json, the English name of every item the Currency
// Exchange can trade by its game id (without "Metadata/Items/"), from RePoE's base items. The exchange's
// public API gives the ids only. Run it again when a patch brings new currencies: until then the app
// names those by their pictures on the trade site, when it can (names.rs).
//   node scripts/build-exchange-names.mjs [already downloaded base_items.json]
import { readFile, writeFile } from "node:fs/promises";

const SOURCE = "https://repoe-fork.github.io/poe2/base_items.min.json";
const PREFIX = "Metadata/Items/";
/** The classes of everything traded there (30.12.2026: 685 ids). */
const CLASSES = new Set([
  "StackableCurrency", "SoulCore", "Support Skill Gem", "Omen", "UncutSkillGemStackable", "UncutReservationGemStackable",
  "UncutSupportGemStackable", "PinnacleKeyStackable", "MapFragment", "VaultKey", "Breachstone", "Expedition2Logbooks",
  "AtlasCurrency", "IncubatorStackable",
]);

async function download() {
  const res = await fetch(SOURCE, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`base_items: HTTP ${res.status}`);
  return res.json();
}
const items = process.argv[2] ? JSON.parse(await readFile(process.argv[2], "utf8")) : await download();
const names = Object.entries(items)
  .filter(([id, b]) => id.startsWith(PREFIX) && CLASSES.has(b.item_class) && b.release_state === "released" && b.name?.trim() && !/\bDNT\b|\[/.test(b.name))
  .map(([id, b]) => [id.slice(PREFIX.length), b.name])
  .sort(([a], [b]) => (a < b ? -1 : 1));
if (names.length < 1000) throw new Error(`only ${names.length} names: has RePoE changed?`);
await writeFile(new URL("../src-tauri/src/exchange/names.json", import.meta.url), JSON.stringify(Object.fromEntries(names), null, 1) + "\n");
console.log(`names.json: ${names.length} names.`);
