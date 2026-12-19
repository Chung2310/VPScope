import { defineConfig } from 'vite';

export default defineConfig({
  css: {
    postcss: { plugins: [] },
  },
  server: {
    host: '127.0.0.1',
    proxy: {
      '/api': { target: 'http://127.0.0.1:4173', ws: true },
    },
  },
  build: {
    outDir: 'dist/public',
    emptyOutDir: true,
  },
});
