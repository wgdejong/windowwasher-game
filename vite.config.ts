import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const p = (s: string) => fileURLToPath(new URL(s, import.meta.url));

export default defineConfig({
  root: p('client'),
  build: {
    outDir: p('dist'),
    emptyOutDir: true,
    chunkSizeWarningLimit: 1000,
    rollupOptions: { input: [p('client/index.html'), p('client/beheer.html')] },
  },
});
