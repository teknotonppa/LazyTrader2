// The game's other fixed stash tabs: which one is open, then the count of each of its cells.
// Where the cells, their names and their empty pictures come from: README.md, "The other fixed tabs".
import tabsJson from "./stash-tabs.json";
import pictures from "./tab-pictures.json";
import frames from "./frames.json";
import type { ImageData } from "./glyphs";
import { parseCounter, type Count } from "./count";
import type { SmallReadContext } from "./small-digits";
import { digitLikeness, readTallCounts, type Hints } from "./tall-digits";
import { checkCounts, countAt, gameOf, MAX_LIKENESS, readCurrency, type PlacedSlot, type ReadSlot } from "./reader";
import { isNewSize } from "./new-size";
import { CURRENCY, type TabKind } from "./tab-kinds";

interface Cell {
  slot: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Brightness of its frame, 0 to 255: the frames are silver or gold. */
  frame: number;
  picture: Uint8Array;
}
export interface StashLayout { id: TabKind; cells: Cell[] }

const decode = (value: string) => Uint8Array.from(atob(value), (c) => c.charCodeAt(0));

/** Sizes and places in pixels of a 1440 px high window. */
export const LAYOUTS: StashLayout[] = (tabsJson as { id: string; size: number; cells: (string | number)[][] }[]).map(({ id, size, cells }) => ({
  id: id as TabKind,
  cells: cells.map(([name, x, y, frame, w = size, h = size]) => {
    const slot = `${x},${y}`;
    return { slot, name, x, y, w, h, frame, picture: decode((pictures as Record<string, Record<string, string>>)[id]![slot]!) } as Cell;
  }),
}));

// ---- Which tab is open: its cells' frames, at the only places the game draws them.

/** The frame of the Currency tab since patch 1.0.1: every tab has the same one, silver or gold, stretched on the large cells. */
const FRAME = frames[1]!.width;
const ring = decode(frames[1]!.data);
/** The template's margin is the tab's own background: left out. */
const MARGIN = 7;
const THICK = 12;
/** Lowest likeness of a frame, around the averages. Real captures: 0.7 or more on the open tab. */
const MIN_FRAME = 0.55;
/** Share of a tab's frames that must be there. */
const MIN_FOUND = 0.8;

interface Place { x: number; y: number; score: number }

/** Offset in the frame template of a pixel of a larger or smaller cell: the corners are the same. */
const stretched = (v: number, size: number) => (v < FRAME / 2 - 4 ? v : v >= size - (FRAME / 2 - 4) ? v - size + FRAME : FRAME / 2);
/** Points of the ring for a cell size: place in the cell, template value. */
const rings = new Map<string, Float64Array>();
function ringOf(w: number, h: number): Float64Array {
  const key = `${w},${h}`, known = rings.get(key);
  if (known) return known;
  const points: number[] = [];
  for (let y = MARGIN; y < h - MARGIN; y++) for (let x = MARGIN; x < w - MARGIN; x++) {
    if (x >= THICK && y >= THICK && x < w - THICK && y < h - THICK) continue;
    // The count's corner, where some tabs also draw a badge.
    if (x < 46 && y < 36) continue;
    if ((x + y) % 2) continue;
    points.push(x, y, ring[stretched(y, h) * FRAME + stretched(x, w)]!);
  }
  const made = Float64Array.from(points);
  rings.set(key, made);
  return made;
}

const grey = (image: ImageData, x: number, y: number) => {
  const i = (y * image.width + x) * 4;
  return 0.114 * image.data[i]! + 0.587 * image.data[i + 1]! + 0.299 * image.data[i + 2]!;
};

function frameLikeness(image: ImageData, cell: Cell, x: number, y: number, scale: number): number {
  const points = ringOf(cell.w, cell.h);
  let a = 0, b = 0, aa = 0, bb = 0, ab = 0;
  for (let i = 0; i < points.length; i += 3) {
    const px = x + Math.round(points[i]! * scale), py = y + Math.round(points[i + 1]! * scale), t = points[i + 2]!;
    if (px < 0 || py < 0 || px >= image.width || py >= image.height) return 0;
    const v = grey(image, px, py);
    a += v; b += t; aa += v * v; bb += t * t; ab += v * t;
  }
  const n = points.length / 3, va = aa - (a * a) / n, vb = bb - (b * b) / n;
  return va > 0 && vb > 0 ? (ab - (a * b) / n) / Math.sqrt(va * vb) : 0;
}

/** The cell, a pixel or two around where it should be. */
function locate(image: ImageData, cell: Cell, scale: number): Place {
  const x = Math.round(cell.x * scale), y = Math.round(cell.y * scale), slack = Math.ceil(scale);
  let best = { x, y, score: 0 };
  for (let oy = -slack; oy <= slack; oy++) for (let ox = -slack; ox <= slack; ox++) {
    const score = frameLikeness(image, cell, x + ox, y + oy, scale);
    if (score > best.score) best = { x: x + ox, y: y + oy, score };
  }
  return best;
}

/** Share of the tab's frames that are there, 0 to 1, and where. */
export function fit(image: ImageData, layout: StashLayout): { share: number; places: Place[] } {
  const scale = gameOf(image).height / 1440;
  const places = layout.cells.map((cell) => locate(image, cell, scale));
  return { share: places.filter((p) => p.score >= MIN_FRAME).length / places.length, places };
}

// ---- Its counts.

/** Blue's share of the background, just inside the frame: a filled cell is deep blue. Real captures: 0.34 at most empty, 0.38 or more filled. */
const MAX_BLUE = 0.36;
/** The empty picture: 19 by 19 grey averages of the cell but for its frame, three times brighter to keep their detail. */
const SIDE = 19;
const EDGE = 8;
const MIN_PICTURE = 0.9;
/** From here on, the art itself may look like a digit: the picture has it too. */
const SURE_PICTURE = 0.97;
/** Most the count's corner may be brighter than the picture there: a digit at 0.7 of its white always is. */
const MAX_EXTRA = 15;
/** Brightness of the picture over the one kept, against the frames'. */
const PICTURE_RANGE = [0.6, 1.6] as const;
/** Its frame's brightness against the tab's others: a shade over the cell would lower it. */
const FRAME_RANGE = [0.75, 1.33] as const;
/** Brightest point of an empty cell, over its frame's average brightness. Real captures: 1.9 at most; a count, 4.9 or more. */
const MAX_WHITE = 2.5;

interface Look { blue: number; white: number; frame: number }

function look(image: ImageData, cell: Cell, place: Place, scale: number): Look {
  let blue = 0, sum = 0, white = 0, frame = 0, n = 0;
  const margin = cell.w >= FRAME ? MARGIN : 5;
  for (let y = margin; y < cell.h - margin; y++) for (let x = margin; x < cell.w - margin; x++) {
    const edge = Math.min(x, y, cell.w - 1 - x, cell.h - 1 - y) - margin;
    const px = place.x + Math.round(x * scale), py = place.y + Math.round(y * scale);
    if (px >= image.width || py >= image.height) return { blue: 1, white: Infinity, frame: 0 };
    const i = (py * image.width + px) * 4, b = image.data[i]!, g = image.data[i + 1]!, r = image.data[i + 2]!;
    if (edge < 4) {
      if (x >= 64 || y >= 36) { frame += b + g + r; n++; }
      continue;
    }
    if (edge >= 6 && edge < 10 && y >= 36) { blue += b; sum += b + g + r; }
    // Some tabs draw a badge over a cell's corner.
    if (edge >= 8 && (x >= 26 || y >= 26)) white = Math.max(white, Math.min(b, g, r));
  }
  return { blue: sum ? blue / sum : 1, white, frame: frame / n / 3 };
}

/** The cell shows the picture of its empty slot: likeness, and brightness over the picture's. */
function pictured(image: ImageData, cell: Cell, place: Place, scale: number): { likeness: number; gain: number; extra: number } {
  const side = (v: number, size: number) => Math.round((EDGE + (v * (size - 2 * EDGE)) / SIDE) * scale);
  let n = 0, a = 0, b = 0, aa = 0, bb = 0, ab = 0;
  const corner: [number, number][] = [];
  for (let j = 0; j < SIDE; j++) for (let i = 0; i < SIDE; i++) {
    // The badge.
    if (i < 4 && j < 4) continue;
    let sum = 0, count = 0;
    for (let y = place.y + side(j, cell.h); y < place.y + side(j + 1, cell.h); y++)
      for (let x = place.x + side(i, cell.w); x < place.x + side(i + 1, cell.w); x++) { sum += grey(image, x, y); count++; }
    const u = sum / count, v = cell.picture[j * SIDE + i]! / 3;
    // Where a count would be, away from the frame.
    const left = EDGE + (i * (cell.w - 2 * EDGE)) / SIDE, top = EDGE + (j * (cell.h - 2 * EDGE)) / SIDE;
    if (left >= 14 && left < 62 && top >= 14 && top < 36) corner.push([u, v]);
    n++; a += u; b += v; aa += u * u; bb += v * v; ab += u * v;
  }
  const va = aa - (a * a) / n, vb = bb - (b * b) / n, vab = ab - (a * b) / n;
  const gain = vab / vb, base = (a - gain * b) / n;
  return { likeness: va > 0 && vb > 0 ? vab / Math.sqrt(va * vb) : 0, gain, extra: Math.max(...corner.map(([u, v]) => u - gain * v - base)) };
}

const middle = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1]!;

/**
 * These tabs have art as white as a digit right after many counts (perfect essences, unique runes): most
 * counts would be "one more digit may be hidden there". But the game draws a black outline around its digits,
 * over the art too. Two and three digit counts laid over that art, at 1080, 1200 and 1440 (simulated): a hidden
 * digit always matches at 0.6 or more, outline included; the art alone at 0.48 at most.
 */
const HINTS: Hints = { outlined: 0.5 };

/** The Essence tab's cells are smaller, their counts a little further in. */
const inset = (cell: Cell, scale: number) => (cell.w < FRAME ? Math.round(scale) : 0);

function counts(image: ImageData, layout: StashLayout, places: Place[]): PlacedSlot[] {
  const game = gameOf(image), scale = game.height / 1440, small: SmallReadContext = {};
  const looks = layout.cells.map((cell, i) => look(image, cell, places[i]!, scale));
  const seen = places.map((p) => p.score >= MIN_FRAME);
  // How bright this image is: the frames are drawn the same whatever the tab holds.
  const light = middle(looks.flatMap((l, i) => (seen[i] ? [l.frame / layout.cells[i]!.frame] : [])));
  const filled = looks.map((l, i) => seen[i]! && l.blue > MAX_BLUE && l.white > MAX_WHITE * l.frame);
  const read = layout.cells.flatMap((cell, i) => {
    if (!filled[i]) return [];
    const x = places[i]!.x + inset(cell, scale), y = places[i]!.y + inset(cell, scale);
    return [{ i, x, y, count: isNewSize(game) ? ({ kind: "unknown" } as Count) : countAt(image, x, y, scale, small) }];
  });
  if (isNewSize(game)) readTallCounts(image, read, game.height, HINTS).forEach(({ text, sure }, n) => { if (sure) read[n]!.count = parseCounter(text); });
  else checkCounts(read, image, game.height, HINTS);
  const byCell = new Map(read.map((r) => [r.i, r.count]));
  return layout.cells.map((cell, i) => {
    const place = places[i]!, l = looks[i]!;
    let count: Count = byCell.get(i) ?? { kind: "unknown" };
    // A stack of zero is never shown: only an empty slot is zero.
    if (count.kind === "exact" && count.value === 0) count = { kind: "unknown" };
    if (seen[i] && !filled[i] && isEmptySlot(image, cell, place, l, light, scale, game.height)) count = { kind: "exact", value: 0 };
    return { slot: cell.slot, name: cell.name, count, frameScore: place.score, x: place.x, y: place.y, size: Math.round(cell.w * scale) };
  });
}

/** Every sign of an empty slot, none of which needs another cell to hold something: the tab can be
 * wholly empty. All are measured against the frames. A doubt leaves the slot unknown. */
function isEmptySlot(image: ImageData, cell: Cell, place: Place, l: Look, light: number, scale: number, height: number): boolean {
  const own = l.frame / cell.frame / light;
  if (own < FRAME_RANGE[0] || own > FRAME_RANGE[1] || l.blue > MAX_BLUE || l.white > MAX_WHITE * l.frame) return false;
  const { likeness, gain, extra } = pictured(image, cell, place, scale);
  if (likeness < MIN_PICTURE || extra > MAX_EXTRA * light || gain < PICTURE_RANGE[0] * light || gain > PICTURE_RANGE[1] * light) return false;
  const at = inset(cell, scale);
  return likeness >= SURE_PICTURE || digitLikeness(image, { x: place.x + at, y: place.y + at }, height) <= MAX_LIKENESS;
}

export interface StashRead { tab: TabKind; rows: ReadSlot[] }

/** The open tab and its counts. Any other screen is refused. */
export function readStash(image: ImageData): StashRead {
  gameOf(image);
  const fits = LAYOUTS.map((layout) => ({ layout, ...fit(image, layout) })).filter((f) => f.share >= MIN_FOUND);
  // Never a guess between two tabs.
  if (fits.length > 1) throw new Error(NOT_FOUND);
  if (fits[0]) return { tab: fits[0].layout.id, rows: counts(image, fits[0].layout, fits[0].places) };
  let rows: ReadSlot[];
  try {
    rows = readCurrency(image);
  } catch {
    throw new Error(NOT_FOUND);
  }
  return { tab: CURRENCY, rows };
}
const NOT_FOUND = "No supported stash tab found. Open one of those listed below in the game, with nothing over it.";
