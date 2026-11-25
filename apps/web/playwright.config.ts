import { defineConfig } from '@playwright/test';

/** Expects the API on 3411 and the web app on 3410 to be running already (see docs/modules/web-frontend.md). */
export default defineConfig({
  testDir: './e2e',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  workers: 1,
  reporter: [['list']],
  use: { baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3410', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
});
