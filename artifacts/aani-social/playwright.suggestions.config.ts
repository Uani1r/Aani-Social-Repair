import { defineConfig, devices } from '@playwright/test';

// Focused browser proof for the suggestion card avatar path. It runs the same
// Vite harness as the other browser tests, but with the real
// SignedImage/SignedVideo module (no stub) and its own port, so the other
// suites keep their isolated stub server.
export default defineConfig({
  testDir: './tests/browser',
  testMatch: /suggestions-avatar\.spec\.ts/,
  timeout: 60_000,
  fullyParallel: false,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:4182',
    viewport: { width: 390, height: 844 },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'pnpm exec vite --config vite.test.config.ts',
    env: {
      AANI_TEST_REAL_SIGNED_MEDIA: '1',
      AANI_TEST_PORT: '4182',
    },
    url: 'http://127.0.0.1:4182/suggestions-avatar-test.html',
    reuseExistingServer: false,
    strictPort: true,
    timeout: 120_000,
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 } } },
    { name: 'webkit', use: { ...devices['Desktop Safari'], viewport: { width: 390, height: 844 } } },
  ],
});
