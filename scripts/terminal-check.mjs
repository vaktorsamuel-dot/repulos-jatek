// A terminál ellenőrzése böngésző nélkül: felépíti a jelenetet (canvas-szal megtévesztve), majd rácson megvizsgálja,
// hogy a belépéstől a kapuig el lehet-e jutni, és hogy a biztonsági kapuk addig zárva tartják-e az utat.
// Használat: npm run terminal:check
import * as THREE from 'three';
import { readFileSync } from 'node:fs';

// minimális "canvas" a textúrákhoz (nem rajzol, csak elfogadja a hívásokat)
const noop = new Proxy(function () {}, { get: (_t, k) => (k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : noop), apply: () => noop, set: () => true });
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => noop, style: {} }) };

const { Terminal } = await import('../src/terminal/terminal.js');
const airports = JSON.parse(readFileSync(new URL('../src/data/airports.json', import.meta.url)));
const aircraft = JSON.parse(readFileSync(new URL('../src/data/aircraft.json', import.meta.url)));

const t = Object.create(Terminal.prototype);
Object.assign(t, {
  o: { airport: airports.LHBP, dest: airports.EGLL, aircraft: aircraft.a320, flightNo: 'RJ 2026', seat: '12A', gate: 'A12' },
  scene: new THREE.Scene(), colliders: [], interactables: [], laneGates: [], fixedTextures: [],
  state: { pass: false, security: false, busy: false },
});
t.build();

let meshes = 0, tris = 0;
t.scene.traverse((o) => {
  if (o.isMesh) {
    meshes++;
    const idx = o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count;
    tris += (idx / 3) * (o.isInstancedMesh ? o.count : 1);
  }
});
console.log(`Jelenet: ${meshes} háló, ~${Math.round(tris)} háromszög, ${t.colliders.length} ütköző, ${t.interactables.length} használható pont`);

// ---- bejárhatóság ----
const R = 0.32, STEP = 0.2;
const X0 = -22, X1 = 22, Z0 = -80, Z1 = 16;
const nx = Math.round((X1 - X0) / STEP), nz = Math.round((Z1 - Z0) / STEP);
const free = (x, z) => {
  for (const c of t.colliders) {
    if (!c.active) continue;
    const cx = Math.max(c.x0, Math.min(x, c.x1)), cz = Math.max(c.z0, Math.min(z, c.z1));
    if ((x - cx) ** 2 + (z - cz) ** 2 < R * R) return false;
  }
  return true;
};
function reach(from) {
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
}
const spawn = { x: 0, z: 11.5 };
const ok = (b) => (b ? 'IGEN' : 'NEM');
let fail = 0;
const expect = (label, got, want) => { const pass = got === want; if (!pass) fail++; console.log(`${pass ? '✓' : '✗'} ${label}: ${ok(got)} (elvárt: ${ok(want)})`); };

let r = reach(spawn);
expect('A spawn szabad', free(spawn.x, spawn.z), true);
for (const it of t.interactables.filter((i) => i.id === 'checkin')) expect(`Check-in pont (${it.x}, ${it.z}) elérhető`, r(it.x, it.z), true);
const sec = t.interactables.find((i) => i.id === 'security');
expect('Biztonsági pont elérhető', r(sec.x, sec.z), true);
expect('Zárt biztonsági kapu: a csarnok NEM érhető el', r(0, -20), false);
expect('Zárt biztonsági kapu: a kapu NEM érhető el', r(14.6, -70), false);

t.openSecurity();
r = reach(spawn);
expect('Nyitott kapu: a csarnok elérhető', r(0, -20), true);
for (const s of t.interactables.filter((i) => i.id === 'shop')) expect(`Bolt (${s.name}) pultja elérhető`, r(s.x, s.z), true);
const gate = t.interactables.find((i) => i.id === 'gate');
expect('Kapuajtó elérhető', r(gate.x, gate.z), true);
expect('Várószék-sor mellett átjárható (x=0, z=-55)', r(0, -55), true);
expect('Falon kívül nem érhető el (x=-18, z=-20)', r(-18, -20), false);
expect('Üvegfalon túl nem érhető el (x=18, z=-40)', r(18, -40), false);

// minden használható pont elég közel van-e valamilyen járható helyhez
for (const it of t.interactables) if (!r(it.x, it.z) && !t.state.security) console.log('  (megjegyzés: nem elérhető:', it.id, it.x, it.z, ')');
if (fail) { console.log(`\n${fail} ellenőrzés sikertelen`); process.exitCode = 1; } else console.log('\nMinden ellenőrzés rendben.');
