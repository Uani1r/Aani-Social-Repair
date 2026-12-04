/**
 * الإبلاغ عن رسالة: تحقق الهدف قبل RPC — اختبارات مسار الإبلاغ المعتمد.
 *
 * يثبت أن المعرّف لا يُرسل كما هو: يُعاد جلب الصف من messages، ويُتحقق من
 * الطرفين، ويُمرَّر معرّف القاعدة الموثوق. أي فشل يمنع RPC (بلا بلاغ)، والتكرار
 * 23505 يبقى «سبق الإبلاغ»، ورفض 403 لا يُعرض كقيد ترحيل.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  MESSAGE_REPORT_GENERIC_MESSAGE,
  MESSAGE_REPORT_MIGRATION_MESSAGE,
  MESSAGE_REPORT_OWN_MESSAGE,
  MESSAGE_REPORT_REFRESH_MESSAGE,
  messageReportErrorMessage,
  resolveMessageReportTarget,
  submitMessageReport,
} from './messagesReportTarget';

const ME = 'a0000000-0000-4000-8000-000000000001';
const OTHER = 'a0000000-0000-4000-8000-000000000002';
const MESSAGE_ID = 'b0000000-0000-4000-8000-000000000015';

interface QueryCall {
  columns: string;
  id: string;
}

interface RpcCall {
  name: string;
  params: unknown;
}

function makeClient(options: {
  row?: unknown;
  error?: unknown;
  rpcError?: unknown;
  onQuery?: (call: QueryCall) => void;
  onRpc?: (call: RpcCall) => void;
}): SupabaseClient {
  return {
    from: (table: string) => {
      assert.equal(table, 'messages');
      return {
        select: (columns: string) => ({
          eq: (column: string, id: string) => {
            assert.equal(column, 'id');
            options.onQuery?.({ columns, id });
            return {
              maybeSingle: async () => ({ data: options.row ?? null, error: options.error ?? null }),
            };
          },
        }),
      };
    },
    rpc: async (name: string, params: unknown) => {
      options.onRpc?.({ name, params });
      return { data: null, error: options.rpcError ?? null };
    },
  } as unknown as SupabaseClient;
}

const incomingRow = { id: MESSAGE_ID, sender_id: OTHER, recipient_id: ME };

test('معرّف غير صالح: رفض محلي بلا استعلام وبلا RPC', async () => {
  let queried = false;
  let rpcCalled = false;
  const client = makeClient({ onQuery: () => { queried = true; }, onRpc: () => { rpcCalled = true; } });

  const result = await resolveMessageReportTarget(client, 'not-a-uuid', ME);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.reason, 'invalid-id');
    assert.equal(result.message, MESSAGE_REPORT_REFRESH_MESSAGE);
  }

  const outcome = await submitMessageReport(client, { messageId: 'not-a-uuid', currentUserId: ME, details: 'سبب' });
  assert.equal(outcome.status, 'rejected');
  if (outcome.status === 'rejected') assert.equal(outcome.reason, 'invalid-id');
  assert.equal(queried, false);
  assert.equal(rpcCalled, false);
});

test('رسالة مفقودة: لا RPC، ورسالة عربية تطلب تحديث المحادثة', async () => {
  const rpcCalls: RpcCall[] = [];
  const client = makeClient({ row: null, onRpc: call => rpcCalls.push(call) });

  const outcome = await submitMessageReport(client, { messageId: MESSAGE_ID, currentUserId: ME, details: 'سبب' });
  assert.equal(outcome.status, 'rejected');
  if (outcome.status === 'rejected') {
    assert.equal(outcome.reason, 'missing');
    assert.equal(outcome.message, MESSAGE_REPORT_REFRESH_MESSAGE);
  }
  assert.equal(rpcCalls.length, 0);
});

test('صف غير صالح من الخادم: لا يُعتبر رسالة ولا يُستدعى RPC', async () => {
  let rpcCalled = false;
  const client = makeClient({
    row: { id: MESSAGE_ID, sender_id: OTHER },
    onRpc: () => { rpcCalled = true; },
  });

  const result = await resolveMessageReportTarget(client, MESSAGE_ID, ME);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.reason, 'missing');
  assert.equal(rpcCalled, false);
});

test('رسالة المستخدم نفسه: لا RPC، ورسالة عربية واضحة', async () => {
  const rpcCalls: RpcCall[] = [];
  const client = makeClient({
    row: { id: MESSAGE_ID, sender_id: ME, recipient_id: OTHER },
    onRpc: call => rpcCalls.push(call),
  });

  const outcome = await submitMessageReport(client, { messageId: MESSAGE_ID, currentUserId: ME, details: 'سبب' });
  assert.equal(outcome.status, 'rejected');
  if (outcome.status === 'rejected') {
    assert.equal(outcome.reason, 'own');
    assert.equal(outcome.message, MESSAGE_REPORT_OWN_MESSAGE);
  }
  assert.equal(rpcCalls.length, 0);
});

test('رسالة ليست واردة للمستخدم الحالي: لا RPC', async () => {
  const client = makeClient({
    row: { id: MESSAGE_ID, sender_id: OTHER, recipient_id: OTHER },
  });

  const result = await resolveMessageReportTarget(client, MESSAGE_ID, ME);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.reason, 'not-recipient');
    assert.equal(result.message, MESSAGE_REPORT_REFRESH_MESSAGE);
  }
});

test('فشل الاستعلام: رفض منظّم بلا تسريب خطأ القاعدة وبلا RPC', async () => {
  let rpcCalled = false;
  const client = makeClient({
    error: { code: '42501', message: 'permission denied' },
    onRpc: () => { rpcCalled = true; },
  });

  const result = await resolveMessageReportTarget(client, MESSAGE_ID, ME);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.reason, 'unavailable');
  assert.equal(rpcCalled, false);
});

test('رسالة واردة صحيحة: RPC بالمعرّف الذي أعادته القاعدة ومرة واحدة فقط', async () => {
  const queryCalls: QueryCall[] = [];
  const rpcCalls: RpcCall[] = [];
  const client = makeClient({
    row: incomingRow,
    onQuery: call => queryCalls.push(call),
    onRpc: call => rpcCalls.push(call),
  });

  const outcome = await submitMessageReport(client, { messageId: MESSAGE_ID, currentUserId: ME, details: 'إساءة' });
  assert.equal(outcome.status, 'sent');
  assert.equal(queryCalls.length, 1);
  assert.equal(queryCalls[0].id, MESSAGE_ID);
  assert.equal(queryCalls[0].columns.includes('sender_id'), true);
  assert.equal(queryCalls[0].columns.includes('recipient_id'), true);
  assert.equal(rpcCalls.length, 1);
  assert.equal(rpcCalls[0].name, 'aani_report_message');
  assert.deepEqual(rpcCalls[0].params, { p_message_id: MESSAGE_ID, p_details: 'إساءة' });
});

test('المعرّف يُمرَّر من الصف الذي أعادته القاعدة لا من العميل', async () => {
  const dbId = 'b0000000-0000-4000-8000-000000000016';
  const rpcCalls: RpcCall[] = [];
  const client = makeClient({
    row: { id: dbId, sender_id: OTHER, recipient_id: ME },
    onRpc: call => rpcCalls.push(call),
  });

  const outcome = await submitMessageReport(client, { messageId: MESSAGE_ID, currentUserId: ME, details: 'سبب' });
  assert.equal(outcome.status, 'sent');
  assert.equal(rpcCalls.length, 1);
  assert.deepEqual(rpcCalls[0].params, { p_message_id: dbId, p_details: 'سبب' });
});

test('بلاغ مكرر 23505: «سبق الإبلاغ» بلا بلاغ ثانٍ', async () => {
  const rpcCalls: RpcCall[] = [];
  const client = makeClient({
    row: incomingRow,
    rpcError: { code: '23505', message: 'This message has already been reported' },
    onRpc: call => rpcCalls.push(call),
  });

  const outcome = await submitMessageReport(client, { messageId: MESSAGE_ID, currentUserId: ME, details: 'سبب' });
  assert.equal(outcome.status, 'duplicate');
  assert.equal(rpcCalls.length, 1);
});

test('رفض 403 لا يُعرض كقيد ترحيل، وغياب الدالة وحده يذكر الترحيل', () => {
  assert.equal(
    messageReportErrorMessage({ code: '42501', message: 'Message is unavailable to this user' }),
    MESSAGE_REPORT_REFRESH_MESSAGE,
  );
  assert.equal(
    messageReportErrorMessage({ code: '403', message: 'Message is unavailable to this user' }),
    MESSAGE_REPORT_REFRESH_MESSAGE,
  );
  assert.equal(
    messageReportErrorMessage({ code: 'PGRST202', message: 'Could not find the function public.aani_report_message' }),
    MESSAGE_REPORT_MIGRATION_MESSAGE,
  );
  assert.equal(
    messageReportErrorMessage({ code: '42883', message: 'function public.aani_report_message(uuid, text) does not exist' }),
    MESSAGE_REPORT_MIGRATION_MESSAGE,
  );
  assert.equal(messageReportErrorMessage({ code: '08006', message: 'network error' }), MESSAGE_REPORT_GENERIC_MESSAGE);
  assert.equal(messageReportErrorMessage(null), MESSAGE_REPORT_GENERIC_MESSAGE);
});

test('خطأ RPC غير التكرار: لا يُدّعى نجاح، ويُعرض نصّ الرفض', async () => {
  const client = makeClient({
    row: incomingRow,
    rpcError: { code: '42501', message: 'Message is unavailable to this user' },
  });

  const outcome = await submitMessageReport(client, { messageId: MESSAGE_ID, currentUserId: ME, details: 'سبب' });
  assert.equal(outcome.status, 'error');
  if (outcome.status === 'error') assert.equal(outcome.message, MESSAGE_REPORT_REFRESH_MESSAGE);
});
