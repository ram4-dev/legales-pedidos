import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const fromHere = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

// The interface builds into public/ and the local server serves it: no CDN or outside resources (the CSP only allows 'self').
export default defineConfig({
  root: fromHere('./web'),
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fromHere('./web/src') } },
  build: { outDir: fromHere('./public'), emptyOutDir: true, assetsInlineLimit: 0 },
  logLevel: 'warn',
});
