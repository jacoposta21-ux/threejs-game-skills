import { defineConfig } from 'vite';

export default defineConfig({
  // Relative base so the build works from any static host path (CrazyGames uploads a zip).
  base: './',
  server: { host: '127.0.0.1', port: 5188, strictPort: true },
  preview: { host: '127.0.0.1', port: 4188, strictPort: true },
  build: {
    sourcemap: false,
    // the lazily loaded Rapier chunk embeds its WASM (~1.7 MB gzip); the main bundle stays well below this
    chunkSizeWarningLimit: 4500,
    assetsInlineLimit: 0,
    target: 'es2020',
  },
});
