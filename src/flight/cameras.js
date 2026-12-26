// Három kameranézet: 1 külső (követő), 2 pilótafülke, 3 utasablak.
// A gép keretében x = előre, y = balra, z = fel (Cesium headingPitchRoll keret).
import * as Cesium from 'cesium';

const { Cartesian3, Matrix4, Math: CMath } = Cesium;
const _p = new Cartesian3();
const _d = new Cartesian3();
const _u = new Cartesian3();
const _t = new Cartesian3();
const _m = new Matrix4();

export const VIEW_NAMES = { 1: 'külső', 2: 'pilótafülke', 3: 'ülés (szabad körbenézés)' };
// vízszintes látószög (fok) nézetenként; a belső (Three) réteg ugyanezt használja
export const VIEW_FOV = { 1: 60, 2: 80, 3: 70 };

// az ülés oldalirányú helye (az utastér x-e: jobbra +; a gép keretében y balra +, ezért negálva)
const SEAT_X = { A: -1.57, B: -1.11, C: -0.65, D: 0.65, E: 1.11, F: 1.57 };

export class CameraRig {
  constructor(viewer, cfg, seat = { row: 12, letter: 'A' }) {
    this.viewer = viewer;
    this.cfg = cfg;
    this.seat = seat;
    this.side = 'ABC'.includes(seat.letter) ? 1 : -1; // +1: bal oldal (az ablak balra van), −1: jobb
    this.mode = 1;
    this.orbitYaw = 0;
    this.orbitPitch = 0.22;
    this.zoom = 3.0; // a gép hosszának többszöröse
    // az ülésből való körbenézés: yaw (+ = balra), pitch (+ = fel); kezdetben az ablak felé
    this.look = { yaw: this.side * CMath.toRadians(cfg.windowEye.yawDeg), pitch: CMath.toRadians(cfg.windowEye.pitchDeg) };
    this.look2 = { yaw: 0, pitch: 0 }; // körbenézés a pilótafülkében
    this.modelVisible = true;
    this._bind();
  }

  setMode(m) {
    this.mode = m;
    this.viewer.camera.frustum.fov = CMath.toRadians(VIEW_FOV[m]);
  }

  /** Az ülésből a nézés irányának módosítása (rad). */
  nudge(dYaw, dPitch) {
    if (this.mode === 2) {
      const l = this.look2;
      l.yaw = CMath.clamp(l.yaw + dYaw, -2.2, 2.2);
      l.pitch = CMath.clamp(l.pitch + dPitch, -0.9, 1.1);
      return;
    }
    let y = this.look.yaw + dYaw;
    y = Math.atan2(Math.sin(y), Math.cos(y));
    this.look.yaw = y;
    this.look.pitch = CMath.clamp(this.look.pitch + dPitch, -1.3, 1.3);
  }

  /** A külső nézetben az egér húzásával körbe lehet nézni, a görgővel közelíthető. */
  _bind() {
    const canvas = this.viewer.canvas;
    let drag = false, lx = 0, ly = 0;
    canvas.addEventListener('pointerdown', (e) => { drag = true; lx = e.clientX; ly = e.clientY; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointerup', (e) => { drag = false; canvas.releasePointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', (e) => {
      if (drag && (this.mode === 3 || this.mode === 2)) {
        this.nudge(-(e.clientX - lx) * 0.0045, -(e.clientY - ly) * 0.0045);
        lx = e.clientX; ly = e.clientY;
        return;
      }
      if (!drag || this.mode !== 1) return;
      this.orbitYaw -= (e.clientX - lx) * 0.006;
      this.orbitPitch = CMath.clamp(this.orbitPitch + (e.clientY - ly) * 0.005, -0.15, 1.35);
      lx = e.clientX; ly = e.clientY;
    });
    canvas.addEventListener('wheel', (e) => {
      if (this.mode !== 1) return;
      e.preventDefault();
      this.zoom = CMath.clamp(this.zoom * Math.exp(e.deltaY * 0.001), 0.8, 8);
    }, { passive: false });
  }

  /**
   * @param {Cesium.Matrix4} frame     a gép teljes kerete (irány, bólintás, dőlés)
   * @param {Cesium.Matrix4} levelFrame a gép kerete csak iránnyal (a horizont vízszintes marad)
   */
  update(frame, levelFrame) {
    const cam = this.viewer.camera;
    if (this.mode !== 3) this.modelVisible = this.mode === 1;
    if (this.mode === 1) {
      const R = this.zoom * this.cfg.lengthM;
      const az = Math.PI + this.orbitYaw;
      const el = this.orbitPitch;
      Cartesian3.fromElements(R * Math.cos(el) * Math.cos(az), R * Math.cos(el) * Math.sin(az), R * Math.sin(el) + 3, _t);
      Matrix4.multiplyByPoint(levelFrame, _t, _p);
      Cartesian3.fromElements(0, 0, 3, _t);
      Matrix4.multiplyByPoint(levelFrame, _t, _d);
      Cartesian3.subtract(_d, _p, _d);
      Cartesian3.normalize(_d, _d);
      Cartesian3.fromElements(0, 0, 1, _t);
      Matrix4.multiplyByPointAsVector(levelFrame, _t, _u);
    } else if (this.mode === 2) {
      const e = this.cfg.cockpitEye;
      Cartesian3.fromElements(e.x, e.y, e.z + (this.cfg.liftM || 0), _t);
      Matrix4.multiplyByPoint(frame, _t, _p);
      const { yaw: y2, pitch: p2 } = this.look2;
      const c2 = Math.cos(p2), s2 = Math.sin(p2);
      Cartesian3.fromElements(c2 * Math.cos(y2), c2 * Math.sin(y2), s2, _t);
      Matrix4.multiplyByPointAsVector(frame, _t, _d);
      Cartesian3.fromElements(-s2 * Math.cos(y2), -s2 * Math.sin(y2), c2, _t);
      Matrix4.multiplyByPointAsVector(frame, _t, _u);
    } else {
      // ülés: ha balra (az ablak felé) nézünk, a kamera az ablaknál van (látszik a szárny és a gép), különben a törzsön belül
      const { yaw, pitch } = this.look;
      const leftSide = this.side * yaw > CMath.toRadians(20); // az ülés oldali ablak felé nézünk
      this.modelVisible = leftSide;
      const w = this.cfg.windowEye;
      const sx = w.x - (this.seat.row - 12) * 0.79; // sorok közötti távolság (az utastér 12. sora a mérési alap)
      const inner = -SEAT_X[this.seat.letter];
      const wz = w.z + (this.cfg.liftM || 0);
      const seat = leftSide ? { x: sx, y: this.side * w.y, z: wz } : { x: sx, y: inner, z: wz };
      Cartesian3.fromElements(seat.x, seat.y, seat.z, _t);
      Matrix4.multiplyByPoint(frame, _t, _p);
      const cp = Math.cos(pitch), sp = Math.sin(pitch);
      Cartesian3.fromElements(cp * Math.cos(yaw), cp * Math.sin(yaw), sp, _t);
      Matrix4.multiplyByPointAsVector(frame, _t, _d);
      Cartesian3.fromElements(-sp * Math.cos(yaw), -sp * Math.sin(yaw), cp, _t);
      Matrix4.multiplyByPointAsVector(frame, _t, _u);
    }
    cam.setView({ destination: _p, orientation: { direction: _d, up: _u } });
  }
}
