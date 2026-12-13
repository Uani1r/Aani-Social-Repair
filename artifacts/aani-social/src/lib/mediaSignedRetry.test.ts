/**
 * فشل وسائط الحساب والغلاف، وبنية منتقي الوسائط — نقي بلا شبكة.
 *
 * يثبت:
 *  1. الفشل المؤقت (شبكة/مهلة/408/429/5xx) يُعاد تلقائياً بمهلة قصيرة، ثم
 *     يُحفظ 5 ثوان فقط — فبدء بارد لخدمة الـAPI على Android لا يترك الصور
 *     مكسورة نصف دقيقة حتى يضغط المستخدم.
 *  2. فشل الصلاحية (400/401/403/404) لا يُعاد ويُحفظ 30 ثانية كما كان، فلا
 *     تتحول صورة ممنوعة واحدة إلى سيل من الطلبات.
 *  3. تصنيف مصدر الرابط (ImageKit/تخزين/محلي/خارجي) بلا كشف الرابط نفسه.
 *  4. منتقي الوسائط يفتح منتقي النظام من نقرة واحدة: المدخلان مركّبان دائماً
 *     والنداء داخل معالج الفتح نفسه، بلا زر «فتح المعرض».
 *  5. الرأس: ثلاث أدوات بأيقونات وزر إغلاق واحد، بلا «فيديو» مكررة ولا شارة HD.
 *  6. صورة الحساب والغلاف: فشل التحميل يُعاد مرة واحدة ثم يُعرض بديل، ولا
 *     تبقى أيقونة صورة مكسورة.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import {
  describeMediaSource,
  isMediaAuthorizationRefusal,
  isTransientMediaFailure,
  mediaSignRetryPlan,
  nextSignedUrlRefreshDelayMs,
  shouldRefreshSessionForRefusal,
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

test('تصنيف مصدر الرابط بلا كشف الرابط نفسه', () => {
  assert.equal(describeMediaSource(null), 'empty');
  assert.equal(describeMediaSource(undefined), 'empty');
  assert.equal(describeMediaSource('   '), 'empty');
  // معاينة محلية قبل الرفع.
  assert.equal(describeMediaSource('blob:https://localhost/1a2b'), 'local');
  assert.equal(describeMediaSource('data:image/png;base64,AAAA'), 'local');
  // ImageKit: الرابط العام أو المؤقت — التصنيف واحد.
  assert.equal(describeMediaSource('https://ik.imagekit.io/aani/aani/u1/a.jpg'), 'imagekit');
  assert.equal(
    describeMediaSource('https://ik.imagekit.io/aani/aani/u1/a.jpg?ik-s=x&ik-t=1'),
    'imagekit',
  );
  // تخزين Supabase: رابط public قديم، أو مسار داخل bucket بلا مضيف.
  assert.equal(
    describeMediaSource('https://x.supabase.co/storage/v1/object/public/aani-media/u1/a.jpg'),
    'storage',
  );
  assert.equal(describeMediaSource('u1/profile/a.jpg'), 'storage');
  // أي مضيف آخر يُعرض كما هو.
  assert.equal(describeMediaSource('https://example.test/a.png'), 'external');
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
  // المدخلان مركّبان قبل الشاشة المشروطة: مرجع صالح لحظة النقرة الأولى.
  assert.ok(
    picker.indexOf('className="chat-media-picker-input"') < picker.indexOf('{open &&'),
    'المدخلات داخل الشاشة المشروطة',
  );
  // لا زر ولا نص «فتح المعرض» داخل التطبيق.
  assert.equal(picker.includes('فتح معرض'), false, 'زر «فتح المعرض» الزائد ما زال موجوداً');
  // إلغاء منتقي النظام يُغلق الشاشة ويعود إلى المحادثة بلا تغيير بيانات.
  assert.equal(picker.includes("addEventListener('cancel'"), true, 'لا معالجة لإلغاء المنتقي');
});

test('منتقي الوسائط: ثلاث أدوات بأيقونات وزر إغلاق واحد، بلا «فيديو» مكررة ولا شارة HD', () => {
  const headerStart = picker.indexOf('chat-media-picker-header');
  const headerEnd = picker.indexOf('</header>', headerStart);
  assert.ok(headerStart > -1 && headerEnd > headerStart, 'لا رأس للمنتقي');
  const header = picker.slice(headerStart, headerEnd);
  // الأدوات الثلاث وحدها، كل أداة أيقونة واحدة.
  assert.equal(header.includes('aria-label="الصور"'), true, 'أداة الصور غائبة');
  assert.equal(header.includes('aria-label="الفيديو"'), true, 'أداة الفيديو غائبة');
  assert.equal(header.includes('aria-label="الكاميرا"'), true, 'أداة الكاميرا غائبة');
  // ثلاثة أزرار أدوات + زر إغلاق واحد، لا زر رابع.
  assert.equal(header.split('<button').length - 1, 4, 'الرأس يحمل أزراراً غير الأدوات والإغلاق');
  // زر إغلاق واحد في الرأس نفسه (لا زر ثانٍ لعرض الوسائط).
  assert.equal(header.split('chat-media-picker-close').length - 1, 1, 'زر إغلاق مكرر أو غائب');
  // لا كلمة «فيديو» وحدها ولا شارة HD في الرأس.
  assert.equal(header.includes('>فيديو<'), false, 'كلمة «فيديو» المكررة ما زالت في الرأس');
  assert.equal(header.includes('chat-media-picker-hd'), false, 'شارة HD ما زالت في الرأس');
  // الأدوات في حاوية صفّ واحد تمنع التداخل على كل عرض شاشة.
  assert.equal(picker.includes('className="chat-media-picker-tools"'), true, 'حاوية الأدوات غائبة');
  // وظيفة HD لم تُحذف: مفتاحها في شريط التحديد حين يوجد تحديد.
  assert.equal(picker.includes('className={`chat-media-picker-hd'), true, 'مفتاح HD مفقود');
});

test('الصور والملف الشخصي: فشل التحميل يُعاد مرة ثم يُعرض البديل', () => {
  const signedMedia = readSource('components/SignedMedia.tsx');
  const avatar = readSource('components/Avatar.tsx');
  const profile = readSource('pages/ProfilePage.tsx');
  // SignedImage: onError يعيد الطلب مرة واحدة قبل بدل الفشل.
  assert.equal(signedMedia.includes('autoRetriedRef'), true, 'لا إعادة تحميل للصورة الموقّعة');
  assert.equal(signedMedia.includes('forgetMediaFailure(src)'), true, 'لا مسح للتهدئة عند فشل التحميل');
  // Avatar: فشل تحميل الصورة يُظهر الأيقونة الافتراضية لا صورة مكسورة.
  assert.equal(avatar.includes('onError'), true, 'لا معالجة لفشل صورة الملف');
  assert.equal(avatar.includes('<DefaultAvatar'), true, 'لا بديل افتراضي لصورة الملف');
  // رأس الملف: صورة الحساب والغلاف كلاهما يعيد مرة واحدة ثم يُخفي الصورة.
  assert.equal(profile.includes('forgetMediaFailure(avatarPreview)'), true, 'لا إعادة محاولة لصورة الحساب');
  assert.equal(profile.includes('forgetMediaFailure(coverPreview)'), true, 'لا إعادة محاولة للغلاف');
  assert.equal(profile.includes('&& !avatarFailed ?'), true, 'لا بديل لصورة الحساب عند الفشل');
  assert.equal(profile.includes('resolvedCoverPreview && !coverFailed'), true, 'لا بديل للغلاف عند الفشل');
  // المحاولة محدودة: مرة واحدة ثم فشل معلن، لا حلقة إعادة محاولة.
  assert.equal(profile.includes('if (avatarRetryCount === 0)'), true, 'إعادة المحاولة غير محدودة');
  assert.equal(profile.includes('setAvatarFailed(true)'), true, 'لا إعلان لفشل صورة الحساب');
  assert.equal(profile.includes('setCoverFailed(true)'), true, 'لا إعلان لفشل الغلاف');
});


test('F1: مهلة تجديد الرابط الموقّع قبل انتهائه', () => {
  const now = 1_000_000;
  // رابط بلا صلاحية (ImageKit عام أو خارجي) لا يُجدَّد إطلاقاً.
  assert.equal(nextSignedUrlRefreshDelayMs(null, now), null);
  assert.equal(nextSignedUrlRefreshDelayMs(undefined, now), null);
  assert.equal(nextSignedUrlRefreshDelayMs(Number.NaN, now), null);
  // رابط ينتهي بعد ساعة: التجديد قبل 5 دقائق من الانتهاء.
  assert.equal(nextSignedUrlRefreshDelayMs(now + 3_600_000, now), 3_300_000);
  // رابط انتهى أو قارب الانتهاء: تجديد الآن (0)، ولا مهلة سالبة.
  assert.equal(nextSignedUrlRefreshDelayMs(now + 60_000, now), 0);
  assert.equal(nextSignedUrlRefreshDelayMs(now - 1, now), 0);
  // لا مهلة تتجاوز حد setTimeout.
  assert.equal(nextSignedUrlRefreshDelayMs(now + 5_000_000_000, now), 2_147_483_647);
  // هامش مخصص يُحترم.
  assert.equal(nextSignedUrlRefreshDelayMs(now + 1_000_000, now, 400_000), 600_000);
});

test('F4: إعادة الجلسة مرة واحدة على 401/403 فقط', () => {
  assert.equal(isMediaAuthorizationRefusal(401), true);
  assert.equal(isMediaAuthorizationRefusal(403), true);
  for (const status of [400, 404, 409, 500, null, undefined]) {
    assert.equal(isMediaAuthorizationRefusal(status), false, `الحالة ${String(status)}`);
  }
  // مرة واحدة، وفي المحاولة الأولى فقط.
  assert.equal(shouldRefreshSessionForRefusal(401, 0, false), true);
  assert.equal(shouldRefreshSessionForRefusal(403, 0, false), true);
  assert.equal(shouldRefreshSessionForRefusal(401, 1, false), false);
  assert.equal(shouldRefreshSessionForRefusal(401, 0, true), false);
  // 5xx مؤقت لا يُشغّل تجديد الجلسة: مكانه خطة إعادة المحاولة.
  assert.equal(shouldRefreshSessionForRefusal(500, 0, false), false);
});

test('F1+F3: mediaAccess يجدول التجديد ويستمع للجلسة والعودة ولا يمسح السليم', () => {
  const source = readSource('lib/mediaAccess.ts');
  // F1: تجديد لكل مسار توقيع (ImageKit والتخزين)، ومؤقت واحد لكل مفتاح.
  assert.equal(source.split('scheduleSignedUrlRefresh(key, expiresAt)').length - 1, 2, 'الجدولة ليست لكل مسار توقيع');
  assert.equal(source.includes('clearRefreshTimer(key)'), true, 'لا إلغاء للمؤقت');
  assert.equal(source.includes('entry.expiresAt !== expiresAt'), true, 'تجديد قديم يمسّ رابطاً أحدث');
  // لا تجديد لرابط غير موقّع.
  assert.equal(source.includes('if (entry.expiresAt === null) continue;'), true, 'روابط غير موقّعة تدخل التجديد');
  // F3: تجديد الجلسة والعودة، جيل واحد، وتنظيف المستمعات.
  assert.equal(source.includes('data.subscription.unsubscribe()'), true, 'لا تنظيف لمستمع المصادقة');
  assert.equal(source.includes("addEventListener('visibilitychange'"), true, 'لا معالجة للعودة للتطبيق');
  assert.equal(source.includes('watcherRefs -= 1'), true, 'عدّاد المراجع لا ينقص');
  assert.equal(source.includes('bumpMediaGeneration()'), true, 'لا رفع للجيل');
  assert.equal(source.includes('[raw, nonce, generation]'), true, 'العرض لا يتبع الجيل');
  // F4: محاولة إعادة جلسة واحدة في المسارين.
  assert.equal(source.includes('if (shouldRefreshSessionForRefusal(status, attempt, refreshedForAuth))'), true, 'لا معالجة 401/403 لـImageKit');
  assert.equal(source.includes('if (shouldRefreshSessionForRefusal(failureStatus, attempt, refreshedForAuth))'), true, 'لا معالجة 401/403 للتخزين');
  assert.equal(source.includes('refreshSessionToken('), true, 'لا إعادة جلسة');
});

test('F2: حارس إعادة المحاولة يُصفَّر عند النجاح وعند تغيّر src', () => {
  const signedMedia = readSource('components/SignedMedia.tsx');
  assert.equal(signedMedia.includes('onLoad={event => {'), true, 'لا معالجة لنجاح التحميل');
  assert.equal(
    signedMedia.split('autoRetriedRef.current = false;').length - 1,
    2,
    'التصفير ليس عند النجاح وعند تغيّر المصدر',
  );
  assert.ok(
    signedMedia.indexOf('}, [src]);') > signedMedia.indexOf('autoRetriedRef.current = false;'),
    'تصفير تغيّر المصدر غائب',
  );
});
