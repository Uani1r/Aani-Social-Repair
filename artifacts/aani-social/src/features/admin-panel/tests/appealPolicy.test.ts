import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  APPEAL_ATTACHMENT_BUCKET,
  APPEAL_ATTACHMENT_EXTENSIONS,
  APPEAL_IMAGE_MAX_SIDE,
  APPEAL_MAX_ATTACHMENT_BYTES,
  appealReasonLength,
  buildAppealAttachmentPath,
  chooseAppealAttachmentFile,
  describeAppealResult,
  isOpenAppealStatus,
  validateAppealAttachment,
  validateAppealReason,
  isImageAppealAttachment,
} from '../services/appealPolicy';

const USER_A = 'a0000000-0000-0000-0000-000000000004';
const USER_B = 'a0000000-0000-0000-0000-000000000001';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const screen = read('../components/SuspensionScreen.tsx');
const css = read('../components/SuspensionScreen.css');
const identity = read('../components/suspension/SuspensionIdentity.tsx');
const statusPage = read('../components/suspension/SuspensionStatusPage.tsx');
const form = read('../components/suspension/SuspensionAppealForm.tsx');
const pendingPage = read('../components/suspension/SuspensionPendingPage.tsx');
const resultPage = read('../components/suspension/SuspensionResultPage.tsx');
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
test('المرفق: صورة أو مستند (PDF/DOC/DOCX) وحتى 10 ميجابايت', () => {
  assert.deepEqual(
    [...APPEAL_ATTACHMENT_EXTENSIONS],
    ['png', 'jpg', 'jpeg', 'webp', 'pdf', 'doc', 'docx'],
  );

  assert.equal(validateAppealAttachment(null).ok, false);
  assert.equal(
    validateAppealAttachment({ name: 'a.svg', type: 'image/svg+xml', size: 1024 }).ok,
    false,
  );
  assert.equal(
    validateAppealAttachment({ name: 'a.gif', type: 'image/gif', size: 1024 }).ok,
    false,
  );
  assert.equal(
    validateAppealAttachment({ name: 'a.txt', type: 'text/plain', size: 1024 }).ok,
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
  // مستند: PDF وDOC وDOCX مقبولة بنفس حدود الحجم.
  assert.equal(
    validateAppealAttachment({ name: 'a.pdf', type: 'application/pdf', size: 4096 }).ok,
    true,
  );
  assert.equal(
    validateAppealAttachment({ name: 'a.doc', type: 'application/msword', size: 4096 }).ok,
    true,
  );
  assert.equal(
    validateAppealAttachment({
      name: 'a.docx',
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      size: 4096,
    }).ok,
    true,
  );

  // الصورة وحدها تُعرض كصورة؛ المستند يُعرض باسمه.
  assert.equal(isImageAppealAttachment({ name: 'a.png', type: 'image/png', size: 10 }), true);
  assert.equal(isImageAppealAttachment({ name: 'a.pdf', type: 'application/pdf', size: 10 }), false);
  assert.equal(isImageAppealAttachment(null), false);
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

// ——— المرجع البصري المعتمد ———
test('الهوية البصرية من المرجع: أسود/أبيض، صورة 118px بإطار أبيض، وأزرار دائرية', () => {
  assert.match(css, /background-color: #000000/);
  assert.match(css, /width: 118px/);
  assert.match(css, /border: 3px solid #ffffff/);
  assert.match(css, /border-radius: 50px/);
  assert.match(css, /border: 1\.5px dashed rgba\(255, 255, 255, 0\.35\)/);
  assert.match(css, /@keyframes aani-susp-pulse/);
  assert.match(css, /\.aani-susp__toast/);
  assert.match(css, /max-width: 520px/);
  assert.match(css, /max-width: 560px/);
  assert.match(css, /@media \(max-width: 480px\)/);
});

test('نصوص المرجع: الحالة، طلب المراجعة، الرفع، وقيد المراجعة', () => {
  assert.match(statusPage, /تم تعليق حسابك/);
  assert.match(statusPage, /طلب مراجعة/);
  assert.match(statusPage, /تسجيل الخروج/);
  assert.match(statusPage, /شروط الاستخدام/);

  assert.match(form, /طلب مراجعة القرار/);
  assert.match(form, /اكتب تفاصيل اعتراضك هنا بوضوح/);
  assert.match(form, /أضف صورة/);
  // لا نصوص قديمة داخل منطقة الاختيار، ولا أسطر أنواع/حجم ظاهرة.
  assert.doesNotMatch(form, /اسحب الصورة/);
  assert.doesNotMatch(form, /تصفّح الملفات/);
  assert.doesNotMatch(form, /PNG أو JPG أو WEBP/);
  // الضغط قبل الفحص النهائي، والمستندات لا تُضغط (الفحص يتبع الملف الناتج).
  assert.match(form, /prepareAppealAttachment/);
  assert.match(form, /void pickFile/);
  assert.match(form, /إلغاء/);
  assert.match(form, /إرسال الطلب/);

  assert.match(pendingPage, /قيد المراجعة/);
  assert.match(pendingPage, /تم استلام طلب المراجعة/);
  assert.match(pendingPage, /لا يمكنك إرسال طلب مراجعة جديد حتى يتم البت في الطلب الحالي/);
});

test('لا بيانات تجريبية من المرجع: لا صورة pravatar ولا اسم وهمي ولا رابط خارجي', () => {
  for (const source of [screen, identity, statusPage, form, pendingPage, resultPage]) {
    assert.doesNotMatch(source, /pravatar/);
    assert.doesNotMatch(source, /أحمد محمد/);
    assert.doesNotMatch(source, /ahmed_m/);
    assert.doesNotMatch(source, /https?:\/\//);
  }
  // الصورة الحقيقية للجلسة تمر عبر useMediaUrl، والاسم من profile.
  assert.match(identity, /useMediaUrl\(profile\?\.avatar_url\)/);
  assert.match(identity, /profile\?\.full_name/);
});

test('واجهة النتيجة: القبول يعيد التطبيق والرفض يعرض السبب ويُبقي التعطيل', () => {
  assert.match(resultPage, /data-status=\{appeal\?\.status/);
  assert.match(resultPage, /review_note|result\.message/);
  assert.match(resultPage, /مرفوض/);
  assert.match(resultPage, /يستمر تعطيل حسابك/);
  assert.match(resultPage, /onRefresh/);
  assert.match(resultPage, /yُرفع بقرار مستقل|يُرفع بقرار مستقل/);
});

// ——— الشاشة: رفع فعلي وطلب خادمي، بلا مؤقت ولا حالة محلية ———
test('شاشة التعطيل: ترفع المرفق وتقدّم الطعن عبر الخادم بلا مؤقت', () => {
  assert.match(screen, /uploadAppealAttachment\(userId, file\)/);
  assert.match(screen, /submitAppeal\(\{ reason: reason\.trim\(\), attachmentPath: upload\.path \}\)/);
  assert.match(screen, /if \(inFlight\.current\) return/);
  assert.match(screen, /page === 'pending'/);
  assert.match(screen, /page === 'result'/);
  assert.match(screen, /describeAppealResult\(appeal\?\.status/);
  assert.doesNotMatch(screen, /setTimeout\(/);
  assert.doesNotMatch(screen, /appealSubmitted\s*[=:]/);

  assert.match(form, /appealReasonLength/);
  assert.match(form, /validateAppealAttachment/);
});

test('جلسة التطبيق تُعيد التحقق دورياً وعند العودة للمقدمة والاتصال', () => {
  assert.match(hook, /window\.setInterval\(trigger, SUSPENSION_REFRESH_MS\)/);
  assert.match(hook, /addEventListener\('focus'/);
  assert.match(hook, /addEventListener\('online'/);
  assert.match(hook, /addEventListener\('visibilitychange'/);
  assert.match(hook, /addEventListener\('pageshow'/);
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
  assert.doesNotMatch(attachments, /service_role|SERVICE_ROLE/);
});

test('العميل لا يحدّد الطعن ولا نتيجته: النص والمرفق فقط', () => {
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
  // المرفق كاملاً (لا مساره وحده): الصورة تُفتح داخل التطبيق والمستند بتبويب.
  assert.match(appeals, /openAttachment\(attachment\)/);
  assert.match(appeals, /appealAttachmentSignedUrl\(attachment\.path\)/);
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


// ——— تجاوز RLS عبر SECURITY DEFINER: تحقق موحّد وغلاف لكل دالة عميل ———
const definerGuard = read(
  '../../../../supabase/migrations/20271207000000_aani_suspension_definer_read_guard.sql',
);

test('غلاف التعطيل: تحقق خادمي موحّد يرفع 42501 اعتماداً على auth.uid()', () => {
  assert.match(definerGuard, /create or replace function public\.aani_assert_not_suspended\(\)/);
  assert.match(definerGuard, /raise exception 'account suspended' using errcode = '42501'/);
  assert.match(definerGuard, /public\.aani_admin_is_suspended\(auth\.uid\(\)\)/);
  // التحقق نفسه ليس قابلاً للاستدعاء من العميل.
  assert.match(
    definerGuard,
    /revoke all on function public\.aani_assert_not_suspended\(\) from public, anon, authenticated/,
  );
});

test('غلاف التعطيل: يُغلِّف كل دالة SECURITY DEFINER قابلة للاستدعاء ويحفظ توقيعها', () => {
  // إعادة تسمية النسخة الأصلية ثم إنشاء غلاف بالاسم الأصلي.
  assert.match(definerGuard, /alter function public\.%I\(%s\) rename to %I/);
  assert.match(definerGuard, /__suspended_impl/);
  assert.match(definerGuard, /perform public\.aani_assert_not_suspended\(\)/);
  // يُحصر في الدوال القابلة للاستدعاء فعلاً، ويُبقي التقلّب والصلاحيات.
  assert.match(definerGuard, /has_function_privilege\('authenticated', proc\.oid, 'EXECUTE'\)/);
  assert.match(definerGuard, /proc\.prosecdef/);
  assert.match(definerGuard, /provolatile/);
  assert.match(definerGuard, /revoke all on function public\.%I\(%s\) from public, anon/);
  assert.match(definerGuard, /grant execute on function public\.%I\(%s\) to authenticated/);
  // التراجع عن إعادة التسمية عند فشل التغليف فلا تختفي الدالة.
  assert.match(definerGuard, /rename to %I',\n\s+v_impl, fn\.type_args, fn\.proname/);
});

test('غلاف التعطيل: دوال سياسات RLS وIMMUTABLE لا تُغلَّف وتُسجَّل صراحةً', () => {
  assert.match(definerGuard, /from pg_policy policy/);
  assert.match(definerGuard, /proc\.proname <> all \(v_policy_functions\)/);
  assert.match(definerGuard, /aani_suspension_unguarded_functions/);
  assert.match(definerGuard, /'immutable'/);
  assert.match(definerGuard, /proc\.prokind = 'f'/);
  assert.match(definerGuard, /proc\.provariadic = 0/);
});

test('غلاف التعطيل: الاستثناءات الضرورية فقط (الطعن والخروج والهوية)', () => {
  for (const allowed of [
    'aani_admin_my_suspension',
    'aani_admin_submit_appeal',
    'aani_admin_appeal_attachments',
    'aani_register_device_token',
    'aani_revoke_device_token',
    'aani_current_account_role',
    'aani_public_profile',
  ]) {
    assert.ok(definerGuard.includes(`'${allowed}'`), `${allowed} must stay callable`);
  }
  // لا مساس بـRBAC ولا بالحسابات المالية أو الرسمية.
  assert.doesNotMatch(definerGuard, /admin\.roles\.delegate|financial\.balance\.read/);
  assert.doesNotMatch(definerGuard, /update public\.aani_admin_accounts/);
});


test('غلاف التعطيل: النسخة الداخلية تُسحب صلاحياتها بعد إعادة التسمية', () => {
  // إعادة التسمية تحفظ الصلاحيات، فتُسحب من PUBLIC وanon وauthenticated.
  assert.match(definerGuard, /create or replace function public\.aani_suspension_revoke_impl/);
  assert.match(
    definerGuard,
    /revoke all on function public\.%I\(%s\) from public, anon, authenticated/,
  );
  assert.match(definerGuard, /from service_role/);
  assert.match(definerGuard, /from authenticator/);
  // تُطبَّق بعد إنشاء الغلاف، وتُعاد في مسار إعادة التطبيق دفاعياً.
  assert.match(
    definerGuard,
    /perform public\.aani_suspension_revoke_impl\(v_impl, fn\.type_args\);\n      continue;/,
  );
  assert.match(
    definerGuard,
    /perform public\.aani_suspension_revoke_impl\(v_impl, fn\.type_args\);\n      execute format\('revoke all/,
  );
  // عند فشل التغليف تُعاد الصلاحية للاسم الأصلي فلا تختفي الدالة.
  assert.match(definerGuard, /grant execute on function public\.%I\(%s\) to authenticated',\n            fn\.proname, fn\.type_args/);
});

test('غلاف التعطيل: الدوال المستثناة لسياسات RLS تُسجَّل صراحةً بالسبب', () => {
  assert.match(definerGuard, /'used by RLS policy'/);
  assert.match(definerGuard, /and proc\.proname = any \(v_policy_functions\)/);
});



// ——— ترحيل تسليم الطعن (20271217000000): ما يُنشأ في الإنتاج فعلاً ———
const delivery = read(
  '../../../../supabase/migrations/20271217000000_aani_appeal_delivery_restore.sql',
);

test('تسليم الطعن: الواجهة الجديدة (text, text) والتوقيع القديم يُسحب من العملاء', () => {
  assert.match(delivery, /create function public\.aani_admin_submit_appeal\(\s*p_reason text,\s*p_attachment_path text\s*\)/);
  assert.match(delivery, /revoke all on function public\.aani_admin_submit_appeal\(text, text\) from public, anon/);
  assert.match(delivery, /grant execute on function public\.aani_admin_submit_appeal\(text, text\) to authenticated/);
  assert.match(delivery, /revoke execute on function public\.aani_admin_submit_appeal\(uuid, text, text\) from public, anon, authenticated/);
  // التعطيل من الهوية والقفل ومنع التكرار والمسار وبيانات التخزين.
  assert.match(delivery, /v_uid uuid := auth\.uid\(\)/);
  assert.match(delivery, /for update/);
  assert.match(delivery, /an appeal is already pending/);
  assert.match(delivery, /invalid attachment path/);
  assert.match(delivery, /from storage\.objects o/);
  assert.match(delivery, /attachment not found/);
  assert.match(delivery, /unsupported attachment type/);
  assert.match(delivery, /10 MB/);
  assert.match(delivery, /_aani_admin_write_audit/);
});

test('تسليم الطعن: حاوية خاصة وسياسات للمستخدم وحده وللمسؤول المخوّل', () => {
  assert.match(delivery, /insert into storage\.buckets/);
  assert.match(delivery, /'appeal-attachments', 'appeal-attachments', false, 10485760/);
  assert.match(delivery, /'application\/pdf', 'application\/msword'/);
  assert.match(delivery, /wordprocessingml\.document/);
  for (const policy of [
    'aani_appeal_attachment_insert',
    'aani_appeal_attachment_select_own',
    'aani_appeal_attachment_delete_own',
    'aani_appeal_attachment_select_admin',
  ]) {
    assert.ok(delivery.includes(policy), `${policy} must be created`);
  }
  assert.match(delivery, /storage\.foldername\(name\)\)\[1\] = auth\.uid\(\)::text/);
  assert.match(delivery, /aani_admin_has_permission\('admin\.users\.suspend'\)/);
  // الكائن الموجود مسبقاً لا يُغيَّر: لا on conflict do update على الحاوية.
  assert.doesNotMatch(delivery, /on conflict \(id\) do update/);
  assert.match(delivery, /exists as a public bucket/);
  // المرفقات: للمسؤول وحده، وطعن محدَّد وحده.
  assert.match(delivery, /create function public\.aani_admin_appeal_attachments\(p_appeal_id uuid\)/);
  assert.match(delivery, /perform public\._aani_admin_require\('admin\.users\.suspend'\)/);
  assert.match(delivery, /appeal not found/);
});



// ——— رفض الطعن يعود لصفحة التعطيل، وأزرار القرار أسفل المحادثة ———
test('شاشة التعطيل: الرفض يعود لصفحة الحالة ويسمح بطعن جديد', () => {
  // القبول وحده يعرض صفحة النتيجة، والرفض يعود للحالة (لا نتيجة).
  assert.match(screen, /if \(appeal && appeal\.status === 'accepted'\) return 'result';/);
  assert.match(screen, /return 'status';/);
  assert.doesNotMatch(
    screen,
    /appeal\.status === 'rejected'\) return 'result'/,
    'الرفض لا يعرض صفحة النتيجة',
  );
  // صفحة الحالة تحمل العنوان والسبب وزر الطلب وتسجيل الخروج (من مكوّناتها).
  assert.match(statusPage, /تم تعليق حسابك/);
  assert.match(statusPage, /suspension-reason/);
  assert.match(statusPage, /suspension-appeal-button/);
  assert.match(statusPage, /suspension-signout/);
});

test('قسم الطعون: أزرار القرار أسفل محتوى المراجعة لا أعلى النافذة', () => {
  // لا أزرار في أعلى النافذة (actions prop) — كل القرار أسفل المحادثة.
  assert.equal(appeals.includes('actions={'), false, 'لا أزرار أعلى نافذة المحادثة');
  const composerIndex = appeals.indexOf('aani-console-composer');
  const decisionIndex = appeals.indexOf('appeal-decision-actions');
  assert.ok(composerIndex >= 0 && decisionIndex > composerIndex, 'القرار أسفل المحادثة والرد');
  // الرفض يبقى مشروطاً بملاحظة مكتوبة، والقبول متاح.
  assert.match(appeals, /disabled=\{action\.busy \|\| decisionNote\.trim\(\)\.length === 0\}/);
  assert.match(appeals, /reviewAppeal\(\{/);
  assert.match(appeals, /await loadConversation\(openThread\.id\)/);
});



// ——— ضغط صور الطعون قبل الحد النهائي ———
test('ضغط الصور: WebP ~82% و1920px، والمستندات لا تُضغط', () => {
  const compressor = readFileSync(
    new URL('../../../utils/mediaCompressor.ts', import.meta.url),
    'utf8',
  );
  assert.match(
    compressor,
    /appealImage: \{ maxSide: 1920, targetBytes: 400 \* 1024, startQuality: 0\.82, minQuality: 0\.6 \}/,
  );
  assert.equal(APPEAL_IMAGE_MAX_SIDE, 1920);
  // الضغط للصور وحدها، ثم فحص الحد النهائي على الملف الناتج.
  assert.match(attachments, /compressImage\(file, 'appealImage'\)/);
  assert.match(attachments, /isImageAppealAttachment\(fileLike\)/);
  assert.match(form, /prepareAppealAttachment/);
  assert.match(form, /validateAppealAttachment\(\{ name: prepared\.name/);
});

test('ضغط الصور: المضغوط الأصغر يُرفع، وإلا الأصل (فشل أو أكبر أو صفر)', () => {
  const original = { name: 'a.png', type: 'image/png', size: 3000 };
  const smaller = { name: 'a.webp', type: 'image/webp', size: 1000 };
  assert.deepEqual(chooseAppealAttachmentFile(original, smaller), smaller);
  assert.deepEqual(
    chooseAppealAttachmentFile(original, { name: 'a.webp', type: 'image/webp', size: 4000 }),
    original,
  );
  assert.deepEqual(
    chooseAppealAttachmentFile(original, { name: 'a.webp', type: 'image/webp', size: 0 }),
    original,
  );
  assert.deepEqual(chooseAppealAttachmentFile(original, null), original);
});

// ——— قسم المحتوى والتوصية: قائمة منشورات حقيقية، لا UUID يدوي ———
test('قسم المحتوى: قائمة منشورات من الخادم وتوصية من الصف مباشرة', () => {
  const content = readFileSync(
    new URL('../components/console/ContentSection.tsx', import.meta.url),
    'utf8',
  );
  const consoleService = readFileSync(
    new URL('../services/console.ts', import.meta.url),
    'utf8',
  );
  assert.match(consoleService, /CONSOLE_LIST_POSTS_RPC = 'aani_admin_list_posts'/);
  assert.match(consoleService, /export function consolePostsList/);
  assert.match(content, /consolePostsList\(query, CONSOLE_PAGE_SIZE, pageOffset\(page\)\)/);
  // الصف يحمل صاحب المنشور ومحتواه ووسائطه وتاريخه وحالة توصيته.
  assert.match(content, /displayName\(row\.author_full_name, row\.author_username\)/);
  assert.match(content, /content-post-text/);
  assert.match(content, /formatAdminDate\(row\.created_at\)/);
  assert.match(content, /content-recommendation/);
  assert.match(content, /promotionStateLabel\(row\.recommendation\.state\)/);
  assert.match(content, /describePromotionWindow\(row\.recommendation\.state/);
  // التوصية من الصف المختار: لا إدخال UUID يدوي.
  assert.match(content, /postId: promoteFor\.id/);
  assert.doesNotMatch(content, /معرّف المنشور \(UUID\)/);
  assert.match(content, /data-testid="content-promote"/);
});
