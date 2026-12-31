# Screen read (Alt + B) in French and Spanish — 2026-12-24

## What blocked it

- Not the text recognition: Windows' English OCR, already used, reads accented Latin letters. No other OCR language is needed, and nothing is installed.
- The matching: only a to z were kept, and modifiers and priced names were compared with the English texts only.
- The data: French and Spanish lacked some modifier lines, and a few names were older than the game's.

## How it works now

- `src/item/screen-language.ts` finds the game's language from the lines read (English unless more lines are another language's), puts each modifier line back in English with its own values, then the English matching gives the tier. Priced names are looked up in the game's language.
- An English screen goes through the same code as before.
- Left without a tier: a line two modifiers fit nearly as well, numbers or "%" that don't match the text, a line cut by the OCR, a modifier of several lines only half read. Left without a price: a name with other words around it, or nearly as close to another one.
- "%" read as "96" ("1896" for "18%") is corrected only when the text needs a "%" and none was read.

## Sources

`node scripts/build-screen-data.mjs [folder]` builds `src/data/local/screen.json` and `src/data/granted-skills-es.json` from RePoE PoE2 (by modifier id) and the official French and Spanish trade sites (by stat id), read on 2026-12-24. `mod-data.json` doesn't change.

| | French | Spanish |
| --- | --- | --- |
| Modifier lines | 760 of 767 | 766 of 767 |
| Names added or updated | 10 | 5 |

Not known: "Hulking Form" (both); in French, the two "Projectiles deal … more Hit damage" lines that scale with distance, "Allies in your Presence gain added Attack Damage equal to …" (one line in French, two in English), "increased effect of Arcane Surge … missing Mana", "Wombgifts … one level higher".

Granted skills in Spanish: 217 names of the official site, all confirmed by the game files. None left unverified; "DNT Poison Coating", a developers' leftover, isn't included.

## What was checked

- Real: one French tooltip (Sidekick issue 414, public; the picture isn't in the repository, only the text the OCR read, in `screen-language.test.ts`).
- Drawn, not real: every modifier family's text in the game's font at 1080 and 1440, read by Windows' OCR. See the figures below.
- From the data only: every modifier family in both languages gets the same tier as its English line; every exchange name gets its own price.
- Not found, so not checked: a real Well of Souls or Runeshape tome in French or Spanish, and any real Spanish tooltip of Path of Exile 2.

| Drawn texts | tier right | wrong tier | nothing or no tier |
| --- | --- | --- | --- |
| French 1080 / 1440 | 924 / 920 | 0 / 0 | 6 / 10 |
| Spanish 1080 / 1440 | 923 / 915 | 1 / 0 | 11 / 20 |
| English 1080 / 1440, for comparison | 816 / 923 | 0 / 0 | 119 / 12 |

The wrong one is a modifier of two lines with text of the test's own background read between them; the English matching does the same. Exchange names drawn at 1080: French 648 right, 5 not recognised; Spanish 651 and 6; no wrong name, no wrong stack size.

## Alt colours (the game's own tooltip), 2026-12-30

Texts: `src/data/local/tooltip.json`, made by `scripts/build-tooltip-data.mjs` from RePoE's French and Spanish files. Matching: `src/item/tooltip-language.ts` and `tooltip-marks.ts`. The user's marks stay under their English keys.

- Texts of the data: French 940 of 945, Spanish 945 of 945 have the game's own words, "never another modifier" tested for each modifier of each kind of base.
- Drawn, not real: 120 pictures per language, real English tooltips (gear and one waystone) whose title and modifiers were erased and written again in the game's font at 1440. No tablet, no 1080 picture. Read by the English recognition, then by the French one:

| Lines right / without colour / wrong, of 400 | English recognition | French recognition |
| --- | --- | --- |
| English, for comparison | 389 / 11 / 0 | 385 / 15 / 0 |
| French | 394 / 6 / 0 | 395 / 5 / 0 |
| Spanish | 361 / 39 / 0 | 350 / 50 / 0 |

- Of the Spanish ones without colour, about half come from a magic item's name drawn wider than its title.
- Real: parts of two public French pictures (Sidekick 414, a plain tooltip; Exiled Exchange 2 750, half an advanced one). Their lines are those of the data. The "T1" label was not seen in French nor Spanish: if the game writes it otherwise, nothing is coloured.

### Russian, Korean and Traditional Chinese, 2026-12-30

- Texts of the data with the game's own words: Russian 943 of 945, Korean 943, Traditional Chinese 942. The others have numbers whose places can't be told, or no words of their own.
- Windows needs its text recognition for that language (`ocr.rs`, `OWN_RECOGNITION`): `Language.OCR~~~ru-RU`, `ko-KR`, `zh-TW`. No other recognition is used in its place.
- Never read from a picture, made-up or real: the computer LazyPoe2 is developed on has only the English and French recognitions. What is tested is the matching, on the game's texts: each modifier of each kind of base is itself or nothing, also with one letter misread or lost.
- A Korean syllable is compared by its letters. The wide signs of the Asian recognitions ("（", "％") count as the plain ones, and Latin letters read in a Russian word as the Cyrillic ones they look like.
- Not known: whether the game writes "T1" the same way in these languages. Otherwise, nothing is coloured.
- The notice: `TooltipLanguageNote.vue`, in the options for any game language but English, and once per language in the overlay (`tell` in `alt_marks.rs`, `tooltipNotices` in the settings).

## Not supported

- Alt + B with the game in Russian, Korean or Traditional Chinese: Windows only reads these letters with a language pack the player may not have, and nothing is installed for them. The app keeps its message.
- Skill and Support rewards of the tome: no price, as in English.
