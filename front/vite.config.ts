import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const fromHere = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

// La interfaz se compila a publico/ y la sirve el servidor local: sin CDN ni recursos de afuera (la CSP solo permite 'self').
export default defineConfig({
  root: fromHere('./web'),
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fromHere('./web/src') } },
  build: { outDir: fromHere('./public'), emptyOutDir: true, assetsInlineLimit: 0 },
  logLevel: 'warn',
});
