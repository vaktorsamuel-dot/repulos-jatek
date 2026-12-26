// Ideiglenes, saját készítésű A320-szerű modell (egyszerű formák). Nem külső anyag, nincs licenckötelezettség.
// Használat: npm run model:placeholder   ->   public/models/a320_placeholder.glb
// Koordináták: Y fel, előre +Z, a törzs tengelye Y=0, a kerekek alja Y=-4.0 (a gép középpontja a modell közepén).
import { writeFileSync, mkdirSync } from 'node:fs';

const mats = {
  body: { name: 'torzs_feher', color: [0.93, 0.94, 0.96, 1] },
  wing: { name: 'szarny_szurke', color: [0.72, 0.74, 0.78, 1] },
  engine: { name: 'hajtomu_szurke', color: [0.55, 0.57, 0.6, 1] },
  tail: { name: 'vezersik_festheto', color: [0.12, 0.3, 0.62, 1] },
  gear: { name: 'futo_fekete', color: [0.08, 0.08, 0.09, 1] },
};
const B = Object.fromEntries(Object.keys(mats).map((k) => [k, { pos: [], nor: [], idx: [] }]));

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

// Háromszög a kívánt normálisok szerint tájolva (a sorrendet a normális átlagához igazítja)
function tri(b, p, n) {
  const c = cross(sub(p[1], p[0]), sub(p[2], p[0]));
  const avg = [n[0][0] + n[1][0] + n[2][0], n[0][1] + n[1][1] + n[2][1], n[0][2] + n[1][2] + n[2][2]];
  if (dot(c, avg) < 0) {
    p = [p[0], p[2], p[1]];
    n = [n[0], n[2], n[1]];
  }
  const base = b.pos.length / 3;
  for (let i = 0; i < 3; i++) {
    b.pos.push(...p[i]);
    b.nor.push(...n[i]);
  }
  b.idx.push(base, base + 1, base + 2);
}

// Szimmetrikus testek: állomások (z, sugár) mentén kialakított henger
function loft(b, stations, cx, cy, seg = 16) {
  for (let s = 0; s < stations.length - 1; s++) {
    const [z0, r0] = stations[s];
    const [z1, r1] = stations[s + 1];
    for (let k = 0; k < seg; k++) {
      const a0 = (k / seg) * Math.PI * 2;
      const a1 = ((k + 1) / seg) * Math.PI * 2;
      const P = (z, r, a) => [cx + Math.cos(a) * r, cy + Math.sin(a) * r, z];
      const N = (a) => [Math.cos(a), Math.sin(a), 0];
      const q = [P(z0, r0, a0), P(z0, r0, a1), P(z1, r1, a1), P(z1, r1, a0)];
      const nn = [N(a0), N(a1), N(a1), N(a0)];
      tri(b, [q[0], q[1], q[2]], [nn[0], nn[1], nn[2]]);
      tri(b, [q[0], q[2], q[3]], [nn[0], nn[2], nn[3]]);
    }
  }
}

// Konvex sokszög kihúzása (hasáb). map(a, b, c) -> [x, y, z]
function prism(b, poly, c0, c1, map) {
  const bot = poly.map(([a, bb]) => map(a, bb, c0));
  const top = poly.map(([a, bb]) => map(a, bb, c1));
  const all = [...bot, ...top];
  const ctr = all.reduce((s, p) => [s[0] + p[0], s[1] + p[1], s[2] + p[2]], [0, 0, 0]).map((x) => x / all.length);
  const face = (pts) => {
    const n0 = norm(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])));
    const fc = pts.reduce((s, p) => [s[0] + p[0], s[1] + p[1], s[2] + p[2]], [0, 0, 0]).map((x) => x / pts.length);
    const n = dot(n0, sub(fc, ctr)) < 0 ? n0.map((x) => -x) : n0;
    for (let i = 1; i < pts.length - 1; i++) tri(b, [pts[0], pts[i], pts[i + 1]], [n, n, n]);
  };
  face(bot);
  face(top);
  for (let i = 0; i < poly.length; i++) {
    const j = (i + 1) % poly.length;
    face([bot[i], bot[j], top[j], top[i]]);
  }
}
const boxXYZ = (b, x0, x1, y0, y1, z0, z1) =>
  prism(b, [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], y0, y1, (a, bb, c) => [a, c, bb]);

// ---- A320 arányok ----
loft(B.body, [[18.8, 0.05], [18.2, 0.8], [17.0, 1.5], [15.0, 1.93], [12.0, 2.0], [-12.0, 2.0], [-14.5, 1.85], [-17.0, 1.1], [-18.8, 0.3]], 0, 0);
for (const sd of [-1, 1]) {
  // szárny (X oldal, Z hossz, Y vastagság), enyhe nyilazással
  prism(B.wing, [[2, 2.5], [17.9, -4.9], [17.9, -6.5], [2, -4.1]].map(([x, z]) => [sd * x, z]), -1.6, -1.1, (a, bb, c) => [a, c, bb]);
  // szárnyvég (sharklet)
  prism(B.wing, [[-5.2, -1.45], [-6.5, -1.45], [-6.5, -0.3], [-6.1, -0.3]], sd * 17.9 - 0.05, sd * 17.9 + 0.05, (a, bb, c) => [c, bb, a]);
  // vízszintes vezérsík
  prism(B.wing, [[1, -14.0], [6.2, -17.2], [6.2, -18.3], [1, -17.4]].map(([x, z]) => [sd * x, z]), 0.45, 0.65, (a, bb, c) => [a, c, bb]);
  // hajtómű + pilon
  loft(B.engine, [[3.9, 0.9], [3.4, 1.15], [2.0, 1.18], [-0.6, 1.0], [-1.4, 0.55]], sd * 5.7, -2.35);
  boxXYZ(B.wing, sd * 5.7 - 0.12, sd * 5.7 + 0.12, -2.0, -1.1, -0.2, 2.6);
  // főfutó
  boxXYZ(B.gear, sd * 3.6 - 0.1, sd * 3.6 + 0.1, -4.0 + 0.5, -1.9, -1.7, -1.5);
  boxXYZ(B.gear, sd * 3.6 - 0.25, sd * 3.6 + 0.25, -4.0, -3.5, -2.4, -0.8);
}
// függőleges vezérsík (a festhető rész)
prism(B.tail, [[-11.2, 1.7], [-16.8, 7.76], [-18.4, 7.76], [-17.6, 1.7]], -0.12, 0.12, (a, bb, c) => [c, bb, a]);
// orrfutó
boxXYZ(B.gear, -0.1, 0.1, -4.0 + 0.45, -1.9, 12.9, 13.1);
boxXYZ(B.gear, -0.22, 0.22, -4.0, -3.55, 12.4, 13.6);

// ---- GLB összeállítás ----
const chunks = [];
const bufferViews = [];
const accessors = [];
const primitives = [];
let byteLen = 0;
const addView = (typedArray, target) => {
  const pad = (4 - (byteLen % 4)) % 4;
  if (pad) chunks.push(Buffer.alloc(pad));
  byteLen += pad;
  const buf = Buffer.from(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength);
  bufferViews.push({ buffer: 0, byteOffset: byteLen, byteLength: buf.length, target });
  chunks.push(buf);
  byteLen += buf.length;
  return bufferViews.length - 1;
};
const materials = [];
for (const [key, g] of Object.entries(B)) {
  if (!g.idx.length) continue;
  const pos = new Float32Array(g.pos);
  const nor = new Float32Array(g.nor);
  const idx = new Uint16Array(g.idx);
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) for (let a = 0; a < 3; a++) {
    mn[a] = Math.min(mn[a], pos[i + a]);
    mx[a] = Math.max(mx[a], pos[i + a]);
  }
  const aPos = accessors.push({ bufferView: addView(pos, 34962), componentType: 5126, count: pos.length / 3, type: 'VEC3', min: mn, max: mx }) - 1;
  const aNor = accessors.push({ bufferView: addView(nor, 34962), componentType: 5126, count: nor.length / 3, type: 'VEC3' }) - 1;
  const aIdx = accessors.push({ bufferView: addView(idx, 34963), componentType: 5123, count: idx.length, type: 'SCALAR' }) - 1;
  materials.push({ name: mats[key].name, pbrMetallicRoughness: { baseColorFactor: mats[key].color, metallicFactor: 0.1, roughnessFactor: 0.6 } });
  primitives.push({ attributes: { POSITION: aPos, NORMAL: aNor }, indices: aIdx, material: materials.length - 1 });
}
const gltf = {
  asset: { version: '2.0', generator: 'repulos-jatek make-placeholder.mjs' },
  scene: 0,
  scenes: [{ nodes: [0] }],
  nodes: [{ name: 'A320_ideiglenes', mesh: 0 }],
  meshes: [{ primitives }],
  materials,
  accessors,
  bufferViews,
  buffers: [{ byteLength: 0 }],
};
const binPad = (4 - (byteLen % 4)) % 4;
if (binPad) chunks.push(Buffer.alloc(binPad));
const bin = Buffer.concat(chunks);
gltf.buffers[0].byteLength = bin.length;
let json = Buffer.from(JSON.stringify(gltf));
const jsonPad = (4 - (json.length % 4)) % 4;
json = Buffer.concat([json, Buffer.alloc(jsonPad, 0x20)]);
const head = Buffer.alloc(12);
head.writeUInt32LE(0x46546c67, 0);
head.writeUInt32LE(2, 4);
head.writeUInt32LE(12 + 8 + json.length + 8 + bin.length, 8);
const jh = Buffer.alloc(8); jh.writeUInt32LE(json.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
const bh = Buffer.alloc(8); bh.writeUInt32LE(bin.length, 0); bh.writeUInt32LE(0x004e4942, 4);
mkdirSync(new URL('../public/models/', import.meta.url), { recursive: true });
const out = new URL('../public/models/a320_placeholder.glb', import.meta.url);
writeFileSync(out, Buffer.concat([head, jh, json, bh, bin]));
console.log('Kész: public/models/a320_placeholder.glb', Buffer.concat([head, jh, json, bh, bin]).length, 'bájt');
