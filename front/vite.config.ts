import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const desde = (ruta: string): string => fileURLToPath(new URL(ruta, import.meta.url));

// La interfaz se compila a publico/ y la sirve el servidor local: sin CDN ni recursos de afuera (la CSP solo permite 'self').
export default defineConfig({
  root: desde('./web'),
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': desde('./web/src') } },
  build: { outDir: desde('./publico'), emptyOutDir: true, assetsInlineLimit: 0 },
  logLevel: 'warn',
});
