// Two windows changing the build profiles (issue 18): each sends only what it changed, by profile.
// The same cases are applied by settings.rs, on the list as it is then.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import cases from "./profile-edits.json";
import type { MapCheck, MapProfile, Settings } from "./settings";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
import { editMapCheck, mapCheckChanges, newProfileId, saveProfileRules } from "./profiles";

const check = (c: { active: number; profiles: object[] }): MapCheck => ({
  enabled: true, active: c.active,
  profiles: c.profiles.map((p) => ({ brick: [], danger: [], wanted: [], items: { mode: "global", rules: [] }, ...p }) as unknown as MapProfile),
});

describe("what a window sends", () => {
  it.each(cases.map((c) => [c.name, c] as const))("%s", (_, c) => {
    const changes = JSON.parse(JSON.stringify(mapCheckChanges(check(c.before), check(c.after))));
    // An added profile is sent whole.
    for (const p of changes.profileEdits.add ?? []) for (const k of ["brick", "wanted", "items"]) delete p[k];
    expect(changes).toEqual({ profileEdits: c.edits });
  });
  it("never the list itself, and nothing when nothing changed", () => {
    const now = check(cases[0]!.before);
    expect(mapCheckChanges(now, { ...now })).toEqual({});
    expect(mapCheckChanges(now, { ...now, enabled: false })).toEqual({ enabled: false });
  });
  it("only the stat, the switch or the colour changed of a waystone's stats", () => {
    const now = { ...check(cases[0]!.before), stats: { enabled: true, colors: { best: "#112233" } } } as MapCheck;
    const first = (stats: MapProfile["stats"]) => ({ ...now, profiles: now.profiles.map((p, i) => (i ? p : { ...p, stats })) });
    const [before, id] = [first({ packSize: { good: 5 }, revives: { brick: { to: 0 } } }), now.profiles[0]!.id];
    expect(mapCheckChanges(before, first({ packSize: { good: 5 }, dropChance: { best: 60 } }))).toEqual({ profileEdits: { edit: [{ id, stats: { dropChance: { best: 60 }, revives: null } }] } });
    expect(mapCheckChanges(before, { ...before, stats: { enabled: false, colors: {} } })).toEqual({ stats: { enabled: false, colors: { best: null } } });
  });
  it("gives a new profile a number none has", () => {
    const now = check(cases[0]!.before);
    expect(newProfileId(now)).toBeGreaterThan(2);
    const far = { ...now, profiles: [{ ...now.profiles[0]!, id: 9e15 }] };
    expect(newProfileId(far)).toBe(9e15 + 1);
  });
});

describe("saving", () => {
  const start = () => ref({ mapCheck: check(cases[0]!.before) } as unknown as Settings);
  const sent = () => invoke.mock.calls.filter(([c]) => c === "save_settings").map(([, a]) => a.changes.mapCheck.profileEdits);
  beforeEach(() => { invoke.mockReset(); invoke.mockResolvedValue({}); });

  it("two quick changes are sent one after the other, each on its own", async () => {
    const settings = start();
    const rule = (type: string) => ({ type, itemClass: "", good: [] as [] });
    const first = saveProfileRules(settings, { mode: "global", rules: [rule("life")] });
    const second = saveProfileRules(settings, { mode: "global", rules: [] });
    await Promise.all([first, second]);
    expect(sent()).toEqual([{ edit: [{ id: 1, rules: [rule("life")] }] }, { edit: [{ id: 1, removeRules: [["life", ""]] }] }]);
  });
  it("a change that couldn't be saved isn't shown as saved", async () => {
    const settings = start();
    const real = { mapCheck: check(cases[0]!.stored) };
    invoke.mockImplementation(async (c) => { if (c === "save_settings") throw new Error("disk full"); return real; });
    await expect(editMapCheck(settings, check(cases[0]!.after))).rejects.toThrow("disk full");
    expect(settings.value).toEqual(real);
  });
});
