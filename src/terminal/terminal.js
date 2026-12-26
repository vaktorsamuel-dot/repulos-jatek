// A bejárható terminál (Three.js). Egyetlen épület, minden reptéren ugyanaz: csak a feliratok és kijelzők szövege változik.
// Koordináták: x = kelet, z = észak (a játékos dél felől lép be, és észak felé halad), y = fel. Méterben.
//
//   Beltér (z: 14 … -6)  bejárat, check-in pultok
//   Biztonság (z: -6 … -14)  3 sáv, szkennerek, a sávokat kapu zárja
//   Csarnok (z: -14 … -76)  boltok (nyugat), váró ülések, üvegfal a repülőtérre (kelet), kapu: A12
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as T from './textures.js';

const H1 = 7; // beltér belmagassága
const H2 = 8; // csarnok belmagassága
const APRON_Y = -3.6; // a repülőtér (előtér) szintje a terminál padlója alatt
const BASE = () => import.meta.env.BASE_URL.replace(/\/$/, '');

// Fények: egy helyen, hogy könnyű legyen hangolni, ha túl sötét vagy világos
export const LIGHT = { ambient: 0.7, hemi: 2.4, sun: 2.0, exposure: 1.05 };

const OTHER_FLIGHTS = [
  ['10:35', 'FRANKFURT', 'RJ 412', 'B7', 'Késik 10:50'],
  ['10:50', 'PÁRIZS', 'RJ 218', 'A4', 'Kapu zárva'],
  ['10:55', 'ISTANBUL', 'RJ 733', 'C2', 'Beszállás'],
  ['11:20', 'AMSZTERDAM', 'RJ 905', 'B3', 'Időben'],
  ['11:35', 'ROMA', 'RJ 164', 'A7', 'Időben'],
  ['11:50', 'MADRID', 'RJ 521', 'C9', 'Időben'],
  ['12:10', 'BÉCS', 'RJ 077', 'A2', 'Időben'],
];

function tiledBox(w, h, d, tile) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++)
    for (let i = 0; i < 4; i++) {
      const k = f * 4 + i;
      uv.setXY(k, (uv.getX(k) * dims[f][0]) / tile, (uv.getY(k) * dims[f][1]) / tile);
    }
  return g;
}

export class Terminal {
  /**
   * @param {HTMLElement} container
   * @param {{airport:object, dest:object, aircraft:object, flightNo:string, seat:string, gate:string, pixelRatio:number}} o
   */
  constructor(container, o) {
    this.o = o;
    this.container = container;
    this.colliders = [];
    this.interactables = [];
    this.state = { pass: false, security: false, busy: false };
    this.laneGates = [];
    this.fixedTextures = [];

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(o.pixelRatio);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = LIGHT.exposure;
    this.renderer.domElement.id = 'three';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0xcfdfea, 90, 420);
    this.camera = new THREE.PerspectiveCamera(72, 1, 0.05, 700);
    this.camera.rotation.order = 'YXZ';
    this.build();
    this.resize();
    this._loadApronAircraft();
  }

  // ------------------------------------------------------------ segédek
  mat(color, opt = {}) {
    return new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.0, ...opt });
  }

  tex(t) {
    this.fixedTextures.push(t);
    return t;
  }

  box(w, h, d, material, x, y, z, { collide = false, tile = 2 } = {}) {
    const m = new THREE.Mesh(tiledBox(w, h, d, tile), material);
    m.position.set(x, y, z);
    this.scene.add(m);
    if (collide) this.colliders.push({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2, active: true });
    return m;
  }

  /** Fal két végpont (x0,z0)-(x1,z1) között; tengelyirányú. */
  wall(x0, z0, x1, z1, h, material, y0 = 0) {
    const w = Math.max(Math.abs(x1 - x0), 0.2);
    const d = Math.max(Math.abs(z1 - z0), 0.2);
    return this.box(w, h, d, material, (x0 + x1) / 2, y0 + h / 2, (z0 + z1) / 2, { collide: true });
  }

  plane(x0, x1, z0, z1, y, material, tile = 2, up = true) {
    const w = x1 - x0, d = z1 - z0;
    const g = new THREE.PlaneGeometry(w, d);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / tile, (uv.getY(i) * d) / tile);
    const m = new THREE.Mesh(g, material);
    m.rotation.x = up ? -Math.PI / 2 : Math.PI / 2;
    m.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
    this.scene.add(m);
    return m;
  }

  sign(lines, w, h, x, y, z, rotY = 0, opt = {}) {
    const t = this.tex(T.signTex(lines, { w: opt.tw || 512, h: opt.th || Math.round(((opt.tw || 512) * h) / w), ...opt }));
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, toneMapped: false }));
    m.position.set(x, y, z);
    m.rotation.y = rotY;
    this.scene.add(m);
    return m;
  }

  // ------------------------------------------------------------ építés
  build() {
    const { airport, dest } = this.o;
    const scene = this.scene;

    // fények
    scene.add(new THREE.AmbientLight(0xffffff, LIGHT.ambient));
    scene.add(new THREE.HemisphereLight(0xeaf2ff, 0x8a8f96, LIGHT.hemi));
    const sun = new THREE.DirectionalLight(0xfff3e0, LIGHT.sun);
    sun.position.set(40, 60, -20);
    scene.add(sun);
    for (const [x, y, z] of [[0, 5.5, 4], [0, 6.5, -10], [0, 7, -34], [0, 7, -62]]) {
      const p = new THREE.PointLight(0xfff1dc, 30, 38, 1.6);
      p.position.set(x, y, z);
      scene.add(p);
    }

    // anyagok
    const floorT = this.tex(T.floorTex());
    const floorM = (rx, rz) => {
      const t = floorT.clone();
      t.needsUpdate = true;
      this.fixedTextures.push(t);
      return this.mat(0xffffff, { map: t, roughness: 0.35 });
    };
    const wallM = this.mat(0xffffff, { map: this.tex(T.wallTex()) });
    const darkWallM = this.mat(0xffffff, { map: this.tex(T.wallTex('#3b4a5e')) });
    const ceilM = this.mat(0xffffff, { map: this.tex(T.ceilingTex()), roughness: 0.9 });
    const metalM = this.mat(0x9aa2aa, { roughness: 0.35, metalness: 0.7 });
    const darkM = this.mat(0x23272d, { roughness: 0.6 });
    const deskM = this.mat(0xffffff, { map: this.tex(T.woodTex('#cfd3d8')), roughness: 0.5 });
    const glassM = new THREE.MeshStandardMaterial({ color: 0x9ec7db, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.16, depthWrite: false });
    const carpetM = this.mat(0xffffff, { map: this.tex(T.carpetTex('#27405e')) });

    // ---- padló, mennyezet
    this.plane(-20, 20, -6, 14, 0, floorM(), 2);
    this.plane(-8, 8, -14, -6, 0, floorM(), 2);
    this.plane(-16, 16, -76, -14, 0, floorM(), 2);
    this.plane(-20, 20, -6, 14, H1, ceilM, 2, false);
    this.plane(-8, 8, -14, -6, H1, ceilM, 2, false);
    this.plane(-16, 16, -76, -14, H2, ceilM, 2, false);
    // váró szőnyeg
    this.plane(-6, 13, -76, -47, 0.005, carpetM, 1.5);

    // ---- falak: beltér
    this.wall(-20, 14, 20, 14, H1, wallM); // dél (bejárat)
    this.wall(-20, -6, -20, 14, H1, wallM); // nyugat
    this.wall(20, -6, 20, 14, H1, wallM); // kelet
    // északi fal a biztonsági sávok nyílásaival (nyílások: -6…-3, -1.5…1.5, 3…6)
    for (const [a, b] of [[-20, -6], [-3, -1.5], [1.5, 3], [6, 20]]) this.wall(a, -6, b, -6, H1, wallM);
    // bejárat üvegajtók és felirat
    this.box(8, 3, 0.1, glassM, 0, 1.5, 14.05);
    this.box(8.2, 0.12, 0.15, metalM, 0, 3.05, 14.05);
    this.sign([airport.name.toUpperCase()], 14, 1.2, 0, 5.4, 13.9, Math.PI, { tw: 1400, th: 120, font: 'bold 56px Helvetica, Arial, sans-serif', bg: '#0e2a4d' });
    // biztonsági zóna oldalfalai
    this.wall(-8, -6, -8, -14, H1, wallM);
    this.wall(8, -6, 8, -14, H1, wallM);

    // ---- check-in pultok (két csoport, a középső rész szabad)
    const checkinXs = [-17, -13, -9, 9, 13, 17];
    checkinXs.forEach((x, i) => {
      this.box(2.4, 1.05, 0.9, deskM, x, 0.525, -1.5, { collide: true });
      this.box(2.4, 0.06, 1.0, this.mat(0x1a1d22), x, 1.08, -1.5);
      this.box(0.5, 0.35, 0.05, darkM, x - 0.5, 1.32, -1.7); // monitor
      this.box(2.4, 0.5, 2.6, this.mat(0x202428), x, 0.25, -3.4, { collide: true }); // szalag
      // lógó szám
      this.box(0.06, 1.6, 0.06, metalM, x, 6.0, 0.2);
      this.sign([String(i + 1)], 1.0, 0.7, x, 5.1, 0.2, 0, { tw: 128, th: 90, font: 'bold 64px Helvetica, Arial, sans-serif', bg: '#143b6b' });
      this.sign([String(i + 1)], 1.0, 0.7, x, 5.1, 0.14, Math.PI, { tw: 128, th: 90, font: 'bold 64px Helvetica, Arial, sans-serif', bg: '#143b6b' });
    });
    // check-in hátsó panel (nyugati és keleti pultok mögött)
    for (const [a, b] of [[-19.4, -7.0], [7.0, 19.4]]) {
      this.box(b - a, 3.2, 0.2, darkWallM, (a + b) / 2, 1.6, -5.7);
    }
    this.sign(['CHECK-IN'], 6, 1.1, -13, 4.1, -5.55, 0, { tw: 768, th: 140, bg: '#143b6b' });
    this.sign(['CHECK-IN'], 6, 1.1, 13, 4.1, -5.55, 0, { tw: 768, th: 140, bg: '#143b6b' });
    // sorbaállító szalagkorlátok a pultok előtt (díszlet, nem akadály)
    for (const x of checkinXs) this.box(2.2, 0.9, 0.04, this.mat(0x9a1c1c), x, 0.5, 0.2);

    // interakció: check-in
    for (const x of [-9, 9]) {
      this.interactables.push({
        id: 'checkin', x, z: 0.2, r: 3.2,
        prompt: (s) => (s.pass ? null : 'E – Check-in'),
      });
    }

    // ---- biztonsági sávok
    const lanes = [-4.5, 0, 4.5];
    lanes.forEach((c) => {
      // kapu a sáv elején
      const gate = this.box(3, 1.2, 0.08, glassM, c, 0.7, -6.25);
      const rail = this.box(3, 0.06, 0.1, metalM, c, 1.3, -6.25);
      const col = { x0: c - 1.5, x1: c + 1.5, z0: -6.45, z1: -6.05, active: true };
      this.colliders.push(col);
      this.laneGates.push({ meshes: [gate, rail], col });
      // szkennerkapu
      for (const dx of [-0.55, 0.55]) this.box(0.15, 2.2, 0.5, metalM, c + dx, 1.1, -9, { collide: true });
      this.box(1.25, 0.18, 0.5, metalM, c, 2.2, -9);
      // röntgengép + tálcaasztal
      this.box(0.5, 0.9, 2.4, darkM, c + 1.25, 0.45, -9, { collide: true });
      this.box(0.5, 0.8, 1.2, metalM, c + 1.25, 0.4, -7.5, { collide: true });
      this.box(0.5, 0.8, 1.2, metalM, c + 1.25, 0.4, -10.8, { collide: true });
      this.box(0.6, 0.06, 0.6, this.mat(0x2e6fb5), c + 1.25, 0.84, -7.5);
    });
    this.sign(['BIZTONSÁGI ELLENŐRZÉS', 'Security check'], 8, 1.3, 0, 5.2, -5.9, 0, { tw: 1024, th: 166, font: 'bold 52px Helvetica, Arial, sans-serif', bg: '#a8261c' });
    this.interactables.push({
      id: 'security', x: 0, z: -4.2, r: 3.8,
      prompt: (s) => (s.security ? null : s.pass ? 'E – Biztonsági ellenőrzés' : 'E – Biztonsági ellenőrzés (előbb check-in kell)'),
    });

    // ---- csarnok falai
    this.wall(-16, -14, -8, -14, H2, wallM);
    this.wall(8, -14, 16, -14, H2, wallM);
    this.wall(-16, -76, 16, -76, H2, wallM);
    this.wall(-16, -76, -16, -14, H2, wallM);
    // kelet: üvegfal a repülőtérre (ütközik, de átlátszó)
    this.box(0.3, H2, 62, new THREE.MeshBasicMaterial({ visible: false }), 16.1, H2 / 2, -45, { collide: true });
    this.box(0.08, H2, 62, glassM, 16, H2 / 2, -45);
    for (let z = -14; z >= -76; z -= 4) this.box(0.3, H2, 0.25, metalM, 16, H2 / 2, z);
    this.box(0.4, 0.5, 62, metalM, 16, 0.25, -45);
    // kapuajtó (az üvegfalban) + híd
    this.box(0.12, 2.5, 2.6, this.mat(0x3a4a5c), 16, 1.25, -70);
    this.box(9.6, 2.7, 2.8, this.mat(0x8f979f, { roughness: 0.5 }), 21.0, 1.0, -70);
    this.box(9.6, 0.15, 2.8, darkM, 21.0, -0.4, -70);
    for (const x of [17.5, 24.5]) this.box(0.35, -(APRON_Y) - 0.4, 0.35, metalM, x, (APRON_Y - 0.4) / 2, -70);

    // ---- mennyezeti lámpapanelek (instancing)
    const panelGeo = new THREE.PlaneGeometry(1.4, 1.4);
    const panelMat = new THREE.MeshBasicMaterial({ color: 0xfff7e6, toneMapped: false });
    const spots = [];
    for (let x = -16; x <= 16; x += 8) for (let z = 10; z >= -4; z -= 7) spots.push([x, H1 - 0.02, z]);
    for (let x of [-6, 0, 6]) for (let z = -62 + 62; z >= -62; z -= 8) spots.push([x, H2 - 0.02, z - 14]);
    spots.push([0, H1 - 0.02, -10]);
    const panels = new THREE.InstancedMesh(panelGeo, panelMat, spots.length);
    const dummy = new THREE.Object3D();
    spots.forEach((p, i) => {
      dummy.position.set(...p);
      dummy.rotation.set(Math.PI / 2, 0, 0);
      dummy.updateMatrix();
      panels.setMatrixAt(i, dummy.matrix);
    });
    scene.add(panels);

    // ---- boltok (nyugati oldal)
    this._buildShops(wallM, metalM, darkM);

    // ---- váró ülések (instancing)
    this._buildSeating();

    // ---- kijelzők
    this._buildBoards();

    // ---- kapu pult és felirat
    this.box(2.6, 1.1, 0.8, deskM, 12.2, 0.55, -65.5, { collide: true });
    this.box(2.6, 0.05, 0.9, darkM, 12.2, 1.12, -65.5);
    this.sign([`KAPU ${this.o.gate}`, `→ ${dest.city.toUpperCase()} (${dest.iata})`], 4, 1.2, 12.2, 5.3, -65.5, Math.PI, { tw: 768, th: 230, font: 'bold 70px Helvetica, Arial, sans-serif', bg: '#143b6b' });
    this.sign([`KAPU ${this.o.gate}`, `→ ${dest.city.toUpperCase()} (${dest.iata})`], 4, 1.2, 12.2, 5.3, -65.58, 0, { tw: 768, th: 230, font: 'bold 70px Helvetica, Arial, sans-serif', bg: '#143b6b' });
    this.sign([`KAPU ${this.o.gate}`], 1.6, 0.6, 15.85, 3.2, -70, -Math.PI / 2, { tw: 256, th: 96, font: 'bold 56px Helvetica, Arial, sans-serif', bg: '#143b6b' });
    this.interactables.push({
      id: 'gate', x: 14.6, z: -70, r: 3.6,
      prompt: (s) => (!s.pass ? 'E – Beszállás (előbb check-in kell)' : !s.security ? 'E – Beszállás (előbb biztonsági ellenőrzés kell)' : 'E – Beszállás a gépre'),
    });

    // ---- díszek: növények, padok, csomagkocsik
    const potM = this.mat(0x5a4a3a);
    const leafM = this.mat(0x2f6b3a, { roughness: 0.9 });
    for (const [x, z] of [[-19, 12], [19, 12], [-19, -4], [19, -4], [-7, 12], [7, 12], [-12.5, -20], [-12.5, -66]]) {
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.3, 0.7, 14), potM);
      pot.position.set(x, 0.35, z);
      const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(0.75, 1), leafM);
      leaf.position.set(x, 1.3, z);
      scene.add(pot, leaf);
      this.colliders.push({ x0: x - 0.45, x1: x + 0.45, z0: z - 0.45, z1: z + 0.45, active: true });
    }
    for (const [x, z] of [[-18, 6], [-18, 8], [18, 6], [18, 8]]) this.box(0.9, 0.9, 0.6, this.mat(0x6e7a86, { metalness: 0.5, roughness: 0.4 }), x, 0.45, z, { collide: true });

    // ---- kültér: égbolt, előtér, apron
    const sky = new THREE.Mesh(new THREE.SphereGeometry(520, 24, 16), new THREE.MeshBasicMaterial({ map: this.tex(T.skyTex()), side: THREE.BackSide, fog: false, toneMapped: false }));
    scene.add(sky);
    this.sky = sky;
    const apronT = this.tex(T.asphaltTex());
    apronT.repeat.set(1, 1);
    const apron = this.plane(16, 420, -420, 80, APRON_Y, this.mat(0xffffff, { map: apronT, roughness: 0.95 }), 8);
    apron.receiveShadow = false;
    // állóhely-festés
    this.plane(23.6, 24.0, -110, -20, APRON_Y + 0.01, new THREE.MeshBasicMaterial({ color: 0xe8c32a, fog: true }));
    for (const [x, z, w, d] of [[60, -45, 28, 18], [90, -100, 40, 22], [75, 10, 30, 16]]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, 14, d), this.mat(0xb7bec6));
      b.position.set(x + 30, APRON_Y + 7, z);
      scene.add(b);
    }
  }

  _buildShops(wallM, metalM, darkM) {
    const scene = this.scene;
    const shops = [
      { z0: -18, z1: -30, name: 'DUTY FREE', color: '#7a1f4d', floor: '#5a2a44' },
      { z0: -34, z1: -46, name: 'KÁVÉZÓ', color: '#5b3a1e', floor: '#6a4a2a', cafe: true },
      { z0: -50, z1: -62, name: 'KÖNYV & AJÁNDÉK', color: '#1f5a4d', floor: '#244a43' },
    ];
    const productGeo = new THREE.BoxGeometry(0.22, 0.3, 0.14);
    const productMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 });
    const palette = [0xc0392b, 0x2e86c1, 0xf1c40f, 0x27ae60, 0x8e44ad, 0xecf0f1, 0xe67e22, 0x16a085];
    const items = [];
    for (const s of shops) {
      const zc = (s.z0 + s.z1) / 2;
      const len = Math.abs(s.z1 - s.z0);
      const floorT = this.tex(T.carpetTex(s.floor));
      this.plane(-16, -9, s.z1, s.z0, 0.01, this.mat(0xffffff, { map: floorT }), 1.5);
      // oldalfalak
      this.wall(-16, s.z0, -9, s.z0, H2 - 3, wallM, 0);
      this.wall(-16, s.z1, -9, s.z1, H2 - 3, wallM, 0);
      this.box(7, 1.3, 0.2, this.mat(0x2a2f36), -12.5, 5.4, s.z0);
      this.box(7, 1.3, 0.2, this.mat(0x2a2f36), -12.5, 5.4, s.z1);
      // felirat a bejárat fölött
      this.sign([s.name], len - 2, 1.3, -9.1, 5.6, zc, Math.PI / 2, { tw: 1024, th: 130, font: 'bold 68px Helvetica, Arial, sans-serif', bg: s.color });
      // pult
      this.box(0.8, 1.0, 3.2, this.mat(0xe6e2da, { roughness: 0.4 }), -10.2, 0.5, zc, { collide: true });
      this.box(0.9, 0.05, 3.3, this.mat(0x1a1a1c), -10.2, 1.02, zc);
      // hátsó polcok és szigetpolcok
      this.box(0.5, 2.4, len - 2, this.mat(0xd8d3c8), -15.6, 1.2, zc, { collide: true });
      for (const dz of [-2.6, 2.6]) this.box(1.0, 1.5, 3.0, this.mat(0xd8d3c8), -13, 0.75, zc + dz, { collide: true });
      // termékek
      for (let k = 0; k < 90; k++) {
        const row = k % 5;
        items.push([-15.25 + 0, 0.3 + row * 0.45, s.z1 + 1.1 + ((k * 0.37) % (len - 2.2)), palette[k % palette.length]]);
      }
      for (const dz of [-2.6, 2.6])
        for (let k = 0; k < 24; k++) items.push([-13 + ((k % 2) - 0.5) * 0.5, 1.55, zc + dz - 1.3 + (k % 12) * 0.23, palette[(k + 3) % palette.length]]);
      if (s.cafe) {
        for (let i = 0; i < 4; i++) {
          const z = zc - 3.6 + i * 2.4;
          for (const x of [-12.6, -11.1]) {
            const top = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.05, 20), this.mat(0xd9d2c4, { roughness: 0.4 }));
            top.position.set(x, 0.74, z);
            const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.74, 8), metalM);
            leg.position.set(x, 0.37, z);
            scene.add(top, leg);
            this.colliders.push({ x0: x - 0.45, x1: x + 0.45, z0: z - 0.45, z1: z + 0.45, active: true });
          }
        }
      }
      this.interactables.push({
        id: 'shop', x: -8.6, z: zc, r: 3.2, name: s.name,
        prompt: () => `E – ${s.name}`,
      });
    }
    const inst = new THREE.InstancedMesh(productGeo, productMat, items.length);
    const d = new THREE.Object3D();
    const c = new THREE.Color();
    items.forEach((it, i) => {
      d.position.set(it[0], it[1], it[2]);
      d.updateMatrix();
      inst.setMatrixAt(i, d.matrix);
      inst.setColorAt(i, c.setHex(it[3]));
    });
    scene.add(inst);
  }

  _buildSeating() {
    const seatPan = new THREE.BoxGeometry(0.5, 0.08, 0.5);
    const seatBack = new THREE.BoxGeometry(0.5, 0.5, 0.08);
    const legG = new THREE.BoxGeometry(0.06, 0.45, 0.06);
    const mFab = this.mat(0x2f5d8a, { roughness: 0.9 });
    const mMetal = this.mat(0x6c747c, { metalness: 0.6, roughness: 0.4 });
    const islands = [];
    for (const x of [3, -3.5]) for (const [za, zb] of [[-50, -58], [-60, -68]]) islands.push({ x, za, zb });
    let n = 0;
    for (const i of islands) n += 2 * Math.floor(Math.abs(i.zb - i.za) / 0.55);
    const pans = new THREE.InstancedMesh(seatPan, mFab, n);
    const backs = new THREE.InstancedMesh(seatBack, mFab, n);
    const legs = new THREE.InstancedMesh(legG, mMetal, n);
    const d = new THREE.Object3D();
    let k = 0;
    for (const i of islands) {
      const count = Math.floor(Math.abs(i.zb - i.za) / 0.55);
      for (let r = 0; r < count; r++) {
        const z = i.za - r * 0.55 - 0.3;
        for (const side of [1, -1]) {
          // side = 1: kelet felé néz (a háta nyugatra), -1: nyugat felé
          const px = i.x + side * 0.3;
          d.rotation.set(0, 0, 0);
          d.position.set(px, 0.45, z);
          d.updateMatrix(); pans.setMatrixAt(k, d.matrix);
          d.position.set(px - side * 0.25, 0.72, z);
          d.rotation.set(0, Math.PI / 2, 0);
          d.updateMatrix(); backs.setMatrixAt(k, d.matrix);
          d.rotation.set(0, 0, 0);
          d.position.set(px, 0.225, z);
          d.updateMatrix(); legs.setMatrixAt(k, d.matrix);
          k++;
        }
      }
      this.colliders.push({ x0: i.x - 0.75, x1: i.x + 0.75, z0: Math.min(i.za, i.zb) - 0.1, z1: Math.max(i.za, i.zb) + 0.1, active: true });
    }
    this.scene.add(pans, backs, legs);
  }

  _buildBoards() {
    const { airport, dest, flightNo } = this.o;
    const rows = [
      ...OTHER_FLIGHTS.slice(0, 3),
      { mine: true, time: '11:05', dest: dest.city.toUpperCase(), flight: flightNo, gate: this.o.gate, status: 'Beszállás' },
      ...OTHER_FLIGHTS.slice(3),
    ].map((r) => (Array.isArray(r) ? { time: r[0], dest: r[1], flight: r[2], gate: r[3], status: r[4] } : r));
    const t = this.tex(T.boardTex({ title: `INDULÁS · ${airport.iata}`, rows: rows.slice(0, 8) }));
    const bm = new THREE.MeshBasicMaterial({ map: t, toneMapped: false });
    const place = (x, y, z, rotY, w = 6, h = 3) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), bm);
      m.position.set(x, y, z);
      m.rotation.y = rotY;
      this.scene.add(m);
      const back = new THREE.Mesh(new THREE.BoxGeometry(w + 0.2, h + 0.2, 0.12), this.mat(0x15181c));
      back.position.set(x, y, z - Math.cos(rotY) * 0.07);
      back.position.x += Math.sin(rotY) * -0.07;
      back.rotation.y = rotY;
      this.scene.add(back);
      for (const dx of [-w / 2 + 0.3, w / 2 - 0.3]) this.box(0.05, 1.6, 0.05, this.mat(0x15181c), x + dx * Math.cos(rotY), y + h / 2 + 0.8, z - dx * Math.sin(rotY));
    };
    // a táblák előlapja +z (dél) felé néz, hogy a belépő (aki észak felé halad) lássa
    place(-10, 5.0, 9.5, 0, 6, 3);
    place(10, 5.0, 9.5, 0, 6, 3);
    place(0, 5.2, -13.6, 0, 6, 3); // a biztonsági zóna végén
    place(0, 6.2, -44, 0, 6, 3); // a csarnok közepén, mindkét oldalról olvasható
    place(0, 6.2, -44.2, Math.PI, 6, 3);
    place(-7, 6.0, -62, 0, 6, 3);
  }

  async _loadApronAircraft() {
    try {
      const cfg = this.o.aircraft;
      const loader = new GLTFLoader();
      let gltf;
      try {
        gltf = await loader.loadAsync(BASE() + cfg.model);
      } catch {
        gltf = await loader.loadAsync(BASE() + cfg.placeholder);
      }
      if (this.disposed) return;
      const obj = gltf.scene;
      const box0 = new THREE.Box3().setFromObject(obj);
      const size = box0.getSize(new THREE.Vector3());
      const fwdLen = cfg.forwardAxis === 'X' ? size.x : size.z;
      obj.scale.setScalar(fwdLen > 0 ? cfg.lengthM / fwdLen : 1);
      const holder = new THREE.Group();
      holder.add(obj);
      // az orr észak felé (−z), a bal oldal a terminál felé néz
      holder.rotation.y = Math.PI + THREE.MathUtils.degToRad(cfg.headingOffsetDeg || 0);
      this.scene.add(holder);
      const b = new THREE.Box3().setFromObject(holder);
      const c = b.getCenter(new THREE.Vector3());
      // az ajtó (az orrtól kb. 5,7 m-re) a kapuajtó magasságában, z = −70
      holder.position.set(28 - c.x, APRON_Y - b.min.y, -70 + (cfg.lengthM / 2 - 5.7) - c.z);
      this.apronAircraft = holder;
    } catch (e) {
      console.warn('A kapunál álló gép betöltése nem sikerült (a terminál így is használható):', e?.message || e);
    }
  }

  // ------------------------------------------------------------ működés
  openSecurity() {
    this.state.security = true;
    for (const g of this.laneGates) {
      g.col.active = false;
      for (const m of g.meshes) m.visible = false;
    }
  }

  nearest(px, pz) {
    let best = null;
    let bd = Infinity;
    for (const it of this.interactables) {
      const dd = Math.hypot(px - it.x, pz - it.z);
      if (dd < it.r && dd < bd) {
        const text = it.prompt(this.state);
        if (text) {
          best = { it, text };
          bd = dd;
        }
      }
    }
    return best;
  }

  setPixelRatio(r) {
    this.renderer.setPixelRatio(r);
    this.resize();
  }

  resize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  render() {
    this.sky.position.copy(this.camera.position);
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.disposed = true;
    this.scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of ms) {
        for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap']) m[k]?.dispose?.();
        m.dispose();
      }
    });
    for (const t of this.fixedTextures) t.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
