// LazyTrader 2: the gear score of a copied item and of a listing are counted the same way, and no
// modifier with a tier is left out of it.
import { describe, expect, it } from "vitest";
import raws from "./fixtures/trade-listings.json";
import modJson from "../data/mod-data.json";
import { itemScore, modTypes, NO_RULES, tierScore } from "./item-rules";
import { listingAsItem } from "./listing-copy";
import { listingItem } from "./listing-item";
import { listingScores } from "./listing-score";
import type { ParsedItem, ParsedMod } from "./parser";
import type { ModData } from "./possible-mods";

const data = modJson as unknown as ModData;
const items = (raws as any[]).map((r) => listingItem(r)!).filter((i) => i.copy?.affixes.length);
const copied = (i: (typeof items)[number]): ParsedItem => ({ ...listingAsItem(i.copy!, data), mods: i.copy!.affixes.map((a) => a.mod) });
const typeOf = (base: string, line: string) => {
  const item = copied(items.find((i) => i.base === base)!);
  return modTypes(item, data)[item.mods.findIndex((m) => m.lines.join(" ").includes(line))];
};

describe("the gear score", () => {
  it("counts every modifier that has a tier", () => {
    expect(items.length).toBeGreaterThan(5);
    for (const i of items) {
      const item = copied(i);
      const wanted = item.mods.reduce((n, m) => n + (tierScore(undefined, m.tier) ?? 0), 0);
      expect([i.base, itemScore(item, data, NO_RULES).total]).toEqual([i.base, wanted]);
    }
  });
  it("knows a modifier its base can't roll by itself, and one of many of the same name by its text", () => {
    expect(typeOf("Grand Bracers", "Projectile Speed")).toBe("#% increased projectile speed");
    expect(typeOf("Grand Bracers", "Strength and Intelligence")).toBe("# to strength and intelligence");
    expect(typeOf("Maji Talisman", "Splash Damage")).toBe("strikes deal splash damage");
    expect(typeOf("Slipstrike Vest", "reduced Duration of Bleeding")).toBe("#% reduced duration of bleeding on you");
  });
  it("reads the text through the rolls of an advanced copy", () => {
    const item = copied(items.find((i) => i.base === "Grand Bracers")!);
    const mod: ParsedMod = { kind: "suffix", name: "of Amanamu", tier: 1, tags: [], lines: ["+15(9-15) to Strength and Intelligence"] };
    expect(modTypes({ ...item, mods: [mod] }, data)).toEqual(["# to strength and intelligence"]);
    expect(modTypes({ ...item, mods: [{ ...mod, name: undefined }] }, data)).toEqual([undefined]);
  });
  it("a listing scores what the same item copied does, its lines add up to it", () => {
    for (const i of items) {
      const s = listingScores(i, copied(i).itemClass, NO_RULES, data)!;
      expect([i.base, s.total]).toEqual([i.base, itemScore(copied(i), data, NO_RULES).total]);
      expect([i.base, s.lines.flat().reduce<number>((a, b) => a + (b ?? 0), 0)]).toEqual([i.base, s.total]);
    }
  });
});
