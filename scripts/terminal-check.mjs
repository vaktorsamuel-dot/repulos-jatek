// A reptér ellenőrzése böngésző nélkül: felépíti a jelenetet (canvas-szal megtévesztve), majd rácson megvizsgálja,
// hogy az indulás útvonala (előtér → bejárat → check-in → biztonság → kapu → híd → gép → ülés) és az érkezés útvonala
// (gép → híd → csarnok → útlevél-ellenőrzés → előcsarnok → kijárat) végigjárható-e, és hogy a zárt kapuk tényleg zárnak.
// Használat: npm run terminal:check
import * as THREE from 'three';
import { readFileSync } from 'node:fs';

const noop = new Proxy(function () {}, { get: (_t, k) => (k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : noop), apply: () => noop, set: () => true });
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => noop, style: {} }) };

const { Terminal, START, PLANE_X, DOOR_Z } = await import('../src/terminal/terminal.js');
const { rowZ } = await import('../src/interior/cabin.js');
const airports = JSON.parse(readFileSync(new URL('../src/data/airports.json', import.meta.url)));
const aircraft = JSON.parse(readFileSync(new URL('../src/data/aircraft.json', import.meta.url)));
const o = (mode) => ({ airport: airports.LHBP, dest: airports.EGLL, aircraft: aircraft.a320, flightNo: 'RJ 2026', seat: '12A', gate: 'A12', mode });

const R = 0.32, STEP = 0.25;
const X0 = -42, X1 = 46, Z0 = -82, Z1 = 64;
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
    return (x, z) => seen[iz(z) * nx + ix(x)] === 1;
  };
  return { free, reach };
};

let fail = 0;
const ok = (b) => (b ? 'IGEN' : 'NEM');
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

// ================= INDULÁS =================
console.log('=== INDULÁS ===');
let t = new Terminal(null, o('departure'));
console.log('Jelenet:', stats(t));
let { free, reach } = mk(t);
const sp = START.departure;
let r = reach(sp);
expect('A kezdőhely (előtér) szabad', free(sp.x, sp.z), true);
expect('Az előtér bejárható (x=-25, z=25)', r(-25, 25), true);
expect('A bejárat nyílása járható (x=0, z=14)', r(0, 14), true);
expect('A bejárat jobb szélén is át lehet menni (x=4, z=14)', r(4, 14), true);
expect('A bejárat mellett a fal zár (x=-10, z=14)', r(-10, 14), false);
expect('Az útra nem lehet kimenni (z=48)', r(0, 48), false);
expect('Oldalt nem lehet kimenni (x=-40, z=25)', r(-40, 25), false);
for (const c of t.interactables.filter((i) => i.id === 'checkin')) expect(`Check-in pont (${c.x}, ${c.z}) elérhető`, r(c.x, c.z), true);
const sec = it(t, 'security');
expect('Biztonsági pont elérhető', r(sec.x, sec.z), true);
expect('Zárt biztonsági kapu: a biztonsági zóna belseje NEM érhető el', r(0, -9), false);
expect('Zárt biztonsági kapu: a csarnok NEM érhető el', r(0, -20), false);
expect('Zárt biztonsági kapu: a kapu NEM érhető el', r(14.4, -70), false);
expect('A zárt kapunál a gép belseje NEM érhető el (ülés)', r(PLANE_X, DOOR_Z + rowZ(12)), false);

t.openSecurity();
({ free, reach } = mk(t));
r = reach(sp);
expect('Nyitott biztonság: a csarnok elérhető', r(0, -20), true);
for (const s of t.interactables.filter((i) => i.id === 'shop')) expect(`Bolt (${s.name}) pultja elérhető`, r(s.x, s.z), true);
const gate = it(t, 'gate');
expect('A kapuhoz el lehet jutni', r(gate.x, gate.z), true);
expect('Zárt beszállókapu: a híd NEM érhető el', r(25, DOOR_Z), false);
expect('Zárt beszállókapu: az ülés NEM érhető el', r(PLANE_X, DOOR_Z + rowZ(12)), false);
expect('Várószék-sor mellett átjárható (x=0, z=-55)', r(0, -55), true);
expect('Falon kívül nem érhető el (x=-18, z=-20)', r(-18, -20), false);
expect('Üvegfalon túl nem érhető el (x=18, z=-40)', r(18, -40), false);

t.openGate();
({ free, reach } = mk(t));
r = reach(sp);
expect('Nyitott kapu: a beszállóhíd elérhető', r(25, DOOR_Z), true);
expect('A gép ajtaja elérhető', r(PLANE_X - 1.5, DOOR_Z), true);
expect('A folyosón végig lehet menni a 30. sorig', r(PLANE_X, DOOR_Z + rowZ(30)), true);
const seat = it(t, 'seat');
expect('A 12A melletti folyosó (leülés) elérhető', r(seat.x, seat.z), true);
expect('A gépen kívül, a szárny alatt nem lehet kimenni (x=40, z=-70)', r(40, DOOR_Z), false);
expect('A híd oldalán nem lehet kilépni (x=25, z=-73)', r(25, -73), false);

// ================= ÉRKEZÉS =================
console.log('\n=== ÉRKEZÉS ===');
t = new Terminal(null, o('arrival'));
console.log('Jelenet:', stats(t));
({ free, reach } = mk(t));
const sa = START.arrival;
r = reach(sa);
expect('A kezdőhely (a gép folyosója) szabad', free(sa.x, sa.z), true);
expect('A híd elérhető', r(25, DOOR_Z), true);
expect('A csarnok északi fele (gate) elérhető', r(8, -60), true);
const pass = it(t, 'passport');
expect('Az útlevél-ellenőrző pont elérhető', r(pass.x, pass.z), true);
expect('Útlevél nélkül a csarnok déli fele NEM érhető el (z=-30)', r(0, -30), false);
expect('Útlevél nélkül a kijárat NEM érhető el', r(0, 12), false);
for (const x of [-6, 0, 6]) expect(`Útlevél nélkül a(z) ${x}. sáv zárva (z=-47)`, r(x, -47), false);

t.openPassport();
({ free, reach } = mk(t));
r = reach(sa);
expect('Útlevél után a csarnok déli fele elérhető (z=-30)', r(0, -30), true);
expect('A biztonsági zónán át az előcsarnok elérhető (z=5)', r(0, 5), true);
const ex = it(t, 'exit');
expect('A kijárat elérhető', r(ex.x, ex.z), true);
expect('A bejárat és az előtér elérhető (z=30)', r(0, 30), true);

if (fail) { console.log(`\n${fail} ellenőrzés sikertelen`); process.exitCode = 1; } else console.log('\nMinden ellenőrzés rendben.');
