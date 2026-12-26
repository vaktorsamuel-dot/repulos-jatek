import { loadWorld, drawWorldMercator } from './worldmap.js';
// Útvonaltérkép: teljes képernyős réteg a repülés közben (N). Mercator-vetület, rács, az út, a gép helye, hátralévő táv és idő.
const $ = (id) => document.getElementById(id);
const R2D = 180 / Math.PI;
const D2R = Math.PI / 180;
const merc = (lat) => Math.log(Math.tan(Math.PI / 4 + (Math.max(-82, Math.min(82, lat)) * D2R) / 2));

function hav(la1, lo1, la2, lo2) {
  const a = Math.sin(((la2 - la1) * D2R) / 2) ** 2 + Math.cos(la1 * D2R) * Math.cos(la2 * D2R) * Math.sin(((lo2 - lo1) * D2R) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(a)));
}

export class RouteMap {
  /** @param {{plan:object, depAp:object, arrAp:object, airports:object, airline:object}} o */
  constructor({ plan, depAp, arrAp, airports, airline, manual }) {
    this.plan = plan;
    this.manual = manual;
    this.depAp = depAp;
    this.arrAp = arrAp;
    this.airline = airline;
    this.canvas = $('route-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.open = false;
    this._t = 0;
    // az útvonal pontjai (a hosszú utakon a dátumválasztó vonalat áthidaló kiterített hosszúsággal)
    const n = plan.n;
    const step = Math.max(1, Math.floor(n / 500));
    this.idx = [];
    for (let i = 0; i < n; i += step) this.idx.push(i);
    if (this.idx[this.idx.length - 1] !== n - 1) this.idx.push(n - 1);
    this.lons = new Float64Array(this.idx.length);
    this.lats = new Float64Array(this.idx.length);
    let prev = plan.lon[0];
    this.idx.forEach((ix, k) => {
      let lo = plan.lon[ix];
      while (lo - prev > 180) lo -= 360;
      while (lo - prev < -180) lo += 360;
      prev = lo;
      this.lons[k] = lo;
      this.lats[k] = plan.lat[ix];
    });
    this.lon0 = this.lons[0];
    // összes út hossza a kiindulástól (a hátralévő táv számításához)
    this.cum = new Float64Array(this.idx.length);
    for (let k = 1; k < this.idx.length; k++) this.cum[k] = this.cum[k - 1] + hav(this.lats[k - 1], this.lons[k - 1], this.lats[k], this.lons[k]);
    this.airports = Object.entries(airports).filter(([k]) => !k.startsWith('_')).map(([k, a]) => ({ k, ...a }));
    this.unwrap = (lon) => { let x = lon; while (x - this.lon0 > 180) x -= 360; while (x - this.lon0 < -180) x += 360; return x; };
    $('route-close').onclick = () => this.toggle(false);
    this.world = null;
    loadWorld().then((w) => { this.world = w; if (this.open) this._t = 1; });
  }

  toggle(force) {
    this.open = force ?? !this.open;
    $('route-map').style.display = this.open ? 'block' : 'none';
    if (this.open) { this._t = 1; this.resize(); }
  }

  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.floor(window.innerWidth * dpr);
    this.canvas.height = Math.floor(window.innerHeight * dpr);
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.dpr = dpr;
  }

  /** @param {number} simT a repülés órája (mp), @param {object} st a gép állapota */
  update(dt, simT, st) {
    if (!this.open) return;
    this._t += dt;
    if (this._t < 0.2) return;
    this._t = 0;
    this._draw(simT, st);
  }

  _draw(simT, st) {
    const c = this.ctx, W = this.canvas.width, H = this.canvas.height, dpr = this.dpr;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, W, H);
    const pad = 140 * dpr;
    let minLo = Infinity, maxLo = -Infinity, minLa = Infinity, maxLa = -Infinity;
    for (let k = 0; k < this.lons.length; k++) {
      minLo = Math.min(minLo, this.lons[k]); maxLo = Math.max(maxLo, this.lons[k]);
      minLa = Math.min(minLa, this.lats[k]); maxLa = Math.max(maxLa, this.lats[k]);
    }
    const spanX = Math.max(maxLo - minLo, 4) * D2R;
    const my0 = merc(minLa), my1 = merc(maxLa);
    const spanY = Math.max(my1 - my0, 0.07);
    const sc = Math.min((W - 2 * pad) / spanX, (H - 2 * pad - 60 * dpr) / spanY);
    const cx = (minLo + maxLo) / 2, cyM = (my0 + my1) / 2;
    const X = (lon) => W / 2 + (this.unwrap(lon) - cx) * D2R * sc;
    const Y = (lat) => H / 2 + 30 * dpr - (merc(lat) - cyM) * sc;
    // háttér + rács
    c.fillStyle = '#10305a'; c.fillRect(0, 0, W, H);
    const rawX = (lon) => W / 2 + (lon - cx) * D2R * sc;
    const latOfY = (y) => { const m = cyM + (H / 2 + 30 * dpr - y) / sc; return (2 * Math.atan(Math.exp(m)) - Math.PI / 2) * R2D; };
    drawWorldMercator(c, this.world, H, rawX, latOfY, cx - (W / 2 / sc) * R2D, cx + (W / 2 / sc) * R2D);
    c.fillStyle = 'rgba(6,16,34,0.30)'; c.fillRect(0, 0, W, H); // a térkép fölé sötét fátyol, hogy az útvonal jól látsszon
    c.lineWidth = dpr;
    c.strokeStyle = 'rgba(220,235,255,0.22)';
    c.fillStyle = 'rgba(235,245,255,0.7)';
    c.font = `${11 * dpr}px Helvetica, Arial, sans-serif`;
    const stepDeg = (maxLo - minLo) > 100 ? 30 : (maxLo - minLo) > 40 ? 10 : 5;
    for (let lo = Math.floor((minLo - 60) / stepDeg) * stepDeg; lo <= maxLo + 60; lo += stepDeg) {
      const x = X(lo); c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke();
      c.fillText(`${((lo + 540) % 360) - 180}°`, x + 4 * dpr, H - 8 * dpr);
    }
    for (let la = -80; la <= 80; la += stepDeg) {
      const y = Y(la); c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke();
      c.fillText(`${la}°`, 6 * dpr, y - 3 * dpr);
    }
    // egyéb repterek halványan
    c.font = `${10 * dpr}px Helvetica, Arial, sans-serif`;
    for (const a of this.airports) {
      const x = X(a.lon), y = Y(a.lat);
      if (x < 0 || x > W || y < 0 || y > H) continue;
      c.fillStyle = 'rgba(159,208,255,0.35)';
      c.beginPath(); c.arc(x, y, 2.5 * dpr, 0, 7); c.fill();
      c.fillText(a.iata, x + 5 * dpr, y - 4 * dpr);
    }
    // útvonal: a megtett rész teli, a hátralévő szaggatott
    const cur = Math.max(0, Math.min(this.plan.n - 1, simT));
    const ci = cur / (this.plan.n - 1);
    const path = (k0, k1) => { c.beginPath(); for (let k = k0; k <= k1; k++) { const x = X(this.lons[k]), y = Y(this.lats[k]); if (k === k0) c.moveTo(x, y); else c.lineTo(x, y); } c.stroke(); };
    let kc = 0;
    while (kc < this.idx.length - 1 && this.idx[kc + 1] <= cur) kc++;
    c.lineWidth = 3 * dpr; c.strokeStyle = this.airline?.primary && this.airline.primary !== '#ffffff' ? '#6aa5ff' : '#6aa5ff';
    path(0, kc);
    c.lineWidth = 2 * dpr; c.setLineDash([8 * dpr, 7 * dpr]); c.strokeStyle = 'rgba(255,255,255,0.65)';
    path(kc, this.idx.length - 1);
    c.setLineDash([]);
    // reptér-jelölők
    const mark = (ap, label, col) => {
      const x = X(ap.lon), y = Y(ap.lat);
      c.fillStyle = col; c.strokeStyle = '#fff'; c.lineWidth = 2 * dpr;
      c.beginPath(); c.arc(x, y, 7 * dpr, 0, 7); c.fill(); c.stroke();
      c.fillStyle = '#fff'; c.font = `bold ${15 * dpr}px Helvetica, Arial, sans-serif`;
      c.fillText(`${ap.iata} · ${ap.city}`, x + 12 * dpr, y - 8 * dpr);
      c.font = `${12 * dpr}px Helvetica, Arial, sans-serif`;
      c.fillStyle = 'rgba(255,255,255,0.7)';
      c.fillText(label, x + 12 * dpr, y + 9 * dpr);
    };
    mark(this.depAp, 'indulás', '#2f7bff');
    mark(this.arrAp, 'érkezés', '#27ae60');
    // a gép
    const j = Math.min(this.idx.length - 1, kc + 1);
    const span = Math.max(1, this.idx[j] - this.idx[kc]);
    const f = Math.max(0, Math.min(1, (cur - this.idx[kc]) / span));
    const lo = this.lons[kc] + (this.lons[j] - this.lons[kc]) * f;
    const la = this.lats[kc] + (this.lats[j] - this.lats[kc]) * f;
    const px = X(lo), py = Y(la);
    const ang = Math.atan2(Y(this.lats[j]) - Y(this.lats[kc]), X(this.lons[j]) - X(this.lons[kc]));
    const man = this.manual?.active && st && Number.isFinite(st.lat);
    if (man) {
      // kézi módban a zöld pont a terv szerinti hely, a sárga gép a valódi
      c.fillStyle = 'rgba(80,255,140,0.95)'; c.strokeStyle = '#06210f'; c.lineWidth = 1.5 * dpr;
      c.beginPath(); c.arc(px, py, 6 * dpr, 0, 7); c.fill(); c.stroke();
      c.fillStyle = '#fff'; c.font = `${11 * dpr}px Helvetica, Arial, sans-serif`; c.fillText('itt kellene lenned', px + 10 * dpr, py + 18 * dpr);
    }
    const ax = man ? X(st.lon) : px, ay = man ? Y(st.lat) : py;
    const aang = man ? (st.hdg - 90) * Math.PI / 180 : ang;
    c.save(); c.translate(ax, ay); c.rotate(Number.isFinite(aang) && (man || j !== kc) ? aang : 0);
    c.fillStyle = '#ffd24a'; c.strokeStyle = '#1a1a1a'; c.lineWidth = 1.5 * dpr;
    c.beginPath(); c.moveTo(16 * dpr, 0); c.lineTo(-11 * dpr, -10 * dpr); c.lineTo(-6 * dpr, 0); c.lineTo(-11 * dpr, 10 * dpr); c.closePath(); c.fill(); c.stroke();
    c.restore();
    // hátralévő táv és idő
    const done = this.cum[kc] + (this.cum[j] - this.cum[kc]) * f;
    const total = this.cum[this.cum.length - 1];
    const remKm = Math.max(0, (total - done) / 1000);
    const remS = Math.max(0, this.plan.parkedIndex - cur);
    const h = Math.floor(remS / 3600), m = Math.floor((remS % 3600) / 60);
    $('route-title').textContent = `${this.depAp.city} (${this.depAp.iata}) → ${this.arrAp.city} (${this.arrAp.iata})`;
    $('route-rem').textContent = `Hátralévő távolság: ${Math.round(remKm).toLocaleString('hu-HU')} km`;
    $('route-time').textContent = `Hátralévő idő: ${h} óra ${String(m).padStart(2, '0')} perc`;
    $('route-bar').firstElementChild.style.width = `${Math.round(ci * 100)}%`;
    const ref = this.manual?.active ? ` · Terv szerint: ${Math.round(this.plan.h[Math.round(cur)] * 3.28084).toLocaleString('hu-HU')} láb (talaj felett), ${Math.round(this.plan.v[Math.round(cur)] * 1.94384)} csomó` : '';
    $('route-alt').textContent = st && Number.isFinite(st.altMsl) ? `Magasság: ${Math.round(st.altMsl * 3.28084).toLocaleString('hu-HU')} láb · Sebesség: ${Math.round((st.v || 0) * 1.94384)} csomó` + ref : '';
  }
}
