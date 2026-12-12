/**
 * تجهيز الإعلانات المسبق — اختبار الوحدة النقية (بلا SDK ولا شبكة).
 *
 * يثبت:
 *  1. القرب: الشريحة الظاهرة والقريبة تُجهَّز، والبعيدة لا.
 *  2. طابور واحد بسقف تزامن: لا تحميل إعلانات كثيرة دفعة واحدة.
 *  3. لا تكرار: مفتاح ثابت واحد لطلب واحد، والطلب الثاني ينتظر نفسه.
 *  4. تنظيف: `drop` و`reset` يُبطلان التجهيز، وفشل المهمة يسمح بمحاولة لاحقة.
 *  5. إعلان القصص: تجهيز قبل موعد الاستحقاق بمجموعة، وبلا موافقة محفوظة لا
 *     تجهيز، ولا استهلاك مرتين.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  AD_PRELOAD_CONCURRENCY,
  AD_PRELOAD_MARGIN_PX,
  adWithinPreloadRange,
  createAdPreloadQueue,
  createStoryAdPreload,
  storyAdPrefetchDue,
} from './preload';
import type { AdsSettings } from './types';

const settings: AdsSettings = {
  globalEnabled: true,
  placements: {
    home_feed: {
      placement: 'home_feed', enabled: true, maxPerDay: 5, insertAfterItems: 3, minIntervalItems: 2, usedToday: 0,
    },
    reels: {
      placement: 'reels', enabled: true, maxPerDay: 5, insertAfterItems: 3, minIntervalItems: 2, usedToday: 0,
    },
    stories: {
      placement: 'stories', enabled: true, maxPerDay: 5, insertAfterItems: 3, minIntervalItems: 2, usedToday: 0,
    },
  },
};

test('القرب: الظاهرة والقريبة تُجهَّز، والبعيدة لا', () => {
  const viewport = { height: 800 };
  // داخلة تماماً.
  assert.equal(adWithinPreloadRange({ top: 100, bottom: 400 }, viewport), true);
  // أسفل النافذة بمسافة أقل من الهامش: تُجهَّز قبل الوصول إليها.
  assert.equal(
    adWithinPreloadRange({ top: 800 + AD_PRELOAD_MARGIN_PX - 1, bottom: 1000 }, viewport),
    true,
  );
  // أبعد من الهامش: لا تجهيز.
  assert.equal(
    adWithinPreloadRange({ top: 800 + AD_PRELOAD_MARGIN_PX + 1, bottom: 1400 }, viewport),
    false,
  );
  // فوق النافذة بهامش.
  assert.equal(adWithinPreloadRange({ top: -AD_PRELOAD_MARGIN_PX, bottom: -10 }, viewport), true);
  // بلا مستطيل أو بلا ارتفاع: لا تجهيز.
  assert.equal(adWithinPreloadRange(null, viewport), false);
  assert.equal(adWithinPreloadRange({ top: 0, bottom: 10 }, { height: 0 }), false);
  // هامش صفر: الظاهرة وحدها.
  assert.equal(adWithinPreloadRange({ top: 800, bottom: 900 }, viewport, 0), false);
  assert.equal(adWithinPreloadRange({ top: 700, bottom: 800 }, viewport, 0), true);
});

test('طابور واحد بسقف تزامن: لا تحميل كثير دفعة واحدة', async () => {
  const queue = createAdPreloadQueue(2);
  assert.equal(AD_PRELOAD_CONCURRENCY, 2, 'السقف الافتراضي 2 = سقف مديرَي التدفق');

  const started: string[] = [];
  const resolvers: Array<() => void> = [];
  const run = (key: string) => async () => {
    started.push(key);
    await new Promise<void>((resolve) => resolvers.push(resolve));
    return key;
  };

  const first = queue.prepare('a', run('a'));
  const second = queue.prepare('b', run('b'));
  const third = queue.prepare('c', run('c'));
  // مهمتان تعملان فقط، والثالثة تنتظر مقعداً.
  assert.deepEqual(started, ['a', 'b']);
  assert.equal(queue.running(), 2);
  assert.equal(queue.size(), 3);

  resolvers[0]?.();
  assert.equal(await first, 'a');
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(started, ['a', 'b', 'c'], 'المقعد المحرَّر يبدأ المنتظرة');

  resolvers[1]?.();
  resolvers[2]?.();
  assert.equal(await second, 'b');
  assert.equal(await third, 'c');
  assert.equal(queue.running(), 0);
  assert.equal(queue.size(), 0);
});

test('لا تكرار: المفتاح نفسه لا يُحمَّل مرتين', async () => {
  const queue = createAdPreloadQueue(2);
  let calls = 0;
  let release: (value: string) => void = () => undefined;
  const run = () => {
    calls += 1;
    return new Promise<string>((resolve) => {
      release = resolve;
    });
  };
  const first = queue.prepare('feed:slot-1', run);
  const second = queue.prepare('feed:slot-1', run);
  assert.equal(queue.has('feed:slot-1'), true);
  assert.equal(calls, 1, 'طلب ثانٍ لنفس الشريحة');

  release('ad');
  assert.equal(await first, 'ad');
  assert.equal(await second, 'ad');
  assert.equal(calls, 1);

  // بعد الانتهاء يُسمح بمحاولة جديدة للمفتاح نفسه (إعادة دخول الشريحة).
  void queue.prepare('feed:slot-1', async () => 'ad-2');
  assert.equal(calls, 2);
});

test('تنظيف: drop وreset يُبطلان التجهيز، والفشل لا يُخزَّن', async () => {
  const queue = createAdPreloadQueue(2);
  let release: (value: string) => void = () => undefined;
  const dropped = queue.prepare('reels:slot', () => new Promise<string>((resolve) => {
    release = resolve;
  }));
  // مغادرة الشاشة: يُسقط المفتاح، ونتيجة التحميل المتأخرة لا تُحفظ.
  queue.drop('reels:slot');
  assert.equal(queue.has('reels:slot'), false);
  release('late-ad');
  // بعد الإسقاط يُسوّى الوعد فوراً بـnull، والنتيجة المتأخرة تُهمل.
  assert.equal(await dropped, null, 'نتيجة متأخرة بعد الإسقاط');

  // فشل المهمة يعيد null ولا يمنع محاولة لاحقة.
  assert.equal(await queue.prepare('stories:slot', async () => {
    throw new Error('no fill');
  }), null);
  assert.equal(queue.has('stories:slot'), false, 'فشل محفوظ كمفتاح جاهز');
  assert.equal(await queue.prepare('stories:slot', async () => 'ok'), 'ok');

  // reset يمنع بدء أي تجهيز بعده.
  let started = 0;
  const pending = queue.prepare('feed:slot-2', async () => {
    started += 1;
    return 'x';
  });
  queue.reset();
  assert.equal(await pending, null);
  assert.equal(started, 0, 'تجهيز بدأ بعد reset');
  assert.equal(queue.size(), 0);
});

test('إعلان القصص: تجهيز قبل الاستحقاق بمجموعة واحدة فقط', () => {
  // الفاصل الفعلي = max(3, 2) = 3 مجموعات.
  const groups = (value: number) => ({ settings, groupsSinceAd: value });
  assert.equal(storyAdPrefetchDue(groups(0)), false);
  assert.equal(storyAdPrefetchDue(groups(1)), false);
  assert.equal(storyAdPrefetchDue(groups(2)), true, 'يُجهَّز قبل المجموعة الثالثة');
  assert.equal(storyAdPrefetchDue(groups(3)), false, 'مستحق الآن، لا تجهيز مسبق');

  // بلا موضع مفعّل أو بلا سقف متبقٍّ: لا تجهيز.
  assert.equal(
    storyAdPrefetchDue({
      settings: {
        ...settings,
        placements: { ...settings.placements, stories: { ...settings.placements.stories, enabled: false } },
      },
      groupsSinceAd: 2,
    }),
    false,
  );
  assert.equal(
    storyAdPrefetchDue({
      settings: {
        ...settings,
        placements: {
          ...settings.placements,
          stories: { ...settings.placements.stories, usedToday: 5 },
        },
      },
      groupsSinceAd: 2,
    }),
    false,
  );
  assert.equal(storyAdPrefetchDue({ settings: null, groupsSinceAd: 2 }), false);
});

test('تجهيز إعلان الانتقال: بلا موافقة محفوظة لا تحميل، ولا استهلاك مرتين', async () => {
  let consented: 'granted' | 'denied' | 'failed' | null = null;
  let loads = 0;
  const preload = createStoryAdPreload({
    consent: () => consented,
    unit: () => 'ca-app-pub-test/stories',
    prepareAd: async () => {
      loads += 1;
    },
  });

  // بلا موافقة محفوظة: لا نموذج UMP وسط القصص ولا تحميل.
  assert.equal(await preload.prepare(), false);
  assert.equal(loads, 0);

  consented = 'denied';
  assert.equal(await preload.prepare(), false);
  assert.equal(loads, 0);

  consented = 'granted';
  assert.equal(await preload.prepare(), true);
  assert.equal(loads, 1);
  assert.equal(preload.prepared('ca-app-pub-test/stories'), true);

  // نداء ثانٍ أثناء التجهيز أو بعده: لا تحميل ثانٍ.
  assert.equal(await preload.prepare(), true);
  assert.equal(loads, 1);

  // الاستهلاك مرة واحدة عند العرض.
  assert.equal(preload.consume('ca-app-pub-test/stories'), true);
  assert.equal(preload.consume('ca-app-pub-test/stories'), false);
  assert.equal(preload.prepared('ca-app-pub-test/stories'), false);

  // فشل التحميل لا يُعلن تجهيزاً.
  const failing = createStoryAdPreload({
    consent: () => 'granted',
    unit: () => 'unit',
    prepareAd: async () => {
      throw new Error('no fill');
    },
  });
  assert.equal(await failing.prepare(), false);
  assert.equal(failing.prepared('unit'), false);

  // إغلاق عارض القصص أثناء التحميل: النتيجة تُهمل.
  let release: () => void = () => undefined;
  const closing = createStoryAdPreload({
    consent: () => 'granted',
    unit: () => 'unit',
    prepareAd: () => new Promise<void>((resolve) => {
      release = resolve;
    }),
  });
  const running = closing.prepare();
  closing.clear();
  release();
  assert.equal(await running, false, 'تجهيز بعد الإغلاق');
  assert.equal(closing.prepared('unit'), false);

  // صلاحية محدودة: إعلان قديم لا يُستهلك.
  let clock = 0;
  const expiring = createStoryAdPreload({
    consent: () => 'granted',
    unit: () => 'unit',
    prepareAd: async () => undefined,
    now: () => clock,
    ttlMs: 1000,
  });
  assert.equal(await expiring.prepare(), true);
  clock = 1000;
  assert.equal(expiring.consume('unit'), false, 'إعلان منتهي الصلاحية');
});
