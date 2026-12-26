// A pilótafülke és az utastér belseje. Átlátszó Three.js réteg a Cesium nézet fölött: csak a keretek, a műszerfal,
// a fal és az ülés látszik, az ablakok és a szélvédő átlátszóak, így azon át a Google táj és a saját gépmodell látszik.
// A belső a géphez képest mozdulatlan (a kamera is a géphez van rögzítve), ezért nem kell minden képkockán újrarajzolni:
// csak váltáskor, átméretezéskor és (a pilótafülkében) a műszerek frissítésekor, másodpercenként ~8-szor.
import * as THREE from 'three';
import { canvasTex } from '../terminal/textures.js';

const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0.05, ...o });

function addLights(scene, warm = false) {
  scene.add(new THREE.AmbientLight(0xffffff, 0.8));
  scene.add(new THREE.HemisphereLight(warm ? 0xfff0dc : 0xdfe9f5, 0x40454c, 2.2));
  const d = new THREE.DirectionalLight(warm ? 0xfff4e6 : 0xffffff, 1.6);
  d.position.set(0.3, 1, 0.6);
  scene.add(d);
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
function roundedRect(shape, x, y, w, h, r) {
  shape.moveTo(x - w / 2 + r, y - h / 2);
  shape.lineTo(x + w / 2 - r, y - h / 2);
  shape.quadraticCurveTo(x + w / 2, y - h / 2, x + w / 2, y - h / 2 + r);
  shape.lineTo(x + w / 2, y + h / 2 - r);
  shape.quadraticCurveTo(x + w / 2, y + h / 2, x + w / 2 - r, y + h / 2);
  shape.lineTo(x - w / 2 + r, y + h / 2);
  shape.quadraticCurveTo(x - w / 2, y + h / 2, x - w / 2, y + h / 2 - r);
  shape.lineTo(x - w / 2, y - h / 2 + r);
  shape.quadraticCurveTo(x - w / 2, y - h / 2, x - w / 2 + r, y - h / 2);
}

function buildCabin() {
  const scene = new THREE.Scene();
  addLights(scene, true);
  const D = 0.5; // az ablak távolsága a szemtől
  const wallT = canvasTex(256, 256, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#e2dccf');
    grad.addColorStop(1, '#bdb6a8');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2500; i++) {
      g.fillStyle = `rgba(0,0,0,${Math.random() * 0.05})`;
      g.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    }
  }, { repeat: false });
  const wallM = mat(0xffffff, { map: wallT, roughness: 0.9 });
  // fal ablak-lyukkal
  const WW = 0.31, WH = 0.4, WY = 0.02;
  const shape = new THREE.Shape();
  shape.moveTo(-1.6, -1.2); shape.lineTo(1.6, -1.2); shape.lineTo(1.6, 1.2); shape.lineTo(-1.6, 1.2); shape.closePath();
  const hole = new THREE.Path();
  roundedRect(hole, 0, WY, WW, WH, 0.11);
  shape.holes.push(hole);
  const wallG = new THREE.ShapeGeometry(shape, 24);
  const uv = wallG.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (wallG.attributes.position.getX(i) + 1.6) / 3.2, (wallG.attributes.position.getY(i) + 1.2) / 2.4);
  const wall = new THREE.Mesh(wallG, wallM);
  wall.position.z = -D;
  scene.add(wall);
  // ablakkeret (mélység): a lyuk köré benyúló keret
  const ringOuter = new THREE.Shape();
  roundedRect(ringOuter, 0, WY, WW + 0.06, WH + 0.06, 0.13);
  const ringHole = new THREE.Path();
  roundedRect(ringHole, 0, WY, WW - 0.02, WH - 0.02, 0.1);
  ringOuter.holes.push(ringHole);
  const frame = new THREE.Mesh(new THREE.ExtrudeGeometry(ringOuter, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 2, curveSegments: 20 }), mat(0xcfc8ba, { roughness: 0.7 }));
  frame.position.z = -D - 0.04;
  scene.add(frame);
  // külső (poliakril) kerete, sötét
  const ring2 = new THREE.Shape();
  roundedRect(ring2, 0, WY, WW - 0.02, WH - 0.02, 0.1);
  const ring2h = new THREE.Path();
  roundedRect(ring2h, 0, WY, WW - 0.05, WH - 0.05, 0.085);
  ring2.holes.push(ring2h);
  const inner = new THREE.Mesh(new THREE.ShapeGeometry(ring2, 24), mat(0x2b2d30, { roughness: 0.6 }));
  inner.position.z = -D - 0.075;
  scene.add(inner);
  // ablakroló: felülről félig lehúzva nincs, csak a felső széle (kis csík)
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(WW - 0.02, 0.05), mat(0xf1ece0, { roughness: 0.95 }));
  shade.position.set(0, WY + WH / 2 - 0.045, -D - 0.045);
  scene.add(shade);
  // előttünk lévő ülés háttámlája (jobb oldalon, a repülés iránya felé)
  const seatM = mat(0x2d4a6b, { roughness: 0.95 });
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.75, 0.2), seatM);
  seat.position.set(0.42, -0.1, -0.36);
  seat.rotation.y = -0.35;
  scene.add(seat);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.2, 0.14), mat(0x3a5a80, { roughness: 0.95 }));
  head.position.set(0.41, 0.34, -0.37);
  head.rotation.y = -0.35;
  scene.add(head);
  // könyöklő / alsó fal-perem
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.05, 0.22), mat(0x8c8579, { roughness: 0.8 }));
  arm.position.set(0, -0.255, -0.4);
  scene.add(arm);
  return { scene, dispose: () => scene.traverse((o) => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose(); }) };
}

// ------------------------------------------------------------------ a réteg
export class InteriorOverlay {
  constructor(parent, { routeText = '', pixelRatio = 1 } = {}) {
    this.canvas = document.createElement('canvas');
    this.canvas.id = 'interior';
    parent.appendChild(this.canvas);
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, alpha: true, antialias: true, premultipliedAlpha: true });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setPixelRatio(pixelRatio);
    this.camera = new THREE.PerspectiveCamera(75, 1, 0.02, 20);
    this.cockpit = buildCockpit(routeText);
    this.cabin = buildCabin();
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
    if (this.mode !== 1) this.render({});
  }

  /** A pilótafülke műszereit ~8 Hz-cel frissíti, a többi nézetben nem rajzol. */
  tick(dt, live) {
    if (this.mode !== 2) return;
    this._t += dt;
    if (this._t < 0.125) return;
    this._t = 0;
    this.cockpit.update(live);
    this.render(live);
  }

  render(live) {
    if (this.mode === 1) return;
    const scene = this.mode === 2 ? this.cockpit.scene : this.cabin.scene;
    this.renderer.render(scene, this.camera);
  }

  dispose() {
    this.cockpit.dispose();
    this.cabin.dispose();
    this.renderer.dispose();
    this.canvas.remove();
  }
}
