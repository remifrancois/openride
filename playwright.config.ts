import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:4185';
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  workers: 2,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL, locale: 'en-GB', viewport: { width: 1440, height: 900 },
    serviceWorkers: 'block', trace: 'retain-on-failure', screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'firefox', use: { browserName: 'firefox' } },
  ],
  webServer: {
    // Serve the production CSP and split chunks without touching the rider's dist or database.
    command: 'vite build --mode e2e --outDir .e2e-dist && vite preview --mode e2e --outDir .e2e-dist --host 127.0.0.1 --port 4185 --strictPort',
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120000,
    env: {
      VITE_TERRAIN_URL: 'https://dem.example.test/{z}/{x}/{y}.png',
      VITE_TILE_URL: 'https://tiles.example.test/{z}/{x}/{y}.png',
      VITE_BROUTER_URL: 'https://router.example.test/brouter',
      VITE_OVERPASS_URL: 'https://places.example.test/interpreter',
      VITE_RACE_WS_URL: '',
    },
  },
});
