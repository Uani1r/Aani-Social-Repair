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

const APP_ROOT = fileURLToPath(new URL('..', import.meta.url));
const readSource = (relative: string): string => readFileSync(`${APP_ROOT}${relative}`, 'utf8');

const stage = readSource('components/story/StoryMediaStage.tsx');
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
});

test('شريط القصص وصورة صاحب القصة: مسار موقّع وإعادة محاولة محدودة ثم الأيقونة الافتراضية', () => {
  // صورة صاحب القصة في الشريط تمر عبر Avatar، وAvatar يوقّع ويعيد مرة واحدة فقط.
  assert.equal(strip.includes('<Avatar profile={firstStory.author} extraLarge />'), true, 'صورة صاحب القصة لم تعد عبر Avatar');
  assert.equal(avatar.includes('useMediaUrl(profile?.avatar_url, retryCount)'), true, 'Avatar لا يستخدم مسار الوسائط الموقّع');
  assert.equal(avatar.includes('if (retryCount === 0)'), true, 'إعادة المحاولة في Avatar غير محدودة');
  assert.equal(avatar.includes('forgetMediaFailure(profile?.avatar_url)'), true, 'Avatar لا يمسح الرابط الفاشل');
  assert.equal(avatar.includes('<DefaultAvatar'), true, 'الأيقونة الافتراضية غائبة بعد الفشل');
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
