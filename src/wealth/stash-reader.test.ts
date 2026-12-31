import { describe, expect, it } from "vitest";
// @ts-expect-error Node-only fixture harness
import { existsSync, readFileSync } from "node:fs";
import { LAYOUTS, fit, readStash, type StashLayout } from "./stash-reader";
import { readCurrency } from "./reader";
import { TAB_NAMES } from "./tab-kinds";
import type { ImageData } from "./glyphs";
import icons from "./icons.json";
import currency from "./currency-layout.json";
import frames from "./frames.json";
import digits from "./digits-1080.json";

declare const process: { env: Record<string, string | undefined> };
const decode = (value: string) => Uint8Array.from(atob(value), (c) => c.charCodeAt(0));

/** A drawn tab, 1440 px high, its left part only: frames, then in each cell its empty picture, or a count on
 * deep blue. `counts`: by slot. */
function drawn(layout: StashLayout, counts: Record<string, string> = {}, skip = 0): ImageData {
  const width = 936, height = 1440, data = new Uint8Array(width * height * 4);
  const ring = decode(frames[1]!.data), size = frames[1]!.width, set = digits.sets.normal, k = height / 1080;
  const put = (x: number, y: number, b: number, g = b, r = b) => { data[(y * width + x) * 4] = b; data[(y * width + x) * 4 + 1] = g; data[(y * width + x) * 4 + 2] = r; };
  const at = (v: number, of: number) => (v < 42 ? v : v >= of - 42 ? v - of + size : 46);
  for (const cell of layout.cells.slice(skip)) {
    const count = counts[cell.slot];
    for (let y = 0; y < cell.h; y++) for (let x = 0; x < cell.w; x++) {
      // The cells nearly touch: what is around the frame belongs to the tab.
      if (Math.min(x, y, cell.w - 1 - x, cell.h - 1 - y) < 7 && cell.w > 85) continue;
      // As bright as this cell's frame really is.
      if (Math.min(x, y, cell.w - 1 - x, cell.h - 1 - y) < 11) { put(cell.x + x, cell.y + y, Math.round((ring[at(y, cell.h) * size + at(x, cell.w)]! * cell.frame) / 42)); continue; }
      const i = Math.min(18, Math.floor(((x - 8) * 19) / (cell.w - 16))), j = Math.min(18, Math.floor(((y - 8) * 19) / (cell.h - 16)));
      if (count) put(cell.x + x, cell.y + y, 40, 8, 8);
      else put(cell.x + x, cell.y + y, Math.round(cell.picture[j * 19 + i]! / 3));
    }
    let left = 7;
    for (const char of count ?? "") {
      const { w, data: raw } = (set.glyphs as Record<string, { w: number; data: string }>)[char]!, values = decode(raw);
      for (let y = 0; y < Math.round(set.height * k); y++) for (let x = 0; x < Math.round(w * k); x++) {
        const v = values[Math.min(set.height - 1, Math.floor(y / k)) * w + Math.min(w - 1, Math.floor(x / k))]!;
        const px = cell.x + Math.round((6 + left) * k) + x, py = cell.y + Math.round((6 + 19 - set.height) * k) + y;
        if (v > 40) put(px, py, v);
      }
      left += w - 1;
    }
  }
  return { width, height, data, game: { width: 2560, height } };
}

describe("the other fixed tabs", { timeout: 120_000 }, () => {
  it("know every slot once, by its official name, with its icon", () => {
    expect(LAYOUTS.map((l) => [l.id, l.cells.length])).toEqual([
      ["expedition", 31], ["breach", 29], ["abyss", 21], ["fragments", 20], ["essence", 84], ["delirium", 29], ["ritual", 33],
      ["runes", 67], ["kalguuran", 61], ["soulcores", 48], ["idols", 32], ["augments", 17],
    ]);
    for (const { id, cells } of LAYOUTS) {
      expect(TAB_NAMES[id]).toBeTruthy();
      expect(new Set(cells.map((c) => c.slot)).size).toBe(cells.length);
      expect(new Set(cells.map((c) => c.name)).size).toBe(cells.length);
      // icons.json is made from the trade site's list, by name. The only one it leaves out is named by the game's own data.
      expect(cells.map((c) => c.name).filter((n) => !(n in icons))).toEqual(id === "soulcores" ? ["Soul Core of Vizoma"] : []);
      for (const c of cells) expect(c.picture).toHaveLength(361);
    }
  });
  it("are told apart, a wholly empty one included, and never taken for the Currency tab", () => {
    for (const layout of LAYOUTS) {
      const image = drawn(layout), fits = LAYOUTS.map((other) => fit(image, other).share);
      expect(fits.filter((share) => share >= 0.8)).toHaveLength(1);
      expect(() => readCurrency(image)).toThrow(/layout/);
      const { tab, rows } = readStash(image);
      expect(tab).toBe(layout.id);
      expect(rows.map((r) => r.name)).toEqual(layout.cells.map((c) => c.name));
      // The drawing is rougher than the game: a few may stay unknown, none may be a count.
      expect(rows.filter((r) => r.count.kind === "exact" && r.count.value === 0).length).toBeGreaterThanOrEqual(layout.cells.length * 0.9);
      expect(rows.filter((r) => r.count.kind !== "unknown" && !(r.count.kind === "exact" && r.count.value === 0))).toEqual([]);
    }
  });
  it("read a count alone in its tab", () => {
    const layout = LAYOUTS.find((l) => l.id === "breach")!, slot = layout.cells[7]!.slot;
    const rows = readStash(drawn(layout, { [slot]: "135" })).rows;
    expect(rows.filter((r) => r.count.kind !== "unknown" && !(r.count.kind === "exact" && r.count.value === 0)).map((r) => [r.slot, r.count])).toEqual([[slot, { kind: "exact", value: 135 }]]);
  });
  it("refuse a tab half covered, two tabs at once, or no tab", () => {
    const layout = LAYOUTS.find((l) => l.id === "runes")!;
    expect(() => readStash(drawn(layout, {}, 30))).toThrow(/No supported stash tab/);
    expect(() => readStash({ width: 936, height: 1440, data: new Uint8Array(936 * 1440 * 4), game: { width: 2560, height: 1440 } })).toThrow(/No supported stash tab/);
    // Two tabs drawn over each other: never a guess.
    const a = drawn(LAYOUTS.find((l) => l.id === "augments")!), b = drawn(LAYOUTS.find((l) => l.id === "expedition")!);
    const both = fit({ ...a, data: a.data.map((v, i) => Math.max(v, b.data[i]!)) }, LAYOUTS[0]!);
    expect(both.places).toHaveLength(31);
  });
  it("leave a covered, shaded or odd empty slot unknown", () => {
    const layout = LAYOUTS.find((l) => l.id === "augments")!, cell = layout.cells[0]!;
    const changed = (f: (x: number, y: number, v: number) => number) => {
      const image = drawn(layout);
      for (let y = 0; y < cell.h; y++) for (let x = 0; x < cell.w; x++) for (let c = 0; c < 3; c++) {
        const i = ((cell.y + y) * image.width + cell.x + x) * 4 + c;
        image.data[i] = f(x, y, image.data[i]!);
      }
      return readStash(image).rows[0]!.count;
    };
    expect(changed((_x, _y, v) => v)).toEqual({ kind: "exact", value: 0 });
    // A shade over the cell, a stain in it, a thin light bar where a count would be.
    for (const f of [(_x: number, _y: number, v: number) => v * 0.5, (x: number, y: number, v: number) => (x > 30 && x < 70 && y > 45 && y < 75 ? 45 : v), (x: number, y: number, v: number) => (x > 17 && x < 22 && y > 18 && y < 34 ? 70 : v)])
      expect(changed(f)).toEqual({ kind: "unknown" });
  });
  // The user's captures, private, never committed: laid back in place in a 1440 px high window. WEALTH_FIXTURES as in reader.test.ts.
  it.skipIf(!process.env.WEALTH_FIXTURES || !existsSync(`${process.env.WEALTH_FIXTURES}/wealth-tabs/expected.json`))("read every slot of the 12 real captures", () => {
    const folder = `${process.env.WEALTH_FIXTURES}/wealth-tabs`;
    const expected = JSON.parse(readFileSync(`${folder}/expected.json`, "utf8")) as Record<string, Record<string, number>>;
    for (const { id } of LAYOUTS) {
      const image: ImageData = { width: 936, height: 1440, data: new Uint8Array(readFileSync(`${folder}/${id}.bgra`)), game: { width: 2560, height: 1440 } };
      expect(LAYOUTS.filter((l) => l.id !== id && fit(image, l).share > 0.4)).toEqual([]);
      expect(() => readCurrency(image)).toThrow(/layout/);
      const { tab, rows } = readStash(image);
      expect(tab).toBe(id);
      expect(Object.fromEntries(rows.map((r) => [r.slot, r.count.kind === "exact" ? r.count.value : null]))).toEqual(expected[id]);
    }
  });
});

it("the Currency tab keeps its own reader and slots", () => {
  expect(Object.keys(currency.slots)).toHaveLength(37);
});
