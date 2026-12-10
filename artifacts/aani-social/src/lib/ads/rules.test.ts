import assert from 'node:assert/strict';
import test from 'node:test';

import {
  activePlacementSettings,
  adSlotDecision,
  adSlotKey,
  buildReelsSequence,
  createAdSlotController,
  createStoryAdRequestGate,
  parseAdsSettings,
  planAdSlots,
  reelActiveIndex,
  reelsAnchorIndex,
  reelsIndexForPost,
  nextReelIdAfter,
  remainingToday,
  runReservedAdFlow,
  storyAdDue,
} from './rules';
import type { AdReservation } from './rules';
import type { AdSequenceItem } from './rules';
import type { AdNoAdReason, AdsSettings } from './types';

/** إعدادات اختبارية: كل المواضع مفتوحة وسقف 5 بعد 3 عناصر وفاصل 2. */
function settingsWith(overrides: {
  globalEnabled?: boolean;
  homeFeed?: Partial<{ enabled: boolean; maxPerDay: number; insertAfterItems: number; minIntervalItems: number; usedToday: number }>;
  reels?: Partial<{ enabled: boolean; maxPerDay: number; insertAfterItems: number; minIntervalItems: number; usedToday: number }>;
}): AdsSettings {
  const base = {
    enabled: true,
    maxPerDay: 5,
    insertAfterItems: 3,
    minIntervalItems: 2,
    usedToday: 0,
  };
  return {
    globalEnabled: overrides.globalEnabled ?? true,
    placements: {
      home_feed: { placement: 'home_feed', ...base, ...overrides.homeFeed },
      reels: { placement: 'reels', ...base, ...overrides.reels },
      stories: { placement: 'stories', ...base, enabled: false },
    },
  };
}

test('قراءة الإعدادات: رد ناقص أو نوع خاطئ يُغلق كل المواضع', () => {
  assert.equal(parseAdsSettings(null), null);
  assert.equal(parseAdsSettings({ ok: false }), null);
  assert.equal(parseAdsSettings({ ok: true }), null, 'غياب المفتاح العام = لا إعدادات');

  const parsed = parseAdsSettings({
    ok: true,
    global_enabled: true,
    placements: {
      home_feed: {
        enabled: true,
        max_ads_per_user_per_day: 5,
        insert_after_items: 3,
        min_interval_items: 2,
        used_today: 1,
      },
    },
  });
  assert.ok(parsed);
  assert.equal(parsed?.globalEnabled, true);
  assert.equal(parsed?.placements.home_feed.maxPerDay, 5);
  assert.equal(parsed?.placements.home_feed.usedToday, 1);
  // الموضع الغائب يبقى مغلقاً ولا يُستنتج من موضع آخر.
  assert.equal(parsed?.placements.reels.enabled, false);
  assert.equal(remainingToday(parsed, 'reels'), 0);
});

test('القيم غير الصالحة لا تفتح إعلانات (fail-closed)', () => {
  const parsed = parseAdsSettings({
    ok: true,
    global_enabled: true,
    placements: {
      home_feed: {
        enabled: true,
        max_ads_per_user_per_day: -5,
        insert_after_items: 0,
        min_interval_items: 99,
        used_today: 0,
      },
    },
  });
  // القيم خارج الحدود تُستبدل بافتراضية آمنة، والسقف السالب يعني صفراً.
  assert.equal(parsed?.placements.home_feed.maxPerDay, 0);
  assert.equal(remainingToday(parsed, 'home_feed'), 0);
});

test('المفتاح العام الموقوف يُخفي كل المواضع', () => {
  const settings = settingsWith({ globalEnabled: false });
  assert.equal(activePlacementSettings(settings, 'home_feed'), null);
  assert.equal(planAdSlots({ settings, placement: 'home_feed', itemCount: 30 }).length, 0);
});

test('إيقاف موضع لا يوقف موضعاً آخر', () => {
  const settings = settingsWith({ homeFeed: { enabled: false } });
  assert.equal(planAdSlots({ settings, placement: 'home_feed', itemCount: 30 }).length, 0);
  assert.ok(planAdSlots({ settings, placement: 'reels', itemCount: 30 }).length > 0);
});

test('السقف اليومي يُحترم ولا يُتجاوز بعدد المواضع', () => {
  const settings = settingsWith({ homeFeed: { maxPerDay: 2 } });
  const slots = planAdSlots({ settings, placement: 'home_feed', itemCount: 60 });
  assert.equal(slots.length, 2);
});

test('بلوغ السقف يعني لا إعلان مهما طال التدفق', () => {
  const settings = settingsWith({ homeFeed: { maxPerDay: 3, usedToday: 3 } });
  assert.equal(remainingToday(settings, 'home_feed'), 0);
  assert.equal(planAdSlots({ settings, placement: 'home_feed', itemCount: 100 }).length, 0);
});

test('insert_after_items يحدد أول موضع، والفاصل الأدنى يمنع إعلانين متقاربين', () => {
  const settings = settingsWith({
    homeFeed: { maxPerDay: 5, insertAfterItems: 4, minIntervalItems: 6 },
  });
  const slots = planAdSlots({ settings, placement: 'home_feed', itemCount: 40 });
  assert.equal(slots[0], 3, 'أول إعلان بعد 4 عناصر = الفهرس 3');
  // الفاصل الأدنى 6 أكبر من 4، فيُستخدم 6 بين إعلانين.
  for (let index = 1; index < slots.length; index += 1) {
    assert.ok(
      slots[index] - slots[index - 1] >= 6,
      `الفاصل بين ${slots[index - 1]} و${slots[index]} أقل من الحد الأدنى`,
    );
  }
});

test('لا إعلان قبل أول عنصر ولا بعد آخر عنصر بلا محتوى', () => {
  const settings = settingsWith({ homeFeed: { insertAfterItems: 3 } });
  assert.equal(planAdSlots({ settings, placement: 'home_feed', itemCount: 2 }).length, 0,
    'التدفق أقصر من موضع الإدراج');
  const slots = planAdSlots({ settings, placement: 'home_feed', itemCount: 4 });
  assert.deepEqual(slots, [2], 'آخر عنصر لا يحمل إعلاناً بعده');
  assert.ok(slots.every((index) => index < 3));
});

test('إعادة حساب المواضع للقائمة نفسها لا تُنشئ مفاتيح مكررة', () => {
  const settings = settingsWith({ homeFeed: { maxPerDay: 3 } });
  const first = planAdSlots({ settings, placement: 'home_feed', itemCount: 30 });
  const second = planAdSlots({ settings, placement: 'home_feed', itemCount: 30 });
  assert.deepEqual(first, second, 'المواضع حتمية للقائمة والإعدادات نفسها');
  const keys = first.map((index) => adSlotKey('home_feed', index, 0));
  assert.equal(new Set(keys).size, keys.length);
});

test('تقليل السقف بعد بداية اليوم يقلّل ما يُعرض فعلاً', () => {
  const before = planAdSlots({
    settings: settingsWith({ homeFeed: { maxPerDay: 5 } }),
    placement: 'home_feed',
    itemCount: 60,
  });
  const after = planAdSlots({
    settings: settingsWith({ homeFeed: { maxPerDay: 5, usedToday: 4 } }),
    placement: 'home_feed',
    itemCount: 60,
  });
  assert.equal(before.length, 5);
  assert.equal(after.length, 1, 'المتبقي بعد 4 ظهورات = إعلان واحد');
});

test('مواضع القصص (Stories) مستقلة عن التغذية والريلز', () => {
  const settings = settingsWith({});
  assert.equal(planAdSlots({ settings, placement: 'stories', itemCount: 30 }).length, 0,
    'الموضع مغلق في هذه الإعدادات');
  assert.ok(planAdSlots({ settings, placement: 'home_feed', itemCount: 30 }).length > 0);
});


test('فهرس Reels يعتمد عدد شرائح التسلسل الفعلي (ريل + إعلان)', () => {
  const reels = 7;
  const placements = planAdSlots({
    settings: settingsWith({ reels: { maxPerDay: 5, insertAfterItems: 3, minIntervalItems: 2 } }),
    placement: 'reels',
    itemCount: reels,
  });
  assert.ok(placements.length > 0, 'لا مواضع إعلان في هذا الاختبار');
  const sequenceLength = reels + placements.length;

  // آخر شريحة في التسلسل (قد تكون إعلاناً) يجب أن تُبلَغ بالتمرير.
  const lastIndex = reelActiveIndex({
    scrollTop: (sequenceLength - 1) * 800,
    slideHeight: 800,
    itemCount: sequenceLength,
  });
  assert.equal(lastIndex, sequenceLength - 1);
  // لو حُسب الفهرس بعدد الريلز وحده لتوقّف التمرير قبل آخر الشرائح.
  assert.ok(lastIndex > reels - 1, 'الفهرس القديم كان يتوقف عند عدد الريلز');
});

test('فهرس Reels يُقيَّد ضمن التسلسل ولا يُخرج قيمة سالبة', () => {
  assert.equal(reelActiveIndex({ scrollTop: 0, slideHeight: 800, itemCount: 5 }), 0);
  assert.equal(reelActiveIndex({ scrollTop: -400, slideHeight: 800, itemCount: 5 }), 0);
  assert.equal(reelActiveIndex({ scrollTop: 99_999, slideHeight: 800, itemCount: 5 }), 4);
  // حاوية بلا ارتفاع بعد: لا قسمة على صفر.
  assert.equal(reelActiveIndex({ scrollTop: 0, slideHeight: 0, itemCount: 3 }), 0);
  // تسلسل فارغ (لا ريلز ولا إعلانات): الفهرس صفر بلا كسر.
  assert.equal(reelActiveIndex({ scrollTop: 1600, slideHeight: 800, itemCount: 0 }), 0);
});

test('فتح ريل بواسطة openReel يجد الشريحة الصحيحة بعد إدراج الإعلانات', () => {
  // محاكاة بناء التسلسل نفسه في ReelsPage: ريل، ثم إعلان، ثم ريل…
  const reels = ['r1', 'r2', 'r3', 'r4'];
  const placements = [0, 2];
  const sequence: Array<{ kind: 'reel'; id: string } | { kind: 'ad'; key: string }> = [];
  reels.forEach((id, index) => {
    sequence.push({ kind: 'reel', id });
    if (placements.includes(index)) sequence.push({ kind: 'ad', key: `ad-${index}` });
  });

  const target = 'r4';
  const index = sequence.findIndex(item => item.kind === 'reel' && item.id === target);
  assert.equal(index, 5, 'الريل الرابع بعد إعلانين يجب أن يكون في الفهرس 5');
  const resolved = reelActiveIndex({
    scrollTop: index * 900,
    slideHeight: 900,
    itemCount: sequence.length,
  });
  assert.equal(resolved, index, 'موضع التمرير المستعاد يجب أن يطابق الشريحة نفسها');
});

test('بوّابة إعلان القصص تسمح بطلب واحد فقط حتى إعادة الفتح', () => {
  const gate = createStoryAdRequestGate();
  assert.equal(gate.hasRequested(), false);
  assert.equal(gate.shouldRequest(), true, 'الطلب الأول مسموح');
  assert.equal(gate.hasRequested(), true);
  // إعادة الرسم تستدعي الأثر مرة أخرى: لا طلب ثانٍ ولا إعلان مكرر.
  assert.equal(gate.shouldRequest(), false);
  assert.equal(gate.shouldRequest(), false);
  gate.reset();
  assert.equal(gate.shouldRequest(), true, 'فتح جديد يسمح بطلب جديد');
});


test('رفض الحجز يمنع العرض ولا يثبّت ولا يحرّر شيئاً', async () => {
  let shown = 0;
  const confirmed: string[] = [];
  const cancelled: string[] = [];

  const result = await runReservedAdFlow({
    reserve: async () => ({ allowed: false, reason: 'daily_cap' }),
    show: async () => {
      shown += 1;
      return { kind: 'ad', provider: 'gam', adUnit: '/net/feed' };
    },
    confirm: async (id) => {
      confirmed.push(id);
      return true;
    },
    cancel: async (id) => {
      cancelled.push(id);
      return true;
    },
  });

  assert.equal(result.kind, 'none');
  assert.equal(result.kind === 'none' ? result.reason : null, 'daily_cap');
  assert.equal(shown, 0, 'لا عرض إعلان بعد رفض الحجز');
  assert.deepEqual(confirmed, []);
  assert.deepEqual(cancelled, []);
});

test('ظهور إعلان فعلي يُثبّت الظهور ولا يحرّر الحجز', async () => {
  const confirmed: string[] = [];
  const cancelled: string[] = [];

  const result = await runReservedAdFlow({
    reserve: async () => ({ allowed: true, impressionId: 'imp-1' }),
    show: async () => ({ kind: 'ad', provider: 'gam', adUnit: '/net/reels' }),
    confirm: async (id) => {
      confirmed.push(id);
      return true;
    },
    cancel: async (id) => {
      cancelled.push(id);
      return true;
    },
  });

  assert.equal(result.kind, 'ad');
  assert.deepEqual(confirmed, ['imp-1'], 'يُثبَّت الظهور بعد وقوعه');
  assert.deepEqual(cancelled, [], 'لا يُحرَّر حجز استُهلك بظهور فعلي');
});

test('عدم توفر مخزون يحرّر الحجز ولا يُثبّت ظهوراً', async () => {
  const confirmed: string[] = [];
  const cancelled: string[] = [];

  const result = await runReservedAdFlow({
    reserve: async () => ({ allowed: true, impressionId: 'imp-2' }),
    show: async () => ({ kind: 'none', reason: 'no_inventory' }),
    confirm: async (id) => {
      confirmed.push(id);
      return true;
    },
    cancel: async (id) => {
      cancelled.push(id);
      return true;
    },
  });

  assert.equal(result.kind, 'none');
  assert.equal(result.kind === 'none' ? result.reason : null, 'no_inventory');
  assert.deepEqual(confirmed, [], 'لا تثبيت بلا ظهور');
  assert.deepEqual(cancelled, ['imp-2'], 'الحجز يُحرَّر فلا تُستهلك الحصة');
});

test('فشل التثبيت fail-closed، وفشل التحرير لا يُسقط المسار', async () => {
  const shown = await runReservedAdFlow({
    reserve: async () => ({ allowed: true, impressionId: 'imp-3' }),
    show: async () => ({ kind: 'ad', provider: 'gam', adUnit: '/net/feed' }),
    confirm: async () => {
      throw new Error('network');
    },
    cancel: async () => true,
  });
  // ظهور وقع لكن الخادم لم يثبّته: لا نجاح إعلان (fail-closed).
  assert.equal(shown.kind, 'none');
  assert.equal(shown.kind === 'none' ? shown.reason : null, 'error');

  const missing = await runReservedAdFlow({
    reserve: async () => ({ allowed: true, impressionId: 'imp-4' }),
    show: async () => ({ kind: 'none', reason: 'no_inventory' }),
    confirm: async () => true,
    cancel: async () => {
      throw new Error('network');
    },
  });
  // لا ظهور: فشل التحرير لا يمنع إكمال المسار، والحجز ينتهي بمهلته.
  assert.equal(missing.kind, 'none');
});

test('حجز بلا معرّف لا يُعدّ حجزاً صالحاً فلا عرض', async () => {
  let shown = 0;
  const reservation: AdReservation = { allowed: true, impressionId: '' };
  const result = await runReservedAdFlow({
    reserve: async () => reservation,
    show: async () => {
      shown += 1;
      return { kind: 'ad', provider: 'gam', adUnit: '/net/feed' };
    },
    confirm: async () => true,
    cancel: async () => true,
  });
  // بلا معرّف لا يمكن تثبيت الظهور ولا تحريره → لا عرض.
  assert.equal(result.kind, 'none');
  assert.equal(result.kind === 'none' ? result.reason : null, 'error');
  assert.equal(shown, 0);
});

// ——— الظهور الفعلي (impressionViewable) لا العرض ———

test('إعلان الويب: لا تثبيت عند العرض، ويُثبَّت مرة واحدة عند impressionViewable', async () => {
  const confirmed: string[] = [];
  const cancelled: string[] = [];
  let markViewable: (() => void) | null = null;
  const viewable = new Promise<void>((resolve) => {
    markViewable = resolve;
  });

  const result = await runReservedAdFlow({
    reserve: async () => ({ allowed: true, impressionId: 'imp-view' }),
    show: async () => ({ kind: 'ad', provider: 'gam', adUnit: '/net/feed', viewable }),
    confirm: async (id) => {
      confirmed.push(id);
      return true;
    },
    cancel: async (id) => {
      cancelled.push(id);
      return true;
    },
  });

  assert.equal(result.kind, 'ad');
  // العرض وحده ليس ظهوراً: لا تثبيت قبل impressionViewable.
  assert.deepEqual(confirmed, [], 'ثُبّت الظهور عند العرض');
  assert.deepEqual(cancelled, []);

  markViewable?.();
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(confirmed, ['imp-view'], 'لم يُثبَّت الظهور بعد impressionViewable');
  assert.deepEqual(cancelled, [], 'حجز استُهلك بظهور فعلي');
});

test('إلغاء التركيب بعد العرض وقبل الظهور: تحرير فوري بلا تثبيت ولا انتظار', async () => {
  const controller = new AbortController();
  const confirmed: string[] = [];
  const cancelled: string[] = [];
  let markViewable: (() => void) | null = null;
  const viewable = new Promise<void>((resolve) => {
    markViewable = resolve;
  });

  const result = await runReservedAdFlow(
    {
      reserve: async () => ({ allowed: true, impressionId: 'imp-unmount' }),
      show: async () => ({
        kind: 'ad',
        provider: 'gam',
        adUnit: '/net/feed',
        viewable,
      }),
      confirm: async (id) => {
        confirmed.push(id);
        return true;
      },
      cancel: async (id) => {
        cancelled.push(id);
        return true;
      },
    },
    { signal: controller.signal },
  );
  assert.equal(result.kind, 'ad');

  // إزالة البطاقة (unmount) تحرّر الحجز فوراً، بلا انتظار impressionViewable.
  controller.abort();
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(cancelled, ['imp-unmount']);
  assert.deepEqual(confirmed, [], 'ثُبّت ظهور بعد إزالة الحاوية');

  // حدث ظهور متأخر بعد الإلغاء لا يثبّت شيئاً.
  markViewable?.();
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(confirmed, []);
  assert.deepEqual(cancelled, ['imp-unmount']);
});

test('وعد ظهور يُرفض (لا يتحقق): يُحرَّر الحجز بلا تثبيت', async () => {
  const confirmed: string[] = [];
  const cancelled: string[] = [];
  const viewable = Promise.reject(new Error('no viewable'));
  // لا وعد مرفوض بلا معالَج في الاختبار: المسار نفسه يعالج الرفض ويحرّر.
  viewable.catch(() => undefined);

  const result = await runReservedAdFlow({
    reserve: async () => ({ allowed: true, impressionId: 'imp-reject' }),
    show: async () => ({ kind: 'ad', provider: 'gam', adUnit: '/net/feed', viewable }),
    confirm: async (id) => {
      confirmed.push(id);
      return true;
    },
    cancel: async (id) => {
      cancelled.push(id);
      return true;
    },
  });
  assert.equal(result.kind, 'ad');

  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(confirmed, [], 'ثُبّت ظهور بلا impressionViewable');
  assert.deepEqual(cancelled, ['imp-reject']);
});

test('مهلة انتظار الظهور: لا تثبيت ويُحرَّر الحجز بعدها', async () => {
  const confirmed: string[] = [];
  const cancelled: string[] = [];
  const timers: Array<{ callback: () => void; ms: number }> = [];
  let markViewable: (() => void) | null = null;
  const viewable = new Promise<void>((resolve) => {
    markViewable = resolve;
  });

  const result = await runReservedAdFlow(
    {
      reserve: async () => ({ allowed: true, impressionId: 'imp-timeout' }),
      show: async () => ({ kind: 'ad', provider: 'gam', adUnit: '/net/feed', viewable }),
      confirm: async (id) => {
        confirmed.push(id);
        return true;
      },
      cancel: async (id) => {
        cancelled.push(id);
        return true;
      },
    },
    {
      viewableTimeoutMs: 9000,
      // مؤقّت مستقل عن مهلة تحميل الإعلان، ويُحقن في الاختبار.
      schedule: (callback, ms) => {
        timers.push({ callback, ms });
        return timers.length;
      },
      cancelSchedule: () => undefined,
    },
  );
  assert.equal(result.kind, 'ad');
  assert.equal(timers.length, 1, 'لم تُجدول مهلة الظهور');
  assert.equal(timers[0].ms, 9000, 'مهلة الظهور ليست المستقلة المضبوطة');

  // انتهت المهلة بلا impressionViewable: تحرير بلا تثبيت.
  timers[0].callback();
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(cancelled, ['imp-timeout']);
  assert.deepEqual(confirmed, [], 'ثُبّت ظهور بعد انتهاء المهلة');

  // حدث ظهور متأخر بعد المهلة لا يثبّت.
  markViewable?.();
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(confirmed, []);
  assert.deepEqual(cancelled, ['imp-timeout']);
});

test('انتهاء صلاحية الحجز قبل الظهور: لا تثبيت ويُحرَّر الحجز', async () => {
  const confirmed: string[] = [];
  const cancelled: string[] = [];
  let now = 10_000;
  let markViewable: (() => void) | null = null;
  const viewable = new Promise<void>((resolve) => {
    markViewable = resolve;
  });

  const result = await runReservedAdFlow(
    {
      reserve: async () => ({ allowed: true, impressionId: 'imp-expired' }),
      show: async () => ({ kind: 'ad', provider: 'gam', adUnit: '/net/feed', viewable }),
      confirm: async (id) => {
        confirmed.push(id);
        return true;
      },
      cancel: async (id) => {
        cancelled.push(id);
        return true;
      },
    },
    {
      now: () => now,
      schedule: () => 1,
      cancelSchedule: () => undefined,
      viewableTimeoutMs: 60_000,
    },
  );
  assert.equal(result.kind, 'ad');

  // مضت مهلة الحجز (دقيقتان) قبل ظهور فعلي: لا تثبيت.
  now += 2 * 60 * 1000 + 1;
  markViewable?.();
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(confirmed, [], 'ثُبّت ظهور بعد انتهاء صلاحية الحجز');
  assert.deepEqual(cancelled, ['imp-expired']);
});

test('الظهور قبل انتهاء الحجز يثبّت الظهور مرة واحدة', async () => {
  const confirmed: string[] = [];
  const cancelled: string[] = [];
  let now = 1_000;
  const viewable = Promise.resolve();

  const result = await runReservedAdFlow(
    {
      reserve: async () => ({ allowed: true, impressionId: 'imp-in-time' }),
      show: async () => ({ kind: 'ad', provider: 'gam', adUnit: '/net/feed', viewable }),
      confirm: async (id) => {
        confirmed.push(id);
        return true;
      },
      cancel: async (id) => {
        cancelled.push(id);
        return true;
      },
    },
    {
      now: () => now,
      schedule: () => 1,
      cancelSchedule: () => undefined,
    },
  );
  assert.equal(result.kind, 'ad');
  now += 30_000;
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(confirmed, ['imp-in-time']);
  assert.deepEqual(cancelled, []);
});

// ——— وصول إعدادات الإعلانات بعد بدء التصفح: الريل نفسه ———

test('وصول إعدادات الإعلانات بعد بدء التصفح لا يغيّر الريل الظاهر', () => {
  const posts = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const keyFor = (index: number) => `ad-after-${index}`;

  // قبل وصول الإعدادات: لا شرائح إعلان، والمستخدم على الريل c بالفهرس 2.
  const before = buildReelsSequence({ posts, adSlots: [], adKeyForSlot: keyFor });
  assert.equal(before[2].kind === 'reel' ? before[2].post.id : null, 'c');
  assert.equal(reelsAnchorIndex(before, 'c', 2), 2);

  // وصلت الإعدادات: موضع إعلان بعد الريل a ⇒ الفهرس يتغيّر، والريل نفسه يُوجد.
  const after = buildReelsSequence({ posts, adSlots: [0], adKeyForSlot: keyFor });
  assert.equal(after[1].kind, 'ad');
  assert.equal(reelsAnchorIndex(after, 'c', 2), 3, 'لم يُعَد ضبط الريل نفسه');
  assert.equal(
    after[reelsAnchorIndex(after, 'c', 2)].kind === 'reel'
      ? (after[reelsAnchorIndex(after, 'c', 2)] as { post: { id: string } }).post.id
      : null,
    'c',
  );

  // بلا معرّف سابق أو بمعرّف غائب: لا قفز إلى أول ريل.
  assert.equal(reelsAnchorIndex(after, null, 2), 2);
  assert.equal(reelsAnchorIndex(after, 'gone', 2), 2);

  // إسقاط شريحة إعلان لم تظهر يعيد الفهرس إلى موضعه بلا قفز.
  const dropped = buildReelsSequence({
    posts,
    adSlots: [0],
    adKeyForSlot: keyFor,
    droppedAdKeys: new Set([keyFor(0)]),
  });
  assert.equal(reelsAnchorIndex(dropped, 'b', 1), 1);
});

test('فشل الإعلان الظاهر: الريل التالي يحل مكانه لا السابق', () => {
  const posts = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const keyFor = (index: number) => `ad-current-${index}`;
  const sequence = buildReelsSequence({ posts, adSlots: [0], adKeyForSlot: keyFor });
  // التسلسل: a, ad, b, c ⇒ الإعلان في الفهرس 1 هو الشريحة الظاهرة.
  assert.equal(sequence[1].kind, 'ad');
  assert.equal(nextReelIdAfter(sequence, 1), 'b', 'الريل التالي لم يُحدَّد');

  // بعد إسقاطه، الريل b يأخذ الموضع نفسه (1) ولا يعود التمرير إلى a.
  const afterDrop = sequence.filter((_item, index) => index !== 1);
  const nextAfterDrop = afterDrop[1];
  assert.equal(
    nextAfterDrop.kind === 'reel' ? nextAfterDrop.post.id : null,
    nextReelIdAfter(sequence, 1),
    'الموضع بعد الإسقاط ليس الريل التالي',
  );
  assert.equal(reelsAnchorIndex(afterDrop, 'b', 1), 1);

  // إعلان أخير بلا ريل تالٍ: لا انتقال (null)، فيبقى الموضع كما هو.
  const last = buildReelsSequence({ posts, adSlots: [2], adKeyForSlot: keyFor });
  assert.equal(last[3].kind, 'ad');
  assert.equal(nextReelIdAfter(last, 3), null);

  // لا ريل تالٍ بعد الإعلان الظاهر: لا قفز ولا تكرار مقطع.
  assert.equal(
    nextReelIdAfter<{ id: string }>([{ kind: 'ad', key: 'x' }], 0),
    null,
  );
  assert.equal(nextReelIdAfter(sequence, -1), null);
});

// ——— إلغاء الطلب واستثناءاته: لا عرض ولا ظهور وهمي ولا وعد مرفوض ———

test('إلغاء قبل بدء الطلب: لا حجز ولا عرض ولا تثبيت', async () => {
  const controller = new AbortController();
  controller.abort();
  let reserved = 0;
  let shown = 0;

  const result = await runReservedAdFlow(
    {
      reserve: async () => {
        reserved += 1;
        return { allowed: true, impressionId: 'imp-late' };
      },
      show: async () => {
        shown += 1;
        return { kind: 'ad', provider: 'gam', adUnit: '/net/feed' };
      },
      confirm: async () => true,
      cancel: async () => true,
    },
    { signal: controller.signal },
  );

  assert.equal(result.kind, 'none');
  assert.equal(result.kind === 'none' ? result.reason : null, 'cancelled');
  assert.equal(reserved, 0, 'لا حجز بعد الإلغاء');
  assert.equal(shown, 0, 'لا عرض بعد الإلغاء');
});

test('إلغاء بين الحجز والعرض: يحرّر الحجز ولا يعرض ولا يثبّت', async () => {
  const controller = new AbortController();
  const confirmed: string[] = [];
  const cancelled: string[] = [];
  let shown = 0;

  const result = await runReservedAdFlow(
    {
      reserve: async () => {
        // أُلغي الطلب بعد وصول الحجز وقبل العرض (تغيّر موضع/إلغاء تركيب).
        controller.abort();
        return { allowed: true, impressionId: 'imp-gap' };
      },
      show: async () => {
        shown += 1;
        return { kind: 'ad', provider: 'gam', adUnit: '/net/feed' };
      },
      confirm: async (id) => {
        confirmed.push(id);
        return true;
      },
      cancel: async (id) => {
        cancelled.push(id);
        return true;
      },
    },
    { signal: controller.signal },
  );

  assert.equal(result.kind, 'none');
  assert.equal(result.kind === 'none' ? result.reason : null, 'cancelled');
  assert.equal(shown, 0, 'لا عرض إعلان ملغى');
  assert.deepEqual(confirmed, [], 'لا تثبيت لإعلان لم يُعرض');
  assert.deepEqual(cancelled, ['imp-gap'], 'الحجز يُحرَّر فلا يعلق السقف');
});

test('إلغاء أثناء العرض بعد ظهور داخل التدفق: لا يثبّت ظهوراً أُزيلت حاويته', async () => {
  const controller = new AbortController();
  const confirmed: string[] = [];
  const cancelled: string[] = [];

  const result = await runReservedAdFlow(
    {
      reserve: async () => ({ allowed: true, impressionId: 'imp-shown' }),
      show: async () => {
        controller.abort();
        // المزوّد رمى الظهور بعد أن أُزيلت الحاوية (إلغاء تركيب/تغيّر موضع).
        return { kind: 'ad', provider: 'gam', adUnit: '/net/reels' };
      },
      confirm: async (id) => {
        confirmed.push(id);
        return true;
      },
      cancel: async (id) => {
        cancelled.push(id);
        return true;
      },
    },
    { signal: controller.signal },
  );

  assert.equal(result.kind, 'none', 'إعلان أُزيلت حاويته لا يُعرض كظهور');
  assert.equal(result.kind === 'none' ? result.reason : null, 'cancelled');
  assert.deepEqual(confirmed, [], 'لا تثبيت ظهور لإعلان لم يعد معروضاً');
  assert.deepEqual(cancelled, ['imp-shown'], 'الحجز يُحرَّر فلا تُحسب حصة');
});

test('إلغاء أثناء عرض ملء الشاشة: الظهور وقع فعلاً فيُثبَّت', async () => {
  const controller = new AbortController();
  const confirmed: string[] = [];
  const cancelled: string[] = [];

  const result = await runReservedAdFlow(
    {
      reserve: async () => ({ allowed: true, impressionId: 'imp-full' }),
      show: async () => {
        controller.abort();
        // Interstitial أصلي عرض نفسه فوق التطبيق وانتهى.
        return { kind: 'ad', provider: 'admob', adUnit: 'ca-app-pub-1/2', fullscreen: true };
      },
      confirm: async (id) => {
        confirmed.push(id);
        return true;
      },
      cancel: async (id) => {
        cancelled.push(id);
        return true;
      },
    },
    { signal: controller.signal },
  );

  assert.equal(result.kind, 'ad', 'ظهور ملء الشاشة وقع فعلاً');
  assert.deepEqual(confirmed, ['imp-full'], 'يُثبَّت الظهور الواقع');
  assert.deepEqual(cancelled, [], 'لا يُحرَّر ظهور وقع');
});

test('إلغاء أثناء العرض بلا ظهور: يحرّر الحجز ولا يثبّت', async () => {
  const controller = new AbortController();
  const confirmed: string[] = [];
  const cancelled: string[] = [];

  const result = await runReservedAdFlow(
    {
      reserve: async () => ({ allowed: true, impressionId: 'imp-cancel' }),
      show: async () => {
        controller.abort();
        return { kind: 'none', reason: 'cancelled' };
      },
      confirm: async (id) => {
        confirmed.push(id);
        return true;
      },
      cancel: async (id) => {
        cancelled.push(id);
        return true;
      },
    },
    { signal: controller.signal },
  );

  assert.equal(result.kind, 'none');
  assert.equal(result.kind === 'none' ? result.reason : null, 'cancelled');
  assert.deepEqual(confirmed, []);
  assert.deepEqual(cancelled, ['imp-cancel'], 'لا تُستهلك حصة على إعلان ملغى');
});

test('استثناء الحجز أو العرض: error بلا وعد مرفوض وبلا عرض', async () => {
  let reservedShown = 0;
  const reserveThrew = await runReservedAdFlow({
    reserve: async () => {
      throw new Error('network');
    },
    show: async () => {
      reservedShown += 1;
      return { kind: 'ad', provider: 'gam', adUnit: '/net/feed' };
    },
    confirm: async () => true,
    cancel: async () => true,
  });
  // الاستثناء لا يخرج من المسار كوعد مرفوض: النتيجة قيمة لا رمي.
  assert.equal(reserveThrew.kind, 'none');
  assert.equal(reserveThrew.kind === 'none' ? reserveThrew.reason : null, 'error');
  assert.equal(reservedShown, 0, 'لا عرض بلا حجز');

  const cancelled: string[] = [];
  const showThrew = await runReservedAdFlow({
    reserve: async () => ({ allowed: true, impressionId: 'imp-throw' }),
    show: async () => {
      throw new Error('gpt');
    },
    confirm: async () => true,
    cancel: async (id) => {
      cancelled.push(id);
      return true;
    },
  });
  assert.equal(showThrew.kind, 'none');
  assert.equal(showThrew.kind === 'none' ? showThrew.reason : null, 'error');
  assert.deepEqual(cancelled, ['imp-throw'], 'الحجز يُحرَّر بعد استثناء العرض');
});

test('فشل التحرير لا يترك وعداً مرفوضاً، وفشل التثبيت لا يُبقي ظهوراً معتمداً', async () => {
  const released = await runReservedAdFlow({
    reserve: async () => ({ allowed: true, impressionId: 'imp-r1' }),
    show: async () => ({ kind: 'none', reason: 'no_inventory' }),
    confirm: async () => true,
    cancel: async () => {
      throw new Error('network');
    },
  });
  assert.equal(released.kind, 'none');
  assert.equal(released.kind === 'none' ? released.reason : null, 'no_inventory');

  const cancelled: string[] = [];
  const confirmedFail = await runReservedAdFlow({
    reserve: async () => ({ allowed: true, impressionId: 'imp-r2' }),
    show: async () => ({ kind: 'ad', provider: 'admob', adUnit: 'ca-app-pub-1/2', fullscreen: true }),
    confirm: async () => {
      throw new Error('network');
    },
    cancel: async (id) => {
      cancelled.push(id);
      return true;
    },
  });
  // الظهور لم يُثبَّت خادمياً: لا نجاح إعلان ولا ظهور معتمد، وتُجرَّب التحرير.
  assert.equal(confirmedFail.kind, 'none');
  assert.equal(confirmedFail.kind === 'none' ? confirmedFail.reason : null, 'error');
  assert.deepEqual(cancelled, ['imp-r2'], 'يُحرَّر الحجز بعد فشل التثبيت');
});

test('تثبيت أو تحرير مرة واحدة فقط لكل مسار', async () => {
  const calls: string[] = [];
  await runReservedAdFlow({
    reserve: async () => ({ allowed: true, impressionId: 'imp-once' }),
    show: async () => ({ kind: 'ad', provider: 'gam', adUnit: '/net/feed' }),
    confirm: async (id) => {
      calls.push(`confirm:${id}`);
      return true;
    },
    cancel: async (id) => {
      calls.push(`cancel:${id}`);
      return true;
    },
  });
  assert.deepEqual(calls, ['confirm:imp-once'], 'تثبيت واحد بلا تكرار');

  const noneCalls: string[] = [];
  await runReservedAdFlow({
    reserve: async () => ({ allowed: true, impressionId: 'imp-once-none' }),
    show: async () => ({ kind: 'none', reason: 'no_inventory' }),
    confirm: async (id) => {
      noneCalls.push(`confirm:${id}`);
      return true;
    },
    cancel: async (id) => {
      noneCalls.push(`cancel:${id}`);
      return true;
    },
  });
  assert.deepEqual(noneCalls, ['cancel:imp-once-none'], 'تحرير واحد بلا تكرار');
});

test('المهلة والملكية يُحسمان في الخادم: العميل يرسل معرّف الحجز وحده', async () => {
  // العميل لا يعرف صاحبه ولا تاريخ انتهاء الحجز ولا يمرّر أي معرّف مستخدم؛
  // الملكية (auth.uid()) والمهلة (دقيقتان) والسقف كلها في دوال الخادم:
  // reserve(placement, provider) ثم confirm/cancel(impression_id).
  // لا قاعدة بيانات ولا اتصال Supabase هنا، فحالات «حجز مستخدم آخر» و«حجز
  // منتهٍ» لا يمكن اختبارها في هذه البيئة — تُختبر في الخادم وحده.
  const confirmed: string[] = [];
  const result = await runReservedAdFlow({
    reserve: async () => ({ allowed: true, impressionId: 'imp-server' }),
    show: async () => ({ kind: 'ad', provider: 'gam', adUnit: '/net/feed' }),
    confirm: async (id) => {
      confirmed.push(id);
      return true;
    },
    cancel: async () => true,
  });
  assert.equal(result.kind, 'ad');
  assert.deepEqual(confirmed, ['imp-server'], 'معرّف الحجز وحده يمرّ للتثبيت');
});



// ——— طلب كسول لموضع إعلاني: بعيد لا يُطلب، وقريب يُطلب مرة واحدة ———

test('الموضع البعيد لا يُطلب، والقريب يُطلب مرة واحدة فقط', () => {
  const controller = createAdSlotController();

  // بطاقة بعيدة: لم يصلها المراقب، فلا طلب ولا حالة.
  assert.equal(controller.stateOf('home_feed:0'), 'idle');
  assert.equal(controller.decided('home_feed:0'), false);

  // بطاقة اقتربت: أول مطالبة تنجح، وما بعدها لا يكرر الطلب.
  assert.equal(controller.claim('home_feed:0'), true, 'الموضع القريب يجب أن يُطلب');
  assert.equal(controller.claim('home_feed:0'), false, 'طلب مكرر للموضع نفسه');
  assert.equal(controller.stateOf('home_feed:0'), 'requested');

  controller.settle('home_feed:0', 'ad');
  assert.equal(controller.stateOf('home_feed:0'), 'ad');
  assert.equal(controller.decided('home_feed:0'), true);
  assert.equal(controller.claim('home_feed:0'), false, 'موضع ظهر فيه إعلان لا يُعاد طلبه');

  // موضع آخر مستقل تماماً: البعيد لا يتأثر بقرار الأول.
  assert.equal(controller.claim('home_feed:3'), true);
});

test('موضع فشل أو أُلغي لا يُعاد طلبه عند العودة إليه', () => {
  const controller = createAdSlotController();
  assert.equal(controller.claim('home_feed:1'), true);
  controller.settle('home_feed:1', 'none');

  // عودة إلى النطاق بعد فشل أو إلغاء: لا طلب ثانٍ.
  assert.equal(controller.claim('home_feed:1'), false, 'أُعيد طلب موضع فشل');
  assert.equal(controller.decided('home_feed:1'), true);

  // عدة بطاقات في صفحة واحدة: طلب لكل موضع، ولا تكرار لأي منها.
  const claims = ['home_feed:4', 'home_feed:5', 'home_feed:4', 'home_feed:5', 'home_feed:4'];
  assert.deepEqual(claims.map((key) => controller.claim(key)), [true, true, false, false, false]);
});

// ——— تسلسل Reels: لا شريحة إعلان فارغة ولا ريل محذوف ———

const reelPosts = [{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }, { id: 'p4' }];
const reelAdKey = (index: number) => `ad:${index}`;

const sequenceLabels = (sequence: AdSequenceItem<{ id: string }>[]) =>
  sequence.map((item) => (item.kind === 'reel' ? item.post.id : item.key));

test('إعلان لم يظهر تُسقط شريحته وحدها، وتبقى كل الريلز بترتيبها', () => {
  const full = buildReelsSequence({ posts: reelPosts, adSlots: [1], adKeyForSlot: reelAdKey });
  assert.deepEqual(sequenceLabels(full), ['p1', 'p2', 'ad:1', 'p3', 'p4']);

  const dropped = buildReelsSequence({
    posts: reelPosts,
    adSlots: [1],
    adKeyForSlot: reelAdKey,
    droppedAdKeys: new Set(['ad:1']),
  });
  // لا شريحة إعلان فارغة (سوداء)، ولا ريل أو منشور محذوف.
  assert.deepEqual(sequenceLabels(dropped), ['p1', 'p2', 'p3', 'p4']);
});

test('إظهار إعلان يُبقيه في مكانه، وبلا مواضع لا إعلانات', () => {
  const shown = buildReelsSequence({ posts: reelPosts, adSlots: [0, 2], adKeyForSlot: reelAdKey });
  assert.deepEqual(sequenceLabels(shown), ['p1', 'ad:0', 'p2', 'p3', 'ad:2', 'p4']);

  const none = buildReelsSequence({ posts: reelPosts, adSlots: [], adKeyForSlot: reelAdKey });
  assert.deepEqual(sequenceLabels(none), ['p1', 'p2', 'p3', 'p4']);
});

test('إسقاط شريحة إعلان يُثبّت التمرير على الفيديو نفسه', () => {
  const full = buildReelsSequence({ posts: [{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }], adSlots: [0], adKeyForSlot: reelAdKey });
  // التسلسل: p1, ad:0, p2, p3 — والمستخدم على p2 في الفهرس 2.
  assert.equal(reelsIndexForPost(full, 'p2'), 2);

  const dropped = buildReelsSequence({
    posts: [{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }],
    adSlots: [0],
    adKeyForSlot: reelAdKey,
    droppedAdKeys: new Set(['ad:0']),
  });
  // بعد الإسقاط: p1, p2, p3 — الفهرس الجديد للفيديو نفسه 1، لا 0 ولا 2.
  assert.equal(reelsIndexForPost(dropped, 'p2'), 1, 'التمرير يجب أن يتبع الفيديو نفسه');

  // فيديو غير موجود (تبدّل الدفعة) أو بلا معرّف: البداية بلا رمي.
  assert.equal(reelsIndexForPost(dropped, 'missing'), 0);
  assert.equal(reelsIndexForPost(dropped, null), 0);
});

// ——— إعلان القصص: الفاصل الأدنى ———

function storiesSettings(overrides: {
  globalEnabled?: boolean;
  enabled?: boolean;
  maxPerDay?: number;
  insertAfter?: number;
  minInterval?: number;
  usedToday?: number;
}): AdsSettings {
  const disabled = { enabled: false, maxPerDay: 0, insertAfterItems: 3, minIntervalItems: 2, usedToday: 0 };
  return {
    globalEnabled: overrides.globalEnabled ?? true,
    placements: {
      home_feed: { placement: 'home_feed', ...disabled },
      reels: { placement: 'reels', ...disabled },
      stories: {
        placement: 'stories',
        enabled: overrides.enabled ?? true,
        maxPerDay: overrides.maxPerDay ?? 5,
        insertAfterItems: overrides.insertAfter ?? 2,
        minIntervalItems: overrides.minInterval ?? 4,
        usedToday: overrides.usedToday ?? 0,
      },
    },
  };
}

test('الفاصل الأدنى أكبر من عدد العناصر قبل الإعلان يمنع التقارب', () => {
  // insertAfterItems = 2 لكن minIntervalItems = 4: الفاصل الفعلي 4.
  const settings = storiesSettings({ insertAfter: 2, minInterval: 4 });
  assert.equal(storyAdDue({ settings, groupsSinceAd: 0 }), false);
  assert.equal(storyAdDue({ settings, groupsSinceAd: 1 }), false);
  assert.equal(storyAdDue({ settings, groupsSinceAd: 2 }), false, 'insertAfterItems وحده لا يكفي');
  assert.equal(storyAdDue({ settings, groupsSinceAd: 3 }), false);
  assert.equal(storyAdDue({ settings, groupsSinceAd: 4 }), true, 'الإعلان بعد أربع مجموعات');
});

test('عدد العناصر قبل الإعلان أكبر من الفاصل الأدنى يمنع التقارب أيضاً', () => {
  const settings = storiesSettings({ insertAfter: 5, minInterval: 1 });
  assert.equal(storyAdDue({ settings, groupsSinceAd: 4 }), false);
  assert.equal(storyAdDue({ settings, groupsSinceAd: 5 }), true);
});

test('لا إعلان قصص عند إغلاق الموضع أو المفتاح العام أو بلوغ السقف', () => {
  assert.equal(storyAdDue({ settings: storiesSettings({ enabled: false }), groupsSinceAd: 9 }), false);
  assert.equal(storyAdDue({ settings: storiesSettings({ globalEnabled: false }), groupsSinceAd: 9 }), false);
  assert.equal(storyAdDue({ settings: storiesSettings({ maxPerDay: 3, usedToday: 3 }), groupsSinceAd: 9 }), false);
  assert.equal(storyAdDue({ settings: null, groupsSinceAd: 9 }), false);
  // بلا حساب مجموعات (0) لا إعلان قبل أي مجموعة مستخدمين.
  assert.equal(storyAdDue({ settings: storiesSettings({}), groupsSinceAd: 0 }), false);
});



// ——— قرار بطاقة إعلان: لا مزوّد/لا وحدة تصل إلى الأب بدل شريحة فارغة ———

const decisionReason = (settings: AdsSettings | null, hasUnit: boolean): string | null => {
  const decision = adSlotDecision({ settings, placement: 'home_feed', hasUnit });
  return decision.canRequest ? 'request' : decision.reason;
};

test('الإعدادات لم تصل: لا قرار ولا إبلاغ (لا حسم قبل وصول الإعدادات)', () => {
  assert.equal(decisionReason(null, true), null, 'لا سبب قبل وصول الإعدادات');
  assert.equal(decisionReason(null, false), null, 'غياب الوحدة لا يُحسم قبل الإعدادات');
});

test('رفض لا مزوّد أو لا وحدة يُبلَّغ كسبب بدل بطاقة لا تُرسم', () => {
  assert.equal(decisionReason(settingsWith({}), false), 'no_provider');
  assert.equal(decisionReason(settingsWith({ globalEnabled: false }), true), 'global_disabled');
  assert.equal(decisionReason(settingsWith({ homeFeed: { enabled: false } }), true), 'placement_disabled');
  // الموضع مغلق أو لا وحدة: لا طلب حتى لو كان المفتاح العام مفتوحاً.
  assert.equal(decisionReason(settingsWith({}), true), 'request');
});

test('كل نتائج «لا إعلان» تُسقط شريحة الإعلان وحدها وتبقي الفيديو الحالي', () => {
  const reasons: AdNoAdReason[] = [
    'no_provider',
    'no_inventory',
    'unsupported',
    'error',
    'cancelled',
    'consent',
    'daily_cap',
    'global_disabled',
    'placement_disabled',
  ];
  for (const reason of reasons) {
    // إسقاط شريحة الإعلان بعد أي نتيجة لا إعلان: تُسقط الشريحة وحدها.
    const dropped = buildReelsSequence({
      posts: reelPosts,
      adSlots: [1],
      adKeyForSlot: reelAdKey,
      droppedAdKeys: new Set([reelAdKey(1)]),
    });
    assert.deepEqual(sequenceLabels(dropped), ['p1', 'p2', 'p3', 'p4'], `إسقاط بعد ${reason}`);
    // الفيديو الحالي يبقى هو نفسه بمعرّفه، لا بفهرس قديم.
    assert.equal(reelsIndexForPost(dropped, 'p2'), 1, `موضع الفيديو بعد ${reason}`);
    assert.equal(reelsIndexForPost(dropped, 'p3'), 2, `موضع الفيديو التالي بعد ${reason}`);
    // شريحة واحدة فقط تُسقط: الإعلان الآخر يبقى بعد عنصره (الفهرس 3 = p4)،
    // ويبقى بعده عنصر عادي فلا يقع الإعلان آخر التسلسل.
    const kept = buildReelsSequence({
      posts: [...reelPosts, { id: 'p5' }],
      adSlots: [1, 3],
      adKeyForSlot: reelAdKey,
      droppedAdKeys: new Set([reelAdKey(1)]),
    });
    assert.deepEqual(sequenceLabels(kept), ['p1', 'p2', 'p3', 'p4', 'ad:3', 'p5']);
  }
});



// ——— تثبيت الظهور شرط الاعتماد: فشلُه fail-closed ———

test('رفض التثبيت (حجز منتهٍ أو غير صالح) يعيد لا إعلان ولا يبقي الظهور معتمداً', async () => {
  const calls: string[] = [];
  const result = await runReservedAdFlow({
    reserve: async () => ({ allowed: true, impressionId: 'imp-rejected' }),
    show: async () => ({ kind: 'ad', provider: 'gam', adUnit: '/net/feed' }),
    confirm: async (id) => {
      calls.push(`confirm:${id}`);
      // الخادم رفض: حجز منتهٍ أو غير صالح أو غير مملوك.
      return false;
    },
    cancel: async (id) => {
      calls.push(`cancel:${id}`);
      return true;
    },
  });
  assert.equal(result.kind, 'none');
  assert.equal(result.kind === 'none' ? result.reason : null, 'error');
  assert.deepEqual(
    calls,
    ['confirm:imp-rejected', 'cancel:imp-rejected'],
    'يحاول التثبيت ثم التحرير مرة واحدة',
  );
});

test('فشل التثبيت والتحرير معاً لا يرفع استثناءً ولا يعتمد ظهوراً', async () => {
  const result = await runReservedAdFlow({
    reserve: async () => ({ allowed: true, impressionId: 'imp-both-fail' }),
    show: async () => ({ kind: 'ad', provider: 'gam', adUnit: '/net/reels' }),
    confirm: async () => {
      throw new Error('network');
    },
    cancel: async () => {
      throw new Error('network');
    },
  });
  // لا وعد مرفوض ولا نجاح وهمي: النتيجة قيمة `none`.
  assert.equal(result.kind, 'none');
  assert.equal(result.kind === 'none' ? result.reason : null, 'error');
});

test('نجاح التثبيت وحده يعتمد الإعلان ولا يحرّر الحجز', async () => {
  const calls: string[] = [];
  const result = await runReservedAdFlow({
    reserve: async () => ({ allowed: true, impressionId: 'imp-ok' }),
    show: async () => ({ kind: 'ad', provider: 'gam', adUnit: '/net/feed' }),
    confirm: async (id) => {
      calls.push(`confirm:${id}`);
      return true;
    },
    cancel: async (id) => {
      calls.push(`cancel:${id}`);
      return true;
    },
  });
  assert.equal(result.kind, 'ad');
  assert.deepEqual(calls, ['confirm:imp-ok'], 'لا تحرير بعد تثبيت ناجح');
});

test('ملء الشاشة أُلغي طلبه: يُعتمد فقط إذا نجح التثبيت', async () => {
  const controller = new AbortController();
  const result = await runReservedAdFlow(
    {
      reserve: async () => ({ allowed: true, impressionId: 'imp-fullscreen' }),
      show: async () => {
        controller.abort();
        return { kind: 'ad', provider: 'admob', adUnit: 'ca-app-pub-1/2', fullscreen: true };
      },
      confirm: async () => false,
      cancel: async () => true,
    },
    { signal: controller.signal },
  );
  // أُلغي بعد العرض، والظهور لم يُثبَّت خادمياً → لا نجاح.
  assert.equal(result.kind, 'none');
  assert.equal(result.kind === 'none' ? result.reason : null, 'error');
});
