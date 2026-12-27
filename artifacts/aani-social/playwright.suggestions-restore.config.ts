import { defineConfig, devices } from '@playwright/test';

// Focused browser proof for restoring the «الاقتراحات» tab after visiting a
// profile opened from a suggestion card. It runs the same Vite harness as the
// other browser tests, with its own port so the other suites keep their
// isolated stub server.
export default defineConfig({
  testDir: './tests/browser',
  testMatch: /suggestions-restore\.spec\.ts/,
  timeout: 60_000,
  fullyParallel: false,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:4183',
    viewport: { width: 390, height: 844 },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'pnpm exec vite --config vite.test.config.ts',
    env: {
      AANI_TEST_PORT: '4183',
      // Real SignedImage/useMediaUrl path (RPC avatar_url → media signing → img).
      AANI_TEST_REAL_SIGNED_MEDIA: '1',
    },
    url: 'http://127.0.0.1:4183/suggestions-shell-test.html',
    reuseExistingServer: false,
    strictPort: true,
    timeout: 120_000,
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 } } },
    { name: 'webkit', use: { ...devices['Desktop Safari'], viewport: { width: 390, height: 844 } } },
  ],
});
