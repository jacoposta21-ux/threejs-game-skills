import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => ({
  // `vite build --mode hooks` keeps the test hooks, so that the browser tests can also run on minified code. Never packaged.
  define: { __TEST_HOOKS__: JSON.stringify(mode === 'hooks') },
  // Relative base so the build works from any folder (CrazyGames requires relative paths).
  base: './',
  server: { host: '127.0.0.1', port: 5188, strictPort: true },
  preview: { host: '127.0.0.1', port: 4188, strictPort: true },
  build: {
    sourcemap: false,
    target: 'es2020',
    chunkSizeWarningLimit: 900,
    rollupOptions: { output: { manualChunks: (id: string) => (id.includes('node_modules/three') ? 'three' : undefined) } },
  },
}));
