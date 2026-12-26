// Talajmagasság a kifutó mentén. Először tartalék érték (reptér magassága + geoid), majd a Google 3D felszínéből
// mért érték. A mérés a Cesium saját (megjelenített) csempéiből történik, semmit nem töltünk le vagy mentünk el.
import * as Cesium from 'cesium';
import { advance, clamp } from './geo.js';

const FT = 0.3048;

export class RunwayGround {
  /**
   * @param {{lat:number,lon:number,headingDeg:number}} origin  a mérés kezdőpontja (a kifutó eleje)
   * @param {number} lengthM  a mért szakasz hossza
   * @param {{elevationFt:number,geoidM:number}} airport  tartalék adat
   */
  constructor(origin, lengthM, airport) {
    this.origin = origin;
    this.lengthM = lengthM;
    this.fallback = airport.elevationFt * FT + airport.geoidM;
    this.us = [0, lengthM];
    this.fb = [this.fallback, this.fallback];
    this.hs = [this.fallback, this.fallback];
    this.k = 1; // keverés a tartalék és a mért érték között (0..1)
    this.sampled = false;
  }

  /** Ellipszoid feletti talajmagasság az u. méteren (a kifutó elejétől). */
  at(u) {
    const f = interp(this.us, this.fb, u);
    if (!this.sampled) return f;
    return f + (interp(this.us, this.hs, u) - f) * this.k;
  }

  update(dt) {
    if (this.sampled && this.k < 1) this.k = Math.min(1, this.k + dt / 8);
  }

  async sample(scene, steps = 16, timeoutMs = 40000) {
    if (!scene.sampleHeightSupported) return false;
    const us = [];
    const carto = [];
    for (let i = 0; i <= steps; i++) {
      const u = (i / steps) * this.lengthM;
      const p = advance(this.origin.lat, this.origin.lon, this.origin.headingDeg, u);
      us.push(u);
      carto.push(Cesium.Cartographic.fromDegrees(p.lon, p.lat));
    }
    let res;
    try {
      res = await Promise.race([
        scene.sampleHeightMostDetailed(carto),
        new Promise((_, rej) => setTimeout(() => rej(new Error('időtúllépés')), timeoutMs)),
      ]);
    } catch (e) {
      console.warn('Talajmagasság mérése nem sikerült, tartalék érték marad:', e.message);
      return false;
    }
    let hs = res.map((c) => c.height);
    const ok = hs.filter((h) => Number.isFinite(h));
    if (ok.length < 3) return false;
    // hiányzó értékek pótlása, majd mediánszűrés (parkoló gépek, járművek kiszűrése)
    const mean = ok.reduce((a, b) => a + b, 0) / ok.length;
    hs = hs.map((h) => (Number.isFinite(h) ? h : mean));
    const med = hs.map((_, i) => {
      const w = [hs[Math.max(0, i - 1)], hs[i], hs[Math.min(hs.length - 1, i + 1)]].sort((a, b) => a - b);
      return w[1];
    });
    // ha a mért érték a tartalékhoz képest elképzelhetetlenül eltér, a tartalék marad
    const avg = med.reduce((a, b) => a + b, 0) / med.length;
    if (Math.abs(avg - this.fallback) > 150) {
      console.warn(`A mért talajmagasság (${avg.toFixed(0)} m) túl messze van a vártól (${this.fallback.toFixed(0)} m), a tartalék marad.`);
      return false;
    }
    this.us = us;
    this.hs = med;
    this.sampled = true;
    this.k = 0;
    return true;
  }
}

function interp(xs, ys, x) {
  if (x <= xs[0]) return ys[0];
  const last = xs.length - 1;
  if (x >= xs[last]) return ys[last];
  let i = 0;
  while (i < last - 1 && xs[i + 1] < x) i++;
  const f = clamp((x - xs[i]) / (xs[i + 1] - xs[i]), 0, 1);
  return ys[i] + (ys[i + 1] - ys[i]) * f;
}
