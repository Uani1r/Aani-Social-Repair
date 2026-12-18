/**
 * إعداد AdMob في تطبيق Android — فحص مصدر ثابت، بلا SDK ولا Gradle ولا شبكة.
 *
 * يثبت:
 *  1. `@capacitor-community/admob` تبعية تشغيل، مشروع Gradle مُدرج في
 *     `capacitor.settings.gradle`، ويعتمده التطبيق في `capacitor.build.gradle`
 *     — فلا إضافة مثبَّتة بلا اعتماد.
 *  2. سكربت APK يعمل عند الطلب وعلى كل PR يغيّر الإعلانات/إعداد Android وعلى
 *     فرع عمل Android، فملف APK والتحقق منه ليسا خطوة يدوية منسيّة.
 *  3. السكربت يفحص عقود الإضافة المثبَّتة فعلياً (`NativeAdFeed`،
 *     `prepareRewardVideoAd`، `ssv`، `showBanner`) ووجودها في مخطط Gradle
 *     (`debugRuntimeClasspath`)، فتغيير واجهة الإضافة يفشل البناء هنا.
 *  4. «اكسب مجاناً» يُفتح في APK بمفتاح العميل `VITE_AD_REWARDS_ENABLED` نفسه
 *     الذي يقرأه `adRewards.ts`، وملف الإنتاج عام بلا معرّف إعلان.
 *  5. مشروع Android مربوط بنسخة الإضافة نفسها في `package.json`، فلا يبقى
 *     `android/` على نسخة قديمة بعد `cap sync` ناقص.
 *  6. كل موضع Android يقرأ الموافقة من البوّابة المشتركة وحدها، ولا قراءة
 *     `getConsentInfo` لأن الجسر لا يعرفها.
 *
 * معرّف التطبيق والوحدات الأربع وحدها موضعها `admobUnits.test.ts`: هذا الملف
 * يقيس الربط والبناء وحدهما، فلا نسخة ثانية من الفحص نفسه.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

/** جذر التطبيق: artifacts/aani-social (هذا الملف في src/lib/ads). */
const APP_DIR = fileURLToPath(new URL('../../..', import.meta.url));
const REPO_DIR = join(APP_DIR, '..', '..');
const read = (relative: string): string => readFileSync(join(APP_DIR, relative), 'utf8');

const WORKFLOW_PATH = join(REPO_DIR, '.github', 'workflows', 'android-debug-apk.yml');
const workflow = readFileSync(WORKFLOW_PATH, 'utf8');
const packageJson = read('package.json');
const settingsGradle = read('android/capacitor.settings.gradle');
const appGradle = read('android/app/capacitor.build.gradle');
const productionEnv = read('.env.production');
const adRewards = read('src/lib/adRewards.ts');
const adRewardRules = read('src/lib/adRewardRules.ts');
const providerNative = read('src/lib/ads/providerNative.ts');
const nativeAdFrame = read('src/components/ads/NativeAdFrame.tsx');
const popularityAdBanner = read('src/components/ads/PopularityAdBanner.tsx');
const popularityBanner = read('src/lib/ads/popularityBanner.ts');
const reelAdSlide = read('src/components/ads/ReelAdSlide.tsx');
const placementRun = read('src/lib/ads/placementRun.ts');
const adsIndex = read('src/lib/ads/index.ts');

test('إضافة AdMob: تبعية تشغيل ومشروع Gradle يعتمده التطبيق', () => {
  // تبعية تشغيل لا تبعية تطوير: تُحزَّم داخل APK.
  const dependencies = packageJson.slice(packageJson.indexOf('"dependencies"'));
  assert.match(
    dependencies,
    /"@capacitor-community\/admob": "\d/,
    'الإضافة ليست تبعية تشغيل',
  );
  assert.equal(
    settingsGradle.includes("include ':capacitor-community-admob'"),
    true,
    'مشروع الإضافة غير مُدرج في capacitor.settings.gradle',
  );
  assert.equal(
    settingsGradle.includes('@capacitor-community+admob@'),
    true,
    'مسار مشروع الإضافة غير محدَّد',
  );
  assert.equal(
    appGradle.includes("implementation project(':capacitor-community-admob')"),
    true,
    'التطبيق لا يعتمد مشروع الإضافة',
  );
});

test('سكربت APK: عند الطلب، وعلى كل PR يغيّر الإعلانات، وعلى فرع عمل Android', () => {
  assert.equal(workflow.includes('workflow_dispatch:'), true, 'البناء ليس عند الطلب');
  assert.equal(workflow.includes('pull_request:'), true, 'لا بناء على PR');
  assert.equal(workflow.includes("'feat/android*'"), true, 'لا بناء على فرع عمل Android');
  // المسارات التي تُطلق البناء هي ملفات الإعلانات وإعداد Android نفسها.
  assert.equal(workflow.includes("'artifacts/aani-social/android/**'"), true);
  assert.equal(workflow.includes("'artifacts/aani-social/src/lib/ads/**'"), true);
  assert.equal(workflow.includes("'artifacts/aani-social/src/lib/adReward*.ts'"), true);
});

test('سكربت APK: عقود الإضافة المثبَّتة ومكانها في مخطط Gradle', () => {
  // الحزمة المثبَّتة تُبحث بمسارها في pnpm، لا باسم عام قد يطابق غيرها.
  assert.equal(workflow.includes('@capacitor-community+admob@*'), true, 'لا فحص للحزمة المثبَّتة');
  for (const symbol of [
    "'NativeAdFeed'",
    "'prepareRewardVideoAd'",
    "'showRewardVideoAd'",
    "'ssv'",
    "'showBanner'",
  ]) {
    assert.equal(workflow.includes(symbol), true, `${symbol} غير مفحوص في البناء`);
  }
  assert.equal(workflow.includes(':app:dependencies'), true, 'لا فحص لمخطط Gradle');
  assert.equal(workflow.includes('debugRuntimeClasspath'), true);
  assert.equal(
    workflow.includes('capacitor-community-admob'),
    true,
    'مشروع الإضافة غير مفحوص في المخطط',
  );
});

test('«اكسب مجاناً» يُفتح في APK بمفتاح العميل نفسه', () => {
  // ملف الإنتاج هو ما يُحمَّل في `vite build` (mode=production) ثم في APK.
  assert.match(productionEnv, /^VITE_AD_REWARDS_ENABLED=true$/m);
  assert.equal(
    adRewards.includes("import.meta.env.VITE_AD_REWARDS_ENABLED === 'true'"),
    true,
    'مفتاح العميل ليس الاسم نفسه',
  );
  // ملف الإنتاج عام: لا سرّ ولا معرّف وحدة فيه (معرّف المكافأة خادمي).
  assert.equal(/ca-app-pub-/.test(productionEnv), false, 'معرّف إعلان في ملف الإنتاج');
});


test('بوّابة الموافقة على Android وحدها، وiOS والويب على مسارهما السابق', () => {
  // اسم المفتاح في العميل: بوّابة قراءة الموافقة تُستخدم في طلب الموافقة وفي
  // إعادة الضبط بعد نموذج خيارات الخصوصية — كليهما على Android وحده.
  const gateUses = adRewards.split('usesAndroidConsentGate(Capacitor.getPlatform())').length - 1;
  assert.equal(gateUses, 2, 'البوّابة أو إعادة الضبط ليست على Android وحده');
  // مسار iOS والويب السابق: وعد واحد مشترك يُحفظ حتى الفشل، وبلا إعادة ضبط.
  assert.equal(
    adRewards.includes('legacyConsentFlow'),
    true,
    'مسار iOS والويب السابق غائب',
  );
  // `adRewards.ts` يقرأ المنصة من Capacitor لا من قيمة واحدة تجمع المنصتين.
  assert.equal(adRewards.includes('Capacitor.getPlatform()'), true);
});

test('سكربت APK: ملف بيئة الإنتاج نفسه ضمن مساراته', () => {
  // `.env.production` يحمل مفتاح تشغيل المكافأة، فتغييره يغيّر الحزمة نفسها:
  // لا بد أن يُطلق البناء على PR وعلى الدفع مثل بقية ملفات الإعلانات.
  const occurrences = workflow.split("'artifacts/aani-social/.env.production'").length - 1;
  assert.equal(occurrences, 2, '.env.production غائب عن مسارات PR أو الدفع');
});


test('نسخة الإضافة في مشروع Android هي نفسها في package.json', () => {
  // APK يُبنى من مشروع Android: نسخة قديمة هناك تعني سلوكاً قديماً على الجهاز
  // وإن كان الكود في `src` محدَّثاً.
  const declared = packageJson.match(/"@capacitor-community\/admob": "([^"]+)"/);
  assert.ok(declared, 'تبعية AdMob غير معلنة في package.json');
  const version = declared[1].replace(/^[^0-9]*/, '');
  assert.ok(version.length > 0, 'نسخة الإضافة غير مقروءة');
  assert.equal(
    settingsGradle.includes(`@capacitor-community+admob@${version}`),
    true,
    'مشروع Android مربوط بنسخة إضافة أخرى — cap sync مطلوب',
  );
});

test('لا تُطلب قراءة موافقة غير موجودة على الجسر', () => {
  // عقد `AdmobConsentDefinitions` في 8.5.1: `requestConsentInfo` ثم
  // `showConsentForm` (يعيد قيم UMP بعده) ثم `showPrivacyOptionsForm`
  // و`resetConsentInfo`. ونداء `getConsentInfo` غير موجود، فطلبه يرفض المسار
  // دائماً على Android ولا يصل إلى قرار منح. الفحص على الشيفرة لا على التعليق
  // الذي يشرح السبب.
  assert.equal(/AdMob\.getConsentInfo\s*\(/.test(adRewards), false, 'نداء قراءة غير موجود');
  assert.equal(/getConsentInfo\s*:/.test(adRewards), false, 'خطوة قراءة غير موجودة');
  assert.equal(/steps\.getConsentInfo\s*\(/.test(adRewardRules), false, 'قراءة موافقة غير موجودة');
  assert.equal(/getConsentInfo\s*:/.test(adRewardRules), false, 'حقل قراءة في الخطوات النقية');
  // قراءة ما بعد النموذج من قيم الجسر المُعادة وحدها، وعمليات UMP مفردة (single-flight).
  assert.equal(adRewards.includes('requestConsentInfo: () => requestConsentInfoShared()'), true);
  assert.equal(adRewards.includes('showConsentForm: () => showConsentFormShared()'), true);
  assert.equal(adRewards.includes('createSingleFlightOperation(() => AdMob.requestConsentInfo())'), true);
  assert.equal(adRewards.includes('createSingleFlightOperation(() => AdMob.showConsentForm())'), true);
  // وقيم النموذج تُقرأ من عائده في الخطوة النقية عبر مهلة مستقلة.
  assert.equal(adRewardRules.includes('steps.showConsentForm()'), true);
  assert.equal(adRewardRules.includes('waitConsentOperation('), true);
});

test('بوّابة الموافقة المشتركة تخدم كل مواضع Android', () => {
  // المواضع الستة: Feed (NativeAdFrame) وReels وStories (providerNative)
  // وNative (المزوّد نفسه) وRewarded (adRewards) وبانر الشعبية — كلها البوّابة
  // نفسها، فلا منطق موافقة ثانٍ لكل موضع. ودورة الطلب المشتركة هي التي تنفّذ
  // الموافقة، فالمكوّن يمرر البوّابة إليها ولا يقرأ UMP بنفسه.
  // الاختبار يحقن منفذ وقت تشغيل بديلاً (`runtime`) في المكوّنين، والافتراضي في
  // الإنتاج بلا منفذ فيعود إلى البوّابة المشتركة نفسها — فالبوّابة باقية في المسار.
  assert.equal(
    nativeAdFrame.includes('consent: runtime?.consent ?? ensureAdConsent'),
    true,
    'إعلان التدفق بلا البوّابة',
  );
  assert.equal(
    reelAdSlide.includes('consent: runtime?.consent ?? ensureAdConsent'),
    true,
    'إعلان الريلز بلا البوّابة',
  );
  assert.equal(providerNative.includes('await ensureAdConsent()'), true, 'مزوّد Android بلا البوّابة');
  assert.equal(
    popularityAdBanner.includes('consent: () => ensureAdConsent()'),
    true,
    'بانر الشعبية بلا البوّابة',
  );
  // والدورة المشتركة تستدعي البوّابة قبل حصول المدير، ثم الحجز والتحميل في
  // مهمة الطابور بعدها — فلا مدير ولا حجز ولا طلب قبل الموافقة.
  const consentAt = placementRun.indexOf('Promise.race([consentOutcome(), closedSignal])');
  const acquireAt = placementRun.indexOf('const acquireAttempt = input.acquire();');
  assert.ok(consentAt > 0, 'دورة الطلب لا تستدعي بوابة الموافقة');
  assert.ok(acquireAt > consentAt, 'حصول المدير قبل بوابة الموافقة');
  assert.equal(placementRun.includes('if (input.reserve) {'), true, 'لا حجز في مهمة الطابور');
  assert.equal(
    placementRun.includes('await input.queue.prepare(input.key, runTask);'),
    true,
    'لا مهمة طابور بعد الموافقة والمدير',
  );
  assert.equal(placementRun.includes('if (consented !== true)'), true, 'رفض الموافقة لا يمنع الطلب');
  assert.equal(popularityAdBanner.includes('requestConsentInfo'), false, 'قراءة UMP في البانر');
  // «اكسب مجاناً» يقرأ البوّابة نفسها بقراءة تُفرّق الرفض الصريح من الفشل المؤقت.
  assert.equal(adRewards.includes('androidConsentGate.ensure()'), true);
  // والتمييز نفسه في التدفّق النقي الذي يستقبل قراءة الموافقة.
  assert.equal(adRewards.includes('consent: () => readAdConsent()'), true);
  assert.equal(
    adRewardRules.includes('consentOutcomeForAdReward(consent.read, consent.diagnostic)'),
    true,
    'مسار المكافأة لا يميّز الرفض من الفشل',
  );
  // بانر الشعبية يستقبل الموافقة من البوّابة، ولا يقرأ UMP بنفسه.
  assert.equal(popularityBanner.includes('await api.ensureConsent()'), true);
  assert.equal(popularityBanner.includes('requestConsentInfo'), false, 'قراءة UMP ثانية في البانر');
  // إعلان الريلز داخل التسلسل: البوّابة المشتركة وحدها، ولا قراءة UMP خاصة به.
  assert.equal(reelAdSlide.includes('ensureAdConsent'), true, 'إعلان الريلز بلا البوّابة المشتركة');
  assert.equal(reelAdSlide.includes('requestConsentInfo'), false, 'قراءة UMP في إعلان الريلز');
  // والمواضع الأصلية تُوجَّه إلى المزوّد الأصلي نفسه (بوّابة واحدة).
  assert.equal(adsIndex.includes('createNativeAdProvider()'), true, 'لا مزوّد أصلي موحَّد');
  assert.equal(adsIndex.includes('provider.show(placement'), true, 'العرض لا يمرّ بالمزوّد');
  // ولا قراءة UMP مباشرة من مكوّن أو مزوّد: القراءة في `adRewards.ts` وحده.
  assert.equal(nativeAdFrame.includes('requestConsentInfo'), false, 'قراءة UMP في مكوّن التدفق');
  assert.equal(providerNative.includes('requestConsentInfo'), false, 'قراءة UMP في المزوّد');
});
