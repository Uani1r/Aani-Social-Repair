import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  registerKeepAlivePage,
  unregisterKeepAlivePage,
  getKeepAlivePageState,
  clearKeepAliveState,
  getActiveKeepAlivePageCount,
  isKeepAlivePageRegistered,
  keepAliveParamsSignature,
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

describe('pageKeepAlive: عدّاد التسجيل', () => {
  beforeEach(() => {
    clearKeepAliveState();
  });

  it('تسجيلان لصفحة واحدة وإلغاء واحد يُبقيها مسجّلة', () => {
    registerKeepAlivePage('feed');
    registerKeepAlivePage('feed');
    unregisterKeepAlivePage('feed');
    assert.strictEqual(isKeepAlivePageRegistered('feed'), true);
  });

  it('إلغاء التسجيل الأخير يُزيل الصفحة وحدها', () => {
    registerKeepAlivePage('feed');
    registerKeepAlivePage('search');
    unregisterKeepAlivePage('feed');
    unregisterKeepAlivePage('feed');
    assert.strictEqual(isKeepAlivePageRegistered('feed'), false);
    assert.strictEqual(isKeepAlivePageRegistered('search'), true);
  });

  it('إلغاء تسجيل صفحة غير مسجّلة لا يمسّ غيرها', () => {
    registerKeepAlivePage('reels');
    unregisterKeepAlivePage('unknown');
    assert.strictEqual(isKeepAlivePageRegistered('reels'), true);
    assert.strictEqual(isKeepAlivePageRegistered('unknown'), false);
  });

  it('clearKeepAliveState يُصفّر العدّاد أيضاً', () => {
    registerKeepAlivePage('feed');
    registerKeepAlivePage('feed');
    clearKeepAliveState();
    assert.strictEqual(isKeepAlivePageRegistered('feed'), false);
    assert.strictEqual(getKeepAlivePageState('feed'), 'hidden');
  });
});

describe('keepAliveParamsSignature: مقارنة القيم لا المرجع', () => {
  it('تُساوي البصمة نفسها ولو تغيّر ترتيب المفاتيح', () => {
    assert.strictEqual(
      keepAliveParamsSignature({ userId: 'A', tab: 'posts' }),
      keepAliveParamsSignature({ tab: 'posts', userId: 'A' }),
    );
  });

  it('تتغيّر البصمة عند تغيّر القيمة', () => {
    assert.notStrictEqual(
      keepAliveParamsSignature({ userId: 'A' }),
      keepAliveParamsSignature({ userId: 'B' }),
    );
  });

  it('غياب المعاملات يعني بصمة فارغة', () => {
    assert.strictEqual(keepAliveParamsSignature(undefined), '');
    assert.strictEqual(keepAliveParamsSignature(null), '');
    assert.strictEqual(keepAliveParamsSignature({}), '');
  });
});
