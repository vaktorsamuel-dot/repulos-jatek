// Napszak, időjárás és turbulencia a repüléshez.
//
// A Google 3D csempék fotókból készültek, a nappali fény és az árnyékok bele vannak sütve. Ezért a napszakot nem újravilágítással, hanem a csempék
// színezésével oldjuk meg (egyedi shader): sötétítés, kékes éjszakai árnyalat, meleg naplemente, szürkítés felhős/esős időben, távolsági köd.
// Nem megvalósítható szépen: éjszakai városfények és kivilágított ablakok (a textúrákban nincsenek), a sütött árnyékok iránya (nem követi a napot),
// önálló felhőalakzatok. Ezekre nem készült pótlék; a „felhős” időjárás borult, szürke ég és fátyol.
import * as Cesium from 'cesium';

export const TOD = {
  morning: { label: 'Reggel', solar: 7.0 },
  noon: { label: 'Dél', solar: 12.0 },
  sunset: { label: 'Naplemente', solar: 17.7 },
  night: { label: 'Éjszaka', solar: 23.5 },
};
export const TOD_ORDER = ['morning', 'noon', 'sunset', 'night'];
export const WX = {
  clear: { label: 'Tiszta' },
  cloudy: { label: 'Felhős' },
  rain: { label: 'Eső' },
  fog: { label: 'Köd' },
};
export const WX_ORDER = ['clear', 'cloudy', 'rain', 'fog'];

const D2R = Math.PI / 180;
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

const DAY0 = Date.UTC(2026, 8, 23); // az őszi napéjegyenlőség napja: a napszakok helyfüggetlenek (nappal ~12 óra mindenhol)
const DAY_N = 266;

/** Napidő eltérése az óra szerinti időtől (percben, egyenlítői egyenlet). */
function eqTime(n) {
  const B = (2 * Math.PI * (n - 81)) / 364;
  return 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
}

/** A Nap magassága a horizont felett (fok) az adott pillanatban és helyen. */
export function sunElevation(ms, lat, lon) {
  const d = new Date(ms);
  const n = Math.floor((ms - Date.UTC(d.getUTCFullYear(), 0, 0)) / 86400000);
  const hoursUTC = d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600;
  const st = hoursUTC + lon / 15 + eqTime(n) / 60; // valódi napidő
  const decl = 23.44 * D2R * Math.sin((2 * Math.PI * (284 + n)) / 365);
  const H = 15 * (st - 12) * D2R;
  const la = lat * D2R;
  return Math.asin(Math.sin(la) * Math.sin(decl) + Math.cos(la) * Math.cos(decl) * Math.cos(H)) / D2R;
}

/** Az UTC időpont (ms), amikor a hosszúságon a valódi napidő = solar óra. */
function utcForSolar(solarH, lon) {
  return DAY0 + (solarH - lon / 15 - eqTime(DAY_N) / 60) * 3600000;
}

/**
 * A repülés órájának kezdőpontja: a célreptéren a megérkezéskor a helyi (valódi) napidő a választott napszak.
 * @returns {number} UTC ms a repülés 0. másodpercében
 */
export function startTimeMs(todId, arrLon, parkedS) {
  return utcForSolar(TOD[todId].solar, arrLon) - parkedS * 1000;
}

/** Menüinfó: becsült helyi napidő az indulásnál és az érkezésnél (nem időzóna szerinti óra). */
export function localTimes(todId, depLon, arrLon, parkedS) {
  const t0 = startTimeMs(todId, arrLon, parkedS);
  const fmt = (ms, lon) => {
    const d = new Date(ms + (lon / 15 + eqTime(DAY_N) / 60) * 3600000); // valódi napidő
    return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
  };
  return { dep: fmt(t0, depLon), arr: fmt(t0 + parkedS * 1000, arrLon) };
}

const rgb = (r, g, b) => new Cesium.Cartesian3(r, g, b);
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

export class Environment {
  /** @param {{viewer:any, tileset:any, model:any, tod:string, wx:string, turb:boolean, parkedS:number, arrLon:number, rainCanvas:HTMLCanvasElement, interiorHost:HTMLElement, drops:number}} o */
  constructor(o) {
    this.viewer = o.viewer;
    this.tileset = o.tileset;
    this.model = o.model;
    this.extra = []; // további Cesium-modellek (földi járművek), amelyek ugyanazt a fényt kapják
    this.tod = o.tod in TOD ? o.tod : 'noon';
    this.wx = o.wx in WX ? o.wx : 'clear';
    this.turb = !!o.turb;
    this.t0 = startTimeMs(this.tod, o.arrLon, o.parkedS);
    this.canvas = o.rainCanvas;
    this.host = o.interiorHost;
    this.nDrops = o.drops ?? 140;
    this.jd = new Cesium.JulianDate();
    this.clock = 0; // valós idő (mp): a rázkódás nem gyorsul az időgyorsítással
    this.daylight = 1;
    this.rainLevel = 0;
    this.turbLevel = 0;
    this._shader = new Cesium.CustomShader({
      lightingModel: Cesium.LightingModel.UNLIT,
      uniforms: {
        u_tint: { type: Cesium.UniformType.VEC3, value: rgb(1, 1, 1) },
        u_gray: { type: Cesium.UniformType.FLOAT, value: 0 },
        u_fogColor: { type: Cesium.UniformType.VEC3, value: rgb(0.7, 0.8, 0.9) },
        u_fogDensity: { type: Cesium.UniformType.FLOAT, value: 0 },
      },
      fragmentShaderText: `
        void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
          vec3 c = material.diffuse;
          float g = dot(c, vec3(0.299, 0.587, 0.114));
          c = mix(c, vec3(g), u_gray) * u_tint;
          float dist = length(fsInput.attributes.positionEC);
          float f = 1.0 - exp(-u_fogDensity * dist);
          material.diffuse = mix(c, u_fogColor, clamp(f, 0.0, 1.0));
        }`,
    });
    if (this.tileset) this.tileset.customShader = this._shader;
    this.drops = Array.from({ length: this.nDrops }, () => ({ x: Math.random(), y: Math.random(), v: 0.7 + Math.random() * 0.8, l: 0.4 + Math.random() * 0.9 }));
    this._lastNight = -1;
  }

  setModel(model) { this.model = model; }

  /**
   * Képkockánként. A dt valós idő, a simT a repülés órája.
   * @returns {{pitch:number, roll:number, heave:number, level:number}} rázkódás a gép pózához (fok, fok, méter)
   */
  update(dt, simT, { lat, lon, agl, speed, view }, interior = null) {
    this.clock += dt;
    const ms = this.t0 + simT * 1000;
    Cesium.JulianDate.fromDate(new Date(ms), this.jd);
    this.viewer.clock.currentTime = this.jd; // a Nap a repülés idejéhez igazodik (a gép modelljének fénye, az égbolt)
    const e = sunElevation(ms, lat, lon);
    const d = smooth(-7, 9, e);
    const warm = Math.exp(-(((e - 2.5) / 5.5) ** 2));
    this.daylight = d;
    const wx = this.wx;
    const ov = { clear: 0, cloudy: 0.8, rain: 1, fog: 0.7 }[wx];
    // ---- a csempék színe
    const night = [0.075, 0.095, 0.17];
    let tint = mix3(night, [1, 1, 1], d);
    tint = mix3(tint, [tint[0] * 1.0, tint[1] * 0.8, tint[2] * 0.62], warm * 0.85);
    const br = { clear: 1, cloudy: 0.84, rain: 0.68, fog: 0.9 }[wx];
    tint = tint.map((v) => v * br);
    const gray = { clear: 0, cloudy: 0.45, rain: 0.6, fog: 0.35 }[wx];
    this._shader.setUniform('u_tint', rgb(tint[0], tint[1], tint[2]));
    this._shader.setUniform('u_gray', gray);
    // ---- köd / fátyol (a ködréteg a földközeli: fölötte gyengül)
    const layer = wx === 'fog' || wx === 'rain' ? lerp(1, 0.12, smooth(500, 1800, agl)) : 1;
    const dens = { clear: 0, cloudy: 1 / 90000, rain: 1 / 11000, fog: 1 / 1700 }[wx] * layer;
    const dayFog = { clear: [0.7, 0.8, 0.92], cloudy: [0.66, 0.69, 0.73], rain: [0.45, 0.48, 0.52], fog: [0.78, 0.8, 0.82] }[wx];
    let fc = mix3([0.03, 0.04, 0.08], dayFog, d);
    fc = mix3(fc, [0.92, 0.6, 0.42], warm * (wx === 'clear' ? 0.7 : 0.3));
    this._shader.setUniform('u_fogColor', rgb(fc[0], fc[1], fc[2]));
    this._shader.setUniform('u_fogDensity', dens);
    // ---- égbolt
    const sc = this.viewer.scene;
    if (sc.skyAtmosphere) {
      sc.skyAtmosphere.brightnessShift = -(1 - d) * 0.85 - ov * 0.25;
      sc.skyAtmosphere.saturationShift = -ov * 0.7;
    }
    sc.sun && (sc.sun.show = wx === 'clear' && d > 0.02);
    sc.moon && (sc.moon.show = wx === 'clear' && d < 0.4);
    if (sc.skyBox) sc.skyBox.show = wx === 'clear' && d < 0.7;
    // ---- a gép modelljének fénye
    {
      const k = lerp(0.5, 1, d) * (1 - ov * 0.2);
      const lc = rgb(k * lerp(1, 1.1, warm), k * lerp(1, 0.88, warm), k * lerp(1, 0.75, warm));
      for (const m of this.model ? [this.model, ...this.extra] : this.extra) m.lightColor = lc;
    }
    // ---- eső
    const aboveRain = 1 - smooth(3500, 6500, agl);
    this.rainLevel = wx === 'rain' ? aboveRain : 0;
    this._drawRain(dt, this.rainLevel, speed || 0);
    // ---- rázkódás
    const airborne = smooth(50, 400, agl);
    const t = this.clock;
    const n1 = (Math.sin(1.7 * t) + 0.7 * Math.sin(2.9 * t + 1.3) + 0.5 * Math.sin(5.3 * t + 2.1)) / 2.2;
    const n2 = (Math.sin(1.3 * t + 0.4) + 0.8 * Math.sin(3.7 * t + 2.2) + 0.45 * Math.sin(6.1 * t)) / 2.25;
    const n3 = (Math.sin(1.1 * t + 2) + 0.6 * Math.sin(2.3 * t + 0.5)) / 1.6;
    const env = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(0.19 * t + 0.7 * Math.sin(0.05 * t))) ** 2;
    const amp = (this.turb ? 1 : 0) + (wx === 'rain' ? 0.07 : 0);
    const level = Math.min(1.1, amp) * airborne;
    const buzz = Math.sin(13 * t) * 0.35 + Math.sin(17.3 * t + 1) * 0.25;
    this.turbLevel = this.turb ? env * airborne : 0;
    const out = {
      roll: level * (2.2 * env * n1 + 0.35 * buzz),
      pitch: level * (1.1 * env * n2 + 0.25 * buzz),
      heave: level * 0.9 * env * n3,
      level,
    };
    // az utastér rétege (a belső nézetben a gépváz rázkódik: csak kicsi, olcsó eltolás)
    if (this.host) {
      const a = out.level;
      this.host.style.transform = a > 0.01 ? `translate(${(out.roll * 1.6).toFixed(2)}px, ${(out.heave * 5 + out.pitch * 2).toFixed(2)}px) rotate(${(out.roll * 0.06).toFixed(3)}deg)` : '';
    }
    // az utastér fényei éjjel halványodnak (csak ha változott)
    const nightLevel = Math.round((1 - d) * 50) / 50;
    if (interior && nightLevel !== this._lastNight) {
      this._lastNight = nightLevel;
      interior.setLightLevel(1 - 0.8 * nightLevel);
    }
    return out;
  }

  _drawRain(dt, level, speed) {
    const cv = this.canvas;
    if (!cv) return;
    if (level < 0.02) {
      if (cv.style.display !== 'none') { cv.style.display = 'none'; }
      return;
    }
    if (cv.style.display !== 'block') cv.style.display = 'block';
    const W = window.innerWidth, H = window.innerHeight;
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const c = cv.getContext('2d');
    c.clearRect(0, 0, W, H);
    c.strokeStyle = 'rgba(205,220,240,0.42)';
    c.lineWidth = 1.3;
    const slant = Math.min(1, speed / 240) * 0.85; // gyorsabb gépnél ferdébb eső
    const n = Math.floor(this.drops.length * level);
    c.beginPath();
    for (let i = 0; i < n; i++) {
      const p = this.drops[i];
      p.y += p.v * dt * 1.7;
      p.x -= p.v * dt * 1.7 * slant * (H / W);
      if (p.y > 1.05 || p.x < -0.05) { p.y = -0.05; p.x = Math.random() * 1.1; }
      const x = p.x * W, y = p.y * H;
      const L = 20 + p.l * 40;
      c.moveTo(x, y);
      c.lineTo(x + Math.sin(Math.atan(slant)) * L * 0.9, y - Math.cos(Math.atan(slant)) * L);
    }
    c.stroke();
  }

  dispose() {
    if (this.tileset) this.tileset.customShader = undefined;
    if (this.canvas) this.canvas.style.display = 'none';
    if (this.host) this.host.style.transform = '';
  }
}
