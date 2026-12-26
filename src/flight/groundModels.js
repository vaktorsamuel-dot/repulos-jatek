// A repülőtéri földi szolgálat járművei és emberei: kódból épített, részletes modellek (nem ingyenes letöltött modellek).
// Minden jármű x irányban előre néz, a talaj z = 0, a középpont a jármű alatt van.
import { GlbBuilder } from './glbBuilder.js';

const PALETTE = (b) => ({
  white: b.mat(0xe9ecef, { metal: 0.25, rough: 0.38 }),
  offwhite: b.mat(0xd5d9dd, { metal: 0.2, rough: 0.5 }),
  yellow: b.mat(0xf0b400, { metal: 0.2, rough: 0.42 }),
  orange: b.mat(0xe4570f, { metal: 0.2, rough: 0.45 }),
  red: b.mat(0xb3201c, { metal: 0.2, rough: 0.45 }),
  blue: b.mat(0x1c4f9c, { metal: 0.25, rough: 0.45 }),
  dark: b.mat(0x25282c, { metal: 0.3, rough: 0.6 }),
  steel: b.mat(0x80868c, { metal: 0.85, rough: 0.4 }),
  chrome: b.mat(0xc7ccd1, { metal: 1, rough: 0.2 }),
  tyre: b.mat(0x14161a, { metal: 0, rough: 0.95 }),
  rim: b.mat(0xa9afb5, { metal: 0.9, rough: 0.35 }),
  glass: b.mat(0x1d2a38, { metal: 0.6, rough: 0.08, alpha: 0.62 }),
  black: b.mat(0x0d0e10, { metal: 0, rough: 0.9 }),
  rubber: b.mat(0x202225, { metal: 0, rough: 0.85 }),
  beacon: b.mat(0xff8a00, { metal: 0, rough: 0.3, emissive: 0x7a3a00 }),
  stripe: b.mat(0xd8dde2, { metal: 0.3, rough: 0.5, emissive: 0x2a2c2e }),
  hose: b.mat(0x151719, { metal: 0, rough: 0.7 }),
});

function wheel(p, M, x, y, z, r, w, rimR = 0.62, ax = 'y') {
  p.cyl(ax, x, y, z, r, w, M.tyre, { seg: 18 });
  p.cyl(ax, x, y + (y >= 0 ? 1 : -1) * w * 0.02, z, r * rimR, w * 1.02, M.rim, { seg: 14 });
  p.cyl(ax, x, y + (y >= 0 ? 1 : -1) * w * 0.06, z, r * 0.2, w * 1.02, M.steel, { seg: 8 });
}

/** Hátratoló vontató (rudas), az elejével (+x) az orrfutó felé néz. */
export function tugModel() {
  const b = new GlbBuilder();
  const M = PALETTE(b);
  const p = b.node('body');
  // alváz és lökhárítók
  p.box(0, 0, 0.62, 4.5, 1.9, 0.38, M.dark);
  p.box(2.35, 0, 0.62, 0.22, 2.2, 0.34, M.black);
  p.box(-2.3, 0, 0.7, 0.3, 2.3, 0.5, M.yellow); // ellensúly
  // motorháztető (lejtős eleje)
  p.prism([[0.1, 0.78], [2.15, 0.78], [2.3, 1.08], [2.1, 1.42], [0.1, 1.45]], -0.98, 0.98, M.orange);
  p.box(2.22, 0, 1.12, 0.06, 1.3, 0.3, M.black); // hűtőrács
  p.box(1.1, 0, 1.47, 1.8, 0.04, 0.01, M.steel);
  // fülke
  p.prism([[-1.95, 0.78], [0.2, 0.78], [0.2, 2.18], [-0.25, 2.26], [-1.8, 2.26], [-1.95, 2.1]], -1.0, 1.0, M.orange);
  p.box(-0.55, 0, 2.31, 1.75, 2.18, 0.1, M.white); // tető
  // ablakok
  p.box(0.205, 0, 1.78, 0.04, 1.7, 0.78, M.glass);
  p.box(-0.9, 1.005, 1.72, 1.25, 0.04, 0.78, M.glass);
  p.box(-0.9, -1.005, 1.72, 1.25, 0.04, 0.78, M.glass);
  p.box(-1.96, 0, 1.72, 0.04, 1.6, 0.7, M.glass);
  p.box(-0.95, 0, 0.95, 1.3, 1.85, 0.06, M.black);
  // kerékdobok és kerekek
  for (const x of [1.45, -1.5]) for (const y of [1, -1]) {
    wheel(p, M, x, y * 1.02, 0.62, 0.62, 0.55);
    p.box(x, y * 1.02, 1.08, 1.5, 0.62, 0.1, M.dark); // sárvédő
  }
  // villogó és kapaszkodók
  p.cyl('z', -0.4, 0.4, 2.42, 0.13, 0.17, M.beacon, { seg: 10 });
  for (const y of [0.98, -0.98]) p.box(-0.1, y, 1.0, 0.04, 0.04, 1.0, M.steel); // fogantyú
  // sárga-fekete figyelmeztető sávok az ütközőn
  for (let i = 0; i < 6; i++) p.box(2.37, -0.95 + i * 0.38, 0.65, 0.04, 0.19, 0.3, i % 2 ? M.black : M.yellow);
  // vonórúd (külön csomópont: a vontató és a gép közé)
  const t = b.node('towbar');
  t.cyl('x', 3.55, 0, 0.5, 0.07, 2.4, M.steel, { seg: 8 });
  for (const s of [-1, 1]) t.cyl('x', 4.5, s * 0.34, 0.45, 0.05, 1.4, M.steel, { seg: 6, rot: [0, 0, s * -10] });
  t.box(5.1, 0, 0.45, 0.14, 0.78, 0.1, M.steel);
  t.cyl('z', 5.2, 0, 0.45, 0.09, 0.22, M.yellow, { seg: 10 });
  wheel(t, M, 2.9, 0.18, 0.2, 0.2, 0.1);
  return b.build();
}

/** Üzemanyag-szállító tartálykocsi. */
export function fuelTruckModel() {
  const b = new GlbBuilder();
  const M = PALETTE(b);
  const p = b.node('body');
  // alváz
  p.box(-0.4, 0, 0.78, 8.6, 1.5, 0.3, M.dark);
  // fülke (kabin motor felett)
  p.prism([[2.9, 0.95], [4.2, 0.95], [4.3, 1.35], [4.3, 2.55], [4.0, 3.0], [3.2, 3.05], [2.9, 3.0]], -1.25, 1.25, M.white);
  p.box(4.32, 0, 1.75, 0.05, 1.9, 0.12, M.red);
  p.box(4.33, 0, 1.2, 0.05, 1.5, 0.45, M.dark); // hűtőrács
  p.box(4.34, 0, 2.2, 0.04, 2.0, 0.85, M.glass);
  p.box(3.55, 1.27, 2.2, 1.05, 0.04, 0.85, M.glass);
  p.box(3.55, -1.27, 2.2, 1.05, 0.04, 0.85, M.glass);
  for (const y of [1.0, -1.0]) p.box(4.4, y * 0.78, 1.0, 0.18, 0.5, 0.22, M.offwhite); // fényszóró helye
  p.box(4.52, 0, 0.68, 0.25, 2.5, 0.3, M.black); // lökhárító
  // tartály (fekvő henger, kissé lapított), piros csíkkal
  p.cyl('x', -1.1, 0, 2.15, 1.08, 6.2, M.white, { seg: 24 });
  p.sph(2.0, 0, 2.15, 0.35, 1.08, 1.08, M.white, { seg: 16 });
  p.sph(-4.2, 0, 2.15, 0.35, 1.08, 1.08, M.white, { seg: 16 });
  for (const x of [-3.2, 1.0]) p.cyl('x', x, 0, 2.15, 1.095, 0.4, M.red, { seg: 24 });
  p.cyl('x', -1.1, 0, 3.0, 0.14, 5.9, M.steel, { seg: 6 }); // tetőkorlát
  p.box(-1.0, 0, 3.24, 0.5, 0.5, 0.1, M.steel);
  // lépcső és hátsó fülke
  p.box(-4.3, 0, 1.1, 0.35, 1.9, 0.7, M.dark);
  p.box(-4.52, 0, 1.55, 0.04, 1.4, 0.7, M.steel);
  for (let i = 0; i < 4; i++) p.box(-4.5, 1.5, 0.55 + i * 0.4, 0.3, 0.6, 0.05, M.steel);
  // szivattyú-szekrény az oldalán
  p.box(-2.6, -1.1, 1.3, 1.5, 0.12, 0.85, M.offwhite);
  p.box(-2.6, -1.17, 1.3, 1.2, 0.03, 0.6, M.steel);
  // tömlődob és tömlő
  p.cyl('y', -3.7, -1.15, 1.35, 0.32, 0.35, M.hose, { seg: 12 });
  p.cyl('y', 1.5, 1.0, 1.1, 0.07, 0.6, M.hose, { seg: 8 });
  // keréktengelyek
  for (const x of [3.5, -1.5, -2.8]) {
    for (const y of [1, -1]) {
      wheel(p, M, x, y * 1.15, 0.52, 0.52, 0.34);
      if (x < 0) wheel(p, M, x, y * 1.5, 0.52, 0.52, 0.34);
      p.box(x, y * 1.2, 1.02, 1.3, 0.55, 0.08, M.dark);
    }
  }
  p.cyl('z', 3.4, 0.5, 3.12, 0.13, 0.15, M.beacon, { seg: 10 });
  return b.build();
}

/** Poggyászvontató (nyitott fülke). */
export function baggageTractorModel() {
  const b = new GlbBuilder();
  const M = PALETTE(b);
  const p = b.node('body');
  p.box(0, 0, 0.5, 2.9, 1.15, 0.3, M.dark);
  p.prism([[0.2, 0.62], [1.55, 0.62], [1.65, 0.95], [1.5, 1.2], [0.2, 1.22]], -0.62, 0.62, M.blue); // motorháztető
  p.box(-0.85, 0, 0.75, 0.9, 1.0, 0.1, M.black); // ülés alja
  p.box(-1.25, 0, 1.15, 0.12, 0.85, 0.7, M.black); // háttámla
  // tetőváz
  for (const [x, y] of [[0.1, 0.58], [0.1, -0.58], [-1.35, 0.58], [-1.35, -0.58]]) p.box(x, y, 1.55, 0.06, 0.06, 1.3, M.steel);
  p.box(-0.6, 0, 2.2, 1.7, 1.3, 0.07, M.white);
  p.box(0.05, 0, 0.98, 0.05, 0.9, 0.5, M.glass);
  p.cyl('y', 0.1, 0, 1.0, 0.18, 0.04, M.black, { seg: 10, rot: [0, 25, 0] }); // kormány
  p.cyl('x', 0.28, 0, 0.78, 0.025, 0.55, M.steel, { seg: 6, rot: [0, 25, 0] });
  for (const x of [0.95, -0.95]) for (const y of [0.7, -0.7]) { wheel(p, M, x, y, 0.36, 0.36, 0.28); p.box(x, y, 0.72, 0.85, 0.3, 0.05, M.blue); }
  p.box(1.55, 0, 0.45, 0.12, 1.3, 0.2, M.black);
  p.box(-1.5, 0, 0.5, 0.18, 0.4, 0.2, M.steel); // vonóhorog
  p.cyl('z', -0.95, 0.5, 2.3, 0.08, 0.1, M.beacon, { seg: 8 });
  return b.build();
}

/** Poggyászkocsi (dolly) rakománnyal. loaded: a bőröndök száma. */
export function baggageCartModel(loaded = 14, seed = 1) {
  const b = new GlbBuilder();
  const M = PALETTE(b);
  const p = b.node('body');
  p.box(0, 0, 0.5, 3.4, 1.7, 0.08, M.steel); // padló
  for (const y of [-0.8, 0.8]) p.box(0, y, 0.43, 3.4, 0.08, 0.1, M.dark);
  p.box(0.4, 0, 0.36, 0.1, 1.7, 0.1, M.dark);
  p.box(-0.9, 0, 0.36, 0.1, 1.7, 0.1, M.dark);
  // oldalkorlát
  for (const y of [0.85, -0.85]) { p.box(0, y, 0.95, 3.4, 0.04, 0.04, M.steel); p.box(0, y, 0.7, 3.4, 0.03, 0.03, M.steel); for (const x of [-1.6, 0, 1.6]) p.box(x, y, 0.8, 0.04, 0.04, 0.55, M.steel); }
  p.box(-1.7, 0, 0.85, 0.04, 1.7, 0.7, M.dark);
  // vonórúd
  p.cyl('x', 2.35, 0, 0.45, 0.04, 1.3, M.steel, { seg: 6 });
  p.cyl('z', 2.95, 0, 0.45, 0.07, 0.15, M.yellow, { seg: 8 });
  // kerekek: elöl kormányzott, hátul fix
  for (const x of [1.2, -1.2]) for (const y of [0.9, -0.9]) wheel(p, M, x, y, 0.27, 0.27, 0.16);
  // bőröndök: halmok
  let s = seed * 9301 + 49297;
  const rnd = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
  const cols = [0x1f2a44, 0x3a3f46, 0x6e1f1f, 0x2d5a45, 0x8a8f95, 0x1b1b1b, 0x7a4b2a, 0x203a8a];
  for (let i = 0; i < loaded; i++) {
    const layer = i < 8 ? 0 : 1;
    const col = (i % 4) - 1.5, row = i < 8 ? (i >> 2) - 0.5 : ((i - 8) % 2) - 0.5;
    const w = 0.62 + rnd() * 0.2, h = 0.34 + rnd() * 0.18, d = 0.28 + rnd() * 0.12;
    const m = b.mat(cols[Math.floor(rnd() * cols.length)], { metal: 0.05, rough: 0.55 });
    const z = 0.54 + (layer ? 0.5 : 0) + h / 2;
    p.box(col * 0.78 + (rnd() - 0.5) * 0.06, row * 0.75 * (layer ? 0.9 : 1.1) + (rnd() - 0.5) * 0.05, z, w, d + 0.28, h, m, [0, 0, (rnd() - 0.5) * 12]);
    p.box(col * 0.78, row * 0.75, z + h / 2 + 0.015, 0.2, 0.04, 0.03, M.black);
  }
  return b.build();
}

/** Szalagos poggyászrakodó (a teherajtóhoz). */
export function beltLoaderModel(tipZ = 3.25) {
  const b = new GlbBuilder();
  const M = PALETTE(b);
  const p = b.node('body');
  p.box(-1.4, 0, 0.65, 3.0, 1.9, 0.5, M.white);
  p.box(-1.4, 0, 0.35, 3.0, 1.5, 0.22, M.dark);
  p.prism([[-2.8, 0.9], [-0.9, 0.9], [-0.9, 2.15], [-1.1, 2.25], [-2.6, 2.25], [-2.8, 2.05]], -0.95, 0.95, M.white);
  p.box(-0.88, 0, 1.55, 0.04, 1.6, 0.75, M.glass);
  p.box(-2.8, 0, 1.55, 0.04, 1.6, 0.7, M.glass);
  p.box(-1.75, 0, 2.32, 2.0, 2.0, 0.08, M.blue);
  p.box(-2.82, 0, 1.0, 0.05, 1.7, 0.1, M.blue);
  // szalag: lejtős rámpa
  const lo = [-0.7, 0.95], hi = [5.4, tipZ];
  const dx = hi[0] - lo[0], dz = hi[1] - lo[1];
  const ang = (Math.atan2(dz, dx) * 180) / Math.PI;
  const len = Math.hypot(dx, dz);
  const cx = (lo[0] + hi[0]) / 2, cz = (lo[1] + hi[1]) / 2;
  p.box(cx, 0, cz, len, 1.0, 0.2, M.black, [0, -ang, 0]);
  for (const y of [0.52, -0.52]) p.box(cx, y, cz + 0.14, len, 0.06, 0.22, M.blue, [0, -ang, 0]);
  for (let i = 0; i < 24; i++) {
    const t = (i + 0.5) / 24;
    p.box(lo[0] + dx * t, 0, lo[1] + dz * t + 0.11, 0.05, 0.92, 0.015, M.rubber, [0, -ang, 0]);
  }
  p.box(hi[0] + 0.05, 0, hi[1] - 0.05, 0.16, 1.1, 0.34, M.yellow);
  // támasztó lábak
  p.box(0.9, 0.45, 0.78, 0.07, 0.07, 1.5, M.steel, [0, -10, 0]);
  p.box(0.9, -0.45, 0.78, 0.07, 0.07, 1.5, M.steel, [0, -10, 0]);
  for (const x of [-0.5, -2.2]) for (const y of [0.95, -0.95]) wheel(p, M, x, y * 1.0, 0.38, 0.38, 0.3);
  p.cyl('z', -2.7, 0.7, 2.42, 0.08, 0.1, M.beacon, { seg: 8 });
  return b.build();
}

/** Földi dolgozó láthatósági mellényben. Az animált végtagok: karL, karR, labL, labR. */
export function personModel({ vest = 0xf26b0f, trousers = 0x1f2733, skin = 0xc79a7a, hair = 0x2a1d14, hat = 0xf2f2f2, jacket = 0x2a3340 } = {}) {
  const b = new GlbBuilder();
  const mat = (h, o) => b.mat(h, o);
  const skinM = mat(skin, { rough: 0.7 });
  const vestM = mat(vest, { rough: 0.7, emissive: 0x3a1500 });
  const refl = mat(0xdadfe3, { rough: 0.5, metal: 0.4, emissive: 0x303234 });
  const jacketM = mat(jacket, { rough: 0.8 });
  const pantsM = mat(trousers, { rough: 0.85 });
  const bootM = mat(0x111214, { rough: 0.8 });
  const hatM = mat(hat, { rough: 0.45 });
  const hairM = mat(hair, { rough: 0.9 });
  const body = b.node('torso');
  // törzs: dzseki + mellény + fényvisszaverő sávok
  body.box(0, 0, 1.22, 0.24, 0.42, 0.62, jacketM);
  body.box(0, 0, 1.22, 0.255, 0.43, 0.6, vestM);
  body.box(0, 0, 1.32, 0.262, 0.435, 0.05, refl);
  body.box(0, 0, 1.12, 0.262, 0.435, 0.05, refl);
  body.box(0, 0.0, 1.22, 0.02, 0.05, 0.62, refl); // vállpántok helye (közép)
  body.box(0, 0, 0.9, 0.23, 0.38, 0.18, pantsM);
  body.cyl('z', 0, 0, 1.58, 0.06, 0.1, skinM, { seg: 8 });
  body.sph(0, 0, 1.7, 0.105, 0.095, 0.12, skinM, { seg: 10 });
  body.sph(-0.015, 0, 1.74, 0.11, 0.1, 0.09, hairM, { seg: 10 });
  body.cyl('z', 0, 0, 1.79, 0.12, 0.05, hatM, { seg: 12 }); // védősisak
  body.sph(0, 0, 1.8, 0.12, 0.12, 0.07, hatM, { seg: 10 });
  body.box(0.12, 0, 1.78, 0.08, 0.2, 0.015, hatM); // karima
  body.box(-0.02, 0.105, 1.71, 0.05, 0.03, 0.09, mat(0xe8e8e8, { rough: 0.5 })); // fültok
  body.box(-0.02, -0.105, 1.71, 0.05, 0.03, 0.09, mat(0xe8e8e8, { rough: 0.5 }));
  const mk = (name, y, hipZ, isLeg) => {
    const n = b.node(name);
    if (isLeg) {
      n.cyl('z', 0, y, hipZ - 0.22, 0.075, 0.46, pantsM, { seg: 8 });
      n.cyl('z', 0, y, hipZ - 0.62, 0.062, 0.4, pantsM, { seg: 8 });
      n.box(0.07, y, 0.06, 0.28, 0.115, 0.12, bootM);
    } else {
      n.cyl('z', 0, y, hipZ - 0.16, 0.052, 0.32, jacketM, { seg: 8 });
      n.cyl('z', 0, y, hipZ - 0.43, 0.045, 0.28, jacketM, { seg: 8 });
      n.sph(0, y, hipZ - 0.6, 0.05, 0.045, 0.06, mat(0x222629, { rough: 0.8 }), { seg: 8 }); // kesztyű
    }
    return n;
  };
  mk('labL', 0.1, 0.93, true);
  mk('labR', -0.1, 0.93, true);
  mk('karL', 0.255, 1.5, false);
  mk('karR', -0.255, 1.5, false);
  return b.build();
}

export const PIVOTS = { labL: [0, 0.1, 0.93], labR: [0, -0.1, 0.93], karL: [0, 0.255, 1.5], karR: [0, -0.255, 1.5] };
