/**
 * اختبارات بلاغ المشكلة: الصورة الاختيارية، والضغط، والمسار، والرفض الآمن.
 *
 * بلا شبكة وبلا Supabase: يختبر قرارات التجهيز والحمولة، ويقرأ مصدر الضغط
 * المركزي والترحيل وشاشة الملف الشخصي ليثبت مطابقة الحدود والحماية.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  PROBLEM_REPORT_BUCKET,
  PROBLEM_REPORT_IMAGE_PRESET,
  PROBLEM_REPORT_MAX_BYTES,
  PROBLEM_REPORT_MAX_SIDE,
  PROBLEM_REPORT_MESSAGES,
  PROBLEM_REPORT_TARGET_BYTES,
  buildProblemReportImagePath,
  buildProblemReportPayload,
  describeProblemReportDiagnostic,
  isOwnedProblemReportImagePath,
  needsProblemReportImageProcessing,
  newProblemReportImageId,
  problemReportFailureMessage,
  problemReportImageContentType,
  problemReportImageExtension,
  problemReportImageFormat,
  problemReportImageRejectionMessage,
  resolveProblemReportImage,
  type ProblemReportImageDecision,
  type ProblemReportPayloadResult,
} from './problemReportPolicy';

const COMPRESSOR_SOURCE = readFileSync(new URL('../utils/mediaCompressor.ts', import.meta.url), 'utf8');
const PROFILE_SOURCE = readFileSync(new URL('../pages/ProfilePage.tsx', import.meta.url), 'utf8');
const MIGRATION_SOURCE = readFileSync(
  new URL('../../supabase/migrations/20280105000000_aani_problem_reports.sql', import.meta.url),
  'utf8',
);

function rejectionOfImage(decision: ProblemReportImageDecision): string {
  return decision.action === 'reject' ? decision.reason : `upload:${decision.file}`;
}

function rejectionOfPayload(result: ProblemReportPayloadResult): string {
  return result.ok ? 'ok' : result.reason;
}

/** جزء الإرسال وحده في الشاشة (من تعريف الدالة إلى ما بعدها). */
const SUBMIT_SLICE = PROFILE_SOURCE.slice(
  PROFILE_SOURCE.indexOf('const submitProblemReport = async'),
  PROFILE_SOURCE.indexOf('const setImagePreview = (kind'),
);

// ——— 1) بلاغ بلا صورة ينجح بلا أي رفع ———

test('بلاغ بلا صورة: الحمولة p_image_path = null بلا أي رفع', () => {
  const result = buildProblemReportPayload('u-1', 'وصف المشكلة بلا صورة', null);
  assert.equal(result.ok, true);
  assert.deepEqual(result.payload, {
    p_description: 'وصف المشكلة بلا صورة',
    p_image_path: null,
  });
  // الرفع محصور في وجود ملف: لا نداء تخزين لبلاغ بلا صورة.
  assert.ok(SUBMIT_SLICE.includes('if (uploadFile) {'));
  assert.ok(SUBMIT_SLICE.indexOf('if (uploadFile) {') < SUBMIT_SLICE.indexOf('supabase.storage'));
});

// ——— 2) صورة JPEG صغيرة ———

test('صورة JPEG صغيرة تُقبل وتُرفع كما هي بلا معالجة', () => {
  const original = { name: 'photo.jpg', type: 'image/jpeg', size: 900 * 1024 };
  assert.equal(problemReportImageFormat(original.type, original.name), 'jpeg');
  assert.equal(needsProblemReportImageProcessing(original), false);
  assert.deepEqual(
    resolveProblemReportImage({ original }),
    { action: 'upload', file: 'original', format: 'jpeg' },
  );
  assert.equal(problemReportImageExtension('jpeg'), 'jpg');
  assert.equal(problemReportImageContentType('jpeg'), 'image/jpeg');
});

// ——— 3) PNG وWebP ———

test('PNG وWebP مقبولتان والنوع والامتداد يطابقان الصيغة', () => {
  assert.equal(problemReportImageFormat('image/png', 'shot.png'), 'png');
  assert.equal(problemReportImageFormat('image/webp', 'sticker.webp'), 'webp');
  assert.equal(problemReportImageContentType('png'), 'image/png');
  assert.equal(problemReportImageContentType('webp'), 'image/webp');
  assert.equal(problemReportImageExtension('png'), 'png');
  assert.equal(problemReportImageExtension('webp'), 'webp');
  // Safari يرسل image/jpg لبعض ملفات .jpg — لا يُرفض لهذا السبب.
  assert.equal(problemReportImageFormat('image/jpg', 'photo.jpg'), 'jpeg');
  // نوع فارغ من «ملفات iPhone» مع امتداد صورة معروف يُقبل.
  assert.equal(problemReportImageFormat('', 'photo.JPG'), 'jpeg');
});

// ——— 4) الصورة الكبيرة تُضغط عبر المنظومة المركزية ———

test('صورة كبيرة تُضغط: الأبعاد والحجم ينخفضان والمعالجة مركزية', () => {
  const original = { name: 'big.jpg', type: 'image/jpeg', size: 4 * 1024 * 1024 };
  assert.equal(needsProblemReportImageProcessing(original), true);
  const processed = { name: 'big-compressed.webp', type: 'image/webp', size: 1_100_000 };
  assert.deepEqual(
    resolveProblemReportImage({ original, processed }),
    { action: 'upload', file: 'processed', format: 'webp' },
  );
  assert.equal(PROBLEM_REPORT_MAX_SIDE, 1600);
  assert.equal(PROBLEM_REPORT_TARGET_BYTES, 1.5 * 1024 * 1024);
  assert.equal(PROBLEM_REPORT_IMAGE_PRESET, 'problemReportImage');
  assert.ok(
    COMPRESSOR_SOURCE.includes('problemReportImage: { maxSide: 1600, targetBytes: 1.5 * 1024 * 1024'),
    'إعداد الضغط 1600px/1.5MB غير موجود في mediaCompressor',
  );
  // لا آلية ضغط جديدة: الضغط من المنظومة القائمة وحدها.
  assert.ok(PROFILE_SOURCE.includes("from '@/utils/mediaCompressor'"));
  assert.ok(PROFILE_SOURCE.includes('compressImage('));
  assert.ok(!PROFILE_SOURCE.includes("from 'browser-image-compression'"));
});

// ——— 5) الشفافية محفوظة ———

test('الصور الشفافة تحفظ شفافيتها ولا تُحوَّل إلى JPEG', () => {
  assert.ok(
    COMPRESSOR_SOURCE.includes("? (supportsWebpEncode() ? ['image/webp'] : ['image/png'])"),
    'فرع الشفافية في الضغط المركزي تغيّر',
  );
  assert.ok(COMPRESSOR_SOURCE.includes('const formats = hasAlpha'));
  assert.equal(problemReportImageContentType('png'), 'image/png');
  assert.equal(problemReportImageContentType('webp'), 'image/webp');
});

// ——— 6) الصورة الصغيرة لا تُعالَج ———

test('الصورة الصغيرة لا تُعالَج ولا تُعاد ترميزها', () => {
  assert.equal(
    needsProblemReportImageProcessing({ name: 'a.jpg', type: 'image/jpeg', size: 300 * 1024 }),
    false,
  );
  assert.equal(
    needsProblemReportImageProcessing({ name: 'a.png', type: 'image/png', size: 1.4 * 1024 * 1024 }),
    false,
  );
  // HEIC يحتاج تحويلاً دائماً حتى وهو صغير: الحاوية لا تقبل heic.
  assert.equal(
    needsProblemReportImageProcessing({ name: 'a.heic', type: 'image/heic', size: 500 * 1024 }),
    true,
  );
});

// ——— 7) فشل الضغط لا يرفع ملفاً غير صالح ———

test('فشل الضغط: الأصل غير الصالح لا يُرفع', () => {
  const heic = { name: 'IMG_0001.HEIC', type: 'image/heic', size: 2 * 1024 * 1024 };
  assert.equal(problemReportImageFormat(heic.type, heic.name), null);
  const decision = resolveProblemReportImage({ original: heic, processingFailed: true });
  assert.equal(decision.action, 'reject');
  assert.equal(rejectionOfImage(decision), 'processing-failed-and-original-invalid');
  assert.ok(problemReportImageRejectionMessage('processing-failed-and-original-invalid').includes('تعذّر تجهيز الصورة'));
  // وبلا معالجة ناجحة لا يُقبل HEIC أيضاً (يُحوَّل قبل الرفع).
  assert.equal(rejectionOfImage(resolveProblemReportImage({ original: heic })), 'processing-failed-and-original-invalid');
  // أما الأصل الصالح الصغير فمقبول عند فشل الضغط (داخل 5MB).
  const jpeg = { name: 'ok.jpg', type: 'image/jpeg', size: 2 * 1024 * 1024 };
  assert.deepEqual(
    resolveProblemReportImage({ original: jpeg, processingFailed: true }),
    { action: 'upload', file: 'original', format: 'jpeg' },
  );
});

// ——— 8) فشل الرفع لا ينتج مساراً وهمياً ———

test('فشل الرفع: لا مسار وهمي ولا نجاح، وسجل تقني بلا محتوى', () => {
  const message = problemReportFailureMessage('upload', {
    message: 'Bucket not found',
    code: 'NoSuchBucket',
    status: 400,
  });
  assert.ok(message.includes('تعذّر رفع الصورة'));
  assert.ok(message.includes(PROBLEM_REPORT_BUCKET));
  assert.ok(SUBMIT_SLICE.includes('imagePath = null;'));
  assert.ok(SUBMIT_SLICE.includes('describeProblemReportDiagnostic({ stage: failure.stage'));
  // الحمولة بعد فشل الرفع تبقى بلا صورة (لا مسار بديل مزعوم).
  const payload = buildProblemReportPayload('u-1', 'وصف المشكلة', null);
  assert.equal(payload.ok, true);
  assert.equal(payload.payload.p_image_path, null);
  // سطر التشخيص: المرحلة والرمز فقط.
  const diagnostic = describeProblemReportDiagnostic({
    stage: 'upload',
    code: 'NoSuchBucket',
    status: 400,
    message: 'Bucket not found',
  });
  assert.ok(diagnostic.includes('stage=upload'));
  assert.ok(diagnostic.includes('code=NoSuchBucket'));
  assert.ok(!diagnostic.includes('وصف'));
});

// ——— 9) تجاوز الحد بعد المعالجة ———

test('الصورة أكبر من 5MB بعد المعالجة تُرفض برسالة اختيار صورة أصغر', () => {
  const decision = resolveProblemReportImage({
    original: { name: 'huge.jpg', type: 'image/jpeg', size: 6 * 1024 * 1024 },
    processed: { name: 'huge-compressed.jpg', type: 'image/jpeg', size: PROBLEM_REPORT_MAX_BYTES + 1 },
  });
  assert.equal(decision.action, 'reject');
  assert.equal(rejectionOfImage(decision), 'too-large-after-processing');
  assert.ok(problemReportImageRejectionMessage('too-large-after-processing').includes('5 ميغابايت'));
  const failed = resolveProblemReportImage({
    original: { name: 'huge.jpg', type: 'image/jpeg', size: 6 * 1024 * 1024 },
    processingFailed: true,
  });
  assert.equal(rejectionOfImage(failed), 'too-large');
});

// ——— 10) الوصف غير الصالح ———

test('الوصف غير الصالح يُرفض قبل الإرسال', () => {
  assert.equal(rejectionOfPayload(buildProblemReportPayload('u-1', '   ', null)), 'description-too-short');
  assert.equal(rejectionOfPayload(buildProblemReportPayload('u-1', 'أبج', null)), 'description-too-short');
  assert.equal(
    rejectionOfPayload(buildProblemReportPayload('u-1', 'x'.repeat(2001), null)),
    'description-too-long',
  );
  const trimmed = buildProblemReportPayload('u-1', '   وصف المشكلة   ', null);
  assert.equal(trimmed.ok, true);
  assert.equal(trimmed.payload.p_description, 'وصف المشكلة');
  assert.ok(problemReportFailureMessage('description', { message: 'description-too-long' }).includes('2000'));
});

// ——— 11) بلا جلسة أو بمسار مستخدم آخر ———

test('بلا جلسة أو بمسار مستخدم آخر يُرفض بلا رفع', () => {
  assert.equal(rejectionOfPayload(buildProblemReportPayload('', 'وصف المشكلة', null)), 'auth-required');
  assert.equal(
    rejectionOfPayload(buildProblemReportPayload('u-1', 'وصف المشكلة', 'u-2/photo.jpg')),
    'image-path-not-owned',
  );
  assert.equal(
    rejectionOfPayload(buildProblemReportPayload('u-1', 'وصف المشكلة', 'u-1/extra/photo.jpg')),
    'image-path-not-owned',
  );
  assert.equal(isOwnedProblemReportImagePath('u-1', 'u-1/photo.jpg'), true);
  assert.equal(isOwnedProblemReportImagePath('u-1', 'u-12/photo.jpg'), false);
  assert.equal(isOwnedProblemReportImagePath('', 'u-1/photo.jpg'), false);
  // المسار نفسه (لا الرابط) هو ما يُحفظ، وبصيغة الناتج.
  const path = buildProblemReportImagePath('u-1', newProblemReportImageId(), 'webp');
  assert.equal(isOwnedProblemReportImagePath('u-1', path), true);
  assert.ok(path.startsWith('u-1/'));
  assert.ok(path.endsWith('.webp'));
});

// ——— 12) الحاوية خاصة والقراءة للمالك أو الصلاحية ———

test('الحاوية تبقى خاصة والقراءة للمالك أو صلاحية بلاغات المشاكل', () => {
  assert.equal(PROBLEM_REPORT_BUCKET, 'problem-reports');
  assert.ok(MIGRATION_SOURCE.includes("'problem-reports',"));
  assert.ok(MIGRATION_SOURCE.includes('false,'));
  assert.ok(MIGRATION_SOURCE.includes('5242880'));
  assert.ok(MIGRATION_SOURCE.includes("array['image/jpeg', 'image/png', 'image/webp']"));
  // الإدراج في مجلد صاحب البلاغ وحده، والقراءة للمالك أو حامل الصلاحية.
  assert.ok(MIGRATION_SOURCE.includes('(storage.foldername(name))[1] = (select auth.uid())::text'));
  assert.ok(MIGRATION_SOURCE.includes('using (auth.uid() = user_id)'));
  assert.ok(MIGRATION_SOURCE.includes("perform public._aani_admin_require('admin.problem_reports.read')"));
});

// ——— 13) لا تكرار للبلاغ ———

test('نقرة مزدوجة أو إعادة محاولة لا تُرسل بلاغين', () => {
  const guard = SUBMIT_SLICE.indexOf("if (supportReportStage !== 'idle') return;");
  const stageSet = SUBMIT_SLICE.indexOf("setSupportReportStage(supportReportImage ? 'preparing' : 'sending');");
  const sessionAwait = SUBMIT_SLICE.indexOf('await supabase.auth.getSession()');
  const rpcCall = SUBMIT_SLICE.indexOf("supabase.rpc('aani_problem_report_submit'");
  assert.ok(guard > 0, 'حارس التكرار غير موجود');
  assert.ok(stageSet > guard && sessionAwait > stageSet, 'المرحلة تُثبَّت قبل انتظار الجلسة');
  assert.ok(rpcCall > sessionAwait, 'النداء الخادمي بعد الحارس');
  assert.equal(
    (SUBMIT_SLICE.match(/supabase\.rpc\('aani_problem_report_submit'/g) ?? []).length,
    1,
    'نداء إرسال واحد فقط',
  );
  assert.ok(SUBMIT_SLICE.includes('if (supportReportSent)'));
  assert.ok(PROBLEM_REPORT_MESSAGES.duplicate.includes('غيّر الوصف'));
  assert.ok(PROBLEM_REPORT_MESSAGES.sent.includes('أُرسل البلاغ'));
});
