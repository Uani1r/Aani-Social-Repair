/*
 * حراسة عرض المنشورات ووسائطها بعد إرجاع التركيب العادي (بلا Keep-Alive).
 *
 * الخلل الذي تمنعه: صفحات كانت تبقى مركّبة ومخفية (display: none) ووسائطها
 * موقوفة، فكانت المنشورات والصور والفيديو والريلز تختفي بعد التنقل بين التبويبات.
 * الإصلاح: الصفحة تُفك عند مغادرتها وتُركّب من جديد عند العودة، وكل وسائطها
 * تُنشأ معها — فالحارس هنا يمنع عودة:
 *   - تسجيل الصفحات في نظام Keep-Alive (`usePageKeepAlive` و`KeepAliveRoute`)،
 *   - الإيقاف المحلي بحسب جذر صفحة مخفية (`pauseMediaInPage` و`data-keepalive-page`).
 *
 * ويُثبت ما يجب أن يبقى في مسار الوسائط نفسه:
 *   - الصورة لا تُخفى إن فشل توقيعها: تبقى مساحة محايدة مرئية مع ضغطة إعادة
 *     محاولة، ولا رجوع إلى رابط مخزّن ميت بدل الصورة،
 *   - فيديو المنشور يوقف نفسه عند خروجه من العرض بدل تعليق وسائط التغذية كلها.
 *
 * اختبار مصدر ثابت، بلا متصفح. التغطية الحقيقية في المتصفح:
 *   - tests/browser/post-rendering.spec.ts: المكوّنات الحقيقية (FeedPostCard
 *     لنص وصورة وفيديو، وReelSlide للريلز) تُركَّب وتُعاد بعد التنقل.
 *   - tests/browser/route-lifecycle.spec.ts: الصفحات الحقيقية داخل App.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import test from 'node:test';

const SRC_ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (path: string): string => readFileSync(join(SRC_ROOT, path), 'utf8');

test('FeedPage and ReelsPage mount normally and never join a keep-alive registry', () => {
  for (const [page, path] of [
    ['feed', 'pages/FeedPage.tsx'],
    ['reels', 'pages/ReelsPage.tsx'],
  ] as const) {
    const source = read(path);

    assert.doesNotMatch(
      source,
      /usePageKeepAlive\s*\(/,
      `${page}: the page must not register in a keep-alive registry`,
    );
    assert.doesNotMatch(
      source,
      /pauseMediaInPage\s*\(/,
      `${page}: the page must not pause media by page root`,
    );
    assert.doesNotMatch(
      source,
      /data-keepalive-page/,
      `${page}: no hidden page root may come back`,
    );
    // الصفحة تُركّب عند الدخول وتُفك عند الخروج: تحميل المنشورات في الصفحة نفسها.
    assert.match(
      source,
      /usePosts\s*\(/,
      `${page}: the page must load its posts when it mounts`,
    );
  }
});

test('App mounts pages through a plain Switch and never through KeepAliveRoute', () => {
  const source = read('App.tsx');

  assert.doesNotMatch(source, /KeepAliveRoute/, 'pages must not be wrapped in KeepAliveRoute');
  assert.doesNotMatch(source, /clearKeepAliveState/, 'no keep-alive state may be cleared on sign-out');
  assert.match(source, /<Switch>/, 'pages must be mounted through a plain Wouter Switch');
  assert.match(source, /<Route path="\/feed">/, 'the feed must be a plain route again');
  assert.match(source, /<Route path="\/reels">/, 'reels must be a plain route again');
});

test('activeVideo keeps no keep-alive page root query and no per-page pause', () => {
  const source = read('lib/activeVideo.ts');

  assert.doesNotMatch(
    source,
    /data-keepalive-page/,
    'no hidden page root may be queried for media',
  );
  assert.doesNotMatch(
    source,
    /export function pauseMediaInPage\s*\(/,
    'there is no page root to pause, so no per-page pause may exist',
  );
  assert.doesNotMatch(
    source,
    /export function resolveKeepAliveRoot\s*\(/,
    'there is no page root to resolve, so no keep-alive root lookup may exist',
  );
});

test('ReelsPage starts the viewing session and saves the scroll in React effects', () => {
  const source = read('pages/ReelsPage.tsx');

  // جلسة عرض جديدة لكل تركيب (كل دخول إلى الريلز) — في أثر لا في الرسم.
  assert.match(
    source,
    /useEffect\(\(\) => \{\s*startReelsViewingSession\(\);/,
    'the reels viewing session must start in an effect, once per mount',
  );
  assert.doesNotMatch(
    source,
    /viewingSessionStartedRef/,
    'the viewing session must never be started during render',
  );
  // حفظ موضع التمرير عند مغادرة الشاشة في أثر التنظيف، ويُستعاد عند العودة.
  assert.match(
    source,
    /useEffect\(\(\) => \(\) => \{/,
    'the scroll position must be saved in a cleanup effect',
  );
  assert.match(
    source,
    /saveReelsScrollPosition\s*\(/,
    'the scroll position must be saved for the account',
  );
});

test('PostVideoPreview does not suspend media when a post leaves the viewport', () => {
  const source = read('components/PostVideoPreview.tsx');

  assert.doesNotMatch(
    source,
    /suspendBackgroundMedia\s*\(/,
    'a post video must not suspend all feed media on its own',
  );
  assert.match(
    source,
    /IntersectionObserver/,
    'the post video must pause itself when it leaves the viewport',
  );
});

test('PostImagePreview shows the signed media URL and never builds a public one', () => {
  const source = read('components/PostImagePreview.tsx');

  // التوقيع وحده مصدر العرض: لا رابط مخزّن ميت بدل الصورة عند فشل التوقيع.
  assert.match(source, /resolveMediaUrl\(src\)/, 'the signed URL is the only source');
  assert.match(source, /resolveMediaUrlSync\(src\)/, 'a ready signed URL shows without a wait');
  assert.doesNotMatch(source, /absoluteSrc/, 'no dead stored URL may be kept as a fallback');
  assert.doesNotMatch(
    source,
    /getPublicUrl/,
    'the feed image must never build a public storage URL',
  );
  // الفشل مرئي: مساحة محايدة وضغطة إعادة محاولة تطلب توقيعاً جديداً.
  assert.match(source, /data-aani-media-state="failed"/, 'a failed image must stay visible');
  assert.match(source, /\[nonce, setNonce\] = useState/, 'a retry asks for a new signed URL');
});

test('الصور خارج مجال العرض تُحمَّل كسولاً والصور الأولية والريل النشط بلا تأخير', () => {
  // PostImagePreview: loading="lazy" افتراضاً، وتمرير eager للصورة الظاهرة.
  const preview = read('components/PostImagePreview.tsx');
  assert.match(preview, /loading = 'lazy'/);
  assert.match(preview, /loading=\{loading\}/);
  // بطاقة الخلاصة: أول صورة (الصورة الأولية) eager وبقية الشرائح lazy.
  const feedCard = read('components/FeedPostCard.tsx');
  assert.match(feedCard, /eagerFirstImage = false/);
  assert.match(feedCard, /loading=\{eagerFirstImage && i === 0 \? 'eager' : 'lazy'\}/);
  const feedPage = read('pages/FeedPage.tsx');
  assert.match(feedPage, /eagerFirstImage=\{index === 0\}/);
  // لا يقتصر التأخير على تنزيل الصورة؛ يجب تأخير طلب التوقيع أيضاً.
  assert.match(preview, /new IntersectionObserver/);
  assert.match(preview, /rootMargin: '400px 0px'/);
  assert.match(preview, /if \(loading === 'eager'\)/);
  // الريل النشط: صورته لا تنتظر التحميل الكسول.
  const reel = read('components/ReelSlide.tsx');
  assert.doesNotMatch(reel, /loading="lazy"/);
  // رسائل المحادثة: الصورة والغلاف الكسولان يبقيان lazy كما هما.
  assert.match(read('components/ChatImageMessage.tsx'), /loading="lazy"/);
  const video = read('components/ChatVideoMessage.tsx');
  assert.match(video, /poster=\{poster \?\? undefined\}/);
  assert.match(video, /<SignedImage src=\{payload\.posterUrl\} alt="معاينة الفيديو" loading="lazy" \/>/);
  // عنصر الفيديو في الرسالة لا يحمل src قبل ضغط المستخدم: لا تنزيل تلقائي للأصل.
  const videoTag = video.slice(video.indexOf('<video'), video.indexOf('/>', video.indexOf('<video')));
  assert.doesNotMatch(videoTag, /\bsrc=/);
});

test('غلاف فيديو ImageKit مصغرة /ik-thumbnail.jpg بلا طلب الملف الأصلي', async () => {
  const { getImageKitVideoThumbnailUrl } = await import('./postMedia');
  const video = 'https://ik.imagekit.io/anisocial/aani/u1/clip.mp4?tr=x#t=1';
  const thumb = getImageKitVideoThumbnailUrl(video);
  assert.equal(thumb, 'https://ik.imagekit.io/anisocial/aani/u1/clip.mp4/ik-thumbnail.jpg');
  // الريل يستخدم المصغر كغلاف (poster) ويوقّع الغلاف عبر useMediaUrl نفسه.
  const reel = read('components/ReelSlide.tsx');
  assert.match(reel, /getImageKitVideoThumbnailUrl\(post\.media_url\)/);
  assert.match(reel, /const signedStillUrl = useMediaUrl\(videoStillUrl\);/);
  assert.match(reel, /poster=\{signedStillUrl \|\| undefined\}/);
});
