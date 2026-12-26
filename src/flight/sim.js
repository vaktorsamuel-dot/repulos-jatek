// Automatikus repülés: előre kiszámolt pályatábla (1 mp-es lépések), amiből a játék bármely időpontot lekérdezhet.
// A magasság (h) a helyi talaj feletti érték; a valódi (ellipszoid feletti) magasságot a játék a Google 3D
// felszínéből mért talajmagassággal adja hozzá (lásd ground.js). Így a gép nem lebeg és nem süllyed a kifutón.
import { D2R, R2D, wrap360, wrap180, clamp, smoothstep, advance, toENU, initialBearing, distance } from './geo.js';

export const DEFAULTS = {
  vrMS: 72, // elemelkedési sebesség (~140 kt)
  vApproachMS: 70, // végső beállás sebessége (~136 kt)
  vClimbLowMS: 129, // 250 kt 10 000 láb alatt
  vCruiseMS: 230, // ~450 kt
  cruiseAltM: 10668, // FL350
  lowAltM: 3048, // 10 000 láb
  vsClimbMS: 11,
  vsDescentMS: 15,
  rollAccelMS2: 2.0,
  brakeDecelMS2: 2.4,
  accelAirMS2: 0.9,
  decelAirMS2: 0.7,
  maxBankDeg: 25,
  glideDeg: 3,
  thresholdCrossM: 15,
  holdS: 6,
  fixDistM: 60000,
  interceptRangeM: 150000,
};

export const PHASE = { HOLD: 0, ROLL: 1, CLIMB: 2, CRUISE: 3, DESCENT: 4, FINAL: 5, ROLLOUT: 6, STOPPED: 7 };
export const PHASE_NAMES = ['Indulás előtt', 'Nekifutás', 'Emelkedés', 'Utazómagasság', 'Süllyedés', 'Végső beállás', 'Kifutás', 'Megállt'];

/** Kifutóvég választása: a leghosszabbak közül az, amelyik iránya a kívánt iránytól a legkevésbé tér el. */
export function pickRunwayEnd(airport, desiredHeadingDeg) {
  const maxLen = Math.max(...airport.runways.map((r) => r.lengthM));
  let best = null;
  for (const rw of airport.runways) {
    if (rw.lengthM < 0.75 * maxLen) continue;
    for (const end of rw.ends) {
      const diff = Math.abs(wrap180(end.headingDeg - desiredHeadingDeg));
      const score = diff - rw.lengthM * 1e-4; // döntetlennél a hosszabb nyer
      if (!best || score < best.score) best = { score, rw, end };
    }
  }
  const { rw, end } = best;
  const landing = advance(end.lat, end.lon, end.headingDeg, end.displacedM || 0);
  return {
    runwayId: rw.id,
    ident: end.ident,
    lat: end.lat,
    lon: end.lon,
    headingDeg: end.headingDeg,
    runwayLengthM: rw.lengthM,
    displacedM: end.displacedM || 0,
    landingLat: landing.lat,
    landingLon: landing.lon,
  };
}

export function planFlight(depAp, arrAp, perfIn = {}) {
  const P = { ...DEFAULTS, ...perfIn };
  const tanGlide = Math.tan(P.glideDeg * D2R);
  const flareTau = (P.thresholdCrossM + 3) / tanGlide; // a kiegyenlítés időállandója (m)
  const g = 9.80665;

  const bearingOut = initialBearing(depAp.lat, depAp.lon, arrAp.lat, arrAp.lon);
  const bearingIn = wrap360(initialBearing(arrAp.lat, arrAp.lon, depAp.lat, depAp.lon) + 180);
  const dep = pickRunwayEnd(depAp, bearingOut);
  const arr = pickRunwayEnd(arrAp, bearingIn);

  const T = { lat: arr.landingLat, lon: arr.landingLon };
  const rx = Math.sin(arr.headingDeg * D2R);
  const ry = Math.cos(arr.headingDeg * D2R);
  const fix = advance(T.lat, T.lon, arr.headingDeg + 180, P.fixDistM);
  const dRx = Math.sin(dep.headingDeg * D2R);
  const dRy = Math.cos(dep.headingDeg * D2R);

  const totalDist = distance(depAp.lat, depAp.lon, arrAp.lat, arrAp.lon);
  const cruiseH = clamp(totalDist * 0.012, 3000, P.cruiseAltM);
  const wScale = Math.min(400000, 0.5 * totalDist);

  const capH = (u, d) => {
    if (u >= 0 && d < 4000) return Math.max(-3, (P.thresholdCrossM + 3) * Math.exp(-u / flareTau) - 3);
    return P.thresholdCrossM + d * tanGlide;
  };

  // állapot
  const start = advance(dep.lat, dep.lon, dep.headingDeg, 60);
  let lat = start.lat, lon = start.lon, hdg = dep.headingDeg;
  let v = 0, h = 0, omega = 0;
  let airborne = false, landed = false, latch = false, descMode = false;
  let tAir = 0, tLand = 0, stopCount = 0;
  let pitchS = 0, rollS = 0, vs = 0;

  const out = { lat: [], lon: [], h: [], hdg: [], pitch: [], roll: [], v: [], vs: [], dRem: [], w: [], uDep: [], uArr: [], phase: [] };
  const dt = 1;

  for (let i = 0; i < 30000; i++) {
    const a = toENU(arr.landingLat, arr.landingLon, lat, lon);
    const u = a.e * rx + a.n * ry; // a küszöbtől mért távolság a leszállási irányban (a küszöb előtt negatív)
    const cross = -a.e * ry + a.n * rx;
    const dGC = distance(lat, lon, T.lat, T.lon);
    const dRem = landed ? Math.max(0, -u) : u < 0 ? dGC : 0;
    const d0 = toENU(dep.lat, dep.lon, lat, lon);
    const uDep = d0.e * dRx + d0.n * dRy;
    const w = landed ? 1 : smoothstep(clamp(1 - dRem / wScale, 0, 1));

    // fázis
    let phase;
    if (landed) phase = v > 0.5 ? PHASE.ROLLOUT : PHASE.STOPPED;
    else if (!airborne) phase = i < P.holdS ? PHASE.HOLD : PHASE.ROLL;
    else if (descMode) phase = dGC < 25000 ? PHASE.FINAL : PHASE.DESCENT;
    else phase = h < cruiseH - 60 ? PHASE.CLIMB : PHASE.CRUISE;

    // dőlés és bólintás a rögzítéshez
    const aoa = 3 + 5 * clamp((120 - v) / 60, 0, 1);
    let pitchT;
    if (landed) pitchT = 4 * Math.max(0, 1 - tLand / 4);
    else if (!airborne) pitchT = 8 * smoothstep((v - (P.vrMS - 12)) / 12);
    else pitchT = Math.atan2(vs, Math.max(v, 1)) * R2D + aoa;
    pitchS = airborne || landed ? pitchS + (pitchT - pitchS) * 0.25 : pitchT;

    const bankT = airborne ? clamp(Math.atan((v * omega * D2R) / g) * R2D, -P.maxBankDeg, P.maxBankDeg) : 0;
    rollS += (bankT - rollS) * 0.3;

    out.lat.push(lat); out.lon.push(lon); out.h.push(h); out.hdg.push(hdg);
    out.pitch.push(pitchS); out.roll.push(rollS); out.v.push(v); out.vs.push(vs);
    out.dRem.push(dRem); out.w.push(w); out.uDep.push(uDep); out.uArr.push(u); out.phase.push(phase);

    if (landed && v <= 0.05) {
      if (++stopCount >= 12) break;
      continue;
    }

    // ---- léptetés ----
    let vNew = v, hNew = h, omegaNew = omega;
    if (!airborne && !landed) {
      // földi nekifutás
      if (i >= P.holdS) vNew = v + P.rollAccelMS2 * dt;
      if (vNew >= P.vrMS) airborne = true;
      hNew = 0;
      omegaNew = 0;
      vs = 0;
    } else if (landed) {
      tLand += dt;
      vNew = Math.max(0, v - P.brakeDecelMS2 * dt);
      hNew = 0;
      omegaNew = 0;
      vs = 0;
      hdg += wrap180(arr.headingDeg - hdg) * 0.5;
    } else {
      tAir += dt;
      // irány
      let desired;
      if (h < 250 && !latch && tAir < 60) desired = dep.headingDeg;
      else {
        if (!latch && dGC < P.interceptRangeM && u < -20000) latch = true;
        if (latch) {
          const L = Math.max(8000, 1.8 * Math.abs(cross));
          const te = rx * (u + L), tn = ry * (u + L);
          desired = wrap360(Math.atan2(te - a.e, tn - a.n) * R2D);
        } else {
          desired = initialBearing(lat, lon, fix.lat, fix.lon);
        }
      }
      const omegaMax = Math.min(3, ((g * Math.tan(P.maxBankDeg * D2R)) / Math.max(v, 50)) * R2D);
      const rateT = clamp(wrap180(desired - hdg) / 5, -omegaMax, omegaMax);
      omegaNew = omega + clamp(rateT - omega, -1.2 * dt, 1.2 * dt);

      // magasság
      const cap = capH(u, dGC);
      if (!descMode && cap < cruiseH - 50 && u < 0) descMode = true;
      const target = Math.min(cruiseH, cap);
      const vsUp = Math.min(P.vsClimbMS, 1.5 + tAir * 1.5) * (h > 7000 ? 0.65 : 1);
      const dh = clamp(target - h, -P.vsDescentMS * dt, vsUp * dt);
      hNew = h + dh;
      vs = dh / dt;

      // sebesség
      let vt;
      if (u >= 0 && dGC < 4000) vt = P.vApproachMS * 0.97;
      else if (descMode) {
        if (h > P.lowAltM + 250) vt = P.vCruiseMS;
        else if (dGC > 25000) vt = P.vClimbLowMS;
        else vt = P.vApproachMS + (P.vClimbLowMS - P.vApproachMS) * clamp((dGC - 8000) / 17000, 0, 1);
      } else vt = h < P.lowAltM ? P.vClimbLowMS : P.vCruiseMS;
      vNew = v + clamp(vt - v, -P.decelAirMS2 * dt, P.accelAirMS2 * dt);

      // földetérés
      if (u >= 0 && dGC < 4000 && target <= 0) {
        landed = true;
        airborne = false;
        hNew = 0;
        vs = 0;
        omegaNew = 0;
      }
    }

    const hdgNew = wrap360(hdg + 0.5 * (omega + omegaNew) * dt);
    const hdgMid = wrap360(hdg + 0.25 * (omega + omegaNew) * dt);
    const step = advance(lat, lon, hdgMid, 0.5 * (v + vNew) * dt);
    lat = step.lat; lon = step.lon; hdg = hdgNew;
    v = vNew; h = hNew; omega = omegaNew;
  }

  const n = out.lat.length;
  const f64 = (a) => Float64Array.from(a);
  const f32 = (a) => Float32Array.from(a);
  const phaseArr = Uint8Array.from(out.phase);
  const finalIndex = phaseArr.findIndex((p) => p === PHASE.FINAL);
  return {
    n,
    durationS: n - 1,
    dt,
    dep,
    arr,
    depAirport: depAp,
    arrAirport: arrAp,
    totalDistM: totalDist,
    cruiseH,
    finalIndex: finalIndex < 0 ? Math.max(0, n - 120) : finalIndex,
    lat: f64(out.lat), lon: f64(out.lon),
    h: f32(out.h), hdg: f32(out.hdg), pitch: f32(out.pitch), roll: f32(out.roll),
    v: f32(out.v), vs: f32(out.vs), dRem: f32(out.dRem), w: f32(out.w),
    uDep: f32(out.uDep), uArr: f32(out.uArr), phase: phaseArr,
  };
}

/** A pálya állapota a t. másodpercben (lineáris interpoláció a mintapontok között). */
export function sampleAt(plan, t, o = {}) {
  const tt = clamp(t, 0, plan.n - 1);
  const i = Math.min(Math.floor(tt), plan.n - 2);
  const f = tt - i;
  const j = i + 1;
  const lerp = (a, b) => a + (b - a) * f;
  o.lat = lerp(plan.lat[i], plan.lat[j]);
  o.lon = lerp(plan.lon[i], plan.lon[j]);
  o.h = lerp(plan.h[i], plan.h[j]);
  o.hdg = wrap360(plan.hdg[i] + wrap180(plan.hdg[j] - plan.hdg[i]) * f);
  o.pitch = lerp(plan.pitch[i], plan.pitch[j]);
  o.roll = lerp(plan.roll[i], plan.roll[j]);
  o.v = lerp(plan.v[i], plan.v[j]);
  o.vs = lerp(plan.vs[i], plan.vs[j]);
  o.dRem = lerp(plan.dRem[i], plan.dRem[j]);
  o.w = lerp(plan.w[i], plan.w[j]);
  o.uDep = lerp(plan.uDep[i], plan.uDep[j]);
  o.uArr = lerp(plan.uArr[i], plan.uArr[j]);
  o.phase = plan.phase[f < 0.5 ? i : j];
  o.t = tt;
  return o;
}
