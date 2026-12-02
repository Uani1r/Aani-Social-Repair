/*
 * اختبارات نطاق وسائط الصفحة — تمنع عودة خلل Keep-Alive في PR #168:
 * إخفاء صفحة لم يكن يجوز أن يوقف وسائط الصفحة الظاهرة، ولا يوقف الريلز.
 *
 * تُثبت في المصدر (بلا متصفح):
 *   - FeedPage وReelsPage لا تستدعيان التعليق العام (suspend/resumeBackgroundMedia)،
 *   - كلتاهما توقفان وسائطهما محلياً (pauseMediaInPage)،
 *   - activeVideo يوفّر الإيقاف المحلي ولا يمسّ suspensionReasons فيه،
 *   - PostVideoPreview لا يحذف src عند إخفاء صفحة (لا تعليق عام من الصفحات)،
 *   - PostImagePreview لا تُخفي الصورة عند فشل التوقيع إن كان الرابط مطلقاً،
 *     ولا تبني رابطاً عاماً أبداً.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import test from 'node:test';

const SRC_ROOT = fileURLToPath(new URL('..', import.meta.url));

const read = (path: string): string => readFileSync(join(SRC_ROOT, path), 'utf8');

test('FeedPage and ReelsPage stop their own media, never the whole app', () => {
  for (const [page, path, route] of [
    ['feed', 'pages/FeedPage.tsx', '/feed'],
    ['reels', 'pages/ReelsPage.tsx', '/reels'],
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
      /pauseMediaInPage\s*\(/,
      `${page}: the page must pause only its own media`,
    );
    assert.match(
      source,
      new RegExp(`pauseMediaInPage\\s*\\(\\s*'${route}'\\s*\\)`),
      `${page}: the page must scope its pause to ${route}`,
    );
  }
});

test('pauseMediaWithin pauses only the given root and never suspends globally', () => {
  const source = read('lib/activeVideo.ts');

  assert.match(source, /export function pauseMediaWithin\s*\(/, 'pauseMediaWithin must exist');
  assert.match(source, /export function pauseMediaInPage\s*\(/, 'pauseMediaInPage must exist');
  assert.match(
    source,
    /section\[data-keepalive-page="/,
    'pauseMediaInPage must find the keep-alive page root',
  );

  const helper = source.slice(source.indexOf('export function pauseMediaWithin'));
  const body = helper.slice(0, helper.indexOf('\nexport function pauseMediaInPage'));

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
  // إخفاء الصفحة يوقف الفيديو محلياً عبر IntersectionObserver، لا بحذف src.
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
  assert.match(
    source,
    /\^https\?:\\\/\\\/\//,
    'only an absolute http(s) URL may be used as the fallback',
  );
});
