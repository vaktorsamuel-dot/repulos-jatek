// Forgó földgömb a nyitóképernyő hátterében. Kódból rajzolva (nincs kép): zaj alapú kontinensek, éjszakai városfények,
// légkör-ragyogás. A térkép egyszer készül el, képkockánként csak a gömb vetítése fut (kis felbontáson, 20 FPS).
import { rng } from '../terminal/textures.js';
import { loadWorld } from './worldmap.js';

const MW = 512, MH = 256;

function makeMap() {
  const R = rng(2026);
  // értékzaj több oktávval (a hosszúság mentén körbeér)
  const grids = [4, 8, 16, 32].map((n) => ({ n, v: Array.from({ length: n * (n / 2 + 1) }, () => R()) }));
  const sample = (g, u, v) => {
    const n = g.n, h = n / 2 + 1;
    const x = u * n, y = v * (h - 1);
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    const at = (xi, yi) => g.v[Math.min(h - 1, yi) * n + (((xi % n) + n) % n)];
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    return (at(x0, y0) * (1 - sx) + at(x0 + 1, y0) * sx) * (1 - sy) + (at(x0, y0 + 1) * (1 - sx) + at(x0 + 1, y0 + 1) * sx) * sy;
  };
  const land = new Uint8Array(MW * MH);
  const lights = new Uint8Array(MW * MH);
  for (let y = 0; y < MH; y++) {
    for (let x = 0; x < MW; x++) {
      const u = x / MW, v = y / MH;
      let h = 0, a = 0.5, s = 0;
      for (const g of grids) { h += a * sample(g, u, v); s += a; a *= 0.55; }
      h /= s;
      const lat = Math.abs(v - 0.5) * 2;
      const isLand = h > 0.52 - lat * lat * 0.0 && lat < 0.92 ? 1 : 0;
      land[y * MW + x] = lat > 0.9 ? 2 : isLand ? (h > 0.63 ? 3 : 1) : 0; // 2 jég, 3 hegy
      lights[y * MW + x] = isLand && R() < 0.035 * (1 - lat) ? 1 : 0;
    }
  }
  return { land, lights };
}

export class Globe {
  constructor(canvas) {
    this.c = canvas;
    this.ctx = canvas.getContext('2d');
    this.size = 560;
    canvas.width = canvas.height = this.size;
    this.map = makeMap();
    this.rot = 0.6;
    this.img = this.ctx.createImageData(this.size, this.size);
    this.stars = Array.from({ length: 0 });
    this.running = false;
    this.last = 0;
    this.tex = null; // valódi világtérkép (Natural Earth II, a Cesium csomagból), amint betöltődött
    loadWorld().then((cv) => {
      try {
        const g = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height);
        this.tex = { w: cv.width, h: cv.height, d: g.data };
      } catch { /* marad a kódból rajzolt térkép */ }
    });
  }

  draw() {
    const { size: S, img, map } = this;
    const d = img.data;
    const r = S / 2 - 6;
    const tilt = 0.38;
    const ct = Math.cos(tilt), st = Math.sin(tilt);
    // fény a bal felső oldalról
    const L = [-0.55, 0.45, 0.7];
    for (let py = 0; py < S; py++) {
      for (let px = 0; px < S; px++) {
        const x = (px - S / 2) / r, y = -(py - S / 2) / r;
        const rr = x * x + y * y;
        const o = (py * S + px) * 4;
        if (rr > 1.14) { d[o + 3] = 0; continue; }
        if (rr > 1) { // légkör pereme
          const k = Math.max(0, 1 - (Math.sqrt(rr) - 1) / 0.067);
          d[o] = 70; d[o + 1] = 140; d[o + 2] = 255; d[o + 3] = k * k * 150;
          continue;
        }
        const z = Math.sqrt(1 - rr);
        // billentés a vízszintes tengely körül
        const y2 = y * ct + z * st, z2 = -y * st + z * ct;
        const lat = Math.asin(y2);
        const lon = Math.atan2(x, z2) + this.rot;
        const mx = Math.floor((((lon / (2 * Math.PI)) % 1) + 1) % 1 * MW);
        const my = Math.min(MH - 1, Math.floor((0.5 - lat / Math.PI) * MH));
        const m = map.land[my * MW + mx];
        let cr, cg, cb;
        const T = this.tex;
        let real = false, water = false;
        if (T) {
          const tx = Math.floor((((lon / (2 * Math.PI)) % 1) + 1) % 1 * T.w);
          const ty = Math.min(T.h - 1, Math.max(0, Math.floor((0.5 - lat / Math.PI) * T.h)));
          const ti = (ty * T.w + tx) * 4;
          cr = T.d[ti]; cg = T.d[ti + 1]; cb = T.d[ti + 2];
          water = cb > cr * 1.25 && cb > cg * 1.05;
          real = true;
        }
        if (real) { /* valódi szín */ }
        else if (m === 0) { cr = 14; cg = 46; cb = 96; }
        else if (m === 2) { cr = 220; cg = 232; cb = 244; }
        else if (m === 3) { cr = 120; cg = 110; cb = 86; }
        else { cr = 46; cg = 92; cb = 58; }
        const diff = Math.max(0, x * L[0] + y * L[1] + z * L[2]);
        const shade = 0.14 + 0.95 * diff;
        cr *= shade; cg *= shade; cb *= shade;
        if (real ? water : m === 0) { const sp = Math.pow(Math.max(0, diff), 24) * 90; cr += sp * 0.6; cg += sp * 0.8; cb += sp; }
        if (!real && map.lights[my * MW + mx] && diff < 0.25) { const k = (0.25 - diff) / 0.25; cr += 255 * k; cg += 190 * k; cb += 90 * k; }
        const edge = Math.pow(1 - z, 3); // peremszínezés (légkör)
        cr += 40 * edge; cg += 110 * edge; cb += 230 * edge;
        d[o] = Math.min(255, cr); d[o + 1] = Math.min(255, cg); d[o + 2] = Math.min(255, cb); d[o + 3] = 255;
      }
    }
    this.ctx.putImageData(img, 0, 0);
  }

  start() {
    if (this.running) return;
    this.running = true;
    const loop = (t) => {
      if (!this.running) return;
      requestAnimationFrame(loop);
      if (t - this.last < 50) return;
      this.rot += 0.004;
      this.last = t;
      this.draw();
    };
    this.draw();
    requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
  }
}
