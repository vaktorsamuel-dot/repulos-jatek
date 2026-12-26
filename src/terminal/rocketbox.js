// Microsoft Rocketbox figurák (MIT licenc, https://github.com/microsoft/Microsoft-Rocketbox) a Rocketbox saját animációival.
// A figurák FBX-ek (cm-ben, Bip01 csontváz), az animációk a Rocketbox animációiból átalakított, kis JSON-ok (csak a figura csontjaira).
// Próbarész: a check-in csarnokban 3 figura (női dolgozó álldogál, férfi sétál, férfi ül a padon).
import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

const BASE = () => import.meta.env.BASE_URL.replace(/\/$/, '');

export const FIGURES = {
  f01: { fbx: 'Female_Adult_01.fbx', tex: 'f001' },
  m01: { fbx: 'Male_Adult_01.fbx', tex: 'm002' },
  m02: { fbx: 'Male_Adult_02.fbx', tex: 'm003' },
};
export const CLIPS = { walk: 'walk_m.json', idle: 'idle_f.json', sit: 'sit_m.json' };

/** A Rocketbox figura előre néz a +z irányba vagy a −z irányba? (a modell orientációja; a játékban yaw = 0 az −z felé néz) */
export const FACE_YAW = Math.PI; // a Rocketbox modell a +z felé néz
export const WALK_SPEED = 1.4; // m/s: a járás-animáció sebessége (a helyben járó változatot ennyivel kell mozgatni)

/** JSON-ból THREE.AnimationClip. */
export function makeClip(name, json) {
  const tracks = json.tracks.map((t) => (t.type === 'quaternion'
    ? new THREE.QuaternionKeyframeTrack(t.name, t.times, t.values)
    : new THREE.VectorKeyframeTrack(t.name, t.times, t.values)));
  return new THREE.AnimationClip(name, json.duration, tracks);
}

/** A betöltött FBX előkészítése: textúrák, anyagok, méretezés centiméterről méterre. */
export function prepareAvatar(group, textures) {
  group.traverse((o) => {
    if (!o.isMesh) return;
    o.frustumCulled = false;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const out = mats.map((m, i) => {
      const n = (m.name || '').toLowerCase();
      const key = n.includes('opacity') ? 'opacity' : n.includes('head') ? 'head' : n.includes('body') ? 'body' : ['body', 'head', 'opacity'][i];
      const nm = new THREE.MeshStandardMaterial({ map: textures[key], roughness: 0.85, metalness: 0 });
      if (key === 'opacity') { nm.transparent = true; nm.alphaTest = 0.4; nm.side = THREE.DoubleSide; nm.depthWrite = true; }
      m.dispose();
      return nm;
    });
    o.material = Array.isArray(o.material) ? out : out[0];
  });
  const wrap = new THREE.Group();
  group.scale.setScalar(0.01);
  wrap.add(group);
  return wrap;
}

/** Betölti a figurákat és az animációkat (aszinkron; a hibák nem állítják meg a játékot). */
export async function loadRocketbox() {
  const base = `${BASE()}/models/people/`;
  const loader = new FBXLoader();
  const tl = new THREE.TextureLoader();
  const tex = async (file, srgb = true) => {
    const t = await tl.loadAsync(base + file);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };
  const clips = {};
  for (const [k, f] of Object.entries(CLIPS)) {
    const j = await (await fetch(base + f)).json();
    clips[k] = makeClip(k, j);
  }
  const avatars = {};
  for (const [id, f] of Object.entries(FIGURES)) {
    const group = await loader.loadAsync(base + f.fbx);
    const textures = { body: await tex(`${f.tex}_body.jpg`), head: await tex(`${f.tex}_head.jpg`), opacity: await tex(`${f.tex}_opacity.png`) };
    avatars[id] = { root: prepareAvatar(group, textures), textures };
  }
  return { avatars, clips };
}

/** Egy figura példánya animációval. */
export function spawn(rb, id, clipName, { time = 0, speed = 1 } = {}) {
  const src = rb.avatars[id].root;
  const root = cloneSkinned(src);
  const mixer = new THREE.AnimationMixer(root);
  const action = mixer.clipAction(rb.clips[clipName]);
  action.timeScale = speed;
  action.play();
  mixer.setTime(time);
  const holder = new THREE.Group();
  holder.add(root);
  root.rotation.y = FACE_YAW;
  return { holder, root, mixer, action };
}

/**
 * Rocketbox-csere a játékos közelében: a legközelebbi emberek (járkálók, sorban állók, ülők, dolgozók) egyszerű alakját
 * csontvázas Rocketbox figura váltja fel a Rocketbox saját animációival (járás, álldogálás, ülés). A távolabbiak egyszerű alakok maradnak,
 * így a terhelés korlátos (a grafikai szinttől függő számú figura).
 */
export class RBCrowd {
  constructor(scene, rb, crowd, nSlots, { rIn = 18, rOut = 24 } = {}) {
    this.crowd = crowd;
    this.rIn = rIn;
    this.rOut = rOut;
    this.t = 0;
    this.slots = [];
    const ids = Object.keys(rb.avatars);
    for (let i = 0; i < nSlots; i++) {
      const root = cloneSkinned(rb.avatars[ids[i % ids.length]].root);
      const bodyMats = [];
      root.traverse((o) => {
        if (!o.isMesh) return;
        const own = (Array.isArray(o.material) ? o.material : [o.material]).map((m) => m.clone());
        for (const m of own) if (m.map && m.map === rb.avatars[ids[i % ids.length]].textures.body) bodyMats.push(m);
        o.material = Array.isArray(o.material) ? own : own[0];
      });
      const holder = new THREE.Group();
      holder.add(root);
      root.rotation.y = FACE_YAW;
      holder.visible = false;
      scene.add(holder);
      const mixer = new THREE.AnimationMixer(root);
      const acts = {};
      for (const k of ['walk', 'idle', 'sit']) {
        const a = mixer.clipAction(rb.clips[k]);
        a.play();
        a.weight = k === 'idle' ? 1 : 0;
        acts[k] = a;
      }
      this.slots.push({ holder, mixer, acts, bodyMats, p: null, state: 'idle', w: { walk: 0, idle: 1, sit: 0 }, lx: 0, lz: 0, v: 0 });
    }
  }

  _release(s) {
    if (!s.p) return;
    s.p.hidden = false;
    s.p.rbSlot = null;
    this.crowd.draw(s.p);
    s.p = null;
    s.holder.visible = false;
  }

  _assign(px, pz) {
    const cand = [];
    for (const p of this.crowd.all) {
      if (p.active === false || p.y < -10) continue;
      const d = Math.hypot(p.x - px, p.z - pz);
      if (d < this.rIn) cand.push([d, p]);
    }
    cand.sort((a, b) => a[0] - b[0]);
    for (const s of this.slots) {
      if (s.p && (s.p.active === false || Math.hypot(s.p.x - px, s.p.z - pz) > this.rOut)) this._release(s);
    }
    let changed = false;
    for (const [, p] of cand) {
      if (p.rbSlot) continue;
      const s = this.slots.find((q) => !q.p);
      if (!s) break;
      s.p = p;
      p.rbSlot = s;
      p.hidden = true;
      this.crowd.draw(p);
      changed = true;
      s.lx = p.x; s.lz = p.z; s.v = 0;
      s.holder.visible = true;
      // a ruha színe kicsit eltér, az animáció fázisa véletlen
      const tint = p.phase * 7.13 % 1;
      for (const m of s.bodyMats) {
        if (tint < 0.5) m.color.setRGB(1, 1, 1);
        else m.color.setHSL(tint, 0.45, 0.8);
      }
      for (const k in s.acts) s.acts[k].time = (p.phase * 3.7) % Math.max(0.5, s.acts[k].getClip().duration);
    }
    if (changed) for (const m of Object.values(this.crowd.parts)) m.instanceMatrix.needsUpdate = true;
  }

  update(dt, avoid) {
    this.t -= dt;
    if (this.t <= 0) { this.t = 0.3; this._assign(avoid.x, avoid.z); }
    for (const s of this.slots) {
      const p = s.p;
      if (!p) continue;
      const d = Math.hypot(p.x - s.lx, p.z - s.lz);
      s.v += ((dt > 0 ? d / dt : 0) - s.v) * Math.min(1, dt * 6);
      s.lx = p.x; s.lz = p.z;
      const state = p.seated ? 'sit' : s.v > 0.25 ? 'walk' : 'idle';
      const k = Math.min(1, dt * 7);
      for (const n in s.w) s.w[n] += ((n === state ? 1 : 0) - s.w[n]) * k;
      for (const n in s.acts) s.acts[n].weight = s.w[n];
      s.acts.walk.timeScale = Math.max(0.6, Math.min(1.6, s.v / WALK_SPEED));
      s.holder.position.set(p.x, p.seated ? 0 : Math.max(0, p.y), p.z);
      s.holder.rotation.y = p.yaw;
      s.holder.scale.setScalar(p.scale);
      s.mixer.update(dt);
    }
  }
}
