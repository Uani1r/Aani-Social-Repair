/*
 * اختبارات نطاق وسائط الصفحة — تمنع عودة خلل Keep-Alive في PR #168:
 * إخفاء صفحة لم يكن يجوز أن يوقف وسائط الصفحة الظاهرة، ولا يوقف الريلز.
 *
 * تُثبت سلوكاً حقيقياً (بلا متصفح):
 *   - resolveKeepAliveRoot يجد جذر الصفحة بالمعرّف الفعلي الذي يضعه App.tsx
 *     (`feed` و`reels`، لا `/feed` و`/reels`)، ولا شيء إن غاب الجذر،
 *   - pauseMediaInPage يوقف وسائط الصفحة المخفية وحدها، ولا يمسّ غيرها،
 *   - pauseMediaWithin يحرّر تسجيل فيديو الصفحة المخفية كي تعمل الصفحة الظاهرة،
 *   - ولاختبارات مصدرية: لا تعليق عام من الصفحات، والصور لا تُخفى.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import test from 'node:test';

import {
  claimActiveVideo,
  pauseMediaInPage,
  pauseMediaWithin,
  resolveKeepAliveRoot,
} from './activeVideo';

const SRC_ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (path: string): string => readFileSync(join(SRC_ROOT, path), 'utf8');

const KEEP_ALIVE_ATTRIBUTE = /data-keepalive-page="([^"]+)"/;

/** مستند وهمي: يختار الجذر بالمعرّف داخل `data-keepalive-page` فقط. */
function fakeDocument(roots: Record<string, unknown>) {
  const selectors: string[] = [];
  const documentLike = {
    querySelector: (selector: string) => {
      selectors.push(selector);
      const match = KEEP_ALIVE_ATTRIBUTE.exec(selector);
      return match ? roots[match[1]] ?? null : null;
    },
  };
  return { documentLike: documentLike as unknown as Document, selectors };
}

/** جذر وهمي حقيقي: `contains` يختبر احتواء العنصر فعلاً. */
function fakeRoot(media: unknown[]) {
  return {
    contains: (element: unknown) => media.includes(element),
    querySelectorAll: () => media,
  } as unknown as Element;
}

/** وسائط وهمية تسجّل إيقافها. */
function fakeMediaLog() {
  const paused: string[] = [];
  const media = (name: string) => ({
    isConnected: true,
    paused: false,
    pause() {
      paused.push(name);
    },
  });
  return { paused, media };
}

test('resolveKeepAliveRoot finds the page root by the App.tsx id (feed, not /feed)', () => {
  const feedRoot = fakeRoot([]);
  const reelsRoot = fakeRoot([]);
  const { documentLike, selectors } = fakeDocument({ feed: feedRoot, reels: reelsRoot });

  assert.equal(resolveKeepAliveRoot('feed', documentLike), feedRoot);
  assert.deepEqual(selectors, ['section[data-keepalive-page="feed"]']);

  assert.equal(resolveKeepAliveRoot('reels', documentLike), reelsRoot);
  assert.deepEqual(selectors, [
    'section[data-keepalive-page="feed"]',
    'section[data-keepalive-page="reels"]',
  ]);
});

test('resolveKeepAliveRoot returns null when the page root is missing', () => {
  const { documentLike, selectors } = fakeDocument({});
  assert.equal(resolveKeepAliveRoot('feed', documentLike), null);
  assert.deepEqual(selectors, ['section[data-keepalive-page="feed"]']);
  assert.equal(resolveKeepAliveRoot('feed', null), null);
  assert.equal(resolveKeepAliveRoot('', documentLike), null);
});

test('pauseMediaInPage pauses only the media of the hidden page', () => {
  const { paused, media } = fakeMediaLog();
  const feedVideo = media('feed-video');
  const reelsVideo = media('reels-video');
  const { documentLike } = fakeDocument({
    feed: fakeRoot([feedVideo]),
    reels: fakeRoot([reelsVideo]),
  });

  pauseMediaInPage('feed', documentLike);
  assert.deepEqual(paused, ['feed-video']);

  pauseMediaInPage('reels', documentLike);
  assert.deepEqual(paused, ['feed-video', 'reels-video']);
});

test('pauseMediaInPage is safe when the page is not mounted', () => {
  const { documentLike } = fakeDocument({});
  pauseMediaInPage('feed', documentLike);
  pauseMediaInPage('reels', null);
  assert.ok(true);
});

test('pauseMediaWithin releases the hidden page active video and pauses only its root', () => {
  const { paused, media } = fakeMediaLog();
  const feedVideo = media('feed-video');
  const reelsVideo = media('reels-video');

  claimActiveVideo('feed-post', feedVideo as unknown as HTMLVideoElement);
  // الجذر يحتوي الفيديو النشط فعلاً (`contains` يختبر العضوية) ووسائطه.
  pauseMediaWithin(fakeRoot([feedVideo, reelsVideo]));

  // الفيديو النشط للصفحة المخفية تحرّر وتوقف مرة واحدة، ووسائط جذرها توقفت.
  assert.deepEqual(paused, ['feed-video', 'reels-video']);
});

test('pauseMediaWithin leaves another page active video untouched', () => {
  const { paused, media } = fakeMediaLog();
  const feedVideo = media('feed-video');
  const reelsVideo = media('reels-video');

  claimActiveVideo('feed-post', feedVideo as unknown as HTMLVideoElement);
  // الجذر لا يحتوي الفيديو النشط: يوقف وسائطه وحدها.
  pauseMediaWithin(fakeRoot([reelsVideo]));

  assert.deepEqual(paused, ['reels-video']);
  // فيديو الصفحة الظاهرة بقي نشطاً غير موقوف، فتشغيله لم يتعطل.
  assert.equal(feedVideo.paused, false);
});

test('FeedPage and ReelsPage stop their own media, never the whole app', () => {
  for (const [page, path, route] of [
    ['feed', 'pages/FeedPage.tsx', 'feed'],
    ['reels', 'pages/ReelsPage.tsx', 'reels'],
  ] as const) {
    const source = read(path);

    assert.doesNotMatch(
      source,
      /suspendBackgroundMedia\s*\(/,
      `${page}: hiding the page must not suspend media globally`,
    );
    assert.doesNotMatch(
      source,
      /resumeBackgroundMedia\s*\(/,
      `${page}: resuming must not release a global suspension it did not take`,
    );
    assert.match(
      source,
      new RegExp(`pauseMediaInPage\\s*\\(\\s*'${route}'\\s*\\)`),
      `${page}: the page must pause only its own media with the id ${route}`,
    );
    assert.doesNotMatch(
      source,
      new RegExp(`pauseMediaInPage\\s*\\(\\s*'/${route}'\\s*\\)`),
      `${page}: Keep-Alive ids are feed/reels, not /${route}`,
    );
  }
});

test('pauseMediaWithin pauses only the given root and never suspends globally', () => {
  const source = read('lib/activeVideo.ts');

  assert.match(source, /export function pauseMediaWithin\s*\(/, 'pauseMediaWithin must exist');
  assert.match(source, /export function resolveKeepAliveRoot\s*\(/, 'resolveKeepAliveRoot must exist');
  assert.match(source, /\[data-keepalive-page="/, 'the page root attribute must be queried');

  const helper = source.slice(source.indexOf('export function pauseMediaWithin'));
  const body = helper.slice(0, helper.indexOf('\nexport function resolveKeepAliveRoot'));

  assert.doesNotMatch(
    body,
    /suspensionReasons\.(add|delete)/,
    'the page-local pause must not touch the global suspension reasons',
  );
  assert.doesNotMatch(
    body,
    /dispatchEvent\(new Event\('aani:pause-feed-videos'\)\)/,
    'the page-local pause must not broadcast a global pause to other pages',
  );
  assert.match(
    body,
    /root\.querySelectorAll<HTMLMediaElement>/,
    'the page-local pause must only query inside its own root',
  );
  assert.match(
    body,
    /releaseActiveVideo\s*\(/,
    'the page-local pause must release its own active video so the visible page can play',
  );
});

test('PostVideoPreview does not suspend media when a page is merely hidden', () => {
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

test('PostImagePreview shows the absolute media URL and never builds a public one', () => {
  const source = read('components/PostImagePreview.tsx');

  assert.match(
    source,
    /useMediaUrl\s*\(src\)\s*\?\?\s*absoluteSrc/,
    'the image must fall back to the absolute URL when signing returns null',
  );
  assert.doesNotMatch(
    source,
    /getPublicUrl/,
    'the feed image must never build a public storage URL',
  );
  assert.match(source, /\^https\?:\\\/\\\/\//, 'only an absolute http(s) URL may be used');
});
