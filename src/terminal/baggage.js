// Poggyász: a check-in pultnál leadott bőrönd a szalagon, és a poggyászkiadó forgó szalagja érkezéskor.
import * as THREE from 'three';
import * as T from './textures.js';

export const BAG_COLORS = [
  { name: 'piros', hex: 0xc0392b },
  { name: 'kék', hex: 0x2e6fd1 },
  { name: 'zöld', hex: 0x2e9a57 },
  { name: 'narancssárga', hex: 0xe67e22 },
  { name: 'lila', hex: 0x8e44ad },
  { name: 'sárga', hex: 0xf1c40f },
  { name: 'fekete', hex: 0x2a2d33 },
  { name: 'ezüst', hex: 0xb8bec6 },
];

/** A játékos bőröndjének adatai (az első 6, élénk szín közül). */
export function newBagInfo(rand = Math.random) {
  const c = BAG_COLORS[Math.floor(rand() * 6)];
  return { color: c.name, hex: c.hex, tag: String(1000 + Math.floor(rand() * 9000)) };
}

/** Egy bőrönd 3D-modellje, címkével. */
export function makeBagMesh(info, scale = 1) {
  const g = new THREE.Group();
  const bodyM = new THREE.MeshStandardMaterial({ color: info.hex, roughness: 0.55, metalness: 0.05 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1b1d21, roughness: 0.7 });
  const w = 0.5 * scale, h = 0.34 * scale, d = 0.24 * scale;
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), bodyM);
  body.position.y = h / 2 + 0.04;
  g.add(body);
  const band = new THREE.Mesh(new THREE.BoxGeometry(w + 0.01, 0.025, d + 0.01), dark);
  band.position.y = h / 2 + 0.04;
  g.add(band);
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.025, 0.03), dark);
  handle.position.set(0, h + 0.06, 0);
  g.add(handle);
  for (const sx of [-1, 1]) {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.03, 8), dark);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(sx * (w / 2 - 0.05), 0.025, d / 2 - 0.03);
    g.add(wheel);
  }
  // címke a fogantyúnál (a számot közelről el lehet olvasni)
  const tex = T.canvasTex(128, 64, (c, W, H) => {
    c.fillStyle = '#f4f1e6';
    c.fillRect(0, 0, W, H);
    c.fillStyle = '#c0392b';
    c.fillRect(0, 0, W, 12);
    c.fillStyle = '#111';
    c.font = 'bold 36px Helvetica, Arial, sans-serif';
    c.textAlign = 'center';
    c.fillText(info.tag, W / 2, 50);
  }, { repeat: false });
  const tag = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.05), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
  tag.position.set(0.14, h - 0.04, d / 2 + 0.012);
  g.add(tag);
  g.userData.info = info;
  g.userData.h = h + 0.04;
  return g;
}

// ---------------------------------------------------------------- check-in: a leadott bőrönd a szalagon
export class BagDrops {
  constructor(scene) {
    this.scene = scene;
    this.items = [];
  }

  /** A bőrönd a (x, z0) pontból −z irányban a (x, z1) pontig megy a pult szalagján, majd eltűnik a nyíláson át. */
  add(info, x, z0, z1, zEdge) {
    const m = makeBagMesh(info);
    m.rotation.y = Math.PI / 2;
    m.position.set(x, 1.1, z0); // a pult tetejéről indul
    this.scene.add(m);
    this.items.push({ m, z1, zEdge, v: 0.55 });
  }

  update(dt) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.m.position.z -= it.v * dt;
      if (it.m.position.z > it.zEdge) it.m.position.y = 1.1;
      else if (it.m.position.y > 0.5 && it.m.position.z > it.z1) it.m.position.y = Math.max(0.5, it.m.position.y - dt * 2.2); // a szalagra csúszik
      if (it.m.position.z <= it.z1) {
        it.m.position.z = it.z1;
        it.m.position.y -= dt * 0.8; // a gumilemezes nyíláson lecsúszik
        if (it.m.position.y < 0.05) {
          this.scene.remove(it.m);
          it.m.traverse((o) => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose(); });
          this.items.splice(i, 1);
        }
      }
    }
  }
}

// ---------------------------------------------------------------- érkezés: poggyászkiadó forgó szalaggal
export class Carousel {
  /**
   * @param {object} t a Terminal (scene, mat, solid, tex, sign, interactables)
   * @param {{cx:number, cz:number, own:object|null, label:string[], rand:()=>number}} o
   */
  constructor(t, { cx, cz, own, label, rand = Math.random }) {
    this.t = t;
    this.cx = cx;
    this.cz = cz;
    this.Ls = 6;
    this.r = 1.3;
    this.P = 2 * this.Ls + 2 * Math.PI * this.r;
    this.speed = 0.42;
    this.phase = 0;
    this.own = own;
    this.group = new THREE.Group();
    t.scene.add(this.group);
    this._build(label);
    this._bags(rand);
    this.it = {
      id: 'bag', x: 1e6, z: 1e6, r: 1.7, bag: null,
      prompt: (s) => (this.it.bag && !s.bagClaimed ? `E – bőrönd felvétele: ${this.it.bag.userData.info.color}, címke ${this.it.bag.userData.info.tag}` : null),
    };
    t.interactables.push(this.it);
  }

  _stadium(half) {
    const { Ls } = this;
    const p = new THREE.Path();
    p.moveTo(-Ls / 2, -half);
    p.lineTo(Ls / 2, -half);
    p.absarc(Ls / 2, 0, half, -Math.PI / 2, Math.PI / 2, false);
    p.lineTo(-Ls / 2, half);
    p.absarc(-Ls / 2, 0, half, Math.PI / 2, (3 * Math.PI) / 2, false);
    return p;
  }

  _build(label) {
    const t = this.t;
    const { cx, cz, r, Ls } = this;
    const steel = t.mat(0x5a626b, { roughness: 0.4, metalness: 0.6 });
    // keret: lapos gyűrű (a kívül-belül megadott stadion-körvonal között)
    const shape = new THREE.Shape(this._stadium(r + 0.62).getPoints(24));
    shape.holes.push(new THREE.Path(this._stadium(r - 0.62).getPoints(24)));
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.5, bevelEnabled: false, curveSegments: 12 });
    geo.rotateX(-Math.PI / 2);
    const ring = new THREE.Mesh(geo, steel);
    ring.position.set(cx, 0, cz);
    this.group.add(ring);
    // a közepén a gépház
    const core = new THREE.Mesh(new THREE.BoxGeometry(Ls + 0.4, 1.4, 1.0), t.mat(0x2b3138, { roughness: 0.6 }));
    core.position.set(cx, 0.7, cz);
    this.group.add(core);
    for (const sx of [-1, 1]) {
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 1.4, 20), t.mat(0x2b3138, { roughness: 0.6 }));
      cap.position.set(cx + (sx * Ls) / 2, 0.7, cz);
      this.group.add(cap);
    }
    // a mozgó lemezek (lécek): kétszínű, hogy látsszon a forgás
    this.N = Math.round(this.P / 0.3);
    const slatGeo = new THREE.BoxGeometry(0.17, 0.03, 1.1);
    this.slats = new THREE.InstancedMesh(slatGeo, t.mat(0xffffff, { roughness: 0.8 }), this.N);
    const c = new THREE.Color();
    for (let i = 0; i < this.N; i++) this.slats.setColorAt(i, c.setHex(i % 2 ? 0x1a1c20 : 0x2a2d33));
    this.group.add(this.slats);
    this._slatM = new THREE.Object3D();
    // függő tábla és a járatszám
    const lines = label;
    for (const [rot, dz] of [[0, 0.12], [Math.PI, -0.12]]) {
      t.sign(lines, 5.2, 1.15, cx, 4.3, cz + dz, rot, { tw: 900, th: 200, font: 'bold 70px Helvetica, Arial, sans-serif', bg: '#143b6b' });
    }
    for (const dx of [-2.4, 2.4]) t.box(0.07, 2.7, 0.07, steel, cx + dx, 3.0, cz);
    t.solid(cx - Ls / 2 - r - 0.65, cx + Ls / 2 + r + 0.65, cz - r - 0.65, cz + r + 0.65);
  }

  pathAt(s) {
    const { Ls, r, cx, cz } = this;
    s = ((s % this.P) + this.P) % this.P;
    const arc = Math.PI * r;
    if (s < Ls) return { x: cx - Ls / 2 + s, z: cz - r, tx: 1, tz: 0 };
    s -= Ls;
    if (s < arc) {
      const a = -Math.PI / 2 + s / r;
      return { x: cx + Ls / 2 + r * Math.cos(a), z: cz + r * Math.sin(a), tx: -Math.sin(a), tz: Math.cos(a) };
    }
    s -= arc;
    if (s < Ls) return { x: cx + Ls / 2 - s, z: cz + r, tx: -1, tz: 0 };
    s -= Ls;
    const a = Math.PI / 2 + s / r;
    return { x: cx - Ls / 2 + r * Math.cos(a), z: cz + r * Math.sin(a), tx: -Math.sin(a), tz: Math.cos(a) };
  }

  _bags(rand) {
    const infos = [];
    const used = new Set(this.own ? [this.own.tag] : []);
    const tag = () => { let v; do { v = String(1000 + Math.floor(rand() * 9000)); } while (used.has(v)); used.add(v); return v; };
    const color = () => BAG_COLORS[Math.floor(rand() * BAG_COLORS.length)];
    const N = 15;
    if (this.own) infos.push(this.own);
    if (this.own) for (let k = 0; k < 2; k++) infos.push({ color: this.own.color, hex: this.own.hex, tag: tag() }); // hasonló színű bőröndök is vannak
    while (infos.length < N) {
      const c = color();
      if (this.own && c.name === this.own.color) continue;
      infos.push({ color: c.name, hex: c.hex, tag: tag() });
    }
    // véletlen sorrend (a sajátod sem mindig az első)
    for (let i = infos.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [infos[i], infos[j]] = [infos[j], infos[i]]; }
    this.bags = infos.map((info, i) => {
      const m = makeBagMesh(info, 0.85 + rand() * 0.4);
      this.group.add(m);
      return { m, s: (i / infos.length) * this.P + (rand() - 0.5) * 0.4, own: !!(this.own && info.tag === this.own.tag) };
    });
  }

  /** Képkockánként: a szalag és a bőröndök mozgatása, a legközelebbi bőrönd megjelölése a felvételhez. */
  update(dt, px, pz) {
    this.phase += this.speed * dt;
    const d = this._slatM;
    for (let i = 0; i < this.N; i++) {
      const p = this.pathAt(this.phase + (i / this.N) * this.P);
      d.position.set(p.x, 0.515, p.z);
      d.rotation.set(0, Math.atan2(-p.tz, p.tx), 0);
      d.updateMatrix();
      this.slats.setMatrixAt(i, d.matrix);
    }
    this.slats.instanceMatrix.needsUpdate = true;
    let best = null, bd = 1.7;
    for (const b of this.bags) {
      if (b.gone) continue;
      const p = this.pathAt(this.phase + b.s);
      b.m.position.set(p.x, 0.53, p.z);
      b.m.rotation.y = Math.atan2(-p.tz, p.tx);
      const dd = Math.hypot(px - p.x, pz - p.z);
      if (dd < bd) { bd = dd; best = b; b.px = p.x; b.pz = p.z; }
    }
    if (best) { this.it.bag = best.m; this.it.x = best.px; this.it.z = best.pz; this.it._b = best; } else { this.it.bag = null; this.it.x = 1e6; this.it.z = 1e6; }
  }

  /** Felvételi kísérlet: igaz, ha a saját bőröndöd volt (ekkor eltűnik a szalagról). */
  take(bagMesh) {
    const b = this.bags.find((q) => q.m === bagMesh);
    if (!b || b.gone) return false;
    if (!b.own) return false;
    b.gone = true;
    b.m.visible = false;
    return true;
  }

  /** A saját bőrönd levétele a szalagról (ugráskor). */
  removeOwn() {
    for (const b of this.bags) if (b.own) { b.gone = true; b.m.visible = false; }
  }
}
