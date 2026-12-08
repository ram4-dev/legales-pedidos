import { defineConfig } from '@playwright/test';

// Each width starts its own three services (app, permissions and front) with empty state and their own ports.
// Only Playwright's Chromium: no personal browsers.
const services = (front: number, app: number, permissions: number) => ({
  command: 'node src/launch.ts',
  env: { PORT: String(front), APP_PORT: String(app), PERMISSIONS_PORT: String(permissions), APP_URL: `http://127.0.0.1:${app}`, PERMISSIONS_URL: `http://127.0.0.1:${permissions}` },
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
  webServer: [services(8124, 8126, 8127), services(8125, 8128, 8129)],
  projects: [
    { name: 'phone', use: { baseURL: 'http://127.0.0.1:8124', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
    { name: 'desktop', use: { baseURL: 'http://127.0.0.1:8125', viewport: { width: 1280, height: 800 } } },
  ],
});
