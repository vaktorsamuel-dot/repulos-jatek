// A kifutó talajmagasságának mérése a Google 3D felszínéből (a Cesium saját, megjelenített csempéiből).
// Semmit nem töltünk le vagy mentünk el. Bármilyen hiba esetén a tartalék érték marad, a játék fut tovább.
import * as Cesium from 'cesium';
import { advance } from './geo.js';

/** @returns {Promise<boolean>} igaz, ha a mérés sikerült és el lett fogadva */
export async function sampleRunwayGround(scene, ground, steps = 16, timeoutMs = 40000) {
  try {
    if (!scene.sampleHeightSupported) return false;
    const us = [];
    const carto = [];
    for (let i = 0; i <= steps; i++) {
      const u = (i / steps) * ground.lengthM;
      const p = advance(ground.origin.lat, ground.origin.lon, ground.origin.headingDeg, u);
      us.push(u);
      carto.push(Cesium.Cartographic.fromDegrees(p.lon, p.lat));
    }
    const res = await Promise.race([
      scene.sampleHeightMostDetailed(carto),
      new Promise((_, rej) => setTimeout(() => rej(new Error('időtúllépés')), timeoutMs)),
    ]);
    const raw = res.map((c) => c.height);
    const ok = raw.filter((h) => Number.isFinite(h));
    if (ok.length < 3) return false;
    // hiányzó értékek pótlása, majd mediánszűrés (parkoló gépek, járművek kiszűrése)
    const mean = ok.reduce((a, b) => a + b, 0) / ok.length;
    const hs = raw.map((h) => (Number.isFinite(h) ? h : mean));
    const med = hs.map((_, i) => {
      const w = [hs[Math.max(0, i - 1)], hs[i], hs[Math.min(hs.length - 1, i + 1)]].sort((a, b) => a - b);
      return w[1];
    });
    return ground.setSamples(us, med);
  } catch (e) {
    console.warn('Talajmagasság mérése nem sikerült, a tartalék érték marad:', e?.message || e);
    return false;
  }
}
