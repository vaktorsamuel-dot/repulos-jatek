import * as Cesium from 'cesium';
import 'cesium/Build/Cesium/Widgets/widgets.css';
import './style.css';

import airports from './data/airports.json';
import aircraftData from './data/aircraft.json';
import airlineData from './data/airlines.json';
import { Sound } from './audio.js';
import { showMenu, SEAT_KIND, parseSeat } from './ui/menu.js';
import { recordTrip, renderLog, initLogUi } from './ui/logbook.js';
import { RouteMap } from './ui/routemap.js';
import { MiniMap } from './ui/minimap.js';
import { ManualFlight, FLAP_LEVELS, FLAP_NAMES } from './flight/manual.js';
import { Environment, TOD, WX } from './flight/environment.js';
import { AircraftParts } from './flight/aircraftParts.js';
import { GroundOps } from './flight/groundOps.js';
import { showStart } from './ui/start.js';
import { setControls, toggleControls, initControls } from './ui/controls.js';
import { planFlight, sampleAt, PHASE } from './flight/sim.js';
import { RunwayGround } from './flight/groundProfile.js';
import { sampleRunwayGround } from './flight/ground.js';
import { loadAircraftModel } from './flight/aircraftModel.js';
import { CameraRig, VIEW_NAMES, VIEW_FOV } from './flight/cameras.js';
import { GRAPHICS, GRAPHICS_ORDER, TARGET_FPS, applyGraphics, loadGraphicsLevel, setViewBoost } from './perf.js';
import { Hud } from './ui/hud.js';
import { Terminal, startPos, PIER, FRONT } from './terminal/terminal.js';
import { STAGES } from './ui/menu.js';
import { newBagInfo } from './terminal/baggage.js';
import { buildFlights } from './data/flights.js';
import { Player } from './terminal/player.js';
import { InteriorOverlay } from './interior/interior.js';

const GOOGLE_3D_TILES_ASSET = 2275207;
const TIME_STEPS = [1, 4, 16];
let FLIGHT_NO = 'RJ 2026';
let GATE = 'A1';
let flights = null;
let SEAT = '12A', SEAT_ROW = 12, SEAT_LETTER = 'A', PLAYER_NAME = '';
let BAG = null; // a játékos bőröndje: { color, hex, tag, checked }
let TOD_ID = 'noon', WX_ID = 'clear', TURB_ON = false, env = null;
let manual = null, mini = null, guideT = 0, lsTimer = 0, tsNoted = false;
const held = new Set(); // lenyomva tartott kézi vezérlő billentyűk
const bsc = {}; // a terv aktuális mintája (kézi módhoz)
let routeMap = null, jumpedTrip = false, tripLogged = false;

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const hud = new Hud();
const sound = new Sound();
let depCode, arrCode, aircraftId, airlineId, airline, startStage = 'terminal';

// ---- állapot ----
let mode = 'terminal'; // terminal | boarding | flight
let graphics = 'mid';
let showFps = false;
let fps = 0, frames = 0, fpsT = performance.now();

let cfg, depAp, arrAp, plan, depGround, arrGround;
let terminal = null, player = null;
let flight = null; // Cesium-oldal (késve készül el)
let flightInit = null; // ígéret
let flightError = null;

// repülés
let simT = 0, timeScale = 1, paused = false, running = false, busy = false, endShown = false;
let groundReady = false;
let mapCoarse = false, warmStep = 0, warmT = 0, warmOk = 0, warmClock = 0;
let arrSampling = false, arrPromise = null, renderErrors = 0, lastAlt = 0;
const st = {};
const POSE_KEYS = ['lat', 'lon', 'h', 'hdg', 'pitch', 'roll', 'v', 'vs', 'dRem', 'w', 'uDep', 'uArr'];
const lastGood = {};
let poseWarned = false;
const lookKeys = new Set();
const announced = new Set();
/** Bemondások a repülés fázisaihoz (a böngésző magyar hangjával, ha van). */
function announce(phase) {
  if (announced.has(phase) || paused) return;
  const mins = Math.round(plan.touchdownIndex / 60);
  const text = {
    [PHASE.GATE]: () => `Üdvözöljük a ${airline.name} ${FLIGHT_NO} számú járatának fedélzetén. Utunk ${depAp.city} és ${arrAp.city} között körülbelül ${Math.floor(mins / 60)} óra ${mins % 60} percig tart. Kérjük, kapcsolják be a biztonsági öveket.`,
    [PHASE.ROLL]: () => 'Kedves utasaink, a gép felszállásra készül. Kérjük, maradjanak ülve.',
    [PHASE.CRUISE]: () => 'Elértük az utazómagasságot. Az övet most már kikapcsolhatják, de ülve tartsák be. Kellemes utat kívánunk.',
    [PHASE.FINAL]: () => 'Megkezdtük a végső beállást. Kérjük, kapcsolják be az öveiket, a leszállás hamarosan megkezdődik.',
    [PHASE.PARKED]: () => `Üdvözöljük a célállomáson, ${arrAp.city}. A gép megállt a kapunál. Köszönjük, hogy a ${airline.name} járatát választották.`,
  }[phase];
  if (!text) return;
  announced.add(phase);
  if (phase === PHASE.GATE) setTimeout(() => mode === 'flight' && sound.say(text()), 3000);
  else sound.say(text());
}
window.addEventListener('keydown', (e) => { if (e.key.startsWith('Arrow')) { lookKeys.add(e.key); if (mode === 'flight') e.preventDefault(); } });
window.addEventListener('keyup', (e) => lookKeys.delete(e.key));
const HELD_CODES = new Set(['KeyW', 'KeyS', 'KeyA', 'KeyD', 'ShiftLeft', 'ShiftRight', 'KeyZ']);
window.addEventListener('keydown', (e) => { if (HELD_CODES.has(e.code) && !e.metaKey && !e.ctrlKey && !e.altKey) held.add(e.code); });
window.addEventListener('keyup', (e) => held.delete(e.code));
window.addEventListener('blur', () => held.clear());
$('ls-close').onclick = () => land('hide');

bootstrap().catch((err) => {
  console.error(err);
  hud.overlay(`Hiba történt indításkor:\n${err.message || err}`);
});

/** Főmenü, majd a játék indítása a választott reptérrel, légitársasággal és géppel. */
async function bootstrap() {
  const q = new URLSearchParams(location.search);
  // Az „autostart” csak egyszer él: frissítéskor (F5) újra a menü jön, ahol választhatsz reptéret, gépet, beállításokat.
  const auto = !!q.get('autostart');
  if (auto) history.replaceState(null, '', location.pathname);
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem('menuSel') || '{}'); } catch { /* üres */ }
  const pick = (v, ok, fallback) => (v && ok(v) ? v : fallback);
  const defaults = {
    from: pick(q.get('from')?.toUpperCase() || saved.from, (v) => airports[v], 'LHBP'),
    to: pick(q.get('to')?.toUpperCase() || saved.to, (v) => airports[v], 'EGLL'),
    airline: pick(q.get('airline') || saved.airline, (v) => airlineData[v], 'wizz'),
    aircraft: pick(q.get('aircraft') || saved.aircraft, (v) => aircraftData[v], 'a320'),
    stage: q.get('stage') || 'terminal', // a kezdő szint nem öröklődik: frissítés után a „reptér előtt” az alap
    name: (q.get('name') ?? saved.name ?? '').slice(0, 24),
    seat: q.get('seat') || saved.seat || '12A',
    tod: pick(q.get('tod') || saved.tod, (v) => TOD[v], 'noon'),
    wx: pick(q.get('wx') || saved.wx, (v) => WX[v], 'clear'),
    turb: q.has('turb') ? q.get('turb') === '1' : !!saved.turb,
  };
  initControls();
  initLogUi((icao) => airports[icao]?.iata || icao);
  await showStart();
  const sel = auto ? { ...defaults, graphics: loadGraphicsLevel(), sound: sound.enabled } : await showMenu({ airports, airlines: airlineData, aircraft: aircraftData, soundOn: sound.enabled, defaults });
  depCode = sel.from;
  arrCode = sel.to;
  airlineId = sel.airline;
  aircraftId = sel.aircraft;
  startStage = sel.stage || 'terminal';
  const seat = parseSeat(sel.seat);
  SEAT_ROW = seat.row;
  SEAT_LETTER = seat.letter;
  SEAT = `${seat.row}${seat.letter}`;
  PLAYER_NAME = (sel.name || '').trim();
  TOD_ID = sel.tod in TOD ? sel.tod : 'noon';
  WX_ID = sel.wx in WX ? sel.wx : 'clear';
  TURB_ON = !!sel.turb;
  jumpedTrip = ['cruise', 'final', 'arrival', 'baggage', 'exit'].includes(startStage); // a levegőből kezdett út ugrásnak számít
  BAG = { ...newBagInfo(), checked: startStage !== 'terminal' }; // a check-in utáni kezdőszintnél a bőrönd már le van adva
  graphics = loadGraphicsLevel();
  sound.start();
  sound.setEnabled(sel.sound);
  document.body.classList.add('playing');
  await main();
}

async function main() {
  cfg = aircraftData[aircraftId];
  airline = airlineData[airlineId];
  FLIGHT_NO = `${airline.code} ${100 + ((depCode.charCodeAt(1) * 31 + arrCode.charCodeAt(2) * 17) % 900)}`;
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
  $('term-click').addEventListener('click', () => player?.lock());
  $('end-restart').addEventListener('click', () => location.reload());
  startTerminal('departure');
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
    routeMap?.resize();
  });
  requestAnimationFrame(loop);
  initJump();
  if (startStage !== 'terminal') await applyStage(startStage);
}

// ====================================================================== kezdés a választott szintről
function teleport(x, z, yaw) {
  player.pos.x = x;
  player.pos.z = z;
  player.yaw = yaw;
  player.pitch = 0;
}

async function applyStage(stage) {
  if (['cruise', 'final', 'arrival', 'baggage', 'exit'].includes(stage)) jumpedTrip = true;
  if (stage !== 'terminal' && BAG) BAG.checked = true; // ugrásnál a bőrönd leadottnak számít (nem fut le a pult animációja)
  const arrStage = stage === 'baggage' || stage === 'exit';
  const s = terminal?.state;
  const G = terminal?.gate;
  const unlock = (security, gate) => {
    s.pass = true;
    if (security) terminal.openSecurity();
    if (gate) terminal.openGate();
  };
  if (stage === 'checkin') {
    unlock(false, false);
    teleport(0, 12, 0);
    showPassCard();
  } else if (stage === 'security') {
    unlock(true, false);
    teleport(PIER.x0 + 8, PIER.zc, -Math.PI / 2);
  } else if (stage === 'gate') {
    unlock(true, true);
    teleport(G.gx - 5, PIER.z1 - 2.5, Math.PI);
  } else if (stage === 'seat' || stage === 'cruise' || stage === 'final' || stage === 'arrival' || arrStage) {
    if (mode === 'terminal' && terminal.mode === 'departure') {
      unlock(true, true);
      s.seated = true;
      await board();
    }
    if (mode !== 'flight' && !(arrStage && terminal?.mode === 'arrival')) return;
    if (stage === 'cruise') {
      const i = plan.phase.findIndex((p) => p === PHASE.CRUISE);
      if (i > 0) simT = i * plan.dt;
      manual?.jumped();
    } else if (stage === 'final') {
      await jumpToLanding();
    } else if ((stage === 'arrival' || arrStage) && mode === 'flight') {
      busy = true;
      hud.overlay('Leszállás előkészítése…\nA célreptér tájának betöltése.');
      try { await ensureArrivalGround(); } finally { busy = false; hud.overlay(''); }
      simT = plan.parkedIndex * plan.dt;
      manual?.jumped();
      await sleep(300);
      await deplane();
      if (arrStage && terminal) {
        arrivalJump(stage);
        updateGoal();
      }
    }
  }
  if (arrStage && terminal?.mode === 'arrival' && !terminal.state.passport) arrivalJump(stage);
  else if (stage === 'exit' && terminal?.mode === 'arrival' && terminal.state.bagRequired && !terminal.state.bagClaimed) arrivalJump(stage);
  updateGoal();
}

/** Ugrás a célreptéren: útlevél után a poggyászkiadóhoz, vagy a bőrönddel a kijárathoz. */
function arrivalJump(stage) {
  terminal.openPassport();
  if (stage === 'exit') {
    terminal.claimBagNow();
    teleport(0, FRONT - 8, Math.PI);
  } else {
    teleport(2, -27, Math.PI);
  }
}

// ====================================================================== ugrás a szintek között (játék közben)
/** Melyik szinten van a játékos most (a STAGES sorrendje szerint). */
function currentStage() {
  if (mode === 'terminal' && terminal) {
    const s = terminal.state;
    if (terminal.mode === 'arrival') return !s.passport ? 7 : s.bagRequired && !s.bagClaimed ? 8 : 9;
    return !s.pass ? 0 : !s.security ? 1 : !s.gateOpen ? 2 : 3;
  }
  if (mode === 'flight' && plan) {
    if (st.phase === PHASE.CRUISE || st.phase === PHASE.DESCENT) return st.phase === PHASE.CRUISE ? 5 : 6;
    if (st.phase === PHASE.FINAL) return 6;
    return 4;
  }
  return 0;
}

function toggleJump(force) {
  const p = $('jump-panel');
  const open = force ?? !p.classList.contains('open');
  if (open) {
    player?.unlock();
    const cur = currentStage();
    const list = $('jump-list');
    list.innerHTML = '';
    STAGES.forEach(([id, label], i) => {
      const b = document.createElement('button');
      b.textContent = label;
      if (i === cur) b.classList.add('cur');
      b.onclick = () => jumpStage(id, i, cur);
      list.appendChild(b);
    });
    const note = document.createElement('div');
    note.id = 'jump-note';
    note.textContent = 'Előre ugrás azonnal megy. Visszafelé ugráskor újraindul a játék a kiválasztott szinttől.';
    list.appendChild(note);
  }
  p.classList.toggle('open', open);
}

async function jumpStage(id, idx, cur) {
  if (busy || mode === 'boarding' || mode === 'arriving') return;
  toggleJump(false);
  const forwardOK = idx > cur && (
    (mode === 'terminal' && terminal.mode === 'departure') ||
    (mode === 'flight' && idx >= 5) ||
    (mode === 'terminal' && terminal.mode === 'arrival' && idx >= 8)
  );
  if (forwardOK) return void (await applyStage(id));
  if (idx === cur) return;
  const u = new URL(location.href);
  u.search = '';
  u.searchParams.set('autostart', '1');
  u.searchParams.set('from', depCode);
  u.searchParams.set('to', arrCode);
  u.searchParams.set('airline', airlineId);
  u.searchParams.set('aircraft', aircraftId);
  u.searchParams.set('stage', id);
  u.searchParams.set('name', PLAYER_NAME);
  u.searchParams.set('seat', SEAT);
  u.searchParams.set('tod', TOD_ID);
  u.searchParams.set('wx', WX_ID);
  u.searchParams.set('turb', TURB_ON ? '1' : '0');
  location.href = u.toString();
}

function initJump() {
  $('jump-btn').onclick = () => toggleJump();
  $('jump-close').onclick = () => toggleJump(false);
}

// ====================================================================== terminál
function startTerminal(tmode) {
  document.body.classList.remove('in-flight');
  const hereAp = tmode === 'arrival' ? arrAp : depAp; // a reptér, amelyiknek a termináljában vagy
  const hereCode = tmode === 'arrival' ? arrCode : depCode;
  const thereAp = tmode === 'arrival' ? depAp : arrAp;
  flights = buildFlights({ depCode: hereCode, depCity: hereAp.city, destCity: thereAp.city, destIata: thereAp.iata, airlines: airlineData, myAirline: airlineId, flightNo: FLIGHT_NO, airports });
  GATE = flights.my.gateLabel;
  terminal = new Terminal($('three-host'), {
    flights,
    airlines: airlineData,
    airport: hereAp,
    dest: thereAp,
    aircraft: cfg,
    flightNo: FLIGHT_NO,
    bag: BAG,
    airline,
    seat: SEAT,
    seatRow: SEAT_ROW,
    seatLetter: SEAT_LETTER,
    gate: GATE,
    mode: tmode,
    pixelRatio: GRAPHICS[graphics].resolutionScale,
    figures: GRAPHICS[graphics].figures,
    reflect: GRAPHICS[graphics].reflect,
  });
  player = new Player(terminal.renderer.domElement, terminal.colliders, terminal.camera, startPos(tmode, flights.myGate, SEAT_ROW));
  player.onLockChange = (locked) => {
    $('term-click').style.display = locked || mode !== 'terminal' ? 'none' : 'flex';
  };
  $('term-click').style.display = 'flex';
  sound.setBus('terminal');
  setControls('terminal');
  updateGoal();
}

function updateGoal() {
  if (!terminal) return;
  const s = terminal.state;
  const outside = player && terminal.zoneOf(player.pos.x, player.pos.z) === 'outside';
  const my = flights.my;
  let text;
  if (terminal.mode === 'arrival') {
    const bagTodo = s.bagRequired && !s.bagClaimed;
    text = !s.passport
      ? `1/${s.bagRequired ? 3 : 2} Menj végig a mólón a csarnokba, az útlevél-ellenőrzéshez (a hosszú sor mellett), és mutasd fel az útleved (E).`
      : bagTodo
        ? `2/3 Keresd meg a poggyászkiadó forgó szalagján a bőröndöd: ${BAG.color}, címke ${BAG.tag}. Menj közel hozzá, és vedd fel (E). Más bőröndje nem a tiéd!`
        : `${s.bagRequired ? '3/3' : '2/2'} Menj ki az előcsarnokba, a zöld KIJÁRAT tábla alatti nagy ajtóhoz (a terem végén), és nyomj E-t. Közben nézz körül, nagy a tömeg.`;
  } else if (!s.pass) {
    text = outside
      ? '1/5 Sétálj be a főbejáraton (az épület közepén a nagy nyílás). Szóköz: ugrás.'
      : `1/5 Check-in: keresd a(z) ${airline.name} pultsorát (${my.desks[0]}–${my.desks[1]}. pult, kiemelt kék tábla), és nyomj E-t. A járatod: ${my.flight} → ${my.dest}, ${my.time}.`;
  } else if (!s.security) text = '2/5 Biztonsági ellenőrzés: a terem végén, középen (E). A kapuk addig zárva vannak.';
  else if (!s.gateOpen) text = `3/5 Menj a ${GATE} kapuhoz: a csarnok jobb oldalán a KAPUK táblát követve a mólón, a kék sávot és a kiemelt kapujelzőt keresd. Olvasd le a beszállókártyád (E).`;
  else text = `4/5 Sétálj át a beszállóhídon a gépre, a folyosón a ${SEAT} üléshez (${SEAT_ROW}. sor, ${SEAT_KIND[SEAT_LETTER]}), és ülj le (E).`;
  if ($('term-goal').textContent !== text) $('term-goal').textContent = text;
  $('term-pass').style.display = s.pass && terminal.mode === 'departure' ? 'block' : 'none';
  $('term-pass').textContent = `Beszállókártya: ${FLIGHT_NO} · ${depAp.iata}→${arrAp.iata} · ${GATE} · ${SEAT}`;
}

function showPassCard() {
  $('pass-flight').textContent = FLIGHT_NO;
  $('pass-route').textContent = `${depAp.city} (${depAp.iata}) → ${arrAp.city} (${arrAp.iata})`;
  $('pass-gate').textContent = GATE;
  $('pass-seat').textContent = `${SEAT} (${SEAT_KIND[SEAT_LETTER]})`;
  $('pass-name').textContent = (PLAYER_NAME || 'UTAS / JÁTÉKOS').toUpperCase();
  $('pass-aircraft').textContent = `${airline.name} · ${cfg.name}`;
  $('pass-card').style.borderLeftColor = airline.primary;
  const c = $('pass-card');
  c.classList.add('show');
  setTimeout(() => c.classList.remove('show'), 6000);
}

function runProgress(ms, done) {
  const s = terminal.state;
  s.busy = true;
  const bar = $('term-progress');
  bar.style.display = 'block';
  bar.firstElementChild.style.transition = 'none';
  bar.firstElementChild.style.width = '0%';
  requestAnimationFrame(() => {
    bar.firstElementChild.style.transition = `width ${ms / 1000}s linear`;
    bar.firstElementChild.style.width = '100%';
  });
  setTimeout(() => {
    bar.style.display = 'none';
    s.busy = false;
    if (terminal) done();
  }, ms + 100);
}

function useInteractable(it) {
  const s = terminal.state;
  if (s.busy) return;
  if (it.id === 'checkin_other') {
    hud.toast(`Ez a ${it.airline} pultsora (${it.desks[0]}–${it.desks[1]}). A te járatod pultja a kék, kiemelt táblánál van.`, 4000);
  } else if (it.id === 'checkin') {
    s.pass = true;
    sound.cue('ding');
    BAG.checked = true;
    terminal.dropBag(BAG);
    hud.toast(`A check-in kész. A bőröndöd (${BAG.color}, címke ${BAG.tag}) elindult a szalagon, érkezéskor a poggyászkiadón találod. Itt a beszállókártyád.`, 6000);
    showPassCard();
    updateGoal();
  } else if (it.id === 'security') {
    if (!s.pass) return hud.toast('Előbb a check-in pulthoz kell menned, a beszállókártyád nélkül nem engednek át.', 4500);
    sound.cue('beep');
    runProgress(2600, () => {
      sound.cue('ding');
      terminal.openSecurity();
      hud.toast('Az ellenőrzésen átjutottál. A kapuk kinyíltak, mehetsz a csarnokba.', 4500);
      updateGoal();
    });
  } else if (it.id === 'shop') {
    hud.toast(`${it.name}: kellemes időtöltést! (A boltok egyelőre csak díszletek.)`, 3500);
  } else if (it.id === 'gate') {
    if (!s.pass) return hud.toast('Beszállókártya nélkül nem szállhatsz be. Előbb a check-in.', 4500);
    if (!s.security) return hud.toast('A biztonsági ellenőrzés kimaradt. Előbb oda menj.', 4500);
    runProgress(1500, () => {
      terminal.openGate();
      sound.cue('ding');
      sound.say(`Tisztelt utasaink! A ${arrAp.city} felé induló ${FLIGHT_NO} számú járat beszállása megkezdődött. Kérjük, a beszállókártyájukat készítsék elő.`);
      hud.toast(`A ${GATE} kapu kinyílt. Mehetsz a beszállóhídon a gépre.`, 5000);
      updateGoal();
    });
  } else if (it.id === 'seat') {
    s.seated = true;
    hud.toast(`Leültél a ${SEAT} helyre. Kapcsold be az övet, indulunk!`, 4000);
    board();
  } else if (it.id === 'passport') {
    runProgress(2200, () => {
      terminal.openPassport();
      sound.cue('ding');
      hud.toast('Az útlevél rendben. Az ellenőrző kapuk kinyíltak, mehetsz tovább.', 4500);
      updateGoal();
    });
  } else if (it.id === 'bag') {
    const b = it.bag?.userData.info;
    if (!b) return;
    if (terminal.takeBag(it.bag)) {
      sound.cue('ding');
      hud.toast(`Megvan a bőröndöd (${BAG.color}, címke ${BAG.tag})! Most már kimehetsz a kijáraton.`, 4500);
      updateGoal();
    } else {
      sound.cue('beep');
      hud.toast(`Ez nem a tiéd: ${b.color}, címke ${b.tag}. A tiéd: ${BAG.color}, címke ${BAG.tag}.`, 3500);
    }
  } else if (it.id === 'exit') {
    if (s.bagRequired && !s.bagClaimed) return hud.toast(`A bőröndöd még a szalagon van (${BAG.color}, címke ${BAG.tag}). Nélküle nem mehetsz ki.`, 4500);
    leaveAirport();
  }
}

function leaveAirport() {
  mode = 'done';
  sound.cue('ding');
  player.unlock();
  $('term-click').style.display = 'none';
  $('end-title').textContent = 'Megérkeztél!';
  $('end-text').textContent = `Elhagytad a ${arrAp.name} repteret (${arrAp.city}). Köszönjük, hogy ${depAp.city} és ${arrAp.city} között utaztál.`;
  $('end-screen').style.display = 'flex';
}

// ====================================================================== beszállás
async function board() {
  if (mode !== 'terminal') return;
  mode = 'boarding';
  player.unlock();
  $('term-click').style.display = 'none';
  document.body.classList.add('boarding');
  hud.overlay('Kényelmesen elhelyezkedsz…');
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
  if (!manual) manual = new ManualFlight(plan, { vrMS: cfg.performance?.vrMS ?? 72 });
  else manual.reset();
  if (!routeMap) routeMap = new RouteMap({ plan, depAp, arrAp, airports, airline, manual });
  if (!mini) mini = new MiniMap({ plan, manual, depAp, arrAp });
  f.viewerEl.style.visibility = 'visible';
  f.viewer.resize();
  f.rig.look.yaw = (f.rig.side * cfg.windowEye.yawDeg * Math.PI) / 180;
  f.rig.look.pitch = (cfg.windowEye.pitchDeg * Math.PI) / 180;
  setView(3);
  simT = 0;
  mode = 'flight'; // a ciklus mostantól rajzolja a Cesiumot (a táj betöltéséhez), a repülés még áll
  running = false;
  hud.overlay('Táj betöltése…\nA Google 3D csempék érkeznek a kifutó környékére.');
  await waitForTiles(f.tileset, 45000);
  hud.overlay('Kifutó magasságának mérése…');
  await sampleRunwayGround(f.viewer.scene, depGround);
  groundReady = true; // a gép csak a talajmagasság megmérése után jelenik meg, így nem ugrik és nem esik
  hud.overlay('');
  running = true;
  $('mini-map').classList.add('on');
  $('guide').classList.add('on');
  sound.setBus('flight');
  setControls('flight');
  hud.toast('Jó repülést! Egérhúzással vagy a nyilakkal körbenézhetsz az utastérben · 1/2/3 nézet · T időgyorsítás · L ugrás a leszállásig · P kézi vezetés / robotpilóta', 8000);
}

// ====================================================================== kiszállás (érkezés)
/** A befejezett út rögzítése az utasnaplóban (egyszer). */
function logTrip() {
  if (tripLogged) return;
  tripLogged = true;
  recordTrip({ from: depCode, to: arrCode, fromCity: depAp.city, toCity: arrAp.city, airline: airline.name, aircraft: cfg.name, km: plan.totalDistM / 1000, jumped: jumpedTrip, name: PLAYER_NAME });
  hud.toast(jumpedTrip ? 'Az út bekerült az utasnaplóba (ugrással, ezért külön jelölve).' : 'Az út bekerült az utasnaplóba: pecsét a két reptérről!', 5000);
}

async function deplane() {
  if (mode !== 'flight' || busy) return;
  logTrip();
  mode = 'arriving';
  $('arrive-prompt').style.display = 'none';
  hud.overlay('Felállsz, leemeled a csomagod, és kiszállsz…');
  await sleep(700);
  flight.viewerEl.style.visibility = 'hidden';
  flight.overlay.setMode(1, VIEW_FOV[1]);
  document.body.classList.remove('in-flight');
  startTerminal('arrival');
  mode = 'terminal';
  hud.overlay('');
  hud.toast('Isten hozott! Menj végig a beszállóhídon, majd a csarnokban az útlevél-ellenőrzéshez.', 6000);
}

// ====================================================================== Cesium (repülés)
/**
 * Ha a térkép nem tölthető be, megnézzük, melyik kérés mit válaszol (a tokent sosem írjuk ki):
 * 1) a Cesium ion „endpoint” kérés (hozzáférés az asset-hez), 2) a csempék gyökérfájlja.
 */
async function diagnoseIon(token) {
  const out = [];
  try {
    const r1 = await fetch(`https://api.cesium.com/v1/assets/${GOOGLE_3D_TILES_ASSET}/endpoint?access_token=${encodeURIComponent(token)}`, { headers: { Accept: 'application/json' } });
    let body = {};
    try { body = await r1.json(); } catch { /* nem JSON */ }
    out.push(`1. kérés (api.cesium.com … /assets/${GOOGLE_3D_TILES_ASSET}/endpoint): HTTP ${r1.status}${body.code ? ` · ${body.code}` : ''}${body.message ? ` · ${body.message}` : ''}`);
    if (!r1.ok) {
      const hint = {
        401: 'A token érvénytelen vagy lejárt. Hozz létre újat ion.cesium.com → Access Tokens, és frissítsd a VITE_CESIUM_TOKEN titkot (GitHub: Settings → Secrets → Actions), majd futtasd újra a kiadást.',
        403: 'A token él, de nincs joga ehhez az asset-hez. Nézd meg: (a) Asset Depot → „Google Photorealistic 3D Tiles” → Add to my assets; (b) a tokenen az „assets:read” jog be van-e kapcsolva; (c) a token „Allowed URLs” korlátozásában szerepel-e ez az oldal (https://vaktorsamuel-dot.github.io), vagy hagyd üresen; (d) a tokennél az asset-hozzáférés nincs-e „Selected assets” módra szűkítve úgy, hogy a Google asset kimaradt.',
        404: 'Az asset nem található a fiókodban: add hozzá az Asset Depotban.',
      }[r1.status];
      if (hint) out.push(hint);
      return out.join('\n');
    }
    const url = body.url;
    if (url && body.accessToken) {
      const r2 = await fetch(url, { headers: { Authorization: `Bearer ${body.accessToken}` } });
      out.push(`2. kérés (a csempék gyökérfájlja az ion szerverén): HTTP ${r2.status}`);
      if (r2.status === 403) out.push('A Cesium/Google oldali csempeszolgáltatás tiltja a kérést. Ilyenkor általában a Community csomag havi forgalmi kerete merült ki, vagy a Google szolgáltatás átmenetileg elutasít. Nézd meg az ion.cesium.com → Usage oldalt, és próbáld később.');
      else if (!r2.ok) out.push('A csempeszolgáltatás hibát ad, próbáld meg később.');
    }
  } catch (err) {
    out.push(`A diagnosztika sem futott le (${err.message || err}): hálózati hiba vagy a böngésző blokkolja a kérést.`);
  }
  return out.join('\n');
}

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
    const why = await diagnoseIon(token);
    throw new Error(
      'A Google 3D térkép nem tölthető be.\n\n' + why + '\n\nRészlet: ' + (e.message || e),
    );
  }
  scene.primitives.add(tileset);
  applyGraphics(viewer, tileset, graphics);
  // Előbb durva térkép (gyorsan megjelenik), a részletes csempék utána töltődnek (refineMap)
  tileset.maximumScreenSpaceError = Math.max(GRAPHICS[graphics].maxSSE * 3, 48);
  tileset.dynamicScreenSpaceError = true;
  mapCoarse = true;

  const aircraft = await loadAircraftModel(scene, cfg, airline);
  const rig = new CameraRig(viewer, cfg, { row: SEAT_ROW, letter: SEAT_LETTER });
  const overlay = new InteriorOverlay($('interior-host'), {
    seat: { row: SEAT_ROW, letter: SEAT_LETTER },
    routeText: `${depAp.icao} → ${arrAp.icao}`,
    airline,
    pixelRatio: GRAPHICS[graphics].resolutionScale,
  });
  env = new Environment({
    viewer, tileset, model: aircraft.model, tod: TOD_ID, wx: WX_ID, turb: TURB_ON,
    parkedS: plan.parkedIndex * plan.dt, arrLon: arrAp.lon,
    rainCanvas: $('rain-canvas'), interiorHost: $('interior-host'), drops: GRAPHICS[graphics].figures >= 28 ? 170 : 90,
  });
  // futómű, fékszárnyak, fények (kódból épített kiegészítők) és a földi szolgálat a kapunál
  let parts = null, ops = null;
  try {
    parts = await AircraftParts.create(scene, cfg.partsType || 'a320');
    env.extra.push(parts.model);
    ops = new GroundOps({ scene, plan, typeId: cfg.partsType || 'a320', env });
  } catch (e) {
    console.warn('A gép kiegészítő elemei nem töltődtek be:', e.message || e);
  }
  const credit = aircraft.usedPlaceholder ? 'Ideiglenes, saját készítésű modell' : cfg.credit || '';
  hud.setStatic({
    aircraftName: `${airline.name} · ${cfg.name}`,
    depAirport: depAp,
    arrAirport: arrAp,
    depEnd: plan.dep.ident,
    arrEnd: plan.arr.ident,
    credit,
  });
  console.info('Modell:', aircraft.usedPlaceholder ? 'ideiglenes' : cfg.model, aircraft.info);
  return { viewer, viewerEl, tileset, aircraft, rig, overlay, parts, ops, tmp: makeTmp() };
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
  setViewBoost(m !== 1);
  if (!mapCoarse) applyGraphics(flight.viewer, flight.tileset, graphics);
}

function updateScene(dtReal) {
  const { viewer, aircraft, rig, tmp, overlay } = flight;
  sampleAt(plan, simT, st);
  if (manual) {
    manual.apply(st); // kézi vezetésnél a terv fölé írja a játékos eltéréseit (robotpilótánál nem csinál semmit)
    const ov = manual.on || manual.mode === 'ga' || manual.mode === 'rollout';
    if (flight.parts) flight.parts.override = ov ? { gear: manual.gearDown, flap: FLAP_LEVELS[manual.flapLvl] } : null;
  }
  // Hibás érték (NaN) esetén a gép az utolsó jó helyén marad, a játék nem áll le.
  if (POSE_KEYS.every((k) => Number.isFinite(st[k]))) {
    for (const k of POSE_KEYS) lastGood[k] = st[k];
  } else {
    for (const k of POSE_KEYS) st[k] = lastGood[k] ?? 0;
    if (!poseWarned) { poseWarned = true; console.warn('Hibás pozícióérték, az utolsó jó helyzet marad.'); }
  }
  depGround.update(dtReal);
  arrGround.update(dtReal);
  const gDep = depGround.at(st.uDep);
  const gArr = arrGround.at(st.uArr);
  let alt = st.h + (1 - st.w) * gDep + st.w * gArr;
  if (Number.isFinite(alt)) lastAlt = alt;
  else alt = lastAlt; // sosem engedünk NaN magasságot a kamerához és a modellhez

  // napszak, időjárás, rázkódás (a rázkódás a gép pózát mozgatja: kívülről, a fülkéből és az ülésből is látszik)
  if (env) {
    const sh = env.update(dtReal, simT, { lat: st.lat, lon: st.lon, agl: Math.max(0, st.h), speed: st.v, view: rig.mode }, overlay);
    if (Number.isFinite(sh.pitch + sh.roll + sh.heave)) { st.pitch += sh.pitch; st.roll += sh.roll; alt += sh.heave; }
    sound.weatherTick(dtReal, { rain: env.rainLevel, turb: env.turbLevel });
  }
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
  rig.update(tmp.frame, tmp.levelFrame);
  aircraft.model.show = rig.modelVisible && groundReady;
  flight.parts?.update(tmp.frame, st, simT, env ? env.daylight : 1, rig.modelVisible && groundReady);
  flight.ops?.update(simT, st, depGround.at(plan.uDep[0] || 0), groundReady);
  if (rig.mode === 2) flight.overlay.setLook(rig.look2.yaw, rig.look2.pitch);
  else flight.overlay.setLook(rig.look.yaw, rig.look.pitch);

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
  jumpedTrip = true;
  busy = true;
  hud.overlay('Leszállás előkészítése…\nA célreptér tájának betöltése.');
  try {
    await ensureArrivalGround();
  } finally {
    simT = plan.finalIndex;
    afterJump();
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

/** A részletes (éles) csempék engedélyezése: a grafikai szint szerinti élesség, miután a durva kép megvan. */
function refineMap() {
  if (!mapCoarse || !flight) return;
  mapCoarse = false;
  applyGraphics(flight.viewer, flight.tileset, graphics);
}

/**
 * Amíg a játékos a terminálban van, a háttérben (láthatatlanul, másodpercenként kétszer) betöltjük a
 * felszállás előtti és a célreptér csempéit, hogy a repülés kezdetén már ott legyenek.
 */
function warmTiles(dt) {
  if (!flight || warmStep >= 2 || !plan) return;
  warmClock += dt;
  if (warmClock < 0.5) return;
  warmClock = 0;
  const first = warmT === 0;
  warmT += 0.5;
  const ap = warmStep === 0 ? { lat: plan.dep.lat, lon: plan.dep.lon, hdg: plan.dep.headingDeg } : { lat: plan.arr.landingLat, lon: plan.arr.landingLon, hdg: plan.arr.headingDeg };
  const cam = flight.viewer.camera;
  if (first) {
    cam.setView({ destination: Cesium.Cartesian3.fromDegrees(ap.lon, ap.lat, 260), orientation: { heading: Cesium.Math.toRadians(ap.hdg), pitch: Cesium.Math.toRadians(-14), roll: 0 } });
  }
  try { flight.viewer.render(); } catch { /* a játék nem áll le miatta */ }
  warmOk = flight.tileset.tilesLoaded ? warmOk + 1 : 0;
  if (warmOk >= 3 || warmT > 25) {
    warmStep++;
    warmT = 0;
    warmOk = 0;
    if (warmStep >= 2) console.info('A térkép előtöltése kész (felszállás és célreptér).');
  }
}

// ====================================================================== billentyűk
function cycleGraphics() {
  if (!flight && !terminal) return;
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
  if (k === 'n' && mode === 'flight' && routeMap) {
    routeMap.toggle();
    return;
  }
  if (k === 'escape' && routeMap?.open) {
    routeMap.toggle(false);
    return;
  }
  if (k === 'h') {
    toggleControls();
    return;
  }
  if (k === 'j' && mode !== 'boarding' && mode !== 'arriving') {
    toggleJump();
    return;
  }
  if (k === 'm') {
    hud.toast(sound.toggle() ? 'Hang: be' : 'Hang: ki', 1500);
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
  if (k === 'e' && endShown) return deplane();
  if (k === 'p') {
    toggleManual();
  } else if (k === 'k') {
    mini?.toggleBig();
  } else if (k === 'b' && manual?.on) {
    manual.gearDown = !manual.gearDown;
    hud.toast(`Futómű: ${manual.gearDown ? 'kiengedve' : 'behúzva'}`, 1800);
  } else if (k === 'v' && manual?.on) {
    manual.flapLvl = (manual.flapLvl + 1) % FLAP_LEVELS.length;
    hud.toast(`Fékszárny: ${FLAP_NAMES[manual.flapLvl]}`, 1800);
  } else if (k === '1' || k === '2' || k === '3') {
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
    manual?.reset();
    land('hide');
    tripLogged = false;
    jumpedTrip = false;
    announced.clear();
    endShown = false;
    $('arrive-prompt').style.display = 'none';
    hud.toast('Újraindítás');
  }
}

// ====================================================================== fő ciklus (30 FPS-re korlátozva)
const frameMs = 1000 / TARGET_FPS;
let last = performance.now();
let hudT = 0;
let goalT = 0;

// ====================================================================== vezetett kézi repülés
/** A terv idejének léptetése: robotpilótánál egyenletesen, kézi vezetésnél a gáz és az események szerint. */
function stepSim(dtReal) {
  let ts = timeScale;
  if (!manual) { simT = Math.min(plan.durationS, simT + dtReal * ts); return; }
  sampleAt(plan, simT, bsc);
  // kézi vezetés közben a talaj közelében nincs időgyorsítás (a felszállás és a leszállás valós időben megy)
  const near = (manual.on || manual.mode !== 'plan') && bsc.phase >= PHASE.ROLL && bsc.phase <= PHASE.ROLLOUT && (bsc.h < 900 || manual.mode !== 'plan');
  if (near && ts > 1) {
    ts = 1;
    if (!tsNoted) { tsNoted = true; hud.toast('Kézi vezetésnél a talaj közelében az időgyorsítás ki van kapcsolva (1×).', 3500); }
  } else if (!near) tsNoted = false;
  const k = {
    up: held.has('KeyW'), down: held.has('KeyS'), left: held.has('KeyA'), right: held.has('KeyD'),
    thrUp: held.has('ShiftLeft') || held.has('ShiftRight'), thrDown: held.has('KeyZ'),
  };
  const adv = manual.step(dtReal, dtReal * ts, k, simT, bsc);
  simT = Math.min(plan.durationS, simT + adv);
  for (const ev of manual.popEvents()) manualEvent(ev);
  if (manual.reposition != null) {
    simT = manual.reposition;
    manual.reposition = null;
    hud.toast('Új megközelítés: a gép a leszállási útvonal elejére állt.', 4500);
  }
}

function manualEvent(ev) {
  if (ev.type === 'mode') hud.toast(ev.manual ? 'Kézi vezetés (P: vissza a robotpilótához)' : ev.done ? 'Robotpilóta: a gép visszaért az útvonalra' : 'Robotpilóta: a gép visszatér az útvonalra', 3000);
  else if (ev.type === 'rotate') hud.toast('Felemelkedtél! Húzd be a futóművet (B), ha magasan vagy.', 3500);
  else if (ev.type === 'assist') hud.toast(ev.text, 4000);
  else if (ev.type === 'goaround') hud.toast(`Átstartolás! ${ev.why}. Emelkedj, a gép újra beáll.`, 6000);
  else if (ev.type === 'touchdown') land('show', ev);
}

/** Az L / J ugrás után a kézi állapot nullázása, a futómű és a fékszárny a terv szerint. */
function afterJump() {
  if (!manual) return;
  manual.jumped();
  sampleAt(plan, simT, bsc);
  manual.gearDown = bsc.h < 400;
  manual.flapLvl = bsc.h < 1200 ? 1 : 0;
}

function toggleManual() {
  if (!manual || !running || endShown) return;
  sampleAt(plan, simT, bsc);
  const ph = bsc.phase, h = bsc.h;
  const gearDown = ph <= PHASE.ROLL || ph === PHASE.ROLLOUT || ph >= PHASE.TAXI_IN || (ph === PHASE.CLIMB && h < 100) || ((ph === PHASE.DESCENT || ph === PHASE.FINAL) && h < 330);
  const flap = ph === PHASE.ROLL || ph === PHASE.HOLD ? 1 : ph === PHASE.ROLLOUT ? 3 : (ph === PHASE.FINAL || ph === PHASE.DESCENT) && h < 1500 ? (bsc.v < 90 ? 2 : 1) : ph === PHASE.CLIMB && bsc.v < 100 ? 1 : 0;
  manual.toggle({ gearDown, flapLvl: flap });
}

function land(what, ev) {
  const box = $('land-score');
  clearTimeout(lsTimer);
  if (what === 'hide') { box.classList.remove('on'); return; }
  $('ls-title').textContent = `Leszállás: ${ev.grade}`;
  $('ls-pts').textContent = `${ev.pts} / 100`;
  const f = (n, d = 1) => n.toLocaleString('hu-HU', { maximumFractionDigits: d });
  $('ls-rows').innerHTML = `<span>Puhaság (süllyedés ${f(ev.vs * 196.85, 0)} láb/perc)</span><b>${ev.soft} / 50</b><span>Pontosság: tengelytől ${f(Math.abs(ev.cross), 0)} m ${ev.cross > 0 ? 'jobbra' : 'balra'}</span><b>${ev.centre} / 30</b><span>Hossz: ${ev.dU >= 0 ? f(ev.dU, 0) + ' m-rel a célponton túl' : f(-ev.dU, 0) + ' m-rel a célpont előtt'}</span><b>${ev.pos} / 20</b>`;
  $('ls-notes').textContent = ev.notes.length ? `Megjegyzés: ${ev.notes.join(', ')}.` : 'A célpont a küszöb után kb. 300 m.';
  box.classList.add('on');
  lsTimer = setTimeout(() => box.classList.remove('on'), 16000);
}

/** Iránymutató nyíl és rövid utasítás (0,1 mp-enként frissül). */
function guideTick(dt) {
  guideT += dt;
  if (guideT < 0.1 || !manual) return;
  guideT = 0;
  const a = manual.advice;
  const box = $('guide');
  box.classList.toggle('warn', a.tone === 'warn');
  box.classList.toggle('alert', a.tone === 'alert');
  $('guide-text').textContent = a.text;
  const active = manual.on || manual.mode !== 'plan';
  $('guide-mode').textContent = manual.mode === 'ga' ? 'Átstartolás' : active ? 'Kézi vezetés' : manual.ret ? 'Visszatérés' : 'Robotpilót';
  const thr = Math.round(manual.thr * 100);
  $('guide-sub').textContent = active ? `Futómű: ${manual.gearDown ? 'ki' : 'be'} (B) · Fékszárny: ${FLAP_NAMES[manual.flapLvl]} (V) · Gáz: ${thr > 0 ? '+' : ''}${thr}%` : 'P – kézi vezetés';
  const cv = $('guide-arrow'), c = cv.getContext('2d');
  c.clearRect(0, 0, 96, 96);
  const dx = a.ex, dy = a.ey, m = Math.hypot(dx, dy);
  c.save(); c.translate(48, 48);
  if (m < 0.18 || manual.mode !== 'plan') {
    c.strokeStyle = a.tone === 'ok' ? '#5cff9a' : '#ffb43c'; c.lineWidth = 7; c.lineCap = 'round'; c.lineJoin = 'round';
    c.beginPath(); c.moveTo(-22, 2); c.lineTo(-7, 18); c.lineTo(24, -18); c.stroke();
  } else {
    c.rotate(Math.atan2(dx, dy)); // 0 = felfelé (emelkedj), + = jobbra
    c.fillStyle = a.tone === 'alert' ? '#ff5a4e' : a.tone === 'warn' ? '#ffb43c' : '#6aa5ff';
    const L = 20 + 20 * Math.min(1, m);
    c.beginPath(); c.moveTo(0, -L); c.lineTo(20, -L + 22); c.lineTo(8, -L + 22); c.lineTo(8, L - 8); c.lineTo(-8, L - 8); c.lineTo(-8, -L + 22); c.lineTo(-20, -L + 22); c.closePath(); c.fill();
  }
  c.restore();
}

function loop(now) {
  requestAnimationFrame(loop);
  const elapsed = now - last;
  if (elapsed < frameMs - 2) return;
  const dtReal = Math.min(elapsed / 1000, 0.1);
  last = now;

  try {
    if (mode === 'terminal' && terminal) {
      player.update(dtReal);
      terminal.update(dtReal, player.pos.x, player.pos.z);
      sound.terminalTick(dtReal, { zone: terminal.zoneOf(player.pos.x, player.pos.z), moving: player.locked && Math.hypot(player.vel.x, player.vel.y) > 0.5, running: player.keys.has('ShiftLeft') || player.keys.has('ShiftRight') });
      goalT += dtReal;
      if (goalT > 0.5) {
        goalT = 0;
        updateGoal();
      }
      const n = player.locked ? terminal.nearest(player.pos.x, player.pos.z) : null;
      const p = $('term-prompt');
      p.textContent = n ? n.text : '';
      p.style.display = n ? 'block' : 'none';
      terminal.render();
      warmTiles(dtReal);
    } else if (mode === 'flight' && flight) {
      refineMap();
      if (flight.rig.mode === 3 || flight.rig.mode === 2) {
        const k = lookKeys;
        const sp = dtReal * 1.6;
        if (k.size) flight.rig.nudge(((k.has('ArrowLeft') ? 1 : 0) - (k.has('ArrowRight') ? 1 : 0)) * sp, ((k.has('ArrowUp') ? 1 : 0) - (k.has('ArrowDown') ? 1 : 0)) * sp);
      }
      if (running && !paused && !busy) stepSim(dtReal);
      updateScene(dtReal);
      if (running) {
        sound.flightTick(dtReal, { phase: st.phase, speed: st.v, view: flight.rig.mode, timeScale: paused ? 1 : timeScale });
        announce(st.phase);
      }
      flight.viewer.render();
      routeMap?.update(dtReal, simT, st);
      if (running) { mini?.update(dtReal, simT, st, st.hdg); guideTick(dtReal); }
      flight.overlay.tick(dtReal, {
        pitch: st.pitch, roll: st.roll, hdg: st.hdg,
        speedKt: st.v * 1.94384, altFt: (st.altMsl || 0) * 3.28084, vsFpm: st.vs * 196.85,
      });
      hudT += dtReal;
      if (hudT >= 0.2) {
        hudT = 0;
        hud.update({ ...st, viewName: VIEW_NAMES[flight.rig.mode], timeScale, paused, graphics: GRAPHICS[graphics].label, showFps, fps });
      }
      if (running && !endShown && st.phase === PHASE.PARKED && simT >= plan.durationS - 0.5) {
        endShown = true;
        logTrip();
        $('arrive-prompt').style.display = 'block';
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
