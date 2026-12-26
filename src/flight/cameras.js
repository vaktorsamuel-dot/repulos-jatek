// Három kameranézet: 1 külső (követő), 2 pilótafülke, 3 utasablak.
// A gép keretében x = előre, y = balra, z = fel (Cesium headingPitchRoll keret).
import * as Cesium from 'cesium';

const { Cartesian3, Matrix4, Math: CMath } = Cesium;
const _p = new Cartesian3();
const _d = new Cartesian3();
const _u = new Cartesian3();
const _t = new Cartesian3();
const _m = new Matrix4();

export const VIEW_NAMES = { 1: 'külső', 2: 'pilótafülke', 3: 'utasablak' };
// vízszintes látószög (fok) nézetenként; a belső (Three) réteg ugyanezt használja
export const VIEW_FOV = { 1: 60, 2: 80, 3: 70 };

export class CameraRig {
  constructor(viewer, cfg) {
    this.viewer = viewer;
    this.cfg = cfg;
    this.mode = 1;
    this.orbitYaw = 0;
    this.orbitPitch = 0.22;
    this.zoom = 3.0; // a gép hosszának többszöröse
    this._bind();
  }

  setMode(m) {
    this.mode = m;
    this.viewer.camera.frustum.fov = CMath.toRadians(VIEW_FOV[m]);
  }

  /** A külső nézetben az egér húzásával körbe lehet nézni, a görgővel közelíthető. */
  _bind() {
    const canvas = this.viewer.canvas;
    let drag = false, lx = 0, ly = 0;
    canvas.addEventListener('pointerdown', (e) => { drag = true; lx = e.clientX; ly = e.clientY; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointerup', (e) => { drag = false; canvas.releasePointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', (e) => {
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
      Cartesian3.fromElements(e.x, e.y, e.z, _t);
      Matrix4.multiplyByPoint(frame, _t, _p);
      Cartesian3.fromElements(1, 0, 0, _t);
      Matrix4.multiplyByPointAsVector(frame, _t, _d);
      Cartesian3.fromElements(0, 0, 1, _t);
      Matrix4.multiplyByPointAsVector(frame, _t, _u);
    } else {
      const e = this.cfg.windowEye;
      const yaw = CMath.toRadians(e.yawDeg);
      const pit = CMath.toRadians(e.pitchDeg);
      Cartesian3.fromElements(e.x, e.y, e.z, _t);
      Matrix4.multiplyByPoint(frame, _t, _p);
      Cartesian3.fromElements(Math.cos(pit) * Math.cos(yaw), Math.cos(pit) * Math.sin(yaw), Math.sin(pit), _t);
      Matrix4.multiplyByPointAsVector(frame, _t, _d);
      Cartesian3.fromElements(-Math.sin(pit) * Math.cos(yaw), -Math.sin(pit) * Math.sin(yaw), Math.cos(pit), _t);
      Matrix4.multiplyByPointAsVector(frame, _t, _u);
    }
    cam.setView({ destination: _p, orientation: { direction: _d, up: _u } });
  }
}
