// GLB fájl beolvasása (böngészőben és Node-ban is): méretek, anyagok, textúrák.
// A játék ebből számolja a modell méretezését és a talajhoz igazítását, így a modell bármikor cserélhető.

export function parseGlb(buf) {
  const dv = new DataView(buf);
  if (dv.byteLength < 20 || dv.getUint32(0, true) !== 0x46546c67) throw new Error('Nem GLB fájl');
  let off = 12;
  let json = null;
  let bin = null;
  while (off + 8 <= dv.byteLength) {
    const len = dv.getUint32(off, true);
    const type = dv.getUint32(off + 4, true);
    off += 8;
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, off, len)));
    else if (type === 0x004e4942) bin = { offset: off, length: len };
    off += len;
  }
  if (!json) throw new Error('A GLB-ben nincs JSON rész');
  return { json, bin };
}

// 4x4 mátrixok, oszlopfolyamatos (glTF)
const IDENT = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function mul(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}
function fromTRS(t = [0, 0, 0], q = [0, 0, 0, 1], s = [1, 1, 1]) {
  const [x, y, z, w] = q;
  const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
  return [
    (1 - 2 * (yy + zz)) * s[0], 2 * (xy + wz) * s[0], 2 * (xz - wy) * s[0], 0,
    2 * (xy - wz) * s[1], (1 - 2 * (xx + zz)) * s[1], 2 * (yz + wx) * s[1], 0,
    2 * (xz + wy) * s[2], 2 * (yz - wx) * s[2], (1 - 2 * (xx + yy)) * s[2], 0,
    t[0], t[1], t[2], 1,
  ];
}
const local = (n) => (n.matrix ? n.matrix.slice() : fromTRS(n.translation, n.rotation, n.scale));
const apply = (m, p) => [
  m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
  m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
  m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
];

/** A jelenet befoglaló doboza (glTF koordinátákban: Y fel, előre +Z), plusz csúcs- és háromszögszám. */
export function computeBounds(gltf) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  let triangles = 0;
  let vertices = 0;
  const visit = (i, parent) => {
    const n = gltf.nodes[i];
    const m = mul(parent, local(n));
    if (n.mesh != null) {
      for (const prim of gltf.meshes[n.mesh].primitives) {
        const acc = gltf.accessors[prim.attributes.POSITION];
        if (!acc) continue;
        vertices += acc.count;
        triangles += prim.indices != null ? gltf.accessors[prim.indices].count / 3 : acc.count / 3;
        if (!acc.min || !acc.max) continue;
        for (let k = 0; k < 8; k++) {
          const p = apply(m, [k & 1 ? acc.max[0] : acc.min[0], k & 2 ? acc.max[1] : acc.min[1], k & 4 ? acc.max[2] : acc.min[2]]);
          for (let a = 0; a < 3; a++) {
            min[a] = Math.min(min[a], p[a]);
            max[a] = Math.max(max[a], p[a]);
          }
        }
      }
    }
    for (const c of n.children || []) visit(c, m);
  };
  const scene = gltf.scenes[gltf.scene ?? 0];
  for (const r of scene.nodes) visit(r, IDENT);
  return { min, max, size: max.map((v, i) => v - min[i]), triangles: Math.round(triangles), vertices };
}

/** Anyagok és textúrák leírása (az átfesthetőség megítéléséhez). */
export function describeMaterials(gltf) {
  const images = (gltf.images || []).map((im, i) => {
    let bytes = null;
    if (im.bufferView != null) bytes = gltf.bufferViews[im.bufferView].byteLength;
    return { index: i, name: im.name || `kép ${i}`, mime: im.mimeType || (im.uri ? 'külső fájl' : '?'), bytes };
  });
  const materials = (gltf.materials || []).map((m, i) => {
    const pbr = m.pbrMetallicRoughness || {};
    const texIdx = pbr.baseColorTexture?.index;
    const img = texIdx != null ? gltf.textures?.[texIdx]?.source : null;
    return {
      index: i,
      name: m.name || `anyag ${i}`,
      baseColorFactor: pbr.baseColorFactor || [1, 1, 1, 1],
      baseColorImage: img,
      metallic: pbr.metallicFactor ?? 1,
      roughness: pbr.roughnessFactor ?? 1,
      alphaMode: m.alphaMode || 'OPAQUE',
      doubleSided: !!m.doubleSided,
    };
  });
  return { materials, images };
}
