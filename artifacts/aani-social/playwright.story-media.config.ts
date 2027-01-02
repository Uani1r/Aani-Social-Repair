import { defineConfig, devices } from '@playwright/test';

// Focused browser proof for the story and highlight media display. It runs the
// same Vite harness as the other browser tests, but with the real
// SignedImage/SignedVideo module (no stub) and a separate port, so the other
// suites keep their isolated stub server.
export default defineConfig({
  testDir: './tests/browser',
  timeout: 60_000,
  testMatch: /story-media-display\.spec\.ts|deferred-media-wait-dimensions\.spec\.ts/,
  fullyParallel: false,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:4181',
    viewport: { width: 390, height: 844 },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'pnpm exec vite --config vite.test.config.ts',
    env: {
      AANI_TEST_REAL_SIGNED_MEDIA: '1',
      AANI_TEST_PORT: '4181',
    },
    url: 'http://127.0.0.1:4181/story-media-display-test.html',
    reuseExistingServer: false,
    strictPort: true,
    timeout: 120_000,
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 } } },
    { name: 'webkit', use: { ...devices['Desktop Safari'], viewport: { width: 390, height: 844 } } },
  ],
});
