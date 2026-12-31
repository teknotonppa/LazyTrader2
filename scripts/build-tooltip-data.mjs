// Builds src/data/local/tooltip.json: the game's own words in its other languages, for the colours on its tooltip
// (tooltip-marks.ts). Each modifier and implicit by its id, the names of the bases, and the affixes' names inside a
// magic item's one. From RePoE's export of the game files; what can't be paired for certain is left out.
// A file of its own: installed apps replace mod-data.json with the published one.
//
//   node scripts/build-tooltip-data.mjs [folder keeping the downloaded files]
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { placeNumbers, plain, pluralPairs, valueOrder } from "./language-pairs.mjs";
import { GGG_USER_AGENT } from "./user-agent.mjs";

const LANGUAGES = { fr: "French", es: "Spanish", ru: "Russian", ko: "Korean", "zh-Hant": "Traditional Chinese" };
const REPOE = "https://repoe-fork.github.io/poe2/";
const folder = process.argv[2];
if (folder) await mkdir(folder, { recursive: true });
async function load(lang, path) {
  const file = folder && `${folder}/${lang}_${path.replace(/\W/g, "_")}.json`;
  if (file && (await access(file).then(() => true, () => false))) return JSON.parse(await readFile(file, "utf8"));
  const res = await fetch(`${REPOE}${lang === "en" ? "" : `${encodeURIComponent(LANGUAGES[lang])}/`}${path}.min.json`, { headers: { "User-Agent": GGG_USER_AGENT }, signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`${lang} ${path}: HTTP ${res.status}`);
  const text = await res.text();
  if (file) await writeFile(file, text);
  return JSON.parse(text);
}
const data = JSON.parse(await readFile(new URL("../src/data/mod-data.json", import.meta.url), "utf8"));
const implicits = JSON.parse(await readFile(new URL("../src/data/base-implicits.json", import.meta.url), "utf8"));

const clean = (text) => plain(text ?? "").split("\n").map((l) => l.trim()).join("\n");
/** Same numbers as in tooltip-marks.ts (DATA): "#" for each range or number. */
const N = String.raw`[+-]?\d+(?:\.\d+)?`;
const NUMBERS = new RegExp(String.raw`\((${N})-(${N})\)|(${N})`, "g");
const key = (text) => text.replace(NUMBERS, "#");
/** The languages whose names are in a file of their own (build-language-data.mjs), and the ones that write a number
 *  where English has a word ("an additional"). */
const OWN_FILE = ["ru", "ko", "zh-Hant"];
const OWN_NUMBERS = ["ko", "zh-Hant"];
/** Files whose forms by number ("снаряд", "снаряда", "снарядов") a modifier can show. */
const PLURALS = { ru: ["stat_descriptions", "map_stat_descriptions", "endgame_map_stat_descriptions", "tablet_stat_descriptions"] };
const numbers = (text) => (text.match(NUMBERS) ?? []).map((n) => n.replace(/[+()]/g, "").replace(/^-(?=\d+(\.\d+)?$)/, ""));

/** Same as HIDDEN_AREA_LINES in build-mod-data.mjs. */
const IN_HEADER = /(more Waystones found in Area|more Effectiveness|more Rarity of Items found in this Area|more Pack size|more Magic and Rare Monsters|more chance of Monster Modifiers)$/;
const MARKED = [...data.mods, ...data.desecrated].filter((m) => m.kind === "prefix" || m.kind === "suffix");
const wanted = new Set([...MARKED.flatMap((m) => [m.text, m.was ?? []].flat()), ...Object.values(implicits.bases).flat()].map(key));
const [enMods, enItems, enTablets] = [await load("en", "mods"), await load("en", "base_items"), await load("en", "stat_translations/tablet_stat_descriptions")];

const result = { source: "RePoE PoE2", version: data.version };
const report = {};
for (const lang of Object.keys(LANGUAGES)) {
  /** English key → local key → where each English value is in it, undefined for the same order. */
  const texts = new Map();
  const skipped = new Set();
  const add = (local, english) => {
    // A long text the game cuts in this language only: one line all the same.
    if (!english.includes("\n")) local = local.replace(/\n/g, " ");
    const [from, to] = [key(local), key(english)];
    if (!/\p{L}/u.test(local)) return;
    const [mine, theirs] = [numbers(local), numbers(english)];
    if (mine.length !== theirs.length) {
      // "1 additional" for "an additional": the number stays written in the text, only the others are the English ones.
      const found = OWN_NUMBERS.includes(lang) && mine.length > theirs.length ? placeNumbers(local, english) : undefined;
      if (!found || found.places.length !== theirs.length || found.fixed.length !== mine.length - theirs.length) return void skipped.add(`${local} = ${english}`);
      const own = new Set(found.fixed.map(([at]) => at));
      let at = -1;
      const text = local.replace(NUMBERS, (n) => (own.has(++at) ? n : "#"));
      const known = texts.get(to) ?? texts.set(to, new Map()).get(to);
      if (known.has(text) && JSON.stringify(known.get(text)) !== JSON.stringify(found.places)) return void skipped.add(`two orders: ${local}`);
      return void known.set(text, found.places);
    }
    let order;
    if (mine.join() !== theirs.join()) {
      order = valueOrder(local, english);
      if (!order) return void skipped.add(`${local} = ${english}`);
    }
    const all = texts.get(to) ?? texts.set(to, new Map()).get(to);
    if (all.has(from) && JSON.stringify(all.get(from)) !== JSON.stringify(order)) {
      // The same numbers twice in one tier don't tell their places: another tier does.
      if (!order && new Set(theirs).size < theirs.length) return;
      if (all.get(from) || !order) skipped.add(`two orders: ${local}`);
    }
    all.set(from, order);
  };
  const localMods = await load(lang, "mods");
  for (const [id, mod] of Object.entries(enMods)) {
    const [english, local] = [clean(mod.text), clean(localMods[id]?.text)].map((text) => text.split("\n"));
    // A waystone's last lines are only in its header, as in mod-data.json: as many go in both.
    const shown = mod.domain === "area" ? english.filter((l) => !IN_HEADER.test(l)).length : english.length;
    const [a, b] = [english.slice(0, shown).join("\n"), local.slice(0, local.length - english.length + shown).join("\n")];
    if (a && b && wanted.has(key(a))) add(b, a);
  }
  // The value rolled chooses the word's form, not the range: each one the game has for the same English text.
  for (const file of PLURALS[lang] ?? []) {
    const path = `stat_translations/${file}`;
    for (const [, , , raw] of pluralPairs(await load("en", path), await load(lang, path), LANGUAGES[lang])) {
      // Each value as a range of its own, so that its place is known.
      const [a, b] = [raw.local, raw.english].map((text) => clean(text.replace(/\{(\d+)(?::[^}]*)?\}/g, (_, n) => `(${9000 + 10 * n}-${9001 + 10 * n})`)));
      if (wanted.has(key(b))) add(a, b);
    }
  }
  // A tablet's "(1-2)" that rolls 1 has words of its own.
  const tablets = new Map((await load(lang, "stat_translations/tablet_stat_descriptions")).map((s) => [s.ids.join(), s[LANGUAGES[lang]]]));
  for (const stat of enTablets) {
    if (stat.ids.length !== 1) continue;
    const at = (variants, v) => variants?.find((x) => x.condition.every((c) => (c.min ?? -Infinity) <= v && v <= (c.max ?? Infinity)));
    const [one, many, localOne] = [at(stat.English, 1), at(stat.English, 2), at(tablets.get(stat.ids.join()), 1)];
    if (!one || !many || !localOne || !wanted.has(key(clean(many.string).replace(/\{0[^}]*\}/, "2")))) continue;
    const shown = (x, value) => clean(x.string).replace(/\{0[^}]*\}/, value);
    // With its value, the game writes the range too: "1(1-2)", as the plural.
    if (/\{0/.test(localOne.string)) add(shown(localOne, "(1-2)"), shown(many, "(1-2)"));
    else add(shown(localOne, ""), shown(one, "1"));
  }
  const localItems = await load(lang, "base_items");
  const names = {};
  const listed = OWN_FILE.includes(lang) ? JSON.parse(await readFile(new URL(`../src/data/local/${lang}.json`, import.meta.url), "utf8")).bases : data[lang].bases;
  for (const [id, item] of Object.entries(enItems)) {
    const name = localItems[id]?.name?.trim();
    if (item.release_state !== "released" || !data.bases[item.name] || !name || /^\[/.test(item.name)) continue;
    // Those the app has already aren't repeated, but for a name several bases share.
    if (listed[name] !== item.name && !names[item.name]?.includes(name)) (names[item.name] ??= []).push(name);
  }
  // "<if:MS>{Luisant}<elif:FS>{Luisante}": every form.
  const forms = (name) => (/\{/.test(name) ? [...name.matchAll(/\{([^{}]*)\}/g)].map((m) => m[1]) : [name]).map((n) => n.trim()).filter(Boolean);
  const affixes = (kind) => [...new Set(MARKED.filter((m) => m.kind === kind).flatMap((m) => forms(localMods[m.id]?.name ?? "")))].sort();
  result[lang] = {
    // [English text, local text, where each English value is in it when the order differs]
    texts: [...texts].sort(([a], [b]) => (a < b ? -1 : 1)).flatMap(([to, all]) => [...all].map(([from, order]) => [to, from, ...(order ? [order] : [])])),
    names,
    prefixes: affixes("prefix"),
    suffixes: affixes("suffix"),
  };
  report[lang] = { texts: `${texts.size}/${wanted.size}`, missing: [...wanted].filter((k) => !texts.has(k)), reordered: result[lang].texts.filter((t) => t[2]).length, skipped: [...skipped], names, prefixes: result[lang].prefixes.length, suffixes: result[lang].suffixes.length };
}
await writeFile(new URL("../src/data/local/tooltip.json", import.meta.url), JSON.stringify(result).replace(/(?<=[\],[])(\["(?:[^"\\]|\\.)*","(?:[^"\\]|\\.)*")/g, "\n$1") + "\n");
console.log(JSON.stringify(report, null, 1));
