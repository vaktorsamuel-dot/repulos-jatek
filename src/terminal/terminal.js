// A bejárható reptér (Three.js). Egyetlen épület, minden reptéren ugyanaz: a feliratok, a járatok, a pultok és a kapuk változnak.
// Koordináták: x = kelet, z = a játékos dél felől lép be és a −z irányba halad, y = fel. Méterben.
//
//   Előtér (kültér)        z: FRONT … FRONT+29   járda, fák, padok, út autókkal
//   Check-in csarnok       x: ±36, z: −6 … FRONT   nagy főbejárat, 8 légitársasági pultsor két sorban (3 pult/légitársaság), kijárat
//   Biztonság              z: −6 … −14   3 sáv, szkennerek, a sávokat tömör kapu zárja
//   Csarnok                x: ±16, z: −14 … −76   boltok (nyugat), váró ülések; keleten a mólóra nyílik (z −50 … −40)
//   Móló (pier)            x: 16 … 232, z: −50 … −40   8 kapu (A1–A4 a déli, A5–A8 az északi oldalon), utashidakkal, kapunként egy géppel
//   Érkezéskor a csarnokban útlevél-ellenőrzés van (z = −32)
// Két üzemmód: 'departure' (indulás: az előtérből indulsz) és 'arrival' (érkezés: a gép ülésétől indulsz).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as T from './textures.js';
import { Crowd } from './crowd.js';
import { makeStaticPlane } from './staticPlanes.js';
import { paintGlb } from '../flight/livery.js';
import { Carousel, BagDrops } from './baggage.js';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { Flow } from './flow.js';
import { loadRocketbox, spawn as spawnRB, RBCrowd, WALK_SPEED } from './rocketbox.js';
import { buildCabinInterior, rowZ, aisleSpot } from '../interior/cabin.js';
import { GATE_LABELS, DESKS_PER_AIRLINE } from '../data/flights.js';

export const FRONT = 30; // a főhomlokzat z-je
const H1 = 9; // check-in csarnok belmagassága
const H2 = 8; // csarnok belmagassága
const H3 = 5; // móló belmagassága
const APRON_Y = -3.6; // a repülőtér szintje a terminál padlója alatt
export const MY_ROW = 12;
export const PIER = { x0: 16, x1: 232, z0: -50, z1: -40, zc: -45 };
export const GATE_X = [48, 104, 160, 216];
const NOSE_S = -36; // déli kapuk: a gép orra a mólótól 4 m-re
const NOSE_N = -54;
const BASE = () => import.meta.env.BASE_URL.replace(/\/$/, '');
const TYPES_S = ['a320', 'b777', 'a380', 'a320'];
const TYPES_N = ['a380', 'a320', 'b777', 'a380'];

/** Egy kapu geometriája. A déli kapuknál a gép orra −z felé néz (bal oldalán, a −x oldalon az ajtó), az északiaknál +z felé. */
export function gateGeom(i) {
  const south = i < 4;
  const gx = GATE_X[i % 4];
  return south
    ? { i, south, gx, nose: NOSE_S, doorX: gx - 1.8, doorZ: NOSE_S + 5.7, sx: 1, sz: 1 }
    : { i, south, gx, nose: NOSE_N, doorX: gx + 1.8, doorZ: NOSE_N - 5.7, sx: -1, sz: -1 };
}

/** A játékos indulóhelye. */
export function startPos(mode, gateIndex = 0, seatRow = MY_ROW) {
  if (mode === 'arrival') {
    const g = gateGeom(gateIndex);
    return { x: g.gx, z: g.doorZ + rowZ(seatRow), yaw: 0 };
  }
  return { x: 0, z: FRONT + 22, yaw: 0 };
}

// Fények: egy helyen, hogy könnyű legyen hangolni, ha túl sötét vagy világos
export const LIGHT = { ambient: 0.7, hemi: 2.4, sun: 2.0, exposure: 1.05 };

const BLOCK_X = [-27, -15, 15, 27];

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
   * @param {{airport:object, dest:object, aircraft:object, airline:object, airlines:object, flights:{rows:Array,my:object,myGate:number}, flightNo:string, seat:string, gate:string, pixelRatio:number, mode?:string}} o
   */
  constructor(container, o) {
    this.o = { mode: 'departure', ...o };
    this.mode = this.o.mode;
    this.container = container;
    this.colliders = [];
    this.interactables = [];
    this.laneGates = [];
    this.passportGates = [];
    this.fixedTextures = [];
    this.cars = [];
    this.seatSpots = [];
    this.avoid = { x: 0, z: 0 };
    this.flights = this.o.flights;
    this.gate = gateGeom(this.flights.myGate);
    const arrival = this.mode === 'arrival';
    this.state = { pass: arrival, security: arrival, gateOpen: arrival, passport: false, seated: false, busy: false, bagRequired: false, bagClaimed: false };
    this.scene = new THREE.Scene();
    this.brand = this.o.airline?.primary || '#143b6b';
    this.uniform = new THREE.Color(this.brand).getHex();

    if (container) {
      this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
      this.renderer.setPixelRatio(o.pixelRatio);
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = LIGHT.exposure;
      this.renderer.domElement.id = 'three';
      container.appendChild(this.renderer.domElement);
      this.scene.fog = new THREE.Fog(0xcfdfea, 140, 520);
      this.camera = new THREE.PerspectiveCamera(72, 1, 0.05, 900);
      this.camera.rotation.order = 'YXZ';
    }
    this.build();
    if (container) {
      this.resize();
      this._loadApronAircraft();
      // a nehezebb elemek (figurák, bútorok) csak az első képkockák után töltődnek, hogy a terminál gyorsabban megjelenjen
      setTimeout(() => { if (!this.disposed) this._loadRocketbox(); }, 1200);
      if (this.o.reflect) setTimeout(() => { if (!this.disposed) this._loadFurniture(); }, 2500); // Alacsony grafikán a régi egyszerű bútorok maradnak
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

  /** Poly Haven bútormodellek (CC0): váró-sarok fotelekkel, kávéházi székek, kávékocsi, „csúszós a padló” táblák. */
  async _loadFurniture() {
    try {
      const loader = new GLTFLoader();
      const get = async (id) => (await loader.loadAsync(`${BASE()}/models/furniture/${id}/${id}.gltf`)).scene;
      const [arm, bar, table, cart, sign] = await Promise.all(['modern_arm_chair_01', 'bar_chair_round_01', 'modern_coffee_table_02', 'CoffeeCart_01', 'WetFloorSign_01'].map(get));
      if (this.disposed) return;
      const put = (src, x, z, yaw, scale = 1) => {
        const o = src.clone(true);
        o.position.set(x, 0, z);
        o.rotation.y = yaw;
        o.scale.setScalar(scale);
        this.scene.add(o);
        return o;
      };
      const face = (x, z, tx, tz) => Math.atan2(tx - x, tz - z); // a modell eleje +z
      // váró-sarok a szőnyeg keleti szélén: asztal + 4 fotel
      for (const zc of [-53, -61, -69]) {
        const cx = 9.6;
        put(table, cx, zc, 0);
        for (const [dx, dz] of [[1.1, 0], [-1.1, 0], [0, 1.1], [0, -1.1]]) put(arm, cx + dx, zc + dz, face(cx + dx, zc + dz, cx, zc));
        this.solid(cx - 1.7, cx + 1.7, zc - 1.7, zc + 1.7);
      }
      // kávéház: egy-egy szék az asztaloknál (a Kávéház 12° sorában)
      const cafe = this.shops?.find((s) => s.cafe);
      if (cafe) {
        for (let i = 0; i < 4; i++) {
          const z = cafe.zc - 3.6 + i * 2.4;
          for (const x of [-12.6, -11.1]) put(bar, x, z + 0.62, face(x, z + 0.62, x, z), 0.8);
        }
        put(cart, -6.9, cafe.zc, Math.PI / 2);
        this.solid(-7.6, -6.2, cafe.zc - 1.2, cafe.zc + 1.2);
      }
      for (const [x, z, yaw] of [[3.5, 24, 0.4], [-5, 10, -0.6], [-7.6, -37.6, 0.2], [6.5, -11, 1.1]]) put(sign, x, z, yaw);
    } catch (e) {
      console.warn('A bútorok betöltése nem sikerült (a terminál így is használható):', e?.message || e);
    }
  }

  /** Poly Haven fotótextúra (szín + normál + érdesség), CC0. */
  _pbr(name) {
    const L = new THREE.TextureLoader();
    const base = BASE() + '/textures/terminal/' + name;
    const mk = (suffix, srgb) => {
      const t = L.load(`${base}_${suffix}.jpg`);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 8;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      this.fixedTextures.push(t);
      return t;
    };
    return { map: mk('diff', true), normal: mk('nor', false), rough: mk('rough', false) };
  }

  /** Tükröződő padló: a padlólap alatt egy tükör; a tükör képe félig átlátszó lapon át látszik. Fele sebességgel frissül. */
  _mirror(x0, x1, z0, z1) {
    const size = this.o.reflect;
    const r = new Reflector(new THREE.PlaneGeometry(x1 - x0, z1 - z0), { textureWidth: size, textureHeight: size, color: 0x9a9a9a, clipBias: 0.003 });
    r.rotation.x = -Math.PI / 2;
    r.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2);
    const orig = r.onBeforeRender;
    let n = 0;
    r.onBeforeRender = (...a) => { if ((n++ & 1) === 0) orig.apply(r, a); };
    this.scene.add(r);
    (this._mirrors ||= []).push(r);
  }

  /** Mennyezeti fénycsíkok és nagy ablakok (nincs hozzá letöltés). */
  _buildLights() {
    const lamp = new THREE.MeshBasicMaterial({ color: 0xfff4e0, toneMapped: false });
    const frame = this.mat(0x2a2f36, { roughness: 0.5, metalness: 0.5 });
    // check-in csarnok: hosszanti fénycsíkok
    for (const x of [-30, -18, -6, 6, 18, 30]) this.box(0.5, 0.06, 32, lamp, x, H1 - 0.06, FRONT / 2 - 3);
    // csarnok: két fénysáv + keresztcsíkok
    for (const x of [-9, 0, 9]) this.box(0.5, 0.06, 56, lamp, x, H2 - 0.06, -46);
    for (let z = -70; z < -18; z += 13) this.box(24, 0.05, 0.3, lamp, 0, H2 - 0.07, z);
    // nagy ablakok a csarnok oldalfalán (az égbolt képével)
    const sky = this.tex(T.skyTex());
    const win = new THREE.MeshBasicMaterial({ map: sky, toneMapped: false });
    for (const sx of [-1, 1]) {
      for (let z = -2; z <= 26; z += 7) {
        const x = sx * 35.82;
        const p = new THREE.Mesh(new THREE.PlaneGeometry(5.4, 4.6), win);
        p.position.set(x, 4.6, z);
        p.rotation.y = sx * -Math.PI / 2;
        this.scene.add(p);
        for (const [w, h, dy, dz] of [[5.8, 0.18, 2.4, 0], [5.8, 0.18, -2.4, 0], [0.18, 4.8, 0, 2.8], [0.18, 4.8, 0, -2.8]]) {
          this.box(0.12, h, w === 5.8 ? w : 0.18, frame, sx * 35.78, 4.6 + dy, z + dz);
        }
      }
    }
  }

  /** Csak ütköző (nem látszik). */
  solid(x0, x1, z0, z1) {
    const c = { x0: Math.min(x0, x1), x1: Math.max(x0, x1), z0: Math.min(z0, z1), z1: Math.max(z0, z1), active: true };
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

  /** Melyik területen van a játékos (hanghoz). */
  zoneOf(x, z) {
    const g = this.gate;
    if (Math.abs(x - g.gx) < 2.2 && z < g.doorZ + 28 && z > g.doorZ - 6) return 'plane';
    if (z > FRONT + 0.6) return 'outside';
    if (x > PIER.x0 + 0.5 && z < PIER.z1 + 12 && z > PIER.z0 - 12) return 'pier';
    return 'inside';
  }

  // ------------------------------------------------------------ építés
  build() {
    const scene = this.scene;
    const arrival = this.mode === 'arrival';

    // fények
    scene.add(new THREE.AmbientLight(0xffffff, LIGHT.ambient));
    scene.add(new THREE.HemisphereLight(0xeaf2ff, 0x8a8f96, LIGHT.hemi));
    const sun = new THREE.DirectionalLight(0xfff3e0, LIGHT.sun);
    sun.position.set(40, 60, 20);
    scene.add(sun);
    for (const [x, y, z] of [[-22, 7.5, 16], [22, 7.5, 16], [-22, 7.5, 2], [22, 7.5, 2], [0, 6.5, -10], [0, 7, -34], [0, 7, -62]]) {
      const p = new THREE.PointLight(0xfff1dc, 36, 42, 1.6);
      p.position.set(x, y, z);
      scene.add(p);
    }

    // anyagok
    const floorT = this.tex(T.floorTex());
    const photo = !!this.container; // fotó-textúrák (Poly Haven, CC0) csak a megjelenítő módban
    const floorPBR = photo ? this._pbr('large_floor_tiles_02') : null;
    const floorM = () => {
      if (floorPBR) {
        return this.mat(0xffffff, { map: floorPBR.map, normalMap: floorPBR.normal, roughnessMap: floorPBR.rough, roughness: 1, normalScale: new THREE.Vector2(0.6, 0.6),
          transparent: !!this.o.reflect, opacity: this.o.reflect ? 0.84 : 1 });
      }
      const t = floorT.clone();
      t.needsUpdate = true;
      this.fixedTextures.push(t);
      return this.mat(0xffffff, { map: t, roughness: 0.35 });
    };
    const wallPBR = photo ? this._pbr('concrete_wall_006') : null;
    const wallM = wallPBR
      ? this.mat(0xe9e4da, { map: wallPBR.map, normalMap: wallPBR.normal, roughnessMap: wallPBR.rough, roughness: 1 })
      : this.mat(0xffffff, { map: this.tex(T.wallTex()) });
    const darkWallM = this.mat(0xffffff, { map: this.tex(T.wallTex('#3b4a5e')) });
    const ceilM = this.mat(0xffffff, { map: this.tex(T.ceilingTex()), roughness: 0.9 });
    const metalM = this.mat(0x9aa2aa, { roughness: 0.35, metalness: 0.7 });
    const darkM = this.mat(0x23272d, { roughness: 0.6 });
    const marblePBR = photo ? this._pbr('marble_01') : null;
    const deskM = marblePBR
      ? this.mat(0xffffff, { map: marblePBR.map, normalMap: marblePBR.normal, roughnessMap: marblePBR.rough, roughness: 1 })
      : this.mat(0xffffff, { map: this.tex(T.woodTex('#cfd3d8')), roughness: 0.5 });
    const glassM = new THREE.MeshStandardMaterial({ color: 0x9ec7db, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.16, depthWrite: false });
    const carpetM = this.mat(0xffffff, { map: this.tex(T.carpetTex('#27405e')) });
    const redM = new THREE.MeshBasicMaterial({ color: 0xd62a1c, toneMapped: false });
    const blueM = new THREE.MeshBasicMaterial({ color: 0x2f7bff, toneMapped: false });
    this._mats = { wallM, metalM, darkM, deskM, glassM, carpetM, darkWallM, redM, blueM };

    // ---- padló, mennyezet
    const FT = floorPBR ? 3 : 2; // a nagy lapok mérete (m)
    this.plane(-36, 36, -6, FRONT, 0.004, floorM(), FT);
    this.plane(-8, 8, -14, -6, 0.004, floorM(), FT);
    this.plane(-16, 16, -76, -14, 0.004, floorM(), FT);
    if (photo && this.o.reflect) {
      this._mirror(-36, 36, -6, FRONT);
      this._mirror(-16, 16, -76, -14);
    }
    this._buildLights();
    this.plane(-36, 36, -6, FRONT, H1, ceilM, 2, false);
    this.plane(-8, 8, -14, -6, H1, ceilM, 2, false);
    this.plane(-16, 16, -76, -14, H2, ceilM, 2, false);
    this.plane(-6, 13, -76, -47, 0.005, carpetM, 1.5); // váró szőnyeg

    // ---- falak: check-in csarnok
    this.wall(-36, -6, -36, FRONT, H1, wallM); // nyugat
    this.wall(36, -6, 36, FRONT, H1, wallM); // kelet
    for (const [a, b] of [[-36, -6], [-3, -1.5], [1.5, 3], [6, 36]]) this.wall(a, -6, b, -6, H1, wallM); // északi fal a sávok nyílásaival
    this.wall(-8, -6, -8, -14, H1, wallM); // biztonsági zóna oldalfalai
    this.wall(8, -6, 8, -14, H1, wallM);

    this._buildEntrance(wallM, metalM, glassM);
    this._buildForecourt();
    this._buildCheckin(deskM, darkM, metalM, darkWallM, blueM);

    // ---- biztonsági sávok: a kapu tömör, teljes magasságú, amíg nincs ellenőrzés
    const closedM = this.mat(0x2d3640, { roughness: 0.5, metalness: 0.5 });
    [-4.5, 0, 4.5].forEach((c) => {
      const door = this.box(3, 2.5, 0.2, closedM, c, 1.25, -6.25);
      const stripe = this.box(2.6, 0.16, 0.02, redM, c, 1.7, -6.37);
      const lamp = this.box(0.5, 0.5, 0.04, redM, c, 2.15, -6.37);
      const sgn = this.sign(['ZÁRVA', 'CLOSED'], 2.4, 0.7, c, 1.15, -6.38, Math.PI, { tw: 512, th: 150, font: 'bold 60px Helvetica, Arial, sans-serif', bg: '#a8261c' });
      const sgn2 = this.sign(['ZÁRVA'], 2.4, 0.7, c, 1.15, -6.12, 0, { tw: 512, th: 150, font: 'bold 70px Helvetica, Arial, sans-serif', bg: '#a8261c' });
      const col = this.solid(c - 1.5, c + 1.5, -6.5, -6.0);
      this.laneGates.push({ meshes: [door, stripe, lamp, sgn, sgn2], col });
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
    if (arrival) this.openSecurity();

    // ---- csarnok falai
    this.wall(-16, -14, -8, -14, H2, wallM);
    this.wall(8, -14, 16, -14, H2, wallM);
    this.wall(-16, -76, 16, -76, H2, wallM);
    this.wall(-16, -76, -16, -14, H2, wallM);
    // kelet: üvegfal a repülőtérre (ütközik, de átlátszó), a móló nyílásával (z −50 … −40)
    this.solid(15.9, 16.3, -76, PIER.z0);
    this.solid(15.9, 16.3, PIER.z1, -14);
    this.box(0.08, H2, 26, glassM, 16, H2 / 2, (-76 + PIER.z0) / 2);
    this.box(0.08, H2, 26, glassM, 16, H2 / 2, (PIER.z1 - 14) / 2);
    for (let z = -14; z >= -76; z -= 4) if (z > PIER.z1 + 0.5 || z < PIER.z0 - 0.5) this.box(0.3, H2, 0.25, metalM, 16, H2 / 2, z);
    this.box(0.4, 0.5, 26, metalM, 16, 0.25, (-76 + PIER.z0) / 2);
    this.box(0.4, 0.5, 26, metalM, 16, 0.25, (PIER.z1 - 14) / 2);
    this.box(0.5, H2 - 5.2, 10.4, this.mat(0x2a2f36), 16, 5.2 + (H2 - 5.2) / 2, PIER.zc); // a nyílás fölötti áthidaló
    this.sign(['KAPUK  A1 – A8', 'GATES  →'], 8, 1.5, 15.6, 6.4, PIER.zc, -Math.PI / 2, { tw: 960, th: 180, font: 'bold 64px Helvetica, Arial, sans-serif', bg: '#143b6b' });

    this._buildPier(metalM, darkM, glassM);
    if (arrival) this.openGate();
    if (arrival) {
      this._buildPassport(wallM, glassM, redM);
      // poggyászkiadó az útlevél-ellenőrzés után (a saját bőröndöd a szalagon kering, ha leadtál egyet)
      const own = this.o.bag?.checked ? this.o.bag : null;
      this.state.bagRequired = !!own;
      this.claim = new Carousel(this, { cx: 2, cz: -21, own, label: ['POGGYÁSZKIADÓ · BAGGAGE CLAIM', `${this.o.flightNo} ← ${this.o.dest?.city || ''}`], rand: T.rng(77) });
    }

    // ---- mennyezeti lámpapanelek (instancing)
    const panelGeo = new THREE.PlaneGeometry(1.4, 1.4);
    const panelMat = new THREE.MeshBasicMaterial({ color: 0xfff7e6, toneMapped: false });
    const spots = [];
    for (let x = -32; x <= 32; x += 8) for (let z = 26; z >= -2; z -= 7) spots.push([x, H1 - 0.02, z]);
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

    this._buildShops(wallM, metalM);
    this._buildSeating();
    this._buildBoards();

    // ---- díszek: növények, csomagkocsik
    const potM = this.mat(0x5a4a3a);
    const leafM = this.mat(0x2f6b3a, { roughness: 0.9 });
    for (const [x, z] of [[-35, 28], [35, 28], [-35, -4], [35, -4], [-12.5, -20], [-12.5, -66], [-6, 27], [6, 27], [-30, 6], [30, 6]]) {
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.3, 0.7, 14), potM);
      pot.position.set(x, 0.35, z);
      const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(0.75, 1), leafM);
      leaf.position.set(x, 1.3, z);
      scene.add(pot, leaf);
      this.solid(x - 0.45, x + 0.45, z - 0.45, z + 0.45);
    }
    for (const [x, z] of [[-34, 20], [-34, 22], [34, 20], [34, 22]]) this.box(0.9, 0.9, 0.6, this.mat(0x6e7a86, { metalness: 0.5, roughness: 0.4 }), x, 0.45, z, { collide: true });

    // ---- kültér: égbolt, repülőtéri előtér (apron)
    if (this.container) {
      const sky = new THREE.Mesh(new THREE.SphereGeometry(700, 24, 16), new THREE.MeshBasicMaterial({ map: this.tex(T.skyTex()), side: THREE.BackSide, fog: false, toneMapped: false }));
      scene.add(sky);
      this.sky = sky;
    }
    const apronT = this.tex(T.asphaltTex());
    this.plane(16, 520, -420, FRONT, APRON_Y, this.mat(0xffffff, { map: apronT, roughness: 0.95 }), 8);
    this.plane(-400, 16, -420, -76, APRON_Y, this.mat(0xffffff, { map: apronT, roughness: 0.95 }), 8);

    // ---- utastér (a saját kapunál álló gép belseje) és emberek
    const g = this.gate;
    this.cabin = buildCabinInterior({ seed: 9, mySeat: { row: this.o.seatRow || MY_ROW, letter: this.o.seatLetter || 'A' }, airline: this.o.airline });
    this.cabin.group.position.set(g.gx, 0, g.doorZ);
    scene.add(this.cabin.group);
    for (const c of this.cabin.colliders) this.solid(c.x0 + g.gx, c.x1 + g.gx, c.z0 + g.doorZ, c.z1 + g.doorZ);
    const sp = aisleSpot(this.o.seatRow || MY_ROW);
    this.interactables.push({
      id: 'seat', x: g.gx + sp.x, z: g.doorZ + sp.z, r: 1.6,
      prompt: (s) => (arrival || s.seated ? null : s.gateOpen ? `E – Leülés a ${this.o.seat} ülésre` : null),
    });
    this._populate();
  }

  _buildEntrance(wallM, metalM, glassM) {
    const { airport } = this.o;
    const arrival = this.mode === 'arrival';
    const Z = FRONT;
    // déli fal: 12 m széles bejárat (x −6 … 6), felette áthidaló
    this.wall(-36, Z, -6, Z, H1, wallM);
    this.wall(6, Z, 36, Z, H1, wallM);
    this.box(12, H1 - 4, 0.4, wallM, 0, (H1 + 4) / 2, Z);
    for (const x of [-6, 6]) this.box(0.2, 4, 0.45, metalM, x, 2, Z);
    this.box(12.4, 0.2, 0.45, metalM, 0, 4, Z);
    for (const x of [-5.1, 5.1]) this.box(1.7, 3.6, 0.06, glassM, x, 1.85, Z - 0.2);
    this.solid(-6.1, -5.9, Z - 0.3, Z + 0.3);
    this.solid(5.9, 6.1, Z - 0.3, Z + 0.3);
    for (const sx of [-1, 1]) this.box(18, 3.2, 0.1, glassM, sx * 22, 2.6, Z + 0.25); // üvegsáv a homlokzaton (díszítés)
    // kültéri felirat és baldachin
    this.sign([airport.name.toUpperCase(), 'INDULÁS · ÉRKEZÉS  /  DEPARTURES · ARRIVALS'], 16, 1.8, 0, 6.4, Z + 0.22, 0, { tw: 1600, th: 180, font: 'bold 60px Helvetica, Arial, sans-serif', bg: '#0e2a4d' });
    this.box(18, 0.3, 6, this.mat(0xc9cfd6, { roughness: 0.4, metalness: 0.5 }), 0, 4.6, Z + 3);
    for (const x of [-8.5, 8.5]) this.box(0.4, 4.6, 0.4, metalM, x, 2.3, Z + 5.5, { collide: true });
    this.sign([airport.name.toUpperCase()], 14, 1.2, 0, 6.2, Z - 0.3, Math.PI, { tw: 1400, th: 120, font: 'bold 56px Helvetica, Arial, sans-serif', bg: '#0e2a4d' });
    if (arrival) {
      this.sign(['KIJÁRAT', 'EXIT  →'], 4.6, 1.2, 0, 5.2, Z - 2.2, Math.PI, { tw: 768, th: 200, font: 'bold 76px Helvetica, Arial, sans-serif', bg: '#12803a' });
      this.sign(['KIJÁRAT', '← EXIT'], 4.6, 1.2, 0, 5.2, Z - 2.15, 0, { tw: 768, th: 200, font: 'bold 76px Helvetica, Arial, sans-serif', bg: '#12803a' });
      this.interactables.push({ id: 'exit', x: 0, z: Z - 2.2, r: 4.6, prompt: (s) => (s.bagRequired && !s.bagClaimed ? 'E – Kijárat (előbb vedd fel a bőröndöd!)' : 'E – A reptér elhagyása (kijárat)') });
    }
  }

  _buildForecourt() {
    const scene = this.scene;
    const metalM = this._mats.metalM;
    const Z0 = FRONT, Z1 = FRONT + 29, XF = 50;
    const paverT = this.tex(T.paverTex());
    this.plane(-XF, XF, Z0, Z1, 0, this.mat(0xffffff, { map: paverT, roughness: 0.9 }), 4);
    const grassT = this.tex(T.grassTex());
    this.plane(-500, 500, Z0 - 0.1, 500, -0.08, this.mat(0xffffff, { map: grassT, roughness: 1 }), 6);
    const roadT = this.tex(T.asphaltTex());
    this.plane(-500, 500, Z1 + 1, Z1 + 17, -0.04, this.mat(0xffffff, { map: roadT, roughness: 0.95 }), 8);
    for (let x = -80; x < 80; x += 6) this.plane(x, x + 3, Z1 + 8.9, Z1 + 9.1, -0.03, new THREE.MeshBasicMaterial({ color: 0xf2f2f2 }), 1);
    this.box(100, 0.18, 0.4, this.mat(0xb0b4b8), 0, 0.09, Z1 + 0.6);
    this.box(1000, 0.2, 0.4, this.mat(0x9a9ea2), 0, 0.1, Z1 + 17.2);
    // határok: sövény oldalt és az épület két oldalán, korlát elöl
    const hedgeM = this.mat(0x2f5a30, { roughness: 1 });
    for (const sx of [-1, 1]) {
      this.box(1.4, 1.2, Z1 - Z0, hedgeM, sx * (XF + 0.7), 0.6, (Z0 + Z1) / 2, { collide: true });
      this.box(XF - 36, 2.2, 1.4, hedgeM, sx * ((XF + 36) / 2), 1.1, Z0 + 0.3, { collide: true });
    }
    this.solid(-XF - 1.5, XF + 1.5, Z1 + 0.3, Z1 + 1.2);
    for (let x = -48; x <= 48; x += 2) this.box(0.18, 0.9, 0.18, this.mat(0x3b4148), x, 0.45, Z1 + 0.2);
    this.box(96, 0.08, 0.08, metalM, 0, 0.85, Z1 + 0.2);
    // fák (törzs ütközik)
    const trunkM = this.mat(0x5a4330);
    const leafM = this.mat(0x3b7a3f, { roughness: 1 });
    for (const [x, dz] of [[-44, 4], [-44, 17], [44, 4], [44, 17], [-30, 25], [30, 25], [-38, 11], [38, 11], [-20, 25], [20, 25]]) {
      const z = Z0 + dz;
      const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 3, 8), trunkM);
      tr.position.set(x, 1.5, z);
      const lf = new THREE.Mesh(new THREE.IcosahedronGeometry(2.3, 1), leafM);
      lf.position.set(x, 4.4, z);
      lf.scale.y = 0.85;
      scene.add(tr, lf);
      this.solid(x - 0.4, x + 0.4, z - 0.4, z + 0.4);
    }
    const benchM = this.mat(0x7a5a38);
    for (const [x, dz] of [[-14, 9], [14, 9], [-28, 18], [28, 18], [-40, 9], [40, 9]]) {
      const z = Z0 + dz;
      this.box(2.0, 0.08, 0.5, benchM, x, 0.5, z);
      this.box(2.0, 0.5, 0.06, benchM, x, 0.78, z - 0.25);
      this.box(0.08, 0.5, 0.45, metalM, x - 0.9, 0.25, z);
      this.box(0.08, 0.5, 0.45, metalM, x + 0.9, 0.25, z);
      this.solid(x - 1.05, x + 1.05, z - 0.35, z + 0.35);
    }
    const lampM = new THREE.MeshBasicMaterial({ color: 0xfff3cf, toneMapped: false });
    for (const [x, dz] of [[-20, 12], [20, 12], [-36, 20], [36, 20], [0, 26.5], [-44, 26], [44, 26]]) {
      const z = Z0 + dz;
      this.box(0.14, 6, 0.14, this.mat(0x3b4148), x, 3, z, { collide: true });
      const l = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8), lampM);
      l.position.set(x, 6.1, z);
      scene.add(l);
    }
    this.box(5, 0.12, 2, this.mat(0x2c6aa0), -34, 3.1, Z0 + 25.2);
    for (const x of [-36.2, -31.8]) this.box(0.1, 3.1, 0.1, metalM, x, 1.55, Z0 + 25.2);
    this.sign(['BUSZ', 'TAXI'], 1.4, 0.8, -34, 2.5, Z0 + 24.6, 0, { tw: 256, th: 150, font: 'bold 54px Helvetica, Arial, sans-serif', bg: '#2f7bff' });
    this.sign(['ÉRKEZÉS'], 2.6, 0.7, 34, 3.4, Z0 + 25.6, 0, { tw: 512, th: 140, font: 'bold 64px Helvetica, Arial, sans-serif', bg: '#12803a' });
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

  /** Check-in: 8 légitársasági pultsor (3 pult/légitársaság), két sorban, névtáblával. A saját légitársaságod táblája kiemelt. */
  _buildCheckin(deskM, darkM, metalM, darkWallM, blueM) {
    const rows = this.flights.rows;
    const arrival = this.mode === 'arrival';
    this.box(26, 3.2, 0.2, darkWallM, -23, 1.6, -5.7);
    this.box(26, 3.2, 0.2, darkWallM, 23, 1.6, -5.7);
    rows.forEach((fl) => {
      const b = fl.block;
      const row = b < 4 ? 0 : 1;
      const cx = BLOCK_X[b % 4];
      const zr = row === 0 ? -1.5 : 12;
      const color = this.o.airlines[fl.id].primary;
      for (let d = 0; d < DESKS_PER_AIRLINE; d++) {
        const x = cx + (d - 1) * 2.8;
        this.box(2.4, 1.05, 0.9, deskM, x, 0.525, zr, { collide: true });
        this.box(2.4, 0.06, 1.0, this.mat(0x1a1d22), x, 1.08, zr);
        this.box(0.5, 0.35, 0.05, darkM, x - 0.5, 1.32, zr - 0.2);
        this.box(2.4, 0.5, 2.6, this.mat(0x202428), x, 0.25, zr - 1.9, { collide: true }); // szalag
        this.box(2.2, 0.9, 0.04, this.mat(0x9a1c1c), x, 0.5, zr + 0.7); // sorbaállító szalag
        const num = fl.desks[0] + d;
        this.sign([String(num)], 0.9, 0.65, x, 3.6, zr + 0.1, 0, { tw: 128, th: 92, font: 'bold 64px Helvetica, Arial, sans-serif', bg: color });
        this.sign([String(num)], 0.9, 0.65, x, 3.6, zr - 0.1, Math.PI, { tw: 128, th: 92, font: 'bold 64px Helvetica, Arial, sans-serif', bg: color });
      }
      // lógó névtábla (két oldalról olvasható)
      const lines = fl.mine
        ? [fl.airline.toUpperCase(), `Pult ${fl.desks[0]}–${fl.desks[1]}  ·  ${fl.flight} → ${fl.dest}`, '▼  AZ ÖN JÁRATA']
        : [fl.airline.toUpperCase(), `Pult ${fl.desks[0]}–${fl.desks[1]}`];
      const sh = fl.mine ? 1.7 : 1.1;
      const opts = { tw: 1100, th: Math.round((1100 * sh) / 8.6), font: 'bold 54px Helvetica, Arial, sans-serif', bg: color, border: fl.mine ? '#ffffff' : null };
      this.sign(lines, 8.6, sh, cx, 5.6, zr + 0.3, 0, opts);
      this.sign(lines, 8.6, sh, cx, 5.6, zr + 0.2, Math.PI, opts);
      for (const dx of [-3.8, 3.8]) this.box(0.06, 2.2, 0.06, metalM, cx + dx, 7.3, zr + 0.25);
      if (fl.mine) {
        this.box(8.8, 0.12, 0.2, blueM, cx, 4.7, zr + 0.25); // kék fénysáv a tábla alatt
        this.box(8.8, 0.08, 0.5, blueM, cx, 0.02, zr + 1.5); // és a padlón a pultsor előtt
      }
      this.interactables.push({
        id: fl.mine ? 'checkin' : 'checkin_other', airline: fl.airline, desks: fl.desks,
        x: cx, z: zr + 2.2, r: 3.8,
        prompt: (s) => (fl.mine ? (arrival || s.pass ? null : `E – Check-in (${fl.airline}, pult ${fl.desks[0]}–${fl.desks[1]})`) : arrival ? null : `E – ${fl.airline} pultsor (nem a te járatod)`),
      });
    });
    this.sign(['CHECK-IN'], 6, 1.1, -30, 4.1, -5.55, 0, { tw: 768, th: 140, bg: '#143b6b' });
    this.sign(['CHECK-IN'], 6, 1.1, 30, 4.1, -5.55, 0, { tw: 768, th: 140, bg: '#143b6b' });
  }

  _buildPier(metalM, darkM, glassM) {
    const { x0, x1, z0, z1, zc } = PIER;
    const g = this.gate;
    const byGate = {};
    for (const r of this.flights.rows) byGate[r.gate] = r;
    const L = x1 - x0;
    const concrete = this.mat(0x9a9fa5, { roughness: 0.9 });
    this.plane(x0, x1, z0, z1, 0, this.mat(0xffffff, { map: this.tex(T.floorTex()), roughness: 0.35 }), 2);
    this.plane(x0, x1, z0, z1, H3, this.mat(0xeeeeea, { roughness: 0.9 }), 2, false);
    this.box(0.6, H3, 10.4, concrete, x1, H3 / 2, zc, { collide: true }); // a móló vége
    // oldalfalak: tömör sáv + üveg, a saját kapum nyílásával a déli oldalon
    for (const zWall of [z1, z0]) {
      const cuts = zWall === z1 ? [[g.gx - 6.25, g.gx - 3.75]] : [];
      let a = x0;
      const segs = [];
      for (const [c0, c1] of cuts) { segs.push([a, c0]); a = c1; }
      segs.push([a, x1]);
      for (const [s0, s1] of segs) {
        const len = s1 - s0, mx = (s0 + s1) / 2;
        this.box(len, 1.0, 0.3, concrete, mx, 0.5, zWall);
        this.box(len, H3 - 4.4, 0.3, concrete, mx, 4.4 + (H3 - 4.4) / 2, zWall);
        this.box(len, 3.4, 0.08, glassM, mx, 2.7, zWall);
        this.solid(s0, s1, zWall - 0.2, zWall + 0.2);
      }
    }
    for (let x = x0 + 4; x < x1; x += 8) for (const zw of [z0, z1]) this.box(0.25, H3, 0.4, metalM, x, H3 / 2, zw);
    // mennyezeti lámpák
    const lamp = new THREE.MeshBasicMaterial({ color: 0xfff7e6, toneMapped: false });
    const count = Math.floor(L / 8);
    const lights = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.2, 6), lamp, count);
    const d = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      d.position.set(x0 + 4 + i * 8, H3 - 0.02, zc);
      d.rotation.set(Math.PI / 2, 0, Math.PI / 2);
      d.updateMatrix();
      lights.setMatrixAt(i, d.matrix);
    }
    this.scene.add(lights);

    // melyik kapunál milyen gép áll: a szomszédos gépek szárnyvége ne érjen össze (a kapuk 56 m-re vannak egymástól)
    const SPAN = { a320: 35.8, b777: 64.8, a380: 79.8 };
    const spans = {};
    this._gatePlane = {};
    spans[this.flights.myGate] = this.o.aircraft?.wingspanM || 36;
    for (let i = 0; i < 8; i++) {
      if (i === this.flights.myGate) continue;
      const pref = (i < 4 ? TYPES_S : TYPES_N)[i % 4];
      const order = [pref, 'a320', 'b777', 'a380'].filter((v, k, a) => a.indexOf(v) === k);
      const left = i % 4 > 0 ? spans[i - 1] : null;
      const right = i % 4 < 3 ? spans[i + 1] : null;
      const ok = (t) => (left == null || SPAN[t] + left <= 104) && (right == null || SPAN[t] + right <= 104);
      const pick = order.find(ok);
      this._gatePlane[i] = pick || null; // nincs elég hely: üres állóhely
      if (pick) spans[i] = SPAN[pick];
    }
    for (let i = 0; i < 8; i++) this._buildGate(i, byGate[i], i === this.flights.myGate, metalM);

    // a saját kapuhoz vezető út: kék fénysáv a padlón és a hídban
    const gx = g.gx;
    const strip = (xa, xb, za, zb) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(Math.abs(xb - xa) || 0.35, Math.abs(zb - za) || 0.35), this._mats.blueM);
      m.rotation.x = -Math.PI / 2;
      m.position.set((xa + xb) / 2, 0.015, (za + zb) / 2);
      this.scene.add(m);
    };
    strip(x0 + 1, gx - 5, zc, zc);
    strip(gx - 5, gx - 5, zc, g.doorZ);
    strip(gx - 5, gx - 2.2, g.doorZ, g.doorZ);
    void darkM;
  }

  _buildGate(i, row, mine, metalM) {
    const G = gateGeom(i);
    const { gx, south } = G;
    const wallZ = south ? PIER.z1 : PIER.z0;
    const color = row ? this.o.airlines[row.id].primary : '#143b6b';
    const ox = south ? gx - 5 : gx + 5; // a híd belépője a mólón
    const label = GATE_LABELS[i];
    // kapujelző a falon (a mólóból olvasható)
    const lines = mine
      ? [`KAPU ${label}`, `${row.flight} → ${row.dest}`, '▼  AZ ÖN KAPUJA']
      : [`KAPU ${label}`, row ? `${row.flight} → ${row.dest}` : ''];
    const sh = mine ? 2.0 : 1.3;
    this.sign(lines, 5.0, sh, ox, 3.0 + (mine ? 0.3 : 0), south ? wallZ - 0.2 : wallZ + 0.2, south ? Math.PI : 0, { tw: 800, th: Math.round((800 * sh) / 5), font: 'bold 56px Helvetica, Arial, sans-serif', bg: mine ? '#2f7bff' : color, border: mine ? '#ffffff' : null });
    // lógó kapujelző a mólón, mindkét irányból látszik
    for (const ry of [Math.PI / 2, -Math.PI / 2]) {
      this.sign([label, mine ? 'AZ ÖN KAPUJA' : row ? row.airline : ''], 2.6, 1.2, gx - 12, 4.1, PIER.zc, ry, { tw: 520, th: 240, font: 'bold 80px Helvetica, Arial, sans-serif', bg: mine ? '#2f7bff' : '#143b6b' });
    }
    this.box(0.06, 0.9, 0.06, metalM, gx - 12, 4.75, PIER.zc);

    // híd és a gép; az északi oldal a déli tükörképe (a gx körül és a mólótengely körül)
    const mx = (v) => gx + G.sx * (v - gx);
    const mz = (v) => PIER.zc + G.sz * (v - PIER.zc);
    const rect = (xa, xb, za, zb) => ({ x0: Math.min(mx(xa), mx(xb)), x1: Math.max(mx(xa), mx(xb)), z0: Math.min(mz(za), mz(zb)), z1: Math.max(mz(za), mz(zb)) });
    const dz = NOSE_S + 5.7; // a déli kapu ajtajának z-je
    const bridgeM = this.mat(0x8f979f, { roughness: 0.5 });
    const glass2 = new THREE.MeshStandardMaterial({ color: 0x9ec7db, transparent: true, opacity: 0.35, depthWrite: false });
    const floorM = this.mat(0x3a4048);
    const roofM = this.mat(0x7c848c);
    const parts = [rect(gx - 6.4, gx - 3.6, -40, dz + 1.4), rect(gx - 6.4, gx - 1.8, dz - 1.4, dz + 1.4)];
    for (const p of parts) {
      this.box(p.x1 - p.x0, 0.1, p.z1 - p.z0, floorM, (p.x0 + p.x1) / 2, -0.05, (p.z0 + p.z1) / 2);
      this.box(p.x1 - p.x0, 0.1, p.z1 - p.z0, roofM, (p.x0 + p.x1) / 2, 2.55, (p.z0 + p.z1) / 2);
    }
    const walls = [
      rect(gx - 6.55, gx - 6.25, -40, dz + 1.55),
      rect(gx - 3.75, gx - 3.45, -40, dz - 1.25),
      rect(gx - 6.55, gx - 1.8, dz + 1.25, dz + 1.55),
      rect(gx - 3.75, gx - 1.8, dz - 1.55, dz - 1.25),
    ];
    for (const w of walls) {
      const lx = w.x1 - w.x0, lz = w.z1 - w.z0, mxw = (w.x0 + w.x1) / 2, mzw = (w.z0 + w.z1) / 2;
      this.box(lx, 1.1, lz, bridgeM, mxw, 0.55, mzw);
      this.box(lx, 1.3, lz, glass2, mxw, 1.75, mzw);
      this.box(lx, 0.25, lz, bridgeM, mxw, 2.4, mzw);
      if (mine) this.solid(w.x0, w.x1, w.z0, w.z1);
    }
    // gumi-harmonika a gép törzsénél: keret az ajtónyílás körül (a nyílás szabad)
    const rubberM = this.mat(0x2b2f35);
    for (const s of [-1, 1]) this.box(0.5, 2.6, 0.55, rubberM, G.doorX - G.sx * 0.15, 1.2, mz(dz) + s * 1.17);
    this.box(0.5, 0.65, 3.0, rubberM, G.doorX - G.sx * 0.15, 2.25, mz(dz));
    for (const [px, pz] of [[mx(gx - 5), mz(dz + 0.9)], [mx(gx - 5), mz(-40)]]) this.box(0.4, -APRON_Y - 0.1, 0.4, metalM, px, (APRON_Y - 0.1) / 2, pz);

    if (mine) {
      // zárt kapuajtó a mólón (tömör), kinyitás után eltűnik
      const doorM = this.mat(0x3a4a5c, { roughness: 0.5, metalness: 0.4 });
      const door = this.box(2.5, 2.9, 0.3, doorM, gx - 5, 1.45, PIER.z1);
      const lamp = this.box(1.4, 0.06, 0.4, this._mats.redM, gx - 5, 2.6, PIER.z1 - 0.2);
      const sg = this.sign(['ZÁRVA'], 1.8, 0.6, gx - 5, 1.7, PIER.z1 - 0.17, Math.PI, { tw: 384, th: 128, font: 'bold 64px Helvetica, Arial, sans-serif', bg: '#a8261c' });
      const col = this.solid(gx - 6.25, gx - 3.75, PIER.z1 - 0.3, PIER.z1 + 0.3);
      this.gateDoor = { meshes: [door, lamp, sg], col };
      this.gateOpenSign = this.sign(['BESZÁLLÁS', `KAPU ${label}`], 2.4, 0.8, gx - 5, 3.9, PIER.z1 - 0.2, Math.PI, { tw: 480, th: 160, font: 'bold 64px Helvetica, Arial, sans-serif', bg: '#12803a' });
      this.gateOpenSign.visible = false;
      this.interactables.push({
        id: 'gate', x: gx - 5, z: PIER.z1 - 1.9, r: 3.6,
        prompt: (s) => (this.mode === 'arrival' || s.gateOpen ? null : !s.pass ? 'E – Beszállás (előbb check-in kell)' : !s.security ? 'E – Beszállás (előbb biztonsági ellenőrzés kell)' : 'E – Beszállókártya leolvasása (kapu nyitása)'),
      });
    } else {
      this.box(2.5, 2.9, 0.15, this.mat(0x44525f, { roughness: 0.6 }), ox, 1.45, wallZ + (south ? -0.05 : 0.05)); // zárt ajtó (díszlet)
      const al = row ? this.o.airlines[row.id] : null;
      const ptype = this._gatePlane?.[i];
      if (ptype) {
        const plane = makeStaticPlane(ptype, al?.tail || color, al?.body);
        plane.position.set(gx, APRON_Y - plane.userData.minY, G.nose);
        if (!south) plane.rotation.y = Math.PI;
        this.scene.add(plane);
      }
    }
  }

  _buildPassport(wallM, glassM, redM) {
    // útlevél-ellenőrzés a csarnokban (z = −32): a mólóról érkezők a déli (szárazföldi) oldalra csak itt juthatnak át
    const Z = -32;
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
      this.box(1.1, 1.15, 0.9, this.mat(0x30363e), c + 1.5, 0.575, Z + 0.9, { collide: true });
      this.box(1.1, 1.0, 0.04, glassM, c + 1.5, 1.7, Z + 0.45);
    }
    this.interactables.push({ id: 'passport', x: 0, z: Z - 1.7, r: 4.6, prompt: (s) => (s.passport ? null : 'E – Útlevél felmutatása') });
    for (const c of [-6, 6]) for (const dx of [-1.1, 1.1]) this.box(0.04, 0.9, 7, this.mat(0x9a1c1c), c + dx, 0.5, Z - 4.5);
  }

  _buildShops(wallM, metalM) {
    const scene = this.scene;
    const shops = [
      { z0: -18, z1: -30, name: 'AERO DUTY FREE', color: '#7a1f4d', floor: '#5a2a44' },
      { z0: -34, z1: -46, name: 'KÁVÉHÁZ 12°', color: '#5b3a1e', floor: '#6a4a2a', cafe: true },
      { z0: -50, z1: -62, name: 'KÖNYV & UTAZÁS', color: '#1f5a4d', floor: '#244a43' },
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
      for (let k = 0; k < 90; k++) items.push([-15.25, 0.3 + (k % 5) * 0.45, s.z1 + 1.1 + ((k * 0.37) % (len - 2.2)), palette[k % palette.length]]);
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
    const { airport } = this.o;
    const rows = this.flights.rows.slice().sort((a, b) => a.time.localeCompare(b.time)).map((r) => ({
      mine: r.mine, time: r.time, airline: r.airline, dest: r.dest.toUpperCase(), flight: r.flight, desk: `${r.desks[0]}–${r.desks[1]}`, gate: r.gateLabel, status: r.status,
    }));
    const t = this.tex(T.boardTex({ title: `INDULÁS · DEPARTURES · ${airport.iata}`, rows }));
    const bm = new THREE.MeshBasicMaterial({ map: t, toneMapped: false });
    const place = (x, y, z, rotY, w = 9, h = 4.45) => {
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
    // a belépő (aki −z felé halad) a +z felé néző táblákat látja
    place(-17, 5.6, 21, 0);
    place(17, 5.6, 21, 0);
    place(0, 5.2, -13.6, 0, 7, 3.45);
    place(0, 6.0, -44, 0, 7, 3.45);
    place(0, 6.0, -44.2, Math.PI, 7, 3.45);
    place(-7, 5.8, -62, 0, 7, 3.45);
  }

  // ------------------------------------------------------------ emberek
  _populate() {
    const arrival = this.mode === 'arrival';
    const crowd = new Crowd(this.scene, { capacity: 520, bags: 300, seed: arrival ? 41 : 23, isFree: (x, z) => this._free(x, z, 0.42) });
    this.crowd = crowd;
    const R = crowd.R;
    const solid = (p) => {
      if (p) this.solid(p.x - 0.24, p.x + 0.24, p.z - 0.24, p.z + 0.24);
      return p;
    };
    const stand = (x, z, yaw, o = {}) => solid(crowd.addPerson({ x, z, yaw, ...o }));
    const bag = (x, z, yaw) => crowd.addBag(x, z, yaw);
    const staffOf = (color) => (x, z, yaw) => stand(x, z, yaw, { role: 'staff', shirt: color, pants: 0x1f2a3a });
    const walkers = (zone, n, bagShare = 0.4) => {
      for (let i = 0; i < n; i++) crowd.addWalker(zone, { bag: R() < bagShare });
    };

    // check-in: dolgozók a pultok mögött (a légitársaság színében), sorban álló utasok
    for (const fl of this.flights.rows) {
      const b = fl.block;
      const row = b < 4 ? 0 : 1;
      const cx = BLOCK_X[b % 4];
      const zr = row === 0 ? -1.5 : 12;
      const color = new THREE.Color(this.o.airlines[fl.id].primary).getHex();
      for (let d = 0; d < DESKS_PER_AIRLINE; d++) {
        const x = cx + (d - 1) * 2.8;
        if (!(fl.mine && d === 1 && this.container)) staffOf(color)(x + 0.4, zr - 0.95, Math.PI); // a saját pultnál a középső dolgozó Rocketbox figura
      }
    }
    // csarnok: járkálók és beszélgető csoportok
    walkers({ x0: -33, x1: 33, z0: 21, z1: 28.5 }, arrival ? 28 : 22);
    walkers({ x0: -10, x1: 10, z0: 4, z1: 9 }, 5);
    for (const [cx, cz] of [[-4, 22], [6, 18], [-13, 6], [25, 5], [-22, 24]]) {
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        stand(cx + Math.cos(a) * 0.55, cz + Math.sin(a) * 0.55, Math.atan2(-Math.cos(a), -Math.sin(a)) + Math.PI / 2);
      }
    }
    // a biztonsági és a check-in sorokat a Flow tölti fel (önálló, haladó sorok)
    for (const c of [-4.5, 0, 4.5]) staffOf(0x2b3a52)(c + 2.7, -9, -Math.PI / 2);
    // előtér
    walkers({ x0: -46, x1: 46, z0: FRONT + 3, z1: FRONT + 26 }, arrival ? 26 : 24);
    for (let i = 0; i < 6; i++) stand(-34 + i * 0.7 + (R() - 0.5) * 0.3, FRONT + 25.2 + (R() - 0.5) * 0.4, Math.PI * 0.5 * R());
    // csarnok
    walkers({ x0: -8.5, x1: 14, z0: -16, z1: arrival ? -30 : -47 }, 18);
    walkers({ x0: -2, x1: 14, z0: arrival ? -36 : -50, z1: -74 }, arrival ? 14 : 10);
    for (const s of this.shops) {
      staffOf(0x6b3b2a)(-11.2, s.zc, -Math.PI / 2);
      walkers({ x0: -15, x1: -10.9, z0: s.z1 - 1.2, z1: s.z0 + 1.2 }, 3, 0.3);
    }
    this.takenSeats = [];
    this.seatSpots.forEach((sp, i) => {
      if (R() > 0.5) return;
      this.takenSeats.push(i);
      stand(sp.x, sp.z, sp.yaw, { seated: true, y: -0.38 });
    });
    // móló: járkálók, kapunként dolgozók és várakozók (a saját kapunál sor áll)
    walkers({ x0: 22, x1: PIER.x1 - 6, z0: PIER.zc - 2, z1: PIER.zc + 2 }, arrival ? 20 : 16);
    for (const fl of this.flights.rows) {
      const G = gateGeom(fl.gate);
      const ox = G.south ? G.gx - 5 : G.gx + 5;
      const wz = G.south ? PIER.z1 - 1.0 : PIER.z0 + 1.0;
      const color = new THREE.Color(this.o.airlines[fl.id].primary).getHex();
      staffOf(color)(ox + (G.south ? 2.0 : -2.0), wz, G.south ? Math.PI : 0);
      staffOf(color)(ox + (G.south ? 2.9 : -2.9), wz, G.south ? Math.PI : 0);
    }
    if (this.claim) {
      // a poggyászkiadónál várakozó utasok: a szalag körül állnak, nézik a bőröndöket, némelyiknek már van is
      const C = this.claim;
      const n = 12;
      for (let i = 0; i < n; i++) {
        const p = C.pathAt((i + 0.5 + (R() - 0.5) * 0.5) * (C.P / n));
        const ox = p.tz, oz = -p.tx; // kifelé mutató irány
        const d = 1.25 + R() * 0.35;
        const x = p.x + ox * d, z = p.z + oz * d;
        if (!this._free(x, z, 0.3)) continue;
        stand(x, z, Math.atan2(-ox, -oz) + Math.PI / 2);
        if (R() < 0.6) bag(x + ox * 0.45 - oz * 0.35, z + oz * 0.45 + ox * 0.35, R() * 6);
      }
    }
    if (arrival) {
      // útlevél-ellenőrzés: ellenőrök a fülkékben, hosszú sor a két szélső sávban
      for (const c of [-6, 0, 6]) staffOf(0x2b3a52)(c + 1.5, -31.1, Math.PI);
    }
    // önállóan viselkedő utasok: sorok, várakozás, beszállás, folyamatos utánpótlás
    this.flow = new Flow(this, crowd, { gateGeom, PIER, FRONT, BLOCK_X, DESKS: DESKS_PER_AIRLINE });
    this.flow.makePool(130);
    crowd.finalize();
    this.flow.prefill();
  }

  /** Próbarész: Rocketbox figurák a check-in csarnokban (a saját pultnál álló dolgozó, egy sétáló, egy ülő utas). */
  async _loadRocketbox() {
    try {
      const rb = await loadRocketbox();
      if (this.disposed) return;
      const fl = this.flights.my;
      const cx = BLOCK_X[fl.block % 4];
      const zr = fl.block < 4 ? -1.5 : 12;
      this._rb = { items: [], rb };
      if ((this.o.figures ?? 28) > 0 && this.crowd) this._rbCrowd = new RBCrowd(this.scene, rb, this.crowd, this.o.figures ?? 28);
      // 1) dolgozó a saját pult mögött, a Rocketbox álldogáló animációjával
      const staff = spawnRB(rb, 'f01', 'idle', { time: 2.5 });
      staff.holder.position.set(cx + 0.4, 0, zr - 0.95);
      staff.holder.rotation.y = Math.PI; // az ügyfelek felé (+z)
      this.scene.add(staff.holder);
      this._rb.items.push(staff);
      // 2) sétáló férfi a csarnokban, oda-vissza
      const walker = spawnRB(rb, 'm01', 'walk', { speed: 0.9 / WALK_SPEED });
      walker.path = { x0: -9, x1: 9, z: 19.6, dir: 1, x: -9 };
      walker.holder.position.set(-9, 0, 19.6);
      walker.holder.rotation.y = -Math.PI / 2;
      this.scene.add(walker.holder);
      this._rb.items.push(walker);
      // 3) ülő férfi a padon a nyugati fal mellett
      const sit = spawnRB(rb, 'm02', 'sit', { time: 1 });
      sit.holder.position.set(-34.0, 0, 9);
      sit.holder.rotation.y = -Math.PI / 2; // +x felé néz, a terem felé
      this.scene.add(sit.holder);
      this._rb.items.push(sit);
      this.box(0.55, 0.06, 1.7, this.mat(0x7a5a38), -34.35, 0.45, 9);
      this.box(0.08, 0.5, 1.7, this.mat(0x7a5a38), -34.75, 0.72, 9);
      for (const dz of [-0.7, 0.7]) this.box(0.06, 0.45, 0.06, this._mats.metalM, -34.3, 0.225, 9 + dz);
      this.solid(-35.1, -33.5, 8.1, 9.9);
    } catch (e) {
      console.warn('A Rocketbox figurák betöltése nem sikerült (a terminál így is használható):', e?.message || e);
    }
  }

  _updateRB(dt) {
    if (!this._rb) return;
    for (const it of this._rb.items) {
      const p = it.path;
      if (p) {
        const near = Math.hypot(this.avoid.x - it.holder.position.x, this.avoid.z - it.holder.position.z) < 1.1;
        it.action.paused = near; // a játékos előtt megáll
        if (!near) {
          p.x += p.dir * 0.9 * dt;
          if (p.x > p.x1) { p.x = p.x1; p.dir = -1; }
          if (p.x < p.x0) { p.x = p.x0; p.dir = 1; }
          it.holder.position.x = p.x;
          const want = p.dir > 0 ? -Math.PI / 2 : Math.PI / 2;
          let d = want - it.holder.rotation.y;
          d = Math.atan2(Math.sin(d), Math.cos(d));
          it.holder.rotation.y += d * Math.min(1, dt * 6);
        }
      }
      it.mixer.update(dt);
    }
  }

  async _loadApronAircraft() {
    try {
      const cfg = this.o.aircraft;
      const loader = new GLTFLoader();
      let gltf;
      try {
        const r = await fetch(BASE() + cfg.model);
        if (!r.ok) throw new Error(String(r.status));
        let buf = await r.arrayBuffer();
        if (cfg.liveryType && this.o.airline) buf = await paintGlb(buf, cfg.liveryType, this.o.airline); // ugyanaz a festés, mint a levegőben
        gltf = await loader.parseAsync(buf, '');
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
      // az orr −z felé: Z-előre modellnél π, X-előre modellnél π/2 forgatás kell
      holder.rotation.y = (cfg.forwardAxis === 'X' ? Math.PI / 2 : Math.PI) + THREE.MathUtils.degToRad(cfg.headingOffsetDeg || 0);
      this.scene.add(holder);
      const b = new THREE.Box3().setFromObject(holder);
      const c = b.getCenter(new THREE.Vector3());
      const g = this.gate;
      holder.position.set(g.gx - c.x, APRON_Y - b.min.y, g.doorZ + (cfg.lengthM / 2 - 5.7) - c.z);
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

  openGate() {
    this.state.gateOpen = true;
    this.gateDoor.col.active = false;
    for (const m of this.gateDoor.meshes) m.visible = false;
    this.gateOpenSign.visible = true;
  }

  /** Check-in: a leadott bőrönd elindul a pult szalagján. */
  dropBag(info) {
    const fl = this.flights.my;
    const cx = BLOCK_X[fl.block % 4];
    const zr = fl.block < 4 ? -1.5 : 12;
    this._drops ||= new BagDrops(this.scene);
    // a pultsor a +z felől megközelíthető, a szalag a pult mögött (−z) fut
    this._drops.add(info, cx, zr + 0.1, zr - 3.0, zr - 0.7);
  }

  /** Poggyászkiadó: felvételi kísérlet. Igaz, ha a sajátod volt. */
  takeBag(mesh) {
    const own = this.claim?.take(mesh);
    if (own) this.state.bagClaimed = true;
    return !!own;
  }

  /** Ugráskor: a bőrönd már a nálad van. */
  claimBagNow() {
    this.state.bagClaimed = true;
    this.claim?.removeOwn();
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
    this.flow?.update(dt, this.avoid);
    this.claim?.update(dt, px, pz);
    this._drops?.update(dt);
    this._updateRB(dt);
    this._rbCrowd?.update(dt, this.avoid);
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
    for (const r of this._mirrors || []) r.getRenderTarget().dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
