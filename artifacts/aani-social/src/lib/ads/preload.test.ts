/**
 * تجهيز الإعلانات المسبق — اختبار الوحدة النقية (بلا SDK ولا شبكة).
 *
 * يثبت السلوك الفعلي لا الشكل:
 *  1. القرب: الشريحة الظاهرة والقريبة تُجهَّز، والبعيدة لا.
 *  2. سقف التزامن 2 فعليًا: لا يبدأ ثالث قبل تحرير مقعد، ولا يُتجاوز 2 أبدًا.
 *  3. `drop` قبل البدء: المهمة لا تُشغَّل أبدًا، ووعدها null، ودورها يزول.
 *  4. `drop` أثناء التنفيذ: يُسوّى الوعد فورًا، لكن مقعد التحميل الحقيقي
 *     لا يُحرَّر قبل انتهاء العملية الأصلية، فلا تحميل ثالث فوق السقف.
 *  5. `reset`: كل الوعود (منتظرة وجارية) تُسوّى، والمهام القديمة لا تمسّ
 *     مهام الجيل الجديد، و`live`/`peak` للتحميلات الحقيقية يبقيان ≤ 2.
 *  6. إعادة استخدام المفتاح بعد الإلغاء: لا تبدأ قبل تحرير مقعد حقيقي.
 *  كل اختبارات التزامن تقيس `live` و`peak` لعمليات التحميل الفعلية، لا
 *  عدّاد الطابور الداخلي وحده.
 *  7. إعلان القصص: تجهيز قبل موعد الاستحقاق بمجموعة، وبلا موافقة محفوظة لا
 *     تجهيز، و`clear` ثم `prepare` قبل انتهاء التحميل الأول.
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

/** ينتظر انتهاء كل microtasks (وعد واحد قد لا يكفي لسلسلة .then). */
const flush = (): Promise<void> => new Promise<void>((resolve) => {
  setTimeout(resolve, 0);
});

/** مهام معلّقة يُحلّها الاختبار يدويًا، مع رصد عدد ما بدأ فعلاً وأقصى تزامن. */
function tasks() {
  const started: string[] = [];
  const pending: Array<{ label: string; resolve: (value: string) => void }> = [];
  let live = 0;
  let peak = 0;
  const task = (label: string, throwSynchronously = false) => () => {
    started.push(label);
    live += 1;
    peak = Math.max(peak, live);
    if (throwSynchronously) {
      live -= 1;
      throw new Error('synchronous preload failure');
    }
    return new Promise<string>((resolve) => {
      pending.push({ label, resolve });
    });
  };
  const resolveTask = (label: string): void => {
    const index = pending.findIndex((item) => item.label === label);
    if (index < 0) return;
    const [item] = pending.splice(index, 1);
    live = Math.max(0, live - 1);
    item.resolve(label);
  };
  return {
    started,
    task,
    resolveTask,
    peak: () => peak,
    live: () => live,
  };
}

test('القرب: الظاهرة والقريبة تُجهَّز، والبعيدة لا', () => {
  const viewport = { height: 800 };
  assert.equal(adWithinPreloadRange({ top: 100, bottom: 400 }, viewport), true);
  assert.equal(
    adWithinPreloadRange({ top: 800 + AD_PRELOAD_MARGIN_PX - 1, bottom: 1000 }, viewport),
    true,
  );
  assert.equal(
    adWithinPreloadRange({ top: 800 + AD_PRELOAD_MARGIN_PX + 1, bottom: 1400 }, viewport),
    false,
  );
  assert.equal(adWithinPreloadRange({ top: -AD_PRELOAD_MARGIN_PX, bottom: -10 }, viewport), true);
  assert.equal(adWithinPreloadRange(null, viewport), false);
  assert.equal(adWithinPreloadRange({ top: 0, bottom: 10 }, { height: 0 }), false);
  assert.equal(adWithinPreloadRange({ top: 800, bottom: 900 }, viewport, 0), false);
  assert.equal(adWithinPreloadRange({ top: 700, bottom: 800 }, viewport, 0), true);
});

test('سقف التزامن 2 فعليًا: الثالث ينتظر مقعدًا ولا يُتجاوز السقف', async () => {
  const queue = createAdPreloadQueue(2);
  const t = tasks();
  assert.equal(AD_PRELOAD_CONCURRENCY, 2);

  const first = queue.prepare('a', t.task('a'));
  const second = queue.prepare('b', t.task('b'));
  const third = queue.prepare('c', t.task('c'));
  // البدء يحدث في microtask: يُنتظر قبل الفحص.
  await flush();

  assert.deepEqual(t.started, ['a', 'b'], 'الثالث بدأ فوق السقف');
  assert.equal(queue.running(), 2);
  assert.equal(queue.size(), 3);

  t.resolveTask('a');
  assert.equal(await first, 'a');
  await flush();
  assert.deepEqual(t.started, ['a', 'b', 'c'], 'المقعد المحرَّر لم يُعطَ للمنتظر');

  t.resolveTask('b');
  t.resolveTask('c');
  assert.equal(await second, 'b');
  assert.equal(await third, 'c');
  assert.ok(t.peak() <= 2, `تجاوز السقف: ${t.peak()}`);
  assert.equal(queue.running(), 0);
  assert.equal(queue.size(), 0);
});

test('خطأ متزامن: الوعد null، ويبدأ المنتظر دون تجاوز سقف التحميلات', async () => {
  const queue = createAdPreloadQueue();
  const t = tasks();
  const active = queue.prepare('a', t.task('a'));
  const failed = queue.prepare('b', t.task('b', true));
  const waiting = queue.prepare('c', t.task('c'));
  const next = queue.prepare('d', t.task('d'));
  assert.deepEqual(t.started, []);

  await flush();
  assert.deepEqual(t.started, ['a', 'b', 'c'], 'الخطأ يحرّر مقعدًا واحدًا فقط');
  assert.equal(await failed, null);
  assert.equal(queue.has('b'), false);
  assert.equal(t.live(), 2);
  assert.equal(queue.running(), 2);

  t.resolveTask('c');
  assert.equal(await waiting, 'c');
  await flush();
  assert.deepEqual(t.started, ['a', 'b', 'c', 'd']);
  assert.equal(t.live(), 2);

  t.resolveTask('d');
  t.resolveTask('a');
  assert.equal(await next, 'd');
  assert.equal(await active, 'a');
  assert.equal(t.live(), 0);
  assert.equal(t.peak(), 2);
  assert.equal(queue.running(), 0);
  assert.equal(queue.size(), 0);
});

test('لا تكرار: المفتاح نفسه لا يُشغّل مهمتين', async () => {
  const queue = createAdPreloadQueue(2);
  const t = tasks();
  const first = queue.prepare('feed:slot-1', t.task('one'));
  const second = queue.prepare('feed:slot-1', t.task('two'));
  await flush();
  assert.equal(t.started.length, 1, 'طلبان لنفس الشريحة');

  t.resolveTask('one');
  assert.equal(await first, 'one');
  assert.equal(await second, 'one');
  assert.equal(t.started.length, 1);
});

test('drop قبل البدء: لا تُشغَّل المهمة، والوعد null، والدور يزول', async () => {
  const queue = createAdPreloadQueue(2);
  const t = tasks();
  void queue.prepare('a', t.task('a'));
  void queue.prepare('b', t.task('b'));
  const queued = queue.prepare('c', t.task('c'));
  await flush();
  assert.deepEqual(t.started, ['a', 'b']);

  queue.drop('c');
  assert.equal(await queued, null, 'وعد المنتظر لم يُسوَّ');
  await flush();
  assert.deepEqual(t.started, ['a', 'b'], 'مهمة ملغاة قبل دورها بدأت');
  assert.equal(queue.has('c'), false);

  // الدور المحرَّر لا يبدأ شيئًا، والمهمة التالية بعد تحرير مقعد تبدأ عاديًا.
  t.resolveTask('a');
  await flush();
  const next = queue.prepare('d', t.task('d'));
  await flush();
  assert.deepEqual(t.started, ['a', 'b', 'd']);
  t.resolveTask('d');
  assert.equal(await next, 'd');
});

test('drop أثناء التنفيذ: الوعد null فورًا، ولا يُحرَّر مقعد التحميل الحقيقي قبل انتهائه', async () => {
  const queue = createAdPreloadQueue(2);
  const t = tasks();
  const first = queue.prepare('a', t.task('a'));
  await flush();
  assert.equal(t.live(), 1);

  // مهمة منتظرة بعد امتلاء المقاعد بمهمتين.
  void queue.prepare('b', t.task('b'));
  const waiting = queue.prepare('c', t.task('c'));
  await flush();
  assert.deepEqual(t.started, ['a', 'b']);
  assert.equal(t.live(), 2, 'عدد التحميلات الحقيقية');

  queue.drop('a');
  // يُسوّى الوعد فورًا، والتحميل 'a' لا يزال جاريًا فعلًا: مقعده يبقى محجوزًا.
  assert.equal(await first, null);
  await flush();
  assert.equal(t.live(), 2, 'تحميل حقيقي أُلغي أو نُسي عند drop');
  assert.equal(queue.running(), 2, 'حُرّر مقعد تحميل لا يزال جاريًا');
  assert.deepEqual(t.started, ['a', 'b'], 'بدأ تحميل ثالث فوق السقف أثناء drop');
  assert.ok(t.peak() <= AD_PRELOAD_CONCURRENCY, `تجاوز السقف: ${t.peak()}`);

  // انتهاء العملية الأصلية وحده يحرّر المقعد، فيبدأ المنتظر 'c'.
  t.resolveTask('a');
  await flush();
  assert.equal(t.live(), 2);
  assert.deepEqual(t.started, ['a', 'b', 'c'], 'المنتظر لم يبدأ بعد انتهاء التحميل القديم');
  assert.equal(queue.has('c'), true, 'نتيجة ملغاة مسحت مدخلًا حيًا');
  assert.ok(t.peak() <= AD_PRELOAD_CONCURRENCY, `تجاوز السقف: ${t.peak()}`);

  t.resolveTask('b');
  t.resolveTask('c');
  assert.equal(await waiting, 'c');
  await flush();
  assert.equal(queue.running(), 0);
  assert.ok(t.peak() <= AD_PRELOAD_CONCURRENCY, `تجاوز السقف: ${t.peak()}`);
});

test('reset قبل أول microtask يمنع المهمة القديمة من بدء تحميل', async () => {
  const queue = createAdPreloadQueue(2);
  const t = tasks();
  const pending = queue.prepare('stale', t.task('stale'));
  queue.reset();
  assert.equal(await pending, null);
  await flush();
  assert.deepEqual(t.started, [], 'مهمة قديمة بدأت بعد reset');
  assert.equal(queue.running(), 0);
  assert.equal(queue.size(), 0);
});

test('reset مع مهام جارية ومنتظرة: كل الوعود null، وlive وpeak لا يتجاوزان 2', async () => {
  const queue = createAdPreloadQueue(2);
  const t = tasks();
  const first = queue.prepare('a', t.task('a'));
  const second = queue.prepare('b', t.task('b'));
  const waiting = queue.prepare('c', t.task('c'));
  await flush();
  assert.deepEqual(t.started, ['a', 'b']);
  assert.equal(t.live(), 2);

  queue.reset();
  assert.equal(await first, null);
  assert.equal(await second, null);
  assert.equal(await waiting, null);
  assert.equal(queue.size(), 0);
  // مقاعد التحميلات الحقيقية تبقى محجوزة حتى تنتهي، فلا تجاوز بعد reset.
  assert.equal(t.live(), 2, 'reset أوقف تحميلات حقيقية');
  assert.equal(queue.running(), 2);

  const fresh = queue.prepare('a', t.task('a-new'));
  await flush();
  assert.deepEqual(t.started, ['a', 'b'], 'مهمة جديدة بدأت فوق السقف الحقيقي');
  assert.equal(t.live(), 2);

  // انتهاء مهمة قديمة يحرّر مقعدًا للمهمة الجديدة، ولا يمسّ مدخلها.
  t.resolveTask('a');
  await flush();
  assert.equal(queue.has('a'), true, 'مهمة قديمة مسحت مدخل الجديد');
  assert.deepEqual(t.started, ['a', 'b', 'a-new']);
  assert.equal(t.live(), 2);

  t.resolveTask('a-new');
  assert.equal(await fresh, 'a-new');
  t.resolveTask('b');
  await flush();
  assert.equal(queue.running(), 0);
  assert.ok(t.peak() <= 2, `تجاوز السقف: ${t.peak()}`);
});

test('إعادة استخدام المفتاح لا تبدأ تحميلًا ثالثًا قبل انتهاء القديم', async () => {
  const queue = createAdPreloadQueue(2);
  const t = tasks();
  const old = queue.prepare('reels:slot', t.task('old'));
  void queue.prepare('reels:other', t.task('other'));
  await flush();
  assert.deepEqual(t.started, ['old', 'other']);
  assert.equal(t.live(), 2);

  queue.drop('reels:slot');
  assert.equal(await old, null);

  // المفتاح نفسه يُعاد استعماله، والقديمة لا تزال جارية: الجديدة تنتظر مقعدًا.
  const again = queue.prepare('reels:slot', t.task('new'));
  await flush();
  assert.deepEqual(t.started, ['old', 'other'], 'المفتاح المعاد استعماله بدأ تحميلًا ثالثًا');
  assert.equal(t.live(), 2, 'عدد التحميلات الحقيقية تجاوز السقف');
  assert.equal(queue.has('reels:slot'), true);

  // انتهاء القديمة يحرّر مقعدها فيبدأ الجديدة.
  t.resolveTask('old');
  await flush();
  assert.deepEqual(t.started, ['old', 'other', 'new']);
  assert.equal(t.live(), 2);
  assert.ok(t.peak() <= AD_PRELOAD_CONCURRENCY, `تجاوز السقف: ${t.peak()}`);

  t.resolveTask('new');
  t.resolveTask('other');
  assert.equal(await again, 'new');
  await flush();
  assert.equal(queue.running(), 0);
  assert.ok(t.peak() <= 2, `تجاوز السقف: ${t.peak()}`);
});

test('إعلان القصص: تجهيز قبل الاستحقاق بمجموعة واحدة فقط', () => {
  const groups = (value: number) => ({ settings, groupsSinceAd: value });
  assert.equal(storyAdPrefetchDue(groups(0)), false);
  assert.equal(storyAdPrefetchDue(groups(1)), false);
  assert.equal(storyAdPrefetchDue(groups(2)), true);
  assert.equal(storyAdPrefetchDue(groups(3)), false);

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
        placements: { ...settings.placements, stories: { ...settings.placements.stories, usedToday: 5 } },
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
    unit: () => 'unit-stories',
    prepareAd: async () => {
      loads += 1;
    },
  });

  assert.equal(await preload.prepare(), false);
  assert.equal(loads, 0);
  consented = 'denied';
  assert.equal(await preload.prepare(), false);
  assert.equal(loads, 0);

  consented = 'granted';
  assert.equal(await preload.prepare(), true);
  assert.equal(loads, 1);
  assert.equal(preload.prepared('unit-stories'), true);
  assert.equal(preload.prepared('another-unit'), false);
  assert.equal(preload.consume('another-unit'), false, 'استهلاك تجهيز وحدة مختلفة');
  assert.equal(await preload.prepare(), true);
  assert.equal(loads, 1, 'تحميل ثانٍ بعد تجهيز صالح');

  assert.equal(preload.consume('unit-stories'), true);
  assert.equal(preload.consume('unit-stories'), false);
  assert.equal(preload.prepared('unit-stories'), false);

  const failing = createStoryAdPreload({
    consent: () => 'granted',
    unit: () => 'unit-stories',
    prepareAd: async () => {
      throw new Error('no fill');
    },
  });
  assert.equal(await failing.prepare(), false);
  assert.equal(failing.prepared('unit-stories'), false);

  let clock = 0;
  const expiring = createStoryAdPreload({
    consent: () => 'granted',
    unit: () => 'unit-stories',
    prepareAd: async () => undefined,
    now: () => clock,
    ttlMs: 1000,
  });
  assert.equal(await expiring.prepare(), true);
  clock = 1000;
  assert.equal(expiring.consume('unit-stories'), false, 'إعلان منتهي الصلاحية');
});

test('clear ثم prepare قبل انتهاء التحميل الأول: تجهيز جديد فورًا والقديم لا يفسد الحالة', async () => {
  const pending: Array<{ unit: string; resolve: () => void; reject: (error: Error) => void }> = [];
  const preload = createStoryAdPreload({
    consent: () => 'granted',
    unit: () => 'unit-stories',
    prepareAd: (unit) => new Promise<void>((resolve, reject) => {
      pending.push({ unit, resolve, reject });
    }),
  });

  const first = preload.prepare();
  await flush();
  assert.equal(pending.length, 1, 'التحميل الأول لم يبدأ');

  // إغلاق العارض: يفصل التحميل الجاري، ولا يمنع تجهيزًا جديدًا بعد إعادة الفتح.
  preload.clear();
  const second = preload.prepare();
  await flush();
  assert.equal(pending.length, 2, 'clear منع بدء تجهيز جديد');

  // انتهاء التحميل القديم لا يعلن تجهيزًا ولا يفصل التحميل الأحدث.
  pending[0].resolve();
  assert.equal(await first, false, 'تحميل قديم أعلن تجهيزًا بعد clear');
  assert.equal(preload.prepared('unit-stories'), false);

  pending[1].resolve();
  assert.equal(await second, true);
  assert.equal(preload.prepared('unit-stories'), true);
  assert.equal(preload.consume('unit-stories'), true);
  assert.equal(preload.prepared('unit-stories'), false);

  // بعد التجهيز والاستهلاك، تحميل جديد يعمل عاديًا.
  const third = preload.prepare();
  await flush();
  assert.equal(pending.length, 3);
  pending[2].resolve();
  assert.equal(await third, true);
});
