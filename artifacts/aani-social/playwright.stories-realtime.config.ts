import { defineConfig, devices } from '@playwright/test';

// Focused browser config for the real cross-account story Realtime integration
// test. It serves the real Supabase client against the local test Supabase
// instance started by CI (or by the developer before running this config).
const testPort = 4182;
const inheritedEnv = Object.fromEntries(
  Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
);

export default defineConfig({
  testDir: './tests/browser',
  testMatch: /stories-accounts-realtime\.spec\.ts/,
  timeout: 90_000,
  fullyParallel: false,
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${testPort}`,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'pnpm exec vite --config vite.stories-realtime.config.ts',
    env: {
      ...inheritedEnv,
      AANI_TEST_PORT: String(testPort),
      VITE_SUPABASE_URL: process.env.VITE_SUPABASE_URL ?? '',
      VITE_SUPABASE_ANON_KEY: process.env.VITE_SUPABASE_ANON_KEY ?? '',
      VITE_SUPABASE_PUBLISHABLE_KEY:
        process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? process.env.VITE_SUPABASE_ANON_KEY ?? '',
    },
    url: `http://127.0.0.1:${testPort}/stories-realtime-test.html`,
    reuseExistingServer: false,
    strictPort: true,
    timeout: 120_000,
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
});
