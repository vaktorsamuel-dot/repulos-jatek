// Első személyű bejárás: WASD / nyilak, egér (pointer lock), Shift = gyorsabb. Egyszerű ütközés (kör a téglalapokkal).
import * as THREE from 'three';

const RADIUS = 0.32;
const EYE = 1.65;
const WALK = 2.3;
const RUN = 4.2;

export class Player {
  constructor(dom, colliders, camera, start) {
    this.dom = dom;
    this.colliders = colliders;
    this.camera = camera;
    this.pos = new THREE.Vector3(start.x, EYE, start.z);
    this.yaw = start.yaw ?? 0; // 0 = észak (−z)
    this.pitch = 0;
    this.vel = new THREE.Vector2();
    this.keys = new Set();
    this.locked = false;
    this.bob = 0;
    this.y = 0; // ugrás: magasság a padló fölött
    this.vy = 0;
    this.enabled = true;
    this._onKey = (e) => {
      if (e.type === 'keydown') this.keys.add(e.code);
      else this.keys.delete(e.code);
    };
    this._onMove = (e) => {
      if (!this.locked || !this.enabled) return;
      this.yaw -= e.movementX * 0.0022;
      this.pitch = Math.max(-1.35, Math.min(1.35, this.pitch - e.movementY * 0.0022));
    };
    this._onLock = () => {
      this.locked = document.pointerLockElement === this.dom;
      this.onLockChange?.(this.locked);
    };
    window.addEventListener('keydown', this._onKey);
    window.addEventListener('keyup', this._onKey);
    window.addEventListener('blur', () => this.keys.clear());
    document.addEventListener('mousemove', this._onMove);
    document.addEventListener('pointerlockchange', this._onLock);
  }

  lock() {
    this.dom.requestPointerLock?.();
  }

  unlock() {
    if (document.pointerLockElement === this.dom) document.exitPointerLock();
  }

  update(dt) {
    let f = 0, s = 0;
    if (this.enabled && this.locked) {
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) f += 1;
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) f -= 1;
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) s += 1;
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) s -= 1;
    }
    const speed = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? RUN : WALK;
    const len = Math.hypot(f, s) || 1;
    // a haladási irány: előre = (−sin yaw, −cos yaw)
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    const tx = ((fx * f + rx * s) / len) * speed;
    const tz = ((fz * f + rz * s) / len) * speed;
    const k = Math.min(1, dt * 10); // gyorsítás/lassítás
    this.vel.x += (tx - this.vel.x) * k;
    this.vel.y += (tz - this.vel.y) * k;

    this.pos.x += this.vel.x * dt;
    this._resolve();
    this.pos.z += this.vel.y * dt;
    this._resolve();

    // ugrás (Szóköz): csak látvány, az ütközés síkban működik, így falon/kapun nem lehet átugrani
    if (this.y === 0 && this.vy === 0 && this.enabled && this.locked && this.keys.has('Space')) this.vy = 3.4;
    if (this.vy !== 0 || this.y > 0) {
      this.vy -= 9.8 * dt;
      this.y += this.vy * dt;
      if (this.y <= 0) {
        this.y = 0;
        this.vy = 0;
      }
    }
    const moving = Math.hypot(this.vel.x, this.vel.y);
    this.bob += moving * dt * 2.4;
    const bobY = Math.sin(this.bob) * 0.025 * Math.min(1, moving / WALK);
    this.camera.position.set(this.pos.x, EYE + bobY + this.y, this.pos.z);
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  }

  _resolve() {
    for (let iter = 0; iter < 3; iter++) {
      let pushed = false;
      for (const c of this.colliders) {
        if (!c.active) continue;
        const cx = Math.max(c.x0, Math.min(this.pos.x, c.x1));
        const cz = Math.max(c.z0, Math.min(this.pos.z, c.z1));
        let dx = this.pos.x - cx, dz = this.pos.z - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= RADIUS * RADIUS) continue;
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          this.pos.x = cx + (dx / d) * RADIUS;
          this.pos.z = cz + (dz / d) * RADIUS;
        } else {
          // a közepén van: a legközelebbi oldalra tolja ki
          const l = this.pos.x - c.x0, r = c.x1 - this.pos.x, t = this.pos.z - c.z0, b = c.z1 - this.pos.z;
          const m = Math.min(l, r, t, b);
          if (m === l) this.pos.x = c.x0 - RADIUS;
          else if (m === r) this.pos.x = c.x1 + RADIUS;
          else if (m === t) this.pos.z = c.z0 - RADIUS;
          else this.pos.z = c.z1 + RADIUS;
        }
        pushed = true;
      }
      if (!pushed) break;
    }
  }

  dispose() {
    window.removeEventListener('keydown', this._onKey);
    window.removeEventListener('keyup', this._onKey);
    document.removeEventListener('mousemove', this._onMove);
    document.removeEventListener('pointerlockchange', this._onLock);
    this.unlock();
  }
}
