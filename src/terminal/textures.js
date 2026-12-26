// Kódból rajzolt textúrák (canvas), külső kép nélkül. Determinisztikus zaj, hogy mindig ugyanúgy nézzen ki.
import * as THREE from 'three';

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function canvasTex(w, h, draw, { srgb = true, repeat = true, aniso = 4 } = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  return t;
}

function speckle(g, w, h, n, r, alpha, seed) {
  const R = rng(seed);
  for (let i = 0; i < n; i++) {
    const v = R() < 0.5 ? 0 : 255;
    g.fillStyle = `rgba(${v},${v},${v},${R() * alpha})`;
    g.fillRect(R() * w, R() * h, r, r);
  }
}

/** Világos kőpadló, 2×2 m-es lapok (a textúra 2 lapot ismétel) */
export const floorTex = () =>
  canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#c9ccd0';
    g.fillRect(0, 0, w, h);
    const R = rng(7);
    for (let i = 0; i < 4; i++) {
      const x = (i % 2) * 256, y = Math.floor(i / 2) * 256;
      const s = 188 + R() * 14;
      g.fillStyle = `rgb(${s},${s + 2},${s + 6})`;
      g.fillRect(x + 3, y + 3, 250, 250);
    }
    speckle(g, w, h, 5000, 2, 0.12, 3);
    g.strokeStyle = 'rgba(90,95,100,0.9)';
    g.lineWidth = 4;
    g.strokeRect(0, 0, w, h);
    g.beginPath();
    g.moveTo(256, 0); g.lineTo(256, h); g.moveTo(0, 256); g.lineTo(w, 256);
    g.stroke();
  });

export const carpetTex = (base = '#27405e') =>
  canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = base;
    g.fillRect(0, 0, w, h);
    speckle(g, w, h, 9000, 2, 0.35, 11);
  });

export const ceilingTex = () =>
  canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#e8eaec';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#b9bdc2';
    g.lineWidth = 3;
    g.strokeRect(0, 0, w, h);
    speckle(g, w, h, 1500, 1, 0.1, 5);
  });

export const wallTex = (color = '#e6e1d6') =>
  canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = color;
    g.fillRect(0, 0, w, h);
    speckle(g, w, h, 3500, 2, 0.06, 9);
  });

export const asphaltTex = () =>
  canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#55585c';
    g.fillRect(0, 0, w, h);
    speckle(g, w, h, 16000, 2, 0.25, 13);
    g.strokeStyle = 'rgba(30,32,34,0.6)';
    g.lineWidth = 3;
    g.strokeRect(0, 0, w, h);
  });

export const woodTex = (base = '#8a6a48') =>
  canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = base;
    g.fillRect(0, 0, w, h);
    const R = rng(21);
    for (let i = 0; i < 60; i++) {
      g.strokeStyle = `rgba(0,0,0,${0.04 + R() * 0.08})`;
      g.beginPath();
      g.moveTo(0, R() * h);
      g.lineTo(w, R() * h);
      g.stroke();
    }
  });

/** Szöveges tábla: háttér, felirat (többsoros is lehet), opcionális keret. */
export function signTex(lines, { w = 512, h = 128, bg = '#10345c', fg = '#ffffff', font = 'bold 64px Helvetica, Arial, sans-serif', align = 'center', border = null } = {}) {
  const arr = Array.isArray(lines) ? lines : [lines];
  return canvasTex(
    w, h,
    (g) => {
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
      if (border) {
        g.strokeStyle = border;
        g.lineWidth = 6;
        g.strokeRect(6, 6, w - 12, h - 12);
      }
      g.fillStyle = fg;
      g.font = font;
      g.textBaseline = 'middle';
      g.textAlign = align;
      const lh = h / (arr.length + 0.4);
      arr.forEach((t, i) => g.fillText(t, align === 'center' ? w / 2 : 24, lh * (i + 0.7) + 2, w - 40));
    },
    { repeat: false },
  );
}

/** Indulási tábla: idő, légitársaság, úticél, járat, pult, kapu, állapot. A játékos járata kiemelve. */
export function boardTex({ title, rows, w = 1536, h = 760 }) {
  return canvasTex(
    w, h,
    (g) => {
      g.fillStyle = '#050b16';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#9fd0ff';
      g.font = 'bold 50px Helvetica, Arial, sans-serif';
      g.textBaseline = 'middle';
      g.fillText(title, 32, 46);
      g.font = '26px Helvetica, Arial, sans-serif';
      g.fillStyle = '#6f93bd';
      const cols = [32, 160, 520, 880, 1040, 1160, 1300];
      ['IDŐ', 'LÉGITÁRSASÁG', 'ÚTICÉL', 'JÁRAT', 'PULT', 'KAPU', 'ÁLLAPOT'].forEach((t, i) => g.fillText(t, cols[i], 104));
      const rh = (h - 140) / rows.length;
      rows.forEach((r, i) => {
        const y = 140 + rh * (i + 0.5);
        if (r.mine) {
          g.fillStyle = 'rgba(47,123,255,0.38)';
          g.fillRect(14, y - rh / 2 + 3, w - 28, rh - 6);
          g.strokeStyle = '#6aa5ff';
          g.lineWidth = 3;
          g.strokeRect(14, y - rh / 2 + 3, w - 28, rh - 6);
        } else if (i % 2) {
          g.fillStyle = 'rgba(255,255,255,0.04)';
          g.fillRect(14, y - rh / 2 + 3, w - 28, rh - 6);
        }
        g.font = 'bold 34px Helvetica, Arial, sans-serif';
        g.fillStyle = r.mine ? '#ffffff' : '#dfe9f4';
        [r.time, r.airline, r.dest, r.flight, r.desk, r.gate, r.status].forEach((t, k) => g.fillText(String(t), cols[k], y, [110, 340, 340, 150, 110, 110, 220][k]));
      });
    },
    { repeat: false },
  );
}

/** Egyszerű égbolt-gradiens a környezethez. */
export const skyTex = () =>
  canvasTex(8, 256, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#4f86c6');
    grad.addColorStop(0.55, '#9cc3e4');
    grad.addColorStop(0.78, '#dbe9f3');
    grad.addColorStop(1, '#c8cfd3');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
  }, { repeat: false });

/** Világos burkolat az előtérre (kb. 1 m-es lapok). */
export const paverTex = () =>
  canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#b9b4a8';
    g.fillRect(0, 0, w, h);
    const R = rng(31);
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < 4; x++) {
        const v = 168 + R() * 26;
        g.fillStyle = `rgb(${v},${v - 3},${v - 12})`;
        g.fillRect(x * 128 + 3, y * 128 + 3, 122, 122);
      }
    speckle(g, w, h, 6000, 2, 0.12, 17);
  });

export const grassTex = () =>
  canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#5f7f48';
    g.fillRect(0, 0, w, h);
    speckle(g, w, h, 9000, 2, 0.3, 19);
  });

export { rng };
