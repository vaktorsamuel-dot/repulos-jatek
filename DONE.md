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
- **Géptípusok (pontosan 3):** Airbus A320, Airbus A380, Boeing 777. Bármelyik légitársasággal, bármelyik úton választható. A 737-800 és az A350 kikerült.
- Kívülről minden reptér a valódi Google 3D térkép; belül közös terminál.

### Kezdés bármelyik szinttől
- A menüben „Kezdés innen” lista (9 szint): reptér előtt, check-in után, biztonság után, kapunál, ülésben, utazómagasságban, leszállás előtt, célreptér terminálja, célreptér kijáratnál.
- **Játék közben a J billentyű** (vagy a bal oldali gomb) ugrást ad a szintek között: előre azonnal, visszafelé újraindulással az adott szintről. (Ezt élőben még nem próbáltam ki.)

### Kiegészítők
- `FORRASOK.md`: minden forrás (jelenleg csak az OurAirports nyílt adata; letöltött modell/textúra/hang nincs).
- Repülés- és terminál-ellenőrző szkriptek a `scripts/` mappában.

## Legutóbbi lépés (1. lépés – hibák és gépek)
- Géptípusok: A320, A380, Boeing 777 (737-800 és A350 törölve). Az A380 és a 777 ideiglenesen az A320 ideiglenes modelljét használja a saját méretére nagyítva; az utastér közös. Mind a 420 reptérpár × 3 géptípus (1260 kombináció) hibátlanul leszáll.
- CLAUDE.md: a „ne publikáld” sor javítva (a GitHub Pages publikálás engedélyezett, a token nem kerülhet a repóba).
- A beillesztett kérésben a hibalista helye üres maradt („[mit, melyik reptéren…]”), ezért konkrét hibát nem tudtam javítani. Írd meg, mit találtál (melyik reptér, nézet, fázis, irány), és javítom.

## Legutóbbi lépés (2. lépés – Rocketbox, kiterjesztve az egész terminálra, ellenőrzésre vár)
- A játékos közelében (kb. 18 m-en belül) a legközelebbi emberek egyszerű alakját csontvázas **Microsoft Rocketbox** figura váltja fel (járás, álldogálás, ülés a Rocketbox saját animációival). A távolabbiak egyszerű alakok maradnak. Mindenhol: előtér, check-in csarnok, biztonság, csarnok, móló, váró.
- Figurák száma grafikai szintenként: Alacsony 12, Közepes 28, Magas 40. Közepes grafikán 28 animált figura; ennek a gépigénye Node-ban elhanyagolható (~1 ms/kocka a JS oldalon), a tényleges FPS-t te mérd a MacBook Airen (cél: 30).
- Csak 3 különböző Rocketbox arc/ruha van (Female_Adult_01, Male_Adult_01, Male_Adult_02), ruhaszín-eltéréssel. Több különböző figura (a 12-es terv) letöltést igényel; ha kérsz többet, előbb kiírom a listát.
- Továbbra is érvényes: a saját pultnál a dolgozó, a sétáló férfi és a padon ülő férfi külön Rocketbox figura (az első próbából).
- Nem készült el: tükröződő padló, Poly Haven anyagok, HDRI.
- Ha a figurák nem látszanak: nyisd meg a konzolt, „Rocketbox” figyelmeztetés lesz benne; a böngésző gyorsítótára miatt érdemes keményen frissíteni (Cmd+Shift+R).

## 3. lépés – gépek és légitársasági festés (ellenőrzésre vár)
- A320 és A380: valódi, kis poligonszámú modell (amvlab, CC BY 4.0). A játék futás közben átfesti a légitársaság színeire: törzs, farok (farokszín + kiegészítő sáv/ív), díszcsík az ablakok alatt, a légitársaság neve a törzsön.
- Logók és emblémák (Emirates kalligráfia, BA Speedmarque, Ryanair hárfa stb.) védettek, ezeket nem másoltam; a festés a színeket és a mintát közelíti.
- Az A380-nál a textúra egyetlen oldalt tartalmaz, ezért az egyik oldalon a felirat tükörben látszhat.
- Boeing 777: ideiglenesen az amvlab Boeing 787 modellje (CC BY 4.0), átfestve; a valódi 777 még hiányzik. Ha a Sketchfab-ról letöltött GLB-t `public/models/b777.glb` néven beteszed és az `aircraft.json`-ban átírod a modellt, az kerül be.
- Sorok: az utasok a check-in, biztonság, útlevél és beszállás során gyorsabban haladnak (rövidebb kiszolgálási idők, a kapuknál gyakoribb beszállási ablak).

## Terminál belseje (ellenőrzésre vár)
- Hibajavítás: a kapunál álló saját gép iránya (X-előre modell oldalra állt), festés a kapunál is, a szomszédos gépek szárnyvége nem érhet össze (ha nincs hely, üres állóhely).
- Fotótextúrák (Poly Haven, CC0): padló (nagy kőlapok), fal (beton), pultok (márvány); normál- és érdességtérképpel.
- Tükröződő padló a check-in csarnokban és a nagy csarnokban (Közepes: 384 px, Magas: 768 px, Alacsony: nincs). Fele sebességgel frissül, hogy az FPS ne essen vissza.
- Fénycsíkok a mennyezeten, nagy ablakok az égbolttal a check-in csarnok oldalfalán.
- Bútorok (Poly Haven, CC0): váró-sarkok fotelekkel és asztalokkal a csarnok szőnyegén, székek a kávéházban, kávékocsi, „csúszós a padló” táblák. Alacsony grafikán nem töltődnek be. Reptéri sorpad, korlát, szkenner és check-in pult nincs ingyenes forrásban, ezek a dobozos modellek maradtak.

## Betöltés gyorsítása és a frissítési hiba (ellenőrzésre vár)
- Hiba: egy visszafelé ugrás után az oldal címében `?autostart=1` maradt, ezért frissítéskor (F5) kimaradt a menü. Most az `autostart` egyszeri: beolvasás után törlődik a címből. A kezdő szint sem öröklődik: frissítés után a „reptér előtt” az alap.
- Felmérés: a Cesium-motor (6 MB, gzippel kb. 1,5 MB) és a Google csempék a nagy tételek; a Cesium csak repüléskor rajzolt, így a csempék a repülés kezdetén kezdtek töltődni. A bútorok textúrái 7,4 MB-ot tettek ki, a terminál-textúrák 3,9 MB-ot.
- Térkép: előbb durva (3× nagyobb megengedett hiba), a repülés kezdetén élesedik a grafikai szint szerinti értékre; a Magas grafika élessége megmaradt.
- Előtöltés: a terminálban töltés közben a program a háttérben (másodpercenként kétszer, láthatatlanul) a felszállási és a célreptér csempéit is betölti.
- Tömörítés: bútor-textúrák 512 px, terminál-textúrák újratömörítve: a közzétett fájlok 19,3 MB-ról 9,8 MB-ra csökkentek. A GitHub Pages a szövegfájlokat (js, gltf) magától tömöríti.
- Késleltetett betöltés: a Rocketbox figurák 1,2 mp, a bútorok 2,5 mp után töltődnek, hogy a terminál előbb megjelenjen.

## Menü-bővítések (ellenőrzésre vár)
- Az elavult „A380 és a Boeing 777 később jön” szöveg a menü aljáról törölve.
- **Útvonaltérkép:** repülés közben az **N** billentyű nyitja/zárja (Esc is zár). Teljes képernyő, Mercator-vetület, rács, az út (a megtett rész teli, a hátralévő szaggatott), a gép helye iránnyal, hátralévő táv és idő, magasság és sebesség. Az Irányítás panelben szerepel. Partvonalak nincsenek (ahhoz külön, jóváhagyott letöltés kellene: Natural Earth, közkincs).
- **Utasnapló:** a menüben az „Utasnapló” gomb. Befejezett utak, összes km, meglátogatott repterek, repterenként egy pecsét. A böngészőben (localStorage) mentődik. Csak az érkezésig végigrepült út számít a km-be és a pecsétekbe. Ha ugrást használtál (L, J a levegőben, vagy a levegőből kezdett szint), az út külön listában szerepel „ugrással” jelzéssel, és nem számít bele. A „Napló törlése” gomb a panel alján van.
- **Név és ülés:** a menüben megadható a neved és az ülés (A–F betű, 1–30. sor). A név és az ülés a beszállókártyán látszik, a célképernyőn az ülés a tényleges hely: a megadott soron lehet leülni, és a repülés közben abból a pozícióból nézel körül (jobb oldali ülésnél a jobb ablak, a középső és a folyosói ülésnél a törzs belsejéből, az ablak felé nézve a külső nézet).
- Az „Ugrás” (J) a visszafelé ugráskor megtartja a nevet és az ülést.

## Napszak, időjárás, turbulencia (ellenőrzésre vár)
- Menü: napszak (reggel, dél, naplemente, éjszaka), időjárás (tiszta, felhős, eső, köd), külön turbulencia-kapcsoló. A menü kiírja a becsült helyi napidőt az indulásnál és az érkezésnél.
- A napszak a **célreptéren, helyi napidő szerint** értendő: a repülés órája úgy indul, hogy megérkezéskor a célon a választott napszak legyen (ősz-napéjegyenlőségi dátummal, hogy mindenhol ~12 óra legyen a nappal). A nap a repülés alatt végigjárja a pályát, ezért az indulásnál egy hosszú úton más lehet a napszak.
- A Google csempék fotók, a fény és az árnyék bele van sütve, ezért a napszakot színezéssel oldottam meg: sötétítés, kékes éjszaka, meleg naplemente; felhős/eső/köd: szürkítés, borult égbolt és távolsági köd. Kívülről, a pilótafülkéből és az ülésből is ugyanez látszik.
- Eső: hang, ferde esőcsíkok a képen, sötétebb, szürkébb táj, enyhe rázkódás. Turbulencia: dübörgés és recsegés, a gép pózát (dőlés, bólintás, függőleges mozgás) hullámzó rázza, az utastér rétege is rezeg.
- Éjszaka az utastér fényei (lámpasor és megvilágítás) 80%-ig halványodnak.
- Nem valósítható meg szépen, ezért nincs: éjszakai városfények és kivilágított ablakok (a textúrákban nincsenek), a sütött árnyékok követése, önálló felhőalakzatok (a „felhős” borult, szürke ég), esőcseppek az ablaküvegen.

## Poggyász (ellenőrzésre vár)
- Check-innél a bőröndöd (véletlen szín, négyjegyű címke) a pult szalagjára kerül és legurul a nyíláson; a toast megmondja a színét és a címkeszámát.
- Érkezéskor az útlevél-ellenőrzés után poggyászkiadó áll forgó szalaggal (lécek mozognak), 15 bőrönddel (köztük két hasonló színű a tiéd mellett), körülötte várakozó utasokkal. A saját bőröndöt a színről és a címkeszámról ismered fel, E-vel veszed fel; másé nem vehető fel (a játék megmondja, mi a tiéd). Amíg nincs meg, a kijáratnál nem engednek ki.
- Szintek: új „9 · poggyászkiadó” szint, a kijárat 10. A check-in utáni kezdőszinteknél és előre ugrásnál a bőrönd leadottnak számít (az érkezéskor ott kering). A „kijárat” szintre ugrás a bőröndöt felvettnek veszi. Visszafelé ugrás újraindítja a játékot, új bőrönddel.
- Nem készült: a bőrönd nem látszik a gép poggyásztartályában (nincs rakodás).

## Futómű, fékszárnyak, fények és földi szolgálat (ellenőrzésre vár)
- **Vizsgálat:** az amvlab modellek egyetlen összefüggő hálók, nincs bennük külön futómű, fékszárny vagy lécek (az A320-nál csak a hajtómű különálló rész). Nem mozgathatók, ezért kódból készült kiegészítő elemekkel oldottam meg (`src/flight/aircraftParts.js`, `glbBuilder.js`); nem kellett letöltés.
- **Futómű:** orrfutó és főfutók (A380: szárny- és törzsfutók, 777: hatkerekű forgóvázak). A felszállás után behúzódik, süllyedéskor 330–450 m között kinyílik, a földön végig kint van. A gép modelljét emeltem (`liftM`), hogy a hajtóművek a kerekeken álljanak.
- **Fékszárnyak és lécek:** a gép fázisa és sebessége szerint: felszálláskor és nekifutáskor részben, emelkedéskor sebesség szerint behúzódnak, leszálláshoz sebességgel arányosan kinyílnak, kifutásnál teljesen.
- **Fények:** navigációs (piros bal, zöld jobb, fehér farok), villogó (strobe, kettős villanás), piros beacon (hajtóműindítástól), leszálló fények (3000 m alatt, nekifutás, kifutás) és gurulófény. Éjszaka fényesebbek, nappal halványabbak.
- **Földi szolgálat a kapunál** (`groundOps.js`, `groundModels.js`): tankautó tömlővel a szárnyhoz, poggyászvonat (vontató és három megrakott kocsi), szalagos rakodó a teherajtónál, rudas hátratoló vontató és négy földi dolgozó. A kapuállás 25 mp-ről 50 mp-re nőtt: közben a rakodó, a poggyászvonat és a tankautó elhúzódik a gép útjából, a vontató odagurul, a hátratolásnál ténylegesen a géphez kapcsolva tolja, a végén (8 mp-es pihenő) leválik és elhúzódik, a dolgozó vele megy.
- Nem készült: földi szolgálat az érkezési kapunál és a terminálból látható gépeknél; a kiegészítők formája egyszerűsített (nem fényképszerű).

## Vezetett kézi repülés (ellenőrzésre vár)
- **P**: váltás kézi vezetés és robotpilóta között (alapból robotpilóta). A váltás sima: kézi módban az eltérések 0-ról indulnak, visszaváltáskor a gép fokozatosan visszatér az útvonalra.
- Kézi mód: W/S emelkedés/süllyedés, A/D kanyar, Shift/Z gáz fel/le, B futómű, V fékszárny (0→1→2→teljes), K a kis térkép nagyítása. A gép a **tervezett útvonalra épül** (nincs szabad repülés, nincs teljes fizika): a játékos eltéréseket ad az útvonal fölé egy folyosón belül (marad ±300 m / ±250 m utazásnál, a leszállásnál a küszöb felé ±24 m-ig szűkül), a szélénél a gép finoman visszaterel.
- Felszállás: a gép a vonalon gurul, a felemelést W-vel te végzed (a felemelkedési sebesség ~85%-ától). Ha nem húzod fel, magától felemelkedik. Leszállás: a letételt te végzed (a terv alapja a siklópálya), a végén pontszám (puhaság 50, tengelytől való eltérés 30, hossz 20; −10 fékszárny nélkül). Rossz megközelítésnél (nincs kint a futómű, túl magas/alacsony, túl gyors, nincs a tengelyben, túl nagy süllyedés, túlfutás) **átstartolás**: egyenesen emelkedik, majd a gép a leszállási útvonal elejére áll (ez egy ugrás).
- Kis térkép a sarokban, iránymutató nyíl + rövid utasítás („Emelkedj”, „Fordulj balra”, „Engedd ki a futóművet”…), „itt kellene lenned” zöld pont a terv szerinti helyen. Az útvonaltérkép (N) háttere valódi világtérkép (Natural Earth II, a Cesium csomagból, nincs új letöltés), kézi módban a valódi gép és a terv szerinti pont külön látszik.
- Időgyorsítás és L/J ugrás működik; kézi módban a talaj közelében (900 m alatt) az időgyorsítás automatikusan 1×.
- Fájlok: `src/flight/manual.js`, `src/ui/minimap.js`, `src/ui/worldmap.js`.

## Térkép-háttér, pilótafülke körbenézés, utastér-részletek (ellenőrzésre vár)
- Nyitóképernyő: a forgó földgömb a valódi Natural Earth II világtérképet kapja (a Cesium csomagból, nincs új letöltés); a térkép betöltéséig a régi kódból rajzolt gömb látszik.
- Pilótafülke (2): egérhúzással és nyilakkal körbe lehet nézni; a fülke kapott oldalfalat ablakkal, mennyezetet, felső panelt, padlót, középkonzolt, oldalbotokat és üléseket.
- Utastér: kartámaszok, háttámla-kijelzők és zsebek, légbefúvók, mennyezeti ívek fénycsíkkal, futószőnyeg, folyosófények, kijárat-jelzések, ablakpárkány.
- Belső nézetekben (2, 3) a kinti táj élesebb: kisebb csempe-képhiba (SSE ×0,7) és FXAA, ha a grafika nem „Magas”. Ez nem tesz fotószerűbbé a Google csempéit és a távoli repülőket, csak élesebben tölti be őket (kicsit több terhelés).

## HÁTRA

1. **A belső próbarésze** (2. lépés, jóváhagyásra vár): csak a check-in csarnok és 2–3 Rocketbox figura a Rocketbox saját animációival; a teljes terminálra csak jóváhagyásoddal terjesztem ki. A teljes terv:
   - Microsoft Rocketbox figurák (MIT), a Rocketbox saját animációival.
   - Poly Haven (CC0) padló-, fal- és mennyezet-anyagok, 1 beltéri HDRI, tükröződő padló.
   - Közepes/Alacsony grafikán egyszerűbb változat, hogy M2-n 30 FPS maradjon.
   - A letöltés előtt a pontos fájllistát és méreteket kiírom; a forrásokat a `FORRASOK.md`-be és a `CREDITS.md`-be írom.
2. **Valódi külső modellek a 3 géphez** (3. lépés): ingyenes, felhasználható licencű modell javaslata mindhárom géphez, légitársasági festéssel; letöltés előtt kérdezek. Most csak az A320-nak van (ideiglenes, saját készítésű) modellje.
3. **Légitársasági festés a repülő gép külső modelljén:** most csak a kapunál álló egyszerű gépeken látszik, a saját gép modelljén nem.
4. **Reptéri homlokzatok:** a kérésed szerint nem készülnek el.
5. **A kapu pontos helye:** a kapu pozíciója a reptér vonatkoztatási pontjából számolt közelítés, nem valódi állóhely-adat; ha nem a terminál előtt áll, reptérenként finomítható.
6. **A J ugrás és a visszaugrás** böngészős kipróbálása (te tesztelsz), az esetleges hibák javítása.
7. Függő döntések: az irányhiba (fordított mozgás) ügyében nincs visszajelzés (melyik nézet/fázis/reptér); a CLAUDE.md „a játékot ne publikáld” sora ellentmond a GitHub Pages-nek (módosítást felajánlottam, nem tettem meg).
