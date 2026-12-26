// Kódból épített glTF (GLB) modellek: járművek, emberek, a gép futóműve és szárnyfelületei.
// A koordináták a gép keretében értendők: x előre, y balra, z fel (méter). Íráskor glTF-rendszerre (Y fel, Z jobbra) alakítjuk át.
const D2R = Math.PI / 180;

function rotMat(rx = 0, ry = 0, rz = 0) {
  const [cx, sx, cy, sy, cz, sz] = [Math.cos(rx * D2R), Math.sin(rx * D2R), Math.cos(ry * D2R), Math.sin(ry * D2R), Math.cos(rz * D2R), Math.sin(rz * D2R)];
  // R = Rz * Ry * Rx
  return [
    [cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx],
    [sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx],
    [-sy, cy * sx, cy * cx],
  ];
}
const apply = (m, v) => [m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2], m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2], m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2]];

export class GlbBuilder {
  constructor() {
    this.mats = [];
    this.matMap = new Map();
    this.nodes = [];
    this.root = this._mk('root');
  }

  _mk(name) {
    const n = { name, children: [], prims: new Map() };
    this.nodes.push(n);
    return n;
  }

  /** Anyag: szín (hex), fémesség, érdesség, opcionális áttetszőség és saját fény. */
  mat(hex, { metal = 0.1, rough = 0.6, alpha = 1, emissive = null } = {}) {
    const key = [hex, metal, rough, alpha, emissive].join('|');
    if (this.matMap.has(key)) return this.matMap.get(key);
    const lin = (c) => Math.pow(c / 255, 2.2);
    const col = [lin((hex >> 16) & 255), lin((hex >> 8) & 255), lin(hex & 255), alpha];
    this.mats.push({ col, metal, rough, alpha, em: emissive == null ? null : [lin((emissive >> 16) & 255), lin((emissive >> 8) & 255), lin(emissive & 255)] });
    this.matMap.set(key, this.mats.length - 1);
    return this.mats.length - 1;
  }

  /** Új csomópont (animálható rész). A geometria abszolút (modell-) koordinátákban készül, a csomópont mátrixát futás közben állítjuk. */
  node(name, parent = null) {
    const n = this._mk(name);
    (parent ? parent._n : this.root).children.push(n);
    return new Part(n);
  }

  get base() { return new Part(this.root); }

  build() {
    const bins = [];
    const accessors = [];
    const views = [];
    const meshes = [];
    let off = 0;
    const push = (typed) => {
      const buf = new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength);
      const pad = (4 - (off % 4)) % 4;
      off += pad;
      bins.push({ pad, buf });
      views.push({ buffer: 0, byteOffset: off, byteLength: buf.byteLength });
      off += buf.byteLength;
      return views.length - 1;
    };
    const nodeJson = this.nodes.map((n) => ({ name: n.name }));
    this.nodes.forEach((n, i) => {
      if (n.children.length) nodeJson[i].children = n.children.map((c) => this.nodes.indexOf(c));
      const prims = [];
      for (const [mi, g] of n.prims) {
        if (!g.idx.length) continue;
        const pos = new Float32Array(g.pos);
        const nor = new Float32Array(g.nor);
        const ind = new Uint32Array(g.idx);
        const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
        for (let k = 0; k < pos.length; k += 3) for (let a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], pos[k + a]); mx[a] = Math.max(mx[a], pos[k + a]); }
        const pv = push(pos), nv = push(nor), iv = push(ind);
        accessors.push({ bufferView: pv, componentType: 5126, count: pos.length / 3, type: 'VEC3', min: mn, max: mx });
        accessors.push({ bufferView: nv, componentType: 5126, count: nor.length / 3, type: 'VEC3' });
        accessors.push({ bufferView: iv, componentType: 5125, count: ind.length, type: 'SCALAR' });
        const a = accessors.length - 3;
        prims.push({ attributes: { POSITION: a, NORMAL: a + 1 }, indices: a + 2, material: mi, mode: 4 });
      }
      if (prims.length) {
        meshes.push({ name: n.name, primitives: prims });
        nodeJson[i].mesh = meshes.length - 1;
      }
    });
    const gltf = {
      asset: { version: '2.0', generator: 'repulos-jatek' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: nodeJson,
      meshes,
      accessors,
      bufferViews: views,
      buffers: [{ byteLength: off }],
      materials: this.mats.map((m) => {
        const o = { pbrMetallicRoughness: { baseColorFactor: m.col, metallicFactor: m.metal, roughnessFactor: m.rough }, doubleSided: m.alpha < 1 };
        if (m.alpha < 1) o.alphaMode = 'BLEND';
        if (m.em) o.emissiveFactor = m.em;
        return o;
      }),
    };
    let json = JSON.stringify(gltf);
    while (json.length % 4) json += ' ';
    const jb = new TextEncoder().encode(json);
    const binLen = (off + 3) & ~3;
    const total = 12 + 8 + jb.length + 8 + binLen;
    const out = new Uint8Array(total);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, 0x46546c67, true);
    dv.setUint32(4, 2, true);
    dv.setUint32(8, total, true);
    dv.setUint32(12, jb.length, true);
    dv.setUint32(16, 0x4e4f534a, true);
    out.set(jb, 20);
    let p = 20 + jb.length;
    dv.setUint32(p, binLen, true);
    dv.setUint32(p + 4, 0x004e4942, true);
    p += 8;
    let o = 0;
    for (const b of bins) { o += b.pad; out.set(b.buf, p + o); o += b.buf.byteLength; }
    return out.buffer;
  }
}

class Part {
  constructor(n) { this._n = n; }

  _g(mat) {
    let g = this._n.prims.get(mat);
    if (!g) { g = { pos: [], nor: [], idx: [] }; this._n.prims.set(mat, g); }
    return g;
  }

  // keretből glTF-be: (x, y, z) → (x, z, −y)
  _v(g, p, n) {
    g.pos.push(p[0], p[2], -p[1]);
    g.nor.push(n[0], n[2], -n[1]);
    return g.pos.length / 3 - 1;
  }

  _quad(g, a, b, c, d, n) {
    const i = [a, b, c, d].map((p) => this._v(g, p, n));
    g.idx.push(i[0], i[1], i[2], i[0], i[2], i[3]);
  }

  /** Téglatest: középpont, teljes méretek, forgatás fokban (rx, ry, rz a középpont körül). */
  box(cx, cy, cz, sx, sy, sz, mat, rot = null) {
    const g = this._g(mat);
    const R = rot ? rotMat(...rot) : null;
    const h = [sx / 2, sy / 2, sz / 2];
    const faces = [
      [[1, 0, 0], [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]]],
      [[-1, 0, 0], [[-1, 1, -1], [-1, -1, -1], [-1, -1, 1], [-1, 1, 1]]],
      [[0, 1, 0], [[1, 1, -1], [-1, 1, -1], [-1, 1, 1], [1, 1, 1]]],
      [[0, -1, 0], [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]]],
      [[0, 0, 1], [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]],
      [[0, 0, -1], [[-1, 1, -1], [1, 1, -1], [1, -1, -1], [-1, -1, -1]]],
    ];
    for (const [nv, vs] of faces) {
      const pts = vs.map((v) => { let p = [v[0] * h[0], v[1] * h[1], v[2] * h[2]]; if (R) p = apply(R, p); return [p[0] + cx, p[1] + cy, p[2] + cz]; });
      this._quad(g, pts[0], pts[1], pts[2], pts[3], R ? apply(R, nv) : nv);
    }
    return this;
  }

  /** Henger / csonkakúp a megadott tengely mentén. r2: a másik vég sugara. */
  cyl(ax, cx, cy, cz, r, len, mat, { r2 = null, seg = 14, rot = null, caps = true } = {}) {
    const g = this._g(mat);
    const R = rot ? rotMat(...rot) : null;
    const r1 = r, rb = r2 == null ? r : r2;
    // helyi rendszer: tengely = z, majd a kívánt tengelyre fordítjuk
    const toAxis = (p) => (ax === 'x' ? [p[2], p[1], -p[0]] : ax === 'y' ? [p[0], p[2], -p[1]] : p);
    const place = (p) => { let q = toAxis(p); if (R) q = apply(R, q); return [q[0] + cx, q[1] + cy, q[2] + cz]; };
    const nrm = (n) => { let q = toAxis(n); if (R) q = apply(R, q); return q; };
    const slope = (r1 - rb) / len;
    const base = g.pos.length / 3;
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      const n = nrm([c, s, slope]);
      this._v(g, place([c * r1, s * r1, -len / 2]), n);
      this._v(g, place([c * rb, s * rb, len / 2]), n);
    }
    for (let i = 0; i < seg; i++) {
      const a = base + i * 2;
      g.idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    if (caps) {
      for (const [z, rr, sgn] of [[-len / 2, r1, -1], [len / 2, rb, 1]]) {
        if (rr <= 0) continue;
        const c0 = this._v(g, place([0, 0, z]), nrm([0, 0, sgn]));
        const ring = [];
        for (let i = 0; i <= seg; i++) {
          const a = (i / seg) * Math.PI * 2;
          ring.push(this._v(g, place([Math.cos(a) * rr, Math.sin(a) * rr, z]), nrm([0, 0, sgn])));
        }
        for (let i = 0; i < seg; i++) { if (sgn > 0) g.idx.push(c0, ring[i], ring[i + 1]); else g.idx.push(c0, ring[i + 1], ring[i]); }
      }
    }
    return this;
  }

  /** Ellipszoid. */
  sph(cx, cy, cz, rx, ry, rz, mat, { seg = 12, rot = null } = {}) {
    const g = this._g(mat);
    const R = rot ? rotMat(...rot) : null;
    const base = g.pos.length / 3;
    const rings = Math.max(4, Math.round(seg / 2));
    for (let j = 0; j <= rings; j++) {
      const v = (j / rings) * Math.PI;
      for (let i = 0; i <= seg; i++) {
        const u = (i / seg) * Math.PI * 2;
        let n = [Math.sin(v) * Math.cos(u) / rx, Math.sin(v) * Math.sin(u) / ry, Math.cos(v) / rz];
        const l = Math.hypot(...n) || 1;
        n = [n[0] / l, n[1] / l, n[2] / l];
        let p = [Math.sin(v) * Math.cos(u) * rx, Math.sin(v) * Math.sin(u) * ry, Math.cos(v) * rz];
        if (R) { p = apply(R, p); n = apply(R, n); }
        this._v(g, [p[0] + cx, p[1] + cy, p[2] + cz], n);
      }
    }
    for (let j = 0; j < rings; j++) {
      for (let i = 0; i < seg; i++) {
        const a = base + j * (seg + 1) + i, b = a + seg + 1;
        g.idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    return this;
  }

  /** Vízszintes lemez: felülnézeti sokszög (x, y párok, konvex, az óramutatóval ellentétesen) a z0…z1 magasságok között. */
  plate(poly, z0, z1, mat) {
    const g = this._g(mat);
    const n = poly.length;
    for (const [z, sgn] of [[z1, 1], [z0, -1]]) {
      const ids = poly.map((p) => this._v(g, [p[0], p[1], z], [0, 0, sgn]));
      for (let i = 1; i < n - 1; i++) { if (sgn > 0) g.idx.push(ids[0], ids[i], ids[i + 1]); else g.idx.push(ids[0], ids[i + 1], ids[i]); }
    }
    for (let i = 0; i < n; i++) {
      const a = poly[i], b = poly[(i + 1) % n];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const l = Math.hypot(dx, dy) || 1;
      this._quad(g, [a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1], [a[0], a[1], z1], [dy / l, -dx / l, 0]);
    }
    return this;
  }

  /** Oldalnézeti profil (x, z párok, konvex, az óramutatóval ellentétes sorrendben) kihúzva y0…y1 között. */
  prism(poly, y0, y1, mat, rot = null, pivot = [0, 0, 0]) {
    const g = this._g(mat);
    const R = rot ? rotMat(...rot) : null;
    const T = (p) => { let q = [p[0] - pivot[0], p[1] - pivot[1], p[2] - pivot[2]]; if (R) q = apply(R, q); return [q[0] + pivot[0], q[1] + pivot[1], q[2] + pivot[2]]; };
    const N = (n) => (R ? apply(R, n) : n);
    const n = poly.length;
    // oldallapok (y = y1 felé és y0 felé)
    for (const [y, sgn] of [[y1, 1], [y0, -1]]) {
      const ids = poly.map((p) => this._v(g, T([p[0], y, p[1]]), N([0, sgn, 0])));
      for (let i = 1; i < n - 1; i++) { if (sgn > 0) g.idx.push(ids[0], ids[i + 1], ids[i]); else g.idx.push(ids[0], ids[i], ids[i + 1]); }
    }
    // peremek
    for (let i = 0; i < n; i++) {
      const a = poly[i], b = poly[(i + 1) % n];
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const l = Math.hypot(dx, dz) || 1;
      const nn = N([dz / l, 0, -dx / l]); // jobbra az élről nézve = kifelé (óramutatóval ellentétes körüljárás mellett az x-z síkban)
      this._quad(g, T([a[0], y0, a[1]]), T([a[0], y1, a[1]]), T([b[0], y1, b[1]]), T([b[0], y0, b[1]]), nn);
    }
    return this;
  }
}

/** Egy csomópont mátrixa a pivot körüli forgatáshoz (glTF-térben: a pivot frame-koordinátákban adott, az tengely a keretben: 'x', 'y' vagy 'z'). */
export function pivotRotation(pivot, axis, angleRad, shift = [0, 0, 0]) {
  // keret → glTF: (x,y,z) → (x,z,−y)
  const P = [pivot[0], pivot[2], -pivot[1]];
  let A;
  if (Array.isArray(axis)) { const l = Math.hypot(...axis) || 1; A = [axis[0] / l, axis[2] / l, -axis[1] / l]; }
  else A = axis === 'x' ? [1, 0, 0] : axis === 'y' ? [0, 0, -1] : [0, 1, 0];
  const S = [shift[0], shift[2], -shift[1]];
  const c = Math.cos(angleRad), s = Math.sin(angleRad), t = 1 - c;
  const [x, y, z] = A;
  const R = [
    [t * x * x + c, t * x * y - s * z, t * x * z + s * y],
    [t * x * y + s * z, t * y * y + c, t * y * z - s * x],
    [t * x * z - s * y, t * y * z + s * x, t * z * z + c],
  ];
  // M = T(P + S) * R * T(−P) (oszlop-fő sorrend)
  const tx = P[0] + S[0] - (R[0][0] * P[0] + R[0][1] * P[1] + R[0][2] * P[2]);
  const ty = P[1] + S[1] - (R[1][0] * P[0] + R[1][1] * P[1] + R[1][2] * P[2]);
  const tz = P[2] + S[2] - (R[2][0] * P[0] + R[2][1] * P[1] + R[2][2] * P[2]);
  return [R[0][0], R[1][0], R[2][0], 0, R[0][1], R[1][1], R[2][1], 0, R[0][2], R[1][2], R[2][2], 0, tx, ty, tz, 1];
}

export const ZERO_MATRIX = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1];
