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
