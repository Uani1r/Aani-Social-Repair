/**
 * اختبار تشخيص جاهزية الإعلانات — نقي بلا شبكة وبلا Capacitor.
 *
 * يثبت:
 *  1. كل موضع يُقاس بوحدته هو: وحدة موضع آخر لا تجعله «مفعّلاً».
 *  2. المفتاح العام المغلق يوقف كل المواضع، ومفتاح الموضع يوقف موضعه وحده.
 *  3. غياب إعدادات الخادم لا يُعلن أي موضع سليماً.
 *  4. Reels أصلي «غير مدعوم» صراحةً (لا ادعاء دعم) ولو كانت وحدته مضبوطة.
 *  5. مكافأة الويب تُعرض منفصلة عن المواضع العادية.
 *  6. لا معرّفات ولا وحدات إعلان في نتيجة التشخيص.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  AD_PLACEMENT_ORDER,
  adPlacementFormatLabel,
  adsDiagnostics,
  describeAdPlacementState,
  type AdsDiagnosticSettings,
  type AdPlacementState,
} from './diagnostics';
import type { AdPlacement } from './types';

function settings(overrides: {
  globalEnabled?: boolean;
  enabled?: Partial<Record<AdPlacement, boolean>>;
} = {}): AdsDiagnosticSettings {
  const enabled = overrides.enabled ?? {};
  return {
    globalEnabled: overrides.globalEnabled ?? true,
    placementEnabled: (placement) => enabled[placement] ?? true,
  };
}

function states(result: ReturnType<typeof adsDiagnostics>): AdPlacementState[] {
  return result.placements.map((item) => item.state);
}

test('الويب: كل موضع بوحدة موضعه وحدها', () => {
  const result = adsDiagnostics({
    platform: 'web',
    settings: settings(),
    // وحدة التدفق وحدها مضبوطة: القصص والريلز ليسا مفعّلين.
    webUnitFor: (placement) => placement === 'home_feed',
    nativeUnitFor: () => '',
    rewardedWebConfigured: false,
  });

  assert.deepEqual(AD_PLACEMENT_ORDER, ['home_feed', 'reels', 'stories']);
  assert.deepEqual(states(result), ['enabled', 'unit_missing', 'unit_missing']);
  assert.deepEqual(
    result.placements.map((item) => item.provider),
    ['gam', 'gam', 'gam'],
  );
  assert.equal(result.rewardedWeb, 'unit_missing');
  // لا معرّفات ولا وحدات في النتيجة: حالة واحدة لكل موضع فقط.
  assert.deepEqual(Object.keys(result.placements[0]).sort(), [
    'placement',
    'provider',
    'state',
  ]);
});

test('الويب: المفتاح العام المغلق يوقف كل موضع ولو كانت الوحدات مضبوطة', () => {
  const result = adsDiagnostics({
    platform: 'web',
    settings: settings({ globalEnabled: false }),
    webUnitFor: () => true,
    nativeUnitFor: () => '',
    rewardedWebConfigured: true,
  });
  assert.deepEqual(states(result), ['disabled', 'disabled', 'disabled']);
  assert.equal(result.globalEnabled, false);
});

test('الويب: مفتاح موضع واحد لا يوقف بقية المواضع', () => {
  const result = adsDiagnostics({
    platform: 'web',
    settings: settings({ enabled: { reels: false } }),
    webUnitFor: () => true,
    nativeUnitFor: () => '',
    rewardedWebConfigured: true,
  });
  assert.deepEqual(states(result), ['enabled', 'disabled', 'enabled']);
  assert.equal(result.rewardedWeb, 'configured');
});

test('بلا إعدادات خادم: لا موضع يُعلن سليماً', () => {
  const result = adsDiagnostics({
    platform: 'web',
    settings: null,
    webUnitFor: () => true,
    nativeUnitFor: () => 'ca-app-pub-1/2',
    rewardedWebConfigured: true,
  });
  assert.deepEqual(states(result), [
    'settings_missing',
    'settings_missing',
    'settings_missing',
  ]);
  assert.equal(result.globalEnabled, false);
});

test('الأصلي: Reels غير مدعوم صراحةً ولا يُعرض كمفعّل', () => {
  const result = adsDiagnostics({
    platform: 'native',
    settings: settings(),
    webUnitFor: () => true,
    nativeUnitFor: () => 'ca-app-pub-1/2',
    rewardedWebConfigured: true,
  });
  assert.deepEqual(states(result), ['enabled', 'unsupported', 'enabled']);
  assert.deepEqual(
    result.placements.map((item) => item.provider),
    ['admob', 'admob', 'admob'],
  );
  // النص يشرح المتطلب بدل ادعاء الدعم.
  const reels = result.placements[1];
  assert.match(describeAdPlacementState(reels), /غير مدعوم/);
  assert.match(describeAdPlacementState(reels), /بين المقاطع/);
  assert.equal(adPlacementFormatLabel('reels'), 'Native');
  assert.equal(adPlacementFormatLabel('stories'), 'Interstitial (ملء الشاشة)');
});

test('الأصلي: بلا وحدة AdMob لا «مفعّل» حتى لو كان المفتاح مفتوحاً', () => {
  const result = adsDiagnostics({
    platform: 'native',
    settings: settings(),
    webUnitFor: () => true,
    nativeUnitFor: (placement) => (placement === 'home_feed' ? '' : 'ca-app-pub-1/2'),
    rewardedWebConfigured: false,
  });
  assert.deepEqual(states(result), ['unit_missing', 'unsupported', 'enabled']);
  assert.match(describeAdPlacementState(result.placements[0]), /وحدة غير مضبوطة/);
  assert.equal(result.rewardedWeb, 'unit_missing');
});


test('مكافأة الويب مستقلة عن حالة المواضع العادية', () => {
  const result = adsDiagnostics({
    platform: 'native',
    // موضع التدفق بلا وحدة، والقصص موقوفة: لا يمسّ ذلك مكافأة الويب.
    settings: settings({ enabled: { stories: false } }),
    webUnitFor: () => false,
    nativeUnitFor: (placement) => (placement === 'stories' ? 'ca-app-pub-9/9' : ''),
    rewardedWebConfigured: true,
  });
  assert.deepEqual(states(result), ['unit_missing', 'unsupported', 'disabled']);
  assert.equal(result.rewardedWeb, 'configured');
  // ولا موضع عادي يُعرض «مفعّل» بلا وحدته، ولو كانت مكافأة الويب جاهزة.
  assert.equal(result.placements.some((item) => item.state === 'enabled'), false);
});
