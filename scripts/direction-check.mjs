// Irányellenőrzés: a gép a pályáról indul, a pálya irányába halad, az orra a mozgás irányába néz,
// leszálláskor a pálya eleje felől érkezik. A Cesium keretet is kiszámolja (mint a játék), és abból olvassa az orr irányát.
// Használat: npm run direction:check
import { readFileSync } from 'node:fs';
import * as Cesium from 'cesium';
import { planFlight, sampleAt, PHASE } from '../src/flight/sim.js';
import { parseGlb } from '../src/flight/glbInfo.js';
import { toENU, initialBearing, wrap180, distance } from '../src/flight/geo.js';

const A = JSON.parse(readFileSync(new URL('../src/data/airports.json', import.meta.url)));
let fail = 0;
const ok = (c, msg) => { if (!c) fail++; console.log(`${c ? '✓' : '✗'} ${msg}`); };
const bearingOf = (p0, p1) => initialBearing(p0.lat, p0.lon, p1.lat, p1.lon);

/** Az orr iránya (valódi északtól, fok) a Cesium-keretből, ugyanúgy számolva, mint a main.js updateScene-je. */
function noseBearing(s) {
  const pos = Cesium.Cartesian3.fromDegrees(s.lon, s.lat, 100);
  const hpr = new Cesium.HeadingPitchRoll(Cesium.Math.toRadians(s.hdg - 90), 0, 0);
  const frame = Cesium.Transforms.headingPitchRollToFixedFrame(pos, hpr, Cesium.Ellipsoid.WGS84, Cesium.Transforms.eastNorthUpToFixedFrame, new Cesium.Matrix4());
  const nose = Cesium.Matrix4.multiplyByPointAsVector(frame, new Cesium.Cartesian3(1, 0, 0), new Cesium.Cartesian3()); // a gép x tengelye = előre
  const enu = Cesium.Transforms.eastNorthUpToFixedFrame(pos);
  const inv = Cesium.Matrix4.inverseTransformation(enu, new Cesium.Matrix4());
  const l = Cesium.Matrix4.multiplyByPointAsVector(inv, nose, new Cesium.Cartesian3());
  return (Math.atan2(l.x, l.y) * 180 / Math.PI + 360) % 360;
}

// --- a modell orra: a farok (vezérsík) a −Z végén van, tehát az orr a +Z-n (glTF/Cesium forwardAxis = Z)
{
  const glb = readFileSync(new URL('../public/models/a320_placeholder.glb', import.meta.url));
  const { json } = parseGlb(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength));
  const tailMat = json.materials.findIndex((m) => m.name === 'vezersik_festheto');
  const prim = json.meshes.flatMap((m) => m.primitives).find((p) => p.material === tailMat);
  const acc = json.accessors[prim.attributes.POSITION];
  ok(acc.max[2] < 0, `az ideiglenes modell vezérsíkja a −Z oldalon van (z ${acc.min[2].toFixed(1)}…${acc.max[2].toFixed(1)}), az orr a +Z-n`);
  const ax = Cesium.Matrix4.multiplyTransformation(Cesium.Axis.Y_UP_TO_Z_UP, Cesium.Axis.Z_UP_TO_X_UP, new Cesium.Matrix4());
  const n = Cesium.Matrix4.multiplyByPointAsVector(ax, new Cesium.Cartesian3(0, 0, 1), new Cesium.Cartesian3());
  ok(Math.abs(n.x - 1) < 1e-9 && Math.abs(n.y) < 1e-9 && Math.abs(n.z) < 1e-9, 'a Cesium a glTF +Z (orr) tengelyét a gép előre (x) tengelyére képezi');
}
for (const [d, a] of [['LHBP', 'EGLL'], ['EGLL', 'LHBP'], ['LHBP', 'LHBP2']]) {
  if (!A[a]) continue;
  const plan = planFlight(A[d], A[a]);
  const { dep, arr } = plan;
  console.log(`\n=== ${d} → ${a}: felszállás ${dep.ident} (${dep.headingDeg}°), leszállás ${arr.ident} (${arr.headingDeg}°) ===`);
  const s = {};
  // --- felszállás
  const i0 = plan.rollIndex;
  const p0 = sampleAt(plan, i0, {});
  const dThr = distance(p0.lat, p0.lon, dep.lat, dep.lon);
  const e0 = toENU(dep.lat, dep.lon, p0.lat, p0.lon);
  const uAlong = e0.e * Math.sin(dep.headingDeg * Math.PI / 180) + e0.n * Math.cos(dep.headingDeg * Math.PI / 180);
  ok(dThr < 200 && uAlong > 0, `a nekifutás a küszöbnél indul (${dThr.toFixed(0)} m-re a ${dep.ident} végétől, ${uAlong.toFixed(0)} m a pályán)`);
  const pa = sampleAt(plan, i0 + 5, {}), pb = sampleAt(plan, i0 + 25, {});
  const mv = bearingOf(pa, pb);
  ok(Math.abs(wrap180(mv - dep.headingDeg)) < 3, `nekifutás közben a mozgás iránya ${mv.toFixed(1)}° (pálya: ${dep.headingDeg}°)`);
  ok(Math.abs(wrap180(noseBearing(pa) - mv)) < 1, `az orr (Cesium-keretből) ${noseBearing(pa).toFixed(1)}°, a mozgás ${mv.toFixed(1)}°`);
  // a másik pályavég: a gép a pálya belseje felé halad (a vége felé), nem a küszöbtől el
  const other = A[d].runways.find((r) => r.ends.some((e) => e.ident === dep.ident)).ends.find((e) => e.ident !== dep.ident);
  const tEnd = plan.touchdownIndex;
  ok(distance(p0.lat, p0.lon, other.lat, other.lon) > distance(sampleAt(plan, i0 + 40, {}).lat, sampleAt(plan, i0 + 40, {}).lon, other.lat, other.lon), 'nekifutás közben a gép közeledik a pálya másik végéhez');
  // hossz-irány: a helyi pálya-u koordináta nő
  ok(sampleAt(plan, i0 + 30, {}).uDep > p0.uDep, 'a pálya menti távolság nő (előre halad)');
  // --- távolodás a reptértől a felszállás után
  const pc = sampleAt(plan, plan.rollIndex + 300, {});
  ok(distance(pc.lat, pc.lon, A[d].lat, A[d].lon) > distance(p0.lat, p0.lon, A[d].lat, A[d].lon) , 'felszállás után távolodik a reptértől');
  // --- az egész útvonalon: orr = mozgás
  let worst = 0;
  for (let t = 1; t < plan.n - 1; t += 20) {
    const q0 = sampleAt(plan, t - 1, {}), q1 = sampleAt(plan, t + 1, {});
    if (q0.v < 20) continue; // gurulás közben a fordulás miatt a ±1 mp-es különbség nem pontos
    worst = Math.max(worst, Math.abs(wrap180(bearingOf(q0, q1) - q0.hdg)));
  }
  ok(worst < 6, `a gép orra mindig a mozgás irányába néz (legnagyobb eltérés ${worst.toFixed(1)}°)`);
  // --- leszállás
  const f = sampleAt(plan, plan.finalIndex, {});
  const eF = toENU(arr.landingLat, arr.landingLon, f.lat, f.lon);
  const uF = eF.e * Math.sin(arr.headingDeg * Math.PI / 180) + eF.n * Math.cos(arr.headingDeg * Math.PI / 180);
  ok(uF < 0, `a végső beállásnál a gép a küszöb előtt van (${uF.toFixed(0)} m), a pálya eleje felől érkezik`);
  const g1 = sampleAt(plan, plan.finalIndex, {}), g2 = sampleAt(plan, plan.finalIndex + 60, {});
  ok(Math.abs(wrap180(bearingOf(g1, g2) - arr.headingDeg)) < 8, `beállás közben a mozgás ${bearingOf(g1, g2).toFixed(1)}° (pálya: ${arr.headingDeg}°)`);
  ok(Math.abs(wrap180(noseBearing(g1) - arr.headingDeg)) < 8, `az orr beálláskor ${noseBearing(g1).toFixed(1)}°`);
  const td = sampleAt(plan, plan.touchdownIndex, {});
  const eT = toENU(arr.landingLat, arr.landingLon, td.lat, td.lon);
  const uT = eT.e * Math.sin(arr.headingDeg * Math.PI / 180) + eT.n * Math.cos(arr.headingDeg * Math.PI / 180);
  ok(uT > 0 && uT < 1500, `a földetérés a küszöb után ${uT.toFixed(0)} m-re van`);
  // a repülés iránya a két reptér között
  const cr = sampleAt(plan, Math.floor((plan.rollIndex + plan.finalIndex) / 2), {});
  const toArr = initialBearing(cr.lat, cr.lon, A[a].lat, A[a].lon);
  ok(Math.abs(wrap180(cr.hdg - toArr)) < 25, `utazáskor a gép a cél felé tart (orr ${cr.hdg.toFixed(0)}°, cél iránya ${toArr.toFixed(0)}°)`);
}
if (fail) { console.log(`\n${fail} ellenőrzés sikertelen`); process.exitCode = 1; } else console.log('\nMinden irányellenőrzés rendben.');
