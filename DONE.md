# DONE – mi van kész és mi van hátra

Élő oldal: https://vaktorsamuel-dot.github.io/repulos-jatek/
Repó: https://github.com/vaktorsamuel-dot/repulos-jatek
(Utolsó frissítés: 2026-12-26. A játékot böngészőben én nem próbáltam ki, csak Node-szkriptekkel és buildel ellenőriztem; a böngészős tesztet te csinálod.)

## KÉSZ

### 1. lépés – repülés
- Vite + Cesium (Google 3D csempék a Cesium ion ingyenes csomagján) + Three.js, GitHub Pages telepítés.
- Automatikus repülés: kapu → hátratolás → gurulás a kifutóra → felállás → felszállás → utazás → süllyedés → leszállás → gurulás a kapuhoz.
- 3 kameranézet (külső, pilótafülke, ülés), időgyorsítás (T), ugrás a leszállásig (L), grafikai szintek (Alacsony/Közepes/Magas).
- NaN/hibás érték elleni védelem: a gép az utolsó jó helyén marad, a játék nem áll le; a gép csak a kifutó talajmagasságának megmérése után jelenik meg.
- Irányhiba-teszt (`npm run direction:check`), repülés-teszt (`npm run sim:check`).
- Javítva: a kapu és a gurulóút a reptér termináljai felőli oldalon van (korábban mindig jobbra, ami tükrözött oldal volt).
- Javítva: a leszállási beállás minden útvonalon a kifutó közepére ér földet (mind a 420 útvonalpár ellenőrizve, max. ~5 m eltérés).

### 2. lépés – terminál és beszállás
- Bejárható terminál: nagy főbejárat, előtér (fák, padok, autók), check-in csarnok, biztonsági ellenőrzés, csarnok boltokkal és váróval, móló, ajtók, útlevél-ellenőrzés (érkezéskor), kijárat.
- **8 számozott kapu (A1–A8)** utashíddal; a többi kapunál más légitársaságok gépei állnak (A320, 737-800, A350, egyszerű kódból készült modellek); a saját kapu és a saját check-in kiemelve.
- **8 légitársasági check-in pultsor** (3 pult/légitársaság) névtáblával, indulási tábla (idő, légitársaság, úticél, járat, pult, kapu, állapot), a saját járat kiemelve; a tábla adatai egyeznek a valódi pulttal és kapuval.
- Járható utastér és pilótafülke, leülés a helyre, szabad körbenézés.
- Minden reptéren ugyanaz a belső, csak a feliratok, járatok és kapukiosztás változik.
- Önállóan viselkedő utasok: sorban állás a check-in pultoknál és a biztonságnál (valódi sorok, előrelépés), váróban leülés, kapunál várakozás, időnkénti beszállás, folyamatos utánpótlás; érkezéskor sor az útlevél-ellenőrzésnél, kijárat felé indulás. Kerülgetik egymást és a játékost.
- Ütközésvizsgálat (`npm run terminal:check`), mindkét üzemmódra.

### 3. lépés – menü és hangok
- Főmenü: indulás, cél, légitársaság, gép, grafika, hang.
- Nyitóképernyő (forgó földgömb), kék téma, jobb oldali irányítás-panel (H), a gép bejáratánál álló oszlop eltávolítva.
- Hangok kódból: hajtómű, szél, gurulás, terminálzaj, lépések, csengők, bemondás (magyar hang).

### 4. lépés – adatok
- **10 légitársaság** festéssel (közelítő színek, logó nélkül): Wizz Air, Ryanair, easyJet, Emirates, Qatar Airways, American Airlines, Air France, British Airways, Turkish Airlines, Iberia.
- **19 reptér + Budapest + London = 21 reptér**: FCO, MUC, CDG, MAD, BCN, ATH, IST, DXB, AUH, PVG, SIN, HND, SYD, JFK, LAX, MIA, SCL, GRU, JNB (kifutók: OurAirports nyílt adat).
- **Géptípusok:** A320 és Boeing 737-800 rövid útra, Airbus A350 hosszú útra (4500 km fölött); a menü automatikusan átvált.
- Kívülről minden reptér a valódi Google 3D térkép; belül közös terminál.

### Kezdés bármelyik szinttől
- A menüben „Kezdés innen” lista (9 szint): reptér előtt, check-in után, biztonság után, kapunál, ülésben, utazómagasságban, leszállás előtt, célreptér terminálja, célreptér kijáratnál.
- **Játék közben a J billentyű** (vagy a bal oldali gomb) ugrást ad a szintek között: előre azonnal, visszafelé újraindulással az adott szintről. (Ezt élőben még nem próbáltam ki.)

### Kiegészítők
- `FORRASOK.md`: minden forrás (jelenleg csak az OurAirports nyílt adata; letöltött modell/textúra/hang nincs).
- Repülés- és terminál-ellenőrző szkriptek a `scripts/` mappában.

## HÁTRA

1. **A belső fotórealisztikus kidolgozása** (jóváhagyásra vár):
   - Microsoft Rocketbox figurák (MIT, ~12 db, kb. 400–450 MB letöltés, a játékban ~20–30 MB), saját kódból készült járás/állás/ülés animációval.
   - Poly Haven (CC0) padló-, fal- és mennyezet-anyagok, 1 beltéri HDRI, tükröződő padló.
   - Közepes/Alacsony grafikán egyszerűbb változat, hogy M2-n 30 FPS maradjon.
   - A letöltés előtt a pontos fájllistát és méreteket kiírom; a forrásokat a `FORRASOK.md`-be és a `CREDITS.md`-be írom.
2. **Valódi külső modellek a gépekhez:** csak az A320-nak van (ideiglenes, saját készítésű) modellje; a 737-800 és az A350 ugyanazt használja a saját méretére nagyítva. Valódi modell letöltése előtt javaslat + licenc + jóváhagyás kell.
3. **Légitársasági festés a repülő gép külső modelljén:** most csak a kapunál álló egyszerű gépeken látszik, a saját gép modelljén nem.
4. **Reptér-egyediség kívülről:** a kívülről látható világ a Google 3D térkép, de a terminál előtere közös. Ha reptérenként külön homlokzat is kell referenciafotók alapján, az külön, nagy munka.
5. **A kapu pontos helye:** a kapu pozíciója a reptér vonatkoztatási pontjából számolt közelítés, nem valódi állóhely-adat; ha nem a terminál előtt áll, reptérenként finomítható.
6. **A J ugrás és a visszaugrás** böngészős kipróbálása (te tesztelsz), az esetleges hibák javítása.
7. Függő döntések: az irányhiba (fordított mozgás) ügyében nincs visszajelzés (melyik nézet/fázis/reptér); a CLAUDE.md „a játékot ne publikáld” sora ellentmond a GitHub Pages-nek (módosítást felajánlottam, nem tettem meg).
