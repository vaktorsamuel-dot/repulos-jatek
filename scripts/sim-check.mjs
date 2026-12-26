// Ellenőrzés böngésző nélkül: lefuttatja a repülés tervezőjét és kiírja a fő számokat.
// Használat: npm run sim:check
import { readFileSync } from 'node:fs';
import { planFlight, PHASE_NAMES } from '../src/flight/sim.js';
import { toENU } from '../src/flight/geo.js';

const airports = JSON.parse(readFileSync(new URL('../src/data/airports.json', import.meta.url)));
const aircraft = JSON.parse(readFileSync(new URL('../src/data/aircraft.json', import.meta.url)));
const perf = aircraft.a320.performance;

function report(fromCode, toCode) {
  const plan = planFlight(airports[fromCode], airports[toCode], perf);
  const kt = (ms) => (ms * 1.94384).toFixed(0);
  console.log(`\n=== ${fromCode} → ${toCode} ===`);
  console.log(`Kifutó: ${plan.dep.ident} (${plan.dep.headingDeg}°) → ${plan.arr.ident} (${plan.arr.headingDeg}°)`);
  console.log(`Táv: ${(plan.totalDistM / 1000).toFixed(0)} km, teljes idő: ${(plan.durationS / 60).toFixed(1)} perc, ugrás a leszálláshoz: ${(plan.finalIndex / 60).toFixed(1)} perc`);

  let prev = -1, minH = 1e9, maxH = 0, maxBank = 0, maxVs = 0, minVs = 0;
  for (let i = 0; i < plan.n; i++) {
    if (plan.phase[i] !== prev) {
      console.log(`  ${String(i).padStart(5)} s  ${PHASE_NAMES[plan.phase[i]].padEnd(15)} v=${kt(plan.v[i])} kt  h=${plan.h[i].toFixed(0)} m`);
      prev = plan.phase[i];
    }
    maxH = Math.max(maxH, plan.h[i]);
    maxBank = Math.max(maxBank, Math.abs(plan.roll[i]));
    maxVs = Math.max(maxVs, plan.vs[i]);
    minVs = Math.min(minVs, plan.vs[i]);
  }
  // földetérés: az első sor, ahol a fázis kifutás
  const td = plan.touchdownIndex;
  const T = plan.arr;
  const e = toENU(T.landingLat, T.landingLon, plan.lat[td], plan.lon[td]);
  const rx = Math.sin((T.headingDeg * Math.PI) / 180), ry = Math.cos((T.headingDeg * Math.PI) / 180);
  const u = e.e * rx + e.n * ry, cross = -e.e * ry + e.n * rx;
  console.log(`Földetérés: ${u.toFixed(0)} m a küszöb után, oldaleltérés ${cross.toFixed(1)} m, sebesség ${kt(plan.v[td])} kt, süllyedés ${plan.vs[td].toFixed(2)} m/s`);
  // a kifutóról való lekanyarodás helye (az első gurulás-pont) és a megállás
  const ti = plan.phase.findIndex((p) => p === 9);
  const pj = plan.pushIndex;
  const pk = plan.phase.findIndex((p, i) => i > pj && p !== 11);
  const ps = toENU(plan.lat[0], plan.lon[0], plan.lat[pk], plan.lon[pk]);
  console.log(`Hátratolás: ${Math.hypot(ps.e, ps.n).toFixed(0)} m, ${(pk - pj)} mp, a gép orra közben ${plan.hdg[pj].toFixed(0)}° (nem fordul), a mozgás iránya ${((Math.atan2(ps.e, ps.n) * 180 / Math.PI + 360) % 360).toFixed(0)}° (hátrafelé)`);
  const e3 = toENU(T.landingLat, T.landingLon, plan.lat[ti], plan.lon[ti]);
  console.log(`Lekanyarodás a kifutóról: ${(e3.e * rx + e3.n * ry).toFixed(0)} m a küszöb után (kifutó hossza ${T.runwayLengthM - T.displacedM} m), ${(ti / 60).toFixed(1)}. perc`);
  const last = plan.n - 1;
  const e2 = toENU(T.landingLat, T.landingLon, plan.lat[last], plan.lon[last]);
  const u2 = e2.e * rx + e2.n * ry, c2 = -e2.e * ry + e2.n * rx;
  console.log(`Kapu (megállás): ${u2.toFixed(0)} m hosszirányban, ${c2.toFixed(0)} m oldalra a kifutótól`);
  const eo = toENU(plan.dep.lat, plan.dep.lon, plan.lat[plan.rollIndex], plan.lon[plan.rollIndex]);
  const dRxx = Math.sin(plan.dep.headingDeg * Math.PI / 180), dRyy = Math.cos(plan.dep.headingDeg * Math.PI / 180);
  console.log(`Felállás a kifutón: ${(eo.e * dRxx + eo.n * dRyy).toFixed(0)} m a küszöb után, oldaleltérés ${(eo.e * dRyy - eo.n * dRxx).toFixed(1)} m, irányeltérés ${(((plan.hdg[plan.rollIndex] - plan.dep.headingDeg + 540) % 360) - 180).toFixed(1)}°`);
  console.log(`Max magasság ${maxH.toFixed(0)} m, max dőlés ${maxBank.toFixed(1)}°, függőleges seb. ${minVs.toFixed(1)} … ${maxVs.toFixed(1)} m/s`);
  // ugrások keresése (hirtelen változás két minta között)
  let worst = 0, worstAt = 0;
  for (let i = 1; i < plan.n; i++) {
    const dh = Math.abs(plan.h[i] - plan.h[i - 1]);
    if (dh > worst) { worst = dh; worstAt = i; }
  }
  console.log(`Legnagyobb magasságugrás két másodperc között: ${worst.toFixed(1)} m (${worstAt}. mp)`);
}

report('LHBP', 'EGLL');
report('EGLL', 'LHBP');

// ---- Talajmagasság: nem lehet NaN, sem tartalék, sem mért értékekkel ----
import { RunwayGround } from '../src/flight/groundProfile.js';
import { sampleAt } from '../src/flight/sim.js';

function nanCheck(withSamples) {
  const plan = planFlight(airports.LHBP, airports.EGLL, perf);
  const dg = new RunwayGround({ lat: plan.dep.lat, lon: plan.dep.lon, headingDeg: plan.dep.headingDeg }, plan.dep.runwayLengthM, airports.LHBP);
  const ag = new RunwayGround({ lat: plan.arr.landingLat, lon: plan.arr.landingLon, headingDeg: plan.arr.headingDeg }, plan.arr.runwayLengthM - plan.arr.displacedM, airports.EGLL);
  let accepted = [];
  if (withSamples) {
    // 17 mért pont, kis hullámzással a tartalék körül (ugyanúgy, mint a Google 3D mérésnél)
    for (const [g, ap, len] of [[dg, airports.LHBP, plan.dep.runwayLengthM], [ag, airports.EGLL, plan.arr.runwayLengthM]]) {
      const us = Array.from({ length: 17 }, (_, i) => (i / 16) * len);
      const hs = us.map((_, i) => g.fallback + 5 * Math.sin(i / 3));
      accepted.push(g.setSamples(us, hs));
    }
    // hibás adat elutasítása
    console.log('  NaN-os mérés elutasítva:', !dg.setSamples([0, 1, 2], [1, NaN, 3]), '| eltérő hossz elutasítva:', !dg.setSamples([0, 1], [1, 2, 3]));
  }
  dg.k = ag.k = 1;
  const st = {};
  let bad = 0, minAlt = 1e9;
  for (let t = 0; t <= plan.durationS; t += 0.5) {
    sampleAt(plan, t, st);
    const alt = st.h + (1 - st.w) * dg.at(st.uDep) + st.w * ag.at(st.uArr);
    if (!Number.isFinite(alt)) bad++;
    if (st.phase <= 3 || st.phase >= 8) minAlt = Math.min(minAlt, alt - ((1 - st.w) * dg.at(st.uDep) + st.w * ag.at(st.uArr)));
  }
  console.log(`\n=== Magasság-ellenőrzés (${withSamples ? 'mért talajjal' : 'tartalék talajjal'}) ===`);
  console.log(`  Elfogadva: ${accepted.join(', ') || '-'} | NaN értékek: ${bad} | legkisebb gépmagasság a talaj felett gurulás közben: ${minAlt.toFixed(2)} m`);
  if (bad) process.exitCode = 1;
}
nanCheck(false);
nanCheck(true);
