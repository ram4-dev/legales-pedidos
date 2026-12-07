import { defineConfig } from '@playwright/test';

// Cada ancho levanta sus tres servicios (app, permisos y front) con el estado vacío y puertos propios.
// Solo el Chromium de Playwright: nada de navegadores personales.
const servicios = (front: number, app: number, permisos: number) => ({
  command: 'node src/levantar.ts',
  env: { PUERTO: String(front), PUERTO_APP: String(app), PUERTO_PERMISOS: String(permisos), URL_APP: `http://127.0.0.1:${app}`, URL_PERMISOS: `http://127.0.0.1:${permisos}` },
  url: `http://127.0.0.1:${front}/`,
  reuseExistingServer: false,
});

export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: 'list',
  use: { trace: 'off' },
  webServer: [servicios(8124, 8126, 8127), servicios(8125, 8128, 8129)],
  projects: [
    { name: 'telefono', use: { baseURL: 'http://127.0.0.1:8124', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
    { name: 'escritorio', use: { baseURL: 'http://127.0.0.1:8125', viewport: { width: 1280, height: 800 } } },
  ],
});
