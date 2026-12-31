// The Expedition list, the user's changes to it, and the rumours read on screen.
import { describe, expect, it } from "vitest";
import { applyChanges } from "../settings";
import { bestRumours, entryChange, EXPEDITION, expeditionEntries, handwriting, isChanged, newEntry, readRumour, removeEntry, resetEntry, restoreEntry, RUMOUR_SCORE, type ExpeditionChange, type ExpeditionEdits } from "./expedition";
import { similarity } from "./screen-read";

const of = (kind: string) => EXPEDITION.filter((e) => e.kind === kind);
const apply = (edits: ExpeditionEdits, change: ExpeditionChange) => applyChanges(edits, change);
const entry = (edits: ExpeditionEdits, id: string) => expeditionEntries(edits).find((e) => e.id === id);
const STAR = "rumour:stardrinker";

describe("the list", () => {
  it("has every line of the guide, each with a tier and its texts", () => {
    expect([of("rumour").length, of("rune").length, of("saga").length]).toEqual([20, 33, 4]);
    expect(new Set(EXPEDITION.map((e) => e.id)).size).toBe(57);
    for (const e of EXPEDITION) {
      expect(e.id).toMatch(/^(rumour|rune|saga):[a-z-]+$/);
      expect(e.text.length, e.name).toBeGreaterThan(5);
      if (e.kind !== "saga") expect(e.detail, e.name).not.toBe("");
    }
  });
  it("keeps the two zones the guide swaps as the game has them, each with its tier", () => {
    const zone = (id: string) => [entry({}, id)!.detail, entry({}, id)!.tier];
    expect(zone("rumour:somethin-fishy")).toEqual(["Barren Atoll", "A"]);
    expect(zone("rumour:bleak-and-awful")).toEqual(["Bleached Shoals", "B"]);
  });
});

describe("the user's changes", () => {
  it("keeps only what differs, and nothing once put back by hand", () => {
    const original = entry({}, STAR)!;
    let edits = apply({}, entryChange({}, STAR, { ...original, tier: "S" }));
    expect(edits).toEqual({ [STAR]: { tier: "S" } });
    edits = apply(edits, entryChange(edits, STAR, { text: " Mine " }));
    expect(entry(edits, STAR)).toEqual({ ...original, tier: "S", text: "Mine" });
    edits = apply(edits, entryChange(edits, STAR, { tier: original.tier }));
    expect(edits).toEqual({ [STAR]: { text: "Mine" } });
    edits = apply(edits, entryChange(edits, STAR, { text: original.text }));
    expect(edits).toEqual({});
    expect(entryChange(edits, STAR, original)).toEqual({});
  });
  it("lets a description be empty, never a name", () => {
    const edits = apply({}, entryChange({}, STAR, { name: "  ", text: "" }));
    expect(entry(edits, STAR)).toMatchObject({ name: "Stardrinker...", text: "" });
  });
  it("deletes, brings back with its changes, and resets", () => {
    let edits = apply({}, entryChange({}, STAR, { tier: "F" }));
    edits = apply(edits, removeEntry(STAR));
    expect(entry(edits, STAR)).toBeUndefined();
    expect(expeditionEntries(edits)).toHaveLength(56);
    const back = apply(edits, restoreEntry(edits, STAR));
    expect(entry(back, STAR)!.tier).toBe("F");
    expect(isChanged(back, STAR)).toBe(true);
    expect(apply(back, resetEntry(STAR))).toEqual({});
    const plain = apply({}, removeEntry(STAR));
    expect(apply(plain, restoreEntry(plain, STAR))).toEqual({});
  });
  it("adds entries of the user's own, each under its number, and deletes them for good", () => {
    const fields = { name: "Mine...", detail: "Isle", tier: "A" as const, text: "Good" };
    let edits = apply({}, newEntry({}, "rumour", fields, 5));
    edits = apply(edits, newEntry(edits, "rune", { ...fields, name: "Rune" }, 5));
    expect(Object.keys(edits)).toEqual(["own-5", "own-6"]);
    expect(entry(edits, "own-5")).toEqual({ id: "own-5", kind: "rumour", ...fields });
    expect(apply(edits, removeEntry("own-5"))).toEqual({ "own-6": edits["own-6"] });
  });
  it("survives a list where the entry changed or is gone, and an unreadable tier", () => {
    expect(entry({ [STAR]: { tier: "Z", text: "x" } }, STAR)).toMatchObject({ tier: "D", text: "x" });
    expect(expeditionEntries({ "rumour:gone": { tier: "S" } })).toHaveLength(57);
  });
});

describe("a rumour read on screen", () => {
  const name = (...reads: string[]) => readRumour(reads, EXPEDITION).entry?.name;
  it("is known from its name in English, French and Spanish", () => {
    for (const e of of("rumour")) expect(name(e.name)).toBe(e.name);
    expect(name("Le Buveur d'étoiles…")).toBe("Stardrinker...");
    expect(name("Devorador de estrellas...")).toBe("Stardrinker...");
  });
  it("is known through the slips of Windows' text recognition", () => {
    expect(name("The last to fall...")).toBe("The last to fall...");
    expect(name("Fatlew stars...")).toBe("Fallen stars...");
    expect(name("All", "All that 411tters...")).toBe("All that glitters...");
  });
  it("isn't guessed when it could be two, or none", () => {
    for (const text of ["", "All", "The", "CONSUMES:", "Vorana's Logbook", "Uncharted Waters", "Aldur's Saga", "Exceptional Rune"]) expect(name(text), text).toBeUndefined();
    expect(readRumour(["Qxz", "Qxz rrr"], EXPEDITION)).toEqual({ text: "Qxz rrr" });
    // The same name twice: neither.
    const twice = expeditionEntries({ "own-1": { kind: "rumour", name: "Stardrinker..." } });
    expect(readRumour(["Stardrinker..."], twice).entry).toBeUndefined();
  });
  it("has no other rumour close enough to be taken for it", () => {
    const names = of("rumour").map((e) => handwriting(e.name));
    for (const a of names) for (const b of names) if (a !== b) expect(similarity(a, b)).toBeLessThan(RUMOUR_SCORE - 0.2);
  });
  it("follows the user's list: renamed, deleted, added; never a rune or a Saga", () => {
    const list = expeditionEntries({ [STAR]: { name: "Moonlit bay..." }, "rumour:endless-cliffs": { removed: true }, "own-1": { kind: "rumour", name: "Purple jungle..." } });
    expect(readRumour(["Moonlit bay..."], list).entry?.id).toBe(STAR);
    expect(readRumour(["Stardrinker..."], list).entry).toBeUndefined();
    expect(readRumour(["Endless cliffs..."], list).entry).toBeUndefined();
    expect(readRumour(["Purple jungle..."], list).entry?.id).toBe("own-1");
    for (const e of EXPEDITION.filter((e) => e.kind !== "rumour")) expect(readRumour([e.name], EXPEDITION).entry, e.name).toBeUndefined();
  });
  it("shows the best only when there is a choice", () => {
    const read = (...names: string[]) => names.map((n) => readRumour([n], EXPEDITION));
    expect([...bestRumours(read("Stardrinker...", "Qxz", "Endless cliffs..."))]).toEqual([2]);
    expect([...bestRumours(read("Stardrinker...", "Stardrinker..."))]).toEqual([]);
    expect([...bestRumours(read("Stardrinker...", "Qxz"))]).toEqual([]);
    expect([...bestRumours([])]).toEqual([]);
  });
});
