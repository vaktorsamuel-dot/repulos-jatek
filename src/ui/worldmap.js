// Világtérkép-háttér az útvonaltérképekhez: a Cesium csomagban lévő Natural Earth II csempék (közkincs, a build része,
// nem külső letöltés). A 2. szint 8×4 csempe (2048×1024, egyenlítői vetület) egyetlen vászonra illesztve.
let promise = null;

export function loadWorld() {
  if (promise) return promise;
  promise = new Promise((resolve) => {
    const base = `${import.meta.env.BASE_URL}cesium/Assets/Textures/NaturalEarthII/2/`;
    const cv = document.createElement('canvas');
    cv.width = 2048; cv.height = 1024;
    const c = cv.getContext('2d');
    c.fillStyle = '#2a5a86'; c.fillRect(0, 0, 2048, 1024);
    let left = 32;
    const done = () => { if (--left === 0) resolve(cv); };
    for (let x = 0; x < 8; x++) for (let y = 0; y < 4; y++) {
      const im = new Image();
      im.onload = () => { c.drawImage(im, x * 256, (3 - y) * 256); done(); }; // a csempék sora alulról (TMS) számít
      im.onerror = done;
      im.src = `${base}${x}/${y}.jpg`;
    }
    setTimeout(() => { if (left > 0) resolve(cv); }, 8000);
  });
  return promise;
}

/**
 * A világtérkép kirajzolása Mercator-vetületben a vászonra.
 * @param xOf kiterített hosszúság → képernyő x;  latOfY képernyő y → szélesség;  lonL/lonR a látható hosszúságok
 */
export function drawWorldMercator(ctx, world, H, xOf, latOfY, lonL, lonR) {
  if (!world) return;
  const iw = world.width, ih = world.height;
  const rowH = Math.max(2, Math.round(H / 400));
  const kA = Math.floor((lonL + 180) / 360), kB = Math.floor((lonR + 180) / 360);
  for (let y = 0; y < H; y += rowH) {
    const lat = latOfY(y + rowH / 2);
    if (!Number.isFinite(lat) || lat > 89 || lat < -89) continue;
    const sy = Math.max(0, Math.min(ih - 1, ((90 - lat) / 180) * ih));
    for (let k = kA; k <= kB; k++) {
      const x0 = xOf(k * 360 - 180), x1 = xOf(k * 360 + 180);
      ctx.drawImage(world, 0, Math.floor(sy), iw, 1, x0, y, x1 - x0 + 0.6, rowH + 0.6);
    }
  }
}
