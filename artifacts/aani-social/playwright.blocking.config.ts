import { defineConfig, devices } from '@playwright/test';

// Focused browser proof for the blocking system: real ProfilePage, SearchPage
// and MessagesPage over the in-memory App runtime client and block fixture.
export default defineConfig({
  testDir: './tests/browser',
  testMatch: /blocking-system\.spec\.ts/,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  workers: 1,
  fullyParallel: false,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:4185',
    viewport: { width: 390, height: 844 },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'pnpm exec vite --config vite.test.config.ts',
    env: {
      AANI_TEST_PORT: '4185',
    },
    url: 'http://127.0.0.1:4185/blocking-test.html',
    reuseExistingServer: false,
    strictPort: true,
    timeout: 120_000,
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 } } },
    { name: 'webkit', use: { ...devices['Desktop Safari'], viewport: { width: 390, height: 844 } } },
  ],
});
