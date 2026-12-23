/**
 * عرض صورة القصة على Android — اختبار مركّز على الخلل المكتشف.
 *
 * الخلل: StoryMediaStage كان يعرض صورة القصة عبر `useMediaUrl` + `<img>` عادي
 * ويحرس العرض كله بنتيجة `useMediaUrl`. فحين لم يصل التوقيع بعد (أو فشل) كان
 * يُعرض فرع القصة النصية مكان الصورة، وعند فشل تحميل رابط موقّع (منتهٍ/قديم في
 * ذاكرة Android WebView) لم يكن هناك أي مسح للرابط الفاشل ولا إعادة محاولة
 * محدودة — خلافاً لـ SignedImage المستخدم في بقية الوسائط.
 *
 * الاختبار يثبت أن الصورة الآن تمر عبر SignedImage (طلب توقيع + حالة انتظار/
 * فشل + إعادة محاولة واحدة بعد forgetMediaFailure)، وأن الفيديو والفلاتر
 * والتحويلات والمؤقت وطبقات النص والرسم لم تتغير، وأن مسار Avatar المحدود
 * لإعادة المحاولة باقٍ في شريط القصص، وأن قواعد التوقيع الصارمة لم تُخفَّف.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import {
  forgetMediaFailure,
  imageKitSignatureState,
  resolveMediaUrl,
  resolveMediaUrlSync,
} from '@/lib/mediaAccess';
import { supabase } from '@/lib/supabase';

const APP_ROOT = fileURLToPath(new URL('..', import.meta.url));
const readSource = (relative: string): string => readFileSync(`${APP_ROOT}${relative}`, 'utf8');

const stage = readSource('components/story/StoryMediaStage.tsx');
const branchHasNoPreventDefault = (source: string): boolean => !source.includes('preventDefault');
const signedMedia = readSource('components/SignedMedia.tsx');
const avatar = readSource('components/Avatar.tsx');
const strip = readSource('components/stories/StoriesStrip.tsx');
const mediaAccess = readSource('lib/mediaAccess.ts');

test('صورة القصة تستخدم SignedImage بدل <img> عادي', () => {
  assert.match(
    stage,
    /import \{ SignedImage \} from '@\/components\/SignedMedia';/,
    'SignedImage غير مستورد في StoryMediaStage',
  );
  assert.equal(stage.includes('<img'), false, 'ما زال هناك <img> عادي في StoryMediaStage');
  assert.equal(stage.includes('<SignedImage'), true, 'فرع الصورة لا يستخدم SignedImage');
  // الصورة تُمرَّر من media_url المخزّن ليعيد SignedImage طلب التوقيع عند الفشل،
  // لا من الرابط المحسوب في الأعلى (الذي قد يكون رابطاً فاشلاً محفوظاً).
  assert.match(
    stage,
    /<SignedImage\s+src=\{currentStory\.media_url\}/,
    'SignedImage لا يأخذ src من currentStory.media_url',
  );
  // فرع الصورة لا يُحرس بنتيجة useMediaUrl: الانتظار/الفشل يعرضهما SignedImage.
  const imageIndex = stage.indexOf('<SignedImage');
  const videoIndex = stage.search(/<video\s+ref=/);
  assert.ok(videoIndex > -1 && imageIndex > videoIndex, 'ترتيب فرعي الفيديو والصورة تغيّر');
  assert.match(
    stage,
    /\) : currentStory\.media_url \? \(\s*<SignedImage/,
    'فرع الصورة ما زال مشروطاً بنتيجة useMediaUrl بدل وجود media_url',
  );
  // useMediaUrl باقٍ لرابط الفيديو فقط.
  assert.equal(
    stage.split('useMediaUrl(currentStory.media_url)').length - 1,
    1,
    'useMediaUrl لم يعد يُستدعى مرة واحدة للفيديو',
  );
});

test('سمات الصورة وانتقال القصة والفلاتر والتحويلات لم تتغير', () => {
  const imageStart = stage.indexOf('<SignedImage');
  const imageEnd = stage.indexOf('textOnlyCanvas', imageStart);
  assert.ok(imageStart > -1 && imageEnd > imageStart, 'فرع الصورة غير موجود');
  const imageBranch = stage.slice(imageStart, imageEnd);
  assert.equal(imageBranch.includes('className="h-full w-full object-contain"'), true, 'نسبة object-contain تغيّرت');
  assert.equal(imageBranch.includes('filter: currentStoryFilter.css'), true, 'فلتر الصورة تغيّر');
  assert.equal(imageBranch.includes('transform: mediaTransformCss'), true, 'تحويل الصورة تغيّر');
  assert.equal(imageBranch.includes("transformOrigin: 'center'"), true, 'نقطة أصل التحويل تغيّرت');
  // المؤقت يتقدم عند نجاح الصورة وعند فشلها كما كان.
  assert.equal(imageBranch.includes('onLoad={() => onMediaReady?.(currentStory.id)}'), true, 'onLoad لا يعلن جاهزية الوسيط');
  assert.equal(imageBranch.includes("'[story image] تعذر تحميل صورة القصة:'"), true, 'تحذير فشل الصورة غائب');
  assert.equal(branchHasNoPreventDefault(imageBranch), true, 'onError يلغي الحدث فيعطّل إعادة المحاولة');
  assert.equal(imageBranch.includes('onMediaReady?.(currentStory.id)'), true, 'onError لا يعلن جاهزية الوسيط');
  // الفيديو كما هو بلا SignedVideo ولا تغيير في أحداثه.
  const videoStart = stage.search(/<video\s+ref=/);
  const videoEnd = stage.indexOf('textOnlyCanvas', videoStart);
  assert.ok(videoStart > -1 && videoEnd > videoStart, 'فرع الفيديو غير موجود');
  const videoBranch = stage.slice(videoStart, videoEnd);
  assert.equal(videoBranch.includes('src={storyMediaUrl}'), true, 'رابط الفيديو تغيّر');
  for (const handler of ['onLoadedMetadata', 'onTimeUpdate', 'onLoadedData', 'onPlaying', 'onEnded', 'onError']) {
    assert.equal(videoBranch.includes(handler), true, `معالج الفيديو ${handler} غائب`);
  }
  assert.equal(videoBranch.includes('playsInline'), true, 'playsInline للفيديو غائب');
  assert.equal(stage.includes('SignedVideo'), false, 'أُدخل SignedVideo على الفيديو بلا حاجة');
});

test('SignedImage يعيد محاولة واحدة محدودة ويمسح الرابط الفاشل من الذاكرة', () => {
  assert.equal(signedMedia.includes('autoRetriedRef.current = true;'), true, 'حارس إعادة المحاولة غائب');
  assert.equal(signedMedia.includes('forgetMediaFailure(src);'), true, 'مسح الرابط الفاشل غائب');
  assert.equal(signedMedia.includes('setNonce(value => value + 1);'), true, 'إعادة الطلب غير موجودة');
  assert.equal(signedMedia.includes('if (event.defaultPrevented || autoRetriedRef.current) return;'), true, 'إعادة المحاولة غير محدودة');
  // حالة الانتظار والفشل تعرضان بديلاً ظاهراً بدل صورة مكسورة، وليس قصة نصية.
  assert.equal(signedMedia.includes('MEDIA_PENDING_PLACEHOLDER'), true, 'بديل الانتظار غائب');
  assert.equal(signedMedia.includes('MEDIA_FAILED_PLACEHOLDER'), true, 'بديل الفشل غائب');
  assert.equal(signedMedia.includes('mediaDisplayState(url, settled)'), true, 'حالة العرض لا تفرّق بين الانتظار والفشل');
  assert.equal(signedMedia.includes('data-aani-media-state="pending"'), true, 'حالة الانتظار غير معلنة');
  assert.equal(signedMedia.includes('data-aani-media-state="failed"'), true, 'حالة الفشل غير معلنة');
});

test('onError في StoryMediaStage لا يعطّل إعادة المحاولة داخل SignedImage', () => {
  // SignedImage ينادي onError الخاص بالمستدعي أولاً ثم يقرر إعادة المحاولة،
  // فلا يُلغى السلوك ما لم يوقف المستدعي الحدث صراحةً.
  const errorStart = signedMedia.indexOf('onError={event => {');
  assert.ok(errorStart > -1, 'معالج onError غائب في SignedImage');
  const errorBlock = signedMedia.slice(errorStart, signedMedia.indexOf('}}', errorStart));
  const callerIndex = errorBlock.indexOf('rest.onError?.(event);');
  const guardIndex = errorBlock.indexOf('if (event.defaultPrevented || autoRetriedRef.current) return;');
  const retryIndex = errorBlock.indexOf('forgetMediaFailure(src);');
  assert.ok(callerIndex > -1 && guardIndex > callerIndex && retryIndex > guardIndex, 'ترتيب onError وإعادة المحاولة تغيّر');
  // وStoryMediaStage لا يلغي الحدث ولا يمنع إعادة المحاولة ولا يخفي الصورة.
  assert.equal(stage.includes('preventDefault'), false, 'StoryMediaStage يلغي حدث فشل الصورة فيمنع إعادة المحاولة');
  assert.equal(
    stage.split('onMediaReady?.(currentStory.id)').length - 1,
    5,
    'عدد نداءات onMediaReady تغيّر (فيديو onLoadedData/onPlaying/onError + صورة onLoad/onError)',
  );
});

test('طبقات العرض والتفاعل والتنقل لم تتغير', () => {
  // فلتر القصة وطبقة تغطيته.
  assert.equal(stage.includes('currentStoryFilterOverlay && ('), true, 'طبقة تغطية الفلتر غائبة');
  assert.equal(stage.includes('mixBlendMode: currentStoryFilterOverlay.blend'), true, 'دمج تغطية الفلتر تغيّر');
  // طبقات النص والرسم والملصقات المتحركة حسب المؤقت.
  assert.equal(stage.includes('currentStory.timed_texts.map((timedText, index) => {'), true, 'حلقة الطبقات الموقّتة تغيّرت');
  assert.equal(stage.includes('<StoryDrawingLayer'), true, 'طبقة الرسم غائبة');
  assert.equal(stage.includes('<StoryImageSticker'), true, 'طبقة ملصق الصورة غائبة');
  assert.equal(stage.includes('{textLayer.text}'), true, 'طبقة النص غائبة');
  assert.equal(stage.includes('drawStoryStroke'), true, 'رسم الخطوط تغيّر');
  // شريط الوصف ومناطق التنقل واللمس.
  assert.equal(stage.includes('showUI && currentStory.caption && currentStory.media_url'), true, 'شريط الوصف تغيّر');
  assert.equal(stage.includes('onClick={onNextStory}'), true, 'منطقة القصة التالية غائبة');
  assert.equal(stage.includes('onClick={onPreviousStory}'), true, 'منطقة القصة السابقة غائبة');
  assert.equal(stage.includes('onClick={onToggleShowUI}'), true, 'منطقة إظهار الواجهة غائبة');
  assert.equal(stage.includes('onPauseChange(true)') && stage.includes('onPauseChange(false)'), true, 'إيقاف المؤقت عند اللمس تغيّر');
});

test('شريط القصص وصورة صاحب القصة: مسار موقّع وإعادة محاولة محدودة ثم الأيقونة الافتراضية', () => {
  // صورة صاحب القصة في الشريط تمر عبر Avatar، وAvatar يوقّع ويعيد مرة واحدة فقط.
  assert.equal(strip.includes('<Avatar profile={firstStory.author} extraLarge />'), true, 'صورة صاحب القصة لم تعد عبر Avatar');
  assert.equal(avatar.includes('useMediaUrl(profile?.avatar_url, retryCount)'), true, 'Avatar لا يستخدم مسار الوسائط الموقّع');
  assert.equal(avatar.includes('if (retryCount === 0)'), true, 'إعادة المحاولة في Avatar غير محدودة');
  assert.equal(avatar.includes('forgetMediaFailure(profile?.avatar_url)'), true, 'Avatar لا يمسح الرابط الفاشل');
  assert.equal(avatar.includes('<DefaultAvatar'), true, 'الأيقونة الافتراضية غائبة بعد الفشل');
});

test('فشل تحميل رابط موقّع صالح زمنياً يطلب توقيعاً جديداً فعلياً لا نفس الرابط', async () => {
  const image = 'https://ik.imagekit.io/anisocial/aani/u-story-retry/photo.png';
  const sig = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0';
  const validRaw = `${image}?ik-t=${Math.floor(Date.now() / 1000) + 3600}&ik-s=${sig}`;
  const fresh = `${image}?ik-t=4102444800&ik-s=${sig}`;
  const auth = supabase.auth as unknown as Record<string, unknown>;
  const originalGetSession = auth.getSession;
  const originalFetch = globalThis.fetch;
  const calls: string[] = [];
  auth.getSession = async () => ({ data: { session: { access_token: 't' } }, error: null });
  globalThis.fetch = (async (input: unknown) => {
    calls.push(String(input));
    return { ok: true, status: 200, json: async () => ({ url: fresh, expire: 4_102_444_800 }) };
  }) as unknown as typeof fetch;
  try {
    assert.equal(imageKitSignatureState(validRaw), 'valid', 'الرابط المخزّن ليس صالحاً زمنياً في هذا الاختبار');
    // قبل فشل التحميل: الرابط الصالح يُعرض بلا أي طلب توقيع.
    assert.equal(resolveMediaUrlSync(validRaw), validRaw);
    assert.equal(calls.length, 0, 'طلب توقيع بلا سبب');
    // فشل تحميل <img>: SignedImage ينادي forgetMediaFailure ثم يزيد nonce.
    forgetMediaFailure(validRaw);
    // المسار المتزامن لا يعيد الرابط الفاشل نفسه، فتنتقل الصورة إلى الانتظار.
    assert.equal(
      resolveMediaUrlSync(validRaw),
      null,
      'المسار المتزامن سيعيد الرابط الفاشل نفسه فلا يتغير src ولا يُعاد التحميل',
    );
    // المحاولة الفعلية تطلب توقيعاً جديداً من الخادم وتعيد رابطاً مختلفاً.
    const resolved = await resolveMediaUrl(validRaw);
    assert.equal(calls.length, 1, 'لم يُرسل طلب توقيع جديد بعد فشل التحميل');
    assert.equal(calls[0].startsWith('/api/media/imagekit-sign?path='), true, 'لم يُطلب الموقّع من الخادم');
    assert.equal(resolved, fresh, 'المحاولة لم تعرض الرابط الموقّع الجديد');
    assert.notEqual(resolved, validRaw, 'المحاولة أعادت الرابط الفاشل نفسه');
    // التنزيل التالي من الذاكرة: لا طلب إضافي ولا حلقة إعادة محاولة.
    assert.equal(await resolveMediaUrl(validRaw), fresh);
    assert.equal(calls.length, 1, 'تكرر طلب التوقيع بعد نجاحه');
  } finally {
    globalThis.fetch = originalFetch;
    auth.getSession = originalGetSession;
  }
});

test('قواعد التوقيع الصارمة لم تُخفَّف', () => {
  // لا رجوع إلى رابط عام عند فشل التوقيع الإلزامي.
  assert.equal(
    mediaAccess.includes('const onFailure = IMAGEKIT_SIGNING_ENABLED ? null : raw;'),
    true,
    'فشل التوقيع الإلزامي صار يعيد الرابط المخزّن',
  );
  // ik-t/ik-s لا يُحذفان ثم يُعاد استعمال الرابط كصالح؛ الحذف في stripImageKitSignature للرفع فقط.
  assert.equal(
    mediaAccess.split("parsed.searchParams.delete('ik-t')").length - 1,
    1,
    'حذف ik-t خارج stripImageKitSignature',
  );
  assert.equal(
    mediaAccess.split("parsed.searchParams.delete('ik-s')").length - 1,
    1,
    'حذف ik-s خارج stripImageKitSignature',
  );
  // الروابط المحلية blob/data لا تمر عبر طلب توقيع.
  assert.equal(mediaAccess.includes('if (!/^https?:\\/\\//i.test(value)) return null;'), true, 'تصنيف ImageKit يقبل روابط غير http');
  // لا تجاوز لبوابة القراءة في الخادم.
  assert.equal(stage.includes('imagekit-sign'), false, 'طلب التوقيع انتقل إلى الواجهة');
});
