// LazyTrader 2: builds src/data/unique-icons.json, each unique's picture on the official CDN by its
// English name, for the uniques an unidentified item can be. The trade site's lists have no pictures:
// they come from Exiled Exchange 2's public item list (MIT). Uniques without one there are left out.
//   node scripts/build-unique-icons.mjs [already downloaded items.ndjson]
import { readFile, writeFile } from "node:fs/promises";

const SOURCE = "https://raw.githubusercontent.com/Kvan7/Exiled-Exchange-2/master/renderer/public/data/en/items.ndjson";
const CDN = "https://web.poecdn.com/gen/image/";

async function download() {
  const res = await fetch(SOURCE, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`items.ndjson: HTTP ${res.status}`);
  return res.text();
}
const lines = (process.argv[2] ? await readFile(process.argv[2], "utf8") : await download()).trim().split("\n");

const trade = JSON.parse(await readFile(new URL("../src/data/trade-data.json", import.meta.url), "utf8"));
const listed = new Set(trade.items.flatMap((g) => g.entries.map((e) => e[1])).filter(Boolean));
const icons = {};
for (const line of lines) {
  const item = JSON.parse(line);
  if (item.namespace !== "UNIQUE" || !listed.has(item.refName)) continue;
  // Only the official CDN's own addresses: the app loads pictures from nowhere else.
  if (typeof item.icon === "string" && item.icon.startsWith(CDN) && /^[\w/=+.-]+\.png$/.test(item.icon.slice(CDN.length))) icons[item.refName] ??= item.icon.slice(CDN.length);
}
const sorted = Object.fromEntries(Object.entries(icons).sort(([a], [b]) => (a < b ? -1 : 1)));
if (Object.keys(sorted).length < 400) throw new Error(`only ${Object.keys(sorted).length} pictures: has the list changed?`);
await writeFile(new URL("../src/data/unique-icons.json", import.meta.url), JSON.stringify(sorted, null, 1) + "\n");
console.log(`unique-icons.json: ${Object.keys(sorted).length} of ${listed.size} uniques.`);
