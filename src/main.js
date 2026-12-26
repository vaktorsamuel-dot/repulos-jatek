import * as Cesium from 'cesium';
import 'cesium/Build/Cesium/Widgets/widgets.css';
import './style.css';

import airports from './data/airports.json';
import aircraftData from './data/aircraft.json';
import { planFlight, sampleAt, PHASE } from './flight/sim.js';
import { RunwayGround } from './flight/groundProfile.js';
import { sampleRunwayGround } from './flight/ground.js';
import { loadAircraftModel } from './flight/aircraftModel.js';
import { CameraRig, VIEW_NAMES } from './flight/cameras.js';
import { GRAPHICS, GRAPHICS_ORDER, TARGET_FPS, applyGraphics, loadGraphicsLevel } from './perf.js';
import { Hud } from './ui/hud.js';

const GOOGLE_3D_TILES_ASSET = 2275207;
const TIME_STEPS = [1, 4, 16];

const hud = new Hud();
const query = new URLSearchParams(location.search);
const depCode = (query.get('from') || 'LHBP').toUpperCase();
const arrCode = (query.get('to') || 'EGLL').toUpperCase();
const aircraftId = query.get('aircraft') || 'a320';

start().catch((err) => {
  console.error(err);
  hud.overlay(`Hiba történt indításkor:\n${err.message || err}`);
});

async function start() {
  const token = import.meta.env.VITE_CESIUM_TOKEN;
  if (!token) {
    hud.overlay('Hiányzik a Cesium token.\n\nÍrd be a .env.local fájlba:\nVITE_CESIUM_TOKEN=a_te_tokened\n\nMentés után indítsd újra a szervert (npm run dev).');
    return;
  }
  const cfg = aircraftData[aircraftId];
  const depAp = airports[depCode];
  const arrAp = airports[arrCode];
  if (!cfg || !depAp || !arrAp) throw new Error('Ismeretlen gép vagy reptér az URL-ben.');
  hud.overlay('Indítás…');

  // ---- repülési terv ----
  const plan = planFlight(depAp, arrAp, cfg.performance);
  const depGround = new RunwayGround({ lat: plan.dep.lat, lon: plan.dep.lon, headingDeg: plan.dep.headingDeg }, plan.dep.runwayLengthM, depAp);
  const arrGround = new RunwayGround(
    { lat: plan.arr.landingLat, lon: plan.arr.landingLon, headingDeg: plan.arr.headingDeg },
    plan.arr.runwayLengthM - plan.arr.displacedM,
    arrAp,
  );

  // ---- Cesium ----
  Cesium.Ion.defaultAccessToken = token;
  const viewer = new Cesium.Viewer('cesium', {
    baseLayer: false,
    baseLayerPicker: false,
    geocoder: false,
    homeButton: false,
    sceneModePicker: false,
    navigationHelpButton: false,
    animation: false,
    timeline: false,
    fullscreenButton: false,
    infoBox: false,
    selectionIndicator: false,
    vrButton: false,
    scene3DOnly: true,
    useDefaultRenderLoop: false, // a saját, 30 FPS-re korlátozott ciklus rajzol
    requestRenderMode: false,
    showRenderLoopErrors: false, // hiba esetén sem áll le a játék és nem jön fel a Cesium hibaablaka
  });
  const scene = viewer.scene;
  scene.globe.show = false; // a Google 3D csempék a földfelszínt is tartalmazzák
  scene.screenSpaceCameraController.enableInputs = false; // a kamerát a játék vezérli
  viewer.clock.shouldAnimate = false;
  viewer.clock.currentTime = Cesium.JulianDate.fromDate(new Date(Date.UTC(2026, 5, 21, 10, 30))); // nyári délelőtt

  let tileset;
  try {
    tileset = await Cesium.Cesium3DTileset.fromIonAssetId(GOOGLE_3D_TILES_ASSET, { showCreditsOnScreen: true });
  } catch (e) {
    throw new Error(
      'A Google 3D térkép nem tölthető be.\n\nEllenőrizd, hogy:\n1) a token jó (ion.cesium.com → Access Tokens),\n2) a „Google Photorealistic 3D Tiles" hozzá van adva a saját assetjeidhez (Asset Depot → Add to my assets).\n\nRészlet: ' +
        (e.message || e),
    );
  }
  scene.primitives.add(tileset);
  let graphics = loadGraphicsLevel();
  applyGraphics(viewer, tileset, graphics);

  // ---- gép, kamera, kijelző ----
  const aircraft = await loadAircraftModel(scene, cfg);
  const rig = new CameraRig(viewer, cfg);
  rig.setMode(1);
  const creditParts = [];
  if (aircraft.usedPlaceholder) creditParts.push('Ideiglenes, saját készítésű modell');
  else if (cfg.credit) creditParts.push(cfg.credit);
  hud.setStatic({
    aircraftName: cfg.name,
    depAirport: depAp,
    arrAirport: arrAp,
    depEnd: plan.dep.ident,
    arrEnd: plan.arr.ident,
    credit: creditParts.join(' · '),
  });
  console.info('Modell:', aircraft.usedPlaceholder ? 'ideiglenes' : cfg.model, aircraft.info);

  // ---- állapot ----
  let simT = 0;
  let timeScale = 1;
  let paused = false;
  let running = false; // addig áll, amíg a táj be nem töltött
  let busy = false; // ugrás közben áll az idő
  let showFps = false;
  let fps = 0, frames = 0, fpsT = performance.now();
  let arrSampling = false;
  let endShown = false;

  const st = {};
  let lastAlt = depGround.at(0);
  let renderErrors = 0;
  scene.renderError.addEventListener((_s, err) => {
    renderErrors++;
    if (renderErrors <= 5) console.error('Megjelenítési hiba (a játék fut tovább):', err);
    if (renderErrors === 1) hud.toast('Megjelenítési hiba történt, a játék fut tovább.', 5000);
  });
  const pos = new Cesium.Cartesian3();
  const frame = new Cesium.Matrix4();
  const levelFrame = new Cesium.Matrix4();
  const hpr = new Cesium.HeadingPitchRoll();
  const levelHpr = new Cesium.HeadingPitchRoll();
  const toFrame = Cesium.Transforms.headingPitchRollToFixedFrame;

  function updateScene(dtReal) {
    sampleAt(plan, simT, st);
    depGround.update(dtReal);
    arrGround.update(dtReal);
    const gDep = depGround.at(st.uDep);
    const gArr = arrGround.at(st.uArr);
    let alt = st.h + (1 - st.w) * gDep + st.w * gArr;
    if (Number.isFinite(alt)) lastAlt = alt;
    else alt = lastAlt; // sosem engedünk NaN magasságot a kamerához és a modellhez

    Cesium.Cartesian3.fromDegrees(st.lon, st.lat, alt, Cesium.Ellipsoid.WGS84, pos);
    hpr.heading = Cesium.Math.toRadians(st.hdg - 90); // Cesium: 0 = kelet felé néz
    hpr.pitch = Cesium.Math.toRadians(st.pitch);
    hpr.roll = Cesium.Math.toRadians(st.roll);
    toFrame(pos, hpr, Cesium.Ellipsoid.WGS84, Cesium.Transforms.eastNorthUpToFixedFrame, frame);
    levelHpr.heading = hpr.heading;
    toFrame(pos, levelHpr, Cesium.Ellipsoid.WGS84, Cesium.Transforms.eastNorthUpToFixedFrame, levelFrame);

    aircraft.setPose(frame);
    // pilótafülke nézetben nem látszik a saját modell (a belső a 2. lépésben készül el)
    aircraft.model.show = rig.mode !== 2;
    rig.update(frame, levelFrame);

    // az érkezési reptér talajmagasságát időben megmérjük (a Google csempék ott töltődnek be)
    if (!arrSampling && st.dRem < 300000) ensureArrivalGround();

    st.altMsl = alt - ((1 - st.w) * depAp.geoidM + st.w * arrAp.geoidM);
    st.remainingSimS = plan.durationS - simT;
  }

  function ensureArrivalGround() {
    if (arrSampling) return arrPromise;
    arrSampling = true;
    arrPromise = sampleRunwayGround(scene, arrGround);
    return arrPromise;
  }
  let arrPromise = null;

  async function jumpToLanding() {
    if (busy) return;
    busy = true;
    hud.overlay('Leszállás előkészítése…\nA célreptér tájának betöltése.');
    try {
      await ensureArrivalGround();
    } finally {
      simT = plan.finalIndex;
      endShown = false;
      busy = false;
      hud.overlay('');
    }
  }

  // ---- billentyűk ----
  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || !running) return;
    const k = e.key.toLowerCase();
    if (k === '1' || k === '2' || k === '3') {
      rig.setMode(Number(k));
      hud.toast(`Nézet: ${VIEW_NAMES[k]}`);
    } else if (k === 't') {
      timeScale = TIME_STEPS[(TIME_STEPS.indexOf(timeScale) + 1) % TIME_STEPS.length];
      hud.toast(`Időgyorsítás: ${timeScale}×`);
    } else if (k === 'l') {
      jumpToLanding();
    } else if (k === ' ') {
      e.preventDefault();
      paused = !paused;
    } else if (k === 'r') {
      simT = 0;
      endShown = false;
      hud.toast('Újraindítás');
    } else if (k === 'g') {
      graphics = GRAPHICS_ORDER[(GRAPHICS_ORDER.indexOf(graphics) + 1) % GRAPHICS_ORDER.length];
      applyGraphics(viewer, tileset, graphics);
      hud.toast(`Grafika: ${GRAPHICS[graphics].label}`);
    } else if (k === 'f') {
      showFps = !showFps;
    }
  });

  // ---- saját render ciklus: 30 FPS-re korlátozva (hogy ne melegedjen a gép) ----
  const frameMs = 1000 / TARGET_FPS;
  let last = performance.now();
  let hudT = 0;
  function loop(now) {
    requestAnimationFrame(loop);
    const elapsed = now - last;
    if (elapsed < frameMs - 2) return;
    const dtReal = Math.min(elapsed / 1000, 0.1);
    last = now;
    if (running && !paused && !busy) simT = Math.min(plan.durationS, simT + dtReal * timeScale);
    try {
      updateScene(dtReal);
      viewer.render();
    } catch (err) {
      renderErrors++;
      if (renderErrors <= 5) console.error('Hiba a képkockában (a játék fut tovább):', err);
    }

    frames++;
    if (now - fpsT >= 1000) {
      fps = Math.round((frames * 1000) / (now - fpsT));
      frames = 0;
      fpsT = now;
    }
    hudT += dtReal;
    if (hudT >= 0.2) {
      hudT = 0;
      hud.update({ ...st, viewName: VIEW_NAMES[rig.mode], timeScale, paused, graphics: GRAPHICS[graphics].label, showFps, fps });
    }
    if (running && !endShown && st.phase === PHASE.STOPPED && simT >= plan.durationS - 0.5) {
      endShown = true;
      hud.toast('A gép megállt. R: újraindítás', 8000);
    }
  }
  requestAnimationFrame(loop);

  // ---- várakozás a tájra, talajmagasság mérése ----
  hud.overlay('Táj betöltése…\nA Google 3D csempék érkeznek a kifutó környékére.');
  await waitForTiles(tileset, 45000);
  hud.overlay('Kifutó magasságának mérése…');
  await sampleRunwayGround(scene, depGround);
  hud.overlay('');
  running = true;
  hud.toast('Jó repülést! 1/2/3 nézet · T időgyorsítás · L ugrás a leszállásig', 6000);
}

/** Megvárja, amíg a kamera körüli csempék betöltődtek (vagy letelik az idő). */
function waitForTiles(tileset, timeoutMs) {
  return new Promise((resolve) => {
    const t0 = performance.now();
    let ok = 0;
    const id = setInterval(() => {
      ok = tileset.tilesLoaded ? ok + 1 : 0;
      if (ok >= 4 || performance.now() - t0 > timeoutMs) {
        clearInterval(id);
        resolve();
      }
    }, 250);
  });
}
