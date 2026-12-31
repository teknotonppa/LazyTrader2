// One click on Refresh: one screen read, then one point in the history. No timer, no retry.
import type { ImageData } from "./glyphs";
import type { StashRead } from "./stash-reader";
import { addReading, pointsOf, sameLeague, tabFor, type Archive, type Quote } from "./history";
import { markOf, previousReading, type PlayedSource } from "./played";
import { currentLeague, type PriceLeague } from "../prices";

/** The league of the options ("" = the current softcore one, as the prices resolve it); "" while unknown. */
export function wealthLeague(chosen: string | undefined, leagues: PriceLeague[], priced: string | undefined): string {
  if (chosen === undefined) return "";
  return chosen || (leagues.length ? currentLeague(leagues) : (priced ?? ""));
}

export interface RefreshParts {
  /** The game's screen, once. */
  capture(): Promise<ImageData>;
  /** Which tab is open, and its counts; throws on any other screen. */
  read(image: ImageData): StashRead;
  /** The league's prices, fetched again when stale; null when there are none. */
  prices(): Promise<Quote | null>;
  played: PlayedSource;
  now(): number;
}

/** `currencyTab`: the one open in the game if it is a Currency tab, as there can be several. The other tabs are recognised. */
export async function refresh(archive: Archive, league: string, currencyTab: string, parts: RefreshParts): Promise<Archive> {
  // The screen is read at the click; the prices load meanwhile.
  const pricing = parts.prices().catch(() => null);
  const image = await parts.capture();
  const at = parts.now();
  const { tab, rows } = parts.read(image);
  const quote = await pricing;
  if (!quote || !sameLeague(quote.league, league) || !quote.units.divine) throw new Error(`No prices for ${league} yet. Nothing was saved.`);
  const answers = await parts.played.recent().catch(() => []);
  const target = tabFor(archive, league, tab, currencyTab);
  const previous = previousReading(pointsOf(archive, league), league, target.id)?.played ?? null;
  return addReading(target.archive, target.id, rows, quote, at, markOf(answers, at, previous));
}
