/**
 * Expedition: the island rumours of the Atlas' "Uncharted Waters", the runes of the Remnants and the Sagas,
 * each with a tier and a short description. The user can change, add or delete any of them: only what differs
 * from this list is saved (settings.expedition), so a newer list never undoes a change.
 *
 * Tiers: ConquestCapped's list (EXPEDITION_SOURCE), descriptions in our own words. Names and zones: the game's
 * files (1.0.1.2.2, table EndgameMaps). There, "Somethin' fishy..." is Barren Atoll and "Bleak and awful..."
 * Bleached Shoals, whose files hold the clam chests; the guide has these two the other way round. Its tiers
 * rate the zones, so each stays with its zone.
 */
import { similarity } from "./screen-read";

export const EXPEDITION_SOURCE = "https://conquestcapped.com/guides/path-of-exile-2/expedition-tier-list/";

export const EXPEDITION_TIERS = ["S", "A", "B", "C", "D", "F"] as const;
export type ExpeditionTier = (typeof EXPEDITION_TIERS)[number];
export type ExpeditionKind = "rumour" | "rune" | "saga";

export interface ExpeditionEntry {
  id: string;
  kind: ExpeditionKind;
  /** As the game writes it: a rumour is recognised on screen by it. */
  name: string;
  /** The zone of a rumour, the effect of a rune. */
  detail: string;
  tier: ExpeditionTier;
  text: string;
}
/** What the user changed in an entry, or a whole one of their own (settings.rs, ExpeditionEdit). */
export interface ExpeditionEdit {
  kind?: string;
  name?: string;
  detail?: string;
  tier?: string;
  text?: string;
  removed?: boolean;
}
export type ExpeditionEdits = Record<string, ExpeditionEdit>;
/** The fields the user edits. */
export type ExpeditionFields = Pick<ExpeditionEntry, "name" | "detail" | "tier" | "text">;

/** Tier, name, French and Spanish names (the game's own), zone, description. */
const RUMOURS: [ExpeditionTier, string, string, string, string, string][] = [
  ["S", "Fallen stars...", "Des astres déchus…", "Estrellas caídas...", "Moor of Fallen Skies", "Grand Expedition with improved Remnants, one of them with 10 runes. The top pick for Remnants."],
  ["S", "Unknown ruins...", "Des ruines inconnues…", "Ruinas desconocidas...", "Exhumed Ruins", "Blow up the three leylines to wake a Precursor Tower: it reveals another region for free."],
  ["S", "Origin of the fall...", "L'Origine de la Chute", "Origen de la caída...", "Obscure Island", "Olroth. Drops the Shattered Triskelion, needed to reach the Aberration."],
  ["A", "End of the circle...", "La boucle prend fin…", "El final del círculo...", "Sprawling Jungle", "Boss: Medved, the Fallen Seer. Good to farm."],
  ["A", "Endless cliffs...", "Des falaises sans fin…", "Acantilados interminables...", "Craggy Peninsula", "Higher item rarity and more Rogue Exiles."],
  ["A", "Sulphite!", "Du sulfite !", "¡Sulfito!", "Scorched Cay", "Higher item rarity. A hidden boss can be freed to eat the sulphite."],
  ["A", "Somethin' fishy...", "Il y a anguille sous roche…", "Aquí hay algo sospechoso...", "Barren Atoll", "Extra Strongboxes: some buried, some in a Smuggler's Den."],
  ["A", "Reflective waters...", "Des eaux miroitantes…", "Aguas reflectoras...", "The Fractured Lake", "Unique map that ends with a special ring base."],
  ["A", "A good fellow...", "Un bon gars…", "Un buen tipo...", "Moment of Zen", "The Nameless Seer gives you a random unique item."],
  ["A", "Crazed Chieftain...", "Chef tribal dément…", "Jefe de guerra enloquecido...", "The Jade Isles", "Map boss that can drop the Lineage support Rakiata's Flow. Dying can fail the map."],
  ["B", "Cold as ice...", "Un froid de mort…", "Frío como el hielo...", "Frigid Bluffs", "Vaal relics add old Expedition buffs and rewards, with bosses frozen in the ice. For strong builds."],
  ["B", "Bleak and awful...", "Morne et effroyable…", "Sombrío y horrible...", "Bleached Shoals", "Clam chests with Pearlescent Amulets (elemental resistances). Worth it while they sell."],
  ["B", "Warm but risky...", "Chaud, mais risqué…", "Cálido pero peligroso...", "Grazed Prairie", "A bit of everything: Azmeri wisps, experience, Beyond and hoards."],
  ["B", "It's dry at least...", "Au moins, c'est sec…", "Al menos está seco...", "Sloughed Gully", "Several Woodman's Lockers, guarded by tougher monsters."],
  ["B", "Nothin' to drink...", "Plus une goutte à boire…", "Nada para beber...", "Stagnant Basin", "Oil derricks that make big explosions. Decent, nothing more."],
  ["B", "All that glitters...", "Tout ce qui brille…", "Todo lo que reluce...", "Castaway", "Unique map full of gold. Take it when you are short of gold."],
  ["C", "The last to fall...", "La dernière à succomber…", "La última en caer...", "Mournful Cliffside", "Boss: Vorana. Do it for the quest, then only if her drops sell."],
  ["C", "Wild roaming free...", "La sauvagerie à l'état pur…", "Salvajes campando a sus anchas...", "Lush Isle", "Experience, Coalesced Corruption and totems. For levelling, not for profit."],
  ["C", "Almost paradise.", "Un coin de paradis.", "Casi un paraíso.", "Untainted Paradise", "Lots of experience, but monsters drop no items."],
  ["D", "Stardrinker...", "Le Buveur d'étoiles…", "Devorador de estrellas...", "Secluded Temple", "Boss: Uhtred. The Drained Mana Rune is a rare drop: seldom worth a Logbook."],
];

/** The guide's 28 lines, those that hold several runes split: 33 runes. Tier, name, effect, description. */
const RUNES: [ExpeditionTier, string, string, string][] = [
  ["S", "Opulent", "Rare rune, the one farmers want most", "The best one to pass along: take it first when it has the gold border."],
  ["S", "Power", "Strengthens the Remnant's other runic modifiers", "More danger and more reward from every other rune. The pick when there is no Opulent."],
  ["A", "Death", "Dead monsters can merge into stronger ones", "Stronger monsters drop more."],
  ["A", "Bond", "Dying rare monsters can pass on a modifier", "Harder rare monsters, better drops."],
  ["A", "Oath", "A monster calls allies and gains Runic Ward", "More monsters in each wave."],
  ["A", "Soul", "Union of Souls", "The fourth loot rune to pass along, after Death, Bond and Oath."],
  ["B", "Time", "A dead monster can return with a higher rarity", "Good to pass along, but behind the loot runes."],
  ["B", "Wisdom", "More experience", "For levelling only."],
  ["C", "Rebirth", "Monsters can come back to life", "More kills, but slower."],
  ["C", "Life", "Monsters share their life", "Harmless, except for builds that hit one target."],
  ["C", "Ward", "Monsters have Runic Ward", "Tougher packs, nothing more."],
  ["C", "Fire", "Extra fire damage", "Fine with capped fire resistance."],
  ["C", "Cold", "Extra cold damage", "Fine with capped cold resistance."],
  ["C", "Lightning", "Extra lightning damage", "Fine with capped lightning resistance."],
  ["C", "Earth", "Spires come out of the ground", "Fine at range, if you keep moving."],
  ["C", "Moon", "Moon beams on the ground", "Fine at range, if you keep moving."],
  ["C", "Sky", "Tornadoes", "Fine at range, if you keep moving."],
  ["C", "Tidal", "Tidal waves", "Fine at range, if you keep moving."],
  ["D", "Stone", "Armour, higher Stun Threshold, Earthly Prison", "Bad for physical hits."],
  ["D", "Arcane", "More Energy Shield, stunning nova when it breaks", "Bad if you are easily stunned."],
  ["D", "Momentum", "Faster, can't be slowed below base speed", "Bad for freeze and slows."],
  ["D", "Rage", "Monsters enrage now and then", "Bad with weak defences."],
  ["D", "Protective", "Verisium Proximity Shields", "Bad at range: only hits from inside the shield count."],
  ["D", "Adaptive", "Monsters adapt to the damage they take", "Bad for a single damage type."],
  ["D", "Vision", "Reflects Curses, can reflect Shock and Chill", "Bad for curses and elemental ailments."],
  ["D", "Tempest", "Immune to Shock and Chill, and can inflict both", "Bad for Shock or Chill builds."],
  ["D", "Prismatic", "Elemental resistances; any damage can Shock and Chill", "Bad for elemental damage."],
  ["D", "Bloodletting", "Life Leech, can't be leeched, Corrupted Blood on hit", "Bad for leech builds."],
  ["F", "Cyclonic", "Hits inflict Exposure, Armour Break and Wither", "Each hit wears your defences down. Deadly with low resistances."],
  ["F", "Volcanic", "Extra fire damage, Ignite, burning trails", "The ground burns under the packs: deadly in melee."],
  ["F", "Electrocuting", "Extra lightning damage that Electrocutes, shocking trails", "Can lock you in place in the middle of a wave."],
  ["F", "Toxic", "Poison on hit, toxic volatiles on death", "Deadly in melee or with low Chaos Resistance."],
  ["F", "Celestial", "Fire, cold or lightning explosion on death", "Every kill explodes: deadly in melee."],
];

const SAGAS: [ExpeditionTier, string, string][] = [
  ["A", "Olroth's Saga", "The sure way to Olroth, for the Shattered Triskelion."],
  ["B", "Medved's Saga", "Use it while Medved's drops pay for it, else sell it."],
  ["C", "Vorana's Saga", "Most often better sold than used."],
  ["C", "Uhtred's Saga", "Most often better sold than used."],
];

const slug = (name: string) => name.toLowerCase().replace(/['’]/g, "").replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "");

/** The list that comes with the app. Ids are saved in the settings: never change one. */
export const EXPEDITION: ExpeditionEntry[] = [
  ...RUMOURS.map(([tier, name, , , detail, text]) => ({ id: `rumour:${slug(name)}`, kind: "rumour" as const, name, detail, tier, text })),
  ...RUNES.map(([tier, name, detail, text]) => ({ id: `rune:${slug(name)}`, kind: "rune" as const, name, detail, tier, text })),
  ...SAGAS.map(([tier, name, text]) => ({ id: `saga:${slug(name)}`, kind: "saga" as const, name, detail: "", tier, text })),
];
const ORIGINALS = new Map(EXPEDITION.map((e) => [e.id, e]));
export const originalEntry = (id: string) => ORIGINALS.get(id);

const isTier = (tier: unknown): tier is ExpeditionTier => EXPEDITION_TIERS.includes(tier as ExpeditionTier);
const isKind = (kind: unknown): kind is ExpeditionKind => ["rumour", "rune", "saga"].includes(kind as string);
export const tierRank = (tier: ExpeditionTier) => EXPEDITION_TIERS.indexOf(tier);

/** The app's list with the user's changes, then the entries they added. */
export function expeditionEntries(edits: ExpeditionEdits | undefined): ExpeditionEntry[] {
  const all = edits ?? {};
  const changed = (base: ExpeditionEntry, edit: ExpeditionEdit): ExpeditionEntry => ({
    ...base,
    name: edit.name?.trim() || base.name,
    detail: edit.detail ?? base.detail,
    tier: isTier(edit.tier) ? edit.tier : base.tier,
    text: edit.text ?? base.text,
  });
  return [
    ...EXPEDITION.filter((e) => !all[e.id]?.removed).map((e) => (all[e.id] ? changed(e, all[e.id]!) : e)),
    ...Object.entries(all)
      .filter(([id, edit]) => !ORIGINALS.has(id) && isKind(edit.kind))
      .map(([id, edit]) => changed({ id, kind: edit.kind as ExpeditionKind, name: "", detail: "", tier: "B", text: "" }, edit))
      .sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true })),
  ];
}

const FIELDS = ["name", "detail", "tier", "text"] as const;
/** Null: a field or a whole entry goes back to the app's list (settings.rs removes it). */
type EditChange = { [K in keyof ExpeditionEdit]: ExpeditionEdit[K] | null } | null;
export type ExpeditionChange = Record<string, EditChange>;

/** The change to save so that this entry has these fields; what is the same as in the app's list isn't kept. */
export function entryChange(edits: ExpeditionEdits | undefined, id: string, fields: Partial<ExpeditionFields>): ExpeditionChange {
  const original = originalEntry(id);
  const edit = edits?.[id] ?? {};
  const change: NonNullable<EditChange> = {};
  for (const key of FIELDS) {
    const value = fields[key];
    if (value === undefined) continue;
    const next = value.trim();
    // An entry needs a name: an emptied one is the original again, or stays as it was.
    if (key === "name" && !next) {
      if (original && edit.name !== undefined) change.name = null;
      continue;
    }
    if (original && next === original[key]) {
      if (edit[key] !== undefined) change[key] = null;
    } else if (next !== edit[key]) change[key] = next;
  }
  const left = Object.entries({ ...edit, ...change }).some(([, v]) => v !== null && v !== undefined);
  if (!Object.keys(change).length) return {};
  return { [id]: left ? change : null };
}

/** The change that deletes this entry: one of the app's list can come back, one of the user's is gone. */
export const removeEntry = (id: string): ExpeditionChange => ({ [id]: originalEntry(id) ? { removed: true } : null });
/** The change that puts back an entry of the app's list, deleted or not. */
export const resetEntry = (id: string): ExpeditionChange => ({ [id]: null });
/** The change that brings back a deleted entry of the app's list, with what the user had changed in it. */
export function restoreEntry(edits: ExpeditionEdits | undefined, id: string): ExpeditionChange {
  const { removed: _removed, ...kept } = edits?.[id] ?? {};
  return { [id]: Object.keys(kept).length ? { removed: null } : null };
}
/** Differs from the app's list, or isn't in it. */
export const isChanged = (edits: ExpeditionEdits | undefined, id: string) => Object.keys(edits?.[id] ?? {}).length > 0;
/** The change that adds an entry, under a number no other one has. */
export function newEntry(edits: ExpeditionEdits | undefined, kind: ExpeditionKind, fields: ExpeditionFields, now = Date.now()): ExpeditionChange {
  let id = now;
  while (edits?.[`own-${id}`]) id++;
  return { [`own-${id}`]: { kind, name: fields.name.trim(), detail: fields.detail.trim(), tier: fields.tier, text: fields.text.trim() } };
}

/** What the game writes for a rumour of the list, in the languages a screen read can read. */
const SHOWN = new Map(RUMOURS.map(([, name, fr, es]) => [`rumour:${slug(name)}`, [name, fr, es]]));

/**
 * The letters of a rumour as Windows reads the game's handwriting: an n is read "w", a g "4" or "q", a d "å", a th "ü"…
 * Both sides go through it, so these slips cost nothing.
 */
export function handwriting(text: string): string {
  return text
    .toLowerCase()
    .replace(/å/g, "d")
    .replace(/ü/g, "th")
    .normalize("NFD")
    .replace(/[4q9]/g, "g")
    .replace(/0/g, "o")
    .replace(/1/g, "l")
    .replace(/[$5]/g, "s")
    .replace(/w/g, "n")
    .replace(/b/g, "h")
    .replace(/v/g, "y")
    .replace(/[^a-z]/g, "");
}

/** At least this close to a rumour, and this much closer than to any other: else the line isn't recognised. */
export const RUMOUR_SCORE = 0.62;
export const RUMOUR_LEAD = 0.2;

export interface ReadRumour {
  /** The line as read (the read closest to the rumour, or the longest). */
  text: string;
  entry?: ExpeditionEntry;
}

/** The rumour each line is, from every read of it. Never guessed: undefined when it could be two, or none. */
export function readRumour(reads: string[], entries: ExpeditionEntry[]): ReadRumour {
  const lines = reads.map((text) => ({ text, shape: handwriting(text) }));
  const scored = entries
    .filter((e) => e.kind === "rumour")
    .map((entry) => {
      const original = originalEntry(entry.id);
      const names = original?.name === entry.name ? SHOWN.get(entry.id)! : [entry.name];
      let best = { score: 0, text: "" };
      for (const shape of names.map(handwriting)) {
        for (const line of lines) {
          const score = similarity(line.shape, shape);
          if (score > best.score) best = { score, text: line.text };
        }
      }
      return { entry, ...best };
    })
    .sort((a, b) => b.score - a.score);
  const [first, second] = scored;
  if (first && first.score >= RUMOUR_SCORE && first.score - (second?.score ?? 0) >= RUMOUR_LEAD) return { text: first.text, entry: first.entry };
  return { text: [...reads].sort((a, b) => b.length - a.length)[0] ?? "" };
}

/** The best of the rumours recognised (their places in the list); none when there is nothing to choose between. */
export function bestRumours(read: ReadRumour[]): Set<number> {
  const ranks = read.map((r) => (r.entry ? tierRank(r.entry.tier) : Infinity));
  const known = ranks.filter(Number.isFinite);
  const best = Math.min(...known);
  return new Set(known.some((rank) => rank > best) ? ranks.flatMap((rank, i) => (rank === best ? [i] : [])) : []);
}
