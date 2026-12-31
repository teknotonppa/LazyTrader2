# Stash screen reader

This page is about the Currency tab first; the other tabs have their own part, "The other fixed tabs". This is a partial fixed-layout reader, not general item recognition. An explicit button click obtains one transient BGRA image through the existing Windows capture pipeline. No image is retained. The game window can be 1080 to 2880 px high, 4K and ultrawide included (see "Other window heights"). Other heights, failed layouts, unnamed slots and absent/unreadable counters remain unknown.

Layout, frame and glyph data and segmentation methods derive from greesyB/Exiled-Exchange-2-stashvalue, pinned at `6c88b48e6702f85fee52ff73da7b3e070540cd45`. See the accompanying upstream MIT license and Payton notice. `glyphs.ts` replaces OpenCV resampling with local area resampling; `small-digits.ts` supports the original 1080 template size only; `tall-digits.ts` uses the same templates for every other height. No external executable, OCR service or OpenCV dependency is used. Unnamed free slots are not assigned an identity from their artwork.

Public reference measurement is reproducible on Windows with `powershell -File scripts/wealth-fixtures.ps1`, then `WEALTH_FIXTURES` pointing to the resulting private directory and `npx vitest run src/wealth --silent=false`. These are public upstream images, not user captures. The script downloads data only. Seven images cover normal/large text at 1080/1440 and art near/under counters. Accepted exact counters: 31, 27, 12, 32, 32, 24, 20 of 52 respectively; zero wrong accepted quantities on this set. Rejections include unnamed slots and empty-looking counters. These measurements do not prove universal accuracy. Approximate K parsing has separate tests; K image recognition has not been validated by these Currency samples.

Reference policy: https://www.pathofexile.com/developer/docs (screen/clipboard reading once per manual press). No game inputs, memory, network interception, scheduled capture or automatic retry.

## Patch 1.0.1 (23 December 2026)
The patch redrew the background of the Currency tab. Compared, cell by cell, with two real 1440 px high captures of one stash (private), before (20 December) and after (24 December 2026): the cells are at the same place, with the same currency in each of the 37 named slots and the same digits, and the five slots empty on both are the same pixel for pixel (a difference of 1 at most). What changed is the art around the cells, which the frame template covers too: 36 cells of 51 matched where 41 were needed, so every read was refused.

`frames.json` now holds two frames, the old one and the one of the new tab (the median of its 51 square cells); the one that fits the tab best is used. The old one stays: no live game shows it any more, but the older samples are read with it. A tab is accepted only if its cells also show the frame's own lights and darks (`framed`): an even dark area is no longer close enough to a frame. `empty-templates.json` has ten more slots at 1440, from these two captures. For the other empty slots, see "Empty slots at any height".

On the new capture: 31 counts of 31 right, 6 empty slots of 6, none wrong. On the older one, which nothing was adjusted on: 27 of 28 counts, one unreadable (its four new empty slots were then added to the templates). The 14 free slots at the bottom and the large one in the middle hold whatever the player puts there: they have no name and aren't read. Resized to 1080-2880 and made darker or brighter (simulated, not real captures): no wrong count. No real capture of the new tab at another height has been seen: a notice says so at 1080, and the notice of the new sizes covers the others.

## Second look at 1080 and 1440 (`checkCounts` in `reader.ts`)
The readers of 1080 and 1440 could lose digits on a darker or softer image (170 read 1), without a doubt being raised. Every count is now also read by `tall-digits.ts`. A count is kept when that second look is certain of it, or sees the same digits and no place where one more could be hidden. Two counts that contradict each other are unreadable, unless the first only lost digits. On the seven public samples it only adds counts. With them, the private captures and all of these resized or made darker or brighter (simulated): about 2,500 counts read, none wrong.

## Alt + B on the Currency tab (`stash-labels.ts`)
The screen read looks for text, and this tab has none but its counts. The same single capture is therefore also shown to `readCurrency`: `lib.rs` sends `screen-stash` before the text recognition starts, the overlay takes the pixels once (`screen_read_stash`, in memory only), and a tab that is recognised gets its prices in its cells. Any other screen is refused by the layout check and goes on as before.

## Other window heights (`tall-digits.ts`)
1080 and 1440 keep their own readers, checked by this one. Every other height from 1080 to 2880 goes through `tall-digits.ts`. Below 1080 or above 2880, `wealth.rs` refuses before any capture. For these heights it captures only the left part of the window, where the cells are: 9 MB at 3840x2160 instead of 33, less than a full 1440 capture.

The game scales its interface with the window height, so the cells are found with the 1440 layout times the scale. The digits are different: shrinking a real 4K capture to 1440 and reading it with the 1440 templates gave wrong counts (digits lost at the start or the end), and so did reading it at its own size. Instead, the 1080 grayscale templates are compared with the image at every quarter of a pixel, on each glyph's strokes and outline only. One text size, in-between ones included, is chosen for the whole tab.

A count is kept only if every glyph matches at 0.75 or more, its strokes are all white, and no further digit could be hidden in the art after it (a place where 70 % of some digit's strokes would be white with something of its black outline, or 90 % without). Otherwise it is unreadable. The empty templates are for 1080 and 1440 only; empty slots at these heights are recognised as said in "Empty slots at any height". The table below is from before that: it counts quantities only.

Measured, counters read / unreadable / wrong:

| Image | Read | Unreadable | Wrong |
|---|---|---|---|
| Real 3840x2160 capture (private, strong HDR-like colours), 25 counters | 22 | 3 | 0 |
| Real 3439x1439 ultrawide capture (public), 27 counters | 26 | 1 | 0 |
| The captures above and the public samples resized to 1100-2880, some brightened: simulated, not real captures | about 2,900 | - | 0 |

The rule's limits were set with the real 4K capture and the resized samples in view; only the ultrawide capture was kept apart until the end. "21.6K" counters have not been seen on a real capture at these heights, nor has a real 5120x2160 one.

Wealth shows a notice after a read at these heights (`new-size.ts`): the reading is new, compare the counts, report a wrong one on Discord. LazyPoe2 neither saves nor sends the image.

## The other fixed tabs (`stash-reader.ts`)
`readStash` recognises the open tab, then reads it: Expedition, Breach (Catalysts), Abyss, Fragments (Fragments), Essence, Delirium, Ritual and, among the socketable ones, Runes, Kalguuran Runes, Soul Cores, Idols and Ancient Augments. An image that is none of them goes to `readCurrency`, unchanged. Anything else is refused, with nothing saved: Breach (Wombgifts), Fragments (Tablets) and Fragments (Trials) have never been captured, so they have no layout here.

**Layouts** (`stash-tabs.json`): 472 slots with their name, place, and the usual brightness of their frame. Places and names started from the same upstream project (MIT) at `f48d4d27`, then every slot was checked against twelve 1440 px high captures (private, after patch 1.0.1) and the official icon of the item it is said to hold: shape, hue, and swapped two by two. This corrected upstream in two tabs: four pairs of the middle column of Essence, one row out since the patch, and Idols, whose second row moved and which has one more slot (Bat Idol). No slot without a proven name is read: the free slots of Essence (5) and Delirium (3) are left out. Soul Core of Vizoma isn't in the trade site's data; its name comes from the game's own data (RePoE), and it has no icon in the app.

**Which tab is open**: at least 80 % of a tab's frames must be at their exact places (frame of `frames.json`, stretched to the slot's size, match of 0.55 or more). Two tabs that fit = refused. On the captures the right tab has all its frames, the next best 39 % at most; Currency images, public and private, never fit another tab, and `readCurrency` refuses the twelve captures.

**Counts** are read by the same readers as Currency, with one difference (`Hints`): plain white art after a count is no longer enough to doubt it, since the perfect essences and the unique runes are nearly all white there. A hidden digit must also show its black outline. Real two and three digit counts laid over that art (1080, 1200, 1440, simulated) always match at 0.6 or more, the art alone at 0.48 at most; the limit is 0.5.

**Empty slots**: these tabs can be wholly empty, so Currency's rule (at least 8 counts read) can't apply; it is unchanged for Currency. Here a slot is zero only if all of this is true, measured against the tab's frames: its frame is as bright as the others; the background isn't the blue of a filled slot; nothing in it is as white as a count; it matches its own empty picture (0.9 or more, at a normal brightness); nothing in the count's corner is brighter than in that picture; and nothing there looks like a digit, unless the picture matches at 0.97 or more. A doubt leaves it unknown.

`tab-pictures.json` holds these pictures, 19 by 19 grey averages: 290 from slots seen empty on the captures, 182 made from the item's official icon, for slots that were filled there. Of these 182, the public images checked some; about 100 were never compared with a real empty slot. A picture that doesn't fit makes the slot unknown, never zero.

Measured on the twelve captures at 1440, against counts written down by eye before the reader existed:

| Tab | Slots | Counts read | Empty recognised | Unknown | Wrong |
|---|---|---|---|---|---|
| Expedition | 31 | 9 | 22 | 0 | 0 |
| Breach (Catalysts) | 29 | 1 | 28 | 0 | 0 |
| Abyss | 21 | 16 | 5 | 0 | 0 |
| Fragments | 20 | 7 | 13 | 0 | 0 |
| Essence | 84 | 54 | 30 | 0 | 0 |
| Delirium | 29 | 11 | 18 | 0 | 0 |
| Ritual | 33 | 10 | 23 | 0 | 0 |
| Runes | 67 | 44 | 23 | 0 | 0 |
| Kalguuran Runes | 61 | 11 | 50 | 0 | 0 |
| Soul Cores | 48 | 11 | 37 | 0 | 0 |
| Idols | 32 | 8 | 24 | 0 | 0 |
| Ancient Augments | 17 | 0 | 17 | 0 | 0 |

The reader was adjusted with these captures in view. Independent check: the upstream project's public images of these tabs (another account, 1080 and 1440) give no wrong count, a few unknown ones, and its old Idols layout is refused. Ancient Augments was wholly empty: a count there has never been read. No real capture at another height than 1440 has been seen for these tabs, but the public ones at 1080.

Resized to 1080-2880, darker or brighter (0.4 to 1.7), simulated, not real captures: 648 images, none taken for another tab, 9,107 counts of 9,828 read and none wrong, 15,612 empty slots of 15,660 recognised and none wrong. Tinted, greyed, with single cells dimmed or their count erased: no wrong count, no filled slot read as zero. Two things the game doesn't do can fool it: a count alone dimmed to 0.4 or less over an empty slot that stays bright, and a whole piece of another cell laid exactly over one.

All the slots are used to find the text size, as for Currency: with 12 of them, one count was wrong at 1100 px in a brightened image.

A read takes about 0.6 s on average and 2 s for a full Essence tab, 0.05 s of it to recognise the tab.

The private captures are read again by the tests when `WEALTH_FIXTURES` points to them (`wealth-tabs/`, never in this repository). Without them, the tests draw each tab from its layout.

## Refresh
One click on Refresh = one screen read, with no timer and no retry (`refresh.ts`). The league is the one of the options (`prices.league`, "" = the current softcore league). The tab is recognised from the screen, and added to the list the first time it is read; there is one of each kind in a league. Only Currency tabs can be several: the user says which one is open. A Refresh sends nothing to the game. If the read, the layout check or the prices fail, nothing is saved.

Our windows are not hidden for the read: `wealth.rs` leaves the visible ones out of screen captures (`SetWindowDisplayAffinity`, `WDA_EXCLUDEFROMCAPTURE`, Windows 10 2004 or later) for about 0.1 s, then restores them, errors included. A screen recorder misses them during that time too. The game must be running and not minimized; it doesn't need the focus. `cargo test wealth -- --ignored` checks this with real windows.

## History (`history.ts`)
Local WebView storage, key `lazypoe2-wealth-v3`, last 600 points of each league (200 before: a round of thirteen tabs makes thirteen). They are written compactly (`archive-file.ts`): names once, and only the readings and prices that changed since the point before. The WebView refuses a little over 5 million characters in all, the mod data included, so the file is kept under 2 million: beyond, the oldest points go. Thirteen full tabs over 600 points fit.

The same item in two tabs is two stocks: both count.

A point holds the tab just read, the latest reading of the league's other tabs, and the prices of that moment: totals are in divines at each point's archived rates and are never recomputed. Unreadable counters and missing prices are left out of the total and named next to it, by reason (`uncounted`): three names, then "+n". Abbreviated counters ("21.6K") count for their lower bound. Tabs are read at different times: something moved between two tabs can be counted twice until both are read again.

Removing a tab deletes its readings from every point, and the points that held nothing else.

The first format (`lazypoe2-wealth-v1`: profiles, modes, surveys) is converted once (`migrate.ts`). So is the second (`lazypoe2-wealth-v2`, the same points written whole), without any loss. Neither entry is ever written to: they stay as the copy of the old data, until "Delete all". An older version of LazyPoe2 would therefore show the history as it was before the conversion. A tab removed afterwards is therefore still in that old copy. All profiles of a league come together; an unfinished survey becomes a point like the others.

## Divines per hour (`played.ts`)
Gain between the last reading and the same tab's previous one, divided by the time played between them. With one tab, that is the previous Refresh; with several, only the tab just read is compared, as the others didn't change. Only counters readable and priced in both readings are compared. Prices are each point's own, so a price change is part of the gain.

The time comes from a `PlayedSource`. The only one today reads the game's answers to `/played` in the end of `Client.txt` (`played.rs`, read-only, only those lines): `2026/12/13 20:50:08 166149328 3ef23181 [INFO Client 13532] : You have played for 1 day, 6 hours, 48 minutes, and 50 seconds.` Checked in an English client only; other languages are not recognized. The log is looked for in the game's own install folder and in Steam's libraries.

`/played` is typed by the user, or sent by the "Send /played" button. That button is off by default, with its own switch in Options → Chat commands: it opens the chat, pastes the command and sends it, like `/hideout`. One click sends the fixed command once (`send_played` takes no text): the game is brought to the front, checked to be there and to be the game's own program, and nothing is typed otherwise. There is no retry. It then waits up to 5 seconds for a new answer in the log, and never reads the screen. Refresh is a separate click and never sends it. If the game's chat is already open with text in it, that text is sent instead, as with `/hideout`.

The answer doesn't name the character. Another one is recognized when the time goes down or grows faster than the clock, at any answer since the previous reading; another character whose time happens to fit would not be. "—" with its reason is also shown for: no answer in the 2 minutes before the Refresh, the same answer as before, no time played, or a period too short for the answers' delay (over 10 % of it).

## Recognized empty fixed slots
Fixed identities remain known even when unreadable. A separate conservative matcher compares slot-specific grey empty placeholders from the pinned public reference samples, including their counter region. Only a close visual match produces exact zero. Missing OCR, darkness alone and masks are never enough. The public samples provide 15 templates (some share the same slot), private 1440 captures 11 more, the last one (Perfect Exalted Orb) on 29 December 2026: 13 of the 37 fixed slots at 1440, 5 at 1080. The 14 flexible slots and crafting target are filtered from reader output and coverage, while their frames may assist layout validation. Empty known counters do not need a quote to be classified as known; unavailable unit prices remain unavailable. Comparisons still exclude unknown-to-zero transitions from comparable exact quantities.

## Empty slots at any height (`emptyCells` in `empty.ts`)
An empty slot is a grey picture on neutral stone; a filled one is a coloured item on deep blue with a white count. A slot left unknown by the readers is zero only if ALL of this is true, each measured against the rest of the same tab:

- at least 8 other counts were read;
- its frame is there, and not darker than the tab's others (a shade over the cell);
- its brightest point is at most half the white of the counts;
- blue's share of the background, just inside the frame, is 0.36 at most (real captures: empty 0.34 at most, filled 0.40 at least);
- something is drawn in it, and it matches the slot's empty picture (0.78 or more; real captures 0.80 or more, other parts of the screen 0.72 at most);
- nothing looks like a digit where the count is drawn, even a dim one (`digitLikeness`).

Otherwise it stays unknown.

`empty-pictures.json` holds that picture for the 17 fixed slots seen empty on a capture, public or private: 19 by 19 grey averages, nothing else of the capture. Four of them (Greater Chaos Orb, Perfect Orb of Augmentation, Orb of Annulment, Glassblower's Bauble) come from the 4K capture only.

The 20 others were never seen empty: the 8 of the first two columns other than Greater Exalted Orb and Greater Chaos Orb, Alchemy, Vaal and Divine Orb, Regal and Artificer's Shard, the three Jeweller's Orbs, Artificer's Orb, Arcanist's Etcher, Armourer's Scrap and Blacksmith's Whetstone. They are compared with the 17 pictures, which share the same stone. Trying each known slot this way, without its own picture, 15 of the 17 would be recognised; the two others would stay unknown. So some of these 20 may still be "Unknown" when empty.

Measured on 11 captures (4 private, 7 public samples), without the exact templates: every empty slot recognised, 67 of 67 readings. With them, and the captures resized to 1080-2880, made darker or brighter, tinted, grey, with single cells dimmed, their count erased, covered with noise or with other parts of the screen (simulated): 56,476 filled cells looked at, none read as zero; 10,270 of 11,160 empty ones recognised, the others unknown.

In these same trials 27 counts of 47,416 were wrong: a digit lost when a cell alone was darkened or its count partly covered, and once on a whole image (71 read 7, resized to 1100 and made 1.7 times brighter). The count readers were not changed by this work.

`icons.json` holds the paths of the icons of every named slot on the official CDN (`node scripts/wealth-icons.mjs`, from the trade site's data).
