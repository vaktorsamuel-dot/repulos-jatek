// A gép kiegészítő elemei, amik az amvlab modellben nincsenek (az egybefüggő háló futóművet és mozgó felületeket nem tartalmaz):
// kódból épített futómű (be- és kihúzható), fékszárnyak (flap) és szárnyél-lécek (slat), valamint a külső fények.
// A méretek a három modell mérésén alapulnak (a mért szárnyél, hasmagasság, hajtómű-alsó pont); a fények helye becsült.
import * as Cesium from 'cesium';
import { GlbBuilder, pivotRotation } from './glbBuilder.js';
import { PHASE } from './sim.js';

// A modell alját (hajtómű alja) ennyivel emeljük a talaj fölé, hogy a futómű és a hajtóművek között legyen hely.
export const LIFT = { a320: 0.7, a380: 1.6, b777: 1.0 };

// méterben, a gép keretében (x előre, y balra, z fel a talajtól; a hajtómű-aljból számított magasságokhoz a lift hozzáadva)
const SPEC = {
  a320: {
    noseX: 13.9, noseHinge: 2.5, noseWheelR: 0.31, noseTrack: 0.2,
    mains: [{ x: 1.2, y: 3.8, hinge: 3.05, r: 0.57, axles: 1, spacing: 0, w: 0.42, track: 0.32 }],
    // szárny: hátsó él (x a |y| függvényében) és a szárnyfelület magassága; a mért pontok között lineáris
    te: [[1.9, 0.2], [17.5, -3.0]], up: [[1.9, 2.4], [17.5, 4.1]], le: [[1.9, 6.3], [17.5, -3.7]],
    flaps: [[2.6, 7.0, 1.5], [7.6, 13.4, 1.3]], slats: [[3.4, 16.2, 0.9]],
    maxFlapDeg: 36, wingZ: 0.7,
    lights: { tipX: -3.9, tipY: 17.55, tipZ: 4.8, tailX: -19.0, tailZ: 4.0, bTop: [4, 0, 6.4], bBot: [3, 0, 1.8], land: [4.8, 3.2, 2.6], taxi: [14.2, 0, 1.4] },
  },
  a380: {
    noseX: 28.1, noseHinge: 3.9, noseWheelR: 0.55, noseTrack: 0.36,
    mains: [
      { x: -2.0, y: 6.2, hinge: 4.9, r: 0.7, axles: 2, spacing: 1.6, w: 0.5, track: 0.42 },
      { x: -5.4, y: 2.4, hinge: 3.1, r: 0.7, axles: 3, spacing: 1.7, w: 0.5, track: 0.42, body: true },
    ],
    te: [[4.3, -1.3], [6.4, -4.3], [25, -10.6], [40, -12.4]], up: [[4.3, 3.6 + 1.6], [40, 5.1 + 1.6]], le: [[4.3, 14.7], [40, -15.6]],
    flaps: [[7.0, 21.0, 2.6], [22.5, 36.0, 2.2]], slats: [[8, 38, 1.4]],
    maxFlapDeg: 34, wingZ: 1.6,
    lights: { tipX: -13.8, tipY: 39.9, tipZ: 7.4, tailX: -36.2, tailZ: 7.8, bTop: [8, 0, 11.1], bBot: [0, 0, 2.75], land: [11.5, 9, 4.3], taxi: [28.4, 0, 1.6] },
  },
  b777: {
    noseX: 29.3, noseHinge: 3.8, noseWheelR: 0.48, noseTrack: 0.3,
    mains: [{ x: -2.2, y: 5.5, hinge: 5.9, r: 0.67, axles: 3, spacing: 1.4, w: 0.46, track: 0.4 }],
    te: [[3.9, -3.4], [14, -3.4], [37, -13.2]], up: [[4, 5.9], [7, 6.1], [17, 7.0], [25, 7.9], [36, 9.6]], le: [[3.9, 11.6], [38.3, -12.2]],
    flaps: [[4.4, 14.0, 2.3], [15.0, 29.0, 1.9]], slats: [[5, 32, 1.1]],
    maxFlapDeg: 34, wingZ: 1.0,
    lights: { tipX: -13.5, tipY: 37.8, tipZ: 10.8, tailX: -36.8, tailZ: 8.0, bTop: [6, 0, 11.4], bBot: [0, 0, 3.0], land: [12, 6.5, 4.9], taxi: [29.3, 0, 1.6] },
  },
};

const interp = (tab, z) => {
  if (z <= tab[0][0]) return tab[0][1];
  for (let i = 1; i < tab.length; i++) if (z <= tab[i][0]) { const t = (z - tab[i - 1][0]) / (tab[i][0] - tab[i - 1][0]); return tab[i - 1][1] + t * (tab[i][1] - tab[i - 1][1]); }
  return tab[tab.length - 1][1];
};

function buildGlb(typeId) {
  const S = SPEC[typeId];
  const b = new GlbBuilder();
  const steel = b.mat(0x62686e, { metal: 0.85, rough: 0.4 });
  const chrome = b.mat(0xcfd4d9, { metal: 1, rough: 0.18 });
  const tyre = b.mat(0x131518, { metal: 0, rough: 0.95 });
  const hub = b.mat(0xa9afb5, { metal: 0.9, rough: 0.35 });
  const dark = b.mat(0x2a2d31, { metal: 0.4, rough: 0.6 });
  const white = b.mat(0xd9dde2, { metal: 0.3, rough: 0.45 });
  const wheelPair = (p, x, y, z, r, w, track) => {
    for (const s of [1, -1]) {
      const yy = y + s * track;
      p.cyl('y', x, yy, z, r, w, tyre, { seg: 20 });
      p.cyl('y', x, yy + s * w * 0.02, z, r * 0.62, w * 1.02, hub, { seg: 14 });
      p.cyl('y', x, yy + s * w * 0.04, z, r * 0.2, w * 1.02, steel, { seg: 8 });
    }
  };
  // orrfutó
  const n = b.node('gearNose');
  const nzAxle = S.noseWheelR;
  n.cyl('z', S.noseX, 0, (S.noseHinge + nzAxle) / 2 + 0.1, 0.1, S.noseHinge - nzAxle - 0.1, steel, { seg: 12 });
  n.cyl('z', S.noseX, 0, nzAxle + 0.45, 0.075, 0.9, chrome, { seg: 12 });
  n.box(S.noseX + 0.12, 0, nzAxle + 0.75, 0.1, 0.12, 0.5, dark, [0, 20, 0]); // csuklós kar
  n.cyl('y', S.noseX, 0, nzAxle, 0.045, S.noseTrack * 2 + 0.1, steel, { seg: 8 });
  wheelPair(n, S.noseX, 0, nzAxle, S.noseWheelR, 0.26, S.noseTrack);
  n.box(S.noseX - 0.9, 0, S.noseHinge - 0.4, 0.07, 0.07, 1.2, steel, [0, -26, 0]); // behúzó rúd
  // főfutók (bal/jobb): nevek gearL0/R0 …
  const mains = [];
  S.mains.forEach((m, i) => {
    for (const s of [1, -1]) {
      const name = `gear${s > 0 ? 'L' : 'R'}${i}`;
      const g = b.node(name);
      const y = s * m.y;
      const bogieLen = (m.axles - 1) * m.spacing;
      const axleZ = m.r;
      const legTop = m.hinge, legBot = axleZ + (m.axles > 1 ? 0.35 : 0.2);
      g.cyl('z', m.x, y, (legTop + legBot) / 2, 0.14, legTop - legBot, steel, { seg: 12 });
      g.cyl('z', m.x, y, legBot + 0.55, 0.095, 1.1, chrome, { seg: 12 });
      g.box(m.x - 0.18, y, (legTop + legBot) / 2 + 0.3, 0.1, 0.1, 1.2, dark, [0, 8, 0]);
      g.box(m.x + 0.4, y, legTop - 0.45, 0.07, 0.07, 1.0, steel, [0, 22, 0]); // oldalmerevítő
      if (m.axles > 1) g.box(m.x, y, axleZ + 0.15, bogieLen + 0.5, 0.2, 0.2, dark); // forgóvázgerenda
      for (let a = 0; a < m.axles; a++) {
        const ax = m.x + (a - (m.axles - 1) / 2) * m.spacing;
        g.cyl('y', ax, y, axleZ, 0.06, m.track * 2 + 0.1, steel, { seg: 8 });
        wheelPair(g, ax, y, axleZ, m.r, m.w, m.track);
      }
      mains.push({ name, s, x: m.x, y, hinge: m.hinge, body: !!m.body });
    }
  });
  // fékszárnyak és lécek mindkét szárnyon
  const flaps = [];
  const plate = (p, s, z0, z1, ch, xFn, zMid, thick) => {
    const y0 = s * z0, y1 = s * z1;
    const xa0 = xFn(z0), xa1 = xFn(z1);
    // felülnézeti sokszög: elöl az él (xa), hátul ch-val mögötte; a bal és jobb oldal tükör: a sorrend az óramutatóval ellentétes legyen
    let pts = [[xa0, y0], [xa0 - ch, y0], [xa1 - ch, y1], [xa1, y1]];
    if (s < 0) pts = pts.reverse();
    const mid = (interp(S.up, (z0 + z1) / 2) + (typeId === 'a320' ? S.wingZ : 0)) + zMid;
    p.plate(pts, mid - thick / 2, mid + thick / 2, white);
    return { mid };
  };
  S.flaps.forEach(([z0, z1, ch], i) => {
    for (const s of [1, -1]) {
      const name = `flap${s > 0 ? 'L' : 'R'}${i}`;
      const p = b.node(name);
      plate(p, s, z0, z1, ch, (z) => interp(S.te, z), -0.05, 0.07);
      const a0 = [interp(S.te, z0), s * z0], a1 = [interp(S.te, z1), s * z1];
      flaps.push({ name, kind: 'flap', s, ch, pivot: [(a0[0] + a1[0]) / 2, (a0[1] + a1[1]) / 2, interp(S.up, (z0 + z1) / 2) + (typeId === 'a320' ? S.wingZ : 0) - 0.05], axis: [a1[0] - a0[0], a1[1] - a0[1], 0] });
    }
  });
  S.slats.forEach(([z0, z1, ch], i) => {
    for (const s of [1, -1]) {
      const name = `slat${s > 0 ? 'L' : 'R'}${i}`;
      const p = b.node(name);
      // a léc a szárny elülső éle mögött indul (belül), előrefelé csúszik
      const xf = (z) => interp(S.le, z);
      const y0 = s * z0, y1 = s * z1;
      let pts = [[xf(z0) + ch, y0], [xf(z0), y0], [xf(z1), y1], [xf(z1) + ch, y1]];
      if (s < 0) pts = pts.reverse();
      const mid = interp(S.up, (z0 + z1) / 2) + (typeId === 'a320' ? S.wingZ : 0) - 0.02;
      p.plate(pts, mid - 0.04, mid + 0.04, white);
      const a0 = [xf(z0), s * z0], a1 = [xf(z1), s * z1];
      flaps.push({ name, kind: 'slat', s, ch, pivot: [(a0[0] + a1[0]) / 2, (a0[1] + a1[1]) / 2, mid], axis: [a1[0] - a0[0], a1[1] - a0[1], 0] });
    }
  });
  return { glb: b.build(), mains, flaps };
}

const smooth = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };

let glowTex = null;
function glowImage() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.18, 'rgba(255,255,255,0.85)');
  gr.addColorStop(0.45, 'rgba(255,255,255,0.22)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  glowTex = c;
  return c;
}

export class AircraftParts {
  /** @param {string} typeId 'a320' | 'a380' | 'b777' */
  static async create(scene, typeId) {
    const o = new AircraftParts();
    o.typeId = typeId;
    o.S = SPEC[typeId];
    o.scene = scene;
    const built = buildGlb(typeId);
    o.mainsInfo = built.mains;
    o.flapInfo = built.flaps;
    const url = URL.createObjectURL(new Blob([built.glb], { type: 'model/gltf-binary' }));
    o.model = await Cesium.Model.fromGltfAsync({ url, forwardAxis: Cesium.Axis.X, shadows: Cesium.ShadowMode.DISABLED, incrementallyLoadTextures: false, releaseGltfJson: true });
    scene.primitives.add(o.model);
    o.nodes = null;
    o.gear = 1; // 1 = kinn
    o.flap = 0; // 0…1
    o.simPrev = null;
    o._tmp = new Cesium.Cartesian3();
    o._m = new Cesium.Matrix4();
    // fények: ragyogó pontok (a modell fölött, mélységteszttel)
    o.bb = scene.primitives.add(new Cesium.BillboardCollection({ scene }));
    const L = o.S.lights;
    const mk = (id, kind, pos, color, size) => ({ id, kind, pos, color: Cesium.Color.fromCssColorString(color), size, b: o.bb.add({ image: glowImage(), position: new Cesium.Cartesian3(), color: Cesium.Color.TRANSPARENT, scale: size, scaleByDistance: new Cesium.NearFarScalar(20, 1, 2500, 0.45), disableDepthTestDistance: 0, show: false }) });
    o.lights = [
      mk('navL', 'nav', [L.tipX, L.tipY, L.tipZ], '#ff2a1a', 0.55),
      mk('navR', 'nav', [L.tipX, -L.tipY, L.tipZ], '#25ff5a', 0.55),
      mk('navT', 'nav', [L.tailX, 0, L.tailZ], '#fff4e0', 0.5),
      mk('strL', 'strobe', [L.tipX - 0.5, L.tipY, L.tipZ], '#ffffff', 1.1),
      mk('strR', 'strobe', [L.tipX - 0.5, -L.tipY, L.tipZ], '#ffffff', 1.1),
      mk('strT', 'strobe', [L.tailX + 0.3, 0, L.tailZ + 0.4], '#ffffff', 0.9),
      mk('bcnT', 'beacon', L.bTop, '#ff2020', 1.0),
      mk('bcnB', 'beacon', L.bBot, '#ff2020', 1.0),
      mk('lndL', 'landing', [L.land[0], L.land[1], L.land[2]], '#fff8e8', 1.7),
      mk('lndR', 'landing', [L.land[0], -L.land[1], L.land[2]], '#fff8e8', 1.7),
      mk('txi', 'taxi', L.taxi, '#fff8e8', 1.0),
    ];
    o.clock = 0;
    o.glow = 1; // nappal halványabb
    return o;
  }

  _bind() {
    if (this.nodes || !this.model.ready) return;
    const g = (n) => this.model.getNode(n);
    this.nodes = { nose: g('gearNose'), mains: this.mainsInfo.map((m) => ({ ...m, node: g(m.name) })), flaps: this.flapInfo.map((f) => ({ ...f, node: g(f.name) })) };
  }

  /**
   * Célértékek a repülés fázisából. A futómű és a fékszárny mozgása szimulációs időben történik (időgyorsításnál is követhető).
   * @param {{phase:number,h:number,v:number}} st
   */
  update(frame, st, simT, daylight, show) {
    this.model.show = show;
    this.bb.show = show;
    if (!show) return;
    const dtSim = this.simPrev == null ? 0 : simT - this.simPrev;
    this.simPrev = simT;
    this.clock += Math.max(0, Math.min(0.2, dtSim > 0 ? Math.min(dtSim, 0.1) : 0.033));
    const snap = dtSim < 0 || dtSim > 20 || dtSim === 0 && this.nodes == null;
    // ---- célértékek
    const ph = st.phase, h = st.h, v = st.v;
    let gearT = 1, flapT = 0;
    if (ph === PHASE.CLIMB) { gearT = 1 - smooth((h - 6) / 100); flapT = 0.55 * (1 - smooth((v - 88) / 40)); }
    else if (ph === PHASE.CRUISE) { gearT = 0; flapT = 0; }
    else if (ph === PHASE.DESCENT || ph === PHASE.FINAL) { gearT = 1 - smooth((h - 330) / 120); flapT = 1 - smooth((v - 74) / 50); if (h > 1500) flapT = 0; }
    else if (ph === PHASE.ROLL) flapT = 0.55;
    else if (ph === PHASE.HOLD) flapT = 0.55;
    else if (ph === PHASE.ROLLOUT) flapT = 1;
    else flapT = 0;
    // kézi vezetésnél a játékos B / V billentyűje adja a célértéket (a mozgás valós időben, ugyanolyan sebességgel)
    let dtMove = Math.max(0, dtSim);
    if (this.override) {
      gearT = this.override.gear ? 1 : 0;
      flapT = this.override.flap;
      dtMove = dtSim > 0 ? Math.min(dtSim, 0.1) : 0.033;
    }
    const rateG = snap ? 9 : dtMove / 9; // ~9 mp a futómű mozgása
    const rateF = snap ? 9 : dtMove / 14;
    const gt = 1 - gearT; // retract cél (0 kinn, 1 bent)
    const cur = 1 - this.gear;
    const nr = cur + Math.max(-rateG, Math.min(rateG, gt - cur));
    this.gear = 1 - nr;
    this.flap += Math.max(-rateF, Math.min(rateF, flapT - this.flap));
    // ---- csomópontok
    this._bind();
    if (this.nodes) this._poseNodes(nr);
    // ---- fények
    this._lights(frame, ph, h, v, daylight);
  }

  _poseNodes(retract) {
    const S = this.S;
    const M = Cesium.Matrix4;
    const hide = retract > 0.985;
    const n = this.nodes.nose;
    if (n) {
      n.show = !hide;
      if (!hide) n.matrix = M.fromArray(pivotRotation([S.noseX, 0, S.noseHinge + 0.25], 'y', (-retract * 98 * Math.PI) / 180), 0, this._m);
    }
    for (const m of this.nodes.mains) {
      if (!m.node) continue;
      m.node.show = !hide;
      if (hide) continue;
      const ang = (-m.s * retract * 96 * Math.PI) / 180;
      m.node.matrix = M.fromArray(pivotRotation([m.x, m.y * (m.body ? 0.55 : 0.8), m.hinge + 0.25], 'x', ang), 0, this._m);
    }
    const f = this.flap;
    for (const fl of this.nodes.flaps) {
      if (!fl.node) continue;
      if (fl.kind === 'flap') {
        fl.node.show = f > 0.03;
        if (f <= 0.03) continue;
        const deg = f * this.S.maxFlapDeg;
        const sh = (1.15 - 1.3 * f) * fl.ch;
        fl.node.matrix = M.fromArray(pivotRotation(fl.pivot, fl.axis, (-fl.s * deg * Math.PI) / 180, [sh, 0, 0]), 0, this._m);
      } else {
        const sf = Math.min(1, f * 1.8);
        fl.node.show = sf > 0.03;
        if (sf <= 0.03) continue;
        const sh = (-(1 - sf) * fl.ch * 1.1) + sf * 0.5; // a léc előre csúszik, kissé lehajlik
        fl.node.matrix = M.fromArray(pivotRotation(fl.pivot, fl.axis, (fl.s * sf * 18 * Math.PI) / 180, [sh, 0, 0]), 0, this._m);
      }
    }
  }

  _lights(frame, ph, h, v, daylight) {
    const t = this.clock;
    const onGround = ph === PHASE.GATE || ph === PHASE.PARKED;
    const flags = {
      nav: true,
      beacon: !onGround,
      strobe: ph === PHASE.HOLD || ph === PHASE.ROLL || ph === PHASE.CLIMB || ph === PHASE.CRUISE || ph === PHASE.DESCENT || ph === PHASE.FINAL || ph === PHASE.ROLLOUT,
      landing: ph === PHASE.ROLL || (ph === PHASE.ROLLOUT && v > 30) || ((ph === PHASE.CLIMB || ph === PHASE.DESCENT || ph === PHASE.FINAL) && h < 3000),
      taxi: ph === PHASE.TAXI_OUT || ph === PHASE.HOLD || ph === PHASE.TAXI_IN || ph === PHASE.PUSHBACK,
    };
    const sp = t % 1.3, bp = t % 1.1;
    const pulse = { nav: 1, strobe: sp < 0.07 || (sp > 0.2 && sp < 0.27) ? 1 : 0, beacon: bp < 0.18 ? 1 : 0, landing: 1, taxi: 1 };
    const night = 1 - daylight;
    for (const L of this.lights) {
      let a = flags[L.kind] ? pulse[L.kind] : 0;
      a *= L.kind === 'landing' || L.kind === 'taxi' ? 0.45 + 0.55 * night : 0.35 + 0.65 * night;
      const b = L.b;
      b.show = a > 0.01;
      if (!b.show) continue;
      Cesium.Cartesian3.fromElements(L.pos[0], L.pos[1], L.pos[2], this._tmp);
      Cesium.Matrix4.multiplyByPoint(frame, this._tmp, b.position);
      b.color = Cesium.Color.fromAlpha(L.color, Math.min(1, a));
    }
  }

  destroy() {
    this.scene.primitives.remove(this.model);
    this.scene.primitives.remove(this.bb);
  }
}
