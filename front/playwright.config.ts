import { defineConfig } from '@playwright/test';

// Cada ancho tiene su servidor con el estado vacío. Solo el Chromium de Playwright: nada de navegadores personales.
export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: 'list',
  use: { trace: 'off' },
  webServer: [
    { command: 'node src/servidor/main.ts', env: { PUERTO: '8124' }, url: 'http://127.0.0.1:8124/', reuseExistingServer: false },
    { command: 'node src/servidor/main.ts', env: { PUERTO: '8125' }, url: 'http://127.0.0.1:8125/', reuseExistingServer: false },
  ],
  projects: [
    { name: 'telefono', use: { baseURL: 'http://127.0.0.1:8124', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
    { name: 'escritorio', use: { baseURL: 'http://127.0.0.1:8125', viewport: { width: 1280, height: 800 } } },
  ],
});
