// Földi szolgálat a kapunál: tankautó, poggyászvonat, szalagos rakodó, vontató és dolgozók a Cesium jelenetben.
// Minden időpont a repülés órájához (simT) kötött, így ugráskor és időgyorsításkor is helyes. A járművek a kapu keretében mozognak,
// a hátratoláskor a vontató ténylegesen a géphez kapcsolva halad vele. Indulás előtt a járművek és emberek elmennek a gép útjából.
import * as Cesium from 'cesium';
import { tugModel, fuelTruckModel, baggageTractorModel, baggageCartModel, beltLoaderModel, personModel, PIVOTS } from './groundModels.js';
import { pivotRotation } from './glbBuilder.js';
import { PHASE } from './sim.js';

const R2D = 180 / Math.PI;
const D2R = Math.PI / 180;

const SPEC = {
  a320: { tip: 18.8, nose: 13.9, fwd: 7.8, aft: -6.2, halfW: 2.0, ref: [-0.5, 7.5, 3.1], beltTipZ: 2.0 },
  a380: { tip: 36.35, nose: 28.1, fwd: 18, aft: -16, halfW: 3.6, ref: [-8, 14, 4.6], beltTipZ: 3.0 },
  b777: { tip: 36.95, nose: 29.3, fwd: 18, aft: -16, halfW: 3.1, ref: [-9, 13, 5.0], beltTipZ: 2.6 },
};

const smooth = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

/** Töröttvonal ívhosszal. */
class Poly {
  constructor(pts) {
    this.p = pts;
    this.c = [0];
    for (let i = 1; i < pts.length; i++) this.c.push(this.c[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    this.len = this.c[this.c.length - 1];
  }

  pos(s) {
    const p = this.p;
    if (s <= 0) { const d = this._dir(0); return [p[0][0] + d[0] * s, p[0][1] + d[1] * s]; }
    if (s >= this.len) { const d = this._dir(p.length - 2); return [p[p.length - 1][0] + d[0] * (s - this.len), p[p.length - 1][1] + d[1] * (s - this.len)]; }
    let i = 1;
    while (this.c[i] < s) i++;
    const t = (s - this.c[i - 1]) / (this.c[i] - this.c[i - 1]);
    return [lerp(p[i - 1][0], p[i][0], t), lerp(p[i - 1][1], p[i][1], t)];
  }

  _dir(i) {
    const a = this.p[i], b = this.p[i + 1];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  }

  /** Haladási irány (rad) az s pontban, kissé előre- és hátranézve (a sarkok lekerekednek). */
  yaw(s) {
    const a = this.pos(s - 0.9), b = this.pos(s + 0.9);
    return Math.atan2(b[1] - a[1], b[0] - a[0]);
  }
}

/** Megtett út gyorsulás–állandó sebesség profillal. */
const dist = (d, vmax, acc) => {
  if (d <= 0) return 0;
  const ta = vmax / acc;
  return d < ta ? 0.5 * acc * d * d : 0.5 * vmax * ta + vmax * (d - ta);
};

let _blobs = new Map();
async function loadModel(scene, key, buildFn) {
  let url = _blobs.get(key);
  if (!url) { url = URL.createObjectURL(new Blob([buildFn()], { type: 'model/gltf-binary' })); _blobs.set(key, url); }
  const m = await Cesium.Model.fromGltfAsync({ url, forwardAxis: Cesium.Axis.X, shadows: Cesium.ShadowMode.DISABLED, incrementallyLoadTextures: false, releaseGltfJson: true });
  scene.primitives.add(m);
  return m;
}

export class GroundOps {
  /**
   * @param {{scene:any, plan:object, typeId:string, env:any, getGround:()=>number}} o
   */
  constructor(o) {
    this.scene = o.scene;
    this.plan = o.plan;
    this.env = o.env;
    this.getGround = o.getGround;
    this.S = SPEC[o.typeId] || SPEC.a320;
    const plan = o.plan;
    const dt = plan.dt || 1;
    this.tPush = Math.max(30, plan.pushIndex * dt);
    // a hátratolás végének időpontja (az utolsó mozgó mintától)
    let last = plan.pushIndex;
    for (let i = plan.pushIndex; i < plan.n && plan.phase[i] === PHASE.PUSHBACK; i++) if (Math.abs(plan.v[i]) > 0.05) last = i;
    this.tPushEnd = (last + 1) * dt;
    const ti = plan.phase.findIndex((p, i) => i > plan.pushIndex && p === PHASE.TAXI_OUT);
    this.tTaxi = (ti < 0 ? last + 10 : ti) * dt;
    this.k = Math.min(1, this.tPush / 50); // a gyorsabb kapuhold esetén sűrítjük az ütemezést
    this.lat0 = plan.lat[0];
    this.lon0 = plan.lon[0];
    this.hdg0 = plan.hdg[0];
    this.actors = [];
    this.created = false;
    this.creating = false;
    this.done = false;
    this.G = new Cesium.Matrix4();
    this.M = new Cesium.Matrix4();
    this.tmpA = new Cesium.Cartesian3();
    this.hpr = new Cesium.HeadingPitchRoll();
    this.hose = null;
    this._build();
  }

  _gx(lat, lon) {
    const dN = (lat - this.lat0) * 111320;
    const dE = (lon - this.lon0) * 111320 * Math.cos(this.lat0 * D2R);
    const h = this.hdg0 * D2R;
    return [dE * Math.sin(h) + dN * Math.cos(h), -dE * Math.cos(h) + dN * Math.sin(h)];
  }

  // ---------------------------------------------------------------- forgatókönyv
  _build() {
    const S = this.S, k = this.k;
    const T = (v) => v * k;
    const A = this.actors;
    const noseTug = S.nose + 5.5;
    this.noseTug = noseTug;
    // szalagos rakodó: a bal oldali ajtó felé (60°), hátrafelé tolat el
    const D = [S.fwd, -(S.halfW + 0.25)];
    const bp = [D[0] - 2.73, D[1] - 4.72];
    const beltPath = new Poly([bp, [bp[0] - 0.5 * 24, bp[1] - 0.866 * 24]]);
    A.push({ id: 'belt', kind: 'veh', build: () => beltLoaderModel(S.beltTipZ), key: 'belt' + S.beltTipZ, path: beltPath, t0: T(9), vmax: 1.6, acc: 0.6, rev: true, base: 60 * D2R });
    // poggyászvonat (hátrafelé néz, a kocsik mögötte)
    const tr = [S.aft - 2.5, -(S.halfW + 3.4)];
    const trainPath = new Poly([tr, [tr[0] - 12, tr[1]], [tr[0] - 26, tr[1] - 8], [tr[0] - 44, tr[1] - 28]]);
    A.push({ id: 'tractor', kind: 'veh', build: baggageTractorModel, key: 'tractor', path: trainPath, t0: T(11), vmax: 3.2, acc: 0.9, off: 0 });
    [3.9, 7.7, 11.5].forEach((o, i) => A.push({ id: 'cart' + i, kind: 'veh', build: () => baggageCartModel(i === 2 ? 9 : 14, i + 2), key: 'cart' + i, path: trainPath, t0: T(11), vmax: 3.2, acc: 0.9, off: o, cart: true }));
    // tankautó (hátrafelé néz: a szivattyúoldal a gép felé), tömlővel a szárnyhoz
    const tc = [S.ref[0] - 3.7 + 1.0, -(S.ref[1] + 3.6)];
    const tankPath = new Poly([tc, [tc[0] - 10, tc[1]], [tc[0] - 24, tc[1] - 8], [tc[0] - 40, tc[1] - 26]]);
    A.push({ id: 'tank', kind: 'veh', build: fuelTruckModel, key: 'fuel', path: tankPath, t0: T(20), vmax: 3.2, acc: 0.8 });
    this.tank = { c: tc, t0: T(20), hoseOff: T(16) };
    // vontató: a gép orra felé közelít, majd tolja a gépet, végül elhúzódik
    const tugPath = new Poly([[noseTug + 36, 16], [noseTug + 16, 0.5], [noseTug, 0]]);
    A.push({ id: 'tug', kind: 'tug', build: tugModel, key: 'tug', path: tugPath, tArrive: this.tPush - T(5), vmax: 3.0, acc: 0.8 });
    this.tugPathEnd = tugPath;
    // emberek
    const P = (id, opts, fn) => A.push({ id, kind: 'person', build: () => personModel(opts), key: 'p' + id, eval: fn });
    const walk = (a, b, t0, t1, t) => { const u = Math.max(0, Math.min(1, (t - t0) / (t1 - t0))); return { x: lerp(a[0], b[0], u), y: lerp(a[1], b[1], u), moving: u > 0 && u < 1, yaw: Math.atan2(b[1] - a[1], b[0] - a[0]), done: u >= 1 }; };
    // a fúvókás tankoló
    const fuelerA = [tc[0] + 2.6, tc[1] + 2.3], fuelerB = [tc[0] - 3.3, tc[1] + 2.4];
    P('fueler', { vest: 0xf26b0f, skin: 0xb98363 }, (t) => {
      if (t < T(15.5)) return { x: fuelerA[0], y: fuelerA[1], yaw: -Math.PI / 2, moving: false };
      const w = walk(fuelerA, fuelerB, T(15.5), T(19.5), t);
      return { ...w, hide: w.done };
    });
    // rakodó a szalagnál
    const loadA = [bp[0] + 3.6, bp[1] + 0.6], loadB = [bp[0] - 1.3, bp[1] - 0.5];
    P('loader', { vest: 0xd6e400, skin: 0xd6a98a }, (t) => {
      if (t < T(7)) return { x: loadA[0], y: loadA[1], yaw: 60 * D2R, moving: false, work: true };
      const w = walk(loadA, loadB, T(7), T(10), t);
      return { ...w, hide: w.done };
    });
    // poggyászos a vonatnál
    const hA = [tr[0] + 12.9, tr[1] + 1.6], hB = [tr[0] + 0.2, tr[1] + 1.4];
    P('handler', { vest: 0xf26b0f, skin: 0x8d5a3d, hat: 0x1c4f9c }, (t) => {
      if (t < T(7)) return { x: hA[0], y: hA[1], yaw: Math.PI, moving: false, work: true };
      const w = walk(hA, hB, T(7), T(11), t);
      return { ...w, hide: w.done };
    });
    // vontatós (tolóvezető): a vontatóval érkezik, a géppel megy, majd elmegy
    P('marshal', { vest: 0xf26b0f, skin: 0xc79a7a, hat: 0xf2f2f2 }, (t, ctx) => this._marshal(t, ctx));
  }

  _tugEval(t, ctx) {
    const a = this.actors.find((x) => x.id === 'tug');
    const T = (v) => v * this.k;
    const poly = a.path;
    const t1 = a.tArrive;
    const D = dist(t1 - t, a.vmax, a.acc); // a hátralévő út
    if (t <= this.tPush - 0.01 && ctx.ph === PHASE.GATE) {
      const s = Math.max(0, poly.len - D);
      const p = poly.pos(s);
      return { x: p[0], y: p[1], yaw: poly.yaw(Math.min(s, poly.len)), moving: s < poly.len - 0.05, hide: t < t1 - (poly.len / a.vmax + a.vmax / a.acc + 2) };
    }
    if (ctx.ph === PHASE.PUSHBACK && t < this.tPushEnd + T(1)) {
      return { x: ctx.px + this.noseTug, y: ctx.py, yaw: Math.PI, moving: Math.abs(ctx.v) > 0.05, push: true };
    }
    if (t < this.tPush) return { x: this.noseTug, y: 0, yaw: Math.PI, hide: false };
    // leválás után: tolatva elhúzódik balra (a gép tényleges megállási helyétől)
    if (this.handX == null) this.handX = ctx.px;
    const x0 = this.handX + this.noseTug;
    const tp = new Poly([[x0, 0], [x0 + 7, 5], [x0 + 20, 20], [x0 + 34, 44]]);
    const d = dist(t - (this.tPushEnd + T(1.5)), 2.6, 0.7);
    return { x: tp.pos(d)[0], y: tp.pos(d)[1], yaw: tp.yaw(d) + Math.PI, moving: d > 0, hide: d > tp.len, rev: true };
  }

  _marshal(t, ctx) {
    const T = (v) => v * this.k;
    const ta = this.actors.find((x) => x.id === 'tug');
    const arr = ta.tArrive;
    if (ctx.ph === PHASE.GATE) {
      const tug = this._tugEval(t, ctx);
      const standY = 2.9;
      if (tug.hide) return { x: this.noseTug + 36, y: 18.5, yaw: Math.PI, hide: true };
      return { x: tug.x + 0.8, y: tug.y + standY, yaw: Math.PI, moving: tug.moving, hide: false, wave: !tug.moving && t > this.tPush - T(9) };
    }
    if (ctx.ph === PHASE.PUSHBACK && t < this.tPushEnd + T(1)) {
      return { x: ctx.px + this.noseTug + 0.8, y: ctx.py + 2.9, yaw: Math.PI, moving: Math.abs(ctx.v) > 0.05 };
    }
    // a leválasztás után a gép szárnyvége felől elsétál
    if (this.handX == null) this.handX = ctx.px;
    const x0 = this.handX + this.noseTug + 0.8;
    const t0 = this.tPushEnd + T(2.0);
    const d = Math.max(0, (t - t0) * 1.4);
    const poly = new Poly([[x0, 2.9], [x0 + 2, 12], [x0 + 6, 30]]);
    const p = poly.pos(d);
    return { x: p[0], y: p[1], yaw: poly.yaw(d), moving: d > 0, hide: d > poly.len };
  }

  // ---------------------------------------------------------------- betöltés
  async ensure() {
    if (this.created || this.creating) return;
    this.creating = true;
    try {
      await Promise.all(this.actors.map(async (a) => {
        a.model = await loadModel(this.scene, a.key, a.build);
        a.model.show = false;
        if (this.env) this.env.extra.push(a.model);
        if (a.kind === 'person') a.phase0 = Math.random() * 6;
      }));
      this.created = true;
      this.hose = this.scene.primitives.add(new Cesium.PolylineCollection());
      this.hoseLine = this.hose.add({ positions: [new Cesium.Cartesian3(), new Cesium.Cartesian3()], width: 5, material: Cesium.Material.fromType('Color', { color: Cesium.Color.fromCssColorString('#16181b') }), show: false });
    } catch (e) {
      console.warn('A földi szolgálat nem töltődött be:', e.message || e);
      this.done = true;
    }
    this.creating = false;
  }

  destroy() {
    for (const a of this.actors) if (a.model) { this.scene.primitives.remove(a.model); const i = this.env?.extra.indexOf(a.model); if (i >= 0) this.env.extra.splice(i, 1); a.model = null; }
    if (this.hose) this.scene.primitives.remove(this.hose);
    this.hose = null;
    this.done = true;
  }

  // ---------------------------------------------------------------- képkockánként
  /**
   * @param {number} simT a repülés órája (mp)
   * @param {{lat:number,lon:number,v:number,phase:number}} st a gép állapota
   * @param {number} groundH a kapu talajmagassága (m)
   * @param {boolean} show
   */
  update(simT, st, groundH, show) {
    if (this.done) return;
    const ph = st.phase;
    // a gép elindult és elhagyta a helyet: a jelenetet lebontjuk
    if (simT > this.tTaxi + 30 || ph === PHASE.CLIMB || ph === PHASE.CRUISE || ph === PHASE.DESCENT || ph === PHASE.FINAL) { if (this.created) this.destroy(); else this.done = true; return; }
    if (!this.created) { this.ensure(); return; }
    // a gép helye a kapu keretében
    const [px, py] = this._gx(st.lat, st.lon);
    const ctx = { ph, px, py, v: st.v };
    // kapu-keret (kelet-észak-fel, a gép irányába forgatva)
    Cesium.Cartesian3.fromDegrees(this.lon0, this.lat0, groundH, Cesium.Ellipsoid.WGS84, this.tmpA);
    this.hpr.heading = Cesium.Math.toRadians(this.hdg0 - 90);
    this.hpr.pitch = 0;
    this.hpr.roll = 0;
    Cesium.Transforms.headingPitchRollToFixedFrame(this.tmpA, this.hpr, Cesium.Ellipsoid.WGS84, Cesium.Transforms.eastNorthUpToFixedFrame, this.G);
    const T = (v) => v * this.k;
    const put = (a, x, y, yaw) => {
      Cesium.Matrix4.fromRotationTranslation(Cesium.Matrix3.fromRotationZ(yaw), new Cesium.Cartesian3(x, y, 0), this.M);
      Cesium.Matrix4.multiplyTransformation(this.G, this.M, a.model.modelMatrix);
    };
    const vehPose = {};
    for (const a of this.actors) {
      if (!a.model) continue;
      let r = null;
      if (a.kind === 'veh') {
        const d = dist(simT - a.t0, a.vmax, a.acc);
        const s = Math.max(0, d) - (a.off || 0);
        const p = a.path.pos(s);
        const yaw0 = a.path.yaw(s);
        // a poggyászkocsik a vezetőt követik; a szalagos rakodó végig a kezdő irányába néz
        const yaw = a.rev ? a.base : a.base != null ? yaw0 + a.base : yaw0;
        r = { x: p[0], y: p[1], yaw, hide: d - (a.off || 0) > a.path.len + 2 };
      } else if (a.kind === 'tug') {
        r = this._tugEval(simT, ctx);
      } else {
        r = a.eval(simT, ctx);
      }
      if (!r) continue;
      a.model.show = show && !r.hide;
      if (a.model.show) {
        put(a, r.x, r.y, r.yaw);
        vehPose[a.id] = r;
        if (a.kind === 'person') this._animatePerson(a, r, simT);
      }
    }
    this._hose(simT, show, vehPose);
  }

  _animatePerson(a, r, simT) {
    if (!a.nodes && a.model.ready) {
      const g = (n) => a.model.getNode(n);
      a.nodes = { labL: g('labL'), labR: g('labR'), karL: g('karL'), karR: g('karR') };
    }
    if (!a.nodes) return;
    const M = Cesium.Matrix4;
    if (!a._m) a._m = new M();
    const walking = r.moving;
    let ph = 0;
    if (walking) {
      a.stride = (a.stride || a.phase0 || 0) + 0.033 * 5.2;
      ph = a.stride;
    }
    const amp = walking ? 0.55 : 0;
    const aArm = walking ? 0.45 : 0.04 + (r.work ? 0.25 * Math.sin(simT * 2 + a.phase0) : 0);
    const wave = r.wave ? -2.3 + 0.35 * Math.sin(simT * 5) : null;
    const set = (n, pivot, ang) => { if (n) n.matrix = M.fromArray(pivotRotation(pivot, 'y', ang), 0, a._m); };
    set(a.nodes.labL, PIVOTS.labL, amp * Math.sin(ph));
    set(a.nodes.labR, PIVOTS.labR, -amp * Math.sin(ph));
    set(a.nodes.karL, PIVOTS.karL, -aArm * Math.sin(ph));
    set(a.nodes.karR, PIVOTS.karR, wave != null ? wave : aArm * Math.sin(ph));
  }

  _hose(simT, show, poses) {
    if (!this.hoseLine) return;
    const tk = this.actors.find((x) => x.id === 'tank');
    const p = poses.tank;
    const on = show && p && simT < this.tank.hoseOff && tk?.model?.show;
    this.hoseLine.show = !!on;
    if (!on) return;
    // a tömlő a tankautó dobjától a szárny alsó csatlakozójáig, lógással
    const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
    const reel = [p.x + c * -3.7 - s * -1.15, p.y + s * -3.7 + c * -1.15, 1.35];
    const wing = [this.S.ref[0], this.S.ref[1], this.S.ref[2]];
    // a bal oldali (jobb szárny) csatlakozó y előjele: a vonat és a rakodók a jobb (−y) oldalon vannak
    wing[1] = -wing[1];
    const pts = [];
    const N = 12;
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      const z = Math.max(0.2, lerp(reel[2], wing[2], u) - 1.6 * Math.sin(Math.PI * u));
      const L = Cesium.Matrix4.multiplyByPoint(this.G, new Cesium.Cartesian3(lerp(reel[0], wing[0], u), lerp(reel[1], wing[1], u), z), new Cesium.Cartesian3());
      pts.push(L);
    }
    this.hoseLine.positions = pts;
  }
}
