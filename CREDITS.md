# Források és licencek

## Microsoft Rocketbox Avatar Library
- Forrás: https://github.com/microsoft/Microsoft-Rocketbox
- Licenc: MIT (Copyright (c) Microsoft Corporation)
- Használt elemek (próbarész, check-in csarnok): Female_Adult_01, Male_Adult_01, Male_Adult_02 figurák; animációk: `f_idle_neutral_02`, `m_walk_neutral`, `m_sit_chair_breathe_01`.
- Átalakítás: a textúrák (TGA) 1024/512 px-es JPG/PNG-vé; az animációk kisebb JSON-ba (csak a figura csontjai, a járásból a helyből való előrehaladás kivéve).
- Fájlok: `public/models/people/`

## OurAirports (nyílt adat, közkincs)
- Reptér-koordináták és kifutók, lásd `FORRASOK.md`.

## amvlab 3D Aircraft Models (A320, A380)
- Forrás: https://github.com/amvlab/aircraft-models (https://amvlab.eu/projects/aircraft-models/)
- Licenc: Creative Commons Attribution 4.0 (CC BY 4.0), szerző: amvlab. https://creativecommons.org/licenses/by/4.0/
- Használt fájlok: `A320_nologo.glb` (250 KB), `A380_nologo.glb` (239 KB) → `public/models/a320.glb`, `a380.glb`.
- Módosítás: a textúrát a játék futás közben átfesti a légitársaság színeire (törzs, farok, díszcsík, felirat). A légitársasági logók és emblémák nincsenek másolva.
- Ideiglenes „777” modell: `B787_nologo.glb` (200 KB, ugyanonnan, CC BY 4.0) → `public/models/b787.glb`, amíg nincs valódi 777 fájl.

## Poly Haven textúrák (CC0)
- Forrás: https://polyhaven.com (szerző: Rob Tuytel és mások), licenc: CC0 (közkincs), nincs kötelező megjelölés.
- Használt: `large_floor_tiles_02` (padló), `concrete_wall_006` (fal), `marble_01` (pultok); 1k JPG: szín, normál (GL), érdesség. Összesen kb. 3,8 MB, `public/textures/terminal/`.

## Poly Haven modellek (CC0)
- `modern_arm_chair_01`, `modern_coffee_table_02`, `bar_chair_round_01`, `CoffeeCart_01`, `WetFloorSign_01` (1k glTF), kb. 11 MB, `public/models/furniture/`. Forrás: https://polyhaven.com, licenc: CC0.
