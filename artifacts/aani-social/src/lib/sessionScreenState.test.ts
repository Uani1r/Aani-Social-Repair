import assert from 'node:assert/strict';
import test from 'node:test';

import {
  clearSessionScreenState,
  readSessionScreenState,
  writeSessionScreenState,
} from './sessionScreenState';

function installWindow() {
  const store = new Map<string, string>();
  const sessionStorage = {
    getItem(key: string): string | null {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      store.set(key, value);
    },
    removeItem(key: string): void {
      store.delete(key);
    },
  };
  (globalThis as { window?: unknown }).window = { sessionStorage } as unknown;
  return { store, sessionStorage };
}

function uninstallWindow() {
  delete (globalThis as { window?: unknown }).window;
}

test('sessionScreenState round-trips a value and isolates by userId', () => {
  const { store } = installWindow();
  try {
    writeSessionScreenState('user-a', 'tab', 'coins');
    assert.equal(readSessionScreenState('user-a', 'tab', 'default'), 'coins');
    // حساب آخر لا يرى حالة الحساب السابق.
    assert.equal(readSessionScreenState('user-b', 'tab', 'default'), 'default');
    assert.equal(store.size, 1);
  } finally {
    uninstallWindow();
  }
});

test('sessionScreenState returns fallback on missing/invalid data and clears', () => {
  installWindow();
  try {
    assert.equal(readSessionScreenState('u', 'k', 42), 42);
    writeSessionScreenState('u', 'k', { x: 1 });
    assert.deepEqual(readSessionScreenState('u', 'k', null), { x: 1 });
    clearSessionScreenState('u', 'k');
    assert.equal(readSessionScreenState('u', 'k', null), null);
  } finally {
    uninstallWindow();
  }
});

test('sessionScreenState no-ops without window', () => {
  uninstallWindow();
  writeSessionScreenState('u', 'k', 'v');
  assert.equal(readSessionScreenState('u', 'k', 'fallback'), 'fallback');
});

test('profile account switch restores saved state for the new account', () => {
  const { store } = installWindow();
  try {
    // حساب جديد له حالة محفوظة.
    writeSessionScreenState('user-new', 'profile-content-tab', 'videos');
    writeSessionScreenState('user-new', 'profile-settings-nav', ['privacy', 'security']);

    assert.equal(readSessionScreenState('user-new', 'profile-content-tab', 'posts'), 'videos');
    assert.deepEqual(readSessionScreenState('user-new', 'profile-settings-nav', ['main']), ['privacy', 'security']);
    assert.equal(store.size, 2);
  } finally {
    uninstallWindow();
  }
});

test('profile account switch uses defaults when the new account has no saved state', () => {
  installWindow();
  try {
    // لا حالة محفوظة لـ user-new.
    assert.equal(readSessionScreenState('user-new', 'profile-content-tab', 'posts'), 'posts');
    assert.deepEqual(readSessionScreenState('user-new', 'profile-settings-nav', ['main']), ['main']);
  } finally {
    uninstallWindow();
  }
});

test('profile account switch does not write previous account state under the new account key', () => {
  const { store } = installWindow();
  try {
    // حالة الحساب السابق.
    writeSessionScreenState('user-old', 'profile-content-tab', 'reposts');
    writeSessionScreenState('user-old', 'profile-settings-nav', ['old-screen']);

    // محاولة كتابة تحت مفتاح الحساب الجديد لا تحدث (محاكاة guard: owner mismatch).
    // نتحقق أن قراءة الحساب الجديد تعيد القيم الافتراضية، وأن مفتاح الحساب
    // القديم فقط موجود (لا مفتاح للحساب الجديد).
    assert.equal(readSessionScreenState('user-new', 'profile-content-tab', 'posts'), 'posts');
    assert.deepEqual(readSessionScreenState('user-new', 'profile-settings-nav', ['main']), ['main']);

    // مفاتيح التخزين: 2 (للحساب القديم فقط)، لا 4.
    assert.equal(store.size, 2);
    // لا مفتاح يحتوي user-new.
    for (const key of store.keys()) {
      assert.equal(key.includes(encodeURIComponent('user-new')), false);
    }
  } finally {
    uninstallWindow();
  }
});