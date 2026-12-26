// Emberek (utasok, személyzet): példányosított, egyszerű alakok. Hat rész (törzs, fej, két láb, két kar),
// mindegyik egyetlen InstancedMesh, így az egész tömeg 6 rajzolási hívás. A sétálók mozognak és lépnek,
// az állók, ülők és a sorban állók helyben maradnak. Gurulós bőröndök is vannak.
import * as THREE from 'three';
import { rng } from './textures.js';

const SHIRTS = [0xc0392b, 0x2e86c1, 0xf1c40f, 0x27ae60, 0x8e44ad, 0xecf0f1, 0xe67e22, 0x16a085, 0x34495e, 0x95a5a6, 0xd35400, 0x1abc9c, 0xffffff, 0x2c3e50, 0xe91e63, 0x795548, 0x5d6d7e, 0xa93226];
const PANTS = [0x1f2a3a, 0x2b2b2b, 0x3d4a5c, 0x6b5b45, 0x50565e, 0x1a1a1a, 0x394a6b, 0x7a6a50];
const SKIN = [0xf1c8a5, 0xe0ac82, 0xc68863, 0x8d5a3b, 0x5e3a26, 0xffdbb4];
const BAGS = [0x1f1f24, 0x2e4a6b, 0x7a1f2b, 0x3a3a3a, 0x556b2f, 0x8a5a2b, 0x6c3483];

const AXY = new THREE.Vector3(0, 1, 0);
const AX = new THREE.Vector3(1, 0, 0);
const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _qx = new THREE.Quaternion();

export class Crowd {
  /**
   * @param {THREE.Scene} scene
   * @param {{capacity:number, bags:number, isFree:(x:number,z:number)=>boolean, seed:number}} o
   */
  constructor(scene, { capacity = 200, bags = 80, isFree = () => true, seed = 1 } = {}) {
    this.R = rng(seed);
    this.isFree = isFree;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.n = 0;
    this.nb = 0;
    this.walkers = [];
    this.all = []; // minden ember (a Rocketbox-csere ebből választ a játékos közelében)
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
    const torsoG = new THREE.CapsuleGeometry(0.17, 0.42, 1, 6);
    torsoG.scale(1.15, 1, 0.75);
    const headG = new THREE.SphereGeometry(0.105, 6, 4);
    const legG = new THREE.CapsuleGeometry(0.075, 0.7, 1, 5);
    legG.translate(0, -0.43, 0);
    const armG = new THREE.CapsuleGeometry(0.055, 0.45, 1, 5);
    armG.translate(0, -0.3, 0);
    const mk = (geo, cap) => {
      const m = new THREE.InstancedMesh(geo, mat, cap);
      m.frustumCulled = false;
      m.count = 0;
      this.group.add(m);
      return m;
    };
    this.parts = { torso: mk(torsoG, capacity), head: mk(headG, capacity), legL: mk(legG, capacity), legR: mk(legG, capacity), armL: mk(armG, capacity), armR: mk(armG, capacity) };
    const bagG = new THREE.BoxGeometry(0.4, 0.62, 0.24);
    bagG.translate(0, 0.31, 0);
    this.bagMesh = mk(bagG, bags);
    this.capacity = capacity;
    this.bagCap = bags;
  }

  pick(a) {
    return a[Math.floor(this.R() * a.length)];
  }

  /** Egy ember felvétele. Visszaadja az állapotát. */
  addPerson({ x, z, yaw = 0, y = 0, seated = false, scale, shirt, pants, role } = {}) {
    if (this.n >= this.capacity) return null;
    const i = this.n++;
    const s = scale ?? 0.92 + this.R() * 0.16;
    const p = { i, x, y, z, yaw, scale: s, seated, legAng: 0, armAng: 0, phase: this.R() * 6.28 };
    const c = new THREE.Color();
    const shirtC = shirt ?? (role === 'staff' ? 0xf39c12 : this.pick(SHIRTS));
    const pantsC = pants ?? (role === 'staff' ? 0x1f2a3a : this.pick(PANTS));
    this.parts.torso.setColorAt(i, c.setHex(shirtC));
    this.parts.armL.setColorAt(i, c.setHex(shirtC));
    this.parts.armR.setColorAt(i, c.setHex(shirtC));
    this.parts.legL.setColorAt(i, c.setHex(pantsC));
    this.parts.legR.setColorAt(i, c.setHex(pantsC));
    this.parts.head.setColorAt(i, c.setHex(this.pick(SKIN)));
    if (seated) {
      p.legAng = Math.PI / 2;
      p.armAng = 0.9;
    }
    this.all.push(p);
    this.draw(p);
    return p;
  }

  addBag(x, z, yaw = 0, y = 0) {
    if (this.nb >= this.bagCap) return -1;
    const i = this.nb++;
    this.bagMesh.setColorAt(i, new THREE.Color(this.pick(BAGS)));
    this._putBag(i, x, y, z, yaw);
    return i;
  }

  _putBag(i, x, y, z, yaw) {
    _p.set(x, y, z);
    _q.setFromAxisAngle(AXY, yaw);
    _s.set(1, 1, 1);
    _m.compose(_p, _q, _s);
    this.bagMesh.setMatrixAt(i, _m);
  }

  draw(p) {
    const s = p.hidden ? 1e-4 : p.scale, c = Math.cos(p.yaw), sn = Math.sin(p.yaw);
    _q.setFromAxisAngle(AXY, p.yaw);
    const put = (mesh, lx, ly, lz, rx) => {
      _p.set(p.x + (lx * c + lz * sn) * s, p.y + ly * s, p.z + (-lx * sn + lz * c) * s);
      _qx.setFromAxisAngle(AX, rx);
      _q2.copy(_q).multiply(_qx);
      _s.set(s, s, s);
      _m.compose(_p, _q2, _s);
      mesh.setMatrixAt(p.i, _m);
    };
    const P = this.parts;
    put(P.torso, 0, 1.12, 0, 0);
    put(P.head, 0, 1.64, 0, 0);
    put(P.legL, -0.1, 0.88, 0, p.legAng);
    put(P.legR, 0.1, 0.88, 0, -p.legAng);
    put(P.armL, -0.25, 1.42, 0, -p.armAng);
    put(P.armR, 0.25, 1.42, 0, p.armAng);
  }

  /** Sétáló ember egy téglalap alakú területen belül, véletlen célok között. */
  addWalker(zone, { bag = false, speed } = {}) {
    let x, z, ok = false;
    for (let k = 0; k < 40 && !ok; k++) {
      x = zone.x0 + this.R() * (zone.x1 - zone.x0);
      z = zone.z0 + this.R() * (zone.z1 - zone.z0);
      ok = this.isFree(x, z);
    }
    if (!ok) return null;
    const p = this.addPerson({ x, z, yaw: this.R() * 6.28 });
    if (!p) return null;
    p.zone = zone;
    p.speed = speed ?? 0.8 + this.R() * 0.7;
    p.state = 'wait';
    p.timer = this.R() * 4;
    p.bag = bag ? this.addBag(x, z, p.yaw) : -1;
    this.walkers.push(p);
    return p;
  }

  _segmentFree(x0, z0, x1, z1) {
    const d = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.ceil(d / 0.4));
    for (let k = 1; k <= n; k++) if (!this.isFree(x0 + ((x1 - x0) * k) / n, z0 + ((z1 - z0) * k) / n)) return false;
    return true;
  }

  _pickTarget(p) {
    const z = p.zone;
    for (let k = 0; k < 12; k++) {
      const tx = z.x0 + this.R() * (z.x1 - z.x0);
      const tz = z.z0 + this.R() * (z.z1 - z.z0);
      if (this.isFree(tx, tz) && this._segmentFree(p.x, p.z, tx, tz)) {
        p.tx = tx;
        p.tz = tz;
        p.state = 'walk';
        return;
      }
    }
    p.state = 'wait';
    p.timer = 1 + this.R() * 2;
  }

  update(dt, avoid = null) {
    for (const p of this.walkers) {
      if (p.state === 'wait') {
        p.timer -= dt;
        p.legAng *= 0.85;
        p.armAng *= 0.85;
        if (p.timer <= 0) this._pickTarget(p);
      } else {
        const dx = p.tx - p.x, dz = p.tz - p.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.25) {
          p.state = 'wait';
          p.timer = 0.5 + this.R() * 5;
        } else if (avoid && Math.hypot(avoid.x - p.x, avoid.z - p.z) < 0.9) {
          p.legAng *= 0.8; // a játékos előtt megáll, nem megy át rajta
          p.armAng *= 0.8;
        } else {
          const want = Math.atan2(-dx, -dz);
          let diff = want - p.yaw;
          diff = Math.atan2(Math.sin(diff), Math.cos(diff));
          p.yaw += diff * Math.min(1, dt * 6);
          const step = Math.min(d, p.speed * dt);
          p.x += (dx / d) * step;
          p.z += (dz / d) * step;
          p.phase += dt * p.speed * 5.2;
          p.legAng = Math.sin(p.phase) * 0.55;
          p.armAng = -Math.sin(p.phase) * 0.45;
        }
      }
      this.draw(p);
      if (p.bag >= 0) {
        const c = Math.cos(p.yaw), sn = Math.sin(p.yaw);
        this._putBag(p.bag, p.x + 0.34 * c + 0.55 * sn, p.y, p.z - 0.34 * sn + 0.55 * c, p.yaw);
      }
    }
    if (this.walkers.length) {
      for (const m of Object.values(this.parts)) m.instanceMatrix.needsUpdate = true;
      this.bagMesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** A hozzáadás után egyszer: darabszámok és színek véglegesítése. */
  finalize() {
    for (const m of Object.values(this.parts)) {
      m.count = this.n;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    this.bagMesh.count = this.nb;
    this.bagMesh.instanceMatrix.needsUpdate = true;
    if (this.bagMesh.instanceColor) this.bagMesh.instanceColor.needsUpdate = true;
  }
}
