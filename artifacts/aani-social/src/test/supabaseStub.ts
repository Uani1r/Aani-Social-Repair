/*
 * Test-only Supabase stub. It mirrors every export of src/lib/supabase.ts so the
 * browser harness can import it, but it never creates a real client and never
 * reaches Supabase or any other network.
 *
 * Two modes:
 *   - default: supabaseConfigured is false, so the app's media and data paths
 *     fall back to their unconfigured behaviour, and any accidental call is
 *     refused locally instead of going out (existing harnesses).
 *   - app runtime: the page sets window.__aaniTestAuth before the modules load
 *     (see app-runtime-test.html). Then an in-memory client answers locally and
 *     supabaseConfigured is true, so the real App can run its session gate with
 *     a controlled session. Still no network and no secret.
 */
import { createAppRuntimeClient, type AppRuntimeConfig } from './appRuntimeClient';
import {
  createSharedPostFixtureClient,
  type SharedPostFixtureFlags,
} from './sharedPostFixtureClient';
import { createSuggestionsRestoreFixtureClient } from './suggestionsRestoreFixture';

export const supabaseUrl = 'https://supabase.test.invalid';

export const supabasePublicKey = 'test-publishable-key';

export const storageBucket = 'media';

export const supabaseUsingFallbackCredentials = false;

const unavailable = () => {
  throw new Error('Supabase is not available in the profile reorder browser tests');
};

const unavailableClient = {
  auth: {
    getSession: unavailable,
    getUser: unavailable,
    onAuthStateChange: unavailable,
    signOut: unavailable,
  },
  storage: { from: unavailable },
  functions: { invoke: unavailable },
  channel: unavailable,
  removeChannel: unavailable,
  rpc: unavailable,
  from: unavailable,
};

const runtimeConfig: AppRuntimeConfig | undefined =
  typeof window !== 'undefined'
    ? ((window as unknown as { __aaniTestAuth?: AppRuntimeConfig }).__aaniTestAuth ?? undefined)
    : undefined;

const sharedPostFixture: SharedPostFixtureFlags | undefined =
  typeof window !== 'undefined'
    ? ((window as unknown as { __aaniSharedPostFixture?: SharedPostFixtureFlags }).__aaniSharedPostFixture ?? undefined)
    : undefined;

const suggestionsRestoreFixture: boolean =
  typeof window !== 'undefined'
    ? (window as unknown as { __aaniSuggestionsRestoreFixture?: boolean }).__aaniSuggestionsRestoreFixture === true
    : false;

/**
 * عميل التطبيق الوهمي (اختبار التشغيل) أو عميل بطاقة المشاركة المعزول أو
 * البديل الذي يرفض كل نداء. لا مشروع Supabase ولا شبكة في الحالات كلها.
 */
export const supabase = suggestionsRestoreFixture
  ? (createSuggestionsRestoreFixtureClient() as unknown as ReturnType<typeof createAppRuntimeClient>)
  : sharedPostFixture
    ? (createSharedPostFixtureClient() as unknown as ReturnType<typeof createAppRuntimeClient>)
    : runtimeConfig
      ? createAppRuntimeClient(runtimeConfig)
      : (unavailableClient as unknown as typeof unavailableClient);

export const supabaseConfigured = Boolean(suggestionsRestoreFixture || runtimeConfig || sharedPostFixture);

/** Mirrors the real registry hook: nothing is registered outside uploads. */
export function registerUploadedMediaUrl(_path: string, _url: string): void {
  // No uploads happen in browser tests, so the registry stays empty.
}
