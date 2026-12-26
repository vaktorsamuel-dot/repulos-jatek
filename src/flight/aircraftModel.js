// A gép modelljének betöltése. A GLB-t a játék megméri, ezért a modell bármikor cserélhető:
// elég a fájlt lecserélni (public/models/a320.glb), a méretezés és a talajhoz igazítás automatikus.
import * as Cesium from 'cesium';
import { parseGlb, computeBounds } from './glbInfo.js';
import { paintGlb } from './livery.js';

// A /models/... útvonal elé kerül az oldal alapútvonala (GitHub Pagesen almappa: /repulos-jatek/)
const withBase = (p) => import.meta.env.BASE_URL.replace(/\/$/, '') + p;

async function fetchGlb(path) {
  const url = withBase(path);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const buf = await res.arrayBuffer();
  const parsed = parseGlb(buf); // hibát dob, ha nem GLB (pl. a fejlesztői szerver HTML-t adna vissza)
  return { buf, parsed };
}

/**
 * @returns {Promise<{model: Cesium.Model, usedPlaceholder: boolean, info: object, setPose: Function}>}
 */
export async function loadAircraftModel(scene, cfg, airline = null) {
  let loaded;
  let usedPlaceholder = false;
  try {
    loaded = await fetchGlb(cfg.model);
  } catch (e) {
    console.info(`Modell nem található (${cfg.model}), ideiglenes modell jön.`, e.message);
    usedPlaceholder = true;
    loaded = await fetchGlb(cfg.placeholder);
  }
  if (!usedPlaceholder && cfg.liveryType && airline) loaded.buf = await paintGlb(loaded.buf, cfg.liveryType, airline);
  const bounds = computeBounds(loaded.parsed.json);
  const fwd = cfg.forwardAxis === 'X' ? 0 : 2; // glTF-ben előre: Z (alap) vagy X
  const fwdLen = bounds.size[fwd];
  const scale = fwdLen > 0 ? cfg.lengthM / fwdLen : 1;
  const centerF = ((bounds.min[fwd] + bounds.max[fwd]) / 2) * scale;
  const bottom = bounds.min[1] * scale;

  const url = URL.createObjectURL(new Blob([loaded.buf], { type: 'model/gltf-binary' }));
  const model = await Cesium.Model.fromGltfAsync({
    url,
    scale,
    forwardAxis: cfg.forwardAxis === 'X' ? Cesium.Axis.X : Cesium.Axis.Z,
    shadows: Cesium.ShadowMode.DISABLED,
    incrementallyLoadTextures: false,
    releaseGltfJson: true,
  });
  scene.primitives.add(model);

  // a modell saját rendszere: középpont a gép közepén, a kerekek alja a talajon (z = 0)
  const off = Cesium.Math.toRadians(cfg.headingOffsetDeg || 0);
  const localMatrix = Cesium.Matrix4.multiplyTransformation(
    Cesium.Matrix4.fromRotationTranslation(Cesium.Matrix3.fromRotationZ(off)),
    Cesium.Matrix4.fromTranslation(new Cesium.Cartesian3(-centerF, 0, -bottom + (cfg.liftM || 0))), // a hajtóművek alja a futómű fölött
    new Cesium.Matrix4(),
  );

  const info = {
    sizeBytes: loaded.buf.byteLength,
    triangles: bounds.triangles,
    scale,
    sizeM: bounds.size.map((v) => v * scale),
    centerForwardM: centerF,
    groundOffsetM: -bottom + (cfg.liftM || 0),
  };

  // a gép keretének (x előre, y balra, z fel) mátrixából a modell mátrixa
  const setPose = (frame) => Cesium.Matrix4.multiplyTransformation(frame, localMatrix, model.modelMatrix);
  return { model, usedPlaceholder, info, setPose };
}
