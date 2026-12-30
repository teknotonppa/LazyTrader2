// A unique's totals, defences and DPS say what the unique can roll: the slider's ends (LazyTrader 2).
import { describe, expect, it } from "vitest";
import body from "./fixtures/unique-body-rolls.txt?raw";
import gloves from "./fixtures/rare-gloves.txt?raw";
import { modData, readItem } from "../mod-data";
import { tradeRows, withRunes } from "./trade";

const rowsOf = (text: string) => {
  const item = readItem(text)!, found = tradeRows(item, modData);
  return { item, found, row: (key: string, from = found) => from.rows.find((r) => r.key === key)! };
};
const SWORD = `Item Class: Two Hand Swords
Rarity: Unique
Test Blade
Regalia Longsword
--------
Quality: +20% (augmented)
Physical Damage: 72-144 (augmented)
Fire Damage: 10-20 (augmented)
Critical Hit Chance: 5.00%
Attacks per Second: 1.54 (augmented)
--------
Item Level: 80
--------
{ Unique Modifier — Damage, Physical }
100(50-150)% increased Physical Damage
{ Unique Modifier — Damage, Physical }
Adds 10(8-12) to 20(16-24) Physical Damage
{ Unique Modifier — Damage, Fire }
Adds 10(8-12) to 20(16-24) Fire Damage
{ Unique Modifier — Attack, Speed }
10(5-15)% increased Attack Speed`;

describe("what a unique can roll", () => {
  it("totals: from their modifiers' ranges, so that a middling roll isn't shown as the best", () => {
    const { row } = rowsOf(body);
    expect(row("t-pseudo.pseudo_total_strength")).toMatchObject({ value: 25, rolls: [20, 30] });
    expect(row("t-pseudo.pseudo_total_intelligence")).toMatchObject({ value: 22, rolls: [20, 30] });
    expect(row("t-pseudo.pseudo_total_chaos_resistance")).toMatchObject({ value: 23, rolls: [17, 23] });
  });

  it("a defence: at 20% quality as its value, and with runes picked", () => {
    const { row, found, item } = rowsOf(body);
    const es = row("d-es");
    expect(es).toMatchObject({ value: 239, rolls: [199, 249] });
    const rune = found.runes!.options[0]!;
    const more = row("d-es", withRunes(found, item, { rune, count: 1 }));
    expect(more.value).toBeGreaterThan(239);
    expect(more.rolls).toEqual([199 + more.value - 239, 249 + more.value - 239]);
  });

  it("a weapon's DPS: increased and added damage, attack speed", () => {
    const { row } = rowsOf(SWORD);
    // Base 20-40 at 1.4 attacks per second: (30 + 12) × 1.5 × 1.2 × 1.47 to (30 + 18) × 2.5 × 1.2 × 1.61.
    const [low, high] = row("w-pdps").rolls!;
    expect(row("w-pdps").value).toBeCloseTo(166.32, 1);
    expect(low).toBeCloseTo(111.13, 0);
    expect(high).toBeCloseTo(231.84, 0);
    const fire = row("w-edps").rolls!;
    expect(fire[0]).toBeCloseTo(12 * 1.47, 0);
    expect(fire[1]).toBeCloseTo(18 * 1.61, 0);
    expect(row("w-dps").rolls![1]).toBeCloseTo(high + fire[1], 0);
  });

  it("not for a rare item, whose tiers aren't its limits, nor without the advanced copy", () => {
    expect(rowsOf(gloves).found.rows.filter((r) => r.rolls)).toEqual([]);
    const plain = body.replace(/\((?:\d+)-(?:\d+)\)/g, "").replace(/\{.*\}\n/g, "");
    expect(rowsOf(plain).found.rows.filter((r) => r.rolls)).toEqual([]);
  });
});
