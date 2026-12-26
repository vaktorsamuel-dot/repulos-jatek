// A reptér ellenőrzése böngésző nélkül: felépíti a jelenetet (canvas-szal megtévesztve), majd rácson megvizsgálja,
// hogy az indulás útvonala (előtér → bejárat → check-in → biztonság → kapu → híd → gép → ülés) és az érkezés útvonala
// (gép → híd → csarnok → útlevél-ellenőrzés → előcsarnok → kijárat) végigjárható-e, és hogy a zárt kapuk tényleg zárnak.
// Használat: npm run terminal:check
import * as THREE from 'three';
import { readFileSync } from 'node:fs';

const noop = new Proxy(function () {}, { get: (_t, k) => (k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : noop), apply: () => noop, set: () => true });
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => noop, style: {} }) };

const { Terminal, startPos, gateGeom, PIER, FRONT, MY_ROW } = await import('../src/terminal/terminal.js');
const { rowZ } = await import('../src/interior/cabin.js');
const { buildFlights } = await import('../src/data/flights.js');
const airports = JSON.parse(readFileSync(new URL('../src/data/airports.json', import.meta.url)));
const aircraft = JSON.parse(readFileSync(new URL('../src/data/aircraft.json', import.meta.url)));
const airlines = JSON.parse(readFileSync(new URL('../src/data/airlines.json', import.meta.url)));
const mkFlights = (dep, dest, air) => buildFlights({ depCode: dep, depCity: airports[dep].city, destCity: airports[dest].city, destIata: airports[dest].iata, airlines, myAirline: air, flightNo: 'XX 2026', airports });
let FL = mkFlights('LHBP', 'EGLL', 'wizz');
const o = (mode) => ({ airport: airports.LHBP, dest: airports.EGLL, aircraft: aircraft.a320, airlines, flights: FL, airline: airlines.wizz, flightNo: 'XX 2026', seat: '12A', gate: FL.my.gateLabel, mode });

const R = 0.32, STEP = 0.4;
const X0 = -56, X1 = 240, Z0 = -80, Z1 = 64;
const nx = Math.round((X1 - X0) / STEP), nz = Math.round((Z1 - Z0) / STEP);
const mk = (t) => {
  const free = (x, z) => {
    for (const c of t.colliders) {
      if (!c.active) continue;
      const cx = Math.max(c.x0, Math.min(x, c.x1)), cz = Math.max(c.z0, Math.min(z, c.z1));
      if ((x - cx) ** 2 + (z - cz) ** 2 < R * R) return false;
    }
    return true;
  };
  const reach = (from) => {
    const seen = new Uint8Array(nx * nz);
    const ix = (x) => Math.round((x - X0) / STEP), iz = (z) => Math.round((z - Z0) / STEP);
    const q = [[ix(from.x), iz(from.z)]];
    seen[q[0][1] * nx + q[0][0]] = 1;
    for (let h = 0; h < q.length; h++) {
      const [a, b] = q[h];
      for (const [da, db] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a2 = a + da, b2 = b + db;
        if (a2 < 0 || b2 < 0 || a2 >= nx || b2 >= nz || seen[b2 * nx + a2]) continue;
        if (!free(X0 + a2 * STEP, Z0 + b2 * STEP)) continue;
        seen[b2 * nx + a2] = 1;
        q.push([a2, b2]);
      }
    }
    // a pont maga lehet emberrel foglalt: elég, ha 1,2 m-en belül van elérhető cella
    return (x, z, rad = 0) => {
      for (let dx = -rad; dx <= rad; dx += STEP) for (let dz = -rad; dz <= rad; dz += STEP) if (dx * dx + dz * dz <= rad * rad && seen[iz(z + dz) * nx + ix(x + dx)] === 1) return true;
      return false;
    };
  };
  return { free, reach };
};

let fail = 0;
const ok = (b) => (typeof b === 'number' ? String(b) : b ? 'IGEN' : 'NEM');
const expect = (label, got, want) => { const pass = got === want; if (!pass) fail++; console.log(`${pass ? '✓' : '✗'} ${label}: ${ok(got)} (elvárt: ${ok(want)})`); };
const stats = (t) => {
  let meshes = 0, tris = 0;
  t.scene.traverse((m) => {
    if (m.isMesh) {
      meshes++;
      const idx = m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count;
      tris += (idx / 3) * (m.isInstancedMesh ? m.count : 1);
    }
  });
  return `${meshes} háló, ~${Math.round(tris)} háromszög, ${t.colliders.length} ütköző, ${t.interactables.length} használható pont, ${t.crowd.n} ember, ${t.crowd.walkers.length} sétáló`;
};
const it = (t, id) => t.interactables.find((i) => i.id === id);

const runMode = (label, dep, dest, air) => {
  FL = mkFlights(dep, dest, air);
  const G = gateGeom(FL.myGate);
  const dz = G.doorZ;
  console.log(`\n=== ${label}: ${dep} → ${dest}, ${airlines[air].name}, kapu ${FL.my.gateLabel}, pult ${FL.my.desks.join('–')} ===`);
  // a tábla és a valóság egyezik
  const gates = new Set(FL.rows.map((x) => x.gate));
  expect('8 különböző kapu a táblán', gates.size, 8);
  expect('Egy saját sor', FL.rows.filter((x) => x.mine).length, 1);
  expect('A saját kapu a déli oldalon (A1–A4)', FL.myGate < 4, true);

  let t = new Terminal(null, { ...o('departure'), airport: airports[dep], dest: airports[dest], airline: airlines[air] });
  console.log('Jelenet:', stats(t));
  let { free, reach } = mk(t);
  const sp = startPos('departure', FL.myGate);
  let r = reach(sp);
  expect('A kezdőhely (előtér) szabad', free(sp.x, sp.z), true);
  expect('A bejárat nyílása járható', r(0, FRONT), true);
  expect('A bejárat mellett a fal zár', r(-10, FRONT), false);
  expect('Az útra nem lehet kimenni', r(0, FRONT + 31), false);
  const ck = t.interactables.filter((i) => i.id === 'checkin');
  expect('Pontosan egy saját check-in pont', ck.length, 1);
  expect('A többi légitársaság pultja is van (7)', t.interactables.filter((i) => i.id === 'checkin_other').length, 7);
  for (const c of t.interactables.filter((i) => i.id.startsWith('checkin'))) expect(`Check-in pont (${c.airline}) elérhető`, r(c.x, c.z, 1.2), true);
  const sec = t.interactables.find((i) => i.id === 'security');
  expect('Biztonsági pont elérhető', r(sec.x, sec.z, 1.2), true);
  expect('Zárt biztonság: a csarnok NEM érhető el', r(0, -20), false);
  expect('Zárt biztonság: a móló NEM érhető el', r(100, PIER.zc), false);
  t.openSecurity();
  ({ free, reach } = mk(t));
  r = reach(sp);
  expect('Nyitott biztonság: a csarnok elérhető', r(0, -20), true);
  expect('A móló eleje elérhető', r(24, PIER.zc), true);
  expect('A móló vége elérhető', r(226, PIER.zc), true);
  for (const s of t.interactables.filter((i) => i.id === 'shop')) expect(`Bolt (${s.name}) elérhető`, r(s.x, s.z, 1.2), true);
  const gate = t.interactables.find((i) => i.id === 'gate');
  expect('A kapuhoz el lehet jutni', r(gate.x, gate.z, 1.2), true);
  expect('Zárt beszállókapu: a híd NEM érhető el', r(G.gx - 5, PIER.z1 + 2), false);
  expect('Zárt beszállókapu: az ülés NEM érhető el', r(G.gx, dz + rowZ(MY_ROW)), false);
  for (let i = 0; i < 8; i++) {
    const g = gateGeom(i);
    if (i === FL.myGate) continue;
    expect(`A(z) A${i + 1} kapu hídja nem járható (csak díszlet)`, r(g.south ? g.gx - 5 : g.gx + 5, g.south ? PIER.z1 + 2 : PIER.z0 - 2), false);
  }
  expect('Falon kívül nem érhető el', r(-40, -20), false);
  t.openGate();
  ({ free, reach } = mk(t));
  r = reach(sp);
  expect('Nyitott kapu: a híd elérhető', r(G.gx - 5, PIER.z1 + 2), true);
  expect('A gép ajtaja elérhető', r(G.gx - 1.5, dz), true);
  expect('A folyosón végig lehet menni a 30. sorig', r(G.gx, dz + rowZ(30)), true);
  const seat = t.interactables.find((i) => i.id === 'seat');
  expect('A 12A melletti folyosó (leülés) elérhető', r(seat.x, seat.z, 1.2), true);
  expect('A gép mellett nem lehet kimenni', r(G.gx + 6, dz), false);

  t = new Terminal(null, { ...o('arrival'), airport: airports[dest], dest: airports[dep], airline: airlines[air] });
  console.log('Érkezés jelenet:', stats(t));
  ({ free, reach } = mk(t));
  const sa = startPos('arrival', FL.myGate);
  r = reach(sa);
  expect('A kezdőhely (a gép folyosója) szabad', free(sa.x, sa.z), true);
  expect('A híd elérhető', r(G.gx - 5, PIER.z1 + 2), true);
  expect('A móló elérhető', r(100, PIER.zc), true);
  expect('A csarnok északi fele elérhető (z=-60)', r(5, -60), true);
  const pass = t.interactables.find((i) => i.id === 'passport');
  expect('Az útlevél-ellenőrző pont elérhető', r(pass.x, pass.z, 1.2), true);
  expect('Útlevél nélkül a csarnok déli fele NEM érhető el', r(0, -25), false);
  expect('Útlevél nélkül a kijárat NEM érhető el', r(0, FRONT - 5), false);
  t.openPassport();
  ({ free, reach } = mk(t));
  r = reach(sa);
  expect('Útlevél után a csarnok déli fele elérhető', r(0, -25), true);
  expect('A biztonsági zónán át a nagy csarnok elérhető', r(0, 5), true);
  const ex = t.interactables.find((i) => i.id === 'exit');
  expect('A kijárat elérhető', r(ex.x, ex.z, 1.2), true);
  expect('Az előtér elérhető', r(0, FRONT + 5), true);
};
runMode('INDULÁS + ÉRKEZÉS', 'LHBP', 'EGLL', 'wizz');
runMode('INDULÁS + ÉRKEZÉS', 'EGLL', 'LHBP', 'ba');
runMode('INDULÁS + ÉRKEZÉS', 'LHBP', 'EGLL', 'tk');

if (fail) { console.log(`\n${fail} ellenőrzés sikertelen`); process.exitCode = 1; } else console.log('\nMinden ellenőrzés rendben.');
