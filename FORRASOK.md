# Források és licencek

| Mi | Honnan | Licenc / feltétel | Megjegyzés |
|---|---|---|---|
| Térkép (Google Photorealistic 3D Tiles) | Cesium ion, asset 2275207, Community (ingyenes) csomag | Google és Cesium feltételei | A képeket nem töltjük le, nem mentjük, nem gyorsítótárazzuk. A Google és Cesium forrásmegjelölés a képernyőn marad. |
| CesiumJS | npm: `cesium` | Apache-2.0 | |
| Vite, vite-plugin-cesium | npm | MIT | |
| Reptéradatok (kifutók iránya, hossza, koordinátái, reptér magassága) | OurAirports, https://ourairports.com/data/ | Közkincs (public domain) | Csak a LHBP és EGLL sorai kerültek az `src/data/airports.json`-ba. |
| Three.js | npm: `three` | MIT | Terminál, pilótafülke és utastér megjelenítése. |
| Terminál, pilótafülke, utastér, textúrák | Saját készítés (kódból generálva: `src/terminal/`, `src/interior/`) | Nincs külső szerző, nincs letöltött anyag | A textúrák canvasra rajzoltak, nincs külső kép. |
| Ideiglenes A320-szerű modell | Saját készítés (`scripts/make-placeholder.mjs`) | Nincs külső szerző, szabadon használható | Csak addig látszik, amíg nincs `public/models/a320.glb`. |
| A320 modell (próba) | Sketchfab, „Airbus A320neo" (coderxx): https://sketchfab.com/3d-models/airbus-a320neo-665566f4a21a422fbf34eae4c4010eb2 | CC Attribution (CC-BY), a Sketchfab oldal szerint | **Még nincs a mappában.** Ha beteszed `public/models/a320.glb` néven, a licenc és a méret ellenőrzése után az `aircraft.json` `credit` mezőjébe kerül a szerző neve, hogy a játékban látszódjon. |

## Hangok (3. lépés)
Minden hang kódból készül a böngészőben (Web Audio), hangfájl nincs. A bemondások a böngésző beépített szövegfelolvasóját (speechSynthesis) használják, ha van magyar hang. Nincs külső forrás, nincs költség.

## Légitársaságok (3. lépés)
Csak név, kód és közelítő szín az `src/data/airlines.json`-ban, logó nélkül.

## Kódból készült elemek (nincs letöltés)
- A kapuknál álló többi gép (A320, A380, Boeing 777) egyszerű, kódból generált modell (`src/terminal/staticPlanes.js`), nincs hozzá külső forrás.
- Az indulási tábla járatai a `src/data/airlines.json` légitársaságaiból és a játék reptereiből, valamint kitalált nagyvárosokból állnak (`src/data/flights.js`).

## 4. lépés, 1. adag: reptér-adatok
- Róma (LIRF), München (EDDM), Párizs (LFPG), Madrid (LEMD), Barcelona (LEBL): kifutók és vonatkoztatási pontok az OurAirports nyílt adatából (közkincs), `airports.csv` és `runways.csv`, https://davidmegginson.github.io/ourairports-data/ . Csak az adatok kerültek be az `airports.json`-ba, a fájlok nem.
- A légitársaságok színei a festésük ismert színeihez közelítenek (nem hivatalos márkakönyvből), logó nélkül.

## 4. lépés, 2. adag: reptér-adatok
- Athén (LGAV), Isztambul (LTFM), Dubaj (OMDB), Abu-Dzabi (OMAA), Sanghaj (ZSPD): az OurAirports nyílt adataiból (közkincs), ugyanúgy, mint az 1. adagnál.

## 4. lépés, 3. adag: reptér-adatok
- Szingapúr (WSSS), Tokió (RJTT), Sydney (YSSY), New York JFK (KJFK), Los Angeles (KLAX): OurAirports nyílt adat (közkincs).

## 4. lépés, 4. adag: reptér-adatok
- Miami (KMIA), Santiago de Chile (SCEL), São Paulo (SBGR), Johannesburg (FAOR): OurAirports nyílt adat (közkincs).

## 2. lépés: Rocketbox próbarész
- Microsoft Rocketbox (MIT): 3 figura és 3 animáció, részletek a `CREDITS.md`-ben. Letöltve: kb. 137 MB (a scratchpadbe), a játékba kerül: kb. 5 MB.

## 3. lépés: gépmodellek
- amvlab A320 és A380 (CC BY 4.0), lásd `CREDITS.md`. Letöltve: kb. 0,5 MB. A 777 modellt a felhasználó adja (Sketchfab-fiók kell hozzá), addig az A320 modell áll a helyén.

## 4. terminál-belső: Poly Haven textúrák
- Poly Haven (CC0): large_floor_tiles_02, concrete_wall_006, marble_01 (1k). Részletek a `CREDITS.md`-ben.

## 5. bútorok
- Poly Haven modellek (CC0), lásd `CREDITS.md`. Letöltve: kb. 11 MB.
