import assert from 'node:assert/strict';
import test from 'node:test';

import { activePlacementSettings, adSlotKey, createStoryAdRequestGate, parseAdsSettings, planAdSlots, reelActiveIndex, remainingToday, runReservedAdFlow } from './rules';
import type { AdReservation } from './rules';
import type { AdsSettings } from './types';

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

test('فشل التثبيت أو التحرير لا يُسقط المسار ولا يقلب النتيجة', async () => {
  const shown = await runReservedAdFlow({
    reserve: async () => ({ allowed: true, impressionId: 'imp-3' }),
    show: async () => ({ kind: 'ad', provider: 'gam', adUnit: '/net/feed' }),
    confirm: async () => {
      throw new Error('network');
    },
    cancel: async () => true,
  });
  // ظهور وقع فعلاً: فشل التثبيت لا يحوّله إلى فشل.
  assert.equal(shown.kind, 'ad');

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

test('فشل التحرير أو التثبيت لا يترك وعداً مرفوضاً ولا يقلب النتيجة', async () => {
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

  const confirmedFail = await runReservedAdFlow({
    reserve: async () => ({ allowed: true, impressionId: 'imp-r2' }),
    show: async () => ({ kind: 'ad', provider: 'admob', adUnit: 'ca-app-pub-1/2', fullscreen: true }),
    confirm: async () => {
      throw new Error('network');
    },
    cancel: async () => {
      throw new Error('network');
    },
  });
  // ظهور وقع: فشل التثبيت لا يجعله «لم يُعرض» ولا يحرّره.
  assert.equal(confirmedFail.kind, 'ad');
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
