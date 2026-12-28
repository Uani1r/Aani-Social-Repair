import { defineConfig, devices } from '@playwright/test';

// Focused browser proof for returning from a destination opened from a
// notification (profile, post, comment, reels, story, conversation...) to the
// notifications screen itself — same tab, list, order and scroll position. It
// runs the same Vite harness (real Shell + real NotificationsModal) as
// suggestions-restore, on its own port so the suites stay isolated.
export default defineConfig({
  testDir: './tests/browser',
  testMatch: /notifications-restore\.spec\.ts/,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  // المشروعان يتشاركان مشغّل GitHub ذا النواتين؛ تشغيلهما بالتتابع يمنع
  // تنافس المتصفحين على الموارد ويبقي قياس التمرير والاستعادة ثابتاً.
  workers: 1,
  fullyParallel: false,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:4184',
    viewport: { width: 390, height: 844 },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'pnpm exec vite --config vite.test.config.ts',
    env: {
      AANI_TEST_PORT: '4184',
      // Real SignedImage/useMediaUrl path (RPC avatar_url → media signing → img).
      AANI_TEST_REAL_SIGNED_MEDIA: '1',
    },
    url: 'http://127.0.0.1:4184/suggestions-shell-test.html',
    reuseExistingServer: false,
    strictPort: true,
    timeout: 120_000,
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 } } },
    { name: 'webkit', use: { ...devices['Desktop Safari'], viewport: { width: 390, height: 844 } } },
  ],
});
