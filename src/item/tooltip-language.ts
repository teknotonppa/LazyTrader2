/**
 * The game's own words on its advanced tooltip in its other languages, for tooltip-marks.ts: each English text of the
 * data as the game writes it there, the bases' names and the affixes' ones. From scripts/build-tooltip-data.mjs.
 * Marks and rules stay in English, whatever the game's language: here only what is read on screen changes.
 */
import tooltip from "../data/local/tooltip.json";
import type { GameLanguage } from "./game-words";
import { LOCAL_FILES } from "./local-data";
import type { ModData } from "./possible-mods";

export type TooltipLanguage = GameLanguage;
type Local = Exclude<TooltipLanguage, "en">;
/** The languages Windows reads with the same recognition as English: tried one after the other while no item was
 *  copied. The others need a recognition of their own, chosen before the screenshot is read (alt_marks.rs). */
export const LATIN_LANGUAGES = ["en", "fr", "es"] as const;

interface LocalTooltip {
  /** [English text, this language's, where each English value is in it when the order differs], "#" for each number
   *  of the English text; one this language adds ("1 additional" for "an additional") is written. */
  texts: [string, string, number[]?][];
  /** English base → names the app's data lacks, or that another base has too. */
  names: Record<string, string[]>;
  prefixes: string[];
  suffixes: string[];
}
const LOCAL = tooltip as unknown as Record<Local, LocalTooltip>;

export const NUMBER = String.raw`[+-]?\d+(?:\.\d+)?`;
/** The ranges and numbers of a text of the data. */
export const DATA = new RegExp(String.raw`\((${NUMBER})-(${NUMBER})\)|(${NUMBER})`, "g");

/** Latin letters a Russian text can be read with, for the Cyrillic ones they look like. */
const LOOKALIKES: Record<string, string> = { A: "А", B: "В", C: "С", E: "Е", H: "Н", K: "К", M: "М", O: "О", P: "Р", T: "Т", X: "Х", Y: "У" };
/**
 * Letters only, as capitals: Windows' OCR reads the small capitals as capitals, with stray spaces. Accents come and go
 * with it: left out, in the languages that have some. A Korean syllable counts as its two or three letters: one misread
 * is most often a single letter of it.
 */
export function lettersOf(text: string, language: TooltipLanguage): string {
  if (language === "ko") return text.normalize("NFKD").replace(/[^\u1100-\u11ff]/g, "");
  if (language === "zh-Hant") return text.normalize("NFKC").replace(/\P{Script=Han}/gu, "");
  const plain = language === "en" ? text : text.normalize("NFD").replace(/\p{M}/gu, "").replace(/œ/gi, "OE").replace(/æ/gi, "AE");
  if (language === "ru") return plain.toUpperCase().replace(/[ABCEHKMOPTXY]/g, (c) => LOOKALIKES[c]!).replace(/[^А-Я]/g, "");
  return plain.toUpperCase().replace(/[^A-Z]/g, "");
}

/** Digits and signs as English writes them: the recognitions of Korean and Chinese also give them wide ("（", "％"). */
export const plainSigns = (text: string, language: TooltipLanguage): string => (language === "ko" || language === "zh-Hant" ? text.normalize("NFKC").replace(/[–—−]/g, "-") : text);

/** "Waystone (Tier 15)": the word beside its number. */
export const TIER_WORD: Record<TooltipLanguage, RegExp> = {
  en: /TIER\W{0,3}(\d{1,2})(?!\d)/i,
  fr: /PALIER\W{0,3}(\d{1,2})(?!\d)/i,
  es: /GRADO\W{0,3}(\d{1,2})(?!\d)/i,
  ru: /[УY][РP]\W{0,3}(\d{1,2})(?!\d)/i,
  ko: /(?<!\d)(\d{1,2})\s?등\s?급/,
  "zh-Hant": /階\s?級\s?(\d{1,2})(?!\d)/,
};
/** Added by the game after a waystone's modifier without numbers: "… — Unscalable Value". */
export const UNSCALABLE: Record<TooltipLanguage, string> = {
  en: "UNSCALABLEVALUE",
  fr: "VALEURFIXE",
  es: "VALORFIJO",
  ru: lettersOf("Неизменяемое значение", "ru"),
  ko: lettersOf("변경이 불가능한 값", "ko"),
  "zh-Hant": "無法變動的值",
};
/** Where the affixes' names are in a magic item's, B for the base: "Tempered Mortuary Sword of Celebration", "Bague de
 *  topaze Grésillante du Lion". Chinese ones are seen on both sides of the base. */
export const MAGIC_NAMES: Record<TooltipLanguage, ("PBS" | "BPS" | "PSB")[]> = { en: ["PBS"], fr: ["BPS"], es: ["BPS"], ru: ["PBS"], ko: ["PBS"], "zh-Hant": ["PSB", "PBS"] };

export interface LocalText {
  /** As the game writes it, with the numbers of the English text. */
  text: string;
  /** Where each number of the English text is in it; undefined: at the same place. */
  order?: number[];
}
/** The places of a local text: "#", or a number of its own. */
const PLACES = new RegExp(`#|${NUMBER}`, "g");
const byEnglish = new Map<Local, Map<string, [string, number[]?][]>>();
/** What the game writes for an English text of the data; empty when it isn't known. */
export function localTexts(english: string, language: TooltipLanguage): LocalText[] {
  if (language === "en") return [{ text: english }];
  let texts = byEnglish.get(language);
  if (!texts) {
    byEnglish.set(language, (texts = new Map()));
    for (const [key, local, order] of LOCAL[language].texts) texts.set(key, [...(texts.get(key) ?? []), [local, order]]);
  }
  const numbers = english.match(DATA) ?? [];
  return (texts.get(english.replace(DATA, "#")) ?? []).map(([local, order]) => {
    let at = 0;
    const text = local.replace(PLACES, (own) => {
      const i = at++;
      return own === "#" ? (numbers[order ? order.indexOf(i) : i] ?? "#") : own;
    });
    return { text, order };
  });
}

/** [Name on screen, English name] of every base. */
export function baseNames(data: ModData, language: TooltipLanguage): [string, string][] {
  const english = Object.keys(data.bases);
  if (language === "en") return english.map((name) => [name, name]);
  const names = language === "fr" || language === "es" ? data[language]?.bases : LOCAL_FILES[language]?.bases;
  const own = Object.entries(names ?? {}).filter(([, name]) => data.bases[name]);
  const more = Object.entries(LOCAL[language].names).filter(([name]) => data.bases[name]).flatMap(([name, all]) => all.map((local): [string, string] => [local, name]));
  return [...own, ...more];
}

/** The affixes' names in this language, every gender and number. */
export const affixNames = (language: Local, kind: "prefix" | "suffix"): string[] => LOCAL[language][kind === "prefix" ? "prefixes" : "suffixes"];
