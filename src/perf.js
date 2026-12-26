// Teljesítménybeállítások (MacBook Air M2, nincs ventilátor): grafikai szintek, 30 FPS-limit.
const MB = 1024 * 1024;

export const GRAPHICS = {
  low: { label: 'Alacsony', figures: 12, reflect: 0, resolutionScale: 0.75, maxSSE: 32, cacheBytes: 192 * MB, overflowBytes: 96 * MB, msaa: 1 },
  mid: { label: 'Közepes', figures: 28, reflect: 384, resolutionScale: 1.0, maxSSE: 24, cacheBytes: 320 * MB, overflowBytes: 128 * MB, msaa: 1 },
  high: { label: 'Magas', figures: 40, reflect: 768, resolutionScale: 1.25, maxSSE: 16, cacheBytes: 512 * MB, overflowBytes: 192 * MB, msaa: 4 },
};
export const GRAPHICS_ORDER = ['low', 'mid', 'high'];
export const TARGET_FPS = 30;

export function loadGraphicsLevel() {
  const v = localStorage.getItem('graphics');
  return GRAPHICS[v] ? v : 'mid';
}

export function applyGraphics(viewer, tileset, level) {
  const g = GRAPHICS[level];
  localStorage.setItem('graphics', level);
  viewer.useBrowserRecommendedResolution = false; // nem szorozza a Retina képpontaránnyal
  viewer.resolutionScale = g.resolutionScale;
  const scene = viewer.scene;
  scene.msaaSamples = g.msaa;
  scene.postProcessStages.fxaa.enabled = false;
  scene.highDynamicRange = false;
  viewer.shadows = false;
  if (tileset) {
    tileset.maximumScreenSpaceError = g.maxSSE;
    tileset.cacheBytes = g.cacheBytes;
    tileset.maximumCacheOverflowBytes = g.overflowBytes;
  }
  viewer.resize();
}
