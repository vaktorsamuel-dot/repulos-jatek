// Légitársasági festés: az amvlab „nologo" modellek textúráját (CC BY 4.0) a böngészőben átfestjük.
// A színek, a farokminta és a törzsfelirat a légitársaság adataiból (airlines.json) jönnek; logót és emblémát nem másolunk.

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const isWhite = (h) => h.toLowerCase() === '#ffffff';

/** A textúra elrendezése géptípusonként (képpont a 1024×1024-es textúrán). */
export const LAYOUT = {
  b787: {
    tails: [], navyLum: 1, tailRect: [600, 495, 1010, 745],
    strips: [{ y0: 722, y1: 885, text: { x: 400, y: 750, h: 22, mirror: false }, stripe: { y: 792, h: 6, x0: 30, x1: 880 } }],
  },
  a320: {
    // a farok a két jobb oldali sokszög; az első szám a vezetőél „s" értéke (x + 0,77·y)
    tails: [{ x0: 700, y0: 0, y1: 220, yo: 0, lead: 895 }, { x0: 700, y0: 395, y1: 620, yo: 395, lead: 878 }],
    navyLum: 41,
    strips: [
      { y0: 225, y1: 405, text: { x: 480, y: 270, h: 34, mirror: false }, stripe: { y: 309, h: 7, x0: 90, x1: 950 } }, // bal oldal (jobbról nézve a gép orra balra)
      { y0: 590, y1: 800, text: { x: 480, y: 643, h: 34, mirror: true }, stripe: { y: 684, h: 7, x0: 90, x1: 950 } }, // jobb oldal (tükrözött UV)
    ],
  },
  a380: {
    tails: [],
    navyLum: 48,
    strips: [
      { y0: 440, y1: 605, text: { x: 400, y: 470, h: 22, mirror: false }, stripe: { y: 545, h: 6, x0: 40, x1: 690 } },
    ],
  },
};

/**
 * RGBA képpontok átfestése (helyben). Tiszta függvény, canvas nélkül is futtatható.
 * @param {Uint8ClampedArray} d RGBA
 */
export function recolor(d, w, h, type, air) {
  const L = LAYOUT[type];
  const tail = hex(air.tail), body = hex(air.body);
  const accent = hex(air.secondary);
  const stripeCol = hex(isWhite(air.secondary) ? air.primary : air.secondary);
  const sc = L.strips;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const r = d[i], g = d[i + 1], b = d[i + 2];
      if (type === 'a320') {
        if (b > 170 && g > 120 && r < 100 && g > r + 70 && g > 140) {
          // a törzs felső (cián) sávja: a törzs színére, a szélein simítva
          const t = clamp01((255 - r) / (255 - 29));
          d[i] = lerp(255, body[0], t); d[i + 1] = lerp(255, body[1], t); d[i + 2] = lerp(255, body[2], t);
          continue;
        }
        if (b > 60 && r < 45 && g < 90 && b > g + 20) {
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          const k = Math.min(1.15, lum / L.navyLum);
          let band = false;
          for (const T of L.tails) {
            if (x >= T.x0 && y >= T.y0 && y < T.y1) {
              const dist = x + 0.77 * (y - T.yo) - T.lead; // a vezetőéltől mért távolság
              if (dist > 52 && dist < 84) band = true;
            }
          }
          const c = band ? accent : tail;
          const kk = band ? 1 : k;
          d[i] = c[0] * kk; d[i + 1] = c[1] * kk; d[i + 2] = c[2] * kk;
          continue;
        }
      } else if (type === 'b787') {
        const R = L.tailRect;
        if (x >= R[0] && x < R[2] && y >= R[1] && y < R[3] && r < 40 && g < 40 && b < 45) {
          d[i] = tail[0]; d[i + 1] = tail[1]; d[i + 2] = tail[2];
          continue;
        }
        if (g > r + 12 && g > b + 8 && r < 90 && g < 120) { // zöld felső sáv → törzsszín
          d[i] = body[0]; d[i + 1] = body[1]; d[i + 2] = body[2];
          continue;
        }
      } else if (type === 'a380') {
        if (b > r + 55 && g > r + 30 && b > 90) {
          // sötétkék farok + világoskék ívek → farokszín + kiegészítő szín
          const t = clamp01((g - 61) / (156 - 61));
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          const k = Math.min(1.1, lerp(1, 1, t) * (0.9 + lum / 600));
          d[i] = lerp(tail[0], accent[0], t) * k; d[i + 1] = lerp(tail[1], accent[1], t) * k; d[i + 2] = lerp(tail[2], accent[2], t) * k;
          continue;
        }
      }
      // fehér törzs: a légitársaság törzsszínére árnyalva (pl. ezüst)
      if (r > 247 && g > 247 && b > 247) {
        for (const s of sc) {
          if (y >= s.y0 && y < s.y1) { d[i] = body[0]; d[i + 1] = body[1]; d[i + 2] = body[2]; break; }
        }
      }
    }
  }
  // díszcsík a törzsön (csak a fehér törzs képpontjain)
  for (const s of sc) {
    const st = s.stripe;
    for (let y = st.y; y < st.y + st.h; y++) {
      for (let x = st.x0; x < st.x1; x++) {
        const i = (y * w + x) * 4;
        if (d[i] > 190 && d[i + 1] > 190 && d[i + 2] > 190) { d[i] = stripeCol[0]; d[i + 1] = stripeCol[1]; d[i + 2] = stripeCol[2]; }
      }
    }
  }
}

/** Felirat a törzsre (canvas 2D). */
export function drawText(ctx, type, air) {
  const L = LAYOUT[type];
  const col = isWhite(air.primary) ? air.tail : air.primary;
  for (const s of L.strips) {
    const t = s.text;
    ctx.save();
    ctx.translate(t.x, t.y);
    if (t.mirror) ctx.scale(-1, 1);
    ctx.fillStyle = col;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `bold ${t.h}px Helvetica, Arial, sans-serif`;
    const maxW = type === 'a320' ? 440 : 360;
    const name = air.name;
    const w = ctx.measureText(name).width;
    if (w > maxW) ctx.font = `bold ${Math.floor(t.h * maxW / w)}px Helvetica, Arial, sans-serif`;
    ctx.fillText(name, 0, 0);
    ctx.restore();
  }
}

// ---------------------------------------------------------------- GLB átírása
function replaceGlbImage(buf, png) {
  const dv = new DataView(buf);
  const jsonLen = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jsonLen)));
  const binOff = 20 + jsonLen;
  const binLen = dv.getUint32(binOff, true);
  const bin = new Uint8Array(buf, binOff + 8, binLen);
  const pad = (n) => (4 - (n % 4)) % 4;
  const start = bin.length + pad(bin.length);
  const nb = new Uint8Array(start + png.length + pad(png.length));
  nb.set(bin, 0);
  nb.set(png, start);
  json.bufferViews.push({ buffer: 0, byteOffset: start, byteLength: png.length });
  json.images[0] = { bufferView: json.bufferViews.length - 1, mimeType: 'image/png' };
  json.buffers[0].byteLength = nb.length;
  let js = new TextEncoder().encode(JSON.stringify(json));
  const jp = pad(js.length);
  if (jp) { const t = new Uint8Array(js.length + jp).fill(0x20); t.set(js); js = t; }
  const total = 12 + 8 + js.length + 8 + nb.length;
  const out = new ArrayBuffer(total);
  const o = new DataView(out);
  o.setUint32(0, 0x46546c67, true); o.setUint32(4, 2, true); o.setUint32(8, total, true);
  o.setUint32(12, js.length, true); o.setUint32(16, 0x4e4f534a, true);
  new Uint8Array(out, 20, js.length).set(js);
  const bo = 20 + js.length;
  o.setUint32(bo, nb.length, true); o.setUint32(bo + 4, 0x004e4942, true);
  new Uint8Array(out, bo + 8, nb.length).set(nb);
  return out;
}

function firstImageBytes(buf) {
  const dv = new DataView(buf);
  const jsonLen = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jsonLen)));
  const binOff = 20 + jsonLen;
  const bv = json.bufferViews[json.images[0].bufferView];
  const base = binOff + 8 + (bv.byteOffset || 0);
  return { bytes: new Uint8Array(buf, base, bv.byteLength), mime: json.images[0].mimeType || 'image/jpeg' };
}

/**
 * A GLB-t átfesti a légitársaság színeivel. Hiba esetén az eredeti GLB-t adja vissza.
 * @returns {Promise<ArrayBuffer>}
 */
export async function paintGlb(buf, type, air) {
  if (!air || !LAYOUT[type]) return buf;
  try {
    const { bytes, mime } = firstImageBytes(buf);
    const bmp = await createImageBitmap(new Blob([bytes], { type: mime }));
    const cv = document.createElement('canvas');
    cv.width = bmp.width; cv.height = bmp.height;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bmp, 0, 0);
    const img = ctx.getImageData(0, 0, cv.width, cv.height);
    recolor(img.data, cv.width, cv.height, type, air);
    ctx.putImageData(img, 0, 0);
    drawText(ctx, type, air);
    const png = await new Promise((res) => cv.toBlob(res, 'image/png'));
    return replaceGlbImage(buf, new Uint8Array(await png.arrayBuffer()));
  } catch (e) {
    console.warn('A festés nem sikerült, az alapmodell marad:', e?.message || e);
    return buf;
  }
}
