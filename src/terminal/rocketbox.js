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
