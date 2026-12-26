// Földrajzi segédfüggvények (WGS84 ellipszoid). Nincs külső függőség, Node-ban is fut.
const A = 6378137.0;
const F = 1 / 298.257223563;
const E2 = F * (2 - F);
export const D2R = Math.PI / 180;
export const R2D = 180 / Math.PI;

export const wrap360 = (a) => ((a % 360) + 360) % 360;
export const wrap180 = (a) => {
  const x = wrap360(a);
  return x > 180 ? x - 360 : x;
};
export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
export const smoothstep = (x) => {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
};

/** Meridián- (M) és harántgörbületi (N) sugár adott szélességen. */
export function radii(latDeg) {
  const s = Math.sin(latDeg * D2R);
  const w = 1 - E2 * s * s;
  return { M: (A * (1 - E2)) / (w * Math.sqrt(w)), N: A / Math.sqrt(w) };
}

/** Pont léptetése adott irányba (fok, valódi észak) adott távolsággal (m). Rövid lépésekre pontos. */
export function advance(lat, lon, bearingDeg, dist) {
  const b = bearingDeg * D2R;
  const dn = dist * Math.cos(b);
  const de = dist * Math.sin(b);
  const r0 = radii(lat);
  const latMid = lat + (0.5 * dn) / r0.M * R2D;
  const r = radii(latMid);
  return {
    lat: lat + (dn / r.M) * R2D,
    lon: lon + (de / (r.N * Math.cos(latMid * D2R))) * R2D,
  };
}

/** Helyi kelet–észak koordináta (m) a (lat0,lon0) ponthoz képest. */
export function toENU(lat0, lon0, lat, lon) {
  const r = radii(lat0);
  return {
    e: wrap180(lon - lon0) * D2R * r.N * Math.cos(lat0 * D2R),
    n: (lat - lat0) * D2R * r.M,
  };
}

/** Visszaváltás: helyi kelet–észak (m) → szélesség/hosszúság. */
export function fromENU(lat0, lon0, e, n) {
  const r = radii(lat0);
  return {
    lat: lat0 + (n / r.M) * R2D,
    lon: lon0 + (e / (r.N * Math.cos(lat0 * D2R))) * R2D,
  };
}

/** Kezdő irány (fok) az 1. pontból a 2. felé (gömbi képlet, a nagykör iránya). */
export function initialBearing(lat1, lon1, lat2, lon2) {
  const p1 = lat1 * D2R;
  const p2 = lat2 * D2R;
  const dl = (lon2 - lon1) * D2R;
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return wrap360(Math.atan2(y, x) * R2D);
}

/** Pontos ellipszoidi távolság (Vincenty inverz), méterben. */
export function distance(lat1, lon1, lat2, lon2) {
  const b = A * (1 - F);
  const L = (lon2 - lon1) * D2R;
  const U1 = Math.atan((1 - F) * Math.tan(lat1 * D2R));
  const U2 = Math.atan((1 - F) * Math.tan(lat2 * D2R));
  const sU1 = Math.sin(U1), cU1 = Math.cos(U1);
  const sU2 = Math.sin(U2), cU2 = Math.cos(U2);
  let lambda = L;
  let sinSigma, cosSigma, sigma, cosSqAlpha, cos2SigmaM;
  for (let i = 0; i < 100; i++) {
    const sl = Math.sin(lambda), cl = Math.cos(lambda);
    sinSigma = Math.hypot(cU2 * sl, cU1 * sU2 - sU1 * cU2 * cl);
    if (sinSigma === 0) return 0;
    cosSigma = sU1 * sU2 + cU1 * cU2 * cl;
    sigma = Math.atan2(sinSigma, cosSigma);
    const sinAlpha = (cU1 * cU2 * sl) / sinSigma;
    cosSqAlpha = 1 - sinAlpha * sinAlpha;
    cos2SigmaM = cosSqAlpha !== 0 ? cosSigma - (2 * sU1 * sU2) / cosSqAlpha : 0;
    const C = (F / 16) * cosSqAlpha * (4 + F * (4 - 3 * cosSqAlpha));
    const prev = lambda;
    lambda = L + (1 - C) * F * sinAlpha * (sigma + C * sinSigma * (cos2SigmaM + C * cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM)));
    if (Math.abs(lambda - prev) < 1e-12) break;
  }
  const uSq = (cosSqAlpha * (A * A - b * b)) / (b * b);
  const A1 = 1 + (uSq / 16384) * (4096 + uSq * (-768 + uSq * (320 - 175 * uSq)));
  const B1 = (uSq / 1024) * (256 + uSq * (-128 + uSq * (74 - 47 * uSq)));
  const dSigma = B1 * sinSigma * (cos2SigmaM + (B1 / 4) * (cosSigma * (-1 + 2 * cos2SigmaM * cos2SigmaM) - (B1 / 6) * cos2SigmaM * (-3 + 4 * sinSigma * sinSigma) * (-3 + 4 * cos2SigmaM * cos2SigmaM)));
  return b * A1 * (sigma - dSigma);
}
