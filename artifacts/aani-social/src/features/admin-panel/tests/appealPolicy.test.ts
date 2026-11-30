import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  APPEAL_ATTACHMENT_BUCKET,
  APPEAL_ATTACHMENT_EXTENSIONS,
  APPEAL_MAX_ATTACHMENT_BYTES,
  APPEAL_MESSAGES,
  appealReasonLength,
  buildAppealAttachmentPath,
  describeAppealResult,
  isOpenAppealStatus,
  validateAppealAttachment,
  validateAppealReason,
} from '../services/appealPolicy';

const USER_A = 'a0000000-0000-0000-0000-000000000004';
const USER_B = 'a0000000-0000-0000-0000-000000000001';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const screen = read('../components/SuspensionScreen.tsx');
const app = read('../../../App.tsx');
const hook = read('../hooks/useMySuspension.ts');
const rpc = read('../services/rpc.ts');
const attachments = read('../services/appealAttachments.ts');
const appeals = read('../components/console/AppealsSection.tsx');
const migration = read(
  '../../../../supabase/migrations/20271206000000_aani_admin_suspension_appeals_complete.sql',
);

// ——— نص الطعن ———
test('نص الطعن: 5 أحرف على الأقل بعد إزالة المسافات', () => {
  assert.equal(appealReasonLength(' أ ب '), 2);
  assert.equal(validateAppealReason('').ok, false);
  assert.equal(validateAppealReason('     ').ok, false);
  assert.equal(validateAppealReason('أ ب ج').ok, false);
  assert.equal(validateAppealReason('abcde').ok, true);
  assert.equal(validateAppealReason('  أ ب ج د ه  ').ok, true);
});

// ——— المرفق ———
test('المرفق: PNG/JPG/WEBP فقط وحتى 10 ميجابايت', () => {
  assert.deepEqual([...APPEAL_ATTACHMENT_EXTENSIONS], ['png', 'jpg', 'jpeg', 'webp']);

  assert.equal(validateAppealAttachment(null).ok, false);
  assert.equal(
    validateAppealAttachment({ name: 'a.svg', type: 'image/svg+xml', size: 1024 }).ok,
    false,
  );
  assert.equal(
    validateAppealAttachment({ name: 'a.gif', type: 'image/gif', size: 1024 }).ok,
    false,
  );
  assert.equal(validateAppealAttachment({ name: 'a.png', type: 'image/png', size: 0 }).ok, false);
  assert.equal(
    validateAppealAttachment({ name: 'a.png', type: 'image/png', size: APPEAL_MAX_ATTACHMENT_BYTES + 1 }).ok,
    false,
  );
  assert.equal(
    validateAppealAttachment({ name: 'a.png', type: 'image/png', size: APPEAL_MAX_ATTACHMENT_BYTES }).ok,
    true,
  );
  assert.equal(
    validateAppealAttachment({ name: 'a.webp', type: 'image/webp', size: 2048 }).ok,
    true,
  );
});

test('مسار المرفق يبدأ بمعرّف صاحبه وحده ويطابق قيد الخادم', () => {
  const path = buildAppealAttachmentPath(USER_A, 'png', 'd1f0c2b0-0000-4000-8000-000000000001');
  assert.equal(path, `${USER_A}/d1f0c2b0-0000-4000-8000-000000000001.png`);
  assert.match(path, new RegExp(`^${USER_A}/[A-Za-z0-9._-]{1,120}$`));
  assert.doesNotMatch(path, new RegExp(`^${USER_B}/`));
  assert.equal(APPEAL_ATTACHMENT_BUCKET, 'appeal-attachments');
});

// ——— نتيجة المراجعة ———
test('نتيجة المراجعة: قبول يعيد التفعيل، ورفض يعرض سبب القرار ويُبقي التعطيل', () => {
  const accepted = describeAppealResult('accepted', null);
  assert.equal(accepted.restoresAccount, true);
  assert.match(accepted.title, /قبول/);

  const rejected = describeAppealResult('rejected', 'مخالفة سياسة النشر');
  assert.equal(rejected.restoresAccount, false);
  assert.equal(rejected.message, 'مخالفة سياسة النشر');

  const rejectedWithoutNote = describeAppealResult('rejected', null);
  assert.equal(rejectedWithoutNote.restoresAccount, false);
  assert.notEqual(rejectedWithoutNote.message, 'مخالفة سياسة النشر');

  assert.equal(describeAppealResult('under_review', null).restoresAccount, false);
  assert.equal(isOpenAppealStatus('new'), true);
  assert.equal(isOpenAppealStatus('under_review'), true);
  assert.equal(isOpenAppealStatus('accepted'), false);
  assert.equal(isOpenAppealStatus('rejected'), false);
});

// ——— الشاشة: رفع فعلي وطلب خادمي، بلا مؤقت ولا حالة محلية ———
test('شاشة التعطيل: ترفع المرفق وتقدّم الطعن عبر الخادم بلا setTimeout', () => {
  assert.match(screen, /uploadAppealAttachment\(userId, file\)/);
  assert.match(screen, /submitAppeal\(\{ reason: reason\.trim\(\), attachmentPath: upload\.path \}\)/);
  assert.match(screen, /validateAppealReason/);
  assert.match(screen, /validateAppealAttachment/);
  // لا مؤقت يُحاكي الإرسال، ولا حالة محلية مرجعية بدل قراءة الخادم.
  assert.doesNotMatch(screen, /setTimeout\(/);
  assert.doesNotMatch(screen, /appealSubmitted\s*[=:]/);
  // منع الإرسال المكرر عبر قفل مرجعي لا عبر حالة الواجهة وحدها.
  assert.match(screen, /if \(inFlight\.current\) return/);
  // ثلاث صفحات بانتقال واحد، والنتيجة تُقرأ من الخادم.
  assert.match(screen, /page === 'pending'/);
  assert.match(screen, /page === 'result'/);
  assert.match(screen, /describeAppealResult\(appeal\?\.status/);
});

test('جلسة التطبيق تُعيد التحقق دورياً وعند العودة للمقدمة والاتصال', () => {
  assert.match(hook, /window\.setInterval\(trigger, SUSPENSION_REFRESH_MS\)/);
  assert.match(hook, /addEventListener\('focus'/);
  assert.match(hook, /addEventListener\('online'/);
  assert.match(hook, /addEventListener\('visibilitychange'/);
  assert.match(hook, /addEventListener\('pageshow'/);
  // التحقق الصامت لا يُعيد شاشة الانتظار كل 20 ثانية.
  assert.match(hook, /const request = \{ userId, generation: generationRef\.current \}/);
  assert.match(hook, /refresh,/);
});

test('App يمرّر ملف الجلسة والتحديث لشاشة التعطيل', () => {
  assert.match(app, /profile=\{profile\}/);
  assert.match(app, /onRefresh=\{\(\) => void mySuspension\.refetch\(\)\}/);
});

// ——— الخدمات والتخزين ———
test('الرفع إلى bucket خاص ورابط موقّع قصير الصلاحية', () => {
  assert.match(attachments, /from\(APPEAL_ATTACHMENT_BUCKET\)/);
  assert.match(attachments, /upsert: false/);
  assert.match(attachments, /createSignedUrl\(path, APPEAL_SIGNED_URL_SECONDS\)/);
  // لا مفتاح خدمة في الواجهة.
  assert.doesNotMatch(attachments, /service_role|SERVICE_ROLE/);
});

test('العميل لا يحدّد الطعن ولا نتيجته: النص والمرفق فقط', () => {
  // تُقرأ دالة تقديم الطعن وحدها: p_suspension_id يبقى في إعادة التفعيل الإدارية.
  const start = rpc.indexOf('export function submitAppeal');
  const bodyEnd = start >= 0 ? rpc.indexOf('\n}\n', rpc.indexOf('p_attachment_path', start)) : -1;
  const submit = start >= 0 && bodyEnd > start ? rpc.slice(start, bodyEnd + 3) : '';
  assert.ok(submit.length > 0, 'submitAppeal must exist in the RPC layer');
  assert.match(submit, /p_reason: params\.reason/);
  assert.match(submit, /p_attachment_path: params\.attachmentPath/);
  assert.doesNotMatch(submit, /p_suspension_id|p_user_id/);

  assert.match(rpc, /canAppeal: data\.canAppeal === true/);
  assert.match(rpc, /ADMIN_APPEAL_ATTACHMENTS_RPC = 'aani_admin_appeal_attachments'/);
});

test('لوحة الإدارة: سبب القرار إلزامي للرفض والمرفق يُعرض برابط موقّع', () => {
  assert.match(appeals, /decisionNote\.trim\(\)\.length === 0/);
  assert.match(appeals, /fetchAppealAttachments/);
  assert.match(appeals, /openAttachment\(attachment\.path\)/);
  assert.match(appeals, /appealAttachmentSignedUrl\(path\)/);
  assert.match(appeals, /window\.open\(result\.url/);
});

// ——— الترحيل: bucket خاص، سياسات، قفل، واجهة جديدة، ولا مساس بـRBAC ———
test('الترحيل: bucket خاص وسياسات مرفقات الطعون', () => {
  assert.match(migration, /insert into storage\.buckets/);
  assert.match(migration, /on conflict \(id\) do update/);
  assert.match(migration, /public = false/);
  assert.match(migration, /create policy aani_appeal_attachment_insert/);
  assert.match(migration, /create policy aani_appeal_attachment_select_own/);
  assert.match(migration, /create policy aani_appeal_attachment_select_admin/);
  assert.match(migration, /aani_admin_has_permission\('admin\.users\.suspend'\)/);
});

test('الترحيل: قفل الصفوف ومنع الطعن المكرر والواجهة القديمة', () => {
  assert.match(migration, /create unique index if not exists aani_admin_appeals_one_open_per_user/);
  assert.match(migration, /for update/);
  assert.match(migration, /drop function if exists public\.aani_admin_submit_appeal\(uuid, text, text\)/);
  assert.match(migration, /aani_admin_review_appeal\(uuid, text, text\)/);
  assert.match(migration, /'rejection reason required'/);
  assert.match(migration, /regexp_replace\(v_reason/);
  assert.doesNotMatch(migration, /admin\.roles\.delegate|financial\.balance\.read/);
});

test('الترحيل: التعطيل المنتهي لا يُعرض فعّالاً (السبب الجذري)', () => {
  assert.match(migration, /aani_admin_effective_suspension_state/);
  assert.match(migration, /'expired'/);
  assert.match(migration, /'suspended', v_suspension is not null/);
  assert.match(migration, /aani_current_account_suspended/);
  assert.match(migration, /aani_block_suspended_select/);
});
