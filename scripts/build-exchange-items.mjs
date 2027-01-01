// LazyTrader 2: builds src/data/exchange-items.json, for every item the Currency Exchange trades: the gold
// it asks per unit asked for, and its picture on the official CDN. Run it again when a patch brings new
// currencies or changes the gold; a fee typed in the app always wins over this list.
//   node scripts/build-exchange-items.mjs
import { writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { GGG_USER_AGENT } from "./user-agent.mjs";

const FEES = "https://poe2db.tw/us/Currency_Exchange";
const STATIC = "https://www.pathofexile.com/api/trade2/data/static";
// Lineage gems and a few others aren't in the trade site's static data: Exiled Exchange 2's public list (MIT).
const MORE_ICONS = "https://raw.githubusercontent.com/Kvan7/Exiled-Exchange-2/master/renderer/public/data/en/items.ndjson";
const CDN = "https://web.poecdn.com/gen/image/";
const PICTURE = /^[\w/=+.%-]+\.png$/;

const ENTITIES = { amp: "&", quot: '"', apos: "'", "#39": "'", "#039": "'", "#x27": "'" };
const plain = (text) => text.replace(/&(#?\w+);/g, (all, name) => ENTITIES[name] ?? all).trim();

/** Each item's fee on the page: its link, then the gold in a span. */
export function readFees(page) {
  const fees = {};
  for (const [, name, gold] of page.matchAll(/>([^<>]+)<\/a><span>([\d,]+)<\/span>/g)) fees[plain(name)] = Number(gold.replace(/,/g, ""));
  return fees;
}

/** Pictures by name: the trade site's first, then the other list's. */
export function readIcons(groups, lines) {
  const icons = {};
  const add = (name, path) => { if (name && PICTURE.test(path)) icons[name] ??= path; };
  for (const e of groups.flatMap((g) => g.entries)) if (e.image?.startsWith("/gen/image/")) add(e.text, e.image.slice("/gen/image/".length));
  for (const line of lines) {
    const item = JSON.parse(line);
    if (item.namespace !== "UNIQUE" && item.icon?.startsWith?.(CDN)) add(item.refName, item.icon.slice(CDN.length));
  }
  return icons;
}

/** name → [gold, picture], in name order; refuses a page that looks incomplete. */
export function buildItems(fees, icons) {
  const names = Object.keys(fees).sort();
  if (names.length < 600) throw new Error(`only ${names.length} fees: has the page changed?`);
  for (const [name, gold] of [["Exalted Orb", 120], ["Chaos Orb", 160]]) if (fees[name] !== gold) console.warn(`${name}: ${fees[name]} gold, ${gold} when last read in the game`);
  return Object.fromEntries(names.map((name) => [name, icons[name] ? [fees[name], icons[name]] : [fees[name]]]));
}

async function read(url, headers = {}) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.text();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [page, trade, more] = await Promise.all([read(FEES), read(STATIC, { "User-Agent": GGG_USER_AGENT }), read(MORE_ICONS)]);
  const items = buildItems(readFees(page), readIcons(JSON.parse(trade).result, more.trim().split("\n")));
  const rows = Object.entries(items).map(([name, row]) => `  ${JSON.stringify(name)}: ${JSON.stringify(row)}`);
  await writeFile(new URL("../src/data/exchange-items.json", import.meta.url), `{\n${rows.join(",\n")}\n}\n`);
  const bare = Object.keys(items).filter((name) => items[name].length < 2);
  console.log(`exchange-items.json: ${rows.length} items, ${bare.length} without a picture${bare.length ? `: ${bare.join(", ")}` : ""}`);
}
