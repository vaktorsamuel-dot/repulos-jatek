// A bejárható reptér (Three.js). Egyetlen épület, minden reptéren ugyanaz: csak a feliratok és kijelzők szövege változik.
// Koordináták: x = kelet, z = a játékos dél felől lép be és a −z irányba halad, y = fel. Méterben.
//
//   Előtér (kültér)      z: 43 … 14   járda, fák, padok, út autókkal
//   Beltér (z: 14 … -6)  nagy főbejárat, check-in pultok, kijárat (érkezéskor)
//   Biztonság (z: -6 … -14)  3 sáv, szkennerek, a sávokat tömör kapu zárja
//   Csarnok (z: -14 … -76)  boltok (nyugat), váró ülések, üvegfal a repülőtérre (kelet), kapu: A12
//   Érkezéskor a csarnokban útlevél-ellenőrzés van (z = -48)
//   Beszállóhíd: x 16 … 34,2 (z = -70), utastér: x ≈ 34,2 … 37,8, z ≈ -72,4 … -42,6
// Két üzemmód: 'departure' (indulás: az előtérből indulsz) és 'arrival' (érkezés: a gép ülésétől indulsz).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as T from './textures.js';
import { Crowd } from './crowd.js';
import { buildCabinInterior, rowZ, aisleSpot } from '../interior/cabin.js';

const H1 = 7; // beltér belmagassága
const H2 = 8; // csarnok belmagassága
const APRON_Y = -3.6; // a repülőtér (előtér) szintje a terminál padlója alatt
export const PLANE_X = 36; // a gép tengelye
export const DOOR_Z = -70; // a gép bal első ajtaja (és a kapuajtó)
export const MY_ROW = 12;
const GATE_DOOR = { z0: -71.3, z1: -68.7 };
const BASE = () => import.meta.env.BASE_URL.replace(/\/$/, '');

// Fények: egy helyen, hogy könnyű legyen hangolni, ha túl sötét vagy világos
export const LIGHT = { ambient: 0.7, hemi: 2.4, sun: 2.0, exposure: 1.05 };

/** A játékos indulóhelye. */
export const START = {
  departure: { x: 0, z: 38, yaw: 0 },
  arrival: { x: PLANE_X, z: DOOR_Z + rowZ(MY_ROW), yaw: 0 },
};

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
   * @param {HTMLElement|null} container  null = képernyő nélküli (ellenőrző szkript)
   * @param {{airport:object, dest:object, aircraft:object, flightNo:string, seat:string, gate:string, pixelRatio:number, mode?:'departure'|'arrival'}} o
   */
  constructor(container, o) {
    this.o = { mode: 'departure', ...o };
    this.mode = this.o.mode;
    this.brand = this.o.airline?.primary || '#143b6b';
    this.uniform = new THREE.Color(this.brand).getHex();
    this.container = container;
    this.colliders = [];
    this.interactables = [];
    this.laneGates = [];
    this.passportGates = [];
    this.fixedTextures = [];
    this.cars = [];
    this.seatSpots = [];
    this.avoid = { x: 0, z: 0 };
    const arrival = this.mode === 'arrival';
    this.state = { pass: arrival, security: arrival, gateOpen: arrival, passport: false, seated: false, busy: false };
    this.scene = new THREE.Scene();

    if (container) {
      this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
      this.renderer.setPixelRatio(o.pixelRatio);
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = LIGHT.exposure;
      this.renderer.domElement.id = 'three';
      container.appendChild(this.renderer.domElement);
      this.scene.fog = new THREE.Fog(0xcfdfea, 90, 420);
      this.camera = new THREE.PerspectiveCamera(72, 1, 0.05, 700);
      this.camera.rotation.order = 'YXZ';
    }
    this.build();
    if (container) {
      this.resize();
      this._loadApronAircraft();
    }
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

  /** Csak ütköző (nem látszik). */
  solid(x0, x1, z0, z1) {
    const c = { x0, x1, z0, z1, active: true };
    this.colliders.push(c);
    return c;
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

  _free(x, z, r = 0.4) {
    for (const c of this.colliders) {
      if (!c.active) continue;
      const cx = Math.max(c.x0, Math.min(x, c.x1)), cz = Math.max(c.z0, Math.min(z, c.z1));
      if ((x - cx) ** 2 + (z - cz) ** 2 < r * r) return false;
    }
    return true;
  }

  // ------------------------------------------------------------ építés
  build() {
    const { airport, dest } = this.o;
    const scene = this.scene;
    const arrival = this.mode === 'arrival';

    // fények
    scene.add(new THREE.AmbientLight(0xffffff, LIGHT.ambient));
    scene.add(new THREE.HemisphereLight(0xeaf2ff, 0x8a8f96, LIGHT.hemi));
    const sun = new THREE.DirectionalLight(0xfff3e0, LIGHT.sun);
    sun.position.set(40, 60, 20);
    scene.add(sun);
    for (const [x, y, z] of [[0, 5.5, 4], [0, 6.5, -10], [0, 7, -34], [0, 7, -62]]) {
      const p = new THREE.PointLight(0xfff1dc, 30, 38, 1.6);
      p.position.set(x, y, z);
      scene.add(p);
    }

    // anyagok
    const floorT = this.tex(T.floorTex());
    const floorM = () => {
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
    this._mats = { wallM, metalM, darkM, deskM, glassM, carpetM };

    // ---- padló, mennyezet
    this.plane(-20, 20, -6, 14, 0, floorM(), 2);
    this.plane(-8, 8, -14, -6, 0, floorM(), 2);
    this.plane(-16, 16, -76, -14, 0, floorM(), 2);
    this.plane(-20, 20, -6, 14, H1, ceilM, 2, false);
    this.plane(-8, 8, -14, -6, H1, ceilM, 2, false);
    this.plane(-16, 16, -76, -14, H2, ceilM, 2, false);
    this.plane(-6, 13, -76, -47, 0.005, carpetM, 1.5); // váró szőnyeg

    // ---- falak: beltér
    this.wall(-20, -6, -20, 14, H1, wallM); // nyugat
    this.wall(20, -6, 20, 14, H1, wallM); // kelet
    // északi fal a biztonsági sávok nyílásaival (nyílások: -6…-3, -1.5…1.5, 3…6)
    for (const [a, b] of [[-20, -6], [-3, -1.5], [1.5, 3], [6, 20]]) this.wall(a, -6, b, -6, H1, wallM);
    // biztonsági zóna oldalfalai
    this.wall(-8, -6, -8, -14, H1, wallM);
    this.wall(8, -6, 8, -14, H1, wallM);

    this._buildEntrance(wallM, metalM, glassM, darkM);
    this._buildForecourt();

    // ---- check-in pultok (két csoport, a középső rész szabad)
    const checkinXs = [-17, -13, -9, 9, 13, 17];
    checkinXs.forEach((x, i) => {
      this.box(2.4, 1.05, 0.9, deskM, x, 0.525, -1.5, { collide: true });
      this.box(2.4, 0.06, 1.0, this.mat(0x1a1d22), x, 1.08, -1.5);
      this.box(0.5, 0.35, 0.05, darkM, x - 0.5, 1.32, -1.7); // monitor
      this.box(2.4, 0.5, 2.6, this.mat(0x202428), x, 0.25, -3.4, { collide: true }); // szalag
      this.box(0.06, 1.6, 0.06, metalM, x, 6.0, 0.2); // lógó szám
      this.sign([String(i + 1)], 1.0, 0.7, x, 5.1, 0.2, 0, { tw: 128, th: 90, font: 'bold 64px Helvetica, Arial, sans-serif', bg: '#143b6b' });
      this.sign([String(i + 1)], 1.0, 0.7, x, 5.1, 0.14, Math.PI, { tw: 128, th: 90, font: 'bold 64px Helvetica, Arial, sans-serif', bg: '#143b6b' });
    });
    for (const [a, b] of [[-19.4, -7.0], [7.0, 19.4]]) this.box(b - a, 3.2, 0.2, darkWallM, (a + b) / 2, 1.6, -5.7);
    this.sign(['CHECK-IN', this.o.airline?.name || ''], 6, 1.3, -13, 4.1, -5.55, 0, { tw: 768, th: 166, bg: this.brand });
    this.sign(['CHECK-IN', this.o.airline?.name || ''], 6, 1.3, 13, 4.1, -5.55, 0, { tw: 768, th: 166, bg: this.brand });
    for (const x of checkinXs) this.box(2.2, 0.9, 0.04, this.mat(0x9a1c1c), x, 0.5, 0.2); // szalagkorlát
    for (const x of [-9, 9]) {
      this.interactables.push({ id: 'checkin', x, z: 0.2, r: 3.2, prompt: (s) => (arrival || s.pass ? null : 'E – Check-in') });
    }

    // ---- biztonsági sávok: a kapu tömör, teljes magasságú, amíg nincs ellenőrzés
    const lanes = [-4.5, 0, 4.5];
    const redM = new THREE.MeshBasicMaterial({ color: 0xd62a1c, toneMapped: false });
    const closedM = this.mat(0x2d3640, { roughness: 0.5, metalness: 0.5 });
    lanes.forEach((c) => {
      const door = this.box(3, 2.5, 0.2, closedM, c, 1.25, -6.25);
      const stripe = this.box(2.6, 0.16, 0.02, redM, c, 1.7, -6.37);
      const lamp = this.box(0.5, 0.5, 0.04, redM, c, 2.15, -6.37);
      const sgn = this.sign(['ZÁRVA', 'CLOSED'], 2.4, 0.7, c, 1.15, -6.38, Math.PI, { tw: 512, th: 150, font: 'bold 60px Helvetica, Arial, sans-serif', bg: '#a8261c' });
      const sgn2 = this.sign(['ZÁRVA'], 2.4, 0.7, c, 1.15, -6.12, 0, { tw: 512, th: 150, font: 'bold 70px Helvetica, Arial, sans-serif', bg: '#a8261c' });
      // a sáv két oldalán magas oszlopok (nem lehet melléje lépni)
      const col = this.solid(c - 1.5, c + 1.5, -6.5, -6.0);
      this.laneGates.push({ meshes: [door, stripe, lamp, sgn, sgn2], col });
      // szkennerkapu, röntgengép, tálcák
      for (const dx of [-0.55, 0.55]) this.box(0.15, 2.2, 0.5, metalM, c + dx, 1.1, -9, { collide: true });
      this.box(1.25, 0.18, 0.5, metalM, c, 2.2, -9);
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
    if (arrival) this.openSecurity(true);

    // ---- csarnok falai
    this.wall(-16, -14, -8, -14, H2, wallM);
    this.wall(8, -14, 16, -14, H2, wallM);
    this.wall(-16, -76, 16, -76, H2, wallM);
    this.wall(-16, -76, -16, -14, H2, wallM);
    // kelet: üvegfal a repülőtérre (ütközik, de átlátszó), a kapuajtó nyílásával
    this.solid(15.9, 16.3, -76, GATE_DOOR.z0);
    this.solid(15.9, 16.3, GATE_DOOR.z1, -14);
    this.box(0.08, H2, 62, glassM, 16, H2 / 2, -45);
    for (let z = -14; z >= -76; z -= 4) this.box(0.3, H2, 0.25, metalM, 16, H2 / 2, z);
    this.box(0.4, 0.5, 62, metalM, 16, 0.25, -45);

    this._buildGateAndBridge(metalM, darkM, deskM);
    if (arrival) this.openGate();
    if (arrival) this._buildPassport(wallM, metalM, darkM, glassM, redM);

    // ---- mennyezeti lámpapanelek (instancing)
    const panelGeo = new THREE.PlaneGeometry(1.4, 1.4);
    const panelMat = new THREE.MeshBasicMaterial({ color: 0xfff7e6, toneMapped: false });
    const spots = [];
    for (let x = -16; x <= 16; x += 8) for (let z = 10; z >= -4; z -= 7) spots.push([x, H1 - 0.02, z]);
    for (const x of [-6, 0, 6]) for (let z = 0; z >= -62; z -= 8) spots.push([x, H2 - 0.02, z - 14]);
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

    this._buildShops(wallM, metalM, darkM);
    this._buildSeating();
    this._buildBoards();

    // ---- díszek: növények, padok, csomagkocsik
    const potM = this.mat(0x5a4a3a);
    const leafM = this.mat(0x2f6b3a, { roughness: 0.9 });
    for (const [x, z] of [[-19, 12], [19, 12], [-19, -4], [19, -4], [-12.5, -20], [-12.5, -66]]) {
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.3, 0.7, 14), potM);
      pot.position.set(x, 0.35, z);
      const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(0.75, 1), leafM);
      leaf.position.set(x, 1.3, z);
      scene.add(pot, leaf);
      this.solid(x - 0.45, x + 0.45, z - 0.45, z + 0.45);
    }
    for (const [x, z] of [[-18, 6], [-18, 8], [18, 6], [18, 8]]) this.box(0.9, 0.9, 0.6, this.mat(0x6e7a86, { metalness: 0.5, roughness: 0.4 }), x, 0.45, z, { collide: true });

    // ---- kültér: égbolt, repülőtéri előtér (apron)
    if (this.container) {
      const sky = new THREE.Mesh(new THREE.SphereGeometry(520, 24, 16), new THREE.MeshBasicMaterial({ map: this.tex(T.skyTex()), side: THREE.BackSide, fog: false, toneMapped: false }));
      scene.add(sky);
      this.sky = sky;
    }
    const apronT = this.tex(T.asphaltTex());
    this.plane(16, 420, -420, 14, APRON_Y, this.mat(0xffffff, { map: apronT, roughness: 0.95 }), 8);
    this.plane(23.6, 24.0, -110, -20, APRON_Y + 0.01, new THREE.MeshBasicMaterial({ color: 0xe8c32a, fog: true }));
    for (const [x, z, w, d] of [[90, -45, 28, 18], [120, -100, 40, 22], [105, 10, 30, 16]]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, 14, d), this.mat(0xb7bec6));
      b.position.set(x, APRON_Y + 7, z);
      scene.add(b);
    }

    // ---- utastér (a kapunál álló gép belseje) és emberek
    this.cabin = buildCabinInterior({ seed: 9, mySeat: { row: MY_ROW, letter: 'A' }, airline: this.o.airline });
    this.cabin.group.position.set(PLANE_X, 0, DOOR_Z);
    scene.add(this.cabin.group);
    for (const c of this.cabin.colliders) this.solid(c.x0 + PLANE_X, c.x1 + PLANE_X, c.z0 + DOOR_Z, c.z1 + DOOR_Z);
    const sp = aisleSpot(MY_ROW);
    this.interactables.push({
      id: 'seat', x: PLANE_X + sp.x, z: DOOR_Z + sp.z, r: 1.6,
      prompt: (s) => (arrival || s.seated ? null : s.gateOpen ? `E – Leülés a ${this.o.seat} ülésre` : null),
    });
    this._populate();
  }

  _buildEntrance(wallM, metalM, glassM, darkM) {
    const { airport } = this.o;
    const arrival = this.mode === 'arrival';
    // déli fal: 10 m széles bejárat (x −5 … 5), felette áthidaló
    this.wall(-20, 14, -5, 14, H1, wallM);
    this.wall(5, 14, 20, 14, H1, wallM);
    this.box(10, H1 - 3.8, 0.4, wallM, 0, (H1 + 3.8) / 2, 14);
    // ajtókeret és a két oldalra félrenyitott üvegszárny
    for (const x of [-5, 5]) this.box(0.2, 3.8, 0.45, metalM, x, 1.9, 14);
    this.box(10.4, 0.2, 0.45, metalM, 0, 3.8, 14);
    for (const x of [-4.2, 4.2]) this.box(1.5, 3.4, 0.06, glassM, x, 1.75, 13.8);
    // az üvegszárnyak ütközője nem kell (a nyílás széles), de a szegélyoszlopoké igen
    this.solid(-5.1, -4.9, 13.7, 14.3);
    this.solid(4.9, 5.1, 13.7, 14.3);
    // kültéri felirat és baldachin
    this.sign([airport.name.toUpperCase(), 'INDULÁS · ÉRKEZÉS  /  DEPARTURES · ARRIVALS'], 14, 1.6, 0, 5.4, 14.22, 0, { tw: 1400, th: 160, font: 'bold 56px Helvetica, Arial, sans-serif', bg: '#0e2a4d' });
    this.box(16, 0.3, 6, this.mat(0xc9cfd6, { roughness: 0.4, metalness: 0.5 }), 0, 4.4, 17);
    for (const x of [-7.5, 7.5]) this.box(0.4, 4.4, 0.4, metalM, x, 2.2, 19.5, { collide: true });
    // beltéri felirat (a bejáratnál)
    this.sign([airport.name.toUpperCase()], 14, 1.2, 0, 5.6, 13.7, Math.PI, { tw: 1400, th: 120, font: 'bold 56px Helvetica, Arial, sans-serif', bg: '#0e2a4d' });
    if (arrival) {
      // KIJÁRAT: zöld lógó tábla és a használható kijárat
      this.sign(['KIJÁRAT', 'EXIT  →'], 4.6, 1.2, 0, 4.5, 12.4, Math.PI, { tw: 768, th: 200, font: 'bold 76px Helvetica, Arial, sans-serif', bg: '#12803a' });
      this.sign(['KIJÁRAT', '← EXIT'], 4.6, 1.2, 0, 4.5, 12.45, 0, { tw: 768, th: 200, font: 'bold 76px Helvetica, Arial, sans-serif', bg: '#12803a' });
      this.interactables.push({ id: 'exit', x: 0, z: 12.4, r: 4.2, prompt: () => 'E – A reptér elhagyása (kijárat)' });
    }
  }

  _buildForecourt() {
    const scene = this.scene;
    const metalM = this._mats.metalM;
    const Z0 = 14, Z1 = 43;
    // burkolat, út, fű
    const paverT = this.tex(T.paverTex());
    this.plane(-34, 34, Z0, Z1, 0, this.mat(0xffffff, { map: paverT, roughness: 0.9 }), 4);
    const grassT = this.tex(T.grassTex());
    this.plane(-400, 400, Z0 - 0.1, 400, -0.08, this.mat(0xffffff, { map: grassT, roughness: 1 }), 6);
    const roadT = this.tex(T.asphaltTex());
    this.plane(-400, 400, Z1 + 1, Z1 + 17, -0.04, this.mat(0xffffff, { map: roadT, roughness: 0.95 }), 8);
    for (let x = -60; x < 60; x += 6) this.plane(x, x + 3, Z1 + 8.9, Z1 + 9.1, -0.03, new THREE.MeshBasicMaterial({ color: 0xf2f2f2 }), 1);
    // járdaszegély
    this.box(68, 0.18, 0.4, this.mat(0xb0b4b8), 0, 0.09, Z1 + 0.6);
    this.box(800, 0.2, 0.4, this.mat(0x9a9ea2), 0, 0.1, Z1 + 17.2);
    // határok: sövény oldalt, korlát elöl (az ütközők a látható elemekkel egyeznek)
    const hedgeM = this.mat(0x2f5a30, { roughness: 1 });
    for (const sx of [-1, 1]) {
      this.box(1.4, 1.2, Z1 - Z0, hedgeM, sx * 34.7, 0.6, (Z0 + Z1) / 2, { collide: true });
    }
    // az épület két oldalán is sövény zárja az előteret (nem lehet mögé kerülni)
    for (const sx of [-1, 1]) this.box(15.4, 2.2, 1.4, hedgeM, sx * 27.3, 1.1, Z0 + 0.3, { collide: true });
    this.solid(-35.5, 35.5, Z1 + 0.3, Z1 + 1.2);
    this.solid(-35.5, -33.5, Z0 - 0.5, Z1 + 1.2);
    this.solid(33.5, 35.5, Z0 - 0.5, Z1 + 1.2);
    for (let x = -32; x <= 32; x += 2) this.box(0.18, 0.9, 0.18, this.mat(0x3b4148), x, 0.45, Z1 + 0.2);
    this.box(64, 0.08, 0.08, metalM, 0, 0.85, Z1 + 0.2);
    // fák (törzs ütközik)
    const trunkM = this.mat(0x5a4330);
    const leafM = this.mat(0x3b7a3f, { roughness: 1 });
    for (const [x, z] of [[-28, 20], [-28, 33], [28, 20], [28, 33], [-14, 40], [14, 40], [-22, 27], [22, 27]]) {
      const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 3, 8), trunkM);
      tr.position.set(x, 1.5, z);
      const lf = new THREE.Mesh(new THREE.IcosahedronGeometry(2.3, 1), leafM);
      lf.position.set(x, 4.4, z);
      lf.scale.y = 0.85;
      scene.add(tr, lf);
      this.solid(x - 0.4, x + 0.4, z - 0.4, z + 0.4);
    }
    // padok és lámpaoszlopok
    const benchM = this.mat(0x7a5a38);
    for (const [x, z] of [[-10, 24], [10, 24], [-20, 36], [20, 36]]) {
      this.box(2.0, 0.08, 0.5, benchM, x, 0.5, z);
      this.box(2.0, 0.5, 0.06, benchM, x, 0.78, z - 0.25);
      this.box(0.08, 0.5, 0.45, metalM, x - 0.9, 0.25, z);
      this.box(0.08, 0.5, 0.45, metalM, x + 0.9, 0.25, z);
      this.solid(x - 1.05, x + 1.05, z - 0.35, z + 0.35);
    }
    const lampM = new THREE.MeshBasicMaterial({ color: 0xfff3cf, toneMapped: false });
    for (const [x, z] of [[-16, 30], [16, 30], [-26, 38], [26, 38], [0, 41.5]]) {
      this.box(0.14, 6, 0.14, this.mat(0x3b4148), x, 3, z, { collide: true });
      const l = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8), lampM);
      l.position.set(x, 6.1, z);
      scene.add(l);
    }
    // buszmegálló-tető és taxi-tábla
    this.box(5, 0.12, 2, this.mat(0x2c6aa0), -26, 3.1, 40.2);
    for (const x of [-28.2, -23.8]) this.box(0.1, 3.1, 0.1, metalM, x, 1.55, 40.2);
    this.sign(['BUSZ', 'TAXI'], 1.4, 0.8, -26, 2.5, 39.6, 0, { tw: 256, th: 150, font: 'bold 54px Helvetica, Arial, sans-serif', bg: '#d9a400', fg: '#111' });
    this.sign(['ÉRKEZÉS'], 2.6, 0.7, 26, 3.4, 40.6, 0, { tw: 512, th: 140, font: 'bold 64px Helvetica, Arial, sans-serif', bg: '#12803a' });
    // autók az úton (mozognak)
    const colors = [0xc0392b, 0x2e86c1, 0xecf0f1, 0x1f1f24, 0xf1c40f, 0x27ae60, 0x7f8c8d, 0xe67e22, 0x8e44ad, 0xffffff];
    const nCars = 10;
    const bodyG = new THREE.BoxGeometry(4.3, 0.85, 1.9);
    const topG = new THREE.BoxGeometry(2.3, 0.65, 1.7);
    this.carBody = new THREE.InstancedMesh(bodyG, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, metalness: 0.4 }), nCars);
    this.carTop = new THREE.InstancedMesh(topG, new THREE.MeshStandardMaterial({ color: 0x20262e, roughness: 0.2, metalness: 0.5 }), nCars);
    this.carBody.frustumCulled = false;
    this.carTop.frustumCulled = false;
    const c = new THREE.Color();
    for (let i = 0; i < nCars; i++) {
      const dir = i % 2 ? 1 : -1;
      this.cars.push({ x: -90 + ((i * 37) % 180), z: Z1 + (dir > 0 ? 13.2 : 4.8), dir, v: 6 + (i % 4) * 2.2 });
      this.carBody.setColorAt(i, c.setHex(colors[i % colors.length]));
    }
    scene.add(this.carBody, this.carTop);
    this.updateCars(0);
  }

  updateCars(dt) {
    const d = new THREE.Object3D();
    this.cars.forEach((car, i) => {
      car.x += car.dir * car.v * dt;
      if (car.x > 95) car.x = -95;
      if (car.x < -95) car.x = 95;
      d.position.set(car.x, 0.7, car.z);
      d.rotation.set(0, 0, 0);
      d.updateMatrix();
      this.carBody.setMatrixAt(i, d.matrix);
      d.position.set(car.x - car.dir * 0.2, 1.4, car.z);
      d.updateMatrix();
      this.carTop.setMatrixAt(i, d.matrix);
    });
    this.carBody.instanceMatrix.needsUpdate = true;
    this.carTop.instanceMatrix.needsUpdate = true;
  }

  _buildGateAndBridge(metalM, darkM, deskM) {
    const { dest } = this.o;
    const arrival = this.mode === 'arrival';
    // zárt kapuajtó (tömör), piros jelzéssel; kinyitás után eltűnik
    const doorM = this.mat(0x3a4a5c, { roughness: 0.5, metalness: 0.4 });
    const redM = new THREE.MeshBasicMaterial({ color: 0xd62a1c, toneMapped: false });
    const door = this.box(0.3, 2.9, GATE_DOOR.z1 - GATE_DOOR.z0, doorM, 15.9, 1.45, DOOR_Z);
    const lamp = this.box(0.06, 0.4, 1.4, redM, 15.7, 2.5, DOOR_Z);
    const sign = this.sign(['ZÁRVA'], 1.8, 0.6, 15.68, 1.7, DOOR_Z, -Math.PI / 2, { tw: 384, th: 128, font: 'bold 64px Helvetica, Arial, sans-serif', bg: '#a8261c' });
    const gateCol = this.solid(15.6, 16.3, GATE_DOOR.z0, GATE_DOOR.z1);
    this.gateDoor = { meshes: [door, lamp, sign], col: gateCol };
    const openSign = this.sign([`KAPU ${this.o.gate}`, 'Beszállás'], 2.0, 0.7, 15.7, 3.3, DOOR_Z, -Math.PI / 2, { tw: 384, th: 140, font: 'bold 58px Helvetica, Arial, sans-serif', bg: '#12803a' });
    openSign.visible = false;
    this.gateOpenSign = openSign;
    this.sign([`KAPU ${this.o.gate}`], 1.6, 0.6, 15.6, 3.25, DOOR_Z - 0.0, -Math.PI / 2, { tw: 256, th: 96, font: 'bold 56px Helvetica, Arial, sans-serif', bg: '#143b6b' }).position.z = DOOR_Z + 2.4;

    // kapu pult és felirat
    this.box(2.6, 1.1, 0.8, deskM, 12.2, 0.55, -65.5, { collide: true });
    this.box(2.6, 0.05, 0.9, darkM, 12.2, 1.12, -65.5);
    const gateText = [`KAPU ${this.o.gate}`, `→ ${dest.city.toUpperCase()} (${dest.iata})`];
    this.sign(gateText, 4, 1.2, 12.2, 5.3, -65.5, Math.PI, { tw: 768, th: 230, font: 'bold 70px Helvetica, Arial, sans-serif', bg: this.brand });
    this.sign(gateText, 4, 1.2, 12.2, 5.3, -65.58, 0, { tw: 768, th: 230, font: 'bold 70px Helvetica, Arial, sans-serif', bg: this.brand });
    this.interactables.push({
      id: 'gate', x: 14.4, z: DOOR_Z, r: 3.4,
      prompt: (s) => (arrival || s.gateOpen ? null : !s.pass ? 'E – Beszállás (előbb check-in kell)' : !s.security ? 'E – Beszállás (előbb biztonsági ellenőrzés kell)' : 'E – Beszállókártya leolvasása (kapu nyitása)'),
    });

    // beszállóhíd: padló, oldalfalak üvegsávval, tető (járható), a gép ajtajáig
    const X0 = 16, X1 = PLANE_X - 1.8, len = X1 - X0, cx = (X0 + X1) / 2;
    this.box(len, 0.1, 2.8, this.mat(0x3a4048), cx, -0.05, DOOR_Z);
    const bridgeM = this.mat(0x8f979f, { roughness: 0.5 });
    const glass2 = new THREE.MeshStandardMaterial({ color: 0x9ec7db, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.35, depthWrite: false });
    for (const sz of [-1, 1]) {
      const z = DOOR_Z + sz * 1.4;
      this.box(len, 1.0, 0.1, bridgeM, cx, 0.5, z);
      this.box(len, 1.3, 0.06, glass2, cx, 1.65, z);
      this.box(len, 0.2, 0.12, bridgeM, cx, 2.4, z);
      this.solid(X0, X1, z - 0.25, z + 0.25);
    }
    this.box(len, 0.1, 2.9, bridgeM, cx, 2.55, DOOR_Z);
    // tartóoszlop a bejáratnál (a híd alatt) és a gép felőli végén
    for (const x of [X0 + 3.5, X1 - 2.5]) this.box(0.4, -(APRON_Y) - 0.1, 0.4, metalM, x, (APRON_Y - 0.1) / 2, DOOR_Z);
    // a híd végén a gumi-harmonika a gép törzséhez: keret az ajtónyílás körül (a nyílás szabad marad)
    const rubberM = this.mat(0x2b2f35);
    for (const sz of [-1, 1]) this.box(0.5, 2.6, 0.55, rubberM, X1 + 0.05, 1.2, DOOR_Z + sz * 1.17);
    this.box(0.5, 0.65, 3.0, rubberM, X1 + 0.05, 2.25, DOOR_Z);
  }

  _buildPassport(wallM, metalM, darkM, glassM, redM) {
    // útlevél-ellenőrzés a csarnokban (z = -48): három sáv, a sávokat tömör kapu zárja, amíg le nem olvassák az útlevelet
    const Z = -48;
    const lanes = [-6, 0, 6];
    const edges = [-16];
    for (const c of lanes) edges.push(c - 0.8, c + 0.8);
    edges.push(16);
    for (let i = 0; i < edges.length; i += 2) this.wall(edges[i], Z, edges[i + 1], Z, 3.4, wallM);
    this.box(32, 1.2, 0.4, this.mat(0x2a2f36), 0, 4.0, Z);
    this.sign(['ÚTLEVÉL-ELLENŐRZÉS', 'Passport control'], 9, 1.4, 0, 5.4, Z + 0.22, 0, { tw: 1100, th: 170, font: 'bold 56px Helvetica, Arial, sans-serif', bg: '#143b6b' });
    this.sign(['ÚTLEVÉL-ELLENŐRZÉS', 'Passport control'], 9, 1.4, 0, 5.4, Z - 0.22, Math.PI, { tw: 1100, th: 170, font: 'bold 56px Helvetica, Arial, sans-serif', bg: '#143b6b' });
    const closedM = this.mat(0x2d3640, { roughness: 0.5, metalness: 0.5 });
    for (const c of lanes) {
      const g = this.box(1.6, 2.4, 0.16, closedM, c, 1.2, Z - 0.1);
      const lamp = this.box(0.4, 0.4, 0.03, redM, c, 2.0, Z - 0.2);
      const sg = this.sign(['ZÁRVA'], 1.3, 0.5, c, 1.0, Z - 0.21, Math.PI, { tw: 320, th: 120, font: 'bold 60px Helvetica, Arial, sans-serif', bg: '#a8261c' });
      const col = this.solid(c - 0.85, c + 0.85, Z - 0.25, Z + 0.1);
      this.passportGates.push({ meshes: [g, lamp, sg], col });
      // fülke: pult az ellenőr mellett, üveggel
      this.box(1.1, 1.15, 0.9, this.mat(0x30363e), c + 1.5, 0.575, Z + 0.9, { collide: true });
      this.box(1.1, 1.0, 0.04, glassM, c + 1.5, 1.7, Z + 0.45);
    }
    this.interactables.push({
      id: 'passport', x: 0, z: Z - 1.7, r: 4.6,
      prompt: (s) => (s.passport ? null : 'E – Útlevél felmutatása'),
    });
    // sorbaállító szalagok a sávok előtt (két oldalt zárt sor, a középső szabad)
    for (const c of [-6, 6]) for (const dx of [-1.1, 1.1]) this.box(0.04, 0.9, 7, this.mat(0x9a1c1c), c + dx, 0.5, Z - 4.5);
  }

  _buildShops(wallM, metalM, darkM) {
    const scene = this.scene;
    const shops = [
      { z0: -18, z1: -30, name: 'DUTY FREE', color: '#7a1f4d', floor: '#5a2a44' },
      { z0: -34, z1: -46, name: 'KÁVÉZÓ', color: '#5b3a1e', floor: '#6a4a2a', cafe: true },
      { z0: -50, z1: -62, name: 'KÖNYV & AJÁNDÉK', color: '#1f5a4d', floor: '#244a43' },
    ];
    this.shops = shops;
    const productGeo = new THREE.BoxGeometry(0.22, 0.3, 0.14);
    const productMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 });
    const palette = [0xc0392b, 0x2e86c1, 0xf1c40f, 0x27ae60, 0x8e44ad, 0xecf0f1, 0xe67e22, 0x16a085];
    const items = [];
    for (const s of shops) {
      const zc = (s.z0 + s.z1) / 2;
      const len = Math.abs(s.z1 - s.z0);
      s.zc = zc;
      const floorT = this.tex(T.carpetTex(s.floor));
      this.plane(-16, -9, s.z1, s.z0, 0.01, this.mat(0xffffff, { map: floorT }), 1.5);
      this.wall(-16, s.z0, -9, s.z0, H2 - 3, wallM, 0);
      this.wall(-16, s.z1, -9, s.z1, H2 - 3, wallM, 0);
      this.box(7, 1.3, 0.2, this.mat(0x2a2f36), -12.5, 5.4, s.z0);
      this.box(7, 1.3, 0.2, this.mat(0x2a2f36), -12.5, 5.4, s.z1);
      this.sign([s.name], len - 2, 1.3, -9.1, 5.6, zc, Math.PI / 2, { tw: 1024, th: 130, font: 'bold 68px Helvetica, Arial, sans-serif', bg: s.color });
      this.box(0.8, 1.0, 3.2, this.mat(0xe6e2da, { roughness: 0.4 }), -10.2, 0.5, zc, { collide: true });
      this.box(0.9, 0.05, 3.3, this.mat(0x1a1a1c), -10.2, 1.02, zc);
      this.box(0.5, 2.4, len - 2, this.mat(0xd8d3c8), -15.6, 1.2, zc, { collide: true });
      for (const dz of [-2.6, 2.6]) this.box(1.0, 1.5, 3.0, this.mat(0xd8d3c8), -13, 0.75, zc + dz, { collide: true });
      for (let k = 0; k < 90; k++) {
        const row = k % 5;
        items.push([-15.25, 0.3 + row * 0.45, s.z1 + 1.1 + ((k * 0.37) % (len - 2.2)), palette[k % palette.length]]);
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
            this.solid(x - 0.45, x + 0.45, z - 0.45, z + 0.45);
          }
        }
      }
      this.interactables.push({ id: 'shop', x: -8.6, z: zc, r: 3.2, name: s.name, prompt: () => `E – ${s.name}` });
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
          const px = i.x + side * 0.3;
          this.seatSpots.push({ x: px, z, yaw: side === 1 ? -Math.PI / 2 : Math.PI / 2 });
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
      this.solid(i.x - 0.75, i.x + 0.75, Math.min(i.za, i.zb) - 0.1, Math.max(i.za, i.zb) + 0.1);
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
    place(-10, 5.0, 9.5, 0, 6, 3);
    place(10, 5.0, 9.5, 0, 6, 3);
    place(0, 5.2, -13.6, 0, 6, 3);
    place(0, 6.2, -44, 0, 6, 3);
    place(0, 6.2, -44.2, Math.PI, 6, 3);
    place(-7, 6.0, -62, 0, 6, 3);
  }

  // ------------------------------------------------------------ emberek
  _populate() {
    const arrival = this.mode === 'arrival';
    const crowd = new Crowd(this.scene, { capacity: 300, bags: 120, seed: arrival ? 41 : 23, isFree: (x, z) => this._free(x, z, 0.42) });
    this.crowd = crowd;
    const R = crowd.R;
    const solid = (p) => {
      if (p) this.solid(p.x - 0.24, p.x + 0.24, p.z - 0.24, p.z + 0.24);
      return p;
    };
    const stand = (x, z, yaw, o = {}) => solid(crowd.addPerson({ x, z, yaw, ...o }));
    const bag = (x, z, yaw) => crowd.addBag(x, z, yaw);
    const staff = (x, z, yaw) => stand(x, z, yaw, { role: 'staff', shirt: this.uniform, pants: 0x1f2a3a });
    const walkers = (zone, n, bagShare = 0.4) => {
      for (let i = 0; i < n; i++) crowd.addWalker(zone, { bag: R() < bagShare });
    };

    // check-in: dolgozók a pultok mögött és sorban álló utasok (indulásnál sűrűbb)
    const checkinXs = [-17, -13, -9, 9, 13, 17];
    for (const x of checkinXs) {
      staff(x + 0.4, -2.4, Math.PI);
      const n = arrival ? 1 + Math.floor(R() * 2) : 3 + Math.floor(R() * 3);
      for (let i = 0; i < n; i++) {
        const px = x + (R() - 0.5) * 0.8, pz = 0.9 + i * 0.85;
        stand(px, pz, (R() - 0.5) * 0.4);
        if (R() < 0.8) bag(px + 0.45, pz - 0.1, R() * 0.3);
      }
    }
    // előcsarnok: járkálók és beszélgető csoportok
    walkers({ x0: -18.5, x1: 18.5, z0: 3.5, z1: 12.8 }, arrival ? 30 : 22);
    for (const [cx, cz] of [[-4, 8], [6, 5], [-13, 6]]) {
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        stand(cx + Math.cos(a) * 0.55, cz + Math.sin(a) * 0.55, Math.atan2(-Math.cos(a), -Math.sin(a)) + Math.PI / 2);
      }
    }
    // biztonsági ellenőrzés: sor a zárt kapuk előtt (indulásnál), ellenőrök bent
    if (!arrival) {
      for (const c of [-4.5, 4.5]) {
        for (let i = 0; i < 4; i++) {
          const px = c + (R() - 0.5) * 1.6, pz = -5.3 + i * 0.85;
          stand(px, pz, (R() - 0.5) * 0.3);
          if (R() < 0.7) bag(px + 0.4, pz, 0);
        }
      }
    }
    for (const c of [-4.5, 0, 4.5]) staff(c + 2.7, -9, -Math.PI / 2);
    // előtér: sok járkáló
    walkers({ x0: -30, x1: 30, z0: 17, z1: 41 }, arrival ? 24 : 22);
    for (let i = 0; i < 6; i++) stand(-26 + i * 0.7 + (R() - 0.5) * 0.3, 40.4 + (R() - 0.5) * 0.4, Math.PI * 0.5 * R());
    // csarnok
    walkers({ x0: -8.5, x1: 14, z0: -16, z1: -47 }, 24);
    walkers({ x0: -2, x1: 14, z0: -50, z1: -74 }, 12);
    for (const s of this.shops) {
      staff(-11.2, s.zc, -Math.PI / 2);
      walkers({ x0: -15, x1: -10.9, z0: s.z1 - 1.2, z1: s.z0 + 1.2 }, 3, 0.3);
    }
    // várakozók az üléseken
    for (const sp of this.seatSpots) {
      if (R() > 0.55) continue;
      stand(sp.x, sp.z, sp.yaw, { seated: true, y: -0.38 });
    }
    // kapunál: dolgozók, sor
    staff(11.4, -66.5, Math.PI);
    staff(13.0, -66.5, Math.PI);
    if (!arrival) {
      for (let i = 0; i < 7; i++) {
        const px = 13.6 + (R() - 0.5) * 1.4, pz = -61 + i * 0.8;
        stand(px, pz, Math.PI / 2 * 0 + Math.PI);
        if (R() < 0.7) bag(px + 0.4, pz - 0.05, 0);
      }
    } else {
      // útlevél-ellenőrzés: ellenőrök a fülkékben, hosszú sor a két szélső sávban
      for (const c of [-6, 0, 6]) staff(c + 1.5, -47.1, Math.PI);
      for (const c of [-6, 6]) {
        for (let i = 0; i < 9; i++) {
          const px = c + (R() - 0.5) * 0.7, pz = -50.2 - i * 0.78;
          stand(px, pz, Math.PI + (R() - 0.5) * 0.3);
          if (R() < 0.8) bag(px + 0.4, pz, Math.PI);
        }
      }
    }
    crowd.finalize();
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
      holder.rotation.y = Math.PI + THREE.MathUtils.degToRad(cfg.headingOffsetDeg || 0); // az orr −z felé, a bal oldal a terminál felé
      this.scene.add(holder);
      const b = new THREE.Box3().setFromObject(holder);
      const c = b.getCenter(new THREE.Vector3());
      // az ajtó (az orrtól kb. 5,7 m-re) a kapuajtó z-jében, a törzs tengelye x = PLANE_X
      holder.position.set(PLANE_X - c.x, APRON_Y - b.min.y, DOOR_Z + (cfg.lengthM / 2 - 5.7) - c.z);
      this.apronAircraft = holder;
    } catch (e) {
      console.warn('A kapunál álló gép betöltése nem sikerült (a terminál így is használható):', e?.message || e);
    }
  }

  // ------------------------------------------------------------ működés
  openSecurity(silent = false) {
    this.state.security = true;
    for (const g of this.laneGates) {
      g.col.active = false;
      for (const m of g.meshes) m.visible = false;
    }
  }

  openGate() {
    this.state.gateOpen = true;
    this.gateDoor.col.active = false;
    for (const m of this.gateDoor.meshes) m.visible = false;
    this.gateOpenSign.visible = true;
  }

  openPassport() {
    this.state.passport = true;
    for (const g of this.passportGates) {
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

  /** Képkockánként: emberek, autók. */
  update(dt, px, pz) {
    this.avoid.x = px;
    this.avoid.z = pz;
    this.crowd?.update(dt, this.avoid);
    this.updateCars(dt);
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
