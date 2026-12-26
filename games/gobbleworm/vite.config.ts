import { defineConfig } from 'vite';
export default defineConfig({
  base: './', // portals serve games from nested paths: absolute URLs are not allowed
  server: { host: '127.0.0.1', port: 5188, strictPort: true },
  preview: { host: '127.0.0.1', port: 4188, strictPort: true },
  build: { sourcemap: false, chunkSizeWarningLimit: 900 },
});
