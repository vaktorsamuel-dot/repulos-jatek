import { defineConfig } from 'vite';
import cesium from 'vite-plugin-cesium';

// Helyben: base = '/'. GitHub Pagesen a workflow beállítja: BASE_PATH=/repulos-jatek/
export default defineConfig({
  base: process.env.BASE_PATH || '/',
  plugins: [cesium()],
});
