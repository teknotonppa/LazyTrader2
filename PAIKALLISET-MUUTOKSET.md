# LazyPoe2 – paikallinen versio

Tämä kansio on klooni projektista https://github.com/andyanthoine/LazyPoe2, käännetty itse
lähdekoodista. Tähän tiedostoon on kirjattu, mitä paikalliseen versioon on muutettu ja miksi.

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
- Koodi tarkistettu ennen kääntämistä: ei keyloggeria, telemetriaa eikä muuta haitallista.
  - Näppäimistö-hook (`hotkeys.rs`) lukee vain näppäinten vapautukset ja tallentaa näppäinkohtaisen
    kyllä/ei-bitin; mitään ei kirjata eikä lähetetä. Virustorjunta voi silti varoittaa.
  - Leikepöytä luetaan kerran per pikanäppäin, ja vain jos teksti alkaa `Item Class:`.
  - Ruudunluku (Alt+B) kaappaa vain peli-ikkunan ja käyttää Windowsin omaa OCR:ää, kuvaa ei lähetetä.
  - Verkkoyhteydet vain: pathofexile.com (trade-API), poe.ninja (hinnat),
    raw.githubusercontent.com (mod-data kerran päivässä, pelkkää JSONia) ja GitHub-julkaisut (päivitys).
  - POESESSID (valinnainen) salataan Windowsin DPAPI:lla ja lähetetään vain pathofexile.comiin.
  - README väittää ohjelman lukevan Client.txt-tiedostoa, mutta koodissa sitä ei lueta.
  - "Chat commands" (/hideout) rikkoo GGG:n "yksi painallus = yksi toiminto" -sääntöä;
    oletuksena pois päältä, älä laita päälle.

## Muutokset koodiin

1. **Support LazyPoe2 -palkki piilotettu** – `src-tauri/src/supporter.rs`: komento
   `supporter_status` palauttaa aina `true`. Palkki katoaa pääikkunasta, overlaysta ja
   Tietoja-sivulta. Muutos on **commitoimaton** työpuussa (`git diff` näyttää sen).
   Lisenssi (GPL-3.0) sallii muokkauksen omaan käyttöön.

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

## Muutokset asetuksiin (ei koodia)

- **Automaattinen päivitysten tarkistus pois**: `checkUpdates: false` tiedostossa
  `%APPDATA%\com.lazypoe2.app\settings.json`. Muuten ohjelma tarjoaisi tekijän valmiiksi
  käännettyä versiota, joka korvaisi tämän itse käännetyn (ja jota ei ole tarkistettu).
  Mod-datan päivittäinen haku GitHubista on edelleen päällä (vain dataa).

## Kääntäminen

Tarvitaan Node, Rust (cargo) ja Visual Studion C++-työkalut; kaikki löytyvät tältä koneelta.

```powershell
cd D:\PROJEKTIT\LazyPoe2
npm ci
npx tauri build --config tauri.local.json
```

- `tauri.local.json` kytkee päivitystiedostojen allekirjoituksen pois: se vaatisi tekijän
  yksityisen avaimen, ja ilman sitä käännös kaatuu loppuvaiheessa.
- Sulje LazyPoe2 ensin (ilmaisinalueen kuvake → Quit): käynnissä olevaa exeä ei voi korvata.
- Tulos:
  - `src-tauri\target\release\lazy-poe2.exe` – ajetaan suoraan, ei asennusta
  - `src-tauri\target\release\bundle\nsis\LazyPoe2_<versio>_x64-setup.exe` – asennusohjelma
- Lahjoituskoodit eivät toimi omassa käännöksessä (avain ei ole repossa); sillä ei ole väliä,
  koska palkki on piilotettu koodissa.

## Uuden version haku tekijältä

Omat muutokset ovat haarassa `paikallinen`; `main` pidetään tekijän versiona.

1. `git stash` (talteen supporter.rs-muutos, joka on yhä commitoimaton)
2. `git checkout main` ja `git pull`
3. **Tarkista muutokset ennen kääntämistä**: `git log -p 90ac06e..main` – erityisesti
   `src-tauri/src/`, `package.json`, `Cargo.toml`, `tauri.conf.json` ja `.github/workflows/`.
   Päivitä yllä oleva commit-tunniste tarkistetun version tunnisteeseen.
4. `git checkout paikallinen` ja `git merge main` (omat muutokset tekijän uuden version päälle;
   ristiriidat todennäköisimmin tiedostoissa `src/item/trade.ts` ja `src/components/TradePanel.vue`)
5. `git stash pop` (supporter.rs-muutos takaisin; jos tulee ristiriita, tee sama muutos käsin)
6. Käännä yllä olevalla ohjeella.
