// Builds src/data/base-implicits.json: the implicits of each base, with their ranges, for the colours on
// the game's own tooltip (tooltip-marks.ts). From RePoE's export, for the bases of mod-data.json.
// A file of its own: installed apps replace mod-data.json with the published one.
// Usage: node scripts/build-base-implicits.mjs [--from <dir with RePoE .min.json files>]
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { patchedBases, patchedMods } from "./game-patch.mjs";

const at = process.argv.indexOf("--from");
const from = at > 0 ? process.argv[at + 1] : undefined;
async function load(file) {
  if (from) return readFile(join(from, file), "utf8");
  const res = await fetch(`https://repoe-fork.github.io/poe2/${file}`);
  if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
  return res.text();
}
const file = (name) => new URL(`../src/data/${name}`, import.meta.url);

const version = (await load("version.txt")).trim();
const mods = patchedMods(JSON.parse(await load("mods.min.json")), version);
const items = patchedBases(JSON.parse(await load("base_items.min.json")), version);
const known = JSON.parse(await readFile(file("mod-data.json"), "utf8")).bases;

// Game markup: "[Tag|Shown text]" or "[Shown text]".
const plain = (text) => text.replace(/\[(?:[^\]|]*\|)?([^\]]*)\]/g, "$1").split("\n").map((l) => l.trim()).join("\n");
const bases = {};
for (const item of Object.values(items)) {
  // Tooltips of these only: a waystone has none.
  if (item.release_state !== "released" || !["item", "tablet"].includes(known[item.name]?.domain)) continue;
  for (const id of item.implicits ?? []) {
    const text = mods[id]?.text && plain(mods[id].text);
    // Several bases of one name ("Tournament Mail"): every implicit it can have.
    if (text && !bases[item.name]?.includes(text)) (bases[item.name] ??= []).push(text);
  }
}
const sorted = Object.fromEntries(Object.entries(bases).sort(([a], [b]) => (a < b ? -1 : 1)));
await writeFile(file("base-implicits.json"), `${JSON.stringify({ source: "RePoE PoE2", version, bases: sorted })}\n`);
console.log(`PoE2 ${version}: ${Object.keys(sorted).length} bases with implicits`);
