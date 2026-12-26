import assert from 'node:assert/strict';
import test from 'node:test';

import { readSessionScreenState, writeSessionScreenState } from './sessionScreenState';
import { resolveThreadScrollRestore } from './messagesThreadScroll';

function installWindow() {
  const store = new Map<string, string>();
  const sessionStorage = {
    getItem(key: string): string | null { return store.get(key) ?? null; },
    setItem(key: string, value: string): void { store.set(key, value); },
    removeItem(key: string): void { store.delete(key); },
  };
  (globalThis as { window?: unknown }).window = { sessionStorage } as unknown;
  return { store, sessionStorage };
}

function uninstallWindow() {
  delete (globalThis as { window?: unknown }).window;
}

test('restore conversation at scrollTop = 0 (saved zero is restored, not treated as new)', () => {
  const { store } = installWindow();
  try {
    const userId = 'user-a';
    const conversationId = 'conv-1';
    const key = `thread-scroll:${conversationId}`;
    // حفظ موضع 0 صراحةً.
    writeSessionScreenState(userId, key, 0);
    const saved = readSessionScreenState<number | null>(userId, key, null);
    assert.equal(saved, 0);
    const decision = resolveThreadScrollRestore(saved);
    assert.deepEqual(decision, { kind: 'restore', scrollTop: 0 });
    // تأكيد عدم إسقاط القيمة 0 (لا saved > 0).
    assert.equal(store.size, 1);
  } finally {
    uninstallWindow();
  }
});

test('restore conversation at a mid position', () => {
  installWindow();
  try {
    const userId = 'user-a';
    const conversationId = 'conv-2';
    const key = `thread-scroll:${conversationId}`;
    writeSessionScreenState(userId, key, 320);
    const saved = readSessionScreenState<number | null>(userId, key, null);
    assert.equal(saved, 320);
    const decision = resolveThreadScrollRestore(saved);
    assert.deepEqual(decision, { kind: 'restore', scrollTop: 320 });
  } finally {
    uninstallWindow();
  }
});

test('open a new conversation scrolls to the bottom when no saved position exists', () => {
  installWindow();
  try {
    const userId = 'user-a';
    const conversationId = 'conv-new';
    const key = `thread-scroll:${conversationId}`;
    const saved = readSessionScreenState<number | null>(userId, key, null);
    assert.equal(saved, null);
    const decision = resolveThreadScrollRestore(saved);
    assert.deepEqual(decision, { kind: 'bottom' });
  } finally {
    uninstallWindow();
  }
});