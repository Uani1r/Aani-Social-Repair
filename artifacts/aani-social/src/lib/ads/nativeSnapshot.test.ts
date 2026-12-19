/**
 * لقطة تمرير تمرير إعلان Native — Feed وReels على Android/iOS.
 *
 * يثبت:
 *  1. خيارات Feed: `androidScrollSnapshot: true` على Android وحده بلا
 *     `visibleArea`، ولا لقطة على iOS أو الويب.
 *  2. الخيار يصل فعلاً إلى `NativeAdFeed.create` (لا يُهمل في الطريق).
 *  3. الريلز يحتفظ بـ`visibleArea` والقصّ (`clipToViewport`) ولا يحذفهما
 *     لتفعيل اللقطة.
 *  4. حدّ الإضافة 8.5.1 موثَّق: `androidScrollSnapshot && !visibleArea` — فلا
 *     يُدَّعى أن اللقطة تعمل مع `visibleArea` في 8.5.1.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import {
  acquireNativeFeedManager,
  destroyNativeFeedManagers,
  nativeFeedCreateOptions,
  type NativeFeedApi,
  type NativeFeedSessionHandle,
} from './nativeFeed';

const APP_ROOT = fileURLToPath(new URL('../..', import.meta.url));
const read = (relative: string): string => readFileSync(`${APP_ROOT}${relative}`, 'utf8');

function createHandle(): NativeFeedSessionHandle {
  return {
    async addListener() {
      return { async remove() { /* no listener kept */ } };
    },
    async destroy() { /* no native resource */ },
  };
}

test('Feed: لقطة Android مفعّلة بلا visibleArea، وiOS بلا لقطة', () => {
  assert.deepEqual(nativeFeedCreateOptions('android', false), { androidScrollSnapshot: true });
  assert.equal(nativeFeedCreateOptions('ios', false), undefined);
  assert.equal(nativeFeedCreateOptions(null, false), undefined);
  // مع visibleArea (الريلز) لا تُدَّعى لقطة في 8.5.1: الإضافة تُبطلها.
  assert.equal(nativeFeedCreateOptions('android', true), undefined);
});

test('خيارات Feed تصل فعلاً إلى NativeAdFeed.create (Android وحده)', async () => {
  const captured: Array<Record<string, unknown>> = [];
  const api: NativeFeedApi = {
    async create(options) {
      captured.push(options as unknown as Record<string, unknown>);
      return createHandle();
    },
    mediumTemplate: 'Medium',
  };

  const feedId = 'aani-test-snapshot-options';
  try {
    const acquired = await acquireNativeFeedManager({
      api,
      unitId: 'ca-app-pub-1/2',
      feedId: 'aani-test-snapshot-android',
      createOptions: nativeFeedCreateOptions('android', false),
    });
    assert.equal(acquired.ok, true);
    if (!acquired.ok) return;
    assert.equal(captured.length, 1);
    assert.equal(captured[0].androidScrollSnapshot, true, 'اللقطة لم تصل إلى create');
    assert.equal('visibleArea' in captured[0], false, 'visibleArea مُرِّر للـFeed');
    assert.equal(captured[0].template, 'Medium');
    await acquired.manager.destroy();
    acquired.release();
  } finally {
    await destroyNativeFeedManagers();
  }

  // iOS: لا لقطة (الخصائص غير موجودة أصلاً، لا false فقط).
  try {
    const acquired = await acquireNativeFeedManager({
      api,
      unitId: 'ca-app-pub-1/2',
      feedId: 'aani-test-snapshot-ios',
      createOptions: nativeFeedCreateOptions('ios', false),
    });
    assert.equal(acquired.ok, true);
    if (!acquired.ok) return;
    assert.equal(captured.length, 2);
    assert.equal(captured[1].androidScrollSnapshot, undefined, 'لقطة على iOS');
    assert.equal('androidScrollSnapshot' in captured[1], false, 'خصيصة لقطة على iOS');
    assert.equal('visibleArea' in captured[1], false);
    await acquired.manager.destroy();
    acquired.release();
  } finally {
    await destroyNativeFeedManagers();
  }
  assert.equal(feedId, 'aani-test-snapshot-options');
});

test('المكوّنات: Feed يمرّر createOptions، والريلز يحتفظ بـvisibleArea والقصّ', () => {
  const frame = read('components/ads/NativeAdFrame.tsx');
  assert.equal(frame.includes('nativeFeedCreateOptions(nativePlatform, false)'), true);
  assert.equal(frame.includes('createOptions'), true, 'الخيارات لا تُمرَّر');
  assert.equal(frame.includes('visibleArea: () =>'), false, 'Feed يمرّر visibleArea');

  const reel = read('components/ads/ReelAdSlide.tsx');
  assert.equal(reel.includes('androidScrollSnapshot: usesScrollSnapshot(nativePlatform)'), true);
  assert.equal(reel.includes('visibleArea: () =>'), true, 'visibleArea حُذف من الريلز');
  assert.equal(reel.includes('clipToViewport('), true, 'القصّ حُذف من الريلز');
  assert.equal(reel.includes('8.5.1'), true, 'حدّ الإضافة 8.5.1 غير موثَّق');
});

test('حدّ الإضافة 8.5.1: اللقطة تُبطل مع visibleArea (موثَّق ولا يُدَّعى خلافه)', () => {
  const nativeFeed = read('lib/ads/nativeFeed.ts');
  assert.equal(nativeFeed.includes('options.androidScrollSnapshot && !options.visibleArea'), true);
  const reelsNativeAd = read('lib/ads/reelsNativeAd.ts');
  assert.equal(reelsNativeAd.includes('!options.visibleArea'), true);
  assert.equal(reelsNativeAd.includes('8.5.1'), true);
});
