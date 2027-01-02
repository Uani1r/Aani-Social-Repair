/**
 * عرض القصص وأبرز القصص — اختبار مركّز على مسارات الوسائط المعيبة.
 *
 * يثبت:
 *  1. صورة القصة تمر عبر SignedImage (توقيع + إعادة محاولة واحدة بعد مسح
 *     الرابط الفاشل)، ولا يُستبدل فرعها بفرع القصة النصية أثناء الانتظار/الفشل.
 *  2. فيديو القصة يمر عبر SignedVideo بالمرجع نفسه، ويُعلن جاهزية المؤقت عند
 *     loadeddata/playing أو بعد فشل المحاولة الثانية فقط — لا metadata وحدها
 *     ولا عند أول خطأ قبل إعادة المحاولة.
 *  3. الملصق الصوري يمر عبر SignedImage مع الحفاظ على أبعاده الطبيعية.
 *  4. SignedImage/SignedVideo يعيدان المحاولة مرة واحدة فقط، ولا يعيدان الرابط
 *     الفاشل نفسه.
 *  5. أبرز القصص (المعاينة، عارض الأرشيف، عارض المجموعة) تستخدم المكوّنين
 *     الموقّعين أنفسهما، وصوت القصة يجدد توقيعه مرة واحدة عند فشل التحميل فقط.
 *  6. طبقات العرض والتفاعل والتنقل والقصة النصية لم تتغير، وقواعد التوقيع
 *     الصارمة لم تُخفَّف.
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
import { isInstantAutoplayRejection } from '@/lib/instantAudio';
import { supabase } from '@/lib/supabase';

const APP_ROOT = fileURLToPath(new URL('..', import.meta.url));
const readSource = (relative: string): string => readFileSync(`${APP_ROOT}${relative}`, 'utf8');

const stage = readSource('components/story/StoryMediaStage.tsx');
const storyViewer = readSource('components/StoryViewer.tsx');
const editor = readSource('components/StoryCreationEditor.tsx');
const storyHeader = readSource('components/story/StoryHeader.tsx');
const storyProgressBar = readSource('components/story/StoryProgressBar.tsx');
const sticker = readSource('components/StoryImageSticker.tsx');
const highlights = readSource('components/ProfileHighlightsManager.tsx');
const storiesBar = readSource('components/StoriesBar.tsx');
const signedMedia = readSource('components/SignedMedia.tsx');
const avatar = readSource('components/Avatar.tsx');
const strip = readSource('components/stories/StoriesStrip.tsx');
const mediaAccess = readSource('lib/mediaAccess.ts');
const branchHasNoPreventDefault = (source: string): boolean => !source.includes('preventDefault');

test('صورة القصة تستخدم SignedImage بدل <img> عادي', () => {
  assert.match(
    stage,
    /import \{ SignedImage, SignedVideo \} from '@\/components\/SignedMedia';/,
    'SignedImage/SignedVideo غير مستوردين في StoryMediaStage',
  );
  assert.equal(stage.includes('<img'), false, 'ما زال هناك <img> عادي في StoryMediaStage');
  assert.equal(stage.includes('<SignedImage'), true, 'فرع الصورة لا يستخدم SignedImage');
  assert.equal(stage.includes('useMediaUrl'), false, 'ما زال StoryMediaStage يعتمد على useMediaUrl وحده');
  // الصورة تُمرَّر من media_url المخزّن ليعيد SignedImage طلب التوقيع عند الفشل،
  // لا من رابط محسوب في الأعلى قد يكون رابطاً فاشلاً محفوظاً.
  assert.match(
    stage,
    /<SignedImage\s+src=\{currentStory\.media_url\}/,
    'SignedImage لا يأخذ src من currentStory.media_url',
  );
  // فرع الصورة لا يُحرس بنتيجة useMediaUrl: الانتظار/الفشل يعرضهما SignedImage.
  const imageIndex = stage.indexOf('<SignedImage');
  const videoIndex = stage.search(/<SignedVideo\s/);
  assert.ok(videoIndex > -1 && imageIndex > videoIndex, 'ترتيب فرعي الفيديو والصورة تغيّر');
  assert.match(
    stage,
    /\) : currentStory\.media_url \? \(\s*<SignedImage/,
    'فرع الصورة ما زال مشروطاً بحلّ الرابط بدل وجود media_url',
  );
});

test('سمات الصورة والفيديو والفلتر والتحويلات لم تتغير', () => {
  const imageStart = stage.indexOf('<SignedImage');
  const imageEnd = stage.indexOf('textOnlyCanvas', imageStart);
  assert.ok(imageStart > -1 && imageEnd > imageStart, 'فرع الصورة غير موجود');
  const imageBranch = stage.slice(imageStart, imageEnd);
  assert.equal(imageBranch.includes('className="absolute inset-0 block h-full w-full object-cover object-center"'), true, 'الصورة لا تُعرض بملء مساحة العارض كما في المعاينة');
  assert.equal(imageBranch.includes('object-contain'), false, 'ما زالت الصورة تستخدم object-contain فتظهر أصغر من المعاينة');
  assert.equal(imageBranch.includes('filter: currentStoryFilter.css'), true, 'فلتر الصورة تغيّر');
  assert.equal(imageBranch.includes('transform: mediaTransformCss'), true, 'تحويل الصورة تغيّر');
  assert.equal(imageBranch.includes("transformOrigin: 'center'"), true, 'نقطة أصل التحويل تغيّرت');
  assert.equal(imageBranch.includes('onLoad={() => onMediaReady?.(currentStory.id)}'), true, 'onLoad لا يعلن جاهزية الصورة');
  assert.equal(imageBranch.includes("'[story image] تعذر تحميل صورة القصة:'"), true, 'تحذير فشل الصورة غائب');
  assert.equal(branchHasNoPreventDefault(imageBranch), true, 'onError يلغي الحدث فيعطّل إعادة المحاولة');
  assert.equal(imageBranch.includes('onFinalError={() => onMediaReady?.(currentStory.id)}'), true, 'فشل الصورة النهائي لا يعلن الجاهزية');
  assert.equal(imageBranch.includes('onUnavailable={() => onMediaReady?.(currentStory.id)}'), true, 'فشل توقيع الصورة لا يعلن الجاهزية');

  assert.equal(imageBranch.includes('blur'), false, 'أُضيفت خلفية مموّهة خلف صورة القصة');
  const videoStart = stage.search(/<SignedVideo\s/);
  const videoEnd = stage.indexOf('textOnlyCanvas', videoStart);
  assert.ok(videoStart > -1 && videoEnd > videoStart, 'فرع الفيديو غير موجود');
  const videoBranch = stage.slice(videoStart, videoEnd);
  assert.equal(videoBranch.includes('blur'), false, 'أُضيفت خلفية مموّهة خلف فيديو القصة');
  assert.equal(videoBranch.includes('videoRef={storyVideoRef}'), true, 'مرجع الفيديو تغيّر');
  assert.equal(videoBranch.includes('src={currentStory.media_url}'), true, 'رابط الفيديو لا يأخذ القيمة المخزّنة');
  for (const handler of ['onLoadedMetadata', 'onTimeUpdate', 'onLoadedData', 'onPlaying', 'onEnded', 'onError', 'onFinalError', 'onUnavailable']) {
    assert.equal(videoBranch.includes(handler), true, `معالج الفيديو ${handler} غائب`);
  }
  assert.equal(videoBranch.includes('playsInline'), true, 'playsInline للفيديو غائب');
  assert.equal(videoBranch.includes('className="absolute inset-0 block h-full w-full object-cover object-center"'), true, 'الفيديو لا يُعرض بملء مساحة العارض كما في المعاينة');
  assert.equal(videoBranch.includes('object-contain'), false, 'ما زال الفيديو يستخدم object-contain فيظهر أصغر من المعاينة');
  // أول فشل يُسجَّل فقط؛ إعلان الجاهزية لا يقع إلا عند الفشل النهائي.
  const videoErrorStart = videoBranch.indexOf('onError={event => {');
  const videoErrorEnd = videoBranch.indexOf('onFinalError=', videoErrorStart);
  assert.ok(videoErrorStart > -1 && videoErrorEnd > videoErrorStart, 'ترتيب onError/onFinalError تغيّر');
  assert.equal(
    videoBranch.slice(videoErrorStart, videoErrorEnd).includes('onMediaReady'),
    false,
    'onError يعلن الجاهزية قبل إعادة المحاولة',
  );
  assert.equal(videoBranch.includes('<video'), false, 'عاد <video> العادي بدل SignedVideo');
});

test('الوسيط يملأ مساحة الستوري وأبرز القصص كما في المعاينة خلف شريط التقدم وبيانات صاحب القصة', () => {
  // حاوية الوسيط تملأ الشاشة، والصورة/الفيديو داخلها يملآنها بـobject-cover
  // تماماً كما في معاينة المحرر بلا فراغات ولا تصغير غير مقصود.
  assert.equal(stage.includes('className="absolute inset-0 z-0 flex h-full w-full items-center justify-center overflow-hidden bg-zinc-950"'), true, 'حاوية الوسيط لا تملأ مساحة العرض في الخلفية');
  assert.equal(stage.split('<SignedImage').length - 1, 1, 'صورة القصة لم تعد طبقة وسيط واحدة');
  assert.equal(stage.split('<SignedVideo').length - 1, 1, 'فيديو القصة لم يعد طبقة وسيط واحدة');
  assert.equal(stage.includes('backgroundImage'), false, 'أُضيفت خلفية للوسيط في عارض الستوري');
  assert.equal(stage.split('object-cover object-center').length - 1, 2, 'أُضيف وسيط ثانٍ أو خلفية مموّهة خلف الصورة/الفيديو');
  // الصورة والفيديو: الملء الكامل للحاوية بـcover مطابقةً لمعاينة المحرر.
  assert.equal(stage.includes('absolute inset-0 block h-full w-full object-cover object-center'), true, 'أبعاد الوسيط لا تطابق المعاينة');
  // في العارض العادي: الوسيط يُرسم أولاً، ثم شريط التقدم ثم الاسم والصورة فوقه.
  const mediaIndex = storyViewer.indexOf('<StoryMediaStage');
  const progressIndex = storyViewer.indexOf('<StoryProgressBar');
  const headerIndex = storyViewer.indexOf('<StoryHeader');
  assert.ok(mediaIndex > -1 && progressIndex > mediaIndex && headerIndex > progressIndex, 'ترتيب طبقات الوسيط والتقدم والاسم تغيّر');
  assert.equal(storyProgressBar.includes('absolute inset-x-2 z-30 flex gap-1 px-1'), true, 'شريط التقدم لم يعد طبقة علوية');
  assert.equal(storyProgressBar.includes("top: 'calc(0.5rem + env(safe-area-inset-top))'"), true, 'شريط التقدم لا يحترم safe-area-inset-top');
  const storyHeaderClassMatch = storyHeader.match(/className="([^"]*\bstory-viewer-header\b[^"]*)"/);
  assert.ok(storyHeaderClassMatch, 'حاوية رأس الستوري لا تستخدم story-viewer-header');
  const storyHeaderClasses = storyHeaderClassMatch[1].split(/\s+/);
  assert.equal(storyHeaderClasses.includes('absolute'), true, 'طبقة اسم صاحب القصة لم تعد absolute');
  assert.equal(storyHeaderClasses.includes('inset-x-0'), true, 'طبقة اسم صاحب القصة لم تعد inset-x-0');
  assert.equal(storyHeaderClasses.includes('z-30'), true, 'طبقة اسم صاحب القصة لم تعد z-30');
  assert.equal(storyHeaderClassMatch[1].includes('bg-gradient-to-b from-black/80 via-black/40 to-transparent'), true, 'تدرج التعتيم الأسود لطبقة اسم صاحب القصة تغيّر');
  assert.equal(storyHeader.includes("top: 'calc(1.5rem + env(safe-area-inset-top))'"), true, 'اسم صاحب القصة لا يحترم safe-area-inset-top');
  assert.equal(storyHeader.includes('>Avatar<') || storyHeader.includes('<Avatar '), true, 'صورة صاحب القصة غابت عن الطبقة العلوية');
  // عارض أبرز القصص: الوسيط خلف الطبقات، والتقدم والاسم فوقه.
  const viewerStart = highlights.indexOf('export function ProfileHighlightViewer');
  assert.ok(viewerStart > -1, 'عارض أبرز القصص غير موجود');
  const viewer = highlights.slice(viewerStart);
  // نفحص عنصري الوسيط الفعليين (SignedImage/SignedVideo الذين يعرضان story.media_url)
  // فقط، دون أغلفة المجموعات أو الصور المصغرة أو معاينات التحرير.
  const viewerVideoStart = viewer.indexOf('<SignedVideo');
  const viewerVideoEnd = viewer.indexOf('/>', viewerVideoStart);
  assert.ok(viewerVideoStart > -1 && viewerVideoEnd > viewerVideoStart, 'فيديو القصة في عارض أبرز القصص غير موجود');
  const viewerVideo = viewer.slice(viewerVideoStart, viewerVideoEnd + 2);
  assert.equal(viewerVideo.includes('src={story.media_url}'), true, 'فيديو عارض أبرز القصص لا يعرض story.media_url');
  assert.equal(viewerVideo.includes('className="absolute inset-0 z-0 block h-full w-full object-cover object-center"'), true, 'فيديو أبرز القصص لا يطابق المعاينة');
  assert.equal(viewerVideo.includes('object-contain'), false, 'ما زال فيديو أبرز القصص يستخدم object-contain فيظهر أصغر من المعاينة');
  const viewerImageStart = viewer.indexOf('<SignedImage');
  const viewerImageEnd = viewer.indexOf('/>', viewerImageStart);
  assert.ok(viewerImageStart > -1 && viewerImageEnd > viewerImageStart, 'صورة القصة في عارض أبرز القصص غير موجودة');
  const viewerImage = viewer.slice(viewerImageStart, viewerImageEnd + 2);
  assert.equal(viewerImage.includes('src={story.media_url}'), true, 'صورة عارض أبرز القصص لا تعرض story.media_url');
  assert.equal(viewerImage.includes('className="absolute inset-0 z-0 block h-full w-full object-cover object-center"'), true, 'صورة أبرز القصص لا تطابق المعاينة');
  assert.equal(viewerImage.includes('object-contain'), false, 'ما زالت صورة أبرز القصص تستخدم object-contain فتظهر أصغر من المعاينة');
  assert.equal(viewer.includes('backgroundImage'), false, 'أُضيفت خلفية للوسيط في أبرز القصص');
  assert.equal(viewer.includes('pointer-events-none absolute inset-x-0 top-0 z-10 h-40 bg-gradient-to-b from-black/70 via-black/25 to-transparent'), true, 'تدرج التعتيم العلوي في أبرز القصص تغيّر');
  assert.equal(viewer.includes('absolute inset-x-2 z-30 flex gap-1 px-1'), true, 'شريط تقدم أبرز القصص ليس فوق الوسيط');
  assert.equal(viewer.includes("top: 'calc(0.5rem + env(safe-area-inset-top))'"), true, 'شريط تقدم أبرز القصص لا يحترم safe-area-inset-top');
  assert.equal(viewer.includes('absolute inset-x-0 z-40 flex items-center justify-between px-4'), true, 'طبقة اسم صاحب الملف الشخصي في أبرز القصص تغيّرت');
  assert.equal(viewer.includes("top: 'calc(env(safe-area-inset-top, 44px) + 22px)'"), true, 'اسم صاحب الملف الشخصي في أبرز القصص لا يحترم safe-area-inset-top');
});

test('معاينة المحرر قبل النشر تستخدم object-cover للصورة والفيديو', () => {
  // المعاينة هي المرجع: العارض بعد النشر يجب أن يطابقها لا أن يخالفها.
  assert.equal(
    editor.split('className="h-full w-full object-cover"').length - 1,
    2,
    'معاينة الصورة والفيديو في المحرر لم تعودا object-cover',
  );
  assert.match(
    editor,
    /<video[\s\S]{0,900}data-story-media="true"[\s\S]{0,200}className="h-full w-full object-cover"/,
    'فيديو معاينة المحرر لا يستخدم object-cover',
  );
  assert.match(
    editor,
    /<img[\s\S]{0,900}data-story-media="true"[\s\S]{0,200}className="h-full w-full object-cover"/,
    'صورة معاينة المحرر لا تستخدم object-cover',
  );
});

test('StoryMediaStage لا يعطّل إعادة محاولة SignedImage أو SignedVideo', () => {
  assert.equal(stage.includes('preventDefault'), false, 'StoryMediaStage يلغي حدث فشل الوسيط فيمنع إعادة المحاولة');
  assert.equal(
    stage.split('onMediaReady?.(currentStory.id)').length - 1,
    7,
    'عدد نداءات onMediaReady تغيّر (فيديو loadeddata/playing/final/unavailable + صورة load/final/unavailable)',
  );
});

test('SignedImage وSignedVideo يعيدان محاولة واحدة محدودة بعد مسح الرابط الفاشل', () => {
  // SignedImage
  assert.equal(signedMedia.includes('autoRetriedRef.current = true;'), true, 'حارس إعادة محاولة الصورة غائب');
  assert.equal(signedMedia.includes('forgetMediaFailure(src);'), true, 'مسح الرابط الفاشل غائب');
  assert.equal(signedMedia.includes('setNonce(value => value + 1);'), true, 'إعادة الطلب غير موجودة');
  assert.equal(signedMedia.includes('if (autoRetriedRef.current) {'), true, 'إعادة محاولة الصورة غير محدودة');
  assert.equal(signedMedia.includes('onFinalError?.(event);'), true, 'الصورة لا تعلن الفشل النهائي');
  // SignedVideo
  const videoStart = signedMedia.indexOf('function SignedVideoImmediate');
  const videoEnd = signedMedia.indexOf('\nexport function SignedVideo', videoStart);
  assert.ok(videoStart > -1, 'SignedVideoImmediate غير موجود');
  assert.ok(videoEnd > videoStart, 'نهاية SignedVideoImmediate غير موجودة');
  const videoSource = signedMedia.slice(videoStart, videoEnd);
  assert.equal(videoSource.includes('videoRetriedRef'), true, 'حارس إعادة محاولة الفيديو غائب');
  assert.equal(videoSource.includes('if (videoRetriedRef.current) {'), true, 'إعادة محاولة الفيديو غير محدودة');
  assert.equal(videoSource.includes('forgetMediaFailure(src);'), true, 'الفيديو لا يمسح الرابط الفاشل');
  assert.equal(videoSource.includes('onFinalError?.(event);'), true, 'الفيديو لا يعلن الفشل النهائي');
  // metadata وحدها لا تصفّر حارس الفيديو ولا تُعلن النجاح.
  assert.equal(videoSource.includes('onLoadedMetadata'), false, 'metadata أصبحت دليل نجاح للفيديو');
  assert.equal(videoSource.includes('onLoadedData={event => {'), true, 'جاهزية الفيديو عند first frame غائبة');
  assert.equal(videoSource.includes('onPlaying={event => {'), true, 'جاهزية الفيديو عند التشغيل غائبة');
  // حالة الانتظار/الفشل في الصورة ظاهرة ومعلنة.
  assert.equal(signedMedia.includes('MEDIA_PENDING_PLACEHOLDER'), true, 'بديل الانتظار غائب');
  assert.equal(signedMedia.includes('MEDIA_FAILED_PLACEHOLDER'), true, 'بديل الفشل غائب');
  assert.equal(signedMedia.includes('mediaDisplayState(url, settled)'), true, 'حالة العرض لا تفرّق بين الانتظار والفشل');
  assert.equal(signedMedia.includes('data-aani-media-state="pending"'), true, 'حالة الانتظار غير معلنة');
  assert.equal(signedMedia.includes('data-aani-media-state="failed"'), true, 'حالة الفشل غير معلنة');
});

test('onError في SignedImage ينادي المستدعي ثم يقرر إعادة المحاولة', () => {
  const errorStart = signedMedia.indexOf('onError={event => {');
  assert.ok(errorStart > -1, 'معالج onError غائب في SignedImage');
  const errorBlock = signedMedia.slice(errorStart, signedMedia.indexOf('}}', errorStart));
  const callerIndex = errorBlock.indexOf('rest.onError?.(event);');
  const guardIndex = errorBlock.indexOf('if (event.defaultPrevented) return;');
  const retryIndex = errorBlock.indexOf('forgetMediaFailure(src);');
  assert.ok(callerIndex > -1 && guardIndex > callerIndex && retryIndex > guardIndex, 'ترتيب onError وإعادة المحاولة تغيّر');
});

test('ملصق الصورة يمر عبر SignedImage دون تغيير أبعاده الطبيعية', () => {
  assert.match(sticker, /import \{ SignedImage \} from '@\/components\/SignedMedia';/);
  assert.equal(sticker.includes('<img'), false, 'ما زال الملصق <img> عادي');
  assert.equal(sticker.includes('<SignedImage'), true, 'الملصق لا يستخدم SignedImage');
  assert.equal(sticker.includes("event.currentTarget.dataset.aaniMediaState !== 'ready'"), true, 'بديل الانتظار يغيّر أبعاد الملصق');
  assert.equal(sticker.includes('setImageNaturalSize({ width: naturalWidth, height: naturalHeight })'), true, 'أبعاد الملصق الطبيعية غائبة');
  for (const preserved of ['width: `${imageWidth}px`', 'height: `${imageHeight}px`', 'sticker.cropScale', 'sticker.cropX', 'sticker.cropY']) {
    assert.equal(sticker.includes(preserved), true, `خاصية الملصق ${preserved} تغيّرت`);
  }
});

test('أبرز القصص: المعاينات والعارض والصور والفيديو تستخدم المكوّنين الموقّعين', () => {
  // HighlightMediaPreview
  const previewStart = highlights.indexOf('function HighlightMediaPreview');
  const previewEnd = highlights.indexOf('function mediaPreview', previewStart);
  assert.ok(previewStart > -1 && previewEnd > previewStart, 'HighlightMediaPreview غير موجود');
  const preview = highlights.slice(previewStart, previewEnd);
  assert.equal(preview.includes('<SignedVideo'), true, 'فيديو المعاينة لا يستخدم SignedVideo');
  assert.equal(preview.includes('<SignedImage'), true, 'صورة المعاينة لا تستخدم SignedImage');
  assert.equal(preview.includes('useMediaUrl'), false, 'المعاينة ما زالت تعتمد على useMediaUrl وحدها');
  // عارض أبرز القصص
  const viewerStart = highlights.indexOf('export function ProfileHighlightViewer');
  assert.ok(viewerStart > -1, 'عارض أبرز القصص غير موجود');
  const viewer = highlights.slice(viewerStart);
  assert.equal(viewer.includes('<SignedVideo'), true, 'عارض المجموعة لا يستخدم SignedVideo');
  assert.equal(viewer.includes('<SignedImage'), true, 'عارض المجموعة لا يستخدم SignedImage');
  assert.equal(viewer.includes('useMediaUrl'), false, 'عارض المجموعة ما زال يعتمد على useMediaUrl');
  // لا يُعلن الفيديو جاهزاً عند metadata وحدها، بل عند first frame/playing.
  const metadataStart = viewer.indexOf('onLoadedMetadata={event => {');
  const metadataEnd = viewer.indexOf('onLoadedData=', metadataStart);
  assert.ok(metadataStart > -1 && metadataEnd > metadataStart, 'معالج metadata في العارض غائب');
  assert.equal(viewer.slice(metadataStart, metadataEnd).includes('setMediaReadyStoryId'), false, 'metadata تعلن جاهزية الفيديو');
  assert.equal(viewer.includes('onFinalError={() => {'), true, 'العارض لا يحسم فشل الفيديو النهائي');
  // عارض معاينة الأرشيف يستخدم المكوّنين نفسيهما ولا يبدأ المؤقت عند metadata.
  assert.equal(highlights.includes('archivePreviewMediaUrl'), false, 'ما زال رابط الأرشيف المحسوب مستخدماً');
  assert.equal(highlights.includes('onLoadedData={handleStoryVideoReady}'), true, 'معاينة الأرشيف لا تنتظر first frame');
  assert.equal(highlights.includes('onPlaying={handleStoryVideoReady}'), true, 'معاينة الأرشيف لا تعالج التشغيل');
  assert.equal(highlights.includes('onFinalError={handleStoryVideoError}'), true, 'معاينة الأرشيف لا تحسم الفشل النهائي');
  assert.equal(highlights.includes('onUnavailable={handleStoryVideoError}'), true, 'معاينة الأرشيف لا تحسم فشل التوقيع');
});

test('صوت القصة: تجديد مرة واحدة عند فشل التحميل فقط وليس رفض autoplay', () => {
  assert.equal(isInstantAutoplayRejection({ name: 'NotAllowedError' }), true);
  assert.equal(isInstantAutoplayRejection({ name: 'AbortError' }), true);
  assert.equal(isInstantAutoplayRejection({ name: 'NotSupportedError' }), false);
  assert.equal(isInstantAutoplayRejection(null), false);
  assert.equal(isInstantAutoplayRejection('error'), false);

  const effectStart = storiesBar.indexOf('const playResolvedSound');
  const effectEnd = storiesBar.indexOf('}, [currentStory, storySoundUrl]);', effectStart);
  assert.ok(effectStart > -1 && effectEnd > effectStart, 'مسار تشغيل صوت القصة غير موجود');
  const soundEffect = storiesBar.slice(effectStart, effectEnd);
  assert.equal(soundEffect.includes('isInstantAutoplayRejection(error)'), true, 'رفض autoplay يُعامل فشلاً في الرابط');
  assert.equal(soundEffect.includes('forgetMediaFailure(storySoundUrl);'), true, 'المسار لا يمسح الرابط الصوتي الفاشل');
  assert.equal(soundEffect.includes('resolveMediaUrl(storySoundUrl)'), true, 'المسار لا يعيد توقيع الصوت');
  assert.equal(soundEffect.includes('playResolvedSound(retryUrl, false)'), true, 'إعادة التشغيل بعد التجديد غير محدودة');
  assert.equal(storiesBar.includes('let retriedSound = false;'), true, 'حارس المحاولة الواحدة غائب');
  assert.equal(soundEffect.includes('playInstant(signedUrl'), true, 'المشغّل الموحّد لم يُستخدم');
  assert.equal(soundEffect.includes('trim,'), true, 'الاقتصاص الزمني للصوت تغيّر');
  assert.equal(soundEffect.includes('loop: true'), true, 'تكرار الصوت تغيّر');
});

test('طبقات العرض والتفاعل والتنقل والقصة النصية لم تتغير', () => {
  // فلتر القصة وطبقة تغطيته.
  assert.equal(stage.includes('currentStoryFilterOverlay && ('), true, 'طبقة تغطية الفلتر غائبة');
  assert.equal(stage.includes('mixBlendMode: currentStoryFilterOverlay.blend'), true, 'دمج تغطية الفلتر تغيّر');
  // طبقات النص والرسم والملصقات المتحركة حسب المؤقت.
  assert.equal(stage.includes('currentStory.timed_texts.map((timedText, index) => {'), true, 'حلقة الطبقات الموقّتة تغيّرت');
  assert.equal(stage.includes('<StoryDrawingLayer'), true, 'طبقة الرسم غائبة');
  assert.equal(stage.includes('<StoryImageSticker'), true, 'طبقة ملصق الصورة غائبة');
  assert.equal(stage.includes('{textLayer.text}'), true, 'طبقة النص غائبة');
  assert.equal(stage.includes('drawStoryStroke'), true, 'رسم الخطوط تغيّر');
  // فرع القصة النصية مستقل عن جاهزية الصورة/الفيديو.
  const textStart = stage.indexOf('const textOnlyCanvas');
  const textEnd = stage.indexOf('useEffect(', textStart);
  assert.ok(textStart > -1 && textEnd > textStart, 'فرع القصة النصية غير موجود');
  const textBranch = stage.slice(textStart, textEnd);
  assert.equal(textBranch.includes('visibleTextLayers'), true, 'طبقات النص غابت عن القصة النصية');
  assert.equal(textBranch.includes('currentStory.caption'), true, 'وصف القصة النصية غاب');
  assert.equal(textBranch.includes('canvasStyle?.background'), true, 'خلفية القصة النصية تغيّرت');
  assert.equal(textBranch.includes('aani-story-anim-'), true, 'تحريك القصة النصية تغيّر');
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

test('فيديو ImageKit بعد فشل التحميل يُجدَّد توقيعه مرة واحدة ولا يُعاد الرابط الفاشل', async () => {
  const video = 'https://ik.imagekit.io/anisocial/aani/u-story-video/clip.mp4';
  const fresh = `${video}?ik-t=4102444800&ik-s=a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0`;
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
    // الفيديو العادي لا يُوقَّع استباقياً ولا يطلب شبكة.
    assert.equal(resolveMediaUrlSync(video), video);
    assert.equal(await resolveMediaUrl(video), video);
    assert.equal(calls.length, 0, 'الفيديو العادي طلب توقيعاً بلا فشل');
    // فشل تحميل الفيديو: يُمسح الرابط الفاشل ويُطلب توقيع جديد بدل إعادته.
    forgetMediaFailure(video);
    assert.equal(resolveMediaUrlSync(video), null, 'المسار المتزامن أعاد رابط الفيديو الفاشل');
    const resolved = await resolveMediaUrl(video);
    assert.equal(calls.length, 1, 'لم يُطلب توقيع جديد لفيديو ImageKit بعد فشله');
    assert.equal(calls[0].startsWith('/api/media/imagekit-sign?path='), true, 'طلب التوقيع لم يصل إلى الموقّع');
    assert.equal(resolved, fresh, 'الفيديو لم يحصل على الرابط الموقّع الجديد');
    assert.notEqual(resolved, video, 'أُعيد رابط الفيديو الفاشل نفسه');
    // بعد النجاح يُحفظ الموقّع ولا يتكرر الطلب.
    assert.equal(resolveMediaUrlSync(video), fresh);
    assert.equal(await resolveMediaUrl(video), fresh);
    assert.equal(calls.length, 1, 'تكرر طلب التوقيع بعد نجاحه');
  } finally {
    globalThis.fetch = originalFetch;
    auth.getSession = originalGetSession;
    forgetMediaFailure(video);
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
