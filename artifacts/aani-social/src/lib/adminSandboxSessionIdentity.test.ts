import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { readSessionScreenState, writeSessionScreenState } from './sessionScreenState';

const SANDBOX_SOURCE = readFileSync(
  new URL('../pages/AdminSandbox.tsx', import.meta.url),
  'utf8',
);

function installWindow() {
  const store = new Map<string, string>();
  const sessionStorage = {
    getItem(key: string): string | null { return store.get(key) ?? null; },
    setItem(key: string, value: string): void { store.set(key, value); },
    removeItem(key: string): void { store.delete(key); },
  };
  (globalThis as { window?: unknown }).window = { sessionStorage } as unknown;
  return { store };
}

function uninstallWindow() {
  delete (globalThis as { window?: unknown }).window;
}

test('sandbox tab state: uses getClaims and claims.sub for identity, no admin fallback', () => {
  // يقرأ Claims موثّقة ويستخرج sub كهوية، ولا يستخدم getUser.
  assert.match(SANDBOX_SOURCE, /supabase\.auth\.getClaims\(\)/);
  assert.match(SANDBOX_SOURCE, /if \(error\) throw error;/);
  assert.match(SANDBOX_SOURCE, /typeof data\?\.claims\?\.sub === 'string' \? data\.claims\.sub : ''/);
  assert.match(SANDBOX_SOURCE, /catch \{[\s\S]*?setCurrentUserId\(''\)/);
  assert.equal(SANDBOX_SOURCE.includes('supabase.auth.getUser()'), false);
  assert.equal(/setCurrentUserId\((?:'|")admin(?:'|")\)/.test(SANDBOX_SOURCE), false);
  assert.equal(SANDBOX_SOURCE.includes("|| 'admin'"), false);
});

test('sandbox tab state: read and write wait for a real userId', () => {
  // كتلتا الاستعادة والحفظ تبدأان بـguard واحد: بلا userId لا قراءة ولا كتابة.
  const guards = SANDBOX_SOURCE.match(/if \(!currentUserId\) return;/g) ?? [];
  assert.ok(guards.length >= 2, 'expected a !currentUserId guard before read and write');
  assert.match(SANDBOX_SOURCE, /readSessionScreenState<string>\(\s*currentUserId,\s*'active-tab'/);
  assert.match(SANDBOX_SOURCE, /writeSessionScreenState\(\s*currentUserId,\s*'active-tab'/);
});

test('identity failure never creates a storage key shared between accounts', () => {
  const { store } = installWindow();
  try {
    // هوية غير معروفة: لا مفتاح إطلاقاً (لا 'admin' ولا مفتاح مشترك).
    writeSessionScreenState('', 'active-tab', 'logs');
    assert.equal(store.size, 0);
    assert.equal(readSessionScreenState<string>('', 'active-tab', 'grants'), 'grants');

    // حسابان حقيقيان: مفتاح مستقل لكل واحد، ولا مفتاح مشترك بينهما.
    writeSessionScreenState('user-a', 'active-tab', 'logs');
    writeSessionScreenState('user-b', 'active-tab', 'promos');
    assert.equal(store.size, 2);
    assert.equal(readSessionScreenState<string>('user-a', 'active-tab', 'grants'), 'logs');
    assert.equal(readSessionScreenState<string>('user-b', 'active-tab', 'grants'), 'promos');
    for (const key of store.keys()) {
      assert.equal(key.includes(':admin'), false, `shared admin key found: ${key}`);
    }
  } finally {
    uninstallWindow();
  }
});
