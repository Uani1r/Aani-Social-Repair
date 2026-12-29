import assert from 'node:assert/strict';
import test from 'node:test';

import { fetchBlockRelationship } from './blockState';

/**
 * حالة الحظر من الخادم وحدها: أي شك (فشل RPC، انقطاع الشبكة، غياب إعداد
 * Supabase، استجابة غير معروفة) يعيد 'unknown' لا 'none'، فلا تُفتح مكالمة
 * بلا تحقق. 'none' لا تعود إلا باستجابة خادم صحيحة.
 */

test('فشل RPC يعيد unknown', async () => {
  const result = await fetchBlockRelationship('user-b', {
    configured: true,
    rpc: async () => ({ data: null, error: { message: 'rpc failed' } }),
  });
  assert.equal(result, 'unknown');
});

test('انقطاع الشبكة (استثناء) يعيد unknown', async () => {
  const result = await fetchBlockRelationship('user-b', {
    configured: true,
    rpc: async () => {
      throw new Error('network down');
    },
  });
  assert.equal(result, 'unknown');
});

test('غياب إعداد Supabase يعيد unknown بلا نداء الخادم', async () => {
  let called = 0;
  const result = await fetchBlockRelationship('user-b', {
    configured: false,
    rpc: async () => {
      called += 1;
      return { data: 'none', error: null };
    },
  });
  assert.equal(result, 'unknown');
  assert.equal(called, 0);
});

test('استجابة غير معروفة تعيد unknown', async () => {
  for (const data of ['maybe', '', null, undefined, 123, {}, []]) {
    const result = await fetchBlockRelationship('user-b', {
      configured: true,
      rpc: async () => ({ data, error: null }),
    });
    assert.equal(result, 'unknown', `data=${JSON.stringify(data)} يجب أن يعيد unknown`);
  }
});

test('معرّف فارغ يعيد unknown', async () => {
  let called = 0;
  const result = await fetchBlockRelationship('', {
    configured: true,
    rpc: async () => {
      called += 1;
      return { data: 'none', error: null };
    },
  });
  assert.equal(result, 'unknown');
  assert.equal(called, 0);
});

test('استجابة none الصحيحة وحدها تعيد none', async () => {
  const result = await fetchBlockRelationship('user-b', {
    configured: true,
    rpc: async (otherUserId) => {
      assert.equal(otherUserId, 'user-b');
      return { data: 'none', error: null };
    },
  });
  assert.equal(result, 'none');
});

test('استجابتا blocked وblocked_by الصحيحتان تُحفظان', async () => {
  assert.equal(
    await fetchBlockRelationship('user-b', {
      configured: true,
      rpc: async () => ({ data: 'blocked', error: null }),
    }),
    'blocked',
  );
  assert.equal(
    await fetchBlockRelationship('user-b', {
      configured: true,
      rpc: async () => ({ data: 'blocked_by', error: null }),
    }),
    'blocked_by',
  );
});
