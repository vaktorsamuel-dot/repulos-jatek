// Kis térkép a sarokban (K: nagyítás): a tervezett útvonal, a folyosó, a gép, a „hol kellene lenni” jelölő, a kifutó.
import { loadWorld } from './worldmap.js';

const $ = (id) => document.getElementById(id);
const D2R = Math.PI / 180;

const RADIUS = { 0: 1500, 11: 1500, 1: 2500, 2: 2500, 3: 4000, 4: 35000, 5: 250000, 6: 60000, 7: 12000, 8: 4000, 9: 2500, 10: 1500 };

export class MiniMap {
  constructor({ plan, manual, depAp, arrAp }) {
    this.plan = plan; this.manual = manual; this.depAp = depAp; this.arrAp = arrAp;
    this.cv = $('mini-canvas'); this.ctx = this.cv.getContext('2d');
    this.box = $('mini-map');
    this.big = false;
    this.R = 2500;
    this._t = 0;
    this.world = null;
    loadWorld().then((w) => (this.world = w));
    this._size();
    window.addEventListener('resize', () => this._size());
  }

  toggleBig(force) {
    this.big = force ?? !this.big;
    this.box.classList.toggle('big', this.big);
    this._size();
  }

  _size() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const r = this.box.getBoundingClientRect();
    const w = Math.max(160, Math.round(this.big ? Math.min(window.innerWidth * 0.72, 980) : 220));
    const h = Math.max(160, Math.round(this.big ? Math.min(window.innerHeight * 0.72, 700) : 220));
    this.cv.width = w * dpr; this.cv.height = h * dpr;
    this.cv.style.width = `${w}px`; this.cv.style.height = `${h}px`;
    this.dpr = dpr;
    void r;
  }

  show(on) { this.box.classList.toggle('on', on); }

  update(dt, simT, st, hdgDeg) {
    this._t += dt;
    if (this._t < 0.1) return;
    const step = this._t; this._t = 0;
    const target = (RADIUS[st.phase] ?? 20000) * (this.big ? 2.2 : 1);
    this.R = Math.exp(Math.log(this.R) + (Math.log(target) - Math.log(this.R)) * Math.min(1, step * 1.2));
    this._draw(simT, st, hdgDeg);
  }

  _draw(simT, st, hdgDeg) {
    const { plan } = this;
    const c = this.ctx, W = this.cv.width, H = this.cv.height, dpr = this.dpr;
    c.setTransform(1, 0, 0, 1, 0, 0);
    const lat0 = st.lat, lon0 = st.lon;
    const kx = 111320 * Math.cos(lat0 * D2R), ky = 110574;
    const sc = Math.min(W, H) / 2 / this.R;
    const P = (lat, lon) => {
      let d = lon - lon0; while (d > 180) d -= 360; while (d < -180) d += 360;
      return [W / 2 + d * kx * sc, H / 2 - (lat - lat0) * ky * sc];
    };
    // háttér: nagy kinagyításnál sima sötét, kicsinél a világtérkép
    c.fillStyle = '#10243c'; c.fillRect(0, 0, W, H);
    if (this.world && this.R > 120000) {
      const iw = this.world.width, ih = this.world.height;
      const degX = (W / 2) / (kx * sc), degY = (H / 2) / (ky * sc);
      const sxL = ((lon0 - degX + 180) / 360) * iw, sxW = ((2 * degX) / 360) * iw;
      const sy0 = ((90 - Math.min(89, lat0 + degY)) / 180) * ih, syH = ((2 * degY) / 180) * ih;
      try { c.drawImage(this.world, ((sxL % iw) + iw) % iw, Math.max(0, sy0), Math.min(sxW, iw), Math.min(syH, ih - Math.max(0, sy0)), 0, 0, W, H); } catch { /* peremen kívül */ }
      c.fillStyle = 'rgba(8,20,36,0.35)'; c.fillRect(0, 0, W, H);
    } else {
      c.strokeStyle = 'rgba(159,208,255,0.10)'; c.lineWidth = dpr;
      const ring = this.R > 20000 ? 10000 : this.R > 4000 ? 1000 : 500;
      for (let r = ring; r < this.R * 1.5; r += ring) { c.beginPath(); c.arc(W / 2, H / 2, r * sc, 0, 7); c.stroke(); }
    }
    // útvonal (a gép körüli ±szakasz) és folyosó
    const i0 = Math.max(0, Math.floor(simT) - 4000), i1 = Math.min(plan.n - 1, Math.floor(simT) + 4000);
    const stp = Math.max(1, Math.floor((i1 - i0) / 500));
    const mc = this.manual;
    const cur = Math.round(simT);
    const dragPath = (a, b, dash, col, w) => {
      c.beginPath(); let first = true;
      for (let i = a; i <= b; i += stp) { const [x, y] = P(plan.lat[i], plan.lon[i]); if (first) { c.moveTo(x, y); first = false; } else c.lineTo(x, y); }
      c.setLineDash(dash); c.strokeStyle = col; c.lineWidth = w * dpr; c.stroke(); c.setLineDash([]);
    };
    // folyosó széle (csak a megközelítésnél látványos)
    if (this.R < 30000 && plan.phase[cur] >= 6 && plan.phase[cur] <= 8) {
      for (const sgn of [-1, 1]) {
        c.beginPath(); let first = true;
        for (let i = Math.max(i0, cur - 60); i <= Math.min(i1, plan.finalIndex + 120); i += 3) {
          const w = mc.corridor(i).W * sgn;
          const hd = plan.hdg[i] * D2R;
          const lat = plan.lat[i] + (w * -Math.sin(hd)) / ky;
          const lon = plan.lon[i] + (w * Math.cos(hd)) / kx;
          const [x, y] = P(lat, lon); if (first) { c.moveTo(x, y); first = false; } else c.lineTo(x, y);
        }
        c.strokeStyle = 'rgba(255,180,60,0.55)'; c.lineWidth = 1.5 * dpr; c.setLineDash([6 * dpr, 5 * dpr]); c.stroke(); c.setLineDash([]);
      }
    }
    dragPath(i0, cur, [], 'rgba(106,165,255,0.9)', 3);
    dragPath(cur, i1, [8 * dpr, 6 * dpr], 'rgba(255,255,255,0.85)', 2.4);
    // kifutók: a célreptér leszállópályája
    if (this.R < 30000) {
      const T = plan.arr; const hd = T.headingDeg * D2R;
      const a = P(T.landingLat, T.landingLon);
      const L = 2500 * sc;
      c.strokeStyle = '#fff'; c.lineWidth = Math.max(3 * dpr, 45 * sc); c.lineCap = 'round';
      c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(a[0] + Math.sin(hd) * L, a[1] - Math.cos(hd) * L); c.stroke();
      c.lineCap = 'butt';
      // segédvonal a kifutó tengelyének meghosszabbítása
      c.strokeStyle = 'rgba(80,255,140,0.8)'; c.lineWidth = 2 * dpr; c.setLineDash([3 * dpr, 6 * dpr]);
      c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(a[0] - Math.sin(hd) * 18000 * sc, a[1] + Math.cos(hd) * 18000 * sc); c.stroke(); c.setLineDash([]);
    }
    // a „hol kellene lenni” pont (a terv szerinti hely)
    const ci = Math.max(0, Math.min(plan.n - 1, Math.round(simT)));
    const [rx, ry] = P(plan.lat[ci], plan.lon[ci]);
    c.fillStyle = 'rgba(80,255,140,0.95)'; c.strokeStyle = '#06210f'; c.lineWidth = 1.5 * dpr;
    c.beginPath(); c.arc(rx, ry, 5 * dpr, 0, 7); c.fill(); c.stroke();
    // a gép
    c.save(); c.translate(W / 2, H / 2); c.rotate(hdgDeg * D2R);
    c.fillStyle = '#ffd24a'; c.strokeStyle = '#1a1a1a'; c.lineWidth = 1.5 * dpr;
    const s = 11 * dpr;
    c.beginPath(); c.moveTo(0, -s * 1.4); c.lineTo(s, s); c.lineTo(0, s * 0.45); c.lineTo(-s, s); c.closePath(); c.fill(); c.stroke();
    c.restore();
    // skála és jelmagyarázat
    const nice = [100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 200000, 500000];
    const want = (W * 0.22) / sc;
    const len = nice.reduce((p, q) => (Math.abs(q - want) < Math.abs(p - want) ? q : p));
    c.fillStyle = '#fff'; c.font = `${11 * dpr}px Helvetica, Arial, sans-serif`;
    c.fillRect(10 * dpr, H - 16 * dpr, len * sc, 2 * dpr);
    c.fillText(len >= 1000 ? `${len / 1000} km` : `${len} m`, 10 * dpr, H - 21 * dpr);
    c.fillText('É', W / 2 - 3 * dpr, 14 * dpr);
    c.fillStyle = 'rgba(80,255,140,0.95)'; c.fillText('● itt kellene lenned', W - 128 * dpr, 16 * dpr);
  }
}
