// Automatikus repülés: előre kiszámolt pályatábla (1 mp-es lépések), amiből a játék bármely időpontot lekérdezhet.
// Teljes menet: a kapunál állás → gurulás a kifutóra → felállás → felszállás → emelkedés → utazás → süllyedés →
// végső beállás → földetérés → kifutás → gurulás a kapuhoz → megállás a kapunál.
// A magasság (h) a helyi talaj feletti érték; a valódi (ellipszoid feletti) magasságot a játék a Google 3D
// felszínéből mért talajmagassággal adja hozzá (lásd ground.js). Így a gép nem lebeg és nem süllyed a kifutón.
import { D2R, R2D, wrap360, wrap180, clamp, smoothstep, advance, toENU, fromENU, initialBearing, distance } from './geo.js';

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
  pushbackM: 60, // hátratolás hossza
  pushbackMS: 1.4,
  gateHoldS: 50, // állás a kapunál indulás előtt (a földi szolgálat dolgozik, majd elvonul)
  pushHoldS: 8, // a hátratolás végén: a vontató leakad és elhúzódik, mielőtt a gép elindul
  lineupHoldS: 6, // felállás a kifutón
  fixDistM: 60000,
  interceptRangeM: 150000,
  taxiSpeedMS: 8.5,
  taxiTurnDegS: 15,
};

export const PHASE = { GATE: 0, TAXI_OUT: 1, HOLD: 2, ROLL: 3, CLIMB: 4, CRUISE: 5, DESCENT: 6, FINAL: 7, ROLLOUT: 8, TAXI_IN: 9, PARKED: 10, PUSHBACK: 11 };
export const PHASE_NAMES = [
  'A kapunál', 'Gurulás a kifutóra', 'Felállás a kifutón', 'Nekifutás', 'Emelkedés', 'Utazómagasság',
  'Süllyedés', 'Végső beállás', 'Kifutás', 'Gurulás a kapuhoz', 'Megérkeztél a kapuhoz', 'Hátratolás a kaputól',
];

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

/** Kifutó-keret: u = a kifutó irányában, v = jobbra (méter), a (lat0,lon0) küszöbponttól. */
function makeFrame(lat0, lon0, headingDeg) {
  const h = headingDeg * D2R;
  return { lat0, lon0, fx: Math.sin(h), fy: Math.cos(h), rx: Math.cos(h), ry: -Math.sin(h) };
}
const uvToEN = (f, u, v) => ({ e: u * f.fx + v * f.rx, n: u * f.fy + v * f.ry });
const ENtoUV = (f, e, n) => ({ u: e * f.fx + n * f.fy, v: e * f.rx + n * f.ry });

/** A reptér vonatkoztatási pontja (a terminálok felőli oldal) a kifutóvég keretében: v>0 jobbra, v<0 balra. */
function terminalSide(ap, end) {
  const f = makeFrame(end.lat, end.lon, end.headingDeg);
  const p = toENU(end.lat, end.lon, ap.lat, ap.lon);
  const { u, v } = ENtoUV(f, p.e, p.n);
  return { s: v >= 0 ? 1 : -1, u, v };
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

  // ---- gurulás a kifutóra: a kapu a kifutótól jobbra, 880 m-re, a kifutó eleje mögött 520 m-rel (közelítő, kitalált útvonal)
  const depFrame = makeFrame(dep.lat, dep.lon, dep.headingDeg);
  // a kapu abban az oldalon van, ahol a reptér termináljai (a vonatkoztatási pont oldala), nem mindig jobbra
  const depSide = terminalSide(depAp, dep);
  const sD = depSide.s;
  const standU = clamp(depSide.u, 300, 1200);
  const standV = clamp(Math.abs(depSide.v), 600, 950);
  const depStandUV = { u: standU, v: sD * standV };
  const depWps = [
    { u: standU, v: sD * 300 }, { u: 160, v: sD * 255 }, { u: -70, v: sD * 130 }, { u: -45, v: sD * 25 }, { u: 75, v: 0 },
  ];
  const standEN = uvToEN(depFrame, depStandUV.u, depStandUV.v);
  const stand = fromENU(dep.lat, dep.lon, standEN.e, standEN.n);
  const w0 = uvToEN(depFrame, depWps[0].u, depWps[0].v);

  let lat = stand.lat, lon = stand.lon;
  // a kapunál az orr a terminál felé néz (a kifutóhoz képest jobbra), a gép hátratolással jön le róla
  let hdg = wrap360(dep.headingDeg + 90 * sD);
  let pushed = 0;
  let v = 0, h = 0, omega = 0;
  let airborne = false, landed = false, latch = false, descMode = false;
  let tAir = 0, tLand = 0, stopCount = 0;
  let pitchS = 0, rollS = 0, vs = 0;
  let gmode = 'gate'; // gate | push | taxi | hold | roll
  let gateT = 0, holdT = 0, pushHoldT = 0;
  const depIdx = { i: 0 };
  let taxiIn = false;
  let arrFrame = null, arrWps = null, arrWpIdx = { i: 0 };

  const out = { lat: [], lon: [], h: [], hdg: [], pitch: [], roll: [], v: [], vs: [], dRem: [], w: [], uDep: [], uArr: [], phase: [] };
  const dt = 1;

  /** Gurulási irányítás: egyik útpontról a másikra, korlátozott fordulási sebességgel. */
  const taxiControl = (frame, wps, idx, vmax) => {
    const pe = toENU(frame.lat0, frame.lon0, lat, lon);
    const wp = uvToEN(frame, wps[idx.i].u, wps[idx.i].v);
    const dE = wp.e - pe.e, dN = wp.n - pe.n;
    const dist = Math.hypot(dE, dN);
    const err = wrap180(wrap360(Math.atan2(dE, dN) * R2D) - hdg);
    const last = idx.i === wps.length - 1;
    let done = false;
    if (dist < (last ? 4 : 30)) {
      if (!last) idx.i++;
      else done = true;
    }
    const rateT = clamp(err / 0.8, -P.taxiTurnDegS, P.taxiTurnDegS);
    const omegaN = omega + clamp(rateT - omega, -25 * dt, 25 * dt);
    let vt = Math.abs(err) > 40 ? 4 : vmax;
    if (last) vt = dist < 4 ? 0 : Math.min(vt, Math.max(1.2, dist * 0.15));
    const vN = Math.max(0, v + clamp(vt - v, -1.2 * dt, 1.0 * dt));
    return { omegaN, vN, done };
  };

  for (let i = 0; i < 100000; i++) {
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
    if (landed) phase = taxiIn ? (v < 0.05 && arrWpIdx.i >= arrWps.length - 1 ? PHASE.PARKED : PHASE.TAXI_IN) : PHASE.ROLLOUT;
    else if (!airborne) phase = gmode === 'gate' ? PHASE.GATE : gmode === 'push' ? PHASE.PUSHBACK : gmode === 'taxi' ? PHASE.TAXI_OUT : gmode === 'hold' ? PHASE.HOLD : PHASE.ROLL;
    else if (descMode) phase = dGC < 25000 ? PHASE.FINAL : PHASE.DESCENT;
    else phase = h < cruiseH - 60 ? PHASE.CLIMB : PHASE.CRUISE;

    // dőlés és bólintás a rögzítéshez
    const aoa = 3 + 5 * clamp((120 - v) / 60, 0, 1);
    let pitchT;
    if (landed) pitchT = 4 * Math.max(0, 1 - tLand / 4);
    else if (!airborne) pitchT = gmode === 'roll' ? 8 * smoothstep((v - (P.vrMS - 12)) / 12) : 0;
    else pitchT = Math.atan2(vs, Math.max(v, 1)) * R2D + aoa;
    pitchS = airborne || landed ? pitchS + (pitchT - pitchS) * 0.25 : pitchT;

    const bankT = airborne ? clamp(Math.atan((v * omega * D2R) / g) * R2D, -P.maxBankDeg, P.maxBankDeg) : 0;
    rollS += (bankT - rollS) * 0.3;

    out.lat.push(lat); out.lon.push(lon); out.h.push(h); out.hdg.push(hdg);
    out.pitch.push(pitchS); out.roll.push(rollS); out.v.push(v); out.vs.push(vs);
    out.dRem.push(dRem); out.w.push(w); out.uDep.push(uDep); out.uArr.push(u); out.phase.push(phase);

    if (phase === PHASE.PARKED) {
      if (++stopCount >= 8) break;
      continue;
    }

    // ---- léptetés ----
    let vNew = v, hNew = h, omegaNew = omega;
    if (!airborne && !landed) {
      hNew = 0;
      vs = 0;
      if (gmode === 'gate') {
        gateT += dt;
        vNew = 0;
        omegaNew = 0;
        if (gateT >= P.gateHoldS) gmode = 'push';
      } else if (gmode === 'push') {
        const vt = pushed >= P.pushbackM ? 0 : -P.pushbackMS;
        vNew = v + clamp(vt - v, -0.8 * dt, 0.8 * dt);
        omegaNew = 0;
        pushed += -0.5 * (v + vNew) * dt;
        if (pushed >= P.pushbackM && Math.abs(vNew) < 0.05) {
          vNew = 0;
          pushHoldT += dt;
          if (pushHoldT >= P.pushHoldS) gmode = 'taxi';
        }
      } else if (gmode === 'taxi') {
        const c = taxiControl(depFrame, depWps, depIdx, P.taxiSpeedMS);
        vNew = c.vN;
        omegaNew = c.omegaN;
        if (c.done && vNew < 0.8) gmode = 'hold';
      } else if (gmode === 'hold') {
        holdT += dt;
        vNew = Math.max(0, v - 1.5 * dt);
        // a gép lassan a kifutó irányába fordul
        const err = wrap180(dep.headingDeg - hdg);
        omegaNew = clamp(err / 1.5, -8, 8);
        if (holdT >= P.lineupHoldS && vNew === 0 && Math.abs(err) < 1.5) gmode = 'roll';
      } else {
        vNew = v + P.rollAccelMS2 * dt;
        omegaNew = clamp(wrap180(dep.headingDeg - hdg) * 0.5, -5, 5);
        if (vNew >= P.vrMS) airborne = true;
      }
    } else if (landed) {
      tLand += dt;
      hNew = 0;
      vs = 0;
      if (!taxiIn) {
        vNew = Math.max(0, v - P.brakeDecelMS2 * dt);
        omegaNew = 0;
        hdg += wrap180(arr.headingDeg - hdg) * 0.5;
        if (vNew <= 14) {
          taxiIn = true;
          // a lekanyarodás és a gurulás a kapuhoz (kitalált útvonal, a kifutótól jobbra)
          arrFrame = makeFrame(arr.landingLat, arr.landingLon, arr.headingDeg);
          const sA = terminalSide(arrAp, arr).s;
          const base = Math.max(u + 200, 1100);
          arrWps = [
            { u: base + 150, v: sA * 55 }, { u: base + 380, v: sA * 245 }, { u: base + 120, v: sA * 560 }, { u: base - 330, v: sA * 800 }, { u: base - 520, v: sA * 880 },
          ];
        }
      } else {
        const c = taxiControl(arrFrame, arrWps, arrWpIdx, P.taxiSpeedMS);
        vNew = c.vN;
        omegaNew = c.omegaN;
      }
    } else {
      tAir += dt;
      // irány
      let desired;
      if (h < 250 && !latch && tAir < 60) desired = dep.headingDeg;
      else {
        // rááll a leszállási tengelyre, ha még elég hosszú a szakasz a ~30°-os beforduláshoz; különben a beállási pont felé tart
          if (!latch && dGC < P.interceptRangeM && u < -20000 && Math.abs(cross) < 0.3 * (-u - 45000) + 1500) latch = true;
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
  const f64 = (arr0) => Float64Array.from(arr0);
  const f32 = (arr0) => Float32Array.from(arr0);
  const phaseArr = Uint8Array.from(out.phase);
  const firstOf = (p) => phaseArr.findIndex((x) => x === p);
  const finalIndex = firstOf(PHASE.FINAL);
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
    pushIndex: Math.max(0, firstOf(PHASE.PUSHBACK)),
    lineupIndex: Math.max(0, firstOf(PHASE.HOLD)),
    rollIndex: Math.max(0, firstOf(PHASE.ROLL)),
    touchdownIndex: Math.max(0, firstOf(PHASE.ROLLOUT)),
    parkedIndex: firstOf(PHASE.PARKED) < 0 ? n - 1 : firstOf(PHASE.PARKED),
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
