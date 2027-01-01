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
 *     سليم — وهامش التجديد نفسه، وشروط التوقيع مجتمعة: `ik-t` عدداً صحيحاً
 *     موجباً آمناً و`ik-s` = 40 خانة hex. توقيع ناقص أو مشوّه يُصنَّف غائباً
 *     (missing) لا «سليماً» حتى لو كان `ik-t` مستقبلياً.
 *  2. `stripImageKitSignature` يحذف `ik-t`/`ik-s` ويحفظ المسار و`#ar=` وبقية
 *     الاستعلام — فلا يُخزَّن توقيع ينتهي بعد ساعة.
 *  3. `mediaAccess` يطلب توقيعاً جديداً للصورة المخزَّنة المنتهية (لا يعرض توقيعاً
 *     ميتاً)، ويحفظ الفشل، ولا يعرض شيئاً في الوضع الصارم عند فشل التوقيع.
 *  4. الفيديو لا يُوقَّع ولا يُنتظر: يُعرض كما هو من الذاكرة.
 *  5. الرفع الجديد يخزّن رابطاً بلا توقيع مؤقت (يُوقَّع عند العرض).
 *  6. `?tr=` لا تُضاف إلى رابط موقّع: التحويلات جزء من المسار الموقّع.
 *  7. مسار التوقيع الفعلي (بجلسة وfetch مزيفتين): غياب ik-s يصل فعلاً إلى طلب
 *     الخادم ويُحفظ الناتج بالذاكرة فلا تكرار، وفشل الصلاحية (401) يُهدَّأ
 *     30 ثانية بلا إعادة، وفشل الشبكة يُعاد مرتين فقط ثم يُوقف، والفيديو
 *     وغير ImageKit بلا أي طلب شبكة، والمسار المتزامن لا يعرض رابطاً منتهياً.
 *  8. المهلة: طلب لا يستجيب ينهيه AbortController بالفشل لا بانتظار أبدي،
 *     والمحاولات محدودة وفق الخطة نفسها، ونتيجة طلب قديم استُبدل أو أُلغي
 *     لا تكتب في الذاكرة ولا تتجاوز التهدئة.
 *  9. مسار التخزين بالحارس نفسه: طلب قديم استُبدل لا يكتب رابطاً متأخراً بعد
 *     رابط الأحدث، ولا يحذف طلباً أحدث قيد الجري (فلا طلب توقيع ثالث بلا حاجة).
 * 10. مهلة طلب التخزين (`createSignedUrl`): طلب معلّق ينتهي بالفشل ضمن المهلة
 *     (محاولة أولى + إعادة واحدة فقط، فلا تكرار بلا حدود)، ونتيجة متأخرة بعده
 *     لا تُحفظ في `urlCache` ولا تمسّ نتيجة أحدث، وفشل التوقيع لا يصير رابطاً
 *     عاماً (null كما كان).
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import {
  fetchWithTimeout,
  forgetMediaFailure,
  imageKitSignatureState,
  imageKitSignTimeoutMs,
  isImageKitSigningEnabled,
  resolveMediaUrl,
  resolveMediaUrlSync,
  storageSignTimeoutMs,
  stripImageKitSignature,
} from '@/lib/mediaAccess';
import { supabase } from '@/lib/supabase';
import { optimizeImageKitMediaUrl } from '@/lib/postMedia';

const APP_ROOT = fileURLToPath(new URL('..', import.meta.url));
const readSource = (relative: string): string => readFileSync(`${APP_ROOT}${relative}`, 'utf8');

/** الآن بالمللي ثانية، وهامش التجديد في mediaAccess خمس دقائق. */
const NOW = 1_700_000_000_000;
const IMAGE = 'https://ik.imagekit.io/anisocial/aani/u1/photo.png';
const VIDEO = 'https://ik.imagekit.io/anisocial/aani/u1/clip.mp4';
/** توقيع بالشكل الصحيح: 40 خانة hex بالضبط. */
const SIG = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0';

test('حالة توقيع الرابط المخزَّن: سليم أو منتهٍ أو غائب أو فيديو', () => {
  // صورة بتوقيع كامل الشكل ينتهي بعد ساعة: سليمة، لا طلب جديد.
  assert.equal(
    imageKitSignatureState(`${IMAGE}?ik-t=${(NOW + 3_600_000) / 1000}&ik-s=${SIG}`, NOW),
    'valid',
  );
  // صورة بتوقيع كامل منتهٍ (الحالة المقيسة على القاعدة الحيّة): لا تُعرض.
  assert.equal(
    imageKitSignatureState(`${IMAGE}?ik-t=${(NOW - 2_400_000) / 1000}&ik-s=${SIG}`, NOW),
    'expired',
  );
  // توقيع كامل يقارب الانتهاء (داخل هامش التجديد): يُعامَل منتهياً فلا ينتهي أثناء العرض.
  assert.equal(
    imageKitSignatureState(`${IMAGE}?ik-t=${(NOW + 60_000) / 1000}&ik-s=${SIG}`, NOW),
    'expired',
  );
  // صورة بلا توقيع: الحساب يمنع الروابط غير الموقّعة للصور.
  assert.equal(imageKitSignatureState(IMAGE, NOW), 'missing');
  assert.equal(imageKitSignatureState(`${IMAGE}?tr=q-auto,f-auto`, NOW), 'missing');
  // توقيع غير رقمي أو صفر: غائب، لا «سليم».
  assert.equal(imageKitSignatureState(`${IMAGE}?ik-t=abc&ik-s=x`, NOW), 'missing');
  assert.equal(imageKitSignatureState(`${IMAGE}?ik-t=0&ik-s=x`, NOW), 'missing');
  // الفيديو: لا توقيع ولا انتظار، بتوقيع أو بغيره — وشكل التوقيع لا يهمه.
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

test('شروط التوقيع: ik-t وik-s سويّاً وإلا الحالة غائمة (لا «سليم» بik-t وحده)', () => {
  const futureTs = (NOW + 3_600_000) / 1000;
  // الحالة المرجعية: ik-t مستقبلي وik-s كامل الشكل (40 خانة hex) ⇒ سليم.
  assert.equal(imageKitSignatureState(`${IMAGE}?ik-t=${futureTs}&ik-s=${SIG}`, NOW), 'valid');
  // الأحرف الكبيرة مقبولة كذلك.
  assert.equal(
    imageKitSignatureState(`${IMAGE}?ik-t=${futureTs}&ik-s=${SIG.toUpperCase()}`, NOW),
    'valid',
  );
  // ik-t مستقبلي بلا ik-s: غائب.
  assert.equal(imageKitSignatureState(`${IMAGE}?ik-t=${futureTs}`, NOW), 'missing');
  // ik-t مستقبلي وik-s فارغ: غائب.
  assert.equal(imageKitSignatureState(`${IMAGE}?ik-t=${futureTs}&ik-s=`, NOW), 'missing');
  // ik-s أقصر من 40 خانة: غائب.
  assert.equal(
    imageKitSignatureState(`${IMAGE}?ik-t=${futureTs}&ik-s=${SIG.slice(0, 39)}`, NOW),
    'missing',
  );
  // ik-s أطول من 40 خانة: غائب.
  assert.equal(
    imageKitSignatureState(`${IMAGE}?ik-t=${futureTs}&ik-s=${SIG}0`, NOW),
    'missing',
  );
  // ik-s يحوي حرفاً غير hex: غائب.
  assert.equal(
    imageKitSignatureState(`${IMAGE}?ik-t=${futureTs}&ik-s=g${SIG.slice(1)}`, NOW),
    'missing',
  );
  // ik-s صالح وik-t غائب: غائب.
  assert.equal(imageKitSignatureState(`${IMAGE}?ik-s=${SIG}`, NOW), 'missing');
  // ik-s صالح وik-t غير رقمي: غائب.
  assert.equal(imageKitSignatureState(`${IMAGE}?ik-t=abc&ik-s=${SIG}`, NOW), 'missing');
  // ik-s صالح وik-t صفر: غائب.
  assert.equal(imageKitSignatureState(`${IMAGE}?ik-t=0&ik-s=${SIG}`, NOW), 'missing');
  // ik-s صالح وik-t سالب أو بعلامة أو كسري: غائب (ليس عدداً صحيحاً موجباً).
  assert.equal(imageKitSignatureState(`${IMAGE}?ik-t=-5&ik-s=${SIG}`, NOW), 'missing');
  assert.equal(imageKitSignatureState(`${IMAGE}?ik-t=1.5&ik-s=${SIG}`, NOW), 'missing');
  // ik-s صالح وik-t خارج نطاق safe integer: غائب.
  assert.equal(
    imageKitSignatureState(`${IMAGE}?ik-t=9007199254740992&ik-s=${SIG}`, NOW),
    'missing',
  );
  assert.equal(
    imageKitSignatureState(`${IMAGE}?ik-t=99999999999999999999&ik-s=${SIG}`, NOW),
    'missing',
  );
  // توقيع كامل منتهٍ: منتهٍ.
  assert.equal(
    imageKitSignatureState(`${IMAGE}?ik-t=${(NOW - 2_400_000) / 1000}&ik-s=${SIG}`, NOW),
    'expired',
  );
  // توقيع كامل داخل هامش التجديد: النتيجة المعتمدة حالياً (expired).
  assert.equal(
    imageKitSignatureState(`${IMAGE}?ik-t=${(NOW + 60_000) / 1000}&ik-s=${SIG}`, NOW),
    'expired',
  );
  // حدّ هامش التجديد البالغ خمس دقائق بدقة: ik-t بالثواني والمقارنة بالميلي
  // ثانية، فالطوابع هنا أعداد صحيحة بالثواني (الشكل الذي تشترطه الدالة).
  const NOW_SECONDS = NOW / 1000; // 1_700_000_000: عدد صحيح بالثواني.
  // داخل الهامش: ثانية قادمة واحدة ⇒ منتهٍ.
  assert.equal(
    imageKitSignatureState(`${IMAGE}?ik-t=${NOW_SECONDS + 1}&ik-s=${SIG}`, NOW),
    'expired',
  );
  // عند الحد تماماً: الهامش 300_000 مللي = 300 ثانية ⇒ منتهٍ.
  assert.equal(
    imageKitSignatureState(`${IMAGE}?ik-t=${NOW_SECONDS + 300}&ik-s=${SIG}`, NOW),
    'expired',
  );
  // بعد الحد بثانية واحدة ⇒ سليم.
  assert.equal(
    imageKitSignatureState(`${IMAGE}?ik-t=${NOW_SECONDS + 301}&ik-s=${SIG}`, NOW),
    'valid',
  );
  // قبيل الانتهاء بثانية ⇒ منتهٍ.
  assert.equal(
    imageKitSignatureState(`${IMAGE}?ik-t=${NOW_SECONDS - 1}&ik-s=${SIG}`, NOW),
    'expired',
  );
  // الطابع الكسري ليس ik-t صالحاً (الشكل يشترط عدداً صحيحاً): غائب لا «سليم».
  assert.equal(
    imageKitSignatureState(`${IMAGE}?ik-t=1700000300.001&ik-s=${SIG}`, NOW),
    'missing',
  );
  // فيديو: حالة الفيديو تسبق أي فحص توقيع، بلا ik-s إطلاقاً.
  assert.equal(imageKitSignatureState(VIDEO, NOW), 'video');
});

test('تصنيف التوقيع يشترط شكله لا ik-t وحده (في المصدر)', () => {
  const source = readSource('lib/mediaAccess.ts');
  // القراءة من query parameters بـURLSearchParams لا بفحص نصي جزئي.
  assert.equal(source.includes("params.get('ik-t')"), true);
  assert.equal(source.includes("params.get('ik-s')"), true);
  // ik-t: عدد صحيح موجب آمن. ik-s: 40 خانة hex.
  assert.equal(source.includes('Number.isSafeInteger(timestamp) && timestamp > 0'), true);
  assert.equal(source.includes('/^[a-f0-9]{40}$/i'), true);
  // أي شرط ناقص ⇒ غائب: لا مسار يرجع «valid» بik-t وحده.
  assert.equal(
    source.includes("if (!validTimestamp || !validSignature) return 'missing';"),
    true,
  );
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
  // الفيديو يُعاد كما هو عادةً، ويُطلب توقيعه فقط بعد تجديد قسري إثر فشل تحميله.
  assert.equal(source.includes("const forceVideoResign = state === 'video' && forcedImageKitResigns.delete(path);"), true);
  assert.equal(source.includes("if (state === 'video' && !forceVideoResign) {"), true);
  assert.equal(source.includes("const forceResign = state === 'valid' && forcedImageKitResigns.delete(path);"), true);
  assert.equal(source.includes("if (state === 'valid' && !forceResign) return readCached(key) ?? raw;"), true);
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
  assert.equal(
    source.includes("if (state === 'video' && !forceResign && !resignPending) return value;"),
    true,
  );
  // خارج الوضع الصارم: صورة بلا توقيع تبقى معروضة (أفضل جهد) فلا تتعطّل صور
  // حساب يسمح بالروابط غير الموقّعة.
  assert.equal(
    source.includes("return state === 'missing' && !IMAGEKIT_SIGNING_ENABLED && !forceResign ? value : null;"),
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

// ===== مسار التوقيع الفعلي: جلسة وfetch مزيفتان، بلا شبكة حقيقية =====

/** يركّب جلسة وfetch مزيفتين ويعيد كل شيء كما كان بعد الاختبار. */
function stubSignPath(handlers: {
  getSession?: () => unknown;
  refreshSession?: () => unknown;
  fetch?: (url: string, init: unknown) => Promise<unknown>;
}): { calls: string[]; restore: () => void } {
  const calls: string[] = [];
  const auth = supabase.auth as unknown as Record<string, unknown>;
  const originalGetSession = auth.getSession;
  const originalRefreshSession = auth.refreshSession;
  const originalFetch = globalThis.fetch;
  if (handlers.getSession) auth.getSession = handlers.getSession;
  if (handlers.refreshSession) auth.refreshSession = handlers.refreshSession;
  if (handlers.fetch) {
    globalThis.fetch = (async (input: unknown, init: unknown) => {
      calls.push(String(input));
      return handlers.fetch!(String(input), init);
    }) as unknown as typeof fetch;
  }
  return {
    calls,
    restore: () => {
      globalThis.fetch = originalFetch;
      auth.getSession = originalGetSession;
      auth.refreshSession = originalRefreshSession;
    },
  };
}

test('نجاح التجديد: غياب ik-s يصل فعلاً إلى طلب الخادم والرابط الجديد يُحفظ بلا تكرار', async () => {
  const stub = stubSignPath({
    getSession: async () => ({ data: { session: { access_token: 'test-token' } }, error: null }),
    fetch: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ url: `${IMAGE}?ik-t=4102444800&ik-s=${SIG}`, expire: 4_102_444_800 }),
    }),
  });
  const raw = 'https://ik.imagekit.io/anisocial/aani/u-renew/photo.png';
  try {
    const resolved = await resolveMediaUrl(raw);
    // غياب التوقيع وصل إلى مسار طلب التوقيع الجديد (وليس عرض الرابط كما هو).
    assert.equal(stub.calls.length, 1, 'الطلب الأول لم يصل أو تكرر');
    assert.equal(stub.calls[0].startsWith('/api/media/imagekit-sign?path='), true);
    assert.equal(
      stub.calls[0].includes(encodeURIComponent('/anisocial/aani/u-renew/photo.png')),
      true,
      'المسار ليس هو المطلوب توقيعه',
    );
    assert.equal(resolved, `${IMAGE}?ik-t=4102444800&ik-s=${SIG}`, 'الرابط الموقّع الجديد لم يُعرض');
    // طلب ثانٍ لنفس الرابط: من الذاكرة، بلا طلب توقيع مكرر.
    const again = await resolveMediaUrl(raw);
    assert.equal(stub.calls.length, 1, 'تكرار طلب التوقيع لنفس الرابط');
    assert.equal(again, resolved);
  } finally {
    stub.restore();
    forgetMediaFailure(raw);
  }
});

test('رابط ImageKit بلا توقيع بعد فشل تحميله: لا يُعاد عرضه قبل الموقّع الجديد', async () => {
  const missingRaw = 'https://ik.imagekit.io/anisocial/aani/u-missing/profile/avatar.webp';
  const fresh = `${missingRaw}?ik-t=4102444800&ik-s=${SIG}`;
  const stub = stubSignPath({
    getSession: async () => ({ data: { session: { access_token: 'test-token' } }, error: null }),
    fetch: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ url: fresh, expire: 4_102_444_800 }),
    }),
  });
  try {
    assert.equal(imageKitSignatureState(missingRaw), 'missing');
    // خارج الوضع الصارم يُعرض الرابط المخزّن أولاً (أفضل جهد).
    assert.equal(resolveMediaUrlSync(missingRaw), missingRaw);
    // فشل تحميل <img> (403 للرابط غير الموقّع): يُمسح الفشل ويُجبر طلب توقيع.
    forgetMediaFailure(missingRaw);
    assert.equal(
      resolveMediaUrlSync(missingRaw),
      null,
      'عاد الرابط غير الموقّع نفسه بعد الفشل قبل وصول الموقّع الجديد',
    );
    const resolved = await resolveMediaUrl(missingRaw);
    assert.equal(stub.calls.length, 1, 'لم يُطلب رابط موقّع من الخادم');
    assert.equal(resolved, fresh, 'لم يُعرض الرابط الموقّع الجديد');
  } finally {
    stub.restore();
    forgetMediaFailure(missingRaw);
  }
});

test('الفيديو لا يدخل مسار توقيع الصور، وغير ImageKit لا يُمسّ (صفر طلبات شبكة)', async () => {
  const stub = stubSignPath({
    fetch: async () => {
      throw new Error('لا طلب شبكة متوقع');
    },
  });
  try {
    assert.equal(await resolveMediaUrl(VIDEO), VIDEO, 'الفيديو لم يُعاد كما هو');
    assert.equal(resolveMediaUrlSync(VIDEO), VIDEO, 'الفيديو المتزامن لم يُعاد كما هو');
    assert.equal(
      resolveMediaUrlSync('https://example.test/a.png'),
      'https://example.test/a.png',
      'رابط خارجي تغيّر',
    );
    assert.equal(
      resolveMediaUrlSync('https://example.test/b.png'),
      'https://example.test/b.png',
      'رابط خارجي متزامن تغيّر',
    );
    assert.equal(stub.calls.length, 0, 'طلب شبكة غير متوقع');
  } finally {
    stub.restore();
  }
});

test('فشل تحميل فيديو ImageKit يُجدِّد توقيعه مرة واحدة ولا يعيد الرابط الفاشل', async () => {
  const fresh = `${VIDEO}?ik-t=4102444800&ik-s=${SIG}`;
  const stub = stubSignPath({
    getSession: async () => ({ data: { session: { access_token: 't' } }, error: null }),
    fetch: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ url: fresh, expire: 4_102_444_800 }),
    }),
  });
  try {
    // قبل الفشل: الفيديو يُخدم بلا توقيع ولا طلب شبكة.
    assert.equal(await resolveMediaUrl(VIDEO), VIDEO);
    assert.equal(stub.calls.length, 0);
    // بعد فشل تحميل الفيديو: يُطلب توقيع جديد بدل إعادة الرابط نفسه.
    forgetMediaFailure(VIDEO);
    assert.equal(resolveMediaUrlSync(VIDEO), null, 'أُعيد رابط الفيديو الفاشل قبل التجديد');
    assert.equal(await resolveMediaUrl(VIDEO), fresh);
    assert.equal(stub.calls.length, 1, 'لم يُطلب توقيع جديد لفيديو ImageKit');
    assert.equal(stub.calls[0].startsWith('/api/media/imagekit-sign?path='), true);
    // الموقّع الجديد يُحفظ فلا يتكرر الطلب.
    assert.equal(resolveMediaUrlSync(VIDEO), fresh);
    assert.equal(await resolveMediaUrl(VIDEO), fresh);
    assert.equal(stub.calls.length, 1);
  } finally {
    stub.restore();
    forgetMediaFailure(VIDEO);
  }
});

test('فشل التجديد (401): إعادة جلسة واحدة ثم تهدئة 30 ثانية بلا تكرار، والرابط المخزَّن خارج الوضع الصارم', async () => {
  assert.equal(isImageKitSigningEnabled(), false, 'البيئة ليست غير صارمة: النتيجة لن تثبت السياسة');
  const IMAGE2 = 'https://ik.imagekit.io/anisocial/aani/u2/cover.jpg';
  const raw = `${IMAGE2}?ik-t=${(NOW - 2_400_000) / 1000}&ik-s=${SIG}`; // منتهٍ
  let refreshCalls = 0;
  const stub = stubSignPath({
    getSession: async () => ({ data: { session: { access_token: 'stale-token' } }, error: null }),
    refreshSession: async () => {
      refreshCalls += 1;
      return { data: { session: null, user: null }, error: null };
    },
    fetch: async () => ({ ok: false, status: 401, json: async () => ({}) }),
  });
  try {
    const resolved = await resolveMediaUrl(raw);
    // فشل الصلاحية: محاولة واحدة فقط (لا سيل من الطلبات).
    assert.equal(stub.calls.length, 1, 'فشل الصلاحية أعاد الطلب');
    assert.equal(refreshCalls, 1, 'إعادة الجلسة لم تكن مرة واحدة');
    // خارج الوضع الصارم: الرابط المخزَّن كما هو (سياسة «أفضل جهد» الحالية).
    assert.equal(resolved, raw);
    // التهدئة: طلب فوري ثانٍ لا يكرر الطلب قبل انقضاء 30 ثانية.
    await resolveMediaUrl(raw);
    assert.equal(stub.calls.length, 1, 'التهدئة لم تمنع تكرار الطلب');
  } finally {
    stub.restore();
    forgetMediaFailure(raw);
  }
});

test('انتهاء المهلة/فشل الشبكة: محاولتان إضافيتان بمهلات ثم توقف وتهدئة قصيرة', async () => {
  const IMAGE3 = 'https://ik.imagekit.io/anisocial/aani/u3/post.jpg';
  const raw = `${IMAGE3}?ik-t=1700000001&ik-s=${SIG}`; // منتهٍ زمنياً (قِياساً على الوقت الحقيقي)
  const stub = stubSignPath({
    getSession: async () => ({ data: { session: { access_token: 't' } }, error: null }),
    fetch: async () => {
      throw new TypeError('fetch failed');
    },
  });
  try {
    const resolved = await resolveMediaUrl(raw);
    // محاولة أولى + محاولتان إضافيتان (400ms ثم 1500ms) ثم توقف.
    assert.equal(stub.calls.length, 3, 'عدد محاولات الفشل المؤقت ليس محدوداً');
    assert.equal(resolved, raw, 'خارج الوضع الصارم: الرابط المخزَّن بعد استنفاد المحاولات');
    // التهدئة القصيرة (5 ثوانٍ): لا تكرار فوري.
    await resolveMediaUrl(raw);
    assert.equal(stub.calls.length, 3, 'التهدئة لم تمنع تكرار الطلب');
  } finally {
    stub.restore();
    forgetMediaFailure(raw);
  }
});

test('المسار المتزامن: المنتهي لا يُعرض إطلاقاً، وغير الموقَّع يتبع الوضع غير الصارم', () => {
  assert.equal(isImageKitSigningEnabled(), false, 'البيئة ليست غير صارمة: النتيجة لن تثبت السياسة');
  // توقيع مكتمل منتهٍ: null — لا يُعرض رابط ميت لا سيما «على أنه سليم».
  assert.equal(
    resolveMediaUrlSync(`${IMAGE}?ik-t=${(NOW - 2_400_000) / 1000}&ik-s=${SIG}`),
    null,
  );
  // توقيع يقارب الانتهاء: null كذلك (داخل هامش التجديد).
  assert.equal(
    resolveMediaUrlSync(`${IMAGE}?ik-t=${(NOW + 60_000) / 1000}&ik-s=${SIG}`),
    null,
  );
  // بلا توقيع في بيئة الاختبار (غير الصارم): الرابط المخزَّن كما هو — أفضل جهد.
  const unsigned = `${IMAGE}?tr=q-auto,f-auto`;
  assert.equal(resolveMediaUrlSync(unsigned), unsigned);
});

test('المهلة تُنهي طلباً معلقاً فعلياً: وعد لا يُحلّ أبداً يُرفض بالمهلة والطلب يُلغى', async () => {
  const originalFetch = globalThis.fetch;
  const signals: AbortSignal[] = [];
  try {
    globalThis.fetch = (async (_url: unknown, init?: { signal?: AbortSignal }) => {
      if (init?.signal) signals.push(init.signal);
      // وعد معلّق فعلاً: لا استجابة ولا خطأ أبداً — الفشل لا يأتي إلا من المهلة.
      return new Promise<Response>(() => {});
    }) as unknown as typeof fetch;
    const started = Date.now();
    await assert.rejects(
      fetchWithTimeout('/api/media/imagekit-sign?path=x', { headers: {} }, 40),
      /timed out/,
    );
    // انتظار محدود انتهى بسبب المهلة (40 مللي) لا بانتظار أبدي.
    assert.ok(Date.now() - started < 2_000, 'الوعد المعلّق لم تنهِه المهلة');
    // الطلب الفعلي أُلغي عبر AbortController عند انتهاء المهلة.
    assert.equal(signals.length, 1);
    assert.equal(signals[0].aborted, true, 'AbortController لم يُلغِ الطلب');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('مهلة قراءة JSON: fetch يرد فوراً لكن الجسم المعلّق يُلغى وتبقى المحاولات والتهدئة محدودة', async () => {
  const previousTimeout = imageKitSignTimeoutMs.value;
  imageKitSignTimeoutMs.value = 40;
  const IMAGE4 = 'https://ik.imagekit.io/anisocial/aani/u4/hang-json.jpg';
  const raw = `${IMAGE4}?ik-t=1700000001&ik-s=${SIG}`;
  const signals: AbortSignal[] = [];
  const stub = stubSignPath({
    getSession: async () => ({ data: { session: { access_token: 't' } }, error: null }),
    // fetch ينجح فوراً؛ الذي يبقى معلقاً فعلياً هو قراءة/تحليل JSON.
    fetch: async (_url, init) => {
      const signal = (init as { signal?: AbortSignal } | undefined)?.signal;
      if (signal) signals.push(signal);
      return {
        ok: true,
        status: 200,
        json: () => new Promise<never>(() => {}),
      };
    },
  });
  try {
    const resolved = await resolveMediaUrl(raw);
    // محاولة أولى + محاولتان إضافيتان؛ انتهت كل واحدة بالمهلة لا برد JSON.
    assert.equal(stub.calls.length, 3, 'عدد محاولات قراءة JSON المعلّق غير محدود');
    assert.equal(signals.length, 3);
    assert.ok(signals.every(signal => signal.aborted), 'انتهاء المهلة لم يُلغِ الطلب');
    assert.equal(resolved, raw, 'الفشل المضبوط بعد المهلة غائب');
    await resolveMediaUrl(raw);
    assert.equal(stub.calls.length, 3, 'التهدئة لم تمنع تكرار الطلب');
    assert.equal(resolveMediaUrlSync(raw), null, 'ذاكرة تحمل نتيجة طلب فشل');
  } finally {
    imageKitSignTimeoutMs.value = previousTimeout;
    stub.restore();
    forgetMediaFailure(raw);
  }
});

test('نتيجة طلب قديم متأخرة لا تستبدل ذاكرة طلب أحدث', async () => {
  const IMAGE6 = 'https://ik.imagekit.io/anisocial/aani/u6/late-success.jpg';
  const raw = `${IMAGE6}?ik-t=1700000001&ik-s=${SIG}`;
  const LATE_URL = `${IMAGE6}?ik-t=1000&ik-s=${SIG}`;
  const FRESH_URL = `${IMAGE6}?ik-t=4102444800&ik-s=${SIG}`;
  let oldFetchStarted!: () => void;
  const oldStarted = new Promise<void>(resolve => { oldFetchStarted = resolve; });
  let releaseOld!: (response: unknown) => void;
  const oldResponse = new Promise<unknown>(resolve => { releaseOld = resolve; });
  const stub = stubSignPath({
    getSession: async () => ({ data: { session: { access_token: 't' } }, error: null }),
    fetch: async () => {
      if (stub.calls.length === 1) {
        oldFetchStarted();
        return oldResponse;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ url: FRESH_URL, expire: 4_102_444_800 }),
      };
    },
  });
  try {
    const stale = resolveMediaUrl(raw);
    await oldStarted;
    forgetMediaFailure(raw);
    assert.equal(await resolveMediaUrl(raw), FRESH_URL);
    releaseOld({
      ok: true,
      status: 200,
      json: async () => ({ url: LATE_URL, expire: 4_102_444_800 }),
    });
    await stale;
    assert.equal(resolveMediaUrlSync(raw), FRESH_URL, 'النتيجة القديمة استبدلت ذاكرة الأحدث');
    assert.equal(await resolveMediaUrl(raw), FRESH_URL);
    assert.equal(stub.calls.length, 2, 'النتيجة المخزنة للأحدث طلبت توقيعاً إضافياً');
  } finally {
    stub.restore();
    forgetMediaFailure(raw);
  }
});

test('فشل طلب قديم بعد نجاح الأحدث لا يكتب تهدئة ولا يمسح نتيجة الأحدث أو يكرر نفسه', async () => {
  const IMAGE5 = 'https://ik.imagekit.io/anisocial/aani/u5/late.jpg';
  const raw = `${IMAGE5}?ik-t=1700000001&ik-s=${SIG}`;
  const FRESH_URL = `${IMAGE5}?ik-t=4102444800&ik-s=${SIG}`;
  const NEXT_URL = `${IMAGE5}?ik-t=4102444801&ik-s=${SIG}`;
  const baseNow = Date.now();
  let oldFetchStarted!: () => void;
  const oldStarted = new Promise<void>(resolve => { oldFetchStarted = resolve; });
  let releaseOld!: (response: unknown) => void;
  const oldResponse = new Promise<unknown>(resolve => { releaseOld = resolve; });
  const originalNow = Date.now;
  const stub = stubSignPath({
    getSession: async () => ({ data: { session: { access_token: 't' } }, error: null }),
    fetch: async (_url, _init) => {
      if (stub.calls.length === 1) {
        oldFetchStarted();
        return oldResponse;
      }
      if (stub.calls.length === 2) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ url: FRESH_URL, expire: Math.floor((baseNow + 6 * 60 * 1000) / 1000) }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ url: NEXT_URL, expire: 4_102_444_800 }),
      };
    },
  });
  try {
    const stale = resolveMediaUrl(raw);
    await oldStarted; // تأكد أن الطلب القديم دخل الشبكة قبل استبداله.
    forgetMediaFailure(raw);
    assert.equal(await resolveMediaUrl(raw), FRESH_URL, 'الطلب الأحدث لم ينجح');
    assert.equal(resolveMediaUrlSync(raw), FRESH_URL, 'نتيجة الأحدث لم تُحفظ بالذاكرة');

    // اجعل رابط الأحدث داخل هامش التجديد دون انتهاء تهدئة محتملة؛ بذلك لا
    // تخفي الذاكرة تهدئة كتبها الطلب القديم خطأً بعد فشل HTTP 400.
    Date.now = () => baseNow + 2 * 60 * 1000;
    releaseOld({ ok: false, status: 400, json: async () => ({}) });
    await stale;
    Date.now = originalNow;
    assert.equal(resolveMediaUrlSync(raw), FRESH_URL, 'فشل القديم أزال نتيجة الأحدث');

    Date.now = () => baseNow + 2 * 60 * 1000;
    assert.equal(await resolveMediaUrl(raw), NEXT_URL, 'فشل القديم كتب تهدئة تمنع طلباً جديداً');
    assert.equal(stub.calls.length, 3, 'الطلب القديم أعاد المحاولة أو الطلب الجديد مُنع');
  } finally {
    Date.now = originalNow;
    stub.restore();
    forgetMediaFailure(raw);
  }
});

test('نتيجة طلب تخزين قديم متأخرة لا تكتب الذاكرة ولا تحذف طلباً أحدث', async () => {
  // نفس السباق في مسار التخزين: `forgetMediaFailure` يستبدل الطلب الجاري، فلا
  // يكتب القديم رابطاً متأخراً بعد رابط الأحدث ولا يحذف مدخله الجاري.
  const STORAGE_URL =
    'https://auqqqwfjxrxizlmeweka.supabase.co/storage/v1/object/public/aani-media/u9/cover.png';
  const FRESH_SIGNED = `${STORAGE_URL}?token=fresh-signature`;
  const LATE_SIGNED = `${STORAGE_URL}?token=late-signature`;
  let calls = 0;
  let onFirstStarted!: () => void;
  const firstStarted = new Promise<void>(resolve => { onFirstStarted = resolve; });
  let releaseFirst!: (url: string) => void;
  const firstResult = new Promise<string>(resolve => { releaseFirst = resolve; });

  const storage = supabase.storage as unknown as { from: unknown };
  const originalFrom = storage.from;
  storage.from = () => ({
    createSignedUrl: async () => {
      calls += 1;
      if (calls === 1) {
        onFirstStarted();
        return { data: { signedUrl: await firstResult }, error: null };
      }
      return { data: { signedUrl: FRESH_SIGNED }, error: null };
    },
  });
  try {
    const stale = resolveMediaUrl(STORAGE_URL);
    await firstStarted; // الطلب القديم دخل الشبكة فعلاً قبل استبداله.
    forgetMediaFailure(STORAGE_URL);
    assert.equal(await resolveMediaUrl(STORAGE_URL), FRESH_SIGNED, 'الطلب الأحدث لم ينجح');
    assert.equal(calls, 2, 'الطلب القديم منع الأحدث أو كرر نفسه');
    assert.equal(resolveMediaUrlSync(STORAGE_URL), FRESH_SIGNED, 'نتيجة الأحدث لم تُحفظ');

    releaseFirst(LATE_SIGNED);
    assert.equal(await stale, null, 'الطلب القديم رجع رابطاً بعد استبداله');
    assert.equal(
      resolveMediaUrlSync(STORAGE_URL),
      FRESH_SIGNED,
      'الطلب القديم استبدل ذاكرة الأحدث',
    );

    // لو حذف الطلب القديم مدخل `pendingRequests` بلا حارس لانفتح طلب ثالث
    // هنا: طلب توقيع لا حاجة له بعد ذاكرة الأحدث السليمة.
    assert.equal(await resolveMediaUrl(STORAGE_URL), FRESH_SIGNED);
    assert.equal(calls, 2, 'الطلب القديم حذف طلباً أحدث فطُلب توقيع ثالث');
  } finally {
    storage.from = originalFrom;
    forgetMediaFailure(STORAGE_URL);
  }
});


test('مهلة طلب التخزين المعلّق: تنتهي المهلة فلا يبقى resolveMediaUrl معلقاً، والمحاولات محدودة', async () => {
  const previousTimeout = storageSignTimeoutMs.value;
  storageSignTimeoutMs.value = 40;
  const STORAGE_URL =
    'https://auqqqwfjxrxizlmeweka.supabase.co/storage/v1/object/public/aani-media/u8/hang.png';
  let calls = 0;
  const storage = supabase.storage as unknown as { from: unknown };
  const originalFrom = storage.from;
  storage.from = () => ({
    createSignedUrl: () => {
      calls += 1;
      // وعد معلّق فعلاً: لا استجابة ولا خطأ أبداً — الفشل لا يأتي إلا من المهلة.
      return new Promise(() => {});
    },
  });
  try {
    const started = Date.now();
    const resolved = await resolveMediaUrl(STORAGE_URL);
    // انتظار محدود انتهى بالمهلة (40 مللي، ثم إعادة واحدة، ثم 40 مللي) لا بانتظار أبدي.
    assert.ok(Date.now() - started < 2_000, 'الوعد المعلّق لم تنهِه المهلة');
    // فشل التوقيع لا يتحول إلى رابط عام: null، لا رابط مخزَّن ولا رابط عام.
    assert.equal(resolved, null, 'فشل التوقيع أعاد رابطاً');
    // محاولة أولى + إعادة واحدة فقط — لا تكرار بلا حدود.
    assert.equal(calls, 2, 'عدد المحاولات ليس محدوداً');
  } finally {
    storage.from = originalFrom;
    storageSignTimeoutMs.value = previousTimeout;
    forgetMediaFailure(STORAGE_URL);
  }
});

test('نتيجة طلب تخزين متأخرة بعد انتهاء المهلة لا تُحفظ ولا تُفسد نتيجة أحدث', async () => {
  const previousTimeout = storageSignTimeoutMs.value;
  storageSignTimeoutMs.value = 40;
  const STORAGE_URL =
    'https://auqqqwfjxrxizlmeweka.supabase.co/storage/v1/object/public/aani-media/u10/late.png';
  const FRESH_SIGNED = `${STORAGE_URL}?token=fresh-signature`;
  const LATE_SIGNED = `${STORAGE_URL}?token=late-signature`;
  let calls = 0;
  let resolveFirst!: (value: unknown) => void;
  const firstResult = new Promise<unknown>(resolve => { resolveFirst = resolve; });
  let resolveSecond!: (value: unknown) => void;
  const secondResult = new Promise<unknown>(resolve => { resolveSecond = resolve; });
  const storage = supabase.storage as unknown as { from: unknown };
  const originalFrom = storage.from;
  storage.from = () => ({
    createSignedUrl: async () => {
      calls += 1;
      if (calls === 1) return firstResult;
      if (calls === 2) return secondResult;
      return { data: { signedUrl: FRESH_SIGNED }, error: null };
    },
  });
  try {
    // الطلب القديم ينتهي بالمهلة في المحاولتين (يبقى الوعدان معلّقين فعلاً): null.
    assert.equal(await resolveMediaUrl(STORAGE_URL), null, 'الطلب القديم لم ينتهِ بالمهلة');
    assert.equal(calls, 2);
    // طلب أحدث ينجح ويُحفظ رابطه في الذاكرة.
    assert.equal(await resolveMediaUrl(STORAGE_URL), FRESH_SIGNED, 'الطلب الأحدث لم ينجح');
    assert.equal(calls, 3);
    assert.equal(resolveMediaUrlSync(STORAGE_URL), FRESH_SIGNED, 'نتيجة الأحدث لم تُحفظ');
    // النتيجة المتأخرة للطلب القديم تصل بعد انتهاء المهلة: لا تكتب في الذاكرة.
    resolveFirst({ data: { signedUrl: LATE_SIGNED }, error: null });
    resolveSecond({ data: { signedUrl: LATE_SIGNED }, error: null });
    await new Promise(resolve => setTimeout(resolve, 0));
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(
      resolveMediaUrlSync(STORAGE_URL),
      FRESH_SIGNED,
      'النتيجة المتأخرة استبدلت ذاكرة الأحدث',
    );
    // الذاكرة السليمة للأحدث تمنع طلباً رابعاً بلا حاجة.
    assert.equal(await resolveMediaUrl(STORAGE_URL), FRESH_SIGNED);
    assert.equal(calls, 3, 'النتيجة المتأخرة أعادت الطلب أو كتبت ذاكرة');
  } finally {
    storage.from = originalFrom;
    storageSignTimeoutMs.value = previousTimeout;
    forgetMediaFailure(STORAGE_URL);
  }
});

test('مسار التخزين يُحدّ طلب createSignedUrl بمهلة (في المصدر)', () => {
  const source = readSource('lib/mediaAccess.ts');
  // الطلب نفسه داخل withTimeout بمهلة storageSignTimeoutMs — لا انتظار بلا حد.
  assert.equal(source.includes('await withTimeout('), true);
  assert.equal(
    source.includes('createSignedUrl(ref.path, SIGNED_URL_TTL_SECONDS),'),
    true,
  );
  assert.equal(source.includes('storageSignTimeoutMs.value'), true);
  assert.equal(source.includes('export const STORAGE_SIGN_TIMEOUT_MS = 8_000;'), true);
});

test('الطلب المتزامن للمسار نفسه لا يُكرر توقيع ImageKit', async () => {
  const raw = 'https://ik.imagekit.io/anisocial/aani/u-concurrent/photo.png';
  let release!: (response: unknown) => void;
  const pending = new Promise<unknown>(resolve => { release = resolve; });
  const stub = stubSignPath({
    getSession: async () => ({ data: { session: { access_token: 't' } }, error: null }),
    fetch: async () => pending,
  });
  try {
    const first = resolveMediaUrl(raw);
    const second = resolveMediaUrl(raw);
    // لا طلب ثانٍ قبل حلول الأول: الطلب الجاري نفسه يُعاد استخدامه.
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(stub.calls.length, 1, 'توقيع المسار نفسه طُلب مرتين بالتوازي');
    const signed = `${raw}?ik-t=4102444800&ik-s=${SIG}`;
    release({ ok: true, status: 200, json: async () => ({ url: signed, expire: 4_102_444_800 }) });
    assert.equal(await first, signed);
    assert.equal(await second, signed);
    assert.equal(stub.calls.length, 1, 'التوقيع المتزامن تكرر بعد الحلول');
  } finally {
    stub.restore();
    forgetMediaFailure(raw);
  }
});

test('الرابط المخزّن الصالح يُعرض بلا طلب توقيع جديد', async () => {
  const stored = `${IMAGE}?ik-t=4102444800&ik-s=${SIG}&tr=q-auto,f-auto`;
  assert.equal(imageKitSignatureState(stored), 'valid');
  const stub = stubSignPath({
    getSession: async () => {
      throw new Error('لا جلسة متوقعة لرابط مخزّن صالح');
    },
    fetch: async () => {
      throw new Error('لا طلب شبكة متوقع لرابط مخزّن صالح');
    },
  });
  try {
    assert.equal(resolveMediaUrlSync(stored), stored);
    assert.equal(await resolveMediaUrl(stored), stored);
    assert.equal(stub.calls.length, 0, 'رابط مخزّن صالح طُلب توقيعه من جديد');
  } finally {
    stub.restore();
    forgetMediaFailure(stored);
  }
});
