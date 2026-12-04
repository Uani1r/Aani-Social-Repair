/**
 * مراجعة الرسائل بنطاق البلاغ — اختبارات الواجهة (خدمات RPC).
 *
 * يثبت: الفتح يرسل البلاغ والسبب والمدة فقط، ولا يقبل طعناً ولا معرّفات طرفين
 * من العميل؛ الرفض يعيد نصّ الخادم ولا محتوى؛ الجلب والإغلاق يمرّان بالخادم؛
 * القائمة تقرأ بلاغات الرسائل فقط؛ ولا تخزين محلي لنص الرسائل.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { SupabaseClient } from '@supabase/supabase-js';
import { setAdminPanelSupabaseClient } from '../services/client';
import {
  CONSOLE_MESSAGE_REVIEW_ATTEMPT_RPC,
  CONSOLE_MESSAGE_REVIEW_CLOSE_RPC,
  CONSOLE_MESSAGE_REVIEW_OPEN_RPC,
  CONSOLE_REVIEW_QUEUE_RPC,
  consoleCloseMessageReview,
  consoleFetchMessageReview,
  consoleOpenMessageReview,
  consoleReviewQueue,
} from '../services/console';

type RpcImpl = (name: string, params: unknown) => Promise<{ data: unknown; error: unknown | null }>;

function makeClient(impl: RpcImpl): SupabaseClient {
  return { rpc: impl } as unknown as SupabaseClient;
}

const here = dirname(fileURLToPath(import.meta.url));

const granted = {
  ok: true,
  result: 'granted',
  grant_id: 'd0000000-0000-4000-8000-000000000001',
  report_id: '93000000-0000-4000-8000-000000000001',
  message_id: 'b0000000-0000-4000-8000-000000000015',
  reporter_id: 'a0000000-0000-4000-8000-000000000005',
  reported_user_id: 'a0000000-0000-4000-8000-000000000004',
  expires_at: '2027-12-27T12:00:00.000Z',
  reason: 'مراجعة بلاغ رسالة',
  context: {
    message_id: 'b0000000-0000-4000-8000-000000000015',
    user_a: 'a0000000-0000-4000-8000-000000000005',
    user_b: 'a0000000-0000-4000-8000-000000000004',
    count: 1,
    messages: [
      {
        id: 'b0000000-0000-4000-8000-000000000015',
        sender_id: 'a0000000-0000-4000-8000-000000000004',
        recipient_id: 'a0000000-0000-4000-8000-000000000005',
        content: 'رسالة مبلّغ عنها',
        created_at: '2027-12-27T10:00:00.000Z',
        reported: true,
      },
    ],
  },
};

test('فتح المراجعة يرسل البلاغ والسبب فقط ويقبل سياقاً محدوداً من الخادم', async () => {
  const calls: Array<{ name: string; params: unknown }> = [];
  setAdminPanelSupabaseClient(
    makeClient(async (name, params) => {
      calls.push({ name, params });
      return { data: granted, error: null };
    }),
  );

  const result = await consoleOpenMessageReview(
    '93000000-0000-4000-8000-000000000001',
    '  مراجعة بلاغ رسالة  ',
    2,
  );

  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, CONSOLE_MESSAGE_REVIEW_OPEN_RPC);
  assert.deepEqual(calls[0].params, {
    p_report_id: '93000000-0000-4000-8000-000000000001',
    p_reason: '  مراجعة بلاغ رسالة  ',
    p_duration_hours: 2,
  });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.data.grant_id, granted.grant_id);
    assert.equal(result.data.context.messages.length, 1);
    assert.equal(result.data.context.messages[0].reported, true);
  }
});

test('رفض الخادم يعيد سبب الخادم ولا محتوى ولا منحة', async () => {
  setAdminPanelSupabaseClient(
    makeClient(async () => ({
      data: { ok: false, result: 'denied', report_id: null, message_id: null, reason: 'بلاغ الرسالة غير موجود: لا يُفتح أي محتوى.' },
      error: null,
    })),
  );

  const result = await consoleOpenMessageReview('93000000-0000-4000-8000-00000000ffff', 'سبب');
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.error, 'بلاغ الرسالة غير موجود: لا يُفتح أي محتوى.');
    assert.equal('data' in result, false);
  }
});

test('نتيجة غير صالحة أو منحة بلا سياق تُرفض (لا محتوى جزئي)', async () => {
  setAdminPanelSupabaseClient(
    makeClient(async () => ({
      data: { ok: true, result: 'granted', grant_id: 'x', report_id: 'y', context: { messages: 'x' } },
      error: null,
    })),
  );
  const broken = await consoleOpenMessageReview('93000000-0000-4000-8000-000000000001', 'سبب');
  assert.equal(broken.ok, false);

  setAdminPanelSupabaseClient(makeClient(async () => ({ data: { ok: true }, error: null })));
  const empty = await consoleOpenMessageReview('93000000-0000-4000-8000-000000000001', 'سبب');
  assert.equal(empty.ok, false);
});

test('الجلب والإغلاق يمرّان بالخادم بالمنحة وحدها', async () => {
  const calls: Array<{ name: string; params: unknown }> = [];
  setAdminPanelSupabaseClient(
    makeClient(async (name, params) => {
      calls.push({ name, params });
      if (name === CONSOLE_MESSAGE_REVIEW_ATTEMPT_RPC) return { data: granted, error: null };
      return { data: { ok: true, grant_id: 'd0000000-0000-4000-8000-000000000001' }, error: null };
    }),
  );

  const fetched = await consoleFetchMessageReview('d0000000-0000-4000-8000-000000000001');
  assert.equal(fetched.ok, true);
  const closed = await consoleCloseMessageReview('d0000000-0000-4000-8000-000000000001');
  assert.equal(closed.ok, true);

  assert.deepEqual(
    calls.map((call) => call.name),
    [CONSOLE_MESSAGE_REVIEW_ATTEMPT_RPC, CONSOLE_MESSAGE_REVIEW_CLOSE_RPC],
  );
  assert.deepEqual(calls[0].params, { p_grant_id: 'd0000000-0000-4000-8000-000000000001' });
  assert.deepEqual(calls[1].params, { p_grant_id: 'd0000000-0000-4000-8000-000000000001' });
});

test('الجلب المغلق أو المنتهي يعيد رفض الخادم نفسه', async () => {
  setAdminPanelSupabaseClient(
    makeClient(async () => ({
      data: { ok: false, result: 'denied', reason: 'انتهت صلاحية المنحة أو أُغلقت.' },
      error: null,
    })),
  );
  const result = await consoleFetchMessageReview('d0000000-0000-4000-8000-000000000001');
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error, 'انتهت صلاحية المنحة أو أُغلقت.');
});

test('القائمة تقرأ بلاغات الرسائل فقط مع معرّف البلاغ وطرفيه', async () => {
  let params: unknown = null;
  setAdminPanelSupabaseClient(
    makeClient(async (name, sent) => {
      assert.equal(name, CONSOLE_REVIEW_QUEUE_RPC);
      params = sent;
      return {
        data: {
          enabled: true,
          total: 1,
          limit: 20,
          offset: 0,
          rows: [
            {
              id: '93000000-0000-4000-8000-000000000001',
              message_id: 'b0000000-0000-4000-8000-000000000015',
              category: 'harassment',
              details: '',
              status: 'pending',
              created_at: '2027-12-27T10:00:00.000Z',
              reporter: { id: 'a0000000-0000-4000-8000-000000000005', username: 'reporter', full_name: null, avatar_url: null },
              reported: { id: 'a0000000-0000-4000-8000-000000000004', username: 'reported', full_name: null, avatar_url: null },
            },
          ],
        },
        error: null,
      };
    }),
  );

  const result = await consoleReviewQueue('repor', 20, 0);
  assert.deepEqual(params, { p_search: 'repor', p_limit: 20, p_offset: 0 });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.data.enabled, true);
    assert.equal(result.data.rows[0].id, '93000000-0000-4000-8000-000000000001');
    assert.equal(result.data.rows[0].message_id, 'b0000000-0000-4000-8000-000000000015');
  }
});

test('لا طعن ولا معرّفات طرفين في مسار الفتح، ولا تخزين محلي لنص الرسائل', () => {
  const serviceSource = readFileSync(join(here, '../services/console.ts'), 'utf8');
  const sectionSource = readFileSync(join(here, '../components/console/MessagesReviewSection.tsx'), 'utf8');

  for (const source of [serviceSource, sectionSource]) {
    assert.equal(source.includes('localStorage'), false);
    assert.equal(source.includes('sessionStorage'), false);
    assert.equal(source.includes('indexedDB'), false);
  }

  const openCall = serviceSource.slice(serviceSource.indexOf('consoleOpenMessageReview'));
  assert.equal(openCall.includes('appeal'), false);
  assert.equal(openCall.includes('p_user_a'), false);
  assert.equal(openCall.includes('p_user_b'), false);
  assert.equal(sectionSource.includes('appeal'), false);
});


test('الجدولة كل 10 دقائق، وظيفة واحدة، والحذف يبقى بعد ساعة كاملة من الحسم', () => {
  const migration = readFileSync(
    join(
      here,
      '../../../../supabase/migrations/20271227000000_aani_admin_message_reports.sql',
    ),
    'utf8',
  );

  // كل 10 دقائق (لا كل ساعة)، وإعادة التطبيق تُزيل الوظيفة بالاسم قبل إنشائها.
  assert.equal(migration.includes("'*/10 * * * *'"), true);
  assert.equal(migration.includes("'15 * * * *'"), false);
  assert.equal(migration.includes('perform cron.unschedule(job.jobid)'), true);
  assert.equal(migration.includes("exactly one message report purge job may exist"), true);

  // شرط الساعة الكاملة داخل دالة الحذف نفسه، ولا حذف قبل الحسم.
  assert.equal(migration.includes("resolved_at <= now() - interval '1 hour'"), true);

  const purge = migration.slice(migration.indexOf('function public.aani_admin_message_report_purge'));
  assert.equal(purge.includes("status in ('resolved', 'rejected')"), true);
  assert.equal(purge.includes("message_content = '', content_purged_at = now()"), true);
  assert.equal(purge.includes('delete from public.messages'), false);
  assert.equal(purge.includes('delete from public.aani_admin_message_review_log'), false);
});

test('نصوص الخصوصية والشروط: بلاغ فقط، بلا فتح عبر الطعن، وعربية وإنجليزية', () => {
  const legal = readFileSync(join(here, '../../../pages/legal.tsx'), 'utf8');

  // لا ادعاء أن الطعن يتيح مراجعة الرسائل: لا ربط خادمي بين الطعن والبلاغ.
  assert.equal(legal.includes('أو طعن مرتبط بقرار'), false);
  assert.equal(legal.includes('an appeal is linked to a decision'), false);

  // العربية باقية، والإنجليزية مكتملة للسياسة والشروط.
  assert.equal(legal.includes('عند وصول بلاغ رسمي عن رسالة'), true);
  assert.equal(legal.includes('ولا يفتح الطعن وحده أي رسالة'), true);
  assert.equal(legal.includes('When an official report about a message is received'), true);
  assert.equal(legal.includes('an appeal on its own never opens any message'), true);
  assert.equal(legal.includes('By using Aani, you agree to respect the rights of others'), true);
  assert.equal(legal.includes('You are responsible for the content you post'), true);
  assert.equal(legal.includes('LEGAL_NOTE_EN'), true);

  // صفحة قانونية واحدة فقط، ولا صفحة مكررة.
  assert.equal((legal.match(/export function LegalPage/g) ?? []).length, 1);
  assert.equal(legal.includes('LEGAL_DOCUMENTS'), true);
});
