import { defineConfig } from 'vite';

export default defineConfig({
  server: { host: '0.0.0.0', port: 3000, proxy: { '/ws': { target: 'ws://localhost:8080', ws: true }, '/api': { target: 'http://localhost:8080', changeOrigin: true } } },
  preview: { host: '0.0.0.0', port: 3000 },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 1800,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three')) return 'three';
          if (id.includes('node_modules')) return 'vendor';
        }
      }
    }
  }
});
