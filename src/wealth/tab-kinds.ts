// The fixed stash tabs that can be read. A tab with several pages in the game (Breach, Fragments,
// the socketables) has one kind per page: each page is a stock of its own.
export type TabKind = "currency" | "expedition" | "breach" | "abyss" | "fragments" | "essence" | "delirium" | "ritual" | "runes" | "kalguuran" | "soulcores" | "idols" | "augments";
export const CURRENCY = "currency";

/** Names shown, through t(). The game names the last page itself; the other pages of that tab are named after what they hold. */
export const TAB_NAMES: Record<TabKind, string> = {
  currency: "Currency",
  expedition: "Expedition",
  breach: "Breach: Catalysts",
  abyss: "Abyss",
  fragments: "Fragments",
  essence: "Essences",
  delirium: "Delirium",
  ritual: "Ritual",
  runes: "Runes",
  kalguuran: "Kalguuran Runes",
  soulcores: "Soul Cores",
  idols: "Idols",
  augments: "Ancient Augments",
};
