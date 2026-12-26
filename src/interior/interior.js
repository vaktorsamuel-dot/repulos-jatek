// A pilótafülke és az utastér belseje. Átlátszó Three.js réteg a Cesium nézet fölött: csak a keretek, a műszerfal,
// a fal és az ülés látszik, az ablakok és a szélvédő átlátszóak, így azon át a Google táj és a saját gépmodell látszik.
// A belső a géphez képest mozdulatlan (a kamera is a géphez van rögzítve), ezért nem kell minden képkockán újrarajzolni:
// csak váltáskor, átméretezéskor és (a pilótafülkében) a műszerek frissítésekor, másodpercenként ~8-szor.
import * as THREE from 'three';
import { buildCabinInterior, seatEye } from './cabin.js';

const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0.05, ...o });

function addLights(scene, warm = false) {
  const a = new THREE.AmbientLight(0xffffff, 0.8);
  const h = new THREE.HemisphereLight(warm ? 0xfff0dc : 0xdfe9f5, 0x40454c, 2.2);
  const d = new THREE.DirectionalLight(warm ? 0xfff4e6 : 0xffffff, 1.6);
  d.position.set(0.3, 1, 0.6);
  scene.add(a, h, d);
  return [a, h, d].map((light) => ({ light, base: light.intensity }));
}

// ------------------------------------------------------------------ pilótafülke
function drawPFD(g, w, h, live) {
  const { pitch = 0, roll = 0, speedKt = 0, altFt = 0, hdg = 0, vsFpm = 0 } = live;
  g.fillStyle = '#000';
  g.fillRect(0, 0, w, h);
  g.save();
  g.beginPath();
  g.rect(40, 30, w - 80, h - 70);
  g.clip();
  g.translate(w / 2, h / 2);
  g.rotate((-roll * Math.PI) / 180);
  const py = pitch * 3.0;
  g.fillStyle = '#2f78c8';
  g.fillRect(-w, -h * 2 + py, w * 2, h * 2);
  g.fillStyle = '#80552a';
  g.fillRect(-w, py, w * 2, h * 2);
  g.strokeStyle = '#fff';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(-w, py);
  g.lineTo(w, py);
  g.stroke();
  g.font = '11px Helvetica, Arial';
  g.fillStyle = '#fff';
  for (let a = -20; a <= 20; a += 5) {
    if (!a) continue;
    const y = py - a * 3.0;
    const half = a % 10 === 0 ? 26 : 14;
    g.beginPath();
    g.moveTo(-half, y);
    g.lineTo(half, y);
    g.stroke();
    if (a % 10 === 0) {
      g.fillText(String(Math.abs(a)), -half - 18, y + 4);
      g.fillText(String(Math.abs(a)), half + 6, y + 4);
    }
  }
  g.restore();
  // repülőgép-szimbólum
  g.strokeStyle = '#ffd400';
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(w / 2 - 44, h / 2); g.lineTo(w / 2 - 16, h / 2); g.lineTo(w / 2 - 16, h / 2 + 8);
  g.moveTo(w / 2 + 44, h / 2); g.lineTo(w / 2 + 16, h / 2); g.lineTo(w / 2 + 16, h / 2 + 8);
  g.stroke();
  g.fillStyle = '#ffd400';
  g.fillRect(w / 2 - 3, h / 2 - 3, 6, 6);
  // sebesség és magasság szalag
  g.fillStyle = 'rgba(25,28,32,0.92)';
  g.fillRect(0, 30, 40, h - 70);
  g.fillRect(w - 40, 30, 40, h - 70);
  g.fillStyle = '#000';
  g.fillRect(2, h / 2 - 13, 36, 26);
  g.fillRect(w - 42, h / 2 - 13, 40, 26);
  g.strokeStyle = '#ffd400';
  g.lineWidth = 2;
  g.strokeRect(2, h / 2 - 13, 36, 26);
  g.strokeRect(w - 42, h / 2 - 13, 40, 26);
  g.fillStyle = '#3df06a';
  g.font = 'bold 18px Helvetica, Arial';
  g.textAlign = 'center';
  g.fillText(String(Math.max(0, Math.round(speedKt))), 20, h / 2 + 6);
  g.fillText(String(Math.round(altFt / 10) * 10), w - 22, h / 2 + 6);
  g.font = '12px Helvetica, Arial';
  g.fillStyle = '#e8e8e8';
  g.fillText('SPD', 20, 24);
  g.fillText('ALT', w - 20, 24);
  // irány
  g.fillStyle = 'rgba(25,28,32,0.92)';
  g.fillRect(40, h - 40, w - 80, 40);
  g.fillStyle = '#3df06a';
  g.font = 'bold 18px Helvetica, Arial';
  g.fillText(`${String(Math.round(hdg) % 360).padStart(3, '0')}°`, w / 2, h - 14);
  g.font = '11px Helvetica, Arial';
  g.fillStyle = '#e8e8e8';
  g.fillText(`V/S ${Math.round(vsFpm / 50) * 50}`, w / 2, h - 28);
  g.textAlign = 'left';
}

function drawND(g, w, h, live, route) {
  g.fillStyle = '#02070c';
  g.fillRect(0, 0, w, h);
  const cx = w / 2, cy = h * 0.78, r = h * 0.62;
  g.strokeStyle = '#d9d9d9';
  g.lineWidth = 2;
  g.beginPath();
  g.arc(cx, cy, r, Math.PI * 1.15, Math.PI * 1.85);
  g.stroke();
  g.font = '12px Helvetica, Arial';
  g.fillStyle = '#e8e8e8';
  g.textAlign = 'center';
  const hdg = live.hdg || 0;
  for (let a = -50; a <= 50; a += 10) {
    const ang = (a * Math.PI) / 180 - Math.PI / 2;
    const x1 = cx + Math.cos(ang) * r, y1 = cy + Math.sin(ang) * r;
    const x2 = cx + Math.cos(ang) * (r - 9), y2 = cy + Math.sin(ang) * (r - 9);
    g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
    const lab = (((Math.round((hdg + a) / 10) * 10) % 360) + 360) % 360;
    if (a % 20 === 0) g.fillText(String(lab / 10).padStart(2, '0'), cx + Math.cos(ang) * (r - 22), cy + Math.sin(ang) * (r - 22) + 4);
  }
  g.strokeStyle = '#3df06a';
  g.lineWidth = 3;
  g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx, cy - r * 0.7); g.stroke();
  g.fillStyle = '#ffd400';
  g.beginPath(); g.moveTo(cx, cy - 8); g.lineTo(cx - 8, cy + 8); g.lineTo(cx + 8, cy + 8); g.closePath(); g.fill();
  g.fillStyle = '#ff6adf';
  g.font = 'bold 14px Helvetica, Arial';
  g.fillText(route, cx, 24);
  g.textAlign = 'left';
}

function drawECAM(g, w, h, upper) {
  g.fillStyle = '#02070c';
  g.fillRect(0, 0, w, h);
  g.strokeStyle = '#3df06a';
  g.fillStyle = '#e8e8e8';
  g.font = '13px Helvetica, Arial';
  g.textAlign = 'center';
  if (upper) {
    for (const x of [w * 0.3, w * 0.7]) {
      g.lineWidth = 3;
      g.beginPath(); g.arc(x, h * 0.4, 34, Math.PI * 0.8, Math.PI * 2.1); g.stroke();
      g.fillStyle = '#3df06a';
      g.font = 'bold 20px Helvetica, Arial';
      g.fillText('88.0', x, h * 0.45);
      g.fillStyle = '#e8e8e8';
      g.font = '12px Helvetica, Arial';
      g.fillText('N1 %', x, h * 0.68);
    }
    g.fillStyle = '#3df06a';
    g.font = '13px Helvetica, Arial';
    g.fillText('FLAPS  CONF 1+F', w / 2, h - 18);
  } else {
    g.fillStyle = '#e8e8e8';
    g.font = 'bold 15px Helvetica, Arial';
    g.fillText('CRUISE', w / 2, 24);
    g.fillStyle = '#3df06a';
    g.font = '12px Helvetica, Arial';
    g.fillText('F.USED  KG', w / 2, 60);
    g.fillText('CAB V/S  0', w / 2, 90);
    g.fillText('CAB ALT  FT', w / 2, 114);
  }
  g.textAlign = 'left';
}

function buildCockpit(routeText) {
  const scene = new THREE.Scene();
  addLights(scene);
  const dark = mat(0x16181c, { roughness: 0.8 });
  const panel = mat(0x2b2f35, { roughness: 0.6 });
  const trim = mat(0x3a3f46, { roughness: 0.5, metalness: 0.3 });
  const add = (geo, m, x, y, z, rot = [0, 0, 0]) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    o.rotation.set(...rot);
    scene.add(o);
    return o;
  };
  const cx = 0.55; // a gép középvonala a bal oldali ülésből nézve
  // fedél (glareshield) és műszerfal
  add(new THREE.BoxGeometry(2.6, 0.05, 0.4), dark, cx, -0.085, -1.0);
  add(new THREE.BoxGeometry(2.4, 0.55, 0.06), panel, cx, -0.37, -0.78);
  add(new THREE.BoxGeometry(2.4, 0.03, 0.06), trim, cx, -0.095, -0.745);
  // szélvédő: felső keret, oszlopok
  add(new THREE.BoxGeometry(3.2, 0.5, 0.12), dark, cx, 0.66, -1.0);
  add(new THREE.BoxGeometry(0.1, 0.95, 0.1), dark, cx, 0.12, -1.02);
  const lp = add(new THREE.BoxGeometry(0.16, 1.2, 0.12), dark, -0.5, 0.2, -0.98, [0, 0, -0.18]);
  lp.userData.pillar = true;
  add(new THREE.BoxGeometry(0.1, 1.2, 0.1), dark, 1.75, 0.2, -1.0);
  // oldalablak alsó párkány + oldalkonzol
  add(new THREE.BoxGeometry(0.7, 0.3, 0.12), dark, -0.85, -0.2, -0.82, [0, 0.25, 0]);
  add(new THREE.BoxGeometry(0.35, 0.28, 0.75), panel, -0.82, -0.22, -0.4);
  // ---- a fülke többi része (körbenézéshez): oldalfalak az ablakkal, mennyezet, padló, középkonzol, ülések, oldalbotok
  const wall = mat(0x3d424a, { roughness: 0.85 });
  const cloth = mat(0x20242b, { roughness: 0.95 });
  const metal = mat(0x8a9099, { roughness: 0.35, metalness: 0.6 });
  const lx = -0.95, rx = 2.05;
  for (const x of [lx, rx]) {
    add(new THREE.BoxGeometry(0.06, 1.7, 1.6), wall, x, 0.15, 0.95); // a szék mögötti fal
    add(new THREE.BoxGeometry(0.06, 0.7, 1.3), wall, x, -0.75, -0.2); // ablak alatti rész
    add(new THREE.BoxGeometry(0.06, 0.55, 1.3), wall, x, 0.72, -0.2); // ablak fölötti rész
  }
  add(new THREE.BoxGeometry(3.1, 0.06, 2.8), mat(0x2f343b), cx, 1.0, 0.1); // mennyezet
  add(new THREE.BoxGeometry(1.5, 0.12, 0.9), panel, cx, 0.9, -0.55); // felső panel
  const swG = new THREE.BoxGeometry(0.03, 0.02, 0.03);
  const swM = mat(0xbfc4cc, { metalness: 0.4, roughness: 0.4 });
  for (let i = 0; i < 6; i++) for (let j = 0; j < 14; j++) add(swG, swM, cx - 0.65 + j * 0.1, 0.835, -0.9 + i * 0.12);
  add(new THREE.BoxGeometry(3.1, 0.06, 2.8), mat(0x17191d), cx, -1.15, 0.1); // padló
  add(new THREE.BoxGeometry(0.3, 0.5, 1.0), panel, cx, -0.88, -0.25); // középkonzol
  for (let i = 0; i < 2; i++) add(new THREE.CylinderGeometry(0.014, 0.014, 0.16, 8), metal, cx - 0.04 + i * 0.08, -0.55, -0.48, [-0.5, 0, 0]);
  add(new THREE.BoxGeometry(0.22, 0.02, 0.3), trim, cx, -0.625, -0.1);
  // oldalbot (sidestick) a kapitánynak és a másodpilótának
  for (const x of [-0.42, 1.52]) {
    add(new THREE.CylinderGeometry(0.018, 0.022, 0.22, 10), dark, x, -0.58, -0.28, [-0.25, 0, 0]);
    add(new THREE.BoxGeometry(0.05, 0.05, 0.08), cloth, x, -0.46, -0.31);
  }
  // ülések (a kapitányé mögöttünk, a másodpilótáé jobbra)
  for (const x of [0, 1.1]) {
    add(new THREE.BoxGeometry(0.55, 1.0, 0.14), cloth, x, -0.15, x === 0 ? 0.48 : 0.2);
    add(new THREE.BoxGeometry(0.3, 0.2, 0.1), cloth, x, 0.45, x === 0 ? 0.48 : 0.2);
    if (x !== 0) add(new THREE.BoxGeometry(0.55, 0.12, 0.55), cloth, x, -0.72, -0.1);
  }
  // napellenzők és a szélvédő belső keretei
  add(new THREE.BoxGeometry(0.5, 0.01, 0.35), cloth, -0.35, 0.52, -0.95, [0.35, 0, 0]);
  add(new THREE.BoxGeometry(0.5, 0.01, 0.35), cloth, 1.45, 0.52, -0.95, [0.35, 0, 0]);
  // kijelzők
  const screens = {};
  const sc = (key, x, y, size, painter) => {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d');
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.MeshBasicMaterial({ map: t, toneMapped: false });
    const o = new THREE.Mesh(new THREE.PlaneGeometry(size, size), m);
    o.position.set(x, y, -0.745);
    scene.add(o);
    add(new THREE.BoxGeometry(size + 0.02, size + 0.02, 0.012), dark, x, y, -0.752);
    screens[key] = { g, t, painter };
  };
  sc('pfd1', 0.05, -0.27, 0.2, (g, live) => drawPFD(g, 256, 256, live));
  sc('nd1', 0.29, -0.27, 0.2, (g, live) => drawND(g, 256, 256, live, routeText));
  sc('ewd', cx + 0.01, -0.23, 0.2, (g) => drawECAM(g, 256, 256, true));
  sc('sd', cx + 0.01, -0.45, 0.2, (g) => drawECAM(g, 256, 256, false));
  sc('nd2', 0.83, -0.27, 0.2, (g, live) => drawND(g, 256, 256, live, routeText));
  sc('pfd2', 1.07, -0.27, 0.2, (g, live) => drawPFD(g, 256, 256, live));
  // gombok a kijelzők között (apró kapcsolók)
  const bg = new THREE.BoxGeometry(0.018, 0.012, 0.012);
  const bm = mat(0x555a62);
  for (let i = 0; i < 18; i++) add(bg, bm, -0.02 + i * 0.075, -0.145, -0.745);
  const update = (live) => {
    for (const s of Object.values(screens)) {
      s.painter(s.g, live);
      s.t.needsUpdate = true;
    }
  };
  update({});
  return { scene, update, dispose: () => scene.traverse((o) => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose(); }) };
}

// ------------------------------------------------------------------ utastér (ablak melletti ülés)
/** Az utastér az ülésből nézve: a szem az origóban van, az ablakok átlátszóak (azon át látszik a Cesium). */
function buildSeatView(seat, airline) {
  const scene = new THREE.Scene();
  const lights = addLights(scene, true);
  const cab = buildCabinInterior({ seed: 9, mySeat: seat, airline });
  const eye = seatEye(seat.row, seat.letter);
  cab.group.position.set(-eye.x, -eye.y, -eye.z);
  scene.add(cab.group);
  const lamps = [];
  cab.group.traverse((o) => { if (o.material?.userData?.lamp) lamps.push(o.material); });
  /** Fényszint (1 = nappal, kisebb = éjszakai tompítás): a lámpák és a megvilágítás együtt halványodnak. */
  const setLevel = (f) => {
    for (const l of lights) l.light.intensity = l.base * f;
    for (const m of lamps) m.color.setRGB(1 * (0.25 + 0.75 * f), 0.965 * (0.25 + 0.75 * f), 0.88 * (0.25 + 0.75 * f));
  };
  return { scene, dispose: () => cab.dispose(), setLevel };
}

// ------------------------------------------------------------------ a réteg
export class InteriorOverlay {
  constructor(parent, { routeText = '', pixelRatio = 1, airline = null, seat = { row: 12, letter: 'A' } } = {}) {
    this.canvas = document.createElement('canvas');
    this.canvas.id = 'interior';
    parent.appendChild(this.canvas);
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, alpha: true, antialias: true, premultipliedAlpha: true });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setPixelRatio(pixelRatio);
    this.camera = new THREE.PerspectiveCamera(75, 1, 0.02, 20);
    this.cockpit = buildCockpit(routeText);
    this.cabin = buildSeatView(seat, airline);
    this.look = { yaw: 0, pitch: 0 };
    this.dirty = true;
    this.mode = 1;
    this.hfov = 75;
    this._t = 0;
    this.canvas.style.display = 'none';
  }

  /** @param {number} mode 1 külső (nincs belső), 2 pilótafülke, 3 utasablak */
  setMode(mode, hfovDeg) {
    this.mode = mode;
    this.hfov = hfovDeg;
    this.canvas.style.display = mode === 1 ? 'none' : 'block';
    if (mode !== 1) {
      this.resize();
      this.render({});
    }
  }

  /** Szabad körbenézés az ülésből: yaw (rad, + = balra), pitch (rad, + = fel). */
  setLook(yaw, pitch) {
    if (yaw === this.look.yaw && pitch === this.look.pitch) return;
    this.look.yaw = yaw;
    this.look.pitch = pitch;
    this.dirty = true;
  }

  /** Az utastér fényszintje (éjszaka halványabb). */
  setLightLevel(f) {
    this.cabin.setLevel(f);
    this.dirty = true;
  }

  setPixelRatio(r) {
    this.renderer.setPixelRatio(r);
    this.resize();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    // a Cesium fov a vízszintes szög, ha a kép szélesebb, mint magas; a Three függőlegeset vár
    const a = w / h;
    const vf = a >= 1 ? 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(this.hfov) / 2) / a) : THREE.MathUtils.degToRad(this.hfov);
    this.camera.fov = THREE.MathUtils.radToDeg(vf);
    this.camera.updateProjectionMatrix();
    this.dirty = true;
    if (this.mode !== 1) this.render({});
  }

  /** A pilótafülke műszereit ~8 Hz-cel frissíti, a többi nézetben nem rajzol. */
  tick(dt, live) {
    if (this.mode === 3) {
      if (this.dirty) this.render(live);
      return;
    }
    if (this.mode !== 2) return;
    this._live = live;
    this._t += dt;
    if (this._t < 0.125) {
      if (this.dirty) this.render(live); // körbenézéskor azonnal rajzol, a műszerek 8 Hz-en frissülnek
      return;
    }
    this._t = 0;
    this.cockpit.update(live);
    this.render(live);
  }

  render(live) {
    if (this.mode === 1) return;
    const scene = this.mode === 2 ? this.cockpit.scene : this.cabin.scene;
    this.camera.rotation.set(this.look.pitch, this.look.yaw, 0, 'YXZ');
    this.camera.position.set(0, 0, 0);
    this.dirty = false;
    this.renderer.render(scene, this.camera);
  }

  dispose() {
    this.cockpit.dispose();
    this.cabin.dispose();
    this.renderer.dispose();
    this.canvas.remove();
  }
}
