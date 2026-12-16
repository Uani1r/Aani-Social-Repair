/**
 * اختبار تشخيص جاهزية الإعلانات — نقي بلا شبكة وبلا Capacitor.
 *
 * يثبت:
 *  1. كل موضع يُقاس بوحدته هو: وحدة موضع آخر لا تجعله «مفعّلاً».
 *  2. المفتاح العام المغلق يوقف كل المواضع، ومفتاح الموضع يوقف موضعه وحده.
 *  3. غياب إعدادات الخادم لا يُعلن أي موضع سليماً.
 *  4. المنصة ثلاث لا واحدة: Android يختلف عن iOS، والويب GAM.
 *  5. Reels Native داخل التسلسل على Android، وiOS «غير مدعوم» في هذا الإصدار
 *     ولو كانت وحدته مضبوطة.
 *  6. غياب وحدة Android يعطي `unit_missing` لا `enabled`.
 *  7. بانر وسم الشعبية على منصته وحدها: Android وiOS أصلي (NativeAdFeed — Small)
 *     بوحدة كل منصة وحدها، والويب GAM (بانر أفقي 320×50) يحتاج شبكة GAM
 *     ووحدة الشعبية معاً؛ وجود وحدة منصة لا يفعّل أخرى.
 *  8. مكافأة الويب منفصلة عن مكافأة الأجهزة: الأولى من الإعداد العام،
 *     والثانية تحتاج تحققاً خادمياً صريحاً.
 *  9. لا معرّفات ولا وحدات إعلان في نتيجة التشخيص.
 * 10. صيغة الموضع من منصته: Reels وStories على المنصات الثلاث — الأجهزة
 *     بصيغة AdMob (Native/Interstitial)، والويب بوحدة GAM (Native في التدفق،
 *     Banner عمودي في القصص) — بلا إظهار صيغة منصة أخرى.
 * 11. وحدة كل موضع تُقرأ لمنصته وحدها: وحدة Android لا تجعله مفعّلاً على iOS
 *     ولا العكس، وغياب وحدة منصته = `unit_missing` لا `enabled`.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  AD_PLACEMENT_ORDER,
  adPlacementFormatLabel,
  adsDiagnostics,
  describeAdPlacementState,
  describePopularityBannerState,
  type AdsDiagnosticSettings,
  type AdPlacementState,
} from './diagnostics';
import type { AdPlacement } from './types';
import { readNativeUnitFor } from './formats';
import { readPopularityBannerUnitFor } from './popularityBanner';

const UNIT = 'ca-app-pub-1/2';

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
  assert.equal(result.platform, 'web');
  assert.deepEqual(states(result), ['enabled', 'unit_missing', 'unit_missing']);
  assert.deepEqual(
    result.placements.map((item) => item.provider),
    ['gam', 'gam', 'gam'],
  );
  assert.equal(result.rewardedWeb, 'unit_missing');
  // الويب بلا مكافأة أجهزة: لا موضع مكافأة أصلية فيه.
  assert.equal(result.rewardedNative, 'unsupported');
  // لا معرّفات ولا وحدات في النتيجة: حالة وصيغة ومنصة ومزوّد فقط.
  assert.deepEqual(Object.keys(result.placements[0]).sort(), [
    'format',
    'placement',
    'platform',
    'provider',
    'state',
  ]);
  assert.equal(
    result.placements.some((item) => item.format.includes(UNIT)),
    false,
    'معرّف وحدة في التشخيص',
  );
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

test('بلا إعدادات خادم: لا موضع يُعلن سليماً على أي منصة', () => {
  for (const platform of ['web', 'android', 'ios'] as const) {
    const result = adsDiagnostics({
      platform,
      settings: null,
      webUnitFor: () => true,
      nativeUnitFor: () => UNIT,
      popularityBannerUnitFor: () => UNIT,
      rewardedWebConfigured: true,
    });
    assert.deepEqual(
      states(result),
      ['settings_missing', 'settings_missing', 'settings_missing'],
      `منصة ${platform}`,
    );
    assert.equal(result.globalEnabled, false);
  }
});

test('Android: المواضع الثلاثة مفعّلة بوحداتها وصيغها', () => {
  const result = adsDiagnostics({
    platform: 'android',
    settings: settings(),
    webUnitFor: () => false,
    nativeUnitFor: () => UNIT,
    popularityBannerUnitFor: () => UNIT,
    rewardedWebConfigured: true,
  });

  assert.equal(result.platform, 'android');
  assert.deepEqual(states(result), ['enabled', 'enabled', 'enabled']);
  assert.deepEqual(
    result.placements.map((item) => item.provider),
    ['admob', 'admob', 'admob'],
  );
  assert.equal(adPlacementFormatLabel('home_feed', 'android'), 'Native');
  // Reels شريحة Native داخل التسلسل، لا Interstitial ملء الشاشة.
  assert.equal(adPlacementFormatLabel('reels', 'android'), 'Native');
  assert.equal(adPlacementFormatLabel('stories', 'android'), 'Interstitial (ملء الشاشة)');
  // مكافأة الأجهزة لا تُثبت جهوزيتها من العميل، وإعداد مكافأة الويب لا يكفي.
  assert.equal(result.rewardedNative, 'server_verification_required');
});

test('Android: غياب وحدة الموضع يعطي unit_missing لا enabled', () => {
  const result = adsDiagnostics({
    platform: 'android',
    settings: settings(),
    webUnitFor: () => true,
    nativeUnitFor: (placement) => (placement === 'reels' ? '' : UNIT),
    popularityBannerUnitFor: () => '',
    rewardedWebConfigured: true,
  });
  assert.deepEqual(states(result), ['enabled', 'unit_missing', 'enabled']);
  assert.match(describeAdPlacementState(result.placements[1]), /وحدة غير مضبوطة/);
  // الوحدة الفارغة (مسافات) مثل الغياب تماماً.
  const blank = adsDiagnostics({
    platform: 'android',
    settings: settings(),
    webUnitFor: () => false,
    nativeUnitFor: () => '   ',
    popularityBannerUnitFor: () => UNIT,
    rewardedWebConfigured: false,
  });
  assert.deepEqual(states(blank), ['unit_missing', 'unit_missing', 'unit_missing']);
});

test('iOS: Reels غير مدعوم في هذا الإصدار ولو كانت وحدته مضبوطة', () => {
  const result = adsDiagnostics({
    platform: 'ios',
    settings: settings(),
    webUnitFor: () => true,
    nativeUnitFor: () => UNIT,
    popularityBannerUnitFor: () => UNIT,
    rewardedWebConfigured: false,
  });

  assert.equal(result.platform, 'ios');
  // Feed وStories مدعومان، وReels لا: لا «مفعّل» ولا «وحدة مفقودة».
  assert.deepEqual(states(result), ['enabled', 'unsupported', 'enabled']);
  const reels = result.placements[1];
  // الصيغة من عقد الإعلانات الجديد: Reels شريحة Native داخل التسلسل على
  // Android، وiOS غير مدعوم في هذا الإصدار (الصيغة نفسها لا تتغيّر).
  assert.equal(reels.format, 'Native');
  assert.match(describeAdPlacementState(reels), /غير مدعوم/);
  assert.match(describeAdPlacementState(reels), /iOS/);
  assert.match(describeAdPlacementState(reels), /Native داخل التسلسل/);
  // لا موضع «مفعّل» بلا وحدة، ومكافأة الأجهزة تحتاج تحققاً خادمياً.
  assert.equal(result.rewardedNative, 'server_verification_required');
});

test('مكافأة الويب مستقلة عن حالة المواضع العادية', () => {
  const result = adsDiagnostics({
    platform: 'android',
    // موضع التدفق بلا وحدة، والقصص موقوفة: لا يمسّ ذلك مكافأة الويب.
    settings: settings({ enabled: { stories: false } }),
    webUnitFor: () => false,
    nativeUnitFor: (placement) => (placement === 'stories' ? UNIT : ''),
    popularityBannerUnitFor: () => '',
    rewardedWebConfigured: true,
  });
  assert.deepEqual(states(result), ['unit_missing', 'unit_missing', 'disabled']);
  assert.equal(result.rewardedWeb, 'configured');
  // ولا موضع عادي يُعرض «مفعّل» بلا وحدته، ولو كانت مكافأة الويب جاهزة.
  assert.equal(result.placements.some((item) => item.state === 'enabled'), false);
});

test('بانر وسم الشعبية: لكل منصة وحدته وصيغته، ووجود وحدة منصة لا يفعّل أخرى', () => {
  const android = adsDiagnostics({
    platform: 'android',
    settings: settings(),
    webUnitFor: () => false,
    nativeUnitFor: () => UNIT,
    popularityBannerUnitFor: () => UNIT,
    popularityBannerWebConfigured: true,
    rewardedWebConfigured: false,
  });
  assert.deepEqual(android.popularityBanner, {
    platform: 'android',
    state: 'enabled',
    format: 'Native (AdMob — Small)',
  });
  assert.match(describePopularityBannerState(android.popularityBanner), /مفعّل/);
  assert.match(describePopularityBannerState(android.popularityBanner), /Android/);
  assert.equal(
    describePopularityBannerState(android.popularityBanner).includes('Android وحده'),
    false,
    'الوصف يقول إن بانر الشعبية على Android وحده',
  );

  const androidNoUnit = adsDiagnostics({
    platform: 'android',
    settings: settings(),
    webUnitFor: () => false,
    nativeUnitFor: () => UNIT,
    popularityBannerUnitFor: () => '  ',
    popularityBannerWebConfigured: true,
    rewardedWebConfigured: false,
  });
  assert.equal(androidNoUnit.popularityBanner.state, 'unit_missing');
  assert.match(
    describePopularityBannerState(androidNoUnit.popularityBanner),
    /وحدة غير مضبوطة/,
  );

  // الويب: GAM عبر GPT — بانر أفقي 320×50 يحتاج شبكة GAM ووحدة الشعبية معاً.
  const web = adsDiagnostics({
    platform: 'web',
    settings: settings(),
    webUnitFor: () => true,
    nativeUnitFor: () => UNIT,
    popularityBannerUnitFor: () => UNIT,
    popularityBannerWebConfigured: true,
    rewardedWebConfigured: true,
  });
  assert.deepEqual(web.popularityBanner, {
    platform: 'web',
    state: 'enabled',
    format: 'GAM Banner 320×50',
  });
  assert.match(describePopularityBannerState(web.popularityBanner), /الويب/);
  assert.match(describePopularityBannerState(web.popularityBanner), /GAM/);
  assert.equal(
    describePopularityBannerState(web.popularityBanner).includes('غير مدعوم'),
    false,
    'الويب له مسار GAM لا unsupported',
  );

  // الويب بلا شبكة GAM أو بلا وحدة = unit_missing لا enabled ولا unsupported.
  for (const webMissing of [
    { popularityBannerUnitFor: () => UNIT, popularityBannerWebConfigured: false },
    { popularityBannerUnitFor: () => '', popularityBannerWebConfigured: true },
  ]) {
    const result = adsDiagnostics({
      platform: 'web',
      settings: settings(),
      webUnitFor: () => true,
      nativeUnitFor: () => UNIT,
      rewardedWebConfigured: true,
      ...webMissing,
    });
    assert.equal(result.popularityBanner.state, 'unit_missing', 'منصة web');
    assert.equal(result.popularityBanner.format, 'GAM Banner 320×50');
    assert.match(
      describePopularityBannerState(result.popularityBanner),
      /وحدة غير مضبوطة/,
    );
  }

  // iOS: إعلان AdMob الأصلي مدعوم بوحدته المستقلة (لا وحدة Android).
  const ios = adsDiagnostics({
    platform: 'ios',
    settings: settings(),
    webUnitFor: () => true,
    nativeUnitFor: () => UNIT,
    popularityBannerUnitFor: () => UNIT,
    popularityBannerWebConfigured: false,
    rewardedWebConfigured: true,
  });
  assert.deepEqual(ios.popularityBanner, {
    platform: 'ios',
    state: 'enabled',
    format: 'Native (AdMob — Small)',
  });
  assert.match(describePopularityBannerState(ios.popularityBanner), /iOS/);
  const iosNoUnit = adsDiagnostics({
    platform: 'ios',
    settings: settings(),
    webUnitFor: () => false,
    nativeUnitFor: () => UNIT,
    popularityBannerUnitFor: () => '',
    popularityBannerWebConfigured: true,
    rewardedWebConfigured: false,
  });
  assert.equal(iosNoUnit.popularityBanner.state, 'unit_missing');

  // وحدة منصة لا تفعّل منصة أخرى: متغيّرات Android وحدها في البيئة.
  const androidEnv = {
    VITE_ADS_ANDROID_UNIT_POPULARITY_BANNER: 'android-pop',
    VITE_ADS_NATIVE_UNIT_POPULARITY_BANNER: 'legacy-pop',
  };
  const fromAndroidEnv = (platform: 'android' | 'ios' | 'web') =>
    adsDiagnostics({
      platform,
      settings: settings(),
      webUnitFor: () => false,
      nativeUnitFor: () => UNIT,
      popularityBannerUnitFor: (bannerPlatform) =>
        readPopularityBannerUnitFor(bannerPlatform, androidEnv),
      popularityBannerWebConfigured: true,
      rewardedWebConfigured: false,
    }).popularityBanner;
  assert.equal(fromAndroidEnv('android').state, 'enabled');
  assert.equal(fromAndroidEnv('ios').state, 'unit_missing', 'وحدة Android على iOS');
  assert.equal(fromAndroidEnv('web').state, 'unit_missing', 'وحدة Android على الويب');

  // وحدة iOS وحدها لا تفعّل Android ولا الويب، ولا يُقرأ فيها القديم.
  const iosEnv = {
    VITE_ADS_IOS_UNIT_POPULARITY_BANNER: 'ios-pop',
    VITE_ADS_NATIVE_UNIT_POPULARITY_BANNER: 'legacy-pop',
    VITE_ADS_ANDROID_UNIT_POPULARITY_BANNER: 'android-pop',
  };
  for (const platform of ['android', 'web'] as const) {
    const banner = adsDiagnostics({
      platform,
      settings: settings(),
      webUnitFor: () => false,
      nativeUnitFor: () => UNIT,
      popularityBannerUnitFor: (bannerPlatform) =>
        readPopularityBannerUnitFor(bannerPlatform, iosEnv),
      popularityBannerWebConfigured: true,
      rewardedWebConfigured: false,
    }).popularityBanner;
    assert.equal(banner.state, 'unit_missing', `وحدة iOS على ${platform}`);
  }

  // وحدة الويب وحدها لا تفعّل Android ولا iOS (وحتى مع شبكة GAM مضبوطة).
  const webOnlyEnv = {
    VITE_ADS_WEB_UNIT_POPULARITY_BANNER: 'web-pop',
    VITE_ADS_IOS_UNIT_POPULARITY_BANNER: 'ios-pop',
    VITE_ADS_ANDROID_UNIT_POPULARITY_BANNER: 'android-pop',
  };
  for (const platform of ['android', 'ios'] as const) {
    const banner = adsDiagnostics({
      platform,
      settings: settings(),
      webUnitFor: () => false,
      nativeUnitFor: () => UNIT,
      popularityBannerUnitFor: (bannerPlatform) =>
        readPopularityBannerUnitFor(bannerPlatform, webOnlyEnv),
      popularityBannerWebConfigured: true,
      rewardedWebConfigured: false,
    }).popularityBanner;
    assert.equal(banner.state, 'unit_missing', `وحدة الويب على ${platform}`);
  }
});

test('نص الحالة يسمّي المنصة ولا يخلط Android بـiOS', () => {
  const android = adsDiagnostics({
    platform: 'android',
    settings: settings(),
    webUnitFor: () => false,
    nativeUnitFor: () => UNIT,
    popularityBannerUnitFor: () => UNIT,
    rewardedWebConfigured: true,
  });
  assert.match(describeAdPlacementState(android.placements[0]), /Android/);
  assert.match(describeAdPlacementState(android.placements[0]), /مفعّل/);

  const ios = adsDiagnostics({
    platform: 'ios',
    settings: settings(),
    webUnitFor: () => false,
    nativeUnitFor: () => UNIT,
    popularityBannerUnitFor: () => UNIT,
    rewardedWebConfigured: true,
  });
  assert.match(describeAdPlacementState(ios.placements[0]), /iOS/);
  assert.equal(
    describeAdPlacementState(ios.placements[1]).includes('مفعّل'),
    false,
  );
});

test('صيغة الموضع من منصته: لا صيغة ويب على الأجهزة ولا صيغة أجهزة على الويب', () => {
  // الويب GAM: تدفق Native في Feed وReels، وبانر عمودي في Stories.
  const web = adsDiagnostics({
    platform: 'web',
    settings: settings(),
    webUnitFor: () => true,
    nativeUnitFor: () => UNIT,
    popularityBannerUnitFor: () => UNIT,
    rewardedWebConfigured: true,
  });
  assert.deepEqual(
    web.placements.map((item) => [item.placement, item.format]),
    [
      ['home_feed', 'Native (GAM في التدفق)'],
      ['reels', 'Native (GAM في التدفق)'],
      ['stories', 'Banner عمودي (GAM)'],
    ],
  );
  // لا Interstitial ملء الشاشة على الويب (غير متوفر في GAM هنا).
  assert.equal(
    web.placements.some((item) => item.format.includes('Interstitial')),
    false,
    'صيغة أجهزة معروضة على الويب',
  );

  for (const platform of ['android', 'ios'] as const) {
    const native = adsDiagnostics({
      platform,
      settings: settings(),
      webUnitFor: () => true,
      nativeUnitFor: () => UNIT,
      popularityBannerUnitFor: () => UNIT,
      rewardedWebConfigured: true,
    });
    // الأجهزة: صيغة AdMob الفعلية للموضع، ولا صيغة وحدة GAM عليها.
    assert.deepEqual(
      native.placements.map((item) => item.format),
      ['Native', 'Native', 'Interstitial (ملء الشاشة)'],
      `منصة ${platform}`,
    );
    assert.equal(
      native.placements.some((item) => item.format.includes('GAM')),
      false,
      `صيغة ويب معروضة على ${platform}`,
    );
  }

  // Reels: شريحة Native داخل التسلسل على Android وحدها، وiOS غير مدعومة في هذا
  // الإصدار.
  const android = adsDiagnostics({
    platform: 'android',
    settings: settings(),
    webUnitFor: () => false,
    nativeUnitFor: () => UNIT,
    rewardedWebConfigured: true,
  });
  assert.equal(android.placements[1].state, 'enabled');
  const ios = adsDiagnostics({
    platform: 'ios',
    settings: settings(),
    webUnitFor: () => false,
    nativeUnitFor: () => UNIT,
    rewardedWebConfigured: true,
  });
  assert.equal(ios.placements[1].state, 'unsupported');

  // الدالة المباشرة: كل موضع على كل منصة، بلا خلط بين الصيغ.
  for (const placement of AD_PLACEMENT_ORDER) {
    const webLabel = adPlacementFormatLabel(placement, 'web');
    assert.equal(webLabel.includes('Interstitial'), false, `ويب ${placement}`);
    assert.equal(
      adPlacementFormatLabel(placement, 'android'),
      adPlacementFormatLabel(placement, 'ios'),
      `Android وiOS يختلفان في ${placement}`,
    );
  }
  assert.equal(adPlacementFormatLabel('reels', 'web'), 'Native (GAM في التدفق)');
  assert.equal(adPlacementFormatLabel('reels', 'android'), 'Native');
  assert.equal(adPlacementFormatLabel('reels', 'ios'), 'Native');
  assert.equal(adPlacementFormatLabel('stories', 'web'), 'Banner عمودي (GAM)');
  assert.equal(adPlacementFormatLabel('stories', 'android'), 'Interstitial (ملء الشاشة)');
  assert.equal(adPlacementFormatLabel('stories', 'ios'), 'Interstitial (ملء الشاشة)');
  assert.equal(adPlacementFormatLabel('home_feed', 'web'), 'Native (GAM في التدفق)');
  assert.equal(adPlacementFormatLabel('home_feed', 'android'), 'Native');
  assert.equal(adPlacementFormatLabel('home_feed', 'ios'), 'Native');
});

test('وحدة منصة أخرى لا تجعل الموضع مفعّلاً: unit_missing لا enabled', () => {
  // متغيّر Android وحده مضبوط، ولا وحدة لـiOS في البيئة.
  const androidEnv = { VITE_ADS_ANDROID_UNIT_HOME_FEED: 'android-feed' };
  const forPlatform = (platform: 'android' | 'ios') =>
    adsDiagnostics({
      platform,
      settings: settings(),
      webUnitFor: () => false,
      nativeUnitFor: (placement, nativePlatform) =>
        readNativeUnitFor(placement, nativePlatform, androidEnv),
      popularityBannerUnitFor: () => '',
      rewardedWebConfigured: false,
    });

  // Android: التدفق بوحدة Android، وReels/Stories بلا وحدة → unit_missing.
  assert.deepEqual(states(forPlatform('android')), ['enabled', 'unit_missing', 'unit_missing']);
  // iOS: وحدة Android لا تُحسب، وReels غير مدعومة في هذا الإصدار.
  assert.deepEqual(states(forPlatform('ios')), ['unit_missing', 'unsupported', 'unit_missing']);

  // وحدة iOS وحدها لا تجعل أي موضع مفعّلاً على Android.
  const iosEnv = { VITE_ADS_IOS_UNIT_HOME_FEED: 'ios-feed' };
  const iosFeed = adsDiagnostics({
    platform: 'ios',
    settings: settings(),
    webUnitFor: () => false,
    nativeUnitFor: (placement, nativePlatform) =>
      readNativeUnitFor(placement, nativePlatform, iosEnv),
    rewardedWebConfigured: false,
  });
  assert.equal(iosFeed.placements[0].state, 'enabled');
  const androidFeed = adsDiagnostics({
    platform: 'android',
    settings: settings(),
    webUnitFor: () => false,
    nativeUnitFor: (placement, nativePlatform) =>
      readNativeUnitFor(placement, nativePlatform, iosEnv),
    rewardedWebConfigured: false,
  });
  assert.equal(androidFeed.placements[0].state, 'unit_missing', 'وحدة iOS على Android');

  // لا «مفعّل» بلا وحدة منصة الموضع، وبانر الشعبية على Android وiOS بوحدته.
  assert.equal(
    forPlatform('android').placements.some((item) => item.state === 'enabled'),
    true,
  );
  assert.equal(
    forPlatform('ios').placements.filter((item) => item.state === 'enabled').length,
    0,
    'موضع مفعّل على iOS بلا وحدته',
  );
  const bannerIos = adsDiagnostics({
    platform: 'ios',
    settings: settings(),
    webUnitFor: () => false,
    nativeUnitFor: () => UNIT,
    popularityBannerUnitFor: () => UNIT,
    rewardedWebConfigured: false,
  });
  assert.equal(bannerIos.popularityBanner.state, 'enabled');
});
