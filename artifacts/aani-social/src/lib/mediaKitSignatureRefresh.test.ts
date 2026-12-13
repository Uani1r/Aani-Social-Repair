/**
 * صلاحية رابط ImageKit المخزَّن — سبب الصور التي لا تظهر، وإصلاحه.
 *
 * القياس الفعلي الذي بُني عليه الإصلاح (بلا جهاز، بلا أسرار):
 *   - صورة ImageKit بتوقيع مخزَّن منتهٍ (`ik-t` في الماضي) ⇒ HTTP 403
 *     و`content-type: text/plain` — ليست صورة، فلا بديل عن توقيع جديد.
 *   - صورة ImageKit بلا توقيع على هذا الحساب ⇒ 403 كذلك (الحساب يمنع الروابط
 *     غير الموقّعة للصور).
 *   - فيديو ImageKit بلا توقيع ⇒ 200 و`content-type: video/mp4` — الفيديو
 *     يُخدم بلا توقيع، فلا يُوقَّع ولا يُنتظر.
 * ولذلك: صورة مخزَّنة بتوقيع منتهٍ تُعرض مكسورةً (أيقونة صورة مكسورة) بينما
 * الكاش في المتصفح كان يُخفيها على الويب، والتطبيق المثبَّت (WebView بلا كاش)
 * يُظهرها مكسورة — وهو ما أُبلغ عنه.
 *
 * يثبت هذا الملف:
 *  1. تصنيف حالة التوقيع من الرابط المخزَّن وحده (بلا شبكة): فيديو/غائب/منتهٍ/
 *     سليم — وهامش التجديد نفسه.
 *  2. `stripImageKitSignature` يحذف `ik-t`/`ik-s` ويحفظ المسار و`#ar=` وبقية
 *     الاستعلام — فلا يُخزَّن توقيع ينتهي بعد ساعة.
 *  3. `mediaAccess` يطلب توقيعاً جديداً للصورة المخزَّنة المنتهية (لا يعرض توقيعاً
 *     ميتاً)، ويحفظ الفشل، ولا يعرض شيئاً في الوضع الصارم عند فشل التوقيع.
 *  4. الفيديو لا يُوقَّع ولا يُنتظر: يُعرض كما هو من الذاكرة.
 *  5. الرفع الجديد يخزّن رابطاً بلا توقيع مؤقت (يُوقَّع عند العرض).
 *  6. `?tr=` لا تُضاف إلى رابط موقّع: التحويلات جزء من المسار الموقّع.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { imageKitSignatureState, stripImageKitSignature } from '@/lib/mediaAccess';
import { optimizeImageKitMediaUrl } from '@/lib/postMedia';

const APP_ROOT = fileURLToPath(new URL('..', import.meta.url));
const readSource = (relative: string): string => readFileSync(`${APP_ROOT}${relative}`, 'utf8');

/** الآن بالمللي ثانية، وهامش التجديد في mediaAccess خمس دقائق. */
const NOW = 1_700_000_000_000;
const IMAGE = 'https://ik.imagekit.io/anisocial/aani/u1/photo.png';
const VIDEO = 'https://ik.imagekit.io/anisocial/aani/u1/clip.mp4';

test('حالة توقيع الرابط المخزَّن: سليم أو منتهٍ أو غائب أو فيديو', () => {
  // صورة بتوقيع ينتهي بعد ساعة: سليمة، لا طلب جديد.
  assert.equal(
    imageKitSignatureState(`${IMAGE}?ik-t=${(NOW + 3_600_000) / 1000}&ik-s=abc`, NOW),
    'valid',
  );
  // صورة بتوقيع منتهٍ (الحالة المقيسة على القاعدة الحيّة): لا تُعرض.
  assert.equal(
    imageKitSignatureState(`${IMAGE}?ik-t=${(NOW - 2_400_000) / 1000}&ik-s=abc`, NOW),
    'expired',
  );
  // توقيع يقارب الانتهاء (داخل هامش التجديد): يُعامَل منتهياً فلا ينتهي أثناء العرض.
  assert.equal(
    imageKitSignatureState(`${IMAGE}?ik-t=${(NOW + 60_000) / 1000}&ik-s=abc`, NOW),
    'expired',
  );
  // صورة بلا توقيع: الحساب يمنع الروابط غير الموقّعة للصور.
  assert.equal(imageKitSignatureState(IMAGE, NOW), 'missing');
  assert.equal(imageKitSignatureState(`${IMAGE}?tr=q-auto,f-auto`, NOW), 'missing');
  // توقيع غير رقمي أو صفر: غائب، لا «سليم».
  assert.equal(imageKitSignatureState(`${IMAGE}?ik-t=abc&ik-s=x`, NOW), 'missing');
  assert.equal(imageKitSignatureState(`${IMAGE}?ik-t=0&ik-s=x`, NOW), 'missing');
  // الفيديو: لا توقيع ولا انتظار، بتوقيع أو بغيره.
  assert.equal(imageKitSignatureState(VIDEO, NOW), 'video');
  assert.equal(imageKitSignatureState(`${VIDEO}?ik-t=${NOW / 1000}&ik-s=abc`, NOW), 'video');
  assert.equal(
    imageKitSignatureState('https://ik.imagekit.io/anisocial/aani/u1/clip.MP4', NOW),
    'video',
  );
  // غير ImageKit: لا حالة توقيع (تخزين أو خارجي أو محلي).
  assert.equal(imageKitSignatureState('https://ik.imagekit.io/', NOW), null);
  assert.equal(
    imageKitSignatureState('https://x.supabase.co/storage/v1/object/public/aani-media/u1/a.png', NOW),
    null,
  );
  assert.equal(imageKitSignatureState('u1/profile/a.png', NOW), null);
  assert.equal(imageKitSignatureState('blob:https://localhost/1a2b', NOW), null);
  assert.equal(imageKitSignatureState(null, NOW), null);
  assert.equal(imageKitSignatureState('   ', NOW), null);
});

test('stripImageKitSignature: لا توقيع مؤقت في القاعدة، والمقاطع تبقى', () => {
  const stripped = stripImageKitSignature(`${IMAGE}?ik-t=${NOW / 1000}&ik-s=abc#ar=4:5`);
  assert.ok(stripped, 'الرابط الموقّع لم يُنظَّف');
  assert.equal(stripped.includes('ik-t'), false, 'ik-t بقي في الرابط المخزَّن');
  assert.equal(stripped.includes('ik-s'), false, 'ik-s بقي في الرابط المخزَّن');
  assert.equal(stripped.startsWith(IMAGE), true, 'المسار تغيّر');
  assert.equal(stripped.endsWith('#ar=4:5'), true, 'مقطع المعاينة ضاع');

  // بقية الاستعلام تبقى (تحويلات أو معامل آخر) ولا يُحذف شيء آخر.
  assert.equal(
    stripImageKitSignature(`${IMAGE}?tr=q-auto&ik-t=1&ik-s=2`),
    `${IMAGE}?tr=q-auto`,
  );
  // الفيديو: يُنظَّف كذلك (لا توقيع يُخزَّن) ويبقى امتداده.
  assert.equal(stripImageKitSignature(`${VIDEO}?ik-t=1&ik-s=2`), VIDEO);
  // غير ImageKit كما هو، والفارغ null.
  assert.equal(
    stripImageKitSignature('https://x.supabase.co/storage/v1/object/public/aani-media/u1/a.png'),
    'https://x.supabase.co/storage/v1/object/public/aani-media/u1/a.png',
  );
  assert.equal(stripImageKitSignature('u1/profile/a.png'), 'u1/profile/a.png');
  assert.equal(stripImageKitSignature('   '), null);
  assert.equal(stripImageKitSignature(null), null);
});

test('mediaAccess: الصورة المنتهية تُوقَّع من الخادم، والفيديو لا يُوقَّع', () => {
  const source = readSource('lib/mediaAccess.ts');
  // الحالة تُقرأ من الرابط المخزَّن قبل أي طلب.
  assert.equal(source.includes('export function imageKitSignatureState'), true);
  assert.equal(source.includes("if (state === 'video' || state === 'valid') return raw;"), true);
  // لا يُعرض رابط منتهٍ ولا يُطلب ملف بلا توقيع.
  assert.equal(source.includes('const onFailure = IMAGEKIT_SIGNING_ENABLED ? null : raw;'), true);
  // التوقيع ليس مشروطاً بعلم البناء: الصورة المنتهية تُوقَّع دائماً من الخادم.
  assert.doesNotMatch(
    source,
    /if \(!IMAGEKIT_SIGNING_ENABLED\) return raw;/,
    'التوقيع ما زال مشروطاً بعلم البناء فلا تُصلَح الصور المنتهية',
  );
  // الطلب إلى الخادم نفسه (المصدر الواحد للعنوان) ويحفظ النتيجة والتجديد.
  assert.equal(source.includes('/api/media/imagekit-sign?path='), true);
  assert.equal(source.includes('scheduleSignedUrlRefresh(key, expiresAt)'), true);
  assert.equal(source.includes('signFailures.set(key, Date.now() + plan.backoffMs)'), true);
  // توقيع الخادم يغطي المسار والمقاطع: يُحفظ الرابط العائد كما هو.
  assert.equal(source.includes('urlCache.set(key, { url: payload.url, expiresAt })'), true);
});

test('mediaAccess المتزامن: المنتهي لا يُعرض، والفيديو والحساب العام كما كانا', () => {
  const source = readSource('lib/mediaAccess.ts');
  // الحالة تُقرأ مرة واحدة في المسار المتزامن أيضاً.
  assert.equal(source.includes('const state = imageKitSignatureState(value);'), true);
  assert.equal(source.includes("if (state === 'video' || state === 'valid') return value;"), true);
  // خارج الوضع الصارم: صورة بلا توقيع تبقى معروضة (أفضل جهد) فلا تتعطّل صور
  // حساب يسمح بالروابط غير الموقّعة.
  assert.equal(
    source.includes("return state === 'missing' && !IMAGEKIT_SIGNING_ENABLED ? value : null;"),
    true,
  );
});

test('الرفع الجديد يخزّن رابطاً بلا توقيع مؤقت', () => {
  const upload = readSource('lib/storyUpload.ts');
  // التنظيف قبل تسجيل الرابط وقبل سجل الرفع والرجوع.
  const stripIndex = upload.indexOf('const storedUrl = stripImageKitSignature(url) ?? url;');
  assert.ok(stripIndex > -1, 'الرفع يخزّن الرابط الموقّع كما وصل');
  assert.ok(
    stripIndex < upload.indexOf('registerUploadedMediaUrl(path, storedUrl)'),
    'التسجيل قبل التنظيف',
  );
  assert.ok(
    stripIndex < upload.indexOf('recordUploadLedgerReliably(storedUrl)'),
    'سجل الرفع قبل التنظيف',
  );
  assert.equal(upload.includes('return storedUrl;'), true, 'الرابط الموقّع يعود للمستدعي');
});

test('tr لا تُضاف إلى رابط ImageKit موقّع (التوقيع يغطي التحويلات)', () => {
  const signed = `${IMAGE}?ik-t=${NOW / 1000}&ik-s=abc`;
  // رابط موقّع: كما هو بلا أي تحويل يُبطل توقيعه.
  assert.equal(optimizeImageKitMediaUrl(signed), signed);
  // رابط بلا توقيع: التحويلات تُضاف كما كانت (حساب يسمح بالرابط العام).
  assert.equal(optimizeImageKitMediaUrl(IMAGE), `${IMAGE}?tr=q-auto%2Cf-auto`);
  // رابط غير ImageKit: بلا تغيير.
  assert.equal(optimizeImageKitMediaUrl('https://example.test/a.png'), 'https://example.test/a.png');
  // المصدر: الحارس قبل إضافة tr.
  const source = readSource('lib/postMedia.ts');
  assert.equal(
    source.includes("if (parsed.searchParams.has('ik-t') || parsed.searchParams.has('ik-s')) return url;"),
    true,
  );
});
