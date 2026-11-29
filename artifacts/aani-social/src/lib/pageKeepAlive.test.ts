import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  registerKeepAlivePage,
  unregisterKeepAlivePage,
  getKeepAlivePageState,
  clearKeepAliveState,
  getActiveKeepAlivePageCount,
} from '@/lib/pageKeepAlive';

describe('pageKeepAlive', () => {
  beforeEach(() => {
    clearKeepAliveState();
  });

  it('يُسجّل صفحة جديدة بحالة افتراضية مخفية', () => {
    registerKeepAlivePage('feed');
    assert.strictEqual(getKeepAlivePageState('feed'), 'hidden');
    assert.strictEqual(getActiveKeepAlivePageCount(), 0);
  });

  it('لا تُعيد تسجيل صفحة مسجلة مسبقاً (تُحافظ على حالتها)', () => {
    registerKeepAlivePage('feed');
    registerKeepAlivePage('feed');
    assert.strictEqual(getKeepAlivePageState('feed'), 'hidden');
    assert.strictEqual(getActiveKeepAlivePageCount(), 0);
  });

  it('يُرجّع "مخفي" لصفحة غير مسجلة', () => {
    assert.strictEqual(getKeepAlivePageState('unknown'), 'hidden');
    assert.strictEqual(getActiveKeepAlivePageCount(), 0);
  });

  it('يُمسح كل الحالات عند تسجيل الخروج / تبديل الحساب', () => {
    registerKeepAlivePage('feed');
    registerKeepAlivePage('reels');
    registerKeepAlivePage('search');
    clearKeepAliveState();
    assert.strictEqual(getKeepAlivePageState('feed'), 'hidden');
    assert.strictEqual(getKeepAlivePageState('reels'), 'hidden');
    assert.strictEqual(getKeepAlivePageState('search'), 'hidden');
  });

  it('يُزيل صفحة معينة من السجل فقط', () => {
    registerKeepAlivePage('feed');
    registerKeepAlivePage('reels');
    unregisterKeepAlivePage('feed');
    assert.strictEqual(getKeepAlivePageState('feed'), 'hidden');
    assert.strictEqual(getKeepAlivePageState('reels'), 'hidden');
  });
});
