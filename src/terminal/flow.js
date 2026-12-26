// Önállóan viselkedő utasok. Mindenkinek van célja és útvonala:
//   indulás:  előtér → főbejárat → sorban állás a check-in pultnál → sor a biztonságnál → a csarnokban (néha leülnek) → a kapunál várakoznak → sorban beszállnak, eltűnnek
//   érkezés:  a kapuból jönnek a mólón → sor az útlevél-ellenőrzésnél → a csarnokon át a kijárat felé, ott eltűnnek
// Közben folyamatosan új emberek érkeznek (az eltűntek helyére). A sorok valódi sorok: aki a legelső, azt szolgálják ki, a többi előrébb lép.
// Az utak úgy vannak kijelölve, hogy ne menjenek falon vagy bútoron át; egymást és a játékost kerülik (félreállnak).
const TAU = Math.PI * 2;
const HIDE_Y = -60;

const wrapAng = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export class Flow {
  /**
   * @param {object} t   a Terminal (flights, state, mode, seatSpots, gate)
   * @param {object} crowd
   * @param {{gateGeom:Function, PIER:object, FRONT:number, BLOCK_X:number[], DESKS:number}} g
   */
  constructor(t, crowd, g) {
    this.t = t;
    this.crowd = crowd;
    this.g = g;
    this.R = crowd.R;
    this.agents = [];
    this.arrival = t.mode === 'arrival';
    this.spawnT = 0;
    this.queues = { desk: [], security: [], passport: [], gate: [] };
    this.takenSeats = new Set(t.takenSeats || []);
    this._build();
  }

  // ------------------------------------------------------------ sorok és kapuk
  _queue(kind, o) {
    const q = { kind, list: [], svc: [3, 6], open: () => true, ...o };
    this.queues[kind].push(q);
    return q;
  }

  _build() {
    const { t, g } = this;
    const { PIER, FRONT, BLOCK_X } = g;
    const arrival = this.arrival;
    // check-in pultok: pultonként egy sor
    this.deskQs = [];
    for (const fl of t.flights.rows) {
      const b = fl.block;
      const zr = b < 4 ? -1.5 : 12;
      const cx = BLOCK_X[b % 4];
      for (let d = 0; d < g.DESKS; d++) {
        const x = cx + (d - 1) * 2.8;
        const q = this._queue('desk', {
          fl, slot: (i) => ({ x: x + (i % 2 ? 0.15 : -0.1), z: zr + 1.7 + i * 0.85, yaw: 0 }), svc: [3.5, 8], max: 7,
          open: () => !arrival,
        });
        this.deskQs.push(q);
      }
    }
    // biztonsági sávok
    this.secQs = [-4.5, 0, 4.5].map((c) => this._queue('security', {
      slot: (i) => ({ x: c + (i % 2 ? 0.12 : -0.08), z: -5.3 + i * 0.9, yaw: 0 }), svc: [2, 4], max: 8, c,
      open: () => t.state.security,
    }));
    // útlevél-ellenőrzés (csak érkezéskor)
    this.passQs = arrival ? [-6, 0, 6].map((c) => this._queue('passport', {
      slot: (i) => ({ x: c + (i % 2 ? 0.12 : -0.08), z: -34.4 - i * 0.85, yaw: Math.PI }), svc: [2.5, 5], max: 9, c,
      open: () => t.state.passport,
    })) : [];
    // kapuk: várakozó csoport a kapu előtt, beszállás időablakban
    this.gateQs = t.flights.rows.map((fl) => {
      const G = g.gateGeom(fl.gate);
      const ox = G.south ? G.gx - 5 : G.gx + 5;
      const dirZ = G.south ? -1 : 1; // a mólón befelé
      const z0 = G.south ? PIER.z1 - 1.5 : PIER.z0 + 1.5;
      const q = this._queue('gate', {
        fl, G, ox,
        slot: (i) => ({ x: ox + ((i % 4) - 1.5) * 0.75, z: z0 + dirZ * (Math.floor(i / 4) * 0.85), yaw: G.south ? 0 : Math.PI }), svc: [0.7, 1.3], max: 12,
        open: () => (fl.mine ? t.state.gateOpen : q.window > 0),
        window: 0, cycle: 4 + this.R() * 14,
      });
      return q;
    });
    this.cap = 130;
  }

  // ------------------------------------------------------------ ügynökök
  /** A Crowd-ban előre létrehozott (rejtett) személyek hozzáadása; a finalize előtt hívandó. */
  makePool(n = 90) {
    for (let i = 0; i < n; i++) {
      const p = this.crowd.addPerson({ x: 0, z: 0 });
      if (!p) break;
      p.y = HIDE_Y;
      p.active = false;
      p.bag = this.R() < 0.65 ? this.crowd.addBag(0, 0, 0, HIDE_Y) : -1;
      this.crowd.draw(p);
      this.agents.push(p);
    }
  }

  _free() {
    return this.agents.find((a) => !a.active);
  }

  _place(a, x, z, yaw, goals, start = true) {
    a.active = true;
    a.x = x; a.z = z; a.y = 0; a.yaw = yaw;
    a.seated = false; a.legAng = 0; a.armAng = 0;
    a.speed = 1.05 + this.R() * 0.5;
    a.goals = goals;
    a.state = 'go';
    a.q = null;
    a.timer = 0;
    a.svcT = null;
    this.crowd.draw(a);
    if (start) this._nextGoal(a);
  }

  _hide(a) {
    a.active = false;
    a.y = HIDE_Y;
    a.seated = false;
    if (a.seat != null) { this.takenSeats.delete(a.seat); a.seat = null; }
    this.crowd.draw(a);
    if (a.bag >= 0) this.crowd._putBag(a.bag, 0, HIDE_Y, 0, 0);
  }

  _join(a, q) {
    q.list.push(a);
    a.q = q;
    a.state = 'queue';
    a.timer = 0;
    a.svcT = null;
  }

  _pickQueue(list, fl = null) {
    // a legrövidebb sor (a megtelt sorokat kihagyjuk)
    let best = null;
    for (const q of list) {
      if (q.list.length >= q.max) continue;
      if (fl && q.fl !== fl) continue;
      if (!best || q.list.length < best.list.length) best = q;
    }
    return best;
  }

  // ------------------------------------------------------------ útvonal-sablonok
  _departureGoals(spawnAtDoor = false) {
    const { FRONT, PIER } = this.g;
    const R = this.R;
    const xe = (R() - 0.5) * 7;
    const goals = [{ t: 'go', x: xe, z: 52.5 }, { t: 'go', x: xe, z: FRONT + 3 }, { t: 'go', x: xe, z: FRONT - 3 }, { t: 'go', x: xe * 0.5, z: FRONT - 8 }];
    goals.push({ t: 'desk' });
    goals.push({ t: 'sec' });
    goals.push({ t: 'go', x: 0, z: -15.5 }, { t: 'go', x: 9, z: -20 });
    if (R() < 0.45) goals.push({ t: 'sit' });
    goals.push({ t: 'go', x: 9, z: PIER.zc }, { t: 'go', x: 24, z: PIER.zc });
    goals.push({ t: 'gate' });
    return goals;
  }

  _spawnDeparting() {
    const a = this._free();
    if (!a) return null;
    const { FRONT } = this.g;
    let x = (this.R() - 0.5) * 80;
    if (Math.abs(x + 34) < 4.5) x += 9; // a buszmegálló mellett
    if (Math.abs(x) < 1.2) x += 2.4; // a lámpaoszlop mellett
    const goals = this._departureGoals();
    goals.unshift({ t: 'go', x, z: 52.5 });
    this._place(a, x, FRONT + 27 + this.R() * 2, Math.PI, goals);
    return a;
  }

  _spawnArriving() {
    const a = this._free();
    if (!a) return null;
    const { PIER } = this.g;
    const fl = this.t.flights.rows.filter((r) => !r.mine)[Math.floor(this.R() * (this.t.flights.rows.length - 1))];
    const G = this.g.gateGeom(fl.gate);
    const ox = G.south ? G.gx - 5 : G.gx + 5;
    const wz = G.south ? PIER.z1 - 1.2 : PIER.z0 + 1.2;
    const goals = [
      { t: 'go', x: ox, z: PIER.zc }, { t: 'go', x: 22, z: PIER.zc }, { t: 'go', x: 9, z: PIER.zc }, { t: 'go', x: 9, z: -38 },
      { t: 'pass' }, { t: 'go', x: 0, z: -29 }, { t: 'go', x: 0, z: -15 }, { t: 'go', x: 0, z: -4 }, { t: 'go', x: 0, z: 14 },
      { t: 'go', x: 0, z: this.g.FRONT - 1.5 }, { t: 'go', x: 0, z: this.g.FRONT + 3 }, { t: 'despawn' },
    ];
    this._place(a, ox, wz, G.south ? Math.PI : 0, goals);
    return a;
  }

  _nextGoal(a) {
    const g = a.goals.shift();
    if (!g) { this._hide(a); return; }
    a.goal = g;
    if (g.t === 'go') { a.tx = g.x; a.tz = g.z; a.state = 'go'; }
    else if (g.t === 'despawn') this._hide(a);
    else if (g.t === 'desk') {
      const q = this._pickQueue(this.deskQs, this.t.flights.my && this.R() < 0.18 ? this.t.flights.my : null) || this._pickQueue(this.deskQs);
      if (!q) { a.state = 'wander'; a.timer = 2; a.goals.unshift(g); return; }
      this._join(a, q);
    } else if (g.t === 'sec') {
      const q = this._pickQueue(this.secQs);
      if (!q) { a.state = 'wander'; a.timer = 2.5; a.goals.unshift(g); return; }
      this._join(a, q);
    } else if (g.t === 'pass') {
      const q = this._pickQueue(this.passQs);
      if (!q) { a.state = 'wander'; a.timer = 2.5; a.goals.unshift(g); return; }
      this._join(a, q);
    } else if (g.t === 'gate') {
      // a saját kapuhoz ritkán, a többihez bárhová; csak azokhoz, ahol van hely
      const cands = this.gateQs.filter((q) => q.list.length < q.max);
      if (!cands.length) { this._hide(a); return; }
      const q = cands[Math.floor(this.R() * cands.length)];
      this._join(a, q);
    } else if (g.t === 'sit') {
      const free = this.t.seatSpots.map((s, i) => i).filter((i) => !this.takenSeats.has(i));
      if (!free.length) { this._nextGoal(a); return; }
      const i = free[Math.floor(this.R() * free.length)];
      this.takenSeats.add(i);
      a.seat = i;
      const s = this.t.seatSpots[i];
      a.tx = s.x; a.tz = s.z; a.state = 'toSeat';
    } else this._nextGoal(a);
  }

  _afterService(a, q) {
    const { PIER } = this.g;
    q.list.splice(q.list.indexOf(a), 1);
    a.q = null;
    if (q.kind === 'gate') {
      const { G, ox, fl } = q;
      if (fl.mine) {
        const gx = G.gx;
        a.goals = [{ t: 'go', x: gx - 5, z: -37 }, { t: 'go', x: gx - 5, z: G.doorZ }, { t: 'go', x: gx - 2.6, z: G.doorZ }, { t: 'despawn' }];
      } else {
        const wallZ = G.south ? PIER.z1 : PIER.z0;
        a.goals = [{ t: 'go', x: ox, z: wallZ + (G.south ? 0.6 : -0.6) }, { t: 'despawn' }];
      }
    } else if (q.kind === 'security') {
      a.goals.unshift({ t: 'go', x: q.c, z: -8.5 }, { t: 'go', x: q.c, z: -13 }, { t: 'go', x: q.c * 0.5, z: -15 });
    } else if (q.kind === 'passport') {
      a.goals.unshift({ t: 'go', x: q.c, z: -30 });
    }
    this._nextGoal(a);
  }

  // ------------------------------------------------------------ kezdő feltöltés
  /** A jelenet indulásakor a sorok és a kapuk előtti csoportok azonnal tele vannak (nem kell megvárni). */
  prefill() {
    const R = this.R;
    const arrival = this.arrival;
    const fill = (q, n, goalsFn) => {
      for (let i = 0; i < n; i++) {
        const a = this._free();
        if (!a) return;
        this._place(a, 0, 0, 0, goalsFn(), false);
        this._join(a, q);
        const s = q.slot(q.list.length - 1);
        a.x = s.x; a.z = s.z; a.yaw = s.yaw;
        a.state = 'queue';
        this.crowd.draw(a);
      }
    };
    const { PIER } = this.g;
    if (!arrival) {
      for (const q of this.deskQs) fill(q, q.fl.mine ? 3 + Math.floor(R() * 3) : Math.floor(R() * 4), () => [{ t: 'sec' }, ...this._tail()]);
      for (const q of this.secQs) fill(q, 3 + Math.floor(R() * 4), () => this._tail());
    } else {
      for (const q of this.passQs) fill(q, q.c === 0 ? 2 : 6 + Math.floor(R() * 3), () => [{ t: 'go', x: 0, z: -29 }, { t: 'go', x: 0, z: -15 }, { t: 'go', x: 0, z: -4 }, { t: 'go', x: 0, z: 14 }, { t: 'go', x: 0, z: this.g.FRONT - 1.5 }, { t: 'go', x: 0, z: this.g.FRONT + 3 }, { t: 'despawn' }]);
    }
    for (const q of this.gateQs) fill(q, q.fl.mine ? (arrival ? 0 : 5 + Math.floor(R() * 3)) : 3 + Math.floor(R() * 5), () => []);
    // néhány ember már úton van
    const n = arrival ? 8 : 10;
    for (let i = 0; i < n; i++) {
      const a = arrival ? this._spawnArriving() : this._spawnDeparting();
      if (a && !arrival) { a.z = this.g.FRONT + 4 + R() * 24; a.x = Math.max(-5, Math.min(5, (R() - 0.5) * 12)); }
    }
  }

  _tail() {
    // a biztonság utáni útvonal
    const { PIER } = this.g;
    const goals = [{ t: 'go', x: 0, z: -15.5 }, { t: 'go', x: 9, z: -20 }];
    if (this.R() < 0.45) goals.push({ t: 'sit' });
    goals.push({ t: 'go', x: 9, z: PIER.zc }, { t: 'go', x: 24, z: PIER.zc }, { t: 'gate' });
    return goals;
  }

  // ------------------------------------------------------------ frissítés
  update(dt, avoid) {
    // folyamatos utánpótlás
    this.spawnT -= dt;
    if (this.spawnT <= 0) {
      this.spawnT = 1.2 + this.R() * 1.8;
      const active = this.agents.reduce((n, a) => n + (a.active ? 1 : 0), 0);
      if (active < this.cap * 0.9) this.arrival ? this._spawnArriving() : this._spawnDeparting();
    }
    for (const q of this.gateQs) {
      if (q.fl.mine) continue;
      q.cycle -= dt;
      if (q.cycle <= 0) { q.window = 24; q.cycle = 26 + this.R() * 22; }
      if (q.window > 0) q.window -= dt;
    }
    const act = this.agents.filter((a) => a.active);
    for (const a of act) this._step(a, dt, avoid);
    this._separate(act, dt, avoid);
    for (const a of act) this._render(a);
    const m = this.crowd.parts;
    for (const k in m) m[k].instanceMatrix.needsUpdate = true;
    this.crowd.bagMesh.instanceMatrix.needsUpdate = true;
  }

  _walkTo(a, tx, tz, dt, speedMul = 1) {
    const dx = tx - a.x, dz = tz - a.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) return 0;
    const want = Math.atan2(-dx, -dz);
    a.yaw += wrapAng(want - a.yaw) * Math.min(1, dt * 7);
    const step = Math.min(d, a.speed * speedMul * dt);
    a.x += (dx / d) * step;
    a.z += (dz / d) * step;
    a.phase += dt * a.speed * speedMul * 5.2;
    a.legAng = Math.sin(a.phase) * 0.55;
    a.armAng = -Math.sin(a.phase) * 0.45;
    return d - step;
  }

  _stand(a, dt) {
    a.legAng *= 0.8;
    a.armAng *= 0.8;
    void dt;
  }

  _step(a, dt, avoid) {
    // a játékos előtt megállnak (és kitérnek, lásd _separate)
    if (a.state === 'go') {
      const rem = this._walkTo(a, a.tx, a.tz, dt);
      if (rem < 0.35) this._nextGoal(a);
    } else if (a.state === 'wander') {
      this._stand(a, dt);
      a.timer -= dt;
      if (a.timer <= 0) this._nextGoal(a);
    } else if (a.state === 'toSeat') {
      const rem = this._walkTo(a, a.tx, a.tz, dt);
      if (rem < 0.12) {
        const s = this.t.seatSpots[a.seat];
        a.yaw = s.yaw; a.seated = true; a.legAng = Math.PI / 2; a.armAng = 0.9; a.y = -0.38;
        a.state = 'seated'; a.timer = 15 + this.R() * 45;
      }
    } else if (a.state === 'seated') {
      a.timer -= dt;
      if (a.timer <= 0) {
        a.seated = false; a.legAng = 0; a.armAng = 0; a.y = 0;
        this.takenSeats.delete(a.seat); a.seat = null;
        this._nextGoal(a);
      }
    } else if (a.state === 'queue') {
      const q = a.q;
      const i = q.list.indexOf(a);
      const s = q.slot(i);
      const rem = this._walkTo(a, s.x, s.z, dt, 0.8);
      if (rem < 0.1) {
        a.yaw += wrapAng(s.yaw - a.yaw) * Math.min(1, dt * 5);
        this._stand(a, dt);
        if (i === 0 && q.open()) {
          a.timer += dt;
          if (a.svcT == null) a.svcT = q.svc[0] + this.R() * (q.svc[1] - q.svc[0]);
          if (a.timer >= a.svcT) { a.timer = 0; a.svcT = null; this._afterService(a, q); }
        }
      }
    }
  }

  _separate(act, dt, avoid) {
    const MIN = 0.5;
    for (let i = 0; i < act.length; i++) {
      const a = act[i];
      if (a.seated) continue;
      let px = 0, pz = 0;
      for (let j = i + 1; j < act.length; j++) {
        const b = act[j];
        if (b.seated) continue;
        const dx = a.x - b.x, dz = a.z - b.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < MIN * MIN && d2 > 1e-6) {
          const d = Math.sqrt(d2);
          const push = (MIN - d) * 0.5;
          px += (dx / d) * push; pz += (dz / d) * push;
          b.x -= (dx / d) * push * 0.5; b.z -= (dz / d) * push * 0.5;
        }
      }
      for (const w of this.crowd.walkers) { // a kóborló emberektől is félreállnak
        const dx = a.x - w.x, dz = a.z - w.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < 0.36 && d2 > 1e-6) { const d = Math.sqrt(d2); px += (dx / d) * (0.6 - d); pz += (dz / d) * (0.6 - d); }
      }
      if (avoid) { // a játékostól félreállnak
        const dx = a.x - avoid.x, dz = a.z - avoid.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.7 && d > 1e-4) { px += (dx / d) * (0.7 - d); pz += (dz / d) * (0.7 - d); }
      }
      a.x += px * Math.min(1, dt * 8);
      a.z += pz * Math.min(1, dt * 8);
    }
  }

  _render(a) {
    this.crowd.draw(a);
    if (a.bag >= 0) {
      const c = Math.cos(a.yaw), sn = Math.sin(a.yaw);
      this.crowd._putBag(a.bag, a.x + 0.34 * c + 0.55 * sn, a.y, a.z - 0.34 * sn + 0.55 * c, a.yaw);
    }
  }
}

export { TAU };
