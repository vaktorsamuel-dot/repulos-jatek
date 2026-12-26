// Az utastér (A320-szerű, 30 sor, 3+3 ülés). Kódból épül, külső modell nélkül. Kétszer használjuk:
//  - a terminál jelenetében (a kapunál álló gép belsejében sétálni lehet),
//  - a repülés alatti átlátszó rétegben (az ülésből szabadon lehet körbenézni, az ablakokon át látszik a táj).
// Helyi koordináták: az origó a bal első ajtó (L1) padlóközepe a gép tengelyében; előre = −z, jobbra = +x, fel = +y.
import * as THREE from 'three';
import { canvasTex, rng } from '../terminal/textures.js';
import { Crowd } from '../terminal/crowd.js';

export const CABIN = {
  halfW: 1.8,
  height: 2.2,
  rows: 30,
  pitch: 0.79,
  row0: 2.6, // az 1. sor z-je
  frontZ: -2.4,
  rearZ: 27.4,
  doorHalf: 0.9,
  aisleHalf: 0.42,
  letters: ['A', 'B', 'C', 'D', 'E', 'F'],
  seatX: { A: -1.57, B: -1.11, C: -0.65, D: 0.65, E: 1.11, F: 1.57 },
};
export const rowZ = (row) => CABIN.row0 + (row - 1) * CABIN.pitch;
/** Szempozíció az ülésben (helyi koordináta). */
export const seatEye = (row, letter) => ({ x: CABIN.seatX[letter], y: 1.22, z: rowZ(row) });
/** A folyosón az ülés melletti hely (innen lehet leülni). */
export const aisleSpot = (row) => ({ x: 0, z: rowZ(row) });

const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.02, ...o });

function wallTexture(windowed) {
  return canvasTex(256, 512, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#ece8de');
    grad.addColorStop(0.55, '#ddd7c9');
    grad.addColorStop(1, '#b9b3a5');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    if (!windowed) return;
    // az ablak a cella közepén (egy sorosztásnyi széles cella)
    const cx = w / 2, cy = h * (1 - 1.15 / CABIN.height);
    const rr = (x, y, ww, hh, r) => {
      g.beginPath();
      g.moveTo(x - ww / 2 + r, y - hh / 2);
      g.arcTo(x + ww / 2, y - hh / 2, x + ww / 2, y + hh / 2, r);
      g.arcTo(x + ww / 2, y + hh / 2, x - ww / 2, y + hh / 2, r);
      g.arcTo(x - ww / 2, y + hh / 2, x - ww / 2, y - hh / 2, r);
      g.arcTo(x - ww / 2, y - hh / 2, x + ww / 2, y - hh / 2, r);
      g.closePath();
    };
    g.fillStyle = '#c9c3b4';
    rr(cx, cy, 104, 104, 34);
    g.fill();
    g.fillStyle = '#2b2d30';
    rr(cx, cy, 86, 86, 28);
    g.fill();
    g.globalCompositeOperation = 'destination-out'; // az üveg helye átlátszó (azon át látszik a külvilág)
    rr(cx, cy, 76, 76, 24);
    g.fill();
    g.globalCompositeOperation = 'source-over';
    // felső roló-csík
    g.fillStyle = '#f1ece0';
    g.fillRect(cx - 38, cy - 38, 76, 9);
  });
}

/**
 * @param {{seed?:number, passengers?:boolean, mySeat?:{row:number,letter:string}, fill?:number}} o
 */
export function buildCabinInterior({ seed = 7, passengers = true, mySeat = { row: 12, letter: 'A' }, fill = 0.78, airline = null } = {}) {
  const group = new THREE.Group();
  const colliders = [];
  const disposables = [];
  const W = CABIN.halfW, H = CABIN.height;
  const len = CABIN.rearZ - CABIN.frontZ;
  const midZ = (CABIN.frontZ + CABIN.rearZ) / 2;
  const add = (m) => { group.add(m); return m; };
  const box = (w, h, d, material, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    m.position.set(x, y, z);
    return add(m);
  };

  // ---- padló, mennyezet
  const carpetT = canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#2c3748';
    g.fillRect(0, 0, w, h);
    const R = rng(5);
    for (let i = 0; i < 900; i++) {
      g.fillStyle = `rgba(${R() < 0.5 ? '255,255,255' : '0,0,0'},${R() * 0.12})`;
      g.fillRect(R() * w, R() * h, 2, 2);
    }
  });
  carpetT.repeat.set(4, len / 0.9);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(2 * W, len), mat(0xffffff, { map: carpetT }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, midZ);
  add(floor);
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(2 * W, len), mat(0xf0efe9));
  ceil.rotation.x = Math.PI / 2;
  ceil.position.set(0, H, midZ);
  add(ceil);
  // világító csík a mennyezeten
  const stripMat = new THREE.MeshBasicMaterial({ color: 0xfff6e0, toneMapped: false });
  stripMat.userData.lamp = true; // éjszaka halványodik (lásd InteriorOverlay.setLightLevel)
  const strip = new THREE.Mesh(new THREE.PlaneGeometry(0.28, len - 3), stripMat);
  strip.rotation.x = Math.PI / 2;
  strip.position.set(0, H - 0.01, midZ);
  add(strip);

  // ---- oldalfalak ablakokkal
  const winT = wallTexture(true);
  const plainT = wallTexture(false);
  const winM = mat(0xffffff, { map: winT, alphaTest: 0.5, side: THREE.DoubleSide, transparent: false });
  const plainM = mat(0xffffff, { map: plainT, side: THREE.DoubleSide });
  const winZ0 = CABIN.row0 - CABIN.pitch / 2;
  const winLen = CABIN.rows * CABIN.pitch;
  const wallPiece = (side, z0, z1, material, uRepeat = 1, y0 = 0, y1 = H) => {
    const g = new THREE.PlaneGeometry(z1 - z0, y1 - y0);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * uRepeat, y0 / H + uv.getY(i) * ((y1 - y0) / H));
    const m = new THREE.Mesh(g, material);
    m.rotation.y = side < 0 ? Math.PI / 2 : -Math.PI / 2;
    m.position.set(side * W, (y0 + y1) / 2, (z0 + z1) / 2);
    add(m);
  };
  for (const side of [-1, 1]) {
    wallPiece(side, winZ0, winZ0 + winLen, winM, CABIN.rows);
    wallPiece(side, winZ0 + winLen, CABIN.rearZ, plainM, 0.5);
  }
  // bal oldal: ajtónyílás (|z| < 0.9), előtte-utána sima fal, fölötte áthidaló
  wallPiece(-1, CABIN.frontZ, -CABIN.doorHalf, plainM, 0.5);
  wallPiece(-1, CABIN.doorHalf, winZ0, plainM, 0.4);
  wallPiece(-1, -CABIN.doorHalf, CABIN.doorHalf, plainM, 0.4, 1.95, H);
  // jobb oldal: a sima falak
  wallPiece(1, CABIN.frontZ, winZ0, plainM, 0.6);
  // ajtókeret
  const frameM = mat(0x8e9298, { roughness: 0.5, metalness: 0.4 });
  for (const z of [-CABIN.doorHalf, CABIN.doorHalf]) box(0.12, 1.95, 0.1, frameM, -W + 0.04, 0.975, z);
  box(0.12, 0.1, 2 * CABIN.doorHalf + 0.1, frameM, -W + 0.04, 1.95, 0);
  box(0.5, 0.04, 2 * CABIN.doorHalf, mat(0x6d7279, { metalness: 0.5 }), -W + 0.1, 0.02, 0); // küszöb

  // ---- válaszfalak, konyha, mosdó
  const panelM = mat(0xd9d4c7);
  box(2 * W, H, 0.12, panelM, 0, H / 2, CABIN.frontZ - 0.06); // pilótafülke fala
  box(0.9, 1.9, 0.08, mat(0x5b6168), 0.7, 0.95, CABIN.frontZ + 0.07); // pilótaajtó
  box(2 * W, H, 0.12, panelM, 0, H / 2, CABIN.rearZ + 0.06);
  const galleyM = mat(0xb9bec4, { roughness: 0.5, metalness: 0.4 });
  box(1.2, 1.7, 1.2, galleyM, 1.2, 0.85, CABIN.frontZ + 0.7); // elülső konyha (jobbra)
  box(1.5, 1.8, 1.1, galleyM, 1.05, 0.9, CABIN.rearZ - 0.7); // hátsó konyha
  box(1.5, 1.8, 1.4, mat(0xcfd2d6), -1.05, 0.9, CABIN.rearZ - 0.8); // mosdó
  colliders.push({ x0: 0.6, x1: W, z0: CABIN.frontZ, z1: CABIN.frontZ + 1.3 });
  colliders.push({ x0: 0.3, x1: W, z0: CABIN.rearZ - 1.25, z1: CABIN.rearZ });
  colliders.push({ x0: -W, x1: -0.3, z0: CABIN.rearZ - 1.5, z1: CABIN.rearZ });

  // ---- poggyásztartók (a sorok fölött)
  const binM = mat(0xe4e1d8, { roughness: 0.6 });
  for (const side of [-1, 1]) {
    const b = box(1.0, 0.46, winLen, binM, side * (W - 0.5), 1.83, winZ0 + winLen / 2);
    b.rotation.z = side * -0.08;
    box(0.04, 0.2, winLen, mat(0x9aa0a6), side * (W - 1.02), 1.66, winZ0 + winLen / 2);
  }

  // ---- ülések (példányosítva)
  const seatCount = CABIN.rows * 6;
  const cushionG = new THREE.BoxGeometry(0.46, 0.1, 0.5);
  const backG = new THREE.BoxGeometry(0.46, 0.66, 0.1);
  const headG = new THREE.BoxGeometry(0.3, 0.17, 0.09);
  const baseG = new THREE.BoxGeometry(0.4, 0.43, 0.4);
  const fabric = mat(airline ? new THREE.Color(airline.seat) : 0x24466e, { roughness: 0.95 });
  const headM = mat(0xa7b2c2, { roughness: 0.95 });
  const baseM = mat(0x1b1f25, { roughness: 0.7 });
  const cushions = new THREE.InstancedMesh(cushionG, fabric, seatCount);
  const backs = new THREE.InstancedMesh(backG, fabric, seatCount);
  const heads = new THREE.InstancedMesh(headG, headM, seatCount);
  const bases = new THREE.InstancedMesh(baseG, baseM, seatCount);
  const d = new THREE.Object3D();
  let k = 0;
  for (let r = 1; r <= CABIN.rows; r++) {
    const z = rowZ(r);
    for (const L of CABIN.letters) {
      const x = CABIN.seatX[L];
      const put = (mesh, y, dz) => {
        d.position.set(x, y, z + dz);
        d.updateMatrix();
        mesh.setMatrixAt(k, d.matrix);
      };
      put(cushions, 0.47, 0.0);
      put(backs, 0.83, 0.27);
      put(heads, 1.27, 0.27);
      put(bases, 0.215, 0.05);
      k++;
    }
  }
  for (const m of [cushions, backs, heads, bases]) { m.frustumCulled = false; add(m); }
  // ---- részletek: kartámaszok, ülések háttámlájába épített kijelzők és zsebek, légbefúvók, mennyezeti ívek, folyosófények
  const armG = new THREE.BoxGeometry(0.05, 0.045, 0.42);
  const scrG = new THREE.BoxGeometry(0.24, 0.17, 0.015);
  const pocG = new THREE.BoxGeometry(0.34, 0.2, 0.03);
  const arms = new THREE.InstancedMesh(armG, mat(0x1d2128, { roughness: 0.6 }), seatCount);
  const scrs = new THREE.InstancedMesh(scrG, new THREE.MeshStandardMaterial({ color: 0x0c1119, emissive: 0x1a3250, emissiveIntensity: 0.9, roughness: 0.3 }), seatCount);
  const pocs = new THREE.InstancedMesh(pocG, mat(0x1b1f26, { roughness: 0.9 }), seatCount);
  let q = 0;
  for (let r = 1; r <= CABIN.rows; r++) {
    for (const L of CABIN.letters) {
      const x = CABIN.seatX[L], z = rowZ(r);
      const put = (mesh, px, py, pz) => { d.position.set(px, py, pz); d.updateMatrix(); mesh.setMatrixAt(q, d.matrix); };
      put(arms, x + (x < 0 ? 0.255 : -0.255), 0.62, z + 0.05);
      put(scrs, x, 0.98, z + 0.335);
      put(pocs, x, 0.66, z + 0.345);
      q++;
    }
  }
  for (const m of [arms, scrs, pocs]) { m.frustumCulled = false; add(m); }
  // légbefúvók és olvasólámpák a poggyásztartók alatt
  const psuG = new THREE.BoxGeometry(0.46, 0.025, 0.1);
  const psuM = mat(0xdedad0, { roughness: 0.5 });
  const psu = new THREE.InstancedMesh(psuG, psuM, CABIN.rows * 2);
  let pi = 0;
  for (let r = 1; r <= CABIN.rows; r++) for (const side of [-1, 1]) { d.position.set(side * (W - 0.95), 1.58, rowZ(r)); d.updateMatrix(); psu.setMatrixAt(pi++, d.matrix); }
  psu.frustumCulled = false; add(psu);
  // mennyezeti ívek (a mennyezet és az oldalfal közt, fénycsíkkal)
  for (const side of [-1, 1]) {
    const cove = box(0.7, 0.04, len, mat(0xeeece4), side * 1.45, 2.12, midZ);
    cove.rotation.z = side * 0.55;
    const glow = new THREE.MeshBasicMaterial({ color: 0xfff1d6, toneMapped: false });
    glow.userData.lamp = true;
    const gl = box(0.05, 0.012, len - 3, glow, side * 1.22, 2.03, midZ);
    gl.rotation.z = side * 0.55;
  }
  // a folyosó széle: futószőnyeg és padlófények
  box(0.7, 0.006, len - 1, mat(0x3a4d68, { roughness: 1 }), 0, 0.006, midZ);
  const aisleLampM = new THREE.MeshBasicMaterial({ color: 0x7dffb0, toneMapped: false });
  const aisleLamps = new THREE.InstancedMesh(new THREE.BoxGeometry(0.02, 0.012, 0.1), aisleLampM, CABIN.rows * 2);
  let ai = 0;
  for (let r = 1; r <= CABIN.rows; r++) for (const sx of [-1, 1]) { d.position.set(sx * 0.4, 0.012, rowZ(r) + 0.4); d.updateMatrix(); aisleLamps.setMatrixAt(ai++, d.matrix); }
  aisleLamps.frustumCulled = false; add(aisleLamps);
  // kijárat-jelzések (zöld, a mennyezet elején és végén)
  const exitM = new THREE.MeshBasicMaterial({ color: 0x3dff7a, toneMapped: false });
  box(0.32, 0.11, 0.03, exitM, 0, 2.05, CABIN.frontZ + 0.08);
  box(0.32, 0.11, 0.03, exitM, 0, 2.05, CABIN.rearZ - 0.08);
  // ablakkeretek a fal előtt: sima keretlemez az ablakok körül (a fal textúrája adja az üveg helyét)
  const sillM = mat(0xcbc6b8, { roughness: 0.7 });
  for (const side of [-1, 1]) box(0.05, 0.05, winLen, sillM, side * (W - 0.03), 0.86, winZ0 + winLen / 2); // könyöklő-párkány
  // az ülésblokkok ütközői (a folyosó szabad marad); az utolsó sor mögötti rész szabad
  const zS = rowZ(1) - 0.45, zE = rowZ(CABIN.rows) + 0.45;
  colliders.push({ x0: -W - 0.2, x1: -CABIN.aisleHalf, z0: zS, z1: zE });
  colliders.push({ x0: CABIN.aisleHalf, x1: W + 0.2, z0: zS, z1: zE });
  // falak ütközői
  colliders.push({ x0: W, x1: W + 0.3, z0: CABIN.frontZ, z1: CABIN.rearZ });
  colliders.push({ x0: -W - 0.3, x1: -W, z0: CABIN.frontZ, z1: -CABIN.doorHalf });
  colliders.push({ x0: -W - 0.3, x1: -W, z0: CABIN.doorHalf, z1: CABIN.rearZ });
  colliders.push({ x0: -W, x1: W, z0: CABIN.frontZ - 0.3, z1: CABIN.frontZ });
  colliders.push({ x0: -W, x1: W, z0: CABIN.rearZ, z1: CABIN.rearZ + 0.3 });

  // ---- utasok és légiutas-kísérők
  let crowd = null;
  if (passengers) {
    crowd = new Crowd(group, { capacity: 200, bags: 1, seed });
    const R = rng(seed + 11);
    for (let r = 1; r <= CABIN.rows; r++) {
      for (const L of CABIN.letters) {
        if (r === mySeat.row && L === mySeat.letter) continue;
        if (R() > fill) continue;
        crowd.addPerson({ x: CABIN.seatX[L], z: rowZ(r) + 0.04, y: -0.38, yaw: 0, seated: true });
      }
    }
    const uni = airline ? new THREE.Color(airline.primary).getHex() : 0x1d3a8a;
    // két légiutas-kísérő a folyosón: az ajtónál és a konyhánál
    crowd.addPerson({ x: 0.15, z: -1.4, yaw: Math.PI * 0.5, role: 'staff', shirt: uni, pants: uni });
    crowd.addPerson({ x: -0.1, z: CABIN.rearZ - 2.0, yaw: Math.PI, role: 'staff', shirt: uni, pants: uni });
    crowd.finalize();
  }

  // ---- fények (a terminál saját fényei mellett az utastérnek is kell világítás)
  const light = new THREE.PointLight(0xfff1dc, 14, 12, 1.6);
  light.position.set(0, 2.0, rowZ(12));
  group.add(light);

  return {
    group,
    colliders,
    crowd,
    dispose() {
      group.traverse((o) => {
        o.geometry?.dispose();
        const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
        for (const m of ms) { m.map?.dispose(); m.dispose(); }
      });
      winT.dispose();
      plainT.dispose();
      carpetT.dispose();
      disposables.length = 0;
    },
  };
}
