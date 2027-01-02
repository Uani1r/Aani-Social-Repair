import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  MEDIA_FAILED_LABEL,
  MEDIA_RETRY_HINT,
  mediaFailureText,
  videoFailureClassName,
} from './mediaFailure';

// فشل الفيديو يجب أن يُرى: مساحة محايدة بحجم العنصر، ونص ظاهر، وضغطة واحدة
// تعيد طلب الرابط الموقّع. ما يُختبر هنا هو ما يستدعيه SignedVideo نفسه، ومن
// المصدر نُثبت أن فرعه الفاشل يعرض هذا البديل ولا يعود إلى زر بلا مساحة.

const base = videoFailureClassName();

test('بديل الفيديو: مساحة مرئية محايدة لا زر فارغ', () => {
  for (const className of ['flex', 'items-center', 'justify-center', 'min-h-16', 'w-full', 'bg-zinc-900', 'text-xs']) {
    assert.ok(base.includes(className), `الصنف غائب من البديل: ${className}`);
  }
  // مساحة دنيا مرئية دائماً، فالفشل لا يصير صفراً بلا أصناف حجم.
  assert.notEqual(base.trim(), '');
});

test('بديل الفيديو: يحفظ أبعاد العنصر الأصلي وتخطيطه', () => {
  const original = 'h-full w-full object-cover';
  const merged = videoFailureClassName(original);
  assert.ok(merged.startsWith(base), 'أصناف البديل تُبنى على الأساس نفسه');
  assert.ok(merged.includes(original), 'أصناف العنصر الأصلي تبقى كما هي');
  // لا أصناف حجم مكرّرة ولا مسافات زائدة عند الفراغ.
  assert.equal(videoFailureClassName(''), base);
  assert.equal(videoFailureClassName('   '), base);
  assert.equal(videoFailureClassName(null), base);
  assert.equal(videoFailureClassName(undefined), base);
  assert.equal(base.includes('  '), false);
});

test('نص الفشل: عربي واضح، ويحترم aria-label الممرَّر', () => {
  assert.match(MEDIA_FAILED_LABEL, /[\u0600-\u06FF]/);
  assert.match(MEDIA_RETRY_HINT, /[\u0600-\u06FF]/);
  assert.equal(mediaFailureText(), MEDIA_FAILED_LABEL);
  assert.equal(mediaFailureText('   '), MEDIA_FAILED_LABEL);
  assert.equal(mediaFailureText('معاينة فيديو مشترك'), 'معاينة فيديو مشترك');
  assert.equal(mediaFailureText('  معاينة فيديو مشترك  '), 'معاينة فيديو مشترك');
});

test('SignedVideo: البديل ظاهر والنص ليس مخفياً وإعادة المحاولة باقية', () => {
  const file = readFileSync(path.resolve(import.meta.dirname, '..', 'components', 'SignedMedia.tsx'), 'utf8');
  const videoStart = file.indexOf('function SignedVideoImmediate');
  assert.ok(videoStart > 0, 'SignedVideo موجودة في الملف');
  const failedStart = file.indexOf("if (state === 'failed' || !url", videoStart);
  const readyStart = file.indexOf('return <video', videoStart);
  assert.ok(failedStart > 0 && readyStart > failedStart, 'فرع الفشل قبل فرع النجاح');

  const failedBlock = file.slice(failedStart, readyStart);
  assert.match(failedBlock, /videoFailureClassName\(rest\.className\)/, 'البديل يحمل أصناف العنصر الأصلي');
  assert.match(failedBlock, /style=\{rest\.style\}/, 'البديل يحمل تحويل العنصر الأصلي');
  assert.match(failedBlock, /<span[^>]*>\{label\}<\/span>/, 'النص ظاهر في البديل');
  assert.equal(failedBlock.includes('sr-only'), false, 'النص ليس مخفياً وحده');
  assert.match(failedBlock, /forgetMediaFailure\(src\)/, 'الضغط يمسح فشل التوقيع المحفوظ');
  assert.match(failedBlock, /setNonce\(/, 'الضغط يطلب الرابط الموقّع مرة أخرى');
  assert.equal(/https?:/.test(failedBlock), false, 'لا رابط عام داخل البديل');
  assert.equal(/<video/.test(failedBlock), false, 'لا عنصر فيديو بلا مصدر');

  const readyBlock = file.slice(readyStart);
  assert.match(readyBlock, /src=\{url\}/, 'النجاح يستعمل الرابط الموقّع وحده');
  assert.match(readyBlock, /data-aani-media-state="ready"/);
  assert.match(readyBlock, /poster=\{resolvedPoster \?\? undefined\}/, 'ملصق الفيديو يبقى موقّعاً أيضاً');
});
