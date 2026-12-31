// The history as it is written to storage. A point holds the readings and the prices of every tab,
// most of them the same as the point before: written whole, a few hundred points over a dozen tabs
// would pass the WebView's limit. So names are listed once, and what didn't change is only marked.
import type { Count } from "./count";
import type { Archive, Point, Quote, Reading, Tab } from "./history";

type Amount = number | null | [lower: number, upperExclusive: number];
/** Name, amount, name, amount: names are places in the file's list. Their order is the tab's own. */
type Counts = Amount[];
interface PackedQuote { at: number; units: Quote["units"]; /** The prices are those of the last quote written, and these. */ more?: 1; values: number[] }
interface PackedPoint {
  id: string; league: string; at: number; tab: string | null; played: Point["played"];
  /** 0: the last reading written for this tab. */
  readings: Record<string, 0 | { at: number; counts: Counts }>;
  quote: PackedQuote | null;
}
interface File { version: 3; names: string[]; tabs: Tab[]; points: PackedPoint[] }

const amount = (count: Count): Amount => (count.kind === "exact" ? count.value : count.kind === "approximate" ? [count.lower, count.upperExclusive] : null);
const counted = (value: Amount): Count =>
  value === null ? { kind: "unknown" } : Array.isArray(value) ? { kind: "approximate", lower: value[0], upperExclusive: value[1] } : { kind: "exact", value };
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

export function packArchive(archive: Archive): string {
  const names: string[] = [], places = new Map<string, number>();
  const place = (name: string) => {
    let at = places.get(name);
    if (at === undefined) places.set(name, (at = names.push(name) - 1));
    return at;
  };
  const written = new Map<string, Reading>();
  let last: Point["quote"] = null;
  const points = archive.points.map(({ id, league, at, tabId, played, readings, quote }): PackedPoint => {
    const packed: PackedPoint["readings"] = {};
    for (const [tab, reading] of Object.entries(readings)) {
      if (same(written.get(tab), reading)) packed[tab] = 0;
      else {
        packed[tab] = { at: reading.at, counts: Object.entries(reading.counts).flatMap(([name, count]) => [place(name), amount(count)]) };
        written.set(tab, reading);
      }
    }
    const before = last?.fetchedAt === quote?.fetchedAt && same(last?.units, quote?.units) ? last?.values : undefined;
    const more = !!before && !!quote && Object.entries(before).every(([name, price]) => quote.values[name] === price);
    const values = Object.entries(quote?.values ?? {}).filter(([name]) => !more || !(name in before!)).flatMap(([name, price]) => [place(name), price]);
    last = quote ?? last;
    return { id, league, at, tab: tabId, played, readings: packed, quote: quote && { at: quote.fetchedAt, units: quote.units, ...(more ? { more: 1 as const } : {}), values } };
  });
  return JSON.stringify({ version: 3, names, tabs: archive.tabs, points } satisfies File);
}

/** Throws on anything that isn't such a file; the values themselves are checked by loadArchive. */
export function unpackArchive(text: string): Archive {
  const file = JSON.parse(text) as File;
  if (file.version !== 3) throw new Error("not a format 3 history");
  const pairs = <V, R>(list: V[], read: (value: V) => R): Record<string, R> => {
    const out: Record<string, R> = {};
    for (let i = 0; i < list.length; i += 2) {
      const name = file.names[list[i] as number];
      if (name === undefined) throw new Error("unknown name");
      out[name] = read(list[i + 1]!);
    }
    return out;
  };
  const written = new Map<string, Reading>();
  let last: Point["quote"] = null;
  const points = file.points.map(({ id, league, at, tab, played, readings, quote }): Point => {
    const read = Object.fromEntries(Object.entries(readings).map(([key, reading]) => {
      if (reading !== 0) written.set(key, { at: reading.at, counts: pairs(reading.counts, counted) });
      return [key, written.get(key)!];
    }));
    if (quote) last = { fetchedAt: quote.at, units: quote.units, values: { ...(quote.more ? last!.values : {}), ...pairs(quote.values, (price) => price) } };
    return { id, league, at, tabId: tab, readings: read, played, quote: quote && last };
  });
  return { version: 2, tabs: file.tabs, points };
}
