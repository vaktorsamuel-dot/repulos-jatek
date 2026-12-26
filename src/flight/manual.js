// Vezetett kézi repülés: a tervezett útvonalra épül. A játékos eltéréseket (oldal, magasság, irány, gáz) adhat a terv fölé egy
// szűk folyosón belül; a folyosó széle felé közeledve a gép finoman visszaterel. A terv ideje (simT) a haladási paraméter:
// a gáz ezt gyorsítja vagy lassítja. Felszálláskor és leszálláskor a felemelést és a letételt a játékos végzi,
// rossz megközelítésnél átstartolás következik.
import { D2R, R2D, wrap180, wrap360, clamp, advance, toENU } from './geo.js';
import { PHASE } from './sim.js';

export const FLAP_LEVELS = [0, 0.35, 0.6, 1];
export const FLAP_NAMES = ['0 (fent)', '1', '2', 'teljes'];

const approach = (cur, target, step) => cur + clamp(target - cur, -step, step);

export class ManualFlight {
  /** @param {object} plan a tervezett pálya (planFlight kimenete) */
  constructor(plan, { vrMS = 72 } = {}) {
    this.plan = plan;
    this.vr = vrMS;
    this.td = plan.touchdownIndex;
    this.finalIdx = plan.finalIndex;
    this.rollIdx = plan.rollIndex;
    // az első gurulás a leszállás után (a kifutás vége)
    let ts = this.td;
    while (ts < plan.n - 1 && plan.phase[ts] !== PHASE.TAXI_IN) ts++;
    this.taxiStart = ts;
    // első légi minta (az emelkedés eleje) és az újrabeállás helye (kb. 15 km a küszöb előtt)
    let lo = this.rollIdx;
    while (lo < plan.n - 1 && plan.phase[lo] !== PHASE.CLIMB) lo++;
    this.liftoffIdx = lo;
    let gi = this.finalIdx;
    for (let i = this.finalIdx; i > 0; i--) if (plan.dRem[i] >= 15000) { gi = i; break; }
    this.regoIdx = gi;
    this.uTd = plan.uArr[this.td];
    this.vTdRef = plan.v[Math.max(0, this.td - 1)];
    this.arrHdg = plan.arr.headingDeg;
    this.reset();
  }

  reset() {
    this.on = false; // a játékos kéri a kézi vezetést
    this.ret = false; // visszatér a robotpilótához
    this.mode = 'plan'; // plan | rollout | ga
    this.lat = 0; this.psi = 0; this.alt = 0; this.vsOff = 0; this.thr = 0;
    this.rotated = false;
    this.gearDown = true;
    this.flapLvl = 0;
    this.pitchS = null; this.rollS = null;
    this.sPastTd = 0;
    this.rollT = 0; this.dvTd = 0;
    this.ga = null;
    this.reposition = null;
    this.landing = null; // az utolsó leszállás értékelése
    this._psiRate = 0;
    this._events = [];
    this.advice = { text: '', tone: 'ok', ex: 0, ey: 0, lat: 0, alt: 0, W: 0, up: 0, down: 0 };
    this._last = null;
  }

  get active() { return this.on || this.ret || this.mode !== 'plan'; }

  /** Sima váltás kézi és robotpilóta között (a gép állapota nem ugrik). */
  toggle(init = {}) {
    if (this.on) {
      this.on = false;
      this.ret = this.hasOffsets();
      this._ev('mode', { manual: false });
    } else {
      if (this.mode === 'plan' && !this.ret) { this.lat = this.psi = this.alt = this.vsOff = this.thr = 0; }
      this.ret = false;
      this.on = true;
      this.gearDown = init.gearDown ?? true;
      this.flapLvl = init.flapLvl ?? 0;
      this._ev('mode', { manual: true });
    }
  }

  hasOffsets() { return Math.abs(this.lat) > 0.5 || Math.abs(this.alt) > 0.5 || Math.abs(this.psi) > 0.2 || Math.abs(this.vsOff) > 0.1 || Math.abs(this.thr) > 0.005 || this.mode !== 'plan'; }

  /** Ugrás (L, J, újraindítás): a kézi eltérések nullázása. */
  jumped() {
    this.lat = this.psi = this.alt = this.vsOff = this.thr = 0;
    this.mode = 'plan';
    this.ga = null;
    this.rotated = true;
    this.pitchS = this.rollS = null;
    this.ret = false;
    this.sPastTd = 0;
  }

  _ev(type, data = {}) { this._events.push({ type, ...data }); }
  popEvents() { const e = this._events; this._events = []; return e; }

  /** A folyosó mérete az i. mintánál. */
  corridor(i) {
    const p = this.plan;
    const d = Math.max(0, -p.uArr[i]); // távolság a küszöbtől (m), a leszállás előtt
    const final = p.phase[i] === PHASE.FINAL || p.phase[i] === PHASE.ROLLOUT || (p.phase[i] === PHASE.DESCENT && d < 30000);
    if (final) {
      return { W: clamp(24 + d * 0.018, 24, 300), up: clamp(14 + d * 0.012, 14, 220), down: clamp(9 + d * 0.007, 9, 160) };
    }
    return { W: 300, up: 250, down: 200 };
  }

  /**
   * Képkockánként a haladás (mp) kiszámítása és az eltérések léptetése.
   * @param {{up:boolean,down:boolean,left:boolean,right:boolean,thrUp:boolean,thrDown:boolean}} k
   * @returns {number} ennyi másodperccel haladjon előre a terv ideje
   */
  step(dtReal, dtSim, k, simT, b) {
    const plan = this.plan;
    const i = Math.max(0, Math.min(plan.n - 1, Math.round(simT)));
    const ph = b.phase;
    this._last = b;
    const ctl = this.on || this.ret || this.mode !== 'plan';
    if (!ctl) {
      this.rotated = !(ph === PHASE.ROLL || (ph === PHASE.CLIMB && b.h < 1));
      this.vAct = null;
      this._advise(b, i, ph);
      return dtSim;
    }
    if (this.mode === 'ga') return this._stepGA(dtReal, dtSim, b);
    if (this.mode === 'rollout' && ph !== PHASE.TAXI_IN && ph !== PHASE.PARKED) return this.stepRollout(dtReal, dtSim, b, i);
    if (ph === PHASE.GATE || ph === PHASE.TAXI_OUT || ph === PHASE.HOLD || ph === PHASE.PUSHBACK || ph === PHASE.PARKED || ph === PHASE.TAXI_IN) {
      // a földön a gép a vonalon gurul; a kézi eltérések nincsenek hatással
      this.mode = 'plan';
      this.ret = false;
      this.vAct = null;
      this.lat = this.psi = this.alt = this.vsOff = this.thr = 0;
      this.rotated = false;
      this._advise(b, i, ph);
      return dtSim;
    }
    const cor = this.corridor(i);
    const manual = this.on;
    const hPlan = b.h;
    let adv = dtSim;

    // ---------------- felszállás: gurulás a vonalon, a felemelést a játékos végzi
    const preLift = !this.rotated && (ph === PHASE.ROLL || (ph === PHASE.CLIMB && i < this.liftoffIdx + 8));
    if (preLift) {
      this.alt = -hPlan; this.vsOff = 0; this.lat = 0; this.psi = 0;
      if (manual && k.up && b.v >= 0.85 * this.vr) { this.rotated = true; this.vsOff = 2.5; this._ev('rotate'); }
      else if (ph === PHASE.CLIMB && i >= this.liftoffIdx + 7) { this.rotated = true; this.vsOff = 5; this._ev('assist', { text: 'A gép magától felemelkedett (nem húztad fel időben).' }); }
      this._advise(b, i, ph, { preLift: true });
      return dtSim;
    }
    if (!this.rotated) this.rotated = true;

    // ---------------- parancsok
    const cmdUp = manual && k.up, cmdDown = manual && k.down;
    const cmdL = manual && k.left, cmdR = manual && k.right;
    // gáz
    if (manual) {
      if (k.thrUp) this.thr += 0.06 * dtReal;
      if (k.thrDown) this.thr -= 0.06 * dtReal;
    } else this.thr = approach(this.thr, 0, 0.08 * dtReal);
    this.thr = clamp(this.thr, -0.2, 0.25);
    // oldalirány (psi: irány a pálya irányához képest)
    const e = Math.abs(this.lat) / cor.W;
    let psiTarget = 0;
    if (!manual) psiTarget = clamp(-this.lat / (0.6 * cor.W), -1, 1) * 18; // visszatérés a vonalra
    const edge = e > 0.6 ? clamp((e - 0.6) / 0.4, 0, 1) : 0;
    const push = -Math.sign(this.lat) * edge * 24;
    let psiRate = 0;
    if (cmdL || cmdR) {
      psiRate = (cmdR ? 1 : 0) - (cmdL ? 1 : 0);
      psiRate *= 3.2;
      this.psi += psiRate * dtReal;
    } else {
      const tgt = manual ? 0 : psiTarget;
      this.psi = approach(this.psi, tgt, 4 * dtReal);
    }
    if (edge > 0) this.psi = approach(this.psi, push, (3 + 14 * edge) * dtReal * (Math.sign(this.psi) === Math.sign(push) || Math.abs(this.psi) < 1 ? 1 : 2));
    this.psi = clamp(this.psi, -28, 28);
    this._psiRate = psiRate;
    // függőleges
    const air = hPlan + this.alt > 0.25;
    const vsMax = this.mode === 'plan' && ph === PHASE.FINAL ? 6 : 9;
    let vsAuto = 0;
    if (!manual) vsAuto = clamp(-this.alt * 0.25, -5, 5);
    const eUp = this.alt > 0 ? this.alt / cor.up : 0, eDn = this.alt < 0 ? -this.alt / cor.down : 0;
    if (eUp > 0.6) vsAuto = Math.min(vsAuto, -clamp((eUp - 0.6) / 0.4, 0, 1) * 5);
    if (eDn > 0.6) vsAuto = Math.max(vsAuto, clamp((eDn - 0.6) / 0.4, 0, 1) * 5);
    // a földközelben a gép lassan leül, ha a terv már földet ért (hosszú földetérés esetén)
    if (i >= this.td && air) vsAuto = Math.min(vsAuto, -0.9);
    if (cmdUp) this.vsOff = Math.min(vsMax, this.vsOff + 8 * dtReal);
    else if (cmdDown) this.vsOff = Math.max(-vsMax, this.vsOff - 8 * dtReal);
    else this.vsOff = approach(this.vsOff, vsAuto, 4 * dtReal);

    // ---------------- sebesség és haladás
    const ratio = 1 + this.thr;
    let vAct = b.v * ratio;
    if (i >= this.td && this.mode === 'plan') vAct = this.vTdRef * ratio * (1 - 0.1 * clamp(this.sPastTd / 500, 0, 1));
    const vPlan = Math.max(5, b.v);
    adv = dtSim * (i >= this.td ? vAct / Math.max(10, plan.v[Math.min(plan.n - 1, i)]) : ratio);
    this.vAct = vAct;
    if (i >= this.td) this.sPastTd += vAct * dtSim;
    // ---------------- léptetés
    this.lat += vAct * Math.sin(this.psi * D2R) * dtSim;
    this.alt += this.vsOff * dtSim;
    // a folyosó határa: puha visszatolás után kemény korlát
    const w = cor.W;
    if (Math.abs(this.lat) > w) { this.lat = Math.sign(this.lat) * w; if (Math.sign(this.psi) === Math.sign(this.lat)) this.psi *= 0.5; }
    this.alt = clamp(this.alt, -Math.min(cor.down, hPlan), cor.up);
    const hAct = Math.max(0, hPlan + this.alt);

    // ---------------- esemény: földetérés vagy átstartolás
    if (manual || this.ret) {
      if ((ph === PHASE.FINAL || ph === PHASE.ROLLOUT) && i >= this.finalIdx && hAct <= 0.25 && this.rotated) {
        this._touchdown(b, i, hAct);
        return dtSim * 0.0;
      }
    }
    if (manual && this._goAroundCheck(b, i, ph, hAct, ratio)) return 0;
    this._advise(b, i, ph, { cor, hAct, vAct });
    // visszatérés vége
    if (this.ret && Math.abs(this.lat) < 0.5 && Math.abs(this.alt) < 0.3 && Math.abs(this.psi) < 0.6 && Math.abs(this.thr) < 0.01 && Math.abs(this.vsOff) < 0.2) {
      this.lat = this.psi = this.alt = this.vsOff = this.thr = 0;
      this.ret = false;
      this._ev('mode', { manual: false, done: true });
    }
    return adv;
  }

  _goAroundCheck(b, i, ph, hAct, ratio) {
    if (ph !== PHASE.FINAL && ph !== PHASE.ROLLOUT) return false;
    const uNow = this.plan.uArr[i];
    let why = null;
    if (hAct < 90 && !this.gearDown) why = 'Nincs kint a futómű';
    else if (uNow > -1800 && hAct < 70) {
      if (Math.abs(this.lat) > 0.9 * this.corridor(i).W && Math.abs(this.lat) > 20) why = 'Nem vagy a kifutó tengelyében';
      else if (this.alt > 0.8 * this.corridor(i).up && this.alt > 35) why = 'Túl magasan vagy';
      else if (this.alt < -0.8 * this.corridor(i).down && uNow < -300 && this.alt < -8) why = 'Túl alacsonyan vagy a küszöb előtt';
      else if (ratio > 1.15) why = 'Túl gyors a beállás';
    }
    const vsAct = b.vs + this.vsOff;
    if (!why && hAct < 120 && hAct > 8 && vsAct < -9) why = 'Túl nagy a süllyedés';
    if (!why && i >= this.td && this.sPastTd > 650 && hAct > 1) why = 'Túlfutottál a leszállózónán';
    if (why) { this.enterGA(why); return true; }
    return false;
  }

  /** Átstartolás: egyenesen előre emelkedik a kifutó irányában, majd új beállás. */
  enterGA(why) {
    const s = this._cur;
    if (!s) return;
    this.mode = 'ga';
    this.ga = { lat: s.lat, lon: s.lon, hdg: s.hdg, h: Math.max(s.h, 5), v: Math.max(70, s.v), vs: Math.max(0, s.vs), t: 0, why };
    this.gearDown = true;
    this._ev('goaround', { why });
  }

  _stepGA(dtReal, dtSim, b) {
    const g = this.ga;
    const dt = dtSim;
    g.t += dt;
    g.hdg = wrap360(g.hdg + clamp(wrap180(this.arrHdg - g.hdg), -3 * dt, 3 * dt));
    g.v = approach(g.v, 82, 1.2 * dt);
    g.vs = approach(g.vs, 7.5, 2 * dt);
    g.h += g.vs * dt;
    const p = advance(g.lat, g.lon, g.hdg, g.v * dt);
    g.lat = p.lat; g.lon = p.lon;
    if (g.t > 6) { this.gearDown = false; }
    if (g.t > 12) this.flapLvl = Math.min(this.flapLvl, 1);
    if (g.h >= 650 || g.t > 110) {
      this.reposition = this.regoIdx;
      this.mode = 'plan';
      this.ga = null;
      this.lat = this.psi = this.alt = this.vsOff = 0;
      this.thr = 0;
      this.sPastTd = 0;
      this.rotated = true;
      this.pitchS = this.rollS = null;
      this._ev('reposition');
    }
    return 0;
  }

  _touchdown(b, i, hAct) {
    const vs = b.vs * 1 + this.vsOff;
    const uNow = this.plan.uArr[i];
    const dU = uNow - this.uTd;
    const cross = this.lat;
    const soft = clamp(1 - (Math.abs(vs) - 0.6) / 3.4, 0, 1);
    const centre = clamp(1 - (Math.abs(cross) - 2) / 13, 0, 1);
    const pos = uNow < 0 ? 0 : clamp(1 - (Math.abs(dU) - 150) / 450, 0, 1);
    let pts = Math.round(50 * soft + 30 * centre + 20 * pos);
    const notes = [];
    if (FLAP_LEVELS[this.flapLvl] < 0.5) { pts = Math.max(0, pts - 10); notes.push('fékszárny nélkül'); }
    if (Math.abs(vs) > 4.5) notes.push('kemény ütközés');
    const grade = pts >= 90 ? 'Kiváló' : pts >= 75 ? 'Jó' : pts >= 55 ? 'Elfogadható' : 'Durva';
    this.landing = { pts, grade, vs: Math.abs(vs), cross, dU, notes, soft: Math.round(50 * soft), centre: Math.round(30 * centre), pos: Math.round(20 * pos) };
    this.mode = 'rollout';
    this.rollT = 0;
    const vPlanHere = Math.max(10, this.plan.v[i]);
    this.dvTd = Math.max(0, (this._cur ? this._cur.v : vPlanHere) - vPlanHere);
    this.alt = -b.h; // a földön
    this.vsOff = 0;
    this._ev('touchdown', { ...this.landing });
  }

  /** A földetérés utáni kifutás: fékezés, a vonalra visszaállás, majd átadás a tervnek. */
  stepRollout(dtReal, dtSim, b, i) {
    this.rollT += dtSim;
    this.lat *= Math.exp(-dtSim / 3);
    this.psi *= Math.exp(-dtSim / 2);
    this.thr = 0;
    this.alt = -b.h;
    this.vsOff = 0;
    const vPlan = Math.max(8, this.plan.v[i]);
    const vAct = vPlan + this.dvTd * Math.exp(-this.rollT / 5);
    this._vRoll = vAct;
    return dtSim * vAct / vPlan;
  }

  _advise(b, i, ph, x = {}) {
    const a = this.advice;
    const cor = x.cor || this.corridor(i);
    a.W = cor.W; a.up = cor.up; a.down = cor.down;
    a.lat = this.lat; a.alt = this.alt;
    a.ex = clamp(-this.lat / cor.W, -1, 1);
    a.ey = clamp(this.alt < 0 ? -this.alt / cor.down : -this.alt / cor.up, -1, 1);
    a.tone = 'ok';
    const hAct = x.hAct ?? Math.max(0, b.h + this.alt);
    const g = (t, tone = 'ok') => { a.text = t; a.tone = tone; };
    const vAct = x.vAct ?? b.v;
    if (this.mode === 'ga') return g('Átstartolás: emelkedj, a gép egyenesen megy tovább.', 'alert');
    if (this.mode === 'rollout') return g('Fékezés a kifutón…', 'ok');
    if (!this.on && !this.ret) return g('Robotpilóta: a gép követi az útvonalat (P – kézi vezetés).', 'ok');
    if (!this.on && this.ret) return g('Visszatérés a robotpilótához…', 'ok');
    if (ph === PHASE.GATE || ph === PHASE.PUSHBACK || ph === PHASE.TAXI_OUT || ph === PHASE.HOLD) return g('Kézi mód: a gurulást a gép végzi, a felszállásnál te húzod fel.', 'ok');
    if (x.preLift) return b.v >= 0.85 * this.vr ? g('Húzd fel a gépet (W)!', 'warn') : g(`Gyorsulj: ${Math.round(0.85 * this.vr * 1.94384)} csomónál húzd fel (W). Most ${Math.round(b.v * 1.94384)}.`, 'ok');
    if (ph === PHASE.ROLL) return g('Gurulás a kifutón…', 'ok');
    const gearDown = this.gearDown;
    if (ph === PHASE.CLIMB && gearDown && hAct > 40) return g('Húzd be a futóművet (B).', 'warn');
    if (ph === PHASE.CLIMB && FLAP_LEVELS[this.flapLvl] > 0 && vAct > 108) return g('Húzd be a fékszárnyat (V, többször).', 'warn');
    if ((ph === PHASE.DESCENT || ph === PHASE.FINAL) && !gearDown && hAct < 650) return g('Engedd ki a futóművet (B)!', hAct < 250 ? 'alert' : 'warn');
    if ((ph === PHASE.FINAL || (ph === PHASE.DESCENT && hAct < 1200)) && FLAP_LEVELS[this.flapLvl] < 0.55 && hAct < 450) return g('Állítsd ki a fékszárnyat (V).', 'warn');
    const W = cor.W;
    if (Math.abs(this.lat) > 0.45 * W) return g(this.lat > 0 ? 'Fordulj balra: kisodródtál az útvonaltól jobbra.' : 'Fordulj jobbra: kisodródtál az útvonaltól balra.', Math.abs(this.lat) > 0.75 * W ? 'alert' : 'warn');
    if (this.alt > 0.45 * cor.up) return g('Süllyedj (S): az útvonalnál magasabban vagy.', this.alt > 0.75 * cor.up ? 'alert' : 'warn');
    if (this.alt < -0.45 * cor.down) return g('Emelkedj (W): az útvonalnál alacsonyabban vagy.', -this.alt > 0.75 * cor.down ? 'alert' : 'warn');
    if (ph === PHASE.FINAL && hAct < 35 && b.vs + this.vsOff < -2.2) return g('Húzd ki a süllyedést (W), puhán tedd le!', 'warn');
    if (ph === PHASE.FINAL) return g('Tartsd a segédvonalat: a gép a kifutó felé tart.', 'ok');
    if (ph === PHASE.ROLLOUT) return g('Tedd le a gépet (S).', 'warn');
    return g(this.thr > 0.08 ? 'Jó úton: a gáz felett vagy a terv sebessége.' : 'Jó úton vagy az útvonalon.', 'ok');
  }

  /** A terv mintájára (st) ráírja a kézi eltéréseket. A kimeneten a gép tényleges állapota. */
  apply(st) {
    this._cur = null;
    if (!this.active) { this.pitchS = this.rollS = null; this._cur = { lat: st.lat, lon: st.lon, hdg: st.hdg, h: st.h, v: st.v, vs: st.vs }; return false; }
    if (this.mode === 'ga' && this.ga) {
      const g = this.ga;
      st.lat = g.lat; st.lon = g.lon; st.hdg = g.hdg; st.h = g.h; st.v = g.v; st.vs = g.vs;
      st.pitch = clamp(Math.atan2(g.vs, g.v) * R2D + 6, 0, 18);
      st.roll = 0;
      st.phase = PHASE.FINAL;
      st.w = 1;
      const e = toENU(this.plan.arr.landingLat, this.plan.arr.landingLon, g.lat, g.lon);
      const rx = Math.sin(this.arrHdg * D2R), ry = Math.cos(this.arrHdg * D2R);
      st.uArr = e.e * rx + e.n * ry;
      st.dRem = Math.max(0, -st.uArr);
      this._cur = { lat: st.lat, lon: st.lon, hdg: st.hdg, h: st.h, v: st.v, vs: st.vs };
      return true;
    }
    const base = { pitch: st.pitch, roll: st.roll, hdg: st.hdg, v: st.v, vs: st.vs, h: st.h, phase: st.phase };
    const pre = this.alt <= -base.h + 1e-6 && !this.rotated && base.h > 0;
    if (Math.abs(this.lat) > 0.01) { const p = advance(st.lat, st.lon, st.hdg + 90, this.lat); st.lat = p.lat; st.lon = p.lon; }
    const ratio = 1 + this.thr;
    st.hdg = wrap360(base.hdg + this.psi);
    let h = Math.max(0, base.h + this.alt);
    const grounded = h <= 0.02 || (!this.rotated && (base.phase === PHASE.ROLL || base.phase === PHASE.CLIMB));
    if (grounded && (base.phase === PHASE.CLIMB || base.phase === PHASE.ROLL || this.mode === 'rollout')) h = 0;
    st.h = h;
    const ground = h <= 0.02;
    if (this.mode === 'rollout') st.v = this._vRoll ?? base.v;
    else if (this.vAct != null && !ground) st.v = this.vAct;
    else st.v = base.v * ratio;
    st.vs = ground ? 0 : base.vs * ratio + this.vsOff;
    const pitchT = ground ? (this.rotated ? base.pitch : 0) : base.pitch + Math.atan2(this.vsOff, Math.max(40, st.v)) * R2D;
    const rollT = ground ? 0 : base.roll + clamp(this._psiRate * 5, -22, 22) + clamp(this.psi * 0.4, -8, 8);
    if (this.pitchS == null) { this.pitchS = base.pitch; this.rollS = base.roll; }
    this.pitchS = approach(this.pitchS, pitchT, 0.7);
    this.rollS = approach(this.rollS, rollT, 0.9);
    st.pitch = this.pitchS;
    st.roll = this.rollS;
    if (this.mode === 'rollout') st.phase = PHASE.ROLLOUT;
    void pre;
    this._cur = { lat: st.lat, lon: st.lon, hdg: st.hdg, h: st.h, v: st.v, vs: st.vs };
    return true;
  }
}
