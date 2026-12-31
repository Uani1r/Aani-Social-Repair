import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { supabase } from '@/lib/supabase';
import {
  PUSH_MESSAGES,
  readSessionUserId,
  registerPushNotifications,
} from '@/lib/pushNotifications';

/**
 * فحص هوية تسجيل الجهاز يقرأ الجلسة المحلية من getSession() بدل طلب
 * getUser() عبر Auth API. الاختبار يثبت القراءة المحلية، وعدم استدعاء
 * getUser()، ورفض عدم وجود جلسة أو اختلاف الهوية، واستمرار المسار عند التطابق.
 */

async function withSessionStub(
  getSession: () => Promise<unknown>,
  run: (calls: { getSession: number; getUser: number }) => Promise<void>,
): Promise<void> {
  const auth = supabase.auth as unknown as Record<string, unknown>;
  const originalGetSession = auth.getSession;
  const originalGetUser = auth.getUser;
  const calls = { getSession: 0, getUser: 0 };
  auth.getSession = async () => {
    calls.getSession += 1;
    return getSession();
  };
  auth.getUser = async () => {
    calls.getUser += 1;
    throw new Error('getUser must not be called on the push session identity path');
  };
  try {
    await run(calls);
  } finally {
    auth.getSession = originalGetSession;
    auth.getUser = originalGetUser;
  }
}

test('هوية الجلسة تُقرأ من getSession() ولا يُستدعى getUser()', async () => {
  await withSessionStub(
    async () => ({ data: { session: { user: { id: 'user-1' } } }, error: null }),
    async calls => {
      assert.equal(await readSessionUserId(), 'user-1');
      assert.equal(calls.getSession, 1);
      assert.equal(calls.getUser, 0, 'getUser() طُلب رغم أن القراءة محلية');
    },
  );
});

test('بلا جلسة أو مع خطأ: readSessionUserId تُعيد null بلا getUser()', async () => {
  await withSessionStub(
    async () => ({ data: { session: null }, error: null }),
    async calls => {
      assert.equal(await readSessionUserId(), null);
      assert.equal(calls.getUser, 0);
    },
  );
  await withSessionStub(
    async () => ({ data: { session: null }, error: new Error('session failed') }),
    async calls => {
      assert.equal(await readSessionUserId(), null);
      assert.equal(calls.getUser, 0);
    },
  );
});

test('تسجيل Push يُرفض بلا جلسة وباختلاف userId ويستمر عند التطابق', async () => {
  await withSessionStub(
    async () => ({ data: { session: null }, error: null }),
    async calls => {
      const result = await registerPushNotifications('user-1', false);
      assert.equal(result.ok, false);
      assert.match(result.message, /تعذر التحقق من الحساب النشط/);
      assert.equal(calls.getUser, 0);
    },
  );

  await withSessionStub(
    async () => ({ data: { session: { user: { id: 'user-other' } } }, error: null }),
    async calls => {
      const result = await registerPushNotifications('user-1', false);
      assert.equal(result.ok, false);
      assert.match(result.message, /الحساب النشط لا يطابق/);
      assert.equal(calls.getUser, 0);
    },
  );

  await withSessionStub(
    async () => ({ data: { session: { user: { id: 'user-1' } } }, error: null }),
    async calls => {
      const result = await registerPushNotifications('user-1', false);
      // في بيئة Node لا سياق آمن: المسار تجاوز فحص الهوية ووصل إلى فحص البيئة.
      assert.equal(result.message, PUSH_MESSAGES.insecure);
      assert.equal(calls.getSession, 1);
      assert.equal(calls.getUser, 0);
    },
  );
});

test('الدالة readSessionUserId تستعمل getSession() وحدها وتُبقي فحص التطابق', () => {
  const source = readFileSync(new URL('./pushNotifications.ts', import.meta.url), 'utf8');
  const start = source.indexOf('export async function readSessionUserId');
  assert.ok(start > -1);
  const end = source.indexOf('\n}', start);
  const body = source.slice(start, end);
  assert.match(body, /supabase\.auth\.getSession\(\)/);
  assert.doesNotMatch(body, /getUser\(/);
  assert.match(source, /if \(sessionUserId !== userId\) return \{ ok: false, message: 'الحساب النشط لا يطابق هذا الجهاز/);
});
