/**
 * فشل توقيع الوسائط وإعادة المحاولة، وبنية منتقي الوسائط — نقي بلا شبكة.
 *
 * يثبت:
 *  1. الفشل المؤقت (شبكة/مهلة/408/429/5xx) يُعاد تلقائياً بمهلة قصيرة، ثم
 *     يُحفظ 5 ثوان فقط — فبدء بارد لخدمة الـAPI على Android لا يترك الصور
 *     مكسورة نصف دقيقة حتى يضغط المستخدم.
 *  2. فشل الصلاحية (400/401/403/404) لا يُعاد ويُحفظ 30 ثانية كما كان، فلا
 *     تتحول صورة ممنوعة واحدة إلى سيل من الطلبات.
 *  3. منتقي الوسائط يفتح منتقي النظام مباشرة في حدث الفتح نفسه، بلا زر
 *     «فتح المعرض»، وبثلاثة أدوات (الصور/الفيديوهات/الكاميرا) وزر إغلاق واحد
 *     في الشريط نفسه، وبلا كلمة «فيديو» مكررة ولا شارة HD في الرأس.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import {
  isTransientMediaFailure,
  mediaSignRetryPlan,
} from '@/lib/mediaAccess';

test('الفشل المؤقت يُعاد تلقائياً ثم يُحفظ 5 ثوانٍ', () => {
  for (const status of [null, undefined, 408, 429, 500, 502, 503, 504]) {
    assert.equal(isTransientMediaFailure(status), true, `الحالة ${String(status)}`);
    assert.deepEqual(mediaSignRetryPlan(status, 0), { action: 'retry', delayMs: 400 });
    assert.deepEqual(mediaSignRetryPlan(status, 1), { action: 'retry', delayMs: 1500 });
    // بعد استنفاد المحاولات: تهدئة قصيرة (5 ثوانٍ) لا 30.
    assert.deepEqual(mediaSignRetryPlan(status, 2), { action: 'stop', backoffMs: 5000 });
  }
});

test('فشل الصلاحية لا يُعاد ويُحفظ 30 ثانية كما كان', () => {
  for (const status of [400, 401, 403, 404, 409]) {
    assert.equal(isTransientMediaFailure(status), false, `الحالة ${status}`);
    assert.deepEqual(mediaSignRetryPlan(status, 0), { action: 'stop', backoffMs: 30000 });
    assert.deepEqual(mediaSignRetryPlan(status, 1), { action: 'stop', backoffMs: 30000 });
  }
});

test('المحاولة السالبة أو غير الرقمية تُعامل كأول محاولة', () => {
  assert.deepEqual(mediaSignRetryPlan(503, -1), { action: 'retry', delayMs: 400 });
  assert.deepEqual(mediaSignRetryPlan(503, Number.NaN), { action: 'retry', delayMs: 400 });
});

const APP_ROOT = fileURLToPath(new URL('..', import.meta.url));
const readSource = (relative: string): string => readFileSync(`${APP_ROOT}${relative}`, 'utf8');
const picker = readSource('components/ChatMediaPicker.tsx');

test('منتقي الوسائط: منتقي النظام مباشرة بلا زر «فتح المعرض»', () => {
  // النداء في حدث الفتح نفسه (إيماءة مستخدم) قبل فتح الشاشة.
  const handlerStart = picker.indexOf('const handleOpen = ');
  const handlerEnd = picker.indexOf('window.addEventListener(', handlerStart);
  assert.ok(handlerStart > -1 && handlerEnd > handlerStart, 'لا معالج لفتح منتقي الوسائط');
  const handler = picker.slice(handlerStart, handlerEnd);
  const clickIndex = handler.indexOf('imageInputRef.current?.click()');
  const openSheet = handler.indexOf('setOpen(true)');
  assert.ok(clickIndex > -1, 'منتقي النظام لا يُفتح في حدث الفتح نفسه');
  assert.ok(openSheet > clickIndex, 'الشاشة تُفتح قبل منتقي النظام');
  // الشاشة تحتاج إيماءة: المدخلان مركّبان دائماً لا داخل الشاشة المشروطة.
  assert.ok(
    picker.indexOf('className="chat-media-picker-input"') < picker.indexOf('{open &&'),
    'المدخلات داخل الشاشة المشروطة',
  );
  // لا زر ولا نص «فتح المعرض» داخل التطبيق.
  assert.equal(picker.includes('فتح معرض'), false, 'زر «فتح المعرض» الزائد ما زال موجوداً');
});

test('منتقي الوسائط: ثلاثة أدوات وزر إغلاق واحد، بلا «فيديو» مكررة ولا شارة HD', () => {
  const headerStart = picker.indexOf('chat-media-picker-header');
  const headerEnd = picker.indexOf('</header>', headerStart);
  assert.ok(headerStart > -1 && headerEnd > headerStart, 'لا رأس للمنتقي');
  const header = picker.slice(headerStart, headerEnd);
  // الأدوات الثلاث وحدها.
  assert.equal(header.includes('>الصور<'), true, 'زر الصور غائب');
  assert.equal(header.includes('>الفيديوهات<'), true, 'زر الفيديوهات غائب');
  assert.equal(header.includes('>الكاميرا<'), true, 'زر الكاميرا غائب');
  // زر إغلاق واحد في الرأس نفسه (لا زر ثانٍ لعرض الوسائط).
  assert.equal(header.split('chat-media-picker-close').length - 1, 1, 'زر إغلاق مكرر أو غائب');
  // لا كلمة «فيديو» وحدها ولا شارة HD في الرأس.
  assert.equal(header.includes('>فيديو<'), false, 'كلمة «فيديو» المكررة ما زالت في الرأس');
  assert.equal(header.includes('chat-media-picker-hd'), false, 'شارة HD ما زالت في الرأس');
  // وظيفة HD لم تُحذف: مفتاحها في شريط التحديد حين يوجد تحديد.
  assert.equal(picker.includes('className={`chat-media-picker-hd'), true, 'مفتاح HD مفقود');
});

test('الصور والملف الشخصي: فشل التحميل يُعاد مرة ثم يُعرض البديل', () => {
  const signedMedia = readSource('components/SignedMedia.tsx');
  const avatar = readSource('components/Avatar.tsx');
  // SignedImage: onError يعيد الطلب مرة واحدة قبل بدل الفشل.
  assert.equal(signedMedia.includes('autoRetriedRef'), true, 'لا إعادة تحميل للصورة الموقّعة');
  assert.equal(signedMedia.includes('forgetMediaFailure(src)'), true, 'لا مسح للتهدئة عند فشل التحميل');
  // Avatar: فشل تحميل الصورة يُظهر الأيقونة الافتراضية لا صورة مكسورة.
  assert.equal(avatar.includes('onError'), true, 'لا معالجة لفشل صورة الملف');
  assert.equal(avatar.includes('<DefaultAvatar'), true, 'لا بديل افتراضي لصورة الملف');
});
