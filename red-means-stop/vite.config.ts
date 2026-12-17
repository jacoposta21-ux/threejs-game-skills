import { defineConfig } from 'vite';

export default defineConfig({
  // Relative base so the build works from any static host path (CrazyGames uploads a zip).
  base: './',
  server: { host: '127.0.0.1', port: 5188, strictPort: true },
  preview: { host: '127.0.0.1', port: 4188, strictPort: true },
  build: {
    sourcemap: false,
    chunkSizeWarningLimit: 2600,
    assetsInlineLimit: 0,
    target: 'es2020',
  },
});
