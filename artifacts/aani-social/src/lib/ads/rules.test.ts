import assert from 'node:assert/strict';
import test from 'node:test';

import { activePlacementSettings, adSlotKey, parseAdsSettings, planAdSlots, remainingToday } from './rules';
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
