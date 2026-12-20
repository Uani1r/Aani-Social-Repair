import { defineConfig, devices } from '@playwright/test';

// Browser performance benchmark for the home Reels screen. The page runs the
// real App at /reels (Shell + ReelsPage + ReelSlide + mediaPreload), with the
// local flower.mp4 fixture served by the test's route handler.
export default defineConfig({
  testDir: './tests/perf',
  timeout: 90_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:4180',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'pnpm exec vite --config vite.reels-perf.config.ts',
    url: 'http://127.0.0.1:4180/reels',
    reuseExistingServer: false,
    strictPort: true,
    timeout: 120_000,
    // قيم اختبار عامة لوحدة إعلان الويب بين الريلز (لا أسرار ولا مشروع حقيقي).
    env: {
      VITE_ADS_WEB_NETWORK_CODE: 'test-network',
      VITE_ADS_WEB_UNIT_REELS: 'test-reels-unit',
    },
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
});
