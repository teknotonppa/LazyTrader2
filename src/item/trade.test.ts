import { describe, expect, it } from "vitest";
import modData from "../data/mod-data.json";
import { parseItem } from "./parser";
import type { ModData } from "./possible-mods";
import { DEFAULT_TRADE_OPTIONS, atLeastOf, canShareCount, looseningRank, profileFor, startFilters, withProfile, presetPicks, importantRow, tradeQuery, tradeRows, tradeSearch, tradeUrl, startRarity, withRunes, inputStep, alwaysTicked, type AlwaysTick, type TradeOptions, type TradeRow } from "./trade";

/** These tests were written for 90 % and "by total": kept here, whatever the install defaults are. */
const OPTIONS = { ...DEFAULT_TRADE_OPTIONS, minPercent: 90, totals: "total" as const, tierFloor: false };
import magicCoin from "./fixtures/magic-coin.txt?raw";
import uniqueBelt from "./fixtures/unique-belt.txt?raw";
import uniqueBody from "./fixtures/unique-body.txt?raw";
import uniqueHelmet from "./fixtures/unique-helmet.txt?raw";
import rareGloves from "./fixtures/rare-gloves.txt?raw";
import rareBoots from "./fixtures/rare-boots.txt?raw";
import rareCrossbow from "./fixtures/rare-crossbow.txt?raw";
import rareLongsword from "./fixtures/rare-longsword.txt?raw";
import rareHelmetEs from "./fixtures/rare-helmet-es.txt?raw";
import magicSword from "./fixtures/magic-sword.txt?raw";
import normalFlask from "./fixtures/normal-flask.txt?raw";

const data = modData as unknown as ModData;
type Query = { query: Record<string, any> };

describe("tradeRows", () => {
  const gloves = parseItem(rareGloves)!;
  const found = tradeRows(gloves, data);
  const row = (key: string) => found.rows.find((r) => r.key === key)!;
  const byLabel = (label: string) => found.rows.find((r) => r.label.startsWith(label))!;

  it("searches attack speed and accuracy on gloves as global stats, the defences as local", () => {
    const text = rareGloves
      .replace("+24(21-25)% to Fire Resistance", "+24(21-25)% to Fire Resistance\n8% increased Attack Speed\n+120 to Accuracy Rating");
    const rows = tradeRows(parseItem(text)!, data).rows;
    const id = (label: string) => rows.find((r) => r.label.startsWith(label))?.target;
    expect(id("8% increased Attack Speed")).toEqual({ kind: "stat", id: "explicit.stat_681332047" });
    expect(id("+120 to Accuracy Rating")).toEqual({ kind: "stat", id: "explicit.stat_803737631" });
    expect(id("+72(65-78) to Evasion Rating")).toEqual({ kind: "stat", id: "explicit.stat_53045048" });
  });

  it("searches a rune's local stats with the local id, its other stats with the global one", () => {
    const gloveRunes = rareGloves.replace("+18% to Lightning Resistance (rune)", "+30 to Evasion Rating (rune)\n+50 to Accuracy Rating (rune)");
    const gRows = tradeRows(parseItem(gloveRunes)!, data).rows;
    const g = (label: string) => gRows.find((r) => r.label.startsWith(label))?.target;
    expect(g("+30 to Evasion Rating")).toEqual({ kind: "stat", id: "rune.stat_53045048" });
    expect(g("+50 to Accuracy Rating")).toEqual({ kind: "stat", id: "rune.stat_803737631" });
    // \r?: the fixtures have CRLF line ends where git checks them out so (core.autocrlf on Windows).
    const bowRunes = rareCrossbow.replace(/Item Level: 77\r?\n--------/, "Item Level: 77\n--------\n+50 to Accuracy Rating (rune)\n--------");
    const bRows = tradeRows(parseItem(bowRunes)!, data).rows;
    expect(bRows.find((r) => r.label.startsWith("+50 to Accuracy Rating"))?.target).toEqual({ kind: "stat", id: "rune.stat_691932474" });
  });

  it("searches a shield's block and armour as local stats", () => {
    const shield = [
      "Item Class: Shields", "Rarity: Rare", "Grim Wall", "Splintered Tower Shield", "--------",
      "Block chance: 26%", "Armour: 120 (augmented)", "--------", "Item Level: 70", "--------",
      "{ Prefix Modifier \"Reinforced\" (Tier: 3) — Defences, Armour }", "40% increased Armour",
      "{ Suffix Modifier \"of the Wall\" (Tier: 2) — Block }", "20% increased Block chance",
    ].join("\n");
    const rows = tradeRows(parseItem(shield)!, data).rows;
    const id = (label: string) => rows.find((r) => r.label.startsWith(label))?.target;
    expect(id("20% increased Block chance")).toEqual({ kind: "stat", id: "explicit.stat_2481353198" });
    expect(id("40% increased Armour")).toEqual({ kind: "stat", id: "explicit.stat_1062208444" });
  });

  it("counts in a defence only the modifiers that change it, not every line naming it", () => {
    const shield = (suffix: string) => parseItem([
      "Item Class: Shields", "Rarity: Rare", "Dread Rock", "Vaal Tower Shield", "--------",
      "Block chance: 26%", "Armour: 742 (augmented)", "--------", "Requires: Level 75, 74 Str", "--------", "Item Level: 82", "--------",
      "{ Prefix Modifier \"Reinforced\" (Tier: 2) — Defences, Armour }", "+175 to Armour",
      "{ Prefix Modifier \"Layered\" (Tier: 3) — Defences, Armour }", "77% increased Armour",
      "{ Prefix Modifier \"Virile\" (Tier: 2) — Life }", "+158 to maximum Life",
      "{ Suffix Modifier \"of Furring\" (Tier: 2) — Defences, Armour, Elemental }", suffix,
    ].join("\n"))!;
    const elemental = tradeRows(shield("+39(38-43)% of Armour also applies to Elemental Damage"), data);
    const row = (label: string) => elemental.rows.find((r) => r.label.includes(label))!;
    expect(row("+175 to Armour").partOf).toEqual(["d-ar"]);
    expect(row("77% increased Armour").partOf).toEqual(["d-ar"]);
    expect(row("also applies").partOf).toBeUndefined();
    // Worth much by itself: ticked whatever its tier, from the bottom of the tier.
    expect(presetPicks(elemental, "similar", DEFAULT_TRADE_OPTIONS)[row("also applies").key]).toEqual({ checked: true, min: 38 });
    // Shown, but up to the user under T1.
    const deflection = tradeRows(shield("Gain Deflection Rating equal to 15% of Evasion Rating"), data);
    const other = deflection.rows.find((r) => r.label.includes("Deflection"))!;
    expect(other.partOf).toBeUndefined();
    expect(presetPicks(deflection, "similar", DEFAULT_TRADE_OPTIONS)[other.key]!.checked).toBe(false);
  });

  it("searches items needing at most the item's level when asked", () => {
    const bow = parseItem(rareCrossbow)!;
    expect(bow.requiredLevel).toBe(75);
    const found = tradeRows(bow, data);
    const picks = presetPicks(found, "similar", OPTIONS);
    const filters = (q: object) => (q as Query).query.filters;
    expect(filters(tradeQuery(found, picks, OPTIONS, bow)).req_filters).toBeUndefined();
    expect(filters(tradeQuery(found, picks, { ...OPTIONS, maxRequiredLevel: 68 }, bow)).req_filters).toEqual({ filters: { lvl: { max: 68 } } });
    expect(parseItem(rareGloves.replace("Requires: Level 61, 42 Dex, 42 Int", "Requirements:\nLevel: 61\nDex: 42"))!.requiredLevel).toBe(61);
  });

  it("searches defences on a weapon as global stats", () => {
    const text = rareCrossbow.replace("Leeches 5.49(5-5.9)% of Physical Damage as Mana", "Leeches 5.49(5-5.9)% of Physical Damage as Mana\n+40 to Armour\n+20 to maximum Energy Shield");
    const rows = tradeRows(parseItem(text)!, data).rows;
    const id = (label: string) => rows.find((r) => r.label.startsWith(label))?.target;
    expect(id("+40 to Armour")).toEqual({ kind: "stat", id: "explicit.stat_809229260" });
    expect(id("+20 to maximum Energy Shield")).toEqual({ kind: "stat", id: "explicit.stat_3489782002" });
  });

  it("knows every modifier line of the gloves", () => {
    expect(found.unknown).toEqual([]);
    expect(found.category).toBe("armour.gloves");
  });

  it("gives the defences (as the trade site counts them) and the modifiers counted in them", () => {
    expect(gloves.defences).toEqual({ evasion: 402, energyShield: 127 });
    const ev = row("d-ev");
    expect(ev.value).toBe(402); // already 20% quality
    expect(ev.target).toEqual({ kind: "equipment", id: "ev" });
    // 37% + 88% increased Evasion and Energy Shield are one row, counted in both defences.
    const both = byLabel("37(33-38)% increased Evasion and Energy Shield");
    expect(both.value).toBe(125);
    expect(both.partOf).toEqual(["d-ev", "d-es"]);
    expect(byLabel("+72(65-78) to Evasion Rating").partOf).toEqual(["d-ev"]);
  });

  it("counts a defence at 20% quality with quality as its own multiplier, as the trade site does", () => {
    // Seen on the trade site: 422 Evasion at 12% quality with 45% increased Evasion is indexed as 452.
    const at12 = parseItem(rareGloves.replace(/\r/g, "").replace("Quality: +20% (augmented)", "Quality: +12% (augmented)"))!;
    const ev = tradeRows(at12, data).rows.find((r) => r.key === "d-ev")!;
    expect(ev.value).toBe(Math.round((402 * 120) / 112));
    expect(ev.note).toBe("Q20");
  });

  it("adds up life and resistances like the trade site", () => {
    const life = row("t-pseudo.pseudo_total_life");
    expect(life.value).toBe(36);
    expect(life.label).toBe("total maximum Life");
    // Fire (24) and the socketed Lightning rune (18): two resistances, each from the weakest (18).
    expect(row("t-pseudo.pseudo_total_elemental_resistance")).toMatchObject({ value: 18, labelVars: { n: 2 } });
  });

  it("counts 2 Mana per Intelligence in the total Mana, like the trade site", () => {
    // Seen on the trade site: +31 Mana and +10 Intelligence make a total Mana of 51.
    const boots = tradeRows(parseItem(rareBoots)!, data).rows;
    expect(boots.find((r) => r.key === "t-pseudo.pseudo_total_mana")!.value).toBe(77 + 2 * 29);
    expect(boots.find((r) => r.key === "t-pseudo.pseudo_total_life")!.value).toBe(108);
  });

  it("reads the tier's roll range", () => {
    expect(byLabel("+36(33-41) to maximum Life").range).toEqual([33, 41]);
  });
});

describe("presets", () => {
  const gloves = parseItem(rareGloves)!;
  const found = tradeRows(gloves, data);
  const checked = (picks: ReturnType<typeof presetPicks>) => found.rows.filter((r) => picks[r.key].checked).map((r) => r.label);

  it("similar: ticks the important rows and the T1 modifiers, through their totals and defences", () => {
    const picks = presetPicks(found, "similar", OPTIONS);
    expect(checked(picks).sort()).toEqual(
      ["Energy Shield", "Evasion Rating", "total maximum Life", "Elemental Resistance × {n}, each", "12(11-14)% increased Rarity of Items found"].sort(),
    );
    expect(picks["d-ev"].min).toBe(361); // 90% of 402
    expect(picks["t-pseudo.pseudo_total_life"].min).toBe(32);
  });

  it("ticks what buyers search by whatever the tier, other modifiers at T1 only", () => {
    // Hypnotic Hide (Wolfskin Mantle): life T4, two resistances T4 and T5, Physical Thorns T2, Intelligence T7.
    const mod = (key: string, english: string, tier: number, value: number, partOf?: string[]): TradeRow => ({
      key, group: key.startsWith("p") ? "prefix" : "suffix", label: english, target: { kind: "stat", id: `explicit.${key}` }, value, tier, english, partOf,
    });
    const total = (id: string, value: number, parts: string[]): TradeRow => ({ key: `t-${id}`, group: "total", label: id, target: { kind: "stat", id }, value, parts });
    const life = "t-pseudo.pseudo_total_life", res = "t-pseudo.pseudo_total_elemental_resistance", int = "t-pseudo.pseudo_total_intelligence";
    const rows: TradeRow[] = [
      { key: "d-ar", group: "defence", label: "Armour", target: { kind: "equipment", id: "ar" }, value: 328, parts: [] },
      { key: "d-es", group: "defence", label: "Energy Shield", target: { kind: "equipment", id: "es" }, value: 91, parts: [] },
      total("pseudo.pseudo_total_life", 171, ["p1"]),
      total("pseudo.pseudo_total_intelligence", 10, ["s3"]),
      total("pseudo.pseudo_total_elemental_resistance", 51, ["s1", "s2"]),
      mod("p1", "# to maximum life", 4, 171, [life]),
      mod("p2", "# to # physical thorns damage", 2, 65),
      mod("s1", "#% to lightning resistance", 5, 24, [res]),
      mod("s2", "#% to cold resistance", 4, 27, [res]),
      mod("s3", "# to intelligence", 7, 10, [int]),
      mod("s4", "#% increased movement speed", 6, 10),
      mod("s5", "#% increased stun threshold", 1, 30),
    ];
    const hide = { ...found, rows, unique: false, rarity: "rare" as const };
    const picks = presetPicks(hide, "similar", OPTIONS);
    const ticked = rows.filter((r) => picks[r.key].checked).map((r) => r.key);
    expect(ticked.sort()).toEqual(["d-ar", "d-es", life, res, "s4", "s5"].sort());
    // Exact: everything, Base only: nothing.
    expect(rows.filter((r) => presetPicks(hide, "exact", OPTIONS)[r.key].checked)).toHaveLength(rows.length - 4);
    expect(rows.some((r) => presetPicks(hide, "base", OPTIONS)[r.key].checked)).toBe(false);
  });

  it("ticks a weapon's total DPS and the larger of its physical and elemental DPS", () => {
    const w = (id: string, value: number): TradeRow => ({ key: `w-${id}`, group: "weapon", label: id, target: { kind: "equipment", id }, value, parts: [] });
    const rows = [w("pdps", 299.6), w("edps", 14.8), w("dps", 314.4), w("aps", 1.4)];
    expect(rows.filter((r) => importantRow(r, rows)).map((r) => r.key)).toEqual(["w-pdps", "w-dps"]);
  });

  it("ticks the modifiers instead of their totals, or both, when asked", () => {
    const life = "t-pseudo.pseudo_total_life";
    const lifeMod = found.rows.find((r) => r.label.startsWith("+36(33-41) to maximum Life"))!.key;
    const mods = presetPicks(found, "similar", { ...OPTIONS, totals: "mods" });
    expect([mods[life].checked, mods[lifeMod].checked]).toEqual([false, true]);
    const both = presetPicks(found, "similar", { ...OPTIONS, totals: "both" });
    expect([both[life].checked, both[lifeMod].checked]).toEqual([true, true]);
    // Defences too: "+72 to Evasion Rating" (T1) with Evasion Rating, or alone.
    const evasion = found.rows.find((r) => r.label.startsWith("+72(65-78) to Evasion Rating"))!.key;
    expect([both["d-ev"].checked, both[evasion].checked]).toEqual([true, true]);
    expect([mods["d-ev"].checked, mods[evasion].checked]).toEqual([false, true]);
    expect(presetPicks(found, "similar", OPTIONS)[evasion].checked).toBe(false);
  });

  it("exact ticks everything at its value; base only ticks nothing", () => {
    const exact = presetPicks(found, "exact", OPTIONS);
    expect(exact["t-pseudo.pseudo_total_elemental_resistance"]).toEqual({ checked: true, min: 18 });
    expect(checked(presetPicks(found, "base", OPTIONS))).toEqual([]);
  });
});

describe("unique", () => {
  it("ticks the lines whose value was rolled", () => {
    const found = tradeRows(parseItem(uniqueHelmet)!, data);
    // The lines alone (totals and defences: the belt test).
    const picks = presetPicks(found, "similar", { ...OPTIONS, totals: "mods" });
    const ticked = found.rows.filter((r) => picks[r.key].checked).map((r) => r.label);
    expect(ticked).toEqual([
      "295(200-300)% increased Armour",
      "30(30-40)% increased Critical Hit Chance",
      "+15(10-20) to all Attributes",
    ]);
    expect(presetPicks(found, "base", OPTIONS)[found.rows[0].key].checked).toBe(false);
  });
});

describe("unique with runes and a granted skill", () => {
  const found = tradeRows(parseItem(uniqueBody)!, data);
  const row = (start: string) => found.rows.find((r) => r.label.startsWith(start))!;
  const ticked = (o: Partial<TradeOptions>) => {
    const picks = presetPicks(found, "similar", { ...OPTIONS, totals: "mods", ...o });
    return found.rows.filter((r) => picks[r.key].checked).map((r) => r.label);
  };

  it("shows the runes and the skill, with their own trade ids", () => {
    expect(row("+75 to maximum Life")).toMatchObject({ group: "rune", target: { id: "rune.stat_3299347043" }, value: 75 });
    expect(row("+18% to Lightning Resistance").group).toBe("rune");
    expect(row("Grants Skill")).toMatchObject({ group: "skill", target: { id: "skill.withering_presence" }, value: 17 });
  });

  it("knows the unique's fixed lines (\"— Unscalable Value\"), searched as present", () => {
    expect(found.unknown).toEqual([]);
    expect(row("Curses you inflict can affect Hexproof Enemies")).toMatchObject({ group: "unique", target: { id: "explicit.stat_1367119630" }, flag: true });
    expect(row("Withered you inflict has infinite Duration").target.id).toBe("explicit.stat_1354656031");
    // Fixed: not ticked by "rolled", ticked by "all".
    expect(ticked({})).not.toContain("Curses you inflict have infinite Duration");
    expect(ticked({ uniqueTicks: "all" })).toContain("Curses you inflict have infinite Duration");
  });

  it("ticks the rolled lines, all of them, or none, as the options say", () => {
    const rolled = ["181(150-200)% increased Evasion and Energy Shield", "+24(23-29)% to Chaos Resistance"];
    expect(ticked({})).toEqual(rolled);
    expect(ticked({ uniqueTicks: "none" })).toEqual([]);
    // "All": every modifier line the trade site knows, never the runes or the skill.
    expect(ticked({ uniqueTicks: "all" })).toEqual(expect.arrayContaining(rolled));
    expect(ticked({ uniqueTicks: "all" }).some((l) => l.includes("(rune)") || l.startsWith("+75") || l.startsWith("Grants"))).toBe(false);
  });

  it("ticks the defences and totals of the rolled lines, as on other items", () => {
    expect(ticked({ totals: "both" })).toEqual(expect.arrayContaining(["Evasion Rating", "Energy Shield", "total to Chaos Resistance"]));
    expect(ticked({ totals: "both" })).not.toContain("total maximum Life");
  });
});

describe("always ticked rows", () => {
  it("ticks the chosen DPS rows whatever the tiers, never with Base only", () => {
    const found = tradeRows(parseItem(uniqueBody)!, data);
    const ticked = (alwaysTick: AlwaysTick[], preset: "similar" | "base" = "similar") => {
      const picks = presetPicks(found, preset, { ...OPTIONS, totals: "mods", uniqueTicks: "none", alwaysTick });
      return found.rows.filter((r) => picks[r.key].checked).map((r) => r.label);
    };
    expect(ticked([])).toEqual([]);
    expect(ticked(["defences"])).toEqual(["Evasion Rating", "Energy Shield"]);
    expect(ticked(["resistances"])).toEqual(expect.arrayContaining(["total to Chaos Resistance"]));
    expect(ticked(["resistances"])).not.toContain("total maximum Life");
    expect(ticked(["life"])).toEqual(["total maximum Life"]);
    expect(ticked(["defences"], "base")).toEqual([]);
    // "All" / "None" override every other setting, never Base only.
    const start = (startTicks: "all" | "none", preset: "similar" | "base" = "similar") => {
      const picks = presetPicks(found, preset, { ...OPTIONS, alwaysTick: ["defences"], startTicks });
      return found.rows.filter((r) => picks[r.key].checked).length;
    };
    // Sockets are only ticked by hand, but on an exceptional base (exceptional.test.ts).
    expect(start("all")).toBe(found.rows.filter((r) => r.group !== "socket").length);
    expect(start("none")).toBe(0);
    expect(start("all", "base")).toBe(0);
  });
});

describe("a base RePoE doesn't know yet", () => {
  it("is found in the name with the trade site's bases (Prospero's Coin)", () => {
    const found = tradeRows(parseItem(magicCoin)!, data);
    expect(found.base).toBe("Prospero's Coin");
  });
});

describe("unique belt (Zerphi's Genesis)", () => {
  it("ticks every rolled line, implicits included, and knows the unique-only stats", () => {
    const found = tradeRows(parseItem(uniqueBelt)!, data);
    expect(found.unknown).toEqual([]);
    const ticked = (totals: "total" | "mods" | "both") => {
      const picks = presetPicks(found, "similar", { ...OPTIONS, totals });
      return found.rows.filter((r) => picks[r.key].checked).map((r) => r.label);
    };
    // "Both": the total of the rolled Strength too.
    expect(ticked("both")).toContain("total to Strength");
    expect(ticked("mods")).not.toContain("total to Strength");
    const attributes = presetPicks(found, "similar", { ...OPTIONS, totals: "mods", uniqueTicks: "none", alwaysTick: ["attributes"] });
    expect(found.rows.filter((r) => attributes[r.key].checked).map((r) => r.label)).toEqual(["total to Strength"]);
    // "Total": the total instead of the line.
    expect(ticked("total")).toContain("total to Strength");
    expect(ticked("total")).not.toContain("+13(10-30) to Strength");
    expect(ticked("both")).toEqual([
      "total to Strength",
      "30(20-30)% increased Stun Threshold",
      "Has 1(1-2) Charm Slot",
      "39(25-50)% increased Corrupted Charms effect duration",
      "+13(10-30) to Strength",
      "Skills from Corrupted Gems have 23(15-25)% increased Cost Efficiency during any Flask Effect",
    ]);
  });
});

describe("tradeQuery", () => {
  const gloves = parseItem(rareGloves)!;

  it("searches any gloves, with the defences as equipment filters, Instant Buyout", () => {
    const q = (tradeSearch(gloves, data, OPTIONS).query as Query).query;
    expect(q.type).toBeUndefined();
    expect(q.status.option).toBe("securable");
    expect(q.filters.type_filters.filters.category.option).toBe("armour.gloves");
    expect(q.filters.equipment_filters.filters).toEqual({ ev: { min: 361 }, es: { min: 114 } });
    expect(q.stats[0].filters).toContainEqual({ id: "pseudo.pseudo_total_life", value: { min: 32 }, disabled: false });
  });

  it("same base: the base type instead of the category", () => {
    const found = tradeRows(gloves, data);
    const opts = { ...OPTIONS, sameBase: true, saleType: "any" as const };
    const q = (tradeQuery(found, presetPicks(found, "base", opts), opts, gloves) as Query).query;
    expect(q.type).toBe("Utility Wraps");
    expect(q.status.option).toBe("any");
    expect(q.stats[0].filters).toEqual([]);
  });

  it("gives a weapon its DPS rows", () => {
    const found = tradeRows(parseItem(rareCrossbow)!, data);
    expect(found.unknown).toEqual([]);
    expect(found.rows.some((r) => r.group === "weapon" && r.target.id === "pdps")).toBe(true);
  });

  it("gives a weapon its attacks per second, unticked at first", () => {
    const found = tradeRows(parseItem(rareCrossbow)!, data);
    const aps = found.rows.find((r) => r.target.id === "aps")!;
    expect(aps.group).toBe("weapon");
    expect(aps.value).toBeGreaterThan(0);
    expect(presetPicks(found, "similar", OPTIONS)[aps.key]).toEqual({ checked: false, min: aps.value });
  });

  it("gives a weapon its critical hit chance, in percent, unticked at first", () => {
    const sword = parseItem(magicSword)!;
    expect(sword.weapon?.critChance).toBe(5);
    const found = tradeRows(sword, data);
    const crit = found.rows.find((r) => r.target.id === "crit")!;
    expect([crit.group, crit.value]).toEqual(["weapon", 5]);
    expect(presetPicks(found, "similar", OPTIONS)[crit.key].checked).toBe(false);
  });

  it("opens the search on the trade site for the league", () => {
    const url = tradeUrl(tradeSearch(gloves, data).query, "Conquerors of Wraeclast");
    expect(url.startsWith("https://www.pathofexile.com/trade2/search/poe2/Conquerors%20of%20Wraeclast?q=")).toBe(true);
  });
});

describe("negative values", () => {
  it("keeps the minus of a negative roll and searches it as a minimum", () => {
    const text = rareGloves.replace("+24(21-25)% to Fire Resistance", "-13(-15--10)% to Fire Resistance");
    const found = tradeRows(parseItem(text)!, data);
    const row = found.rows.find((r) => r.label.startsWith("-13"))!;
    expect(row.value).toBe(-13);
    expect(row.range).toEqual([-15, -10]);
    const pick = presetPicks(found, "exact", OPTIONS)[row.key];
    expect(pick.min).toBe(-13);
    expect(pick.max).toBeUndefined();
  });
});

describe("rarity and open slots", () => {
  const query = (item: ReturnType<typeof parseItem>, opts: TradeOptions = OPTIONS, preset: "similar" | "base" = "similar") => {
    const found = tradeRows(item!, data);
    return (tradeQuery(found, presetPicks(found, preset, opts), opts, item!) as Query).query;
  };
  const rarity = (q: Record<string, any>) => q.filters.type_filters.filters.rarity.option;
  const emptyFilters = (q: Record<string, any>) => q.stats[0].filters.filter((f: { id: string }) => f.id.includes("_empty_"));
  /** The gloves without their "Cherub's" prefix: one prefix slot free. */
  const openGloves = rareGloves.replace(/\{ Prefix Modifier "Cherub's"[^\n]*\n[^\n]*\n[^\n]*\n/, "");
  /** The sword without its suffix: the Magic item's suffix slot free. */
  const openSword = magicSword.replace(/\{ Suffix Modifier[^\n]*\n[^\n]*\n?/, "");

  it("searches a Magic item among Magic items, a Rare one among any non-unique, as the user picks", () => {
    expect(rarity(query(parseItem(magicSword)))).toBe("magic");
    expect(rarity(query(parseItem(magicSword), { ...OPTIONS, sameRarity: false }))).toBe("nonunique");
    expect(rarity(query(parseItem(rareGloves)))).toBe("nonunique");
    expect(rarity(query(parseItem(rareGloves), { ...OPTIONS, sameRarity: true }))).toBe("rare");
    expect(rarity(query(parseItem(uniqueHelmet), { ...OPTIONS, sameRarity: true }))).toBe("unique");
    // A Normal item (a white base): only Normal items at first.
    expect(rarity(query(parseItem(normalFlask)))).toBe("normal");
    expect(rarity(query(parseItem(normalFlask), { ...OPTIONS, sameRarity: false }))).toBe("nonunique");
  });

  it("gives no open-slot row to a full item", () => {
    expect(tradeRows(parseItem(rareGloves)!, data).rows.some((r) => r.group === "open")).toBe(false);
    expect(tradeRows(parseItem(magicSword)!, data).rows.some((r) => r.group === "open")).toBe(false);
  });

  it("searches as many empty slots as the item has: ticked for a Magic item, offered for a Rare one", () => {
    const gloves = parseItem(openGloves)!;
    const found = tradeRows(gloves, data);
    const rows = found.rows.filter((r) => r.group === "open");
    expect(rows.map((r) => [r.label, r.value])).toEqual([["Open prefixes", 1]]);
    // A Rare item is priced by its modifiers: the row is there, unticked in Similar, ticked in Exact.
    expect(emptyFilters(query(gloves))).toEqual([]);
    const exact = (tradeQuery(found, presetPicks(found, "exact", OPTIONS), OPTIONS, gloves) as Query).query;
    expect(emptyFilters(exact)).toEqual([{ id: "pseudo.pseudo_number_of_empty_prefix_mods", value: { min: 1 }, disabled: false }]);
    // A Magic item is a crafting base: ticked, but not with Base only.
    const sword = parseItem(openSword)!;
    expect(emptyFilters(query(sword))).toEqual([{ id: "pseudo.pseudo_number_of_empty_suffix_mods", value: { min: 1 }, disabled: false }]);
    expect(emptyFilters(query(sword, OPTIONS, "base"))).toEqual([]);
  });

  it("ticks a rolled implicit with any base of its kind, not a fixed one", () => {
    // The sword's implicit is rolled: 25(20-25)% increased Area of Effect.
    const sword = parseItem(magicSword)!;
    const found = tradeRows(sword, data);
    const implicit = found.rows.find((r) => r.group === "implicit")!;
    expect(presetPicks(found, "similar", OPTIONS)[implicit.key].checked).toBe(true);
    // The same line without its range (a fixed implicit, like "Bejewelled"): unticked, but ticked in Exact.
    const fixed = parseItem(magicSword.replace("25(20-25)% increased Area of Effect (implicit)", "25% increased Area of Effect (implicit)"))!;
    const fixedFound = tradeRows(fixed, data);
    const fixedRow = fixedFound.rows.find((r) => r.group === "implicit")!;
    expect(presetPicks(fixedFound, "similar", OPTIONS)[fixedRow.key].checked).toBe(false);
    expect(presetPicks(fixedFound, "exact", OPTIONS)[fixedRow.key].checked).toBe(true);
    // Only one base: the implicit isn't ticked.
    expect(presetPicks(found, "similar", { ...OPTIONS, sameBase: true })[implicit.key].checked).toBe(false);
  });

  it("searches by total, from the tier's floor, by default", () => {
    expect([DEFAULT_TRADE_OPTIONS.totals, DEFAULT_TRADE_OPTIONS.tierFloor]).toEqual(["total", true]);
  });

  it("gives no open-slot row without the advanced copy (prefixes and suffixes unknown)", () => {
    const simple = openGloves.replace(/^\{.*\}\r?\n/gm, "");
    const item = parseItem(simple)!;
    expect(item.isAdvancedCopy).toBeFalsy();
    expect(tradeRows(item, data).rows.some((r) => r.group === "open")).toBe(false);
  });
});

describe("item level, tier floor, sockets, listing age", () => {
  const gloves = parseItem(rareGloves)!;
  const found = tradeRows(gloves, data);
  const q = (opts: TradeOptions, item = gloves) => (tradeQuery(tradeRows(item, data), presetPicks(tradeRows(item, data), "similar", opts), opts, item) as Query).query;

  it("searches a base among items of its item level or more", () => {
    expect(q({ ...OPTIONS, minItemLevel: 71 }).filters.type_filters.filters.ilvl).toEqual({ min: 71 });
    expect(q(OPTIONS).filters.type_filters.filters.ilvl).toBeUndefined();
    // Alt + T: a Magic item from maps (a crafting base) gets its item level at once, a Rare one doesn't.
    const sword = parseItem(magicSword.replace("Item Level: 38", "Item Level: 70"))!;
    expect((tradeSearch(sword, data, OPTIONS).query as Query).query.filters.type_filters.filters.ilvl).toEqual({ min: 70 });
    expect((tradeSearch(gloves, data, OPTIONS).query as Query).query.filters.type_filters.filters.ilvl).toBeUndefined();
  });

  it("searches from the bottom of the tier when asked, totals from their modifiers' floors", () => {
    const life = found.rows.find((r) => r.label.startsWith("+36(33-41) to maximum Life"))!;
    expect(life.floor).toBe(33);
    expect(found.rows.find((r) => r.key === "t-pseudo.pseudo_total_life")!.floor).toBe(33);
    const picks = presetPicks(found, "similar", { ...OPTIONS, totals: "both", tierFloor: true });
    expect(picks[life.key].min).toBe(33);
    expect(picks["t-pseudo.pseudo_total_life"].min).toBe(33);
    // Defences have no tier floor: searched as the percent says.
    expect(picks["d-ev"].min).toBe(361);
    // Exact stays exact.
    expect(presetPicks(found, "exact", { ...OPTIONS, tierFloor: true })[life.key].min).toBe(36);
  });

  it("gives the sockets as a row to tick", () => {
    // LazyPoe2's two socket filters (0.3.46); the augmentable ones are the rune sockets.
    const row = found.rows.find((r) => r.target.id === "rune_sockets")!;
    expect([row.value, row.target]).toEqual([1, { kind: "equipment", id: "rune_sockets" }]);
    expect(presetPicks(found, "similar", OPTIONS)[row.key].checked).toBe(false);
    const picks = { ...presetPicks(found, "similar", OPTIONS), [row.key]: { checked: true, min: 1 } };
    expect((tradeQuery(found, picks, OPTIONS, gloves) as Query).query.filters.equipment_filters.filters.rune_sockets).toEqual({ min: 1 });
    expect(parseItem(uniqueBody)!.sockets).toBe(2);
  });

  it("leaves out old listings when asked", () => {
    expect(q({ ...OPTIONS, listedWithin: "1week" }).filters.trade_filters).toEqual({ filters: { indexed: { option: "1week" } } });
    expect(q(OPTIONS).filters.trade_filters).toBeUndefined();
  });
});

describe("resistances", () => {
  /** The gloves with their fire resistance alone (no lightning rune). */
  const fireOnly = parseItem(rareGloves.replace("+18% to Lightning Resistance (rune)", "+30 to Evasion Rating (rune)"))!;
  const fireMod = (rows: TradeRow[]) => rows.find((r) => r.label.startsWith("+24(21-25)% to Fire Resistance"))!;

  it("searches as many elemental resistances as the item, each from its weakest one", () => {
    // The gloves: 18% Lightning (rune) and 24(21-25)% Fire (T5).
    const found = tradeRows(parseItem(rareGloves)!, data);
    const row = found.rows.find((r) => r.key === "t-pseudo.pseudo_total_elemental_resistance")!;
    expect(row).toMatchObject({ label: "Elemental Resistance × {n}, each", labelVars: { n: 2 }, value: 18, floor: 18 });
    const picks = presetPicks(found, "similar", OPTIONS);
    expect(picks[row.key]).toMatchObject({ checked: true, min: 16 }); // 90% of 18
    const { query } = tradeQuery(found, picks, OPTIONS, parseItem(rareGloves)!) as { query: { stats: { type: string; value?: { min: number }; filters: { id: string; value: { min?: number } }[] }[] } };
    const count = query.stats.find((g) => g.type === "count" && g.value?.min === 2)!;
    expect(count.filters.map((f) => f.id)).toEqual(["pseudo.pseudo_total_fire_resistance", "pseudo.pseudo_total_cold_resistance", "pseudo.pseudo_total_lightning_resistance"]);
    expect(count.filters.every((f) => f.value.min === 16)).toBe(true);
    // Not in the "and" group as a total.
    expect(JSON.stringify(query.stats[0])).not.toContain("elemental_resistance");
  });

  it("searches one element as total Elemental Resistance, or as itself when asked", () => {
    const any = tradeRows(fireOnly, data).rows;
    expect(any.find((r) => r.group === "total" && /resistance/.test(r.target.id))).toMatchObject({ target: { id: "pseudo.pseudo_total_elemental_resistance" }, value: 24 });
    const same = tradeRows(fireOnly, data, { resistances: "same" }).rows;
    expect(same.some((r) => r.target.id === "pseudo.pseudo_total_fire_resistance")).toBe(true);
    expect(same.some((r) => r.target.id === "pseudo.pseudo_total_elemental_resistance")).toBe(false);
  });

  it("leaves the element's modifier unticked with \"both\", so any element matches", () => {
    const opts = { ...OPTIONS, totals: "both" as const, tickTier: 5 };
    const any = tradeRows(fireOnly, data);
    const picks = presetPicks(any, "similar", opts);
    expect([picks["t-pseudo.pseudo_total_elemental_resistance"].checked, picks[fireMod(any.rows).key].checked]).toEqual([true, false]);
    const same = tradeRows(fireOnly, data, { resistances: "same" });
    const samePicks = presetPicks(same, "similar", { ...opts, resistances: "same" });
    expect([samePicks["t-pseudo.pseudo_total_fire_resistance"].checked, samePicks[fireMod(same.rows).key].checked]).toEqual([true, true]);
    // Other modifiers keep "both": the life modifier is ticked with its total.
    const life = any.rows.find((r) => r.label.startsWith("+36(33-41) to maximum Life"))!;
    expect([picks["t-pseudo.pseudo_total_life"].checked, picks[life.key].checked]).toEqual([true, true]);
  });
});

describe("some of the modifiers are enough", () => {
  const gloves = parseItem(rareGloves)!;
  const found = tradeRows(gloves, data);
  const rows = found.rows.filter((r) => canShareCount(r, { checked: true, min: 1 }));
  const keys = rows.map((r) => r.key);
  const picks = Object.fromEntries(rows.map((r, i) => [r.key, { checked: true, min: 10 + i }]));
  const stats = (atLeast?: TradeOptions["atLeast"]) => (tradeQuery(found, picks, { ...OPTIONS, atLeast }, gloves) as Query).query.stats as any[];

  it("asks for three in four first, then for half, two at the fewest", () => {
    const ticked = [1, 2, 3, 4, 5, 6, 7];
    const first = ticked.map((t) => atLeastOf(t));
    expect(first).toEqual([undefined, undefined, 2, 3, 4, 5, 6]);
    expect(ticked.map((t, i) => atLeastOf(t, first[i] ?? 1))).toEqual([undefined, undefined, undefined, 2, 3, 3, 4]);
    expect(atLeastOf(4, 2)).toBeUndefined();
  });
  it("moves those modifiers to one group with their minimums, and leaves the others required", () => {
    expect(rows.length).toBeGreaterThan(3);
    const all = stats()[0].filters;
    const some = stats({ n: 2, keys: keys.slice(1) });
    expect(some[0].type).toBe("and");
    expect(some[0].filters).toEqual(all.slice(0, 1));
    expect(some.slice(1)).toEqual([{ type: "count", value: { min: 2 }, filters: all.slice(1) }]);
    expect(all.map((f: any) => f.value.min)).toEqual(rows.map((_, i) => 10 + i));
  });
  it("never asks for more than are ticked", () => {
    expect(stats({ n: 2, keys: keys.slice(0, 1) })[1].value).toEqual({ min: 1 });
  });
});

describe("loosening order", () => {
  const row = (r: Partial<TradeRow>) => ({ key: "k", group: "prefix", label: "", target: { kind: "stat", id: "x" }, value: 1, ...r }) as TradeRow;

  it("drops an implicit first, then open slots, sockets and weapon speed, then the worst modifier", () => {
    const ranks = [
      row({ group: "implicit" }),
      row({ group: "open" }),
      row({ group: "socket" }),
      row({ group: "weapon", key: "w-aps" }),
      row({ group: "suffix", tier: 9 }),
      row({ group: "prefix", tier: 2 }),
    ].map(looseningRank);
    expect(ranks.every((r) => r !== undefined)).toBe(true);
    for (let i = 1; i < ranks.length; i++) expect(ranks[i]!).toBeGreaterThanOrEqual(ranks[i - 1]!);
    // T9 before T2.
    expect(ranks[4]!).toBeLessThan(ranks[5]!);
  });

  it("never drops a total, a defence, a DPS or a unique's line", () => {
    for (const r of [row({ group: "total" }), row({ group: "defence" }), row({ group: "weapon", key: "w-pdps" }), row({ group: "unique" })])
      expect(looseningRank(r)).toBeUndefined();
  });
});

describe("profiles", () => {
  const gloves = parseItem(rareGloves)!;
  const sword = parseItem(magicSword)!;
  const mapSword = parseItem(magicSword.replace("Item Level: 38", "Item Level: 70"))!;
  const search = (item: ReturnType<typeof parseItem>) => (tradeSearch(item!, data, OPTIONS).query as Query).query;

  it("picks by the item: Sell for Rare, Crafting base for Normal or Magic from item level 65, Levelling under it", () => {
    expect(profileFor(gloves)).toBe("sell");
    expect(profileFor(parseItem(uniqueBelt)!)).toBe("sell");
    expect(profileFor(sword)).toBe("level");
    expect(profileFor(parseItem(normalFlask)!)).toBe("level");
    expect(profileFor(mapSword)).toBe("craft");
    expect(profileFor(parseItem(magicCoin)!)).toBe("craft");
  });

  it("Sell: the options as they are", () => {
    expect(withProfile(OPTIONS, "sell")).toEqual(OPTIONS);
  });

  it("Crafting base: the same base and rarity, item level, no required level", () => {
    const q = search(mapSword);
    expect(q.type).toBe("Saw Blade");
    expect(q.filters.type_filters.filters.rarity.option).toBe("magic");
    expect(q.filters.type_filters.filters.ilvl).toEqual({ min: 70 });
    expect(q.filters.req_filters).toBeUndefined();
  });

  it("no item level for a jewel: its modifiers don't depend on it", () => {
    const jewel = parseItem(
      "Item Class: Jewels\nRarity: Magic\nRadiant Ruby of the Brute\n--------\nItem Level: 80\n--------\n+6 to Strength\n",
    )!;
    const found = tradeRows(jewel, data);
    expect(found.itemLevelMatters).toBe(false);
    expect(tradeRows(gloves, data).itemLevelMatters).toBe(true);
    expect(profileFor(jewel)).toBe("craft");
    expect(search(jewel).filters.type_filters.filters.ilvl).toBeUndefined();
  });

  it("a jewel is a crafting base at any item level; a one-tier modifier is searched from its value", () => {
    const jewel = parseItem(
      [
        "Item Class: Jewels",
        "Rarity: Magic",
        "Blasting Sapphire of Diminishing",
        "--------",
        "Item Level: 40",
        "--------",
        '{ Prefix Modifier "Blasting" (Tier: 1) }',
        "6(4-6)% increased Area of Effect",
        '{ Suffix Modifier "of Diminishing" (Tier: 1) }',
        "Debuffs on you expire 6(6-9)% faster",
        "",
      ].join("\n"),
    )!;
    expect(profileFor(jewel, false)).toBe("craft");
    const found = tradeRows(jewel, data);
    const aoe = found.rows.find((r) => r.label.includes("Area of Effect"))!;
    expect(aoe.floor).toBeUndefined();
    const picks = presetPicks(found, "similar", { ...DEFAULT_TRADE_OPTIONS, tierFloor: true });
    expect(picks[aoe.key].min).toBe(6);
    // Gear: many tiers, still from the tier's floor.
    expect(tradeRows(gloves, data).rows.some((r) => r.floor !== undefined && r.floor < r.value)).toBe(true);
  });

  it("Levelling: any base or rarity, needing the item's level (and 10) or less, no item level", () => {
    const q = search(sword);
    expect(q.type).toBeUndefined();
    expect(q.filters.type_filters.filters.rarity.option).toBe("nonunique");
    expect(q.filters.type_filters.filters.ilvl).toBeUndefined();
    expect(q.filters.req_filters.filters.lvl).toEqual({ max: 47 }); // level 37 + 10
    expect(q.stats[0].filters.some((f: { id: string }) => /_empty_/.test(f.id))).toBe(false);
  });

  it("gives the panel's filters at first", () => {
    // Level 61: up to 64, never into the endgame.
    expect(startFilters(gloves, withProfile(OPTIONS, "sell"))).toEqual({ minItemLevel: undefined, maxRequiredLevel: 64 });
    expect(startFilters(gloves, withProfile(OPTIONS, "craft"))).toEqual({ minItemLevel: 71, maxRequiredLevel: undefined });
    expect(startFilters(sword, withProfile(OPTIONS, "level"))).toEqual({ minItemLevel: undefined, maxRequiredLevel: 47 });
  });

  it("Sell: needing under level 65, only gear the same level can wear; endgame gear any", () => {
    const bow = parseItem(rareCrossbow)!;
    expect(bow.requiredLevel).toBe(75);
    expect(startFilters(bow, withProfile(OPTIONS, "sell")).maxRequiredLevel).toBeUndefined();
    expect(startFilters(bow, withProfile(OPTIONS, "level")).maxRequiredLevel).toBe(75);
    expect(startFilters(parseItem(rareGloves.replace("Level 61", "Level 65"))!, withProfile(OPTIONS, "sell")).maxRequiredLevel).toBeUndefined();
    expect(startFilters(sword, withProfile(OPTIONS, "sell")).maxRequiredLevel).toBe(47); // 37 + 10
  });
});

describe("Iron Rune data", () => {
  it("has the four Iron Runes from RePoE, weakest first", () => {
    expect(data.physicalRunes).toEqual([
      { name: "Lesser Iron Rune", increased: 14, defences: 14, level: 0 },
      { name: "Iron Rune", increased: 16, defences: 16, level: 15 },
      { name: "Greater Iron Rune", increased: 18, defences: 18, level: 30 },
      { name: "Perfect Iron Rune", increased: 20, defences: 20, level: 50 },
    ]);
  });
});

describe("rune slots", () => {
  const sword = rareLongsword.replace(/\r/g, "");

  it("offers Iron Runes for a weapon's empty sockets", () => {
    const found = tradeRows(parseItem(sword)!, data);
    expect(found.runes?.empty).toBe(2);
    expect(found.runes?.increasedNow).toBe(112);
    expect(found.runes?.options.map((r) => r.name)).toEqual(["Lesser Iron Rune", "Iron Rune", "Greater Iron Rune", "Perfect Iron Rune"]);
  });

  it("counts a filled socket, and its rune's increased physical damage", () => {
    const text = sword.replace("Item Level: 69\n", "Item Level: 69\n--------\n18% increased Physical Damage (rune)\n");
    const found = tradeRows(parseItem(text)!, data);
    expect(found.runes?.empty).toBe(1);
    expect(found.runes?.increasedNow).toBe(130);
  });

  it("counts two same Iron Runes shown on one line as two", () => {
    // 2 × Greater Iron (18%) or Iron + Perfect (16 + 20): one line of 36%, two runes.
    const full = sword.replace("Item Level: 69\n", "Item Level: 69\n--------\n36% increased Physical Damage (rune)\n");
    expect(tradeRows(parseItem(full)!, data).runes).toBeUndefined();
    const one = sword.replace("Item Level: 69\n", "Item Level: 69\n--------\n18% increased Physical Damage (rune)\n");
    expect(tradeRows(parseItem(one)!, data).runes).toMatchObject({ empty: 1, added: 0, increasedNow: 130 });
  });

  it("counts a reduced physical damage line as negative", () => {
    const text = sword.replace("Gain 24(19-28) Life per enemy killed", "Gain 24(19-28) Life per enemy killed\n{ Suffix Modifier \"of Test\" (Tier: 1) }\n10% reduced Physical Damage");
    expect(tradeRows(parseItem(text)!, data).runes?.increasedNow).toBe(102);
  });

  it("offers none on a Normal or Magic weapon: priced as a crafting base", () => {
    const magic = sword.replace("Rarity: Rare\nDragon Thirst\nRegalia Longsword", "Rarity: Magic\nTyrannical Regalia Longsword of Feasting");
    expect(parseItem(magic)!.rarity).toBe("Magic");
    expect(tradeRows(parseItem(magic)!, data).runes).toBeUndefined();
  });

  it("offers none from a simple copy or an unidentified weapon: their increased damage is unknown", () => {
    const simple = sword.split("\n").filter((l) => !l.startsWith("{")).join("\n");
    expect(tradeRows(parseItem(simple)!, data).runes).toBeUndefined();
    const unidentified = sword.slice(0, sword.indexOf("--------\n{ Implicit")) + "--------\nUnidentified";
    expect(parseItem(unidentified)!.unidentified).toBe(true);
    expect(tradeRows(parseItem(unidentified)!, data).runes).toBeUndefined();
  });

  it("adds the sockets an Artificer's Orb can give: two on a two-handed weapon, one on a one-handed one", () => {
    const noSockets = sword.replace("Sockets: S S\n--------\n", "");
    expect(tradeRows(parseItem(noSockets)!, data).runes).toMatchObject({ empty: 0, added: 2 });
    expect(tradeRows(parseItem(sword.replace("Sockets: S S", "Sockets: S"))!, data).runes).toMatchObject({ empty: 1, added: 1 });
    expect(tradeRows(parseItem(sword)!, data).runes).toMatchObject({ empty: 2, added: 0 });
    const oneHanded = noSockets.replace("Item Class: Two Hand Swords", "Item Class: One Hand Swords").replace("Regalia Longsword", "Falchion");
    expect(tradeRows(parseItem(oneHanded)!, data).runes).toMatchObject({ empty: 0, added: 1 });
  });

  it("offers none on a corrupted weapon, a full one, armour, or without rune data", () => {
    expect(tradeRows(parseItem(sword.trimEnd() + "\n--------\nCorrupted")!, data).runes).toBeUndefined();
    const full = sword.replace("Item Level: 69\n", "Item Level: 69\n--------\n+10 to Strength (rune)\n+10 to Dexterity (rune)\n");
    expect(tradeRows(parseItem(full)!, data).runes).toBeUndefined();
    expect(tradeRows(parseItem(rareGloves)!, data).runes).toBeUndefined();
    expect(tradeRows(parseItem(sword)!, { ...data, physicalRunes: undefined }).runes).toBeUndefined();
  });
});

describe("withRunes", () => {
  const item = parseItem(rareLongsword.replace(/\r/g, ""))!;
  const found = tradeRows(item, data);
  const greater = found.runes!.options.find((r) => r.name === "Greater Iron Rune")!;
  const withGreater = withRunes(found, item, { rune: greater, count: 2 });

  it("raises the physical DPS, the item's own value as now", () => {
    const pdps = withGreater.rows.find((r) => r.key === "w-pdps")!;
    expect(pdps.value).toBeCloseTo(340.42, 1);
    expect(pdps.now).toBeCloseTo(242.5);
    expect(pdps.runes).toBe("2× Greater Iron Rune");
    expect(pdps.note).toBe("Q20");
  });

  it("raises the total DPS by the physical part only", () => {
    const bow = parseItem(rareCrossbow)!;
    const bowFound = tradeRows(bow, data);
    const rune = bowFound.runes!.options.find((r) => r.name === "Greater Iron Rune")!;
    const dps = withRunes(bowFound, bow, { rune, count: 2 }).rows.find((r) => r.key === "w-dps")!;
    // 109.275 × 1.36 at 20% quality, and the elemental 44.95 as it is.
    expect(dps.value).toBeCloseTo(109.275 * 1.36 * 1.2 + 44.95, 1);
    expect(dps.now).toBeCloseTo(154.225);
  });

  it("names the Artificer's Orbs a weapon without sockets needs", () => {
    const bare = parseItem(rareLongsword.replace(/\r/g, "").replace("Sockets: S S\n--------\n", ""))!;
    const bareFound = tradeRows(bare, data);
    const pdps = withRunes(bareFound, bare, { rune: greater, count: 2 }).rows.find((r) => r.key === "w-pdps")!;
    expect(pdps.runes).toBe("2× Greater Iron Rune + 2× Artificer's Orb");
    expect(pdps.value).toBeCloseTo(340.42, 1);
  });

  it("leaves the rows as they are without a choice", () => {
    expect(withRunes(found, item, undefined)).toBe(found);
  });

  it("searches the DPS counting the runes", () => {
    const picks = presetPicks(withGreater, "exact", OPTIONS);
    expect(picks["w-pdps"].min).toBe(340);
    expect(JSON.stringify(tradeQuery(withGreater, picks, OPTIONS, item))).toContain('"pdps":{"min":340}');
  });
});

describe("armour rune slots", () => {
  const helmet = rareHelmetEs.replace(/\r/g, "");

  it("offers Iron Runes for an armour piece's sockets, with its own increased defences", () => {
    const found = tradeRows(parseItem(helmet)!, data);
    // No socket yet: a helmet can have one (an Artificer's Orb).
    expect(found.runes).toMatchObject({ kind: "armour", empty: 0, added: 1 });
    expect(found.runes?.options.map((r) => r.name)).toEqual(["Lesser Iron Rune", "Iron Rune", "Greater Iron Rune", "Perfect Iron Rune"]);
    expect(found.runes?.defences).toEqual([{ key: "d-es", value: (279 * 120) / 100, now: 279, increasedNow: 87 }]);
  });

  it("counts hybrid and reduced defence lines, not other energy shield lines", () => {
    const text = helmet.replace(
      "+135(125-149) to maximum Mana",
      "+135(125-149) to maximum Mana\n{ Prefix Modifier \"Test\" (Tier: 1) }\n20% increased Armour and Energy Shield\n{ Suffix Modifier \"of Test\" (Tier: 1) }\n30% increased Energy Shield Recharge Rate\n5% reduced Energy Shield",
    );
    expect(tradeRows(parseItem(text)!, data).runes?.defences?.[0].increasedNow).toBe(102);
  });

  it("counts a socketed Iron Rune: a full helmet has none to try", () => {
    const full = helmet
      .replace("Item Level: 76\n", "Sockets: S \n--------\nItem Level: 76\n--------\n20% increased Armour, Evasion and Energy Shield (rune)\n");
    expect(tradeRows(parseItem(full)!, data).runes).toBeUndefined();
  });

  it("two sockets on body armour", () => {
    const body = helmet.replace("Item Class: Helmets", "Item Class: Body Armours").replace("Kamasan Tiara", "Conjurer Mantle");
    expect(tradeRows(parseItem(body)!, data).runes).toMatchObject({ kind: "armour", empty: 0, added: 2 });
  });

  it("offers none on corrupted or Magic armour", () => {
    expect(tradeRows(parseItem(helmet.trimEnd() + "\n--------\nCorrupted")!, data).runes).toBeUndefined();
    const magic = helmet.replace("Rarity: Rare\nBlight Dome\nKamasan Tiara", "Rarity: Magic\nKamasan Tiara");
    expect(tradeRows(parseItem(magic)!, data).runes).toBeUndefined();
  });

  it("raises the energy shield with the runes picked, the item's own value as now", () => {
    const item = parseItem(helmet)!;
    const found = tradeRows(item, data);
    const perfect = found.runes!.options.find((r) => r.name === "Perfect Iron Rune")!;
    const es = withRunes(found, item, { rune: perfect, count: 1 }).rows.find((r) => r.key === "d-es")!;
    // 279 at 20% quality, its 87% increased becoming 107%.
    expect(es.value).toBe(Math.round(((279 * 120) / 100) * (207 / 187)));
    expect(es.now).toBe(279);
    expect(es.runes).toBe("1× Perfect Iron Rune + 1× Artificer's Orb");
    expect(es.note).toBe("Q20");
  });
});

describe("Levelling switch", () => {
  const sword = parseItem(rareLongsword.replace(/\r/g, ""))!; // requires level 58
  const off = { ...OPTIONS, levelFilter: "never" as const };

  it("puts no level limit on any item when off, levelling profile included", () => {
    expect(startFilters(sword, withProfile(OPTIONS, "sell")).maxRequiredLevel).toBe(64);
    expect(startFilters(sword, withProfile(off, "sell")).maxRequiredLevel).toBeUndefined();
    expect(startFilters(sword, withProfile(off, "level")).maxRequiredLevel).toBeUndefined();
  });

  it("leaves the profiles as they are when on", () => {
    expect(withProfile(OPTIONS, "level").levelFilter).toBe("always");
    expect(withProfile(OPTIONS, "sell")).toEqual(OPTIONS);
  });
});

describe("inputStep", () => {
  const row = (group: TradeRow["group"], value: number, range?: [number, number]): TradeRow =>
    ({ key: "x", group, label: "", target: { kind: "equipment", id: "x" }, value, ...(range ? { range } : {}) }) as TradeRow;

  it("steps open slots, sockets and whole-number rolls by 1", () => {
    expect(inputStep(row("open", 1))).toBe(1);
    expect(inputStep(row("socket", 2))).toBe(1);
    expect(inputStep(row("suffix", 3, [1, 3]))).toBe(1);
    expect(inputStep(row("prefix", 3))).toBe(1);
  });

  it("keeps 0.1 under 10 for decimal rolls and measured values, 1 from 10", () => {
    expect(inputStep(row("suffix", 5.49, [5, 5.9]))).toBe(0.1);
    expect(inputStep(row("weapon", 1.25))).toBe(0.1);
    expect(inputStep(row("weapon", 5))).toBe(0.1);
    expect(inputStep(row("weapon", 313.1))).toBe(1);
  });
});

describe("DPS rows", () => {
  it("shows no Total DPS on a weapon with physical damage only: the physical DPS stands for it", () => {
    const rows = tradeRows(parseItem(rareLongsword.replace(/\r/g, ""))!, data).rows;
    expect(rows.some((r) => r.key === "w-dps")).toBe(false);
    const pdps = rows.find((r) => r.key === "w-pdps")!;
    expect(pdps.alsoTotal).toBe(true);
    expect(alwaysTicked(pdps, ["dps"])).toBe(true);
  });

  it("breaks the Total DPS down by element", () => {
    const rows = tradeRows(parseItem(rareCrossbow)!, data).rows;
    const total = rows.find((r) => r.key === "w-dps")!;
    // Fire 9-9 and lightning 2-38 at 1.55 attacks per second.
    expect(total.detail).toEqual([
      { label: "fire", value: 13.95 },
      { label: "lightning", value: 31 },
    ]);
    expect(rows.find((r) => r.key === "w-pdps")!.alsoTotal).toBeUndefined();
    expect(alwaysTicked(rows.find((r) => r.key === "w-pdps")!, ["dps"])).toBe(false);
  });
});

describe("rarity filter", () => {
  const item = parseItem(uniqueBelt)!;
  const rare = { ...item, rarity: "Rare" as const, name: "" };
  const found = tradeRows(rare, modData as unknown as ModData);
  const rarityOf = (rarity?: TradeOptions["rarity"]) =>
    (tradeQuery(found, {}, { ...DEFAULT_TRADE_OPTIONS, rarity }, rare) as { query: { filters: { type_filters: { filters: { rarity: { option: string } } } } } }).query.filters
      .type_filters.filters.rarity.option;
  it("searches the rarity picked, or every rarity but unique", () => {
    expect(rarityOf("magic")).toBe("magic");
    expect(rarityOf("any")).toBe("nonunique");
    expect(rarityOf(undefined)).toBe("nonunique");
  });
  const option = (q: object) => (q as { query: { filters: { type_filters: { filters: { rarity: { option: string } } } } } }).query.filters.type_filters.filters.rarity.option;
  it("starts with a Normal or Magic item's own rarity (LazyTrader 2: the rule of LazyPoe2's default)", () => {
    const start = (rarity: "Normal" | "Magic" | "Rare") => option(tradeSearch({ ...rare, rarity }, modData as unknown as ModData).query);
    expect([start("Normal"), start("Magic"), start("Rare")]).toEqual(["normal", "magic", "nonunique"]);
    // A unique stays searched as one, and the rarity picked by the user comes first.
    expect(option(tradeSearch(item, modData as unknown as ModData).query)).toBe("unique");
    expect(option(tradeSearch({ ...rare, rarity: "Normal" }, modData as unknown as ModData, { rarity: "any" }).query)).toBe("nonunique");
  });
  it("filters each kind of item that comes in several rarities, and no other", () => {
    const kinds = ["Body Armours", "Boots", "Two Hand Maces", "Crossbows", "Foci", "Talismans", "Quivers", "Amulets", "Rings", "Belts", "Jewels", "Mana Flasks", "Charms", "Waystones", "Tablet", "Relics"];
    for (const itemClass of kinds) {
      expect(startRarity({ ...rare, itemClass, rarity: "Normal" }), itemClass).toBe("normal");
      expect(startRarity({ ...rare, itemClass, rarity: "Magic" }), itemClass).toBe("magic");
    }
    for (const itemClass of ["Stackable Currency", "Skill Gems", "Support Gems", "Coins", "Trial Coins", "Inscribed Ultimatum", "Pinnacle Keys", "Map Fragments", "Augment", "Omen"])
      expect(startRarity({ ...rare, itemClass, rarity: "Normal" }), itemClass).toBe("any");
  });
});

describe("minimum item level", () => {
  const item = parseItem(`Item Class: Two Hand Swords
Rarity: Normal
Greatsword
--------
Requires: Level 73, 171 Str, 62 Dex
--------
Item Level: 81
--------
25% increased Melee Strike Range with this weapon`)!;
  // The query builder itself (LazyTrader 2: tradeSearch adds the profile's own item level at first).
  const query = (options: Partial<TradeOptions>) => {
    const opts = { ...DEFAULT_TRADE_OPTIONS, ...options };
    const found = tradeRows(item, data);
    return (tradeQuery(found, presetPicks(found, "similar", opts), opts, item) as Query).query;
  };
  it("keeps equip requirements independent and excludes ilvl 79 by its lower bound", () => {
    const q = query({ minItemLevel: item.itemLevel });
    expect(q.filters.type_filters.filters.ilvl).toEqual({ min: 81 });
    expect(79 >= q.filters.type_filters.filters.ilvl.min).toBe(false);
    expect(q.filters.req_filters).toBeUndefined();
    expect(query({ minItemLevel: 81, maxRequiredLevel: 73 }).filters.req_filters.filters.lvl).toEqual({ max: 73 });
    expect(query({ maxRequiredLevel: 73 }).filters.type_filters.filters.ilvl).toBeUndefined();
    expect(JSON.parse(new URL(tradeUrl({ query: q }, "Standard")).searchParams.get("q")!).query).toEqual(q);
  });
  it("omits disabled and invalid minimum levels", () => {
    for (const minItemLevel of [undefined, NaN, 0, -1, 1.5, 101, Infinity]) {
      expect(query({ minItemLevel }).filters.type_filters.filters.ilvl).toBeUndefined();
    }
  });
});
