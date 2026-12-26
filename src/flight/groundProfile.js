// Talajmagasság a kifutó mentén (tiszta számítás, Cesium nélkül, Node-ban is tesztelhető).
// Először tartalék érték (reptér magassága + geoid), majd a mért értékek, a kettő között lassú átmenettel.
import { clamp } from './geo.js';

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
    this.hs = [this.fallback, this.fallback];
    this.sampled = false;
    this.k = 0; // keverés a tartalék (0) és a mért érték (1) között
  }

  /** Ellipszoid feletti talajmagasság az u. méteren (a kifutó elejétől). Mindig véges számot ad. */
  at(u) {
    if (!this.sampled || !Number.isFinite(u)) return this.fallback;
    const m = interp(this.us, this.hs, u);
    const v = this.fallback + (m - this.fallback) * this.k;
    return Number.isFinite(v) ? v : this.fallback;
  }

  update(dt) {
    if (this.sampled && this.k < 1 && Number.isFinite(dt)) this.k = Math.min(1, this.k + dt / 8);
  }

  /** Mért értékek elfogadása. Hibás adatnál (NaN, eltérő hossz) a tartalék marad. */
  setSamples(us, hs) {
    if (!Array.isArray(us) || !Array.isArray(hs) || us.length !== hs.length || us.length < 2) return false;
    if (!us.every(Number.isFinite) || !hs.every(Number.isFinite)) return false;
    for (let i = 1; i < us.length; i++) if (!(us[i] > us[i - 1])) return false;
    // ha a mért érték a vártól elképzelhetetlenül eltér, a tartalék marad
    const avg = hs.reduce((a, b) => a + b, 0) / hs.length;
    if (Math.abs(avg - this.fallback) > 150) {
      console.warn(`A mért talajmagasság (${avg.toFixed(0)} m) túl messze van a vártól (${this.fallback.toFixed(0)} m), a tartalék marad.`);
      return false;
    }
    this.us = us.slice();
    this.hs = hs.slice();
    this.sampled = true;
    this.k = 0;
    return true;
  }
}

export function interp(xs, ys, x) {
  const last = xs.length - 1;
  if (x <= xs[0]) return ys[0];
  if (x >= xs[last]) return ys[last];
  let i = 0;
  while (i < last - 1 && xs[i + 1] < x) i++;
  const f = clamp((x - xs[i]) / (xs[i + 1] - xs[i]), 0, 1);
  return ys[i] + (ys[i + 1] - ys[i]) * f;
}
