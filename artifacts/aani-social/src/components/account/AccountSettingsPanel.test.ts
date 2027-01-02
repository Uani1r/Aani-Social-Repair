import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
const source = readFileSync(
  new URL('./AccountSettingsPanel.tsx', import.meta.url),
  'utf8',
);
test('AccountSettingsPanel reuses the user loaded when the screen opens', () => {
  assert.match(
    source,
    /const loadMfa = useCallback\(async \(preloadedUser\?: User\) => \{/,
  );
  assert.match(
    source,
    /const userPromise = preloadedUser\s*\?\s*Promise\.resolve\(preloadedUser\)\s*:\s*supabase\.auth\.getUser\(\)\.then\(\(\{ data \}\) => data\.user\);/,
  );
  assert.match(
    source,
    /await Promise\.all\(\[\s*loadMfa\(currentUser\),\s*loadSessions\(\),?\s*\]\);/,
  );
  assert.match(
    source,
    /const currentUser = data\.user \?\? undefined;/,
  );
});
test('a valid preloaded user prevents a second getUser call on screen opening', () => {
  const getUserCalls = source.match(/supabase\.auth\.getUser\(\)/g) ?? [];
  // One call for initial screen loading.
  // One fallback call inside loadMfa when no valid user was preloaded.
  assert.equal(getUserCalls.length, 2);
  assert.match(
    source,
    /const userPromise = preloadedUser\s*\?\s*Promise\.resolve\(preloadedUser\)\s*:\s*supabase\.auth\.getUser\(\)/,
  );
});
test('MFA enrollment and disabling still request a fresh user', () => {
  assert.match(
    source,
    /setEnrollment\(null\);\s*setEnrollCode\(''\);\s*await loadMfa\(\);/,
  );
  assert.match(
    source,
    /setDisableCode\(''\);\s*await loadMfa\(\);/,
  );
});
test('the assurance level and MFA factors are still fetched on every load', () => {
  assert.match(
    source,
    /supabase\.auth\.mfa\.getAuthenticatorAssuranceLevel\(\)/,
  );
  assert.match(
    source,
    /supabase\.auth\.mfa\.listFactors\(\)/,
  );
});
test('the component uses the authenticated User type', () => {
  assert.match(
    source,
    /import type \{ User \} from '@supabase\/supabase-js';/,
  );
});
