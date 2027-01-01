# LazyTrader 2 – paikallinen versio LazyPoe2:sta

Tämä kansio on klooni projektista https://github.com/andyanthoine/LazyPoe2, käännetty itse
lähdekoodista omalla nimellä **LazyTrader 2**. Tähän tiedostoon on kirjattu, mitä paikalliseen
versioon on muutettu ja miksi.

## Lähtötilanne (16.12.2026)

- Versio **0.3.15**, commit `c3d8366`.
- **19.12.2026: tekijän 0.3.27 yhdistetty** (commit `90ac06e`, 101 committia). Tarkistettu ennen
  kääntämistä: ei uusia verkko-osoitteita, telemetriaa eikä riippuvuuksia; ikkunaoikeudet
  kavennettu ikkunakohtaisiksi ja CSP lisätty; POESESSID edelleen DPAPI-salattuna, profiilien
  tuonti ei enää voi korvata kirjautumista. Näppäinkoukku katsoo nyt myös painallukset, mutta vain
  pikanäppäimen toistojen estämiseksi pelistä (näppäinkohtainen kyllä/ei-bitti, ei tallennu).
  Uusi: ruudunluku lukee hintalappualueen uudestaan itsestään (`screen_read_follow`, oletus päällä,
  vain pelin ollessa edessä, paikallinen OCR).
  - Yhdistämisessä tekijän hintahakumuutoksista otettiin: useamman trade-id:n statit, negatiiviset
    arvot, Allocates-rivit, tierit hover-tekstissä, gear score listauksissa ja uuden itemin haun
    etusija (vanha vastaus hylätään). **Ei otettu:** tekijän rarity-valikko ja -asetus
    (`rarityFilter`) – meillä profiili valitsee harvinaisuuden (siru "Only Magic items").
- **20.12.2026: tekijän 0.3.28 yhdistetty** (20 committia, `origin/main` 650fb29). Tarkistettu:
  ei uusia verkko-osoitteita ohjelmalle (poe2db-linkit ovat vain datatiedostojen lähdeviitteitä,
  niitä hakevat ylläpitäjän skriptit), ei telemetriaa. Uusi riippuvuus `clipboard-win` vain
  chat-komennon leikepöydän palautukseen (chat-komennot pois päältä). Ruudunluvun automaattinen
  uudelleenluku poistettu (GGG:n sääntö: yksi painallus per luku), `screen_read_follow` jää käyttämättä.
  Pääikkuna sulkeutuu, kun klikataan sen ulkopuolelle tai palataan peliin, eikä näy tehtäväpalkissa.
  - TradePanelista otettiin: Instant Buyout päätellään haun myyntitavasta (ei whisperistä),
    hinnattomat listaukset jätetään pois ("N without a price"), liigan vaihto hakee uudestaan,
    haku perutaan paneelin sulkeutuessa. **Ei otettu:** "Listing currency filters" -osio
    (vain englanniksi, aina näkyvissä); apufunktiot `listing-currency-filter.ts` ovat repossa.
  - mod-data.json: tekijän uudempi data + meidän `physicalRunes`.
- **27.12.2026: tekijän 0.3.50 yhdistetty** (253 committia, `origin/main` 9aa5cb0 + datapäivitys
  17b678c) kokeiluhaarassa `paivitys-0.3.50`. 31 ristiriitatiedostoa. Linjaukset (käyttäjän päätökset):
  - **Hintapaneeli (TradePanel.vue) = meidän**, tekijän uudet paneeliominaisuudet tuodaan
    vaiheittain myöhemmin (lista: `docs/lazytrader/seuraavaksi.md`). Paneeli sovitettu tekijän
    uusiin rajapintoihin: `trade_search` saa `fresh` (oma "Search prices" = tuore, muuten Rustin
    2 min välimuisti), `trade_fetch` saa `instant`, talonappi on tekijän `TravelButton`
    (matkustus vain `travel.ts`:n kautta), liigan puuttuessa ei hakua (`refused()`), kehysväri
    nollataan suljettaessa.
  - **Harvinaisuus: meidän profiilit**; tekijän `rarityFilter`-asetus ja sen migraatio poistettu
    (Rust + TS). Tekijän `startRarity` noudattaa nyt kiinteästi samaa sääntöä kuin meidän
    oletus (normal/magic omalla harvinaisuudellaan). `TradeOptions.rarity`/`states` jäävät tekijän
    Advanced Tradingia ja tunnistamattomia varten.
  - **Corrupted-suodatin pois**: "sama korruptio kuin esineellä" oli tekijän vanha sääntö, jonka hän
    poisti 0.3.36:ssa; otettiin tekijän uusi käytös (ei tilasuodatinta, ellei pyydetä).
  - **Ulkoasu**: tekijän Stained glass on nyt pohja-CSS (vanhaa 0.3.28-ulkoasua ei ole enää);
    oletus Stained glass, muut teemat valittavissa. Meidän komponenttien kovakoodatut värit
    (TradePanel, BookView, ExchangeScanner, NumberBox, ItemView, TradeSettings, AboutSettings,
    MainView) vaihdettu teeman muuttujiin; `color-mix()` pois (vanha WebView2).
  - **Overlayn sulku**: tekijä kirjoitti sulkulogiikan uusiksi (`overlay_watch.rs`, 1 s armonaika
    fokuksen katoamiselle) → meidän `focus_left_game` poistettu. Meidän "klikkaus peliin
    kirjoittamisen jälkeen ei sulje" siirretty `Watch`iin (`Sample.typing`, `kept_open`, testi).
  - **Pikanäppäimet** siirtyivät tekijällä `src/shortcuts.ts`:ään: kirjanluku (Alt+X, admin)
    lisätty sinne (`admin`-rivi) ja `DEFAULT_SHORTCUTS`iin; Rustissa `pressed()`-listaan.
    Kirjanluku käyttää tekijän uutta `READING`-istuntolippua (`book_capture.rs`).
  - **Käyttäjäagentti** tekijän uudessa muodossa: `LazyTrader2/<v> (contact: https://github.com/teknotonppa/LazyTrader2)`.
  - **Socketit**: meidän "Sockets"-rivi korvattu tekijän kahdella suodattimella (total_augment_sockets, rune_sockets).
    Jos soketteja on enemmän kuin Artificer's Orbilla saa (`maxSockets`: body armour ja kaksikätiset 2,
    muut 1), `total_augment_sockets` on ruksattu heti, täydellä arvolla, eikä väljennys pudota sitä
    (`extraSockets`, 28.12.2026: Irongrasp 2 soketilla 2 chaosta, 3 soketilla 70). Myös "Any roll" hakee sillä.
  - **Kriittisen osuman** luku (`weapon.ts`) nyt kaikilla pelikielillä; "vain yksi tier" -tunnistus
    (tier floor) toimii myös muunkielisillä kopioilla; enchantille ei tier flooria; relikti = aina "sell"-profiili.
  - mod-data.json: tekijän 1.0.1.2.2 + meidän `physicalRunes` (Iron Runet tarkistettu RePoE 1.0.1.2.2:sta, ennallaan).
  - Testit: Rust 251 ok; vitest 1492 ok, 43 ohitettu (tekijän paneelin näkymätestit ja muiden kielten
    käännöstestit, merkitty `LazyTrader 2:` -kommentilla). Testejä sovitettu meidän oletuksiin
    (tierFloor, totals "total", profiilit) – muutokset kommentoitu testeissä.
  - Muiden kielten (es/ru/ko/zh-Hant) käännöksiä meidän omille teksteille ei ole: näkyvät englanniksi.
- **28.12.2026: tunnistamattomat esineet hintapaneelissa** (tekijän 0.3.48–0.3.49 logiikka, meidän paneeli):
  - Selite tunnistamattomuudesta, tier-rajaus ("Unidentified tier minimum"), uniqueille lista mahdollisista
    uniqueista ja Price-nappi (haku vasta napista, paluu ei hae uudestaan).
  - Piilossa tunnistamattomilta: Similar/Exact/Base only -napit, oma Gear score ja harvinaisuusnappi
    (haku käyttää aina esineen omaa harvinaisuutta; nappi ei vaikuttanut mitään).
  - Automaattinen väljennys ei pudota pohjaa tunnistamattomalta. "Not worth listing" ei näy tunnistamattomalle uniquelle.
  - "Compared with" ei enää mainitse Corruptedia (hakukaan ei rajaa sillä 0.3.50-yhdistämisen jälkeen).
  - Testit: `unidentified-view.test.ts` käytössä kokonaan; vitest 1498 ok, 38 ohitettu.
- **28.12.2026: Alt+B, hinnat kahteen kertaan** (Runeshape-lista): Windowsin OCR luuli kuvaa n. 1° vinoksi ja antoi
  paikat käännetyssä kuvassa; `ocr.rs` kääntää ne takaisin (`TextAngle`). Todettu käyttäjän kuvakaappauksella.
  "Skill Level 20: …" -rivit tunnistetaan gemeiksi ("no economy quote"), ei hintaa runen nimellä.
- **28.12.2026: palkintolistan gemien hinnat kauppasivulta** (Alt+B): level 20 -gemit haetaan yksi kerrallaan, enintään
  6 painallusta kohti; uusi Alt+B hakee loput. Hinta muistissa tunnin (`gem-rewards.ts`). Haku loppuu, kun laput häviävät tai
  kauppasivun raja tulee vastaan. Tasottomat "Skill:"/"Support:"-rivit vain asetuksella (Experimental, oletus pois).
  Laput pysyvät 10 s viimeisestä muutoksesta (`labels.rs`).
- **28.12.2026: "Compare with my item" hintapaneelissa** (tekijän 0.3.47, `compare-listing.ts`): silmällä avatun listauksen
  alla nappi, oma komponentti `ListingCompare.vue`; ei lisähakuja. Testit: `panel-compare-view.test.ts`.
- **28.12.2026: Gear score samalla tavalla omalle ja listauksille**: `modTypes` tunnistaa modin nimen lisäksi tekstistä
  (samannimiset "of Amanamu", "of Blood"; runen avaamat modit kuten "Kolr's"), joten modeja ei jää ilman pisteitä.
  Hintapaneelin listaukset lasketaan modeittain (`listing-score.ts`), hybridi kerran. Testit: `gear-score.test.ts`.
- **29.12.2026: "Armour also applies to Elemental Damage" mukaan hintahakuun**: Armour/Evasion/Energy Shield -rivi laski
  osakseen kaikki modit, joiden tekstissä oli puolustuksen nimi, joten tämä modi (samoin deflection ja ES recharge) jäi
  piiloon "counted modifiers" -riveihin. Nyt mukaan lasketaan vain modit, jotka muuttavat arvoa (`changesDefence`, trade.ts).
  Armour to elemental on lisäksi `IMPORTANT_MODS`issa: Similar ruksaa sen aina, tierin alarajasta. Testi: `trade.test.ts`.
- **29.12.2026: trade-sivun hakuraja näkyy taas laskurina** ("try again in 42 s"): 0.3.50-yhdistämisen jälkeen
  hintapaneeli näytti raa'an koodin `until:1798…`. Paneeli käyttää nyt tekijän `TradeError.vue`:ta. Testi: `search-again-view.test.ts`.
- **29.12.2026: tunnistamattoman uniquen vaihtoehdoista näkyy kuva** ("Uniques it can be"): pelissä kuva on oikea jo
  ennen tunnistamista, joten vertaamalla näkee, kumpi se on. Kuvaosoitteet `src/data/unique-icons.json` (450 uniquea 527:stä,
  muilla "?"), tehdään skriptillä `scripts/build-unique-icons.mjs` (lähde Exiled Exchange 2). Kuvat ladataan
  web.poecdn.comista, joka oli jo sallittu. Uuden patchin jälkeen aja skripti uudestaan. Testi: `unidentified-view.test.ts`.
  Käyttäjä 30.12.2026: kuva täsmäsi pelissä.
- **30.12.2026: uniquen Price-nappi hakee tunnistamattomien hinnan** (tekijällä tunnistettujen): trade-sivu löytää
  tunnistamattomat myös nimellä (kokeiltu: Sire of Shards 125 kpl, kuvat oikein). Paluunappi on "Back to all unidentified".
  Testit: `possible-uniques.test.ts`, `unidentified-view.test.ts`.
- **30.12.2026: haun ikä ja Refresh-nappi hintapaneelissa** (tekijän 0.3.47, `SearchAge.vue`): tulosten yllä lukee
  "Searched 20 s ago." tai "Same search as 45 s ago: result reused, nothing sent.", ja Refresh hakee saman uudestaan
  (piilossa, kun ruksit ovat muuttuneet). Löysennetyn haun huomautus ja Undo säilyvät. Meidän sääntö pidettiin: oma
  "Search prices" kysyy aina trade-sivulta (tekijällä se voi näyttää tallessa olevan). Testit: `search-again-view.test.ts`.
- **30.12.2026: listausten järjestäminen modirivillä** (tekijän 0.3.49): avatun listauksen modiriviä painamalla suurin
  arvo ensin, uudestaan pienin ensin, kolmannella takaisin hintajärjestykseen; joka painallus on uusi haku. Kun järjestys
  ei ole hinta, Top 5 -arvio, oma sija ja "Not worth listing" ovat piilossa ja jokainen listaus on omalla rivillään.
  Testit: `listing-sort-view.test.ts`.
- **30.12.2026: hintaikkuna ei pompi haun aikana**: tulosten korkeus pidetään, kunnes vastaus on valmis (`held` TradePanelissa),
  vanhat hinnat himmennetään, ensimmäinen haku näyttää yhden rivin ja kasvaa kerran, hitaan sivun huomautus on napissa.
  Tunnistamattoman uniquen selite on listan alla, pitkä varoitus otsikon tooltipissä. Testi: `unidentified-view.test.ts`.
- **30.12.2026: uniquen summat, puolustusarvot ja DPS näyttävät rollien vaihteluvälin** ("total to Strength: 25 (20–30)"),
  ja liukusäätimen päät ovat sen mukaiset (`rolls` TradeRow:ssa). Ennen oikea pää oli aina esineen oma arvo, joten
  jokainen rolli näytti parhaalta. Hakuun menevät luvut eivät muuttuneet. Testi: `unique-rolls.test.ts`.
- **30.12.2026: tunnistamattoman uniquen näkymä hinta edellä** (`compact` TradePanelissa): hinta kuvan vieressä ylimpänä,
  napit sen alla. Yksi mahdollinen unique on valittu valmiiksi (haku nimellä); useista valitaan painamalla kuvaa
  (uudestaan = kaikki). "Identified prices" hakee tunnistettujen hinnat (`asIdentified`). Selitteet tooltipissä,
  ruksattavat piilossa aluksi, Search prices näkyy vain tarvittaessa. Testi: `unidentified-view.test.ts`.
- **30.12.2026: Corrupted/Mirrored/Sanctified/Fractured-valinnat hintapaneelissa** (tekijän 0.3.36, meillä chipit valikoiden
  sijaan): painallus vaihtaa kaikki → Yes → No. Aluksi mikään ei rajaa; valinta säilyy presetin vaihdossa ja nollautuu
  uudella esineellä. Gemillä vain Corrupted. Testi: `omens-and-states-view.test.ts`.
- **30.12.2026: suljettu overlay ei välähdä takaisin**: tekijä korjasi sisällön koon muutokset 23.12.; näkymän vaihto
  (Advanced Crafting/Trading) ja ikkunan koon muutos reunasta pyysivät yhä tavallista avaamista. Nyt ne pyytävät
  `onlyShown`, eikä Rust (`show_overlay`, `next_watch`) näytä sillä ikkunaa. Testit: `overlay-close.test.ts`, `overlay.rs`.
- **30.12.2026: pohjat nimen tooltipissä hintapaneelissa** (tekijän 0.3.47): hiiri esineen nimen päällä näyttää saman
  lajin pohjat, oma merkittynä, kuten modinäkymässä. Testi: `bases-tooltip-view.test.ts`.
- **Käännökset**: LazyTrader 2:n omat 199 tekstiä myös espanjaksi, venäjäksi, koreaksi ja perinteiseksi kiinaksi (`src/i18n-es.ts`, `i18n-ru.ts`, `i18n-ko.ts`, `i18n-zh-Hant.ts`, lohko "LazyTrader 2's own texts"). `i18n-sources.test.ts`:n kolme ohitettua testiä ovat taas päällä.
- **Skannerin nimet**: valuuttojen nimet haetaan ensin ohjelman mukana tulevasta pelidatasta (`src-tauri/src/exchange/names.json`, 1838 nimeä RePoE:sta; `scripts/build-exchange-names.mjs`), ja vasta sitä uudemmat tunnisteet kauppasivun kuvista. 540 nimetöntä markkinaa → 0. Aja skripti uudestaan, kun patch tuo uusia valuuttoja.
- **Kirjanlukija (Alt+X), jäsennin 7**: kurssi ja määrä äänestetään erikseen, ja kuusi lukemaa käänteisillä väreillä lisää. Mittaus 12 kuvalla: 79 % → 86 % tasoista, 0 väärin hyväksyttyä.
- **Rauhallisempi hintapaneeli** (`TradePanel.vue`): ylhäällä vain Similar, Exact, Base only ja **More filters**. Valikossa ovat pohja, harvinaisuus, item level, vaadittu taso, socketit, tilat, Levelling sekä Tick all / Untick all; käytössä oleva suodatin näkyy aina. Min ja max ovat yhtenä parina, rivien välissä on ohut viiva, ja DPS-erittely sekä nykyinen arvo näkyvät vihjeessä. Tunnistamattomalla esineellä kaikki suodattimet näkyvät kuten ennen.
- **Fractured-rollien haku**: fractured-modi haetaan kauppasivun `fractured.`-tunnisteella (ennen `explicit.`, joka löytää rollin fractured tai ei). Rivin **◈ Fractured** -nappi poistaa vaatimuksen; rivi näkyy aina ja on valittuna aluksi tieristä riippumatta (fractured-modia ei voi vaihtaa, joten huonokin vaikuttaa hintaan). Myös Advanced Trading saa oikean tunnisteen.
- **Hintahaku: laatu, Spirit ja vahinkorivien keskiarvo (30.12.2026).** (1) Normal- ja Magic-pohjan laatu
  yli 20 % on suodattimena valmiiksi päällä (Item Quality ≥ 24); muilla se on tarjolla More filters -valikossa.
  Säännöt ja nimet tekijän 0.3.61:stä (`src/item/exceptional.ts`), jotta yhdistäminen on helppo. (2) Sceptren
  Spirit luetaan kaikilla kielillä ja haetaan trade-sivun omalla suodattimella. (3) Vahinkorivit ilman
  Adds-sanaa ("Allies in your Presence deal 1 to 66 added…", Thorns) haetaan keskiarvolla kuten trade-sivu
  vertaa; ennen haettiin pienempi luku. Testit: `src/item/trade-quality-spirit.test.ts`.
- **30.12.2026: tekijän 0.3.62 yhdistetty** (`origin/main` 952f6ce, haara `paivitys-0.3.62`). Tarkistettu ennen kääntämistä: ei uusia riippuvuuksia, ei näppäinten lähetystä peliin, ei uusia verkko-osoitteita.
  - Tekijältä mukaan: trade-sivun kirjautumisen korjaukset, waystonen haku tierin ja tilastojen mukaan, Lineage-gemien poe.ninja-hinta, uniquen oma Corrupted-tila haun alussa, sama ehto lähetetään vain kerran, Alt-värit pelin tooltipissä, Expedition-huhut, gear scoren potentiaali, implicit-merkinnät, uudet Wealth-välilehdet, tunnistamattoman magic-esineen item level.
  - Meidän omat pidetty: hintapaneelin ulkoasu ja More filters, Fractured-haku, sceptren Spirit, vahinkorivien keskiarvo, tunnistamattoman uniquen näkymä, sokettien haku kokonaismäärällä, kirjanlukija ja skanneri.
  - Tekijältä jätetty pois: yhteinen "Minimum values" -liukusäädin (testi `minimum-values-view.test.ts` poistettu), tilojen pudotusvalikot, maksuvaluutan valinta. Tekijän testejä mukautettu näihin eroihin.
- **31.12.2026: pääikkunan nasta muistetaan** (`src/main-window-pin.ts`, `TitleBar.vue`): kiinnitetty ikkuna pysyy pelin päällä
  myös ilmaisinalueelle sulkemisen ja uudelleenkäynnistyksen jälkeen. Tekijän versiossa nasta nollautuu suljettaessa.
  Ilman nastaa klikkaus peliin sulkee ikkunan kuten ennen. Testi: `src/main-window-pin.test.ts`.
- **31.12.2026: crafting-pohjan vahinko- ja puolustusmodit hakuun** (`trade.ts`, `presetPicks`): Magic-esine item levelistä 65
  haetaan modeilla eikä DPS:llä. Esim. T3 increased Physical Damage jäi silloin kokonaan pois hausta. Nyt suuremman
  vahinkolajin ja puolustusten modit ruksataan tieristä riippumatta. Testi: `src/item/trade-crafting-damage.test.ts`.
- **31.12.2026: kauppasivun hakujen tahti** (`src-tauri/src/trade.rs`, `PACE`): haut, listausten lataukset ja exchange-haut lasketaan
  yhteen, enintään 6 / 10 s, 12 / 30 s ja 18 / 60 s. Lyhyt tauko (yhteensä enintään 10 s) odotetaan ja sanotaan paneelissa, pidemmästä
  tulee laskuri. Syy: sivu esti haut 10 minuutiksi (429 ilman rajoja), vaikka sen ilmoittamat rajat eivät olleet täynnä. Rajat ovat omia
  arvioita. Tällainen esto pysäyttää nyt kaikki kolme pyyntölajia. Uniquen "Any roll" -haku lähtee vain **See the price** -napista
  (korvaa kohdan 8 automaattisen haun). Search prices -napista poistettu vanha vihreä väri. Testit: `any-roll-view.test.ts`, `trade.rs`.
- **31.12.2026: gemin level, quality ja socketit suodattimina** hintahaussa (`gem-trade.ts` `GemWants`, `TradePanel.vue` `gemFilters`): gemin omat arvot
  ruksattuina alussa, puuttuvat ruksaamatta (20 / 20 / 5). Level haetaan tasan, muut vähintään. Tukigemeillä vain ne, jotka kopiossa näkyvät.
  Gemin hakua ei löysennetä itsestään. Paneelin nappien omat vanhat värit poistettu (peittivät teeman). Suodattimien ruksit näkyviin ja valitsemattomat himmeiksi (slate-teema antoi kaikille valitun reunan). Testi: `gem-filters-view.test.ts`.
- **31.12.2026: Bulk Exchange ilman kirjautumista** (401): paneeli kertoo, että sivu vaatii kirjautumisen, ja antaa napin asetukseen (`heavy:exchange`, `trade.rs`, `listing.ts`).
- **31.12.2026: gemien kysytyt hinnat muistissa** (`gem-asking-price.ts`): enintään 5 ex vuorokauden, muut tunnin (tekijällä 10 min), myös uudelleenkäynnistyksen yli (localStorage `lazytrader2.gem-prices`). Yli 10 min vanhan hinnan ikä näkyy.
- **31.12.2026: tekijän 0.3.63 yhdistetty** (`origin/main` 80688dd, haara `paivitys-0.3.63`). Tarkistettu ennen kääntämistä: ei uusia riippuvuuksia eikä
  ohjelmalle uusia verkko-osoitteita; peliin lähetetään näppäimiä edelleen vain esineen kopiointiin. Uutta: kun kopiointi epäonnistuu, Windowsilta kysytään,
  onko peli käynnissä järjestelmänvalvojana (ei pääsyä pelin muistiin). Klikkaus gemin hintanappiin jää ohjelmalle eikä mene peliin.
  - Käyttäjän päätökset: hinnat suodattimien viereen, gemien hinnat napista, teemaksi Stained slate (vaihtuu kerran Stained glassista).
  - Hintapaneeli on edelleen meidän; sen tulokset siirtyvät tekijän sivusarakkeeseen (`pricesTo`, `placing`). Tunnistamattoman uniquen näkymä
    pysyy yhdessä sarakkeessa (`stacked`). Testit: `src/prices-beside.test.ts`.
  - Poistettu oma gemien automaattihaku (`gem-rewards.ts`) ja sen asetus "Also search the gems without a level": tekijän "See the price" -nappi korvaa ne.
  - Jätetty edelleen pois: "Minimum values" -liukusäädin ja tekijän `rarityFilter`.
- **1.1.2027: tekijän 0.3.64 yhdistetty** (`origin/main` 142785f, haara `paivitys-0.3.64`). Tarkistettu ennen kääntämistä: ei uusia riippuvuuksia,
  ei telemetriaa eikä julkaisuversioon uusia verkko-osoitteita; ikkunaoikeuksia poistui (uusi vain `open_by_itself`).
  - **Mukaan:** ikkunat lataavat vain oman koodinsa, venäjä/korea/kiina ladataan vasta tarvittaessa (pelin omat nimet nyt `i18n-game.ts`),
    kevyempi tyhjäkäynti, uusi liiga huomataan tunnissa, päivitystarkistus kerran päivässä ohjelman ollessa auki, Windows-käyttäjänimi
    pois lokista, Wealth tallentaa myös täyteen muistiin.
  - **Ensikäynnistys** (`SetupView.vue`): kieli, pikanäppäimet, kokeile. Näkyy kerran kaikille, myös päivittäjille; ei aukea pelin päälle.
    Hintanäkymän valinta poistettu (3 vaihetta, tekstit muutettu kaikille kielille).
  - **Ei otettu: hintahaun simple view.** Poistettu `PriceVerdict`, `PriceViewSwitch`, `ViewPicture`, `simple-rows`, `suggested-price` ja asetus
    `trade.view`. TradePanel ja TradeSettings = meidän. Tekijän `simple`/`brief`-propsit jäivät käyttämättöminä NinjaPriceen ja TradeListingsiin.
  - **Ritual-hinnat** (`src/ritual`, `src-tauri/src/ritual`): vain kehitysversiossa (`debug_assertions` / `import.meta.env.DEV`), testi `release.test.ts` vahtii.
  - mod-data.json: tekijän uudempi data + meidän `physicalRunes`.
- Koodi tarkistettu ennen kääntämistä: ei keyloggeria, telemetriaa eikä muuta haitallista.
  - Näppäimistö-hook (`hotkeys.rs`) lukee vain näppäinten vapautukset ja tallentaa näppäinkohtaisen
    kyllä/ei-bitin; mitään ei kirjata eikä lähetetä. Virustorjunta voi silti varoittaa.
  - Leikepöytä luetaan kerran per pikanäppäin, ja vain jos teksti alkaa `Item Class:`.
  - Ruudunluku (Alt+B) kaappaa vain peli-ikkunan ja käyttää Windowsin omaa OCR:ää, kuvaa ei lähetetä.
  - Verkkoyhteydet vain: pathofexile.com (trade-API), poe.ninja (hinnat),
    raw.githubusercontent.com (mod-data kerran päivässä, pelkkää JSONia; nyt oman repon haara `data`)
    ja GitHub-julkaisut (päivitys). Ylläpitäjän kopio lukee lisäksi repoe-fork.github.io:n
    (`version.txt`, pelin datan tuoreuden tarkistus).
  - POESESSID (valinnainen) salataan Windowsin DPAPI:lla ja lähetetään vain pathofexile.comiin.
  - README väittää ohjelman lukevan Client.txt-tiedostoa, mutta koodissa sitä ei lueta.
  - "Chat commands" (/hideout) rikkoo GGG:n "yksi painallus = yksi toiminto" -sääntöä;
    oletuksena pois päältä, älä laita päälle.

## Muutokset koodiin

1. **Support LazyPoe2 -palkki piilotettu** – `src-tauri/src/supporter.rs`: komento
   `supporter_status` palauttaa aina `true`. Palkki katoaa pääikkunasta, overlaysta ja
   Tietoja-sivulta. Commitoitu 19.12.2026 (ennen jakelua kavereille:
   jaetun ohjelman koodin pitää olla repossa). Lisenssi (GPL-3.0) sallii muokkauksen.

2. **Hintahaun parannukset (18.12.2026)**, commitoitu omaan haaraan **`paikallinen`**
   (ei mainiin, jotta tekijän päivitykset voi hakea mainiin ja yhdistää haaraan). Tiedostot:
   `src/item/trade.ts`, `src/item/parser.ts`, `src/components/TradePanel.vue`,
   `src/components/TradeSettings.vue`, `src/settings.ts`, `src-tauri/src/settings.rs`,
   `src/i18n.ts` (ranskannokset), `src/item/trade.test.ts` (testit).
   - **Harvinaisuus:** paneelissa "Only Normal / Magic / Rare items". Normal- ja Magic-itemillä
     oletuksena päällä (crafting-base hinnoitellaan eri tavalla kuin samat modit rarena), rarella pois.
   - **Vapaat prefixit/suffixit:** ryhmä "Open affixes", trade-sivun pseudo
     `# Empty Prefix/Suffix Modifiers`, min = oman itemin vapaat paikat. Vain Ctrl+Alt+C-kopiosta.
   - **Item level:** "Item level N or more", oletuksena päällä Normal- ja Magic-itemeillä (myös Alt+T).
   - **Tier-pohja:** asetus (Options → Price check → Modifier values searched) "Any roll of the
     same tier": min = tierin alaraja, totalit modiensa alarajoista.
   - **Socketit:** rivi "Sockets" (trade-filtteri `rune_sockets`), ei ruksattuna oletuksena.
   - **Listausten ikä:** asetus "Listed" (oletus: any time).
   - **Resistanssit:** asetus "Fire, cold and lightning resistances": oletuksena "any element",
     eli yksikin elementti haetaan `total Elemental Resistance` -totalina, eikä elementin modiriviä
     ruksata "Both"-tilassa (Similar). Chaos haetaan aina erikseen. "Same elements" = vanha tapa.
   - **Hinta-arvio** (`src/item/estimate.ts`): tulosten yllä "Estimate: ~X" = 5 halvimman lasketun
     listauksen mediaani poe.ninjan kursseilla, valuutan kuvakkeella; yksikkö Options → Prices
     -valinnoista (suurin, jota arvo on vähintään 1). Pois jätetään (himmennetty, "?"): sama myyjä
     uudestaan ja In Person -listaus alle puolet mediaanista. Näkyy vain, kun poe.ninja-hinnat päällä.
     **Näytetään myyjän näkökulmasta** (19.12.): "Top 5: X or less · cheapest Y · oldest Z" =
     viidenneksi halvimman lasketun listauksen hinta (sillä tai halvemmalla pääsee 5 halvimman
     joukkoon), halvin ja kauimmin myynnissä olleen ikä. Alle 5 listausta: "Only N listings:
     cheapest Y". Mediaania ei näytetä (käytetään yhä "not worth listing" -rajaan ja yksikön valintaan).
   - **Arvosarake listauksissa:** muussa valuutassa kuin arvion yksikössä olevan listauksen perässä
     "≈ X" = sen arvo arvion yksikössä poe.ninjan kursseilla, kuten arvio sen laskee. Syy: trade-sivu
     järjestää listaukset omilla kursseillaan, joten poe.ninjan mukaan halvempi listaus voi olla
     alempana (esim. "1 Divine" 30 c:n alapuolella, vaikka poe.ninjalla 1 div ≈ 19,7 c), eikä arvio
     täsmännyt näkyvään listaan.
   - **Saman myyjän listaukset yhdellä rivillä** (1.0.2): myyjän halvin listaus, perässä "×3" ja
     vihjeessä kaikki hänen hintansa. Arvio laskee myyjältä saman halvimman (ennen: ensimmäisen
     trade-sivun järjestyksessä).
   - **Ruksaus: tärkeät statsit aina, muut vain T1** (1.0.3): Similar ruksaa aina life- ja
     resistanssisummat, panssarin defencet, aseen total DPS:n ja suuremman physical/elemental
     DPS:n sekä modit, joilla ostajat hakevat (+skills, movement speed, spirit, spell damage, cast
     speed, attack speed, rarity, max ES; `IMPORTANT_MODS`/`importantRow` trade.ts:ssä). Muut modit
     vain T1 (Thorns T2 ei enää ruksaudu). Tekijän "T1–T2, muuten N parasta tieriä" -sääntö ja sen
     asetukset (tickTierMin/tickTier/bestTiers) eivät ole käytössä; asetusrivi piilotettu.
   - **Resistanssit "N × kukin vähintään X"** (1.0.3): "Any element" -tilassa summarivi
     "total Elemental Resistance" on korvattu rivillä "Elemental Resistance × 2, each": trade-sivun
     count-haku "vähintään N elementtiresistiä (fire/cold/lightning pseudo-summat), kukin ≥ heikoimman
     lattia" (`count` ja `labelVars` TradeRow:ssa, `rowName` TradePanelissa). Syy: summa löysi myös
     itemit, joissa yksi iso resisti ja pienet muut. Avain pysyy `t-pseudo.pseudo_total_elemental_resistance`.
     "Same"-tilassa jokainen elementti on oma rivinsä (tekijällä 2+ elementtiä yhdistettiin summaksi).
   - **Haun tila ja välimuisti** (1.0.3): nappi kertoo "Searching…" / "Fetching listings…", ja
     jos trade-sivu vastaa yli 3 s, napin alle tulee "The trade site is answering slowly…"
     (`timed` TradePanelissa). Saman itemin automaattinen haku (sama liiga, rastit ja listausmäärä)
     minuutin sisällä näytetään tallesta ilman pyyntöjä (`search-cache.ts`, merkintä "· saved", 30.12.2026 alkaen haun ikä);
     oma "Search prices" kysyy aina trade-sivulta. Syy: trade-sivu vastasi 19.12. noin 5 s per
     pyyntö (mitattu, ei rajoitusta päällä), eli hinnan haku kesti noin 10 s.
   - **Oma User-Agent** (1.0.3): trade-sivu, poe.ninja ja GitHub saavat
     `LazyTrader2/<versio> (github.com/teknotonppa/LazyTrader2)` tekijän tunnisteen sijaan
     (`user_agent.rs`, asetetaan käynnistyksessä tuotenimen mukaan).
   - **Listojen luettavuus** (1.0.4): listauksen ikä värillä (alle tunti vihreä, yli 2 vrk
     himmeä: "ei mene kaupaksi tällä hinnalla"); valuutasta vain ikoni (nimi hiiren alla);
     "Compared with" vain kutistetussa paneelissa. **Oma listaus** (tilinimi asetuksissa):
     tekijän versiossa omat listaukset piilotettiin, nyt ne näkyvät korostettuina ("You"), eivät
     laske Top 5:een (`own` estimate.ts:ssä), ja Top 5:n alla "Your listing: 25 · 6 cheaper than
     yours". Haetaan edelleen valittu määrä muiden listauksia; omat tulevat niiden lisäksi.
   - **Oma nimi teksteissä ja GitHub-pohjat** (19.12.): `t()` (i18n.ts, `ownName`) näyttää
     LazyTrader 2:ssa sovelluksen oman nimen kaikissa "LazyPoe2"-teksteissä ja "on GitHub" eikä
     "on Discord or GitHub", paitsi teksteissä, jotka puhuvat itse LazyPoe2:sta ({base},
     "newest LazyPoe2", "LazyPoe2's releases"). `.github/ISSUE_TEMPLATE`: tekijän keskustelu- ja
     lahjoituslinkit pois (config.yml), pohjien nimi LazyTrader 2 (näkyy GitHubissa seuraavan
     julkaisun pushin jälkeen).
   - **Hintahaku ei käynnisty uudelleen asetuksia tallennettaessa** (19.12.): TradePanelin `found`
     riippuu vain resistances-asetuksesta (`resistanceSearch`); ennen jokainen klikkaus
     Optionsissa teki uuden trade-haun taustalla ("Searching…" välähti).
   - **Admin: Currency Exchange -seuranta** (admin, 19.12.): pääikkunan admin-osio hakee GGG:n
     julkisen Currency Exchange -rajapinnan tuntitiedot paikalliseen SQLite-tietokantaan
     (`src-tauri/src/exchange/`, `src/exchange.ts`, `ExchangeScanner.vue`) ja näyttää niistä
     koosteen. Ei lue peliä. Tarkemmat muistiinpanot vain paikallisesti (docs/lazytrader/, ei
     versionhallinnassa). Uudet riippuvuudet: rusqlite (bundled), tokio (time) ja
     tauri-plugin-http:n gzip (pakatut lataukset). Tekijän tiedostoissa rekisteröinnit ja
     riippuvuudet: lib.rs, build.rs, capabilities/main.json, Cargo.toml/lock, MainView.vue, i18n.ts.
   - **Kurssit näkyviin** (19.12.): tulosmäärän perässä poe.ninjan kurssit ikoneilla
     "1 div = 20.2 c = 145 ex" (`rates`, `CurrencyMark` TradePanelissa), jotta näkee suoraan,
     onko 10 chaosta enemmän kuin 1 divine.
   - **Väljempi tasoraja** (19.12.): "Requires level ≤" on aluksi itemin taso + 10, kuitenkin
     enintään 64 (`LEVEL_SLACK`, `levelLimitFor` trade.ts:ssä), ja automaattinen löysennys poistaa
     sen ensimmäisenä, jos tuloksia on alle 3 (rank 0; tekijällä rajaa ei löysennetty). Syy: pelkkä
     itemin oma taso jätti liian vähän vertailukohtia (taso 28 -vyö: 4 tulosta).
   - **About ilman tekijän yhteystietoja** (LazyTrader 2): "The author in game" (tekijän
     pelinimi) ja "Discord server" (LazyPoe2:n Discord) piilotettu, jotta kaverit eivät kysy
     LazyTrader 2:sta tekijältä; "What's new" avaa omat julkaisut GitHubissa (tekijän muutoslista
     koskee LazyPoe2:n versioita). Maininta "based on LazyPoe2 … by andyanthoine" säilyy (GPL).
   - **Gear score pois hintatsekistä** (1.0.3): OverlayView ei anna TradePanelille gear score
     -sääntöjä eikä arvioita (pisteet, värit ja himmennys pois; hinta on hintatsekin asia). Item
     checkissä gear score toimii kuten tekijällä. Item check -asetuksista piilotettu hintatsekin
     väritys, listausten ulkoasuvalinnat ja itemityyppilistan "Price check" -sarake.
   - **Listaukset poe.ninjan arvon mukaan:** lista järjestetään halvimmasta alkaen poe.ninjan
     kursseilla (kuten arvio), ei trade-sivun järjestyksessä; arvion laskemat listaukset ovat siis
     ylimpinä. Ilman poe.ninja-hintoja järjestys on trade-sivun.
   - **Tiiviimpi paneeli (19.12., mallina Exiled Exchange):**
     - Basen, harvinaisuuden, item levelin, tasovaatimuksen ja socketien rajaukset ovat yhden rivin
       siruja (päällä = vihreä reuna); numeroa voi muokata sirussa.
     - DPS:ään tai totaliin jo laskettavat modit (ruksaamattomat) piilossa; "Show N counted modifiers".
     - Ei osio-otsikoita (WEAPON, PREFIXES…): ohut viiva ryhmien välissä, modin perässä pieni
       "implicit / prefix / suffix / rune". Tier-merkinnät vain modiriveillä, ei DPS/total-riveillä.
     - "▴ Collapse" piilottaa suodattimet, "▾ Filters (3 / 12)" avaa ne. Ei automaattisesti: rarella
       haluaa nähdä rivit heti haun jälkeen (kokeiltu ja poistettu 19.12.).
     - "Stats ignored" -siru (keltainen), kun yhtään modia tai statsia ei ole ruksattu: haetaan pelkkää basea.
   - **Ei item level -rajaa jeweleille, waystoneille eikä tableteille:** mod-datan mukaan kaikki niiden
     modit ovat level 1 (yksi tier), joten item level ei vaikuta siihen, mitä niihin voi rollata.
     Yleissääntö (`itemLevelMatters`, `src/item/possible-mods.ts`): ilvl-siru näkyy vain, jos jokin
     basen modi vaatii basen omaa leveliä korkeamman item levelin.
   - **Asetussivu karsittu (Options → Price check, 19.12.):** näkyvissä vain usein muutettavat
     (Listings, Listed, Modifier values searched, Not worth listing under), yksi rivi kukin; muut
     kokoon taitetun "Advanced"-osion alla, radionapit pudotusvalikkoina. Pitkät selitykset
     tooltipeissä (vie hiiri otsikon päälle). Tilinimi ja POESESSID omana kokoon taitettuna osionaan
     "Account and hideout travel".
   - **Yksitieriset modit omasta arvostaan:** tier-pohja ("any roll of the same tier") ei koske modia,
     jolla on basella vain yksi tier (kaikki jewel-modit): siinä "saman tierin alaraja" olisi mikä
     tahansa rolli, ja täydellinen 6(4-6) % haettaisiin ≥ 4:llä. Tierien määrä mod-datasta
     (`tierCount`, `src/item/possible-mods.ts`); jos riviä ei löydy (esim. ranskaksi), kuten ennen.
   - **Aseen rivit:** "Attacks per Second" (`aps`) ja "Critical Hit Chance" (`crit`, prosentteina),
     ei ruksattuina oletuksena.
   - **Luotettavuus ja "Compared with":** arvion perässä "reliable / fairly reliable / rough estimate"
     (tooltipissa syy): hyvä = väh. 20 tulosta, 5 listausta laskettu, hinnat 1,5× sisällä; heikko =
     alle 5 tulosta, alle 3 listausta tai 3× ero. Alla rivi siitä, mihin verrattiin (base tai tyyppi,
     harvinaisuus, tasot, ruksatut rivit trade-sivun tapaan "# to maximum Life ≥ 80"), haun hetkeltä.
   - **Automaattinen löysennys:** itemin ensimmäinen haku, alle 3 tulosta → haetaan uudestaan ilman
     vähiten hintaan vaikuttavaa rajausta (implicit → vapaat paikat → socketit/APS/crit → item level
     → sama base → sama harvinaisuus → huonoimman tierin modi), enintään 2 lisähakua; totaleihin,
     defenceihin, DPS:ään ja uniqueihin ei kosketa. Paneelissa "Few results: searched again without …"
     ja Undo. Käsin painettu "Search prices" ei löysennä. Asetus Options → Price check (oletus päällä).
   - **Profiilit, valitaan itemin mukaan** (19.12.: välilehdet ja asetus "Profile at first" poistettu,
     koska rarelle Sell ja Levelling olivat jo sama haku):
     - Rare / Unique → **Sell** = asetukset sellaisenaan (+ tasoraja alle 65, ks. alla).
     - Normal / Magic, ilvl ≥ 65 (`CRAFTING_ILVL`) tai item, jolle item level ei merkitse (jewel)
       → **Crafting base** = sama base ja harvinaisuus,
       ilvl ≥ oma, vapaat paikat ruksattuina, modit modeittain (ei totaleina), ei tasorajaa.
     - Normal / Magic, ilvl < 65 → **Levelling** = requires level ≤ itemin taso, kaikki baset ja
       harvinaisuudet, ei ilvl- eikä vapaiden paikkojen rajausta.
     Rajaukset voi edelleen muuttaa ruksista. Koskee myös Alt+T:tä.
   - **Sell ja levutustavara:** jos item vaatii alle tason 65 (`LEVELLING_LEVEL` tiedostossa
     `src/item/trade.ts`), Sell ruksaa "Requires level N or less". Syy: tällaisen itemin ostaja on
     levuttaja, eikä hänelle kilpaile korkeamman tason tavara. Esim. 300 pDPS:n 2H-miekka (req 54) oli
     ilman rajaa ~4 c (vertailussa tuhansia endgame-miekkoja), rajan kanssa ~20 c. Vähintään 65:n
     itemeihin Sell ei rajaa tasoa, Crafting base ei koskaan.
   - **"Ei kannata myydä":** arvio alle rajan (Options → Price check, oletus 2 ex, 0 = pois) →
     keltainen huomautus.
   - **Löysennysnapit:** 0 tulosta → nappi jokaisesta päällä olevasta rajauksesta; painallus poistaa
     sen ja hakee uudestaan (yksi haku per painallus).

   - **Oletukset (kriittisen läpikäynnin jälkeen):** arvot tier-pohjasta (`tierFloor: true`), totalit
     "Total" (oli "Both"), implicit ruksataan "kaikki saman tyypin baset" -haussa vain, jos sen arvo
     on rollattu (ei esim. "Bejewelled"), vapaat paikat ruksataan vain Magic-itemeillä (rarella rivi
     näkyy, ei ruksattuna). Exact ruksaa edelleen kaiken. Syy: tarkka arvo + Both vertasi vain yhtä
     hyviin tai parempiin itemeihin, ja arvio tuli liian korkea. Huom: jo tallennettu asetus
     (esim. `"totals": "both"` settings.jsonissa) ei muutu itsestään.

3. **Paremmat asebaset levuttaessa** (`src/item/bases.ts`): ei-unique-aseen näkymässä DPS-rivin alla
   "Base level N · better: X lvl M +P% …" = enintään 3 myöhemmin tippuvaa samanlaista basea, joista
   jokainen hakkaa kovempaa (basen fyysinen DPS ilman modeja). Runeforged/Runemastered/[DNT] pois.
   Jokaisen basen tooltipissa APS, crit ja basen fyysinen DPS.
   Panssareille sama rivi defence-arvoista: verrataan vain saman luokan ja saman defence-yhdistelmän
   baseihin, hybrideissä prosentti on defence-arvojen kasvun keskiarvo; tooltipissa defence-arvot.
   Piilotettavissa: Options → Overlay → "Better bases (levelling)".
   - Korjattu jo ennestään kaatunut testi "searches a rune's local stats…": fixturet ovat tällä koneella
     CRLF-muodossa (git core.autocrlf), testi etsi pelkkää `\n`:ää.

4. **Iron Rune -esikatselu hintatsekissä (20.12.2026)**: aseella, jossa on tyhjiä rune-socketteja,
   DPS-rivien alla valinta "Runes: None · 2× Lesser Iron · … · 2× Perfect Iron" ja jokaisen
   kappalehinta poe.ninjasta. Valinta laskee Physical DPS- ja Total DPS -rivit uudestaan
   (merkintä "with 2× … · now N") ja haku käyttää niitä; oletus None, valinta ei käynnistä hakua
   eikä nollaa rasteja, uusi esine palauttaa Nonen. Presetit ja loosening-haun peruminen pitävät
   rune-arvot. Runejen prosentit RePoE:sta (`physicalRunes` mod-datassa, `npm run data`; ladattu
   tekijän mod-data ei sisällä kenttää, joten paketin arvot pysyvät seuraavaan käännökseen asti).
   Tyhjät socketit = socketit − runet. Peli näyttää saman statin runet yhtenä summarivinä: Iron
   Runet lasketaan rivin arvosta (yksi 14–20 %, kaksi 28–40 %, esim. 36 % = kaksi); muut rivit
   yhtenä runena (kaksi samaa resistanssirunea näyttää yhdeltä, kaksirivinen rune kahdelta).
   DPS-rivin merkintä lyhyt ("+2× Greater Iron"), koko teksti hover-tekstissä. Puuttuvat socketit basen maksimiin asti (kaksikätiset aseet ja
   body armour 2, muut 1; `maxSockets`, Maxrollin crafting-opas 12/2026) lasketaan mukaan
   Artificer's Orbeina: valinta esim. "2× Greater Iron" + "+ 2× Artificer's Orb" ja sen hinta.
   Vain rare- ja unique-aseille (normal/magic hinnoitellaan
   crafting-baseina). Ei korruptoiduille, mirrored-/sanctified-esineille, tavalliselle
   Ctrl+C-kopiolle eikä tunnistamattomille (aseen oma increased-prosentti ei näy niistä).
   Suunnitelma: `docs/lazytrader/rune-dps-esikatselu.md`.

5. **Levelling-kytkin ja kokonaislukuaskeleet hintatsekissä (20.12.2026)**:
   - Sirurivillä "Levelling"-kytkin (tallentuu asetukseen `trade.levelFilter`, Rustissa
     `level_filter`, oletus `"levelling"`). Päällä kuten ennen: alle tason 65 vaativille esineille
     "Requires level ≤" -raja alussa. Pois (`"never"`): rajaa ei laiteta millekään esineelle, ei
     myöskään Levelling-profiilin (normal/magic, ilvl < 65) kautta; sirusta voi yhä laittaa käsin.
     Kytkimen vaihto päivittää myös auki olevan esineen rajan, ei käynnistä hakua.
   - Min/max-kenttien ja liukusäätimen askel (`inputStep`): avoimet slotit, socketit ja
     kokonaislukuina rullaavat modit 1, ennen 0,1 kaikille alle 10:n arvoille. Desimaalimodit,
     APS, crit ja muut mitatut arvot alle 10: 0,1; 10:stä ylöspäin 1 kuten ennen.

6. **Pelin data ilman uutta versiota (20.12.2026)**:
   - **Tarkistus:** ylläpitäjän kopio (`settings.admin`) vertaa kerran vuorokaudessa RePoEn peliversiota
     (`repoe-fork.github.io/poe2/version.txt`, Rust-komento `repoe_version` komennon `upstream_release`
     vieressä) käytössä olevaan dataan. Jos RePoE on uudempi, pääikkunassa on ilmoitus "Admin: the game data
     is out of date…", ja ohjelma hakee samalla heti uusimman julkaistun datan (ei vasta vuorokauden
     päästä), joten ilmoitus poistuu heti julkaisun jälkeen. `scripts\julkaise.ps1` varoittaa (ei estä), jos julkaisun data on vanha.
   - **Jakelu:** ohjelma lataa mod-datan oman repon haarasta `data` (`teknotonppa/LazyTrader2`, siellä
     vain `mod-data.json`; osoite `VITE_MOD_DATA_URL` tiedostossa `.env.lazytrader`). Tekijän LazyPoe2-
     käännökset käyttävät edelleen tekijän osoitetta. Jo asennetut 1.0.3-kopiot lukevat tekijän repoa
     seuraavaan julkaisuun asti.
   - **`scripts\julkaise-data.ps1`:** `npm run data`, testit, datan commit haaraan `paikallinen`, sitten
     pelkän datatiedoston commit väliaikaisella indeksillä (työhakemisto ja oikea indeksi eivät muutu)
     GitHubin haaraan `data` ja varmuuskopio `varmuus`-remoteen (myös `data`-haara). Jos GitHubin data
     on jo RePoE:n uusinta peliversiota, skripti ei tee mitään (`-Pakota` julkaisee silti, esim. liigan
     alussa kauppasivun statien vuoksi). Peliversion pitää olla versionumero (ei "unknown"); testien
     epäonnistuessa datatiedosto palautetaan. `-KuivaAjo` näyttää, mitä pushattaisiin. Haaran `data`
     ensimmäinen push GitHubiin vain käyttäjän luvalla.
   - Kehitystila (`scripts\dev.ps1`, `npm run dev`) ei lue `.env.lazytrader`:ia: se lataa tekijän dataa.

7. **DPS-rivit selkeämmiksi (20.12.2026)**: aseella, jossa on vain fyysistä vahinkoa, ei näytetä
   Total DPS -riviä (sama luku kuin Physical DPS näytti kahdelta pDPS-lukemalta); Physical DPS
   edustaa sitä (`alsoTotal`: asetus "aina rastita Total DPS" rastittaa sen, ja "my gear"
   -vertailu käyttää sitä kokonais-DPS:nä). Muuten Total DPS -rivin perässä erittely, esim.
   "(383 phys + 161 fire)" (fyysinen kuten rivillä näkyy, runet ja laatu mukana; elementit
   eriteltyinä, kun kopio kertoo ne, muuten "elemental"; chaos erikseen).
   - 1.0.5: korjattu 1.0.4:n virhe, jossa erittelyn `<span v-if>` oli rivin nimen `v-if`/`v-else`
     -parin välissä: `v-else` parittui erittelyyn, ja laskettujen rivien nimi näkyi kahdesti
     ("Armour: 298Armour"). Vue ei varoita tästä (templaatti on kelvollinen).

8. **Uniquen "Any roll" -hinta (20.12.2026)**: uniquen hintatsekissä oman haun jälkeen toinen haku
   pelkällä nimellä (sama myyntitapa ja ikä, ei rolleja, ei tasorajoja), 10 halvinta listausta;
   rivi "Any roll: cheapest X · N listed" arvion alla (poe.ninjan arvoilla, epäilyttävät pois kuten
   päähaussa). Kertoo hinnan alarajan, johon omat rollit lisäävät. Kerran esinettä kohden, ei
   jos päähaku oli jo pelkällä nimellä; virhe (esim. pyyntöraja) jättää rivin pois. Kaksi
   pyyntöä lisää kauppasivulle uniquea kohden.

9. **Trial-avaimien hinta (20.12.2026)**: Inscribed Ultimatum (Trial of Chaos) ja Barya (Djinn Barya,
   Test of … Barya; Trial of the Sekhemas) eivät ole poe.ninjassa eivätkä pörssissä, vaan
   kauppasivun tavallisessa haussa. `isTrialKey` (parser.ts) tunnistaa ne luokasta tai nimestä;
   parser lukee `Area Level` ja `Number of Trials`. Hintahaku: tyyppi + rivi "Area Level" (misc-
   filtteri `area_level`, min = oma taso, ei prosenttialennusta), ei harvinaisuus- eikä
   korruptiorajausta. Trialien määrälle ei ole kauppasivulla filtteriä: listausriveillä näkyy
   "10 trials · niv. 80" (taso vain, jos eri kuin oma). Esinenäkymässä ei affiksirivejä,
   "Simple copy" -varoitusta eikä valuuttapalkkia, vaan "Area Level 73 · 7 trials".
   `canPriceCheck` (gem-trade.ts) hyväksyy trial-avaimet, ja overlay avaa niille hintahaun suoraan
   (OverlayView: `priceFirst`), koska craftattavaa ei ole.

10. **Overlay ei enää leikkaudu (20.12.2026)**: ikkunan korkeus sovitettiin vain, kun komponentti
    lähetti layout-tapahtuman; myöhään ilmestyvä sisältö (esim. "The trade site is answering
    slowly…" 3 s jälkeen) jäi ikkunan alle ja alareuna leikkautui. OverlayView seuraa nyt paneelin
    lapsielementtien kokoa (`ResizeObserver`, uudet lapset `MutationObserver`illa) ja sovittaa
    ikkunan, kun luonnollinen korkeus eroaa ikkunasta. Ei raahauksen aikana eikä 1 s sisällä
    käyttäjän omasta koon muutoksesta (zoom seuraa silloin leveyttä).

11. **Numerolaatikot (20.12.2026)**: `src/components/NumberBox.vue` hintahaun riveillä (min/max) ja
    siruissa (Item level, Requires level, Sockets): selaimen pikkuruiset spin-napit korvattu
    isommilla ▲▼-napeilla (eivät vie näppäimistöä peliltä), ja ensimmäinen klikkaus valitsee koko
    numeron, joten kirjoitettu luku korvaa vanhan ("25" → klikkaa, kirjoita "80").
    Enter laatikossa hyväksyy luvun, antaa näppäimistön takaisin pelille ja tekee haun.

12. **Kirjoittaminen ei sulje overlayta (20.12.2026)**: klikkaus peliin, kun overlay-laatikossa
    kirjoitetaan (tai 0,5 s sen jälkeen), vain lopettaa kirjoittamisen: overlay pysyy auki, kunnes
    kursori palaa siihen tai seuraava klikkaus ulkopuolelle sulkee sen. `overlay.rs`:
    `OverlayState.typing`/`typing_ended` (`overlay_keyboard` asettaa), `watch_cursor` `kept_open`;
    `OverlayView.onBlur` ei sulje, jos kirjoitettiin.
    **21.12.2026 korjaus:** kun näppäimistö annetaan takaisin pelille (esim. klikkaus overlayn
    tyhjään kohtaan numerolaatikon jälkeen), Windowsissa ei hetken (~0,1 s, nähty "Record a
    problem" -raportissa) ole mikään ikkuna edessä, ja `watch_cursor` sulki overlayn syyllä
    "focus left the game". Nyt `focus_left_game` ei laske sitä lähdöksi kirjoittamisen aikana eikä
    0,5 s sen jälkeen (`keyboard_handover`); testi `keyboard_handover_is_not_focus_leaving_the_game`.

13. **Any roll -rivin valuuttakuvake (20.12.2026)**: oli täysikokoinen (kokoraja vain arvion ja
    listausten kuvakkeilla); nyt kaikki `.prices`-osion `.money`-kuvakkeet tekstin kokoisia.
   Testit: `src/item/trial-key.test.ts`.

14. **Selkeämpi esinenäkymä (21.12.2026)**, `src/components/ItemView.vue`:
    - "Your gear is saved by hand…" -selitys ei enää näy jokaisessa itemissä: se on
      "This is my gear" -napin hover-tekstissä (ja vertailussa kuten ennen).
    - Valuutan hinta yhtenä lukuna, ensimmäisessä valitussa yksikössä ("0.25 ex"); kaikki
      yksiköt hover-tekstissä.
    - Normal-itemin otsikko pelkkä "Prefixes"/"Suffixes" ("0/0 full" pois). Kun yksi valuutta
      lisää, listan otsikko on sen nimi: "Orb of Transmutation can add (8)".
    - "Can add" -lista todennäköisyyden mukaan (suurin ensin, tasatilanteissa pelin järjestys);
      rivit, joiden todennäköisyys on tuntematon (?), viimeisenä ja himmeinä.
    - Tier-sarakkeessa paras tier ("T2"), jonka arvo näytetään; kaikki tierit hover-tekstissä.

15. **Armourin rune-esikatselu (21.12.2026)**: kuten aseiden Iron Rune -esikatselu (kohta 4), mutta
    panssareille. Iron Runet antavat armouriin "N% increased Armour, Evasion and Energy Shield"
    (Lesser 14, Iron 16, Greater 18, Perfect 20 %). Hintatsekin defence-rivien (Armour, Evasion,
    Energy Shield) alla rune-valinta; rivin arvo = haettu arvo (Q20) × (100 + oma increased + runet)
    / (100 + oma increased). Oma increased lasketaan itemin kaikista paikallisista
    "#% increased/reduced <puolustus>" -riveistä, hybridit ja jo socketoidut runet mukaan lukien.
    Socketteja: body armour 2, muut 1 (`maxSockets`); puuttuvat = Artificer's Orb. Vain Rare ja
    unique, ei korruptoitu, ei simple copy. Data: `physicalRunes`-riveillä uusi kenttä `defences`
    (build-mod-data.mjs lukee sen RePoE:n augments-datan Armour-kategoriasta; bundled
    mod-data.json päivitetty samalla, `generatedAt` ennallaan). Testit: `trade.test.ts`
    "armour rune slots", fixture `rare-helmet-es.txt` (Kamasan Tiara: 279 ES → Perfect Iron
    Runella 20 %:n qualityllä 371).

16. **Admin: Currency Exchangen kirjan luku ruudulta (21.12.2026, kokeellinen)**: vain admin-kopiossa
    pikanäppäin Alt+X (Exchange auki, Alt pohjassa) lukee kirjan yhdellä kuvalla Windowsin OCR:llä ja
    näyttää sen overlayssa vain luettavaksi; epävarmat rivit yliviivattuina syineen. Kuva ja tulos
    tallentuvat paikallisesti (`%LOCALAPPDATA%\com.lazytrader2.app\exchange-captures`, enintään 100
    merkitsemätöntä; valinta pääikkunan admin-osiossa) OCR:n tarkkuuden mittausta varten. Koodi:
    `src-tauri/src/exchange/book*.rs`, `src/components/BookView.vue`. Yksi luku per painallus (GGG:n
    sääntö, sama lukulippu kuin Alt+B:llä); peliin ei lähetetä mitään. Asetuksiin uusi
    `shortcuts.bookRead` (Alt+X) ja `saveBookCaptures`; latauksessa vaihtoehtoinen bookRead nollataan,
    jos se on sama kuin pää (`settings::migrate`). Muille kuin adminille ei näy eikä varaa näppäintä.
    Luku hylkää mieluummin kuin arvaa: useampi OCR-lukema per sarake ja rivi, jotka äänestävät, ja
    hinnat tarkistetaan skannerin tallentamaa markkinahintaa vasten (ilman sitä kirjaa ei hyväksytä).
    Mittaustyökalu: `book_accuracy`-testi (`--ignored`), merkityt kuvat paikallisesti, ei gitissä.
    Samalla skannerin nimiluettelo nimeää tasolliset valuutat (Greater/Perfect, `names.rs`), kun
    ne löytyvät kauppasivun datasta yksiselitteisesti.

17. **Market-paneeli (1.1.2027, odottaa kokeilua pelissä)**: pääikkunan Market-nappi, kaikille
    (Alt+X-kirjanluku ja skanneritaulukko edelleen vain admin-kopiossa). Budjetti (Exalted ja kulta) sisään, ehdotus ulos; hinnat GGG:n julkisesta
    tuntirajapinnasta Refreshillä. Ei lue peliä eikä tee tilauksia: ne tekee aina pelaaja. Koodi:
    `src/components/FlipPanel.vue`, `src/flip-plan.ts`, `src/exchange-items.ts`, komento
    `exchange_flips` (`src-tauri/src/exchange/`). Kultamaksut ja kuvakkeet tiedostossa
    `src/data/exchange-items.json`; patchin jälkeen `node scripts/build-exchange-items.mjs`.
    Myyntihinta on enintään viimeisimmän yhteisen tunnin hinta (`sell_price_last` / `sellPriceLast`), myös kun ero kasvaa
    ostohinnan laskusta. Testit: `flip-plan.test.ts`, `scan.rs`.

18. **Suomenkielinen käyttöliittymä (1.1.2027, odottaa oikolukua ja kokeilua pelissä)**: `src/i18n-fi.ts`,
    valitaan kielivalikosta (Auto ei valitse sitä). Modit, esineet, valuutat ja pelitermit jäävät
    englanniksi, koska pelissä ei ole suomea (`gameLanguage`, `src/i18n-game.ts`). Sanasto: modi, rolli,
    pohja, hintahaku, kauppasivu, listaus; tier, prefix, suffix, socket, quality englanniksi. Yhdistäessä
    tekijän uudet tekstit pitää kääntää myös tänne: `src/i18n-sources.test.ts` luettelee puuttuvat.

19. **Runeshape-sarakkeen "Hae kaikki" (1.1.2027, odottaa kokeilua pelissä)**: yksi painallus hakee listan gemit jonossa,
    yksi kerrallaan `trade.rs`:n tahdilla (`PACE`, noin 3 gemiä 10 sekunnissa). Yksittäiset painallukset menevät samaan jonoon
    eivätkä peru toisiaan. Enintään 35 s odotus jatkuu itsestään; pidempi odotus, virhe tai listan sulkeutuminen tyhjentää jonon.
    Koodi: `LabelsView.vue` (`searchQueue`), `LabelColumn.vue` (`all`). Experimental-sivun ohjeteksti korjattu.
    Testit: `labels-gem-price-view.test.ts`, `price-column-view.test.ts`.

20. **poe.ninjan hinnat päivittyvät itsestään (1.1.2027, odottaa kokeilua pelissä)**: pääikkuna katsoo minuutin välein hintojen iän
    ja hakee yli tunnin vanhat uudelleen, kun peli on käynnissä (`keepPricesFresh`, `src/prices.ts`; komento `game_running`).
    Iän mukaan eikä tasatunnein, jotta kaikki kopiot eivät hae yhtä aikaa. Myös ruudun luku (Runeshape-lista) pyytää uudet hinnat;
    näkyvä lista ei odota niitä. Testit: `prices.test.ts`, `runeshape-labels-view.test.ts`.

21. **Runeshape-sarakkeen ulkoasu (1.1.2027, odottaa kokeilua pelissä)**: jokainen laatikko osoittaa nuolella riviinsä ja kertoo palkinnon nimen
    ja levelin. Hinnat samassa yksikössä, pyynnöt merkillä ≈, alkuperäinen valuutta pienellä; listausten määrä vain alle 10:llä. Kallein korostuu
    (myös pyyntihinta, asetus "screenReadBest"), vähintään 5 ex kirkkaana. Well of Souls -sarake ennallaan. Koodi: `LabelColumn.vue` (`Line`),
    `LabelsView.vue` (`lines`, `columnPrice`), `labels.rs` (`name`, `worth`). Testi: `price-column-view.test.ts`.

22. **Varallisuuden virheilmoitus liian matalasta pelistä (1.1.2027)**: neuvoo suurentamaan ikkunan (`wealth.rs`), ja edellisen lukukerran
    keltaiset huomautukset ovat piilossa virheen ajan (`WealthPanel.vue`). Raja pysyy 1080:ssä: pienennetyillä julkisilla kuvilla 982 px:ssä
    26 % määristä jäi lukematta ja 950 px:ssä tuli yksi väärä. Testit: `wealth.rs`, `wealth-error-view.test.ts`.

23. **Wraeclast-teema ja hintahaun uusi ulkoasu, vaihe 1 (1.1.2027)**: uusi teema `wraeclast` (`theme.ts`, `theme.css`,
    `wraeclast.css`, `settings.rs`), vanhat teemat ennallaan. Hintahaku on sama `TradePanel.vue`: `neat` muuttaa vain
    piirtämisen, hakukysely tulee samoista riveistä. Uutta: hintayhteenveto (`priceSummary`), järjestys Cheapest/Newest,
    suodattimien määrä, myyjän online-piste. Testit: `trade-panel-wraeclast-view.test.ts` (sama haku molemmilla ulkoasuilla).
    Yhdistäessä: tekijän muutokset `TradePanel.vue`n pohjaan, `.neat`-tyylit ovat tiedoston lopussa.

24. **Runeshape-sarake Wraeclast-tyyliin (1.1.2027)**: ohuet reunat, kulta vain kalleimmalla, "poe.ninja" vain otsikossa
    (`LabelColumn.vue`, `LabelsView.vue`, vain tässä teemassa). Kaikissa teemoissa: uncut gem ilman leveliä saa rivin
    "ei hintaa" tyhjän aukon sijaan (`runeRewards`, `rune-prices.ts`).

25. **Pääikkuna ja esineen modit Wraeclast-tyyliin (1.1.2027)**, vain tässä teemassa (`neat`): välilehdet yläpalkissa
    (`TitleBar.vue`, `MainView.vue`), tukinappi GGG-tekstin rivillä (`DonateBar.vue`), tekstitesti, modidatan versio ja adminin
    Currency Exchange -lista asetusten alla. `ItemView.vue`: iso gear score (`GearScore.vue` `big`), rollit modin perässä
    (`src/item/mod-rolls.ts`), merkit sanoina, vain sopivat valuutat ja "Näytä kaikki" modien ja lisättävien modien välissä,
    Quality ja socketit nappina (`UtilityCrafts.vue`). Haku, laskenta ja säännöt ennallaan.

26. **Hintahaun korjaukset pelikokeilun jälkeen (1.1.2027)**, vain Wraeclast-teemassa: mediaani isoimpana, selitysrivit yhtenä
    rivinä (loput hiiren alla, `summaryDetails`; `SearchAge.vue` `brief`), listauksissa pelkkä ↗, myyjän koko nimi avatussa
    rivissä, ominaisuuksien nimet kokonaan, piste tierin vierestä pois ja tiiviimpi pohja (`--dense`, `wraeclast.css`).

27. **Hintahaun listaukset tiiviimmiksi (1.1.2027)**, vain Wraeclast-teemassa: rivit noin 29 px, gear score -laatikot yhtä leveät,
    "Ei kannata listata" -esineen listaukset napin takana (`listFolded`, raja `minWorth`), yksi hinta kun kaikki pyytävät samaa
    (`onePrice`), minimikentän numero keskellä ja nuolet sen päällä hiiren alla.

28. **Haku vaatii osan modeista, ei pudota niitä (1.1.2027)**, kaikissa teemoissa: kun esineen ensimmäinen haku löytää alle 3,
    vähintään kolmesta ruksatusta modista riittää ensin 3/4 (4 → 3, 6 → 5) ja vasta sitten puolet (vähintään 2; 4 → 2, 6 → 3) `count`-ryhmänä; hinta on silloin aina "karkea arvio" (`atLeast`, `atLeastOf`,
    `canShareCount` / `trade.ts`; `keepAtLeast` / `TradePanel.vue`). Implicit, itemtaso ym. jäävät pois ensin kuten ennen, 1–2 modia
    vanhalla tavalla. Voimassa Kumoa-painallukseen tai uuteen esineeseen asti, myös kun arvoa muuttaa.

29. **Teema "Wraeclast, yönsininen" (1.1.2027)**, `wraeclast-night`: sama asettelu kuin Wraeclastissa, vain pohjat ja viivat sinisinä
    (`theme.css`, `--glow-rgb`). Kumpikin tunnistetaan yhdestä paikasta: `wraeclastLook` (`theme.ts`), CSS `[data-theme^="wraeclast"]`.

## Oma nimi ja päivitykset (19.12.2026)

- **Nimi LazyTrader 2**, tunniste `com.lazytrader2.app`, exe `lazytrader2.exe` (`tauri.local.json`).
  Asetukset omassa kansiossaan `%APPDATA%\com.lazytrader2.app` (kopioitu kerran vanhasta
  `com.lazypoe2.app`:sta, joka jäi ennalleen). Tekijän asennusohjelma ei siis voi korvata tätä
  versiota eikä sen asetuksia. Näkyvä nimi: ikkunat ja ilmaisinalue (Rust lukee `productName`:n),
  otsikkopalkki ja About (`.env.lazytrader` → `src/app-name.ts`). Ilman `tauri.local.json`:ia
  (tekijän tapa kääntää) kaikki on ennallaan "LazyPoe2".
- **Omat päivitykset** (19.12.2026, versiosta 1.0.0): LazyTrader 2 päivittyy itse omista
  julkaisuistaan (`https://github.com/teknotonppa/LazyTrader2`, `tauri.local.json`: osoite ja
  julkinen avain). Se asentaa vain omalla avaimella allekirjoitetun version, joten tekijän
  LazyPoe2-päivitys ei voi asentua siihen. Päivityskoodi on tekijän omaa, vain nimi vaihdettu.
  Oma versionumerointi (`version` tiedostossa `tauri.local.json`); About näyttää myös, mihin
  LazyPoe2-versioon tämä perustuu.
- **Admin-osio** (vain ylläpitäjän koneella: `"admin": true` asetustiedostossa käsin): About-sivulla
  "Check the newest LazyPoe2" ja ilmoitus pääikkunassa, kun tekijältä on tullut uusi LazyPoe2
  yhdistettäväksi. Tarkistus käynnistyessä ja kerran vuorokaudessa; lukee tekijän julkisen
  `latest.json`:in (`src-tauri/src/upstream.rs`, `src/upstream.ts`), ei asenna mitään.
- **Linkit** (GitHub page, Send feedback, virheilmoitus) osoittavat omaan repoon
  (`.env.lazytrader`); maininta alkuperäisestä tekijästä About-sivulla ja README:ssä.
- **Oma ikoni** (silmä): lähdekuva `icons-lazytrader-src/` (alkuperäinen JPG ja siitä tehty
  läpinäkyvä 1024 px PNG), ikonisarja `src-tauri/icons-lazytrader/` (`npx tauri icon`),
  otsikkopalkin kuva `src/assets/lazytrader-icon.png`. Tekijän `icons/` ennallaan.
- **Asennettu omaan kansioonsa** `%LOCALAPPDATA%\LazyTrader 2`, kuvakkeet Käynnistä-valikossa ja
  työpöydällä, poisto Windowsin asetuksista kuten muillakin ohjelmilla.
- **Git:** pushaus tekijän repoon estetty (`origin`-pushin osoite `EI_PUSHATA_TEKIJALLE`); haku toimii.

## Kääntäminen

Tarvitaan Node, Rust (cargo) ja Visual Studion C++-työkalut; kaikki löytyvät tältä koneelta.

```powershell
cd D:\PROJEKTIT\LazyPoe2
npm ci
npx tauri build --config tauri.local.json
```

- `tauri.local.json` kytkee päivitystiedostojen allekirjoituksen pois: se vaatisi tekijän
  yksityisen avaimen, ja ilman sitä käännös kaatuu loppuvaiheessa.
- `tauri.local.json` antaa myös oman nimen (yllä) ja kääntää käyttöliittymän tilassa `lazytrader`.
- Sulje ohjelma ensin (ilmaisinalueen kuvake → Quit; ruksi vain piilottaa ikkunan).
- Tulos: `src-tauri\target\release\bundle\nsis\LazyTrader 2_<versio>_x64-setup.exe`. Asenna se
  (korvaa edellisen asennuksen, asetukset säilyvät):

  ```powershell
  Start-Process "src-tauri\target\release\bundle\nsis\LazyTrader 2_0.3.27_x64-setup.exe" -ArgumentList /S -Wait
  ```

  Käynnistys Käynnistä-valikosta tai työpöydältä (LazyTrader 2). Pelkkä exe on myös
  `src-tauri\target\release\lazytrader2.exe`, mutta käytössä on asennettu.
- Lahjoituskoodit eivät toimi omassa käännöksessä (avain ei ole repossa); sillä ei ole väliä,
  koska palkki on piilotettu koodissa.

## Julkaisu kavereille

1. Nosta `version` tiedostossa `tauri.local.json` (1.0.0 → 1.0.1 …).
2. Kirjoita muutokset suomeksi tiedostoon `JULKAISU.md` (näkyy päivitysilmoituksessa).
3. Commitoi ja sulje LazyTrader 2 (Quit).
4. `scripts\julkaise.ps1`: testit, allekirjoitettu käännös, `latest.json`, koodi GitHubiin
   (`github`-remote, haara `paikallinen` → `main`) ja GitHub-julkaisu. Avain:
   `%USERPROFILE%\.tauri\lazytrader2-updater.key` (ei repossa).

**Pelkkä data (ei uutta versiota):** kun pääikkunan admin-ilmoitus sanoo pelin datan olevan vanha tai liiga/patch vaihtuu, aja `scripts\julkaise-data.ps1` (ensin voi kokeilla `-KuivaAjo`). Se päivittää mod-datan GitHubin haaraan `data`, ja asennetut ohjelmat hakevat sen vuorokauden sisällä; versionnosto ja JULKAISU.md eivät tarvita.

## Uuden version haku tekijältä

Omat muutokset ovat haarassa `paikallinen`. Ylläpitäjän LazyTrader 2 (admin) kertoo, kun
tekijältä on tullut uusi LazyPoe2.

1. `git fetch origin`
2. **Tarkista muutokset ennen kääntämistä**: `git log -p 142785f..origin/main` – erityisesti
   `src-tauri/`, `package.json`, `Cargo.toml`, `tauri.conf.json`, `capabilities/` ja
   `.github/workflows/`. Päivitä yllä oleva commit-tunniste tarkistetun version tunnisteeseen.
3. Kokeiluhaara: `git checkout -b paivitys-<versio> paikallinen` ja `git merge origin/main`.
   Ristiriidoissa: tekijän bugikorjaukset mukaan, omat ratkaisut pidetään, kun ne tekevät saman.
   Ristiriidat todennäköisimmin tiedostoissa `src/item/trade.ts` ja `src/components/TradePanel.vue`.
4. Testit (`npm test` PowerShellissä, `cargo test` kansiossa `src-tauri`), käännös, kokeilu pelissä.
5. Kun toimii: `git checkout paikallinen` ja `git merge paivitys-<versio>`; sitten julkaisu yllä.

## Varmuuskopio

Kaikki haarat historioineen on varmuuskopioitu toiselle levylle (git-remote `varmuus`); polut ja
ohjeet ovat koneen omassa tiedostossa `PAIKALLINEN-KONE.md`, jota ei commitoida.
