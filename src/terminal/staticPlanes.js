// Egyszerű, álló repülőgép-modellek a többi kapuhoz (A320, A380, Boeing 777). Kódból készülnek, légitársasági farokszínnel.
// Szándékosan kevés háromszög: egy gép 3 rajzolási hívás (törzs, farok/csíkok, hajtóművek).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// hossz, fesztávolság, törzsátmérő, hajtóművek (x oldalirányú helyzet, hossz-eltolás az orrtól), szárnygyök-távolság az orrtól
export const TYPES = {
  a320: { name: 'Airbus A320', len: 37.6, span: 35.8, dia: 4.1, engines: [[5.6, 14.5]], wingRoot: 13.5, wingChord: 6.5, sweep: 6.5, finH: 6.0 },
  a380: { name: 'Airbus A380', len: 72.7, span: 79.8, dia: 7.1, engines: [[12, 26], [22, 29]], wingRoot: 27, wingChord: 13, sweep: 14, finH: 10.5, double: true },
  b777: { name: 'Boeing 777', len: 73.9, span: 64.8, dia: 6.2, engines: [[9.5, 26]], wingRoot: 27, wingChord: 11, sweep: 11, finH: 8.8 },
};

const cache = {};

/** Egy gép geometriái a törzs tengelyével a z irányában, az orr −z felé, a kerekek alja y = 0. */
function build(typeId) {
  if (cache[typeId]) return cache[typeId];
  const t = TYPES[typeId];
  const R = t.dia / 2;
  const cy = R + (typeId === 'a380' ? 2.2 : 1.8); // a törzs középvonala a talaj fölött
  const body = [], tail = [], eng = [];
  const move = (g, x, y, z) => { g.translate(x, y, z); return g; };
  // törzs: henger + orr + farok-kúp
  const cyl = new THREE.CylinderGeometry(R, R, t.len * 0.7, 20, 1, true);
  cyl.rotateX(Math.PI / 2);
  body.push(move(cyl, 0, cy, t.len * 0.03));
  const nose = new THREE.SphereGeometry(R, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2);
  nose.scale(1, (t.len * 0.18) / R, 1);
  nose.rotateX(-Math.PI / 2);
  body.push(move(nose, 0, cy, -t.len * 0.32));
  const cone = new THREE.ConeGeometry(R, t.len * 0.12, 20, 1, true);
  cone.rotateX(Math.PI / 2);
  cone.scale(1, 0.6, 1);
  body.push(move(cone, 0, cy + R * 0.25, t.len * 0.44));
  if (t.double) { // az A380 magasabb (két szint): lapos fedélzeti dudor
    const hump = new THREE.CylinderGeometry(R * 0.9, R * 0.9, t.len * 0.55, 16, 1, true);
    hump.rotateX(Math.PI / 2);
    hump.scale(1, 0.45, 1);
    body.push(move(hump, 0, cy + R * 0.7, -t.len * 0.1));
  }
  // szárnyak (lapos, hátra döntött paralelogramma-hasábok)
  for (const s of [-1, 1]) {
    const sh = new THREE.Shape();
    const L = t.span / 2 - R * 0.6;
    sh.moveTo(0, 0); sh.lineTo(L * s, t.sweep * 1.4); sh.lineTo(L * s, t.sweep * 1.4 + t.wingChord * 0.28); sh.lineTo(0, t.wingChord);
    const wg = new THREE.ShapeGeometry(sh);
    const w3 = new THREE.ExtrudeGeometry(sh, { depth: 0.35, bevelEnabled: false });
    wg.dispose();
    w3.rotateX(Math.PI / 2); // a shape (x, y) → (x, z) sík
    w3.translate(0, cy - R * 0.5 + (s * 0), -t.len / 2 + t.wingRoot);
    body.push(w3);
    // vízszintes vezérsík
    const hs = new THREE.Shape();
    const HL = t.span * 0.17;
    hs.moveTo(0, 0); hs.lineTo(HL * s, 3.2); hs.lineTo(HL * s, 4.4); hs.lineTo(0, 4.2);
    const hg = new THREE.ExtrudeGeometry(hs, { depth: 0.25, bevelEnabled: false });
    hg.rotateX(Math.PI / 2);
    hg.translate(0, cy + R * 0.15, t.len / 2 - t.len * 0.12);
    body.push(hg);
    // hajtóművek
    for (const [ex, ez] of t.engines) {
      const e = new THREE.CylinderGeometry(1.0 * (R / 2.05), 1.12 * (R / 2.05), 4.4 * (R / 2.05) + 1.4, 14);
      e.rotateX(Math.PI / 2);
      e.translate(ex * s, cy - R * 0.85, -t.len / 2 + ez - 1.2);
      eng.push(e);
    }
  }
  // függőleges vezérsík (a légitársaság színében)
  const fin = new THREE.Shape();
  fin.moveTo(0, 0); fin.lineTo(t.finH * 0.9, 0); fin.lineTo(t.finH * 0.35, t.finH); fin.lineTo(-t.finH * 0.15, t.finH); fin.closePath();
  const fg = new THREE.ExtrudeGeometry(fin, { depth: 0.3, bevelEnabled: false });
  fg.rotateY(Math.PI / 2); // a shape x → z, y marad fel
  fg.translate(-0.15, cy + R * 0.8, t.len / 2 - t.len * 0.27);
  tail.push(fg);
  // csík a törzs oldalán (ablaksor)
  for (const s of [-1, 1]) {
    const st = new THREE.PlaneGeometry(t.len * 0.62, 0.35);
    st.rotateY((s * Math.PI) / 2);
    st.translate(s * (R + 0.02), cy + R * 0.25, -t.len * 0.05);
    tail.push(st);
  }
  const strip = (arr) => mergeGeometries(arr.map((g) => (g.index ? g.toNonIndexed() : g)).map((g) => { g.deleteAttribute('uv'); return g; }), false);
  const out = { body: strip(body), tail: strip(tail), eng: strip(eng), t };
  cache[typeId] = out;
  return out;
}

const bodyMat = new THREE.MeshStandardMaterial({ color: 0xf3f4f6, roughness: 0.45, metalness: 0.1, side: THREE.DoubleSide });
const engMat = new THREE.MeshStandardMaterial({ color: 0x8c939b, roughness: 0.4, metalness: 0.5 });

/**
 * @param {string} typeId 'a320' | 'a380' | 'b777'
 * @param {string} color légitársasági szín (css)
 * @returns {THREE.Group} az orr −z felé néz; a csoport origója a törzs tengelyén, az orr magasságában (z = 0 az orrnál)
 */
export function makeStaticPlane(typeId, color, bodyColor = null) {
  const g = build(typeId);
  const grp = new THREE.Group();
  const tailMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(color), roughness: 0.5, side: THREE.DoubleSide });
  const bm = bodyColor ? bodyMat.clone() : bodyMat;
  if (bodyColor) bm.color = new THREE.Color(bodyColor);
  grp.add(new THREE.Mesh(g.body, bm), new THREE.Mesh(g.tail, tailMat), new THREE.Mesh(g.eng, engMat));
  // az orr a z = 0 helyen legyen (az építés a törzs közepét az origóba teszi)
  for (const m of grp.children) m.position.z = g.t.len / 2;
  let minY = Infinity;
  for (const m of grp.children) { m.geometry.computeBoundingBox(); minY = Math.min(minY, m.geometry.boundingBox.min.y); }
  grp.userData.minY = minY;
  grp.userData.len = g.t.len;
  grp.userData.span = g.t.span;
  return grp;
}
