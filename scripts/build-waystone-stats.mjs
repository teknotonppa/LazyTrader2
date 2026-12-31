// Builds src/data/waystone-stats.json: what each waystone modifier adds to the numbers the game shows at a
// waystone's top (item rarity, pack size…), from the game files (RePoE's export). mod-data.json leaves these
// out, as the game doesn't write them on the modifier. Run it again after a patch that changes waystones:
// node scripts/build-waystone-stats.mjs
import { writeFile } from "node:fs/promises";
import { GGG_USER_AGENT } from "./user-agent.mjs";

const REPOE = "https://repoe-fork.github.io/poe2/";
async function get(url) {
  const r = await fetch(url, { headers: { "User-Agent": GGG_USER_AGENT }, signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r;
}
/** The game's own stats behind these numbers: "_from_map" is what is written at the top. */
const STATS = {
  "map_item_drop_rarity_+%_final_from_map": "itemRarity",
  "map_pack_size_+%_final_from_map": "packSize",
  "map_number_of_magic_and_rare_packs_+%_final_and_rare_monster_modifiers_chance_+%_final_from_map": "monsterRarity",
  "map_monster_potency_+%_final_from_map": "effectiveness",
  "map_map_item_drop_chance_+%_final_from_map": "dropChance",
};
/** More magic or rare monsters, said otherwise (Desecrated only): whether it counts in Monster Rarity isn't known. */
const UNSURE = /^map_number_of_(?:magic|rare)_packs_\+%$/;

const version = (await (await get(`${REPOE}version.txt`)).text()).trim();
const all = await (await get(`${REPOE}mods.min.json`)).json();
const rows = new Map();
for (const m of Object.values(all)) {
  if (!["area", "desecrated"].includes(m.domain) || !["prefix", "suffix"].includes(m.generation_type)) continue;
  // The waystone's tags it can come on: "default" is any.
  const tags = m.spawn_weights.filter((w) => w.weight > 0 && /^(?:map|map_key_\w+|default)$/.test(w.tag)).map((w) => w.tag);
  if (!tags.length || (m.domain === "desecrated" && !tags.includes("map"))) continue;
  const stats = {};
  for (const s of m.stats) {
    if (STATS[s.id]) {
      if (s.min !== s.max) throw new Error(`${m.name}: ${s.id} isn't one number`);
      stats[STATS[s.id]] = s.min;
    } else if (UNSURE.test(s.id)) stats.monsterRarity = null;
  }
  if (!Object.keys(stats).length) throw new Error(`${m.name}: nothing for the top`);
  const row = { side: m.generation_type, group: m.groups[0], ...(m.domain === "desecrated" && { desecrated: true }), stats };
  const key = JSON.stringify(row);
  rows.set(key, { ...row, tags: [...new Set([...(rows.get(key)?.tags ?? []), ...tags])] });
}
if (rows.size < 40) throw new Error(`only ${rows.size} modifiers`);
await writeFile(new URL("../src/data/waystone-stats.json", import.meta.url), JSON.stringify({ version, source: REPOE, mods: [...rows.values()] }));
console.log(version, rows.size, "modifiers");
