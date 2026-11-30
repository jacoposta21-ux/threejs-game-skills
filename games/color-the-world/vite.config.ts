import { defineConfig } from 'vite';

export default defineConfig({
  // Relative base so the build runs from any sub-path / zip upload (CrazyGames, itch, static hosts).
  base: './',
  server: { host: '127.0.0.1', port: 5188, strictPort: true },
  preview: { host: '127.0.0.1', port: 4188, strictPort: true },
  build: {
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
    rollupOptions: { output: { manualChunks: { three: ['three', 'three-mesh-bvh'] } } },
  },
});
