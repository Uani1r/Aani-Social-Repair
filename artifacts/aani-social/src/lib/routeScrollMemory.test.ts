import assert from 'node:assert/strict';
import test from 'node:test';

import {
  clearRouteScrollMemory,
  flushRouteScrollMemory,
  hasVisitedRoute,
  markRouteVisited,
  readRouteScrollPosition,
  saveRouteScrollPosition,
  setRouteScrollMemoryOwner,
} from './routeScrollMemory';

function installWindow() {
  const store = new Map<string, string>();
  const sessionStorage = {
    getItem(key: string): string | null { return store.get(key) ?? null; },
    setItem(key: string, value: string): void { store.set(key, value); },
    removeItem(key: string): void { store.delete(key); },
  };
  const history = {
    state: null as Record<string, unknown> | null,
    replaceState(next: Record<string, unknown> | null): void {
      history.state = next;
    },
  };
  const fakeWindow = {
    sessionStorage,
    history,
    setTimeout: () => 1,
    clearTimeout: () => undefined,
  };
  (globalThis as { window?: unknown }).window = fakeWindow;
  return { store, history };
}

function uninstallWindow() {
  delete (globalThis as { window?: unknown }).window;
}

test('route scroll memory clears the previous account when the owner changes', () => {
  const { store, history } = installWindow();
  try {
    setRouteScrollMemoryOwner('user-a');
    saveRouteScrollPosition('/profile', 240);
    flushRouteScrollMemory();
    markRouteVisited('/profile');
    assert.equal(readRouteScrollPosition('/profile'), 240);
    assert.equal(hasVisitedRoute('/profile'), true);
    history.state = { unrelated: 'keep', aaniRouteMemory: { '/profile': true } };

    // تبديل الحساب: لا يُستعاد موضع حساب سابق ولا تبقى زيارته.
    setRouteScrollMemoryOwner('user-b');
    assert.equal(readRouteScrollPosition('/profile'), 0);
    assert.equal(hasVisitedRoute('/profile'), false);
    assert.equal(history.state?.unrelated, 'keep');
    assert.equal('aaniRouteMemory' in (history.state ?? {}), false);

    // الحساب نفسه يحتفظ بما حُفظ له.
    setRouteScrollMemoryOwner('user-b');
    saveRouteScrollPosition('/profile', 120);
    flushRouteScrollMemory();
    setRouteScrollMemoryOwner('user-b');
    assert.equal(readRouteScrollPosition('/profile'), 120);
    assert.ok(store.size > 0);
  } finally {
    uninstallWindow();
  }
});

test('route scroll memory keeps unrelated history.state fields', () => {
  const { history } = installWindow();
  try {
    clearRouteScrollMemory();
    history.state = { otherAppState: { tab: 2 } };
    markRouteVisited('/feed');
    assert.deepEqual(history.state?.otherAppState, { tab: 2 });
    assert.equal((history.state?.aaniRouteMemory as Record<string, boolean>)['/feed'], true);

    clearRouteScrollMemory();
    assert.deepEqual(history.state?.otherAppState, { tab: 2 });
    assert.equal('aaniRouteMemory' in (history.state ?? {}), false);
  } finally {
    uninstallWindow();
  }
});
