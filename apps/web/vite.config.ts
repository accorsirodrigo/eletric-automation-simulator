import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

export default defineConfig({
  plugins: [react()],
  // caminhos relativos: o build abre de qualquer subpasta (Cloudflare Pages, GitHub Pages, arquivo local servido)
  base: './',
  server: {
    // manifestos (components/) e exemplos ficam na raiz do monorepo
    fs: { allow: [repoRoot] },
  },
  worker: { format: 'es' },
  build: { target: 'es2022', sourcemap: false, chunkSizeWarningLimit: 900 },
});
