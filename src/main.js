import * as Cesium from 'cesium';
import 'cesium/Build/Cesium/Widgets/widgets.css';
import './style.css';

import airports from './data/airports.json';
import aircraftData from './data/aircraft.json';
import { planFlight, sampleAt, PHASE } from './flight/sim.js';
import { RunwayGround } from './flight/groundProfile.js';
import { sampleRunwayGround } from './flight/ground.js';
import { loadAircraftModel } from './flight/aircraftModel.js';
import { CameraRig, VIEW_NAMES, VIEW_FOV } from './flight/cameras.js';
import { GRAPHICS, GRAPHICS_ORDER, TARGET_FPS, applyGraphics, loadGraphicsLevel } from './perf.js';
import { Hud } from './ui/hud.js';
import { Terminal } from './terminal/terminal.js';
import { Player } from './terminal/player.js';
import { InteriorOverlay } from './interior/interior.js';

const GOOGLE_3D_TILES_ASSET = 2275207;
const TIME_STEPS = [1, 4, 16];
const FLIGHT_NO = 'RJ 2026';
const GATE = 'A12';
const SEAT = '12A';

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const hud = new Hud();
const query = new URLSearchParams(location.search);
const depCode = (query.get('from') || 'LHBP').toUpperCase();
const arrCode = (query.get('to') || 'EGLL').toUpperCase();
const aircraftId = query.get('aircraft') || 'a320';

// ---- állapot ----
let mode = 'terminal'; // terminal | boarding | flight
let graphics = loadGraphicsLevel();
let showFps = false;
let fps = 0, frames = 0, fpsT = performance.now();

let cfg, depAp, arrAp, plan, depGround, arrGround;
let terminal = null, player = null;
let flight = null; // Cesium-oldal (késve készül el)
let flightInit = null; // ígéret
let flightError = null;

// repülés
let simT = 0, timeScale = 1, paused = false, running = false, busy = false, endShown = false;
let arrSampling = false, arrPromise = null, renderErrors = 0, lastAlt = 0;
const st = {};

main().catch((err) => {
  console.error(err);
  hud.overlay(`Hiba történt indításkor:\n${err.message || err}`);
});

async function main() {
  cfg = aircraftData[aircraftId];
  depAp = airports[depCode];
  arrAp = airports[arrCode];
  if (!cfg || !depAp || !arrAp) throw new Error('Ismeretlen gép vagy reptér az URL-ben.');

  plan = planFlight(depAp, arrAp, cfg.performance);
  depGround = new RunwayGround({ lat: plan.dep.lat, lon: plan.dep.lon, headingDeg: plan.dep.headingDeg }, plan.dep.runwayLengthM, depAp);
  arrGround = new RunwayGround(
    { lat: plan.arr.landingLat, lon: plan.arr.landingLon, headingDeg: plan.arr.headingDeg },
    plan.arr.runwayLengthM - plan.arr.displacedM,
    arrAp,
  );
  lastAlt = depGround.at(0);

  // A terminál azonnal elindul, a Cesium (térkép) közben a háttérben készül, de nem rajzol.
  startTerminal();
  flightInit = initFlight()
    .then((f) => (flight = f))
    .catch((e) => {
      console.error(e);
      flightError = e.message || String(e);
    });

  window.addEventListener('keydown', onKey);
  window.addEventListener('resize', () => {
    terminal?.resize();
    flight?.viewer.resize();
    flight?.overlay.resize();
  });
  requestAnimationFrame(loop);
}

// ====================================================================== terminál
function startTerminal() {
  document.body.classList.remove('in-flight');
  terminal = new Terminal($('three-host'), {
    airport: depAp,
    dest: arrAp,
    aircraft: cfg,
    flightNo: FLIGHT_NO,
    seat: SEAT,
    gate: GATE,
    pixelRatio: GRAPHICS[graphics].resolutionScale,
  });
  player = new Player(terminal.renderer.domElement, terminal.colliders, terminal.camera, { x: 0, z: 11.5, yaw: 0 });
  player.onLockChange = (locked) => {
    $('term-click').style.display = locked || mode !== 'terminal' ? 'none' : 'flex';
  };
  $('term-click').addEventListener('click', () => player.lock());
  $('term-click').style.display = 'flex';
  updateGoal();
}

function updateGoal() {
  const s = terminal.state;
  $('term-goal').textContent = !s.pass
    ? `1/3 Menj a check-in pulthoz (sárga jelzés a kiírásban: E gomb). A pultok a terem két oldalán vannak.`
    : !s.security
      ? '2/3 Menj a biztonsági ellenőrzéshez (a terem végén, középen), és nyomj E-t.'
      : `3/3 Menj a ${GATE} kapuhoz: a hosszú csarnok végén, jobbra, az üvegfalnál. Közben nézz be a boltokba.`;
  $('term-pass').style.display = s.pass ? 'block' : 'none';
  $('term-pass').textContent = `Beszállókártya: ${FLIGHT_NO} · ${depAp.iata}→${arrAp.iata} · ${GATE} · ${SEAT}`;
}

function showPassCard() {
  $('pass-flight').textContent = FLIGHT_NO;
  $('pass-route').textContent = `${depAp.city} (${depAp.iata}) → ${arrAp.city} (${arrAp.iata})`;
  $('pass-gate').textContent = GATE;
  $('pass-seat').textContent = `${SEAT} (ablak)`;
  $('pass-aircraft').textContent = cfg.name;
  const c = $('pass-card');
  c.classList.add('show');
  setTimeout(() => c.classList.remove('show'), 6000);
}

function useInteractable(it) {
  const s = terminal.state;
  if (s.busy) return;
  if (it.id === 'checkin') {
    s.pass = true;
    hud.toast('A check-in kész. Itt a beszállókártyád.', 4000);
    showPassCard();
    updateGoal();
  } else if (it.id === 'security') {
    if (!s.pass) return hud.toast('Előbb a check-in pulthoz kell menned, a beszállókártyád nélkül nem engednek át.', 4500);
    s.busy = true;
    const bar = $('term-progress');
    bar.style.display = 'block';
    bar.firstElementChild.style.transition = 'none';
    bar.firstElementChild.style.width = '0%';
    requestAnimationFrame(() => {
      bar.firstElementChild.style.transition = 'width 2.6s linear';
      bar.firstElementChild.style.width = '100%';
    });
    setTimeout(() => {
      bar.style.display = 'none';
      terminal.openSecurity();
      s.busy = false;
      hud.toast('Az ellenőrzésen átjutottál. A kapuk kinyíltak, mehetsz a csarnokba.', 4500);
      updateGoal();
    }, 2700);
  } else if (it.id === 'shop') {
    hud.toast(`${it.name}: kellemes időtöltést! (A boltok egyelőre csak díszletek.)`, 3500);
  } else if (it.id === 'gate') {
    if (!s.pass) return hud.toast('Beszállókártya nélkül nem szállhatsz be. Előbb a check-in.', 4500);
    if (!s.security) return hud.toast('A biztonsági ellenőrzés kimaradt. Előbb oda menj.', 4500);
    board();
  }
}

// ====================================================================== beszállás
async function board() {
  if (mode !== 'terminal') return;
  mode = 'boarding';
  player.unlock();
  $('term-click').style.display = 'none';
  document.body.classList.add('boarding');
  hud.overlay('Beszállás…');
  await sleep(500);
  if (!flight && !flightError) {
    hud.overlay('A térkép előkészítése…');
    await flightInit;
  }
  if (flightError || !flight) {
    hud.overlay(`A repülés nem indítható:\n\n${flightError || 'ismeretlen hiba'}\n\nFrissítsd az oldalt, és próbáld újra.`);
    return;
  }
  // a terminál memóriáját felszabadítjuk, csak egy 3D motor marad
  player.dispose();
  terminal.dispose();
  terminal = null;
  player = null;
  document.body.classList.remove('boarding');
  document.body.classList.add('in-flight');

  const f = flight;
  f.viewerEl.style.visibility = 'visible';
  f.viewer.resize();
  setView(3);
  simT = 0;
  mode = 'flight'; // a ciklus mostantól rajzolja a Cesiumot (a táj betöltéséhez), a repülés még áll
  running = false;
  hud.overlay('Táj betöltése…\nA Google 3D csempék érkeznek a kifutó környékére.');
  await waitForTiles(f.tileset, 45000);
  hud.overlay('Kifutó magasságának mérése…');
  await sampleRunwayGround(f.viewer.scene, depGround);
  hud.overlay('');
  running = true;
  hud.toast('Jó repülést! 1/2/3 nézet · T időgyorsítás · L ugrás a leszállásig', 6000);
}

// ====================================================================== Cesium (repülés)
async function initFlight() {
  const token = import.meta.env.VITE_CESIUM_TOKEN;
  if (!token) {
    throw new Error('Hiányzik a Cesium token.\nÍrd be a .env.local fájlba: VITE_CESIUM_TOKEN=a_te_tokened, majd indítsd újra a szervert.');
  }
  Cesium.Ion.defaultAccessToken = token;
  const viewerEl = $('cesium');
  viewerEl.style.visibility = 'hidden';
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
  scene.renderError.addEventListener((_s, err) => {
    renderErrors++;
    if (renderErrors <= 5) console.error('Megjelenítési hiba (a játék fut tovább):', err);
    if (renderErrors === 1) hud.toast('Megjelenítési hiba történt, a játék fut tovább.', 5000);
  });

  let tileset;
  try {
    tileset = await Cesium.Cesium3DTileset.fromIonAssetId(GOOGLE_3D_TILES_ASSET, { showCreditsOnScreen: true });
  } catch (e) {
    throw new Error(
      'A Google 3D térkép nem tölthető be.\nEllenőrizd, hogy:\n1) a token jó (ion.cesium.com → Access Tokens),\n2) a „Google Photorealistic 3D Tiles" hozzá van adva a saját assetjeidhez (Asset Depot → Add to my assets).\n\nRészlet: ' +
        (e.message || e),
    );
  }
  scene.primitives.add(tileset);
  applyGraphics(viewer, tileset, graphics);

  const aircraft = await loadAircraftModel(scene, cfg);
  const rig = new CameraRig(viewer, cfg);
  const overlay = new InteriorOverlay($('interior-host'), {
    routeText: `${depAp.icao} → ${arrAp.icao}`,
    pixelRatio: GRAPHICS[graphics].resolutionScale,
  });
  const credit = aircraft.usedPlaceholder ? 'Ideiglenes, saját készítésű modell' : cfg.credit || '';
  hud.setStatic({
    aircraftName: cfg.name,
    depAirport: depAp,
    arrAirport: arrAp,
    depEnd: plan.dep.ident,
    arrEnd: plan.arr.ident,
    credit,
  });
  console.info('Modell:', aircraft.usedPlaceholder ? 'ideiglenes' : cfg.model, aircraft.info);
  return { viewer, viewerEl, tileset, aircraft, rig, overlay, tmp: makeTmp() };
}

function makeTmp() {
  return {
    pos: new Cesium.Cartesian3(),
    frame: new Cesium.Matrix4(),
    levelFrame: new Cesium.Matrix4(),
    hpr: new Cesium.HeadingPitchRoll(),
    levelHpr: new Cesium.HeadingPitchRoll(),
  };
}

function setView(m) {
  flight.rig.setMode(m);
  flight.viewer.camera.frustum.fov = Cesium.Math.toRadians(VIEW_FOV[m]);
  flight.overlay.setMode(m, VIEW_FOV[m]);
}

function updateScene(dtReal) {
  const { viewer, aircraft, rig, tmp } = flight;
  sampleAt(plan, simT, st);
  depGround.update(dtReal);
  arrGround.update(dtReal);
  const gDep = depGround.at(st.uDep);
  const gArr = arrGround.at(st.uArr);
  let alt = st.h + (1 - st.w) * gDep + st.w * gArr;
  if (Number.isFinite(alt)) lastAlt = alt;
  else alt = lastAlt; // sosem engedünk NaN magasságot a kamerához és a modellhez

  Cesium.Cartesian3.fromDegrees(st.lon, st.lat, alt, Cesium.Ellipsoid.WGS84, tmp.pos);
  tmp.hpr.heading = Cesium.Math.toRadians(st.hdg - 90); // Cesium: 0 = kelet felé néz
  tmp.hpr.pitch = Cesium.Math.toRadians(st.pitch);
  tmp.hpr.roll = Cesium.Math.toRadians(st.roll);
  const toFrame = Cesium.Transforms.headingPitchRollToFixedFrame;
  toFrame(tmp.pos, tmp.hpr, Cesium.Ellipsoid.WGS84, Cesium.Transforms.eastNorthUpToFixedFrame, tmp.frame);
  tmp.levelHpr.heading = tmp.hpr.heading;
  toFrame(tmp.pos, tmp.levelHpr, Cesium.Ellipsoid.WGS84, Cesium.Transforms.eastNorthUpToFixedFrame, tmp.levelFrame);

  aircraft.setPose(tmp.frame);
  // pilótafülke nézetben a saját külső modell nem látszik
  aircraft.model.show = rig.mode !== 2;
  rig.update(tmp.frame, tmp.levelFrame);

  // az érkezési reptér talajmagasságát időben megmérjük (a Google csempék ott töltődnek be)
  if (!arrSampling && st.dRem < 300000) ensureArrivalGround();

  st.altMsl = alt - ((1 - st.w) * depAp.geoidM + st.w * arrAp.geoidM);
  st.remainingSimS = plan.durationS - simT;
}

function ensureArrivalGround() {
  if (arrSampling) return arrPromise;
  arrSampling = true;
  arrPromise = sampleRunwayGround(flight.viewer.scene, arrGround);
  return arrPromise;
}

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

// ====================================================================== billentyűk
function cycleGraphics() {
  graphics = GRAPHICS_ORDER[(GRAPHICS_ORDER.indexOf(graphics) + 1) % GRAPHICS_ORDER.length];
  const g = GRAPHICS[graphics];
  terminal?.setPixelRatio(g.resolutionScale);
  if (flight) {
    applyGraphics(flight.viewer, flight.tileset, graphics);
    flight.overlay.setPixelRatio(g.resolutionScale);
  }
  hud.toast(`Grafika: ${g.label}`);
}

function onKey(e) {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === 'f') {
    showFps = !showFps;
    return;
  }
  if (k === 'g' && mode !== 'boarding') {
    cycleGraphics();
    return;
  }
  if (mode === 'terminal') {
    if (k === 'e' && player?.locked) {
      const n = terminal.nearest(player.pos.x, player.pos.z);
      if (n) useInteractable(n.it);
    }
    return;
  }
  if (mode !== 'flight' || !running) return;
  if (k === '1' || k === '2' || k === '3') {
    setView(Number(k));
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
  }
}

// ====================================================================== fő ciklus (30 FPS-re korlátozva)
const frameMs = 1000 / TARGET_FPS;
let last = performance.now();
let hudT = 0;

function loop(now) {
  requestAnimationFrame(loop);
  const elapsed = now - last;
  if (elapsed < frameMs - 2) return;
  const dtReal = Math.min(elapsed / 1000, 0.1);
  last = now;

  try {
    if (mode === 'terminal' && terminal) {
      player.update(dtReal);
      const n = player.locked ? terminal.nearest(player.pos.x, player.pos.z) : null;
      const p = $('term-prompt');
      p.textContent = n ? n.text : '';
      p.style.display = n ? 'block' : 'none';
      terminal.render();
    } else if (mode === 'flight' && flight) {
      if (running && !paused && !busy) simT = Math.min(plan.durationS, simT + dtReal * timeScale);
      updateScene(dtReal);
      flight.viewer.render();
      flight.overlay.tick(dtReal, {
        pitch: st.pitch, roll: st.roll, hdg: st.hdg,
        speedKt: st.v * 1.94384, altFt: (st.altMsl || 0) * 3.28084, vsFpm: st.vs * 196.85,
      });
      hudT += dtReal;
      if (hudT >= 0.2) {
        hudT = 0;
        hud.update({ ...st, viewName: VIEW_NAMES[flight.rig.mode], timeScale, paused, graphics: GRAPHICS[graphics].label, showFps, fps });
      }
      if (running && !endShown && st.phase === PHASE.STOPPED && simT >= plan.durationS - 0.5) {
        endShown = true;
        hud.toast('A gép megállt. R: újraindítás', 8000);
      }
    }
  } catch (err) {
    renderErrors++;
    if (renderErrors <= 5) console.error('Hiba a képkockában (a játék fut tovább):', err);
  }

  frames++;
  if (now - fpsT >= 1000) {
    fps = Math.round((frames * 1000) / (now - fpsT));
    frames = 0;
    fpsT = now;
    $('fps-badge').textContent = showFps ? `${fps} FPS` : '';
  }
}
