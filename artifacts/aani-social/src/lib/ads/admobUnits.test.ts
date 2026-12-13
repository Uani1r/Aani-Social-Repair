/**
 * اختبار عزل وحدات AdMob بين نسخة Debug وإصدار Release — فحص مصدر ثابت، بلا
 * SDK ولا شبكة ولا Gradle.
 *
 * يثبت:
 *  1. نسخة Debug: كل الوحدات الأربع (Feed وReels وStories ووسم الشعبية)
 *     معرّفات Google الاختبارية المحددة، وسكربت البناء يرفض أي وحدة إنتاج.
 *  2. إصدار Release: كل الوحدات الأربع وحداتها الإنتاجية المحددة، وسكربت
 *     الإصدار يرفض أي معرّف اختباري — حتى لو غيّرت متغيّرات المستودع القيمة.
 *  3. العميل لا يحمل أي معرّف وحدة خام: كل معرّف يأتي من بيئة بناء واحدة.
 *  4. معرّف Banner القديم ممنوع في أي إعداد.
 *  5. `.env.example` يحمل أسماء الوحدات فارغة: لا قيمة إعلان مكتوبة فيه.
 *  6. معرّف تطبيق AdMob في إعداد Android مرة واحدة، ولا يُستخدم وحدة إعلان.
 *  7. سكربت APK Debug: عند الطلب، بلا Release ولا توقيع إنتاجي، ويتحقق من
 *     ملف APK نفسه ويرفعه كـ artifact. الحكم على شيفرة السكربت وحدها: أسطر
 *     التعليقات (`#`) تُسقَط قبل الفحص، فلا كلمة في شرح تُفشل الاختبار.
 */

import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

/** جذر التطبيق: artifacts/aani-social (هذا الملف في src/lib/ads). */
const APP_DIR = fileURLToPath(new URL('../../..', import.meta.url));
const REPO_DIR = join(APP_DIR, '..', '..');
const read = (relative: string): string => readFileSync(join(APP_DIR, relative), 'utf8');

/**
 * الوحدات الإنتاجية: تُحقن في إصدار Release وحده (`android-release.yml`).
 * وحدة نافذة الشعبية هي وحدة Feed الأصلية نفسها (Native).
 */
const PRODUCTION_UNITS: Record<string, string> = {
  VITE_ADS_ANDROID_UNIT_HOME_FEED: 'ca-app-pub-9250862386959827/8670094712',
  VITE_ADS_ANDROID_UNIT_REELS: 'ca-app-pub-9250862386959827/8478523020',
  VITE_ADS_ANDROID_UNIT_STORIES: 'ca-app-pub-9250862386959827/9551223700',
  VITE_ADS_NATIVE_UNIT_POPULARITY_BANNER: 'ca-app-pub-9250862386959827/8670094712',
};

/**
 * وحدات Google الاختبارية: تُحقن في نسخة Debug وحدها (`android-debug-apk.yml`).
 * Feed وReels والشعبية Native (NativeAdFeed)، وStories Interstitial.
 */
const TEST_UNITS: Record<string, string> = {
  VITE_ADS_ANDROID_UNIT_HOME_FEED: 'ca-app-pub-3940256099942544/2247696110',
  VITE_ADS_ANDROID_UNIT_REELS: 'ca-app-pub-3940256099942544/2247696110',
  VITE_ADS_ANDROID_UNIT_STORIES: 'ca-app-pub-3940256099942544/1033173712',
  VITE_ADS_NATIVE_UNIT_POPULARITY_BANNER: 'ca-app-pub-3940256099942544/2247696110',
};

/** ناشر Google الاختباري، وناشر Aani الإنتاجي، ووحدة Banner القديمة. */
const TEST_PUBLISHER = 'ca-app-pub-3940256099942544/';
const PRODUCTION_PUBLISHER = 'ca-app-pub-9250862386959827/';
const LEGACY_BANNER_UNIT = 'ca-app-pub-9250862386959827/8781775355';

/** كل معرّفات الاختبار (بلا تكرار) — تُرفض في إصدار الإنتاج. */
const TEST_UNIT_VALUES = [...new Set(Object.values(TEST_UNITS))];
const UNIT_PATTERN = /ca-app-pub-\d+\/\d+/g;
/** معرّف تطبيق: `~` بين الناشر والتطبيق، لا `/` كما في وحدة الإعلان. */
const APP_ID = 'ca-app-pub-9250862386959827~9622418030';

const WORKFLOW_PATH = join(REPO_DIR, '.github', 'workflows', 'android-debug-apk.yml');
const workflow = readFileSync(WORKFLOW_PATH, 'utf8');
const RELEASE_WORKFLOW_PATH = join(REPO_DIR, '.github', 'workflows', 'android-release.yml');
const releaseWorkflow = readFileSync(RELEASE_WORKFLOW_PATH, 'utf8');
const envExample = read('.env.example');
const strings = read('android/app/src/main/res/values/strings.xml');
const manifest = read('android/app/src/main/AndroidManifest.xml');

/** ملفات مصدر العميل (بلا ملفات الاختبار) — لفحص معرّفات الوحدات. */
function clientSources(dir: string, found: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      clientSources(full, found);
      continue;
    }
    if (/\.test\.tsx?$/.test(entry.name)) continue;
    if (/\.(ts|tsx|js|jsx|json|html)$/.test(entry.name)) found.push(full);
  }
  return found;
}

/**
 * شيفرة السكربت وحدها: كل سطر يبدأ بـ`#` بعد المسافات تعليق ويُسقَط، فلا يمرّ
 * اسم مذكور في شرح (Release أو مفتاح توقيع) كأنه إعداد فعلي.
 */
function workflowCode(source: string): string {
  return source
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('#'))
    .join('\n');
}

/** السطر الذي يُعرّف المتغيّر في بيئة السكربت. */
function envLine(source: string, name: string): string {
  return source.split('\n').find((line) => line.includes(`${name}:`)) ?? '';
}

test('العميل لا يحمل أي معرّف وحدة خام: كل وحدة من بيئة بنائها', () => {
  const found = new Set<string>();
  for (const file of clientSources(join(APP_DIR, 'src'))) {
    for (const match of readFileSync(file, 'utf8').matchAll(UNIT_PATTERN)) {
      found.add(match[0]);
    }
  }
  assert.deepEqual(
    [...found],
    [],
    'معرّف وحدة مكتوب في العميل: الوحدات تُحقن من سكربت البناء وحده',
  );
});

test('نسخة Debug: كل وحدة معرّف Google اختباري محدد، ولا وحدة إنتاج', () => {
  for (const [name, value] of Object.entries(TEST_UNITS)) {
    assert.equal(
      value.startsWith(TEST_PUBLISHER),
      true,
      `${name} ليس معرّف Google اختباري`,
    );
    // سطر البيئة: وحدة الاختبار وحدها، لا وحدة إنتاج ولا وحدة Banner.
    const line = envLine(workflow, name);
    assert.notEqual(line, '', `المتغير ${name} غير مربوط في سكربت Debug`);
    assert.equal(line.includes(value), true, `${name} ليس افتراضي بناء Debug`);
    assert.equal(line.includes(PRODUCTION_PUBLISHER), false, `${name}: وحدة إنتاج في Debug`);
    assert.equal(line.includes(LEGACY_BANNER_UNIT), false, `${name}: وحدة Banner في Debug`);
    // تحقق صريح قبل البناء: القيمة هي معرّف الاختبار المحدد بالحرف.
    assert.equal(
      workflow.includes(`test "$${name}" = '${value}'`),
      true,
      `سكربت Debug لا يرفض وحدة ${name} غير الاختبارية`,
    );
  }
  // حلقة رفض على ناشر الإنتاج في أي متغيّر.
  assert.equal(
    workflow.includes(`PROD_PUBLISHER='${PRODUCTION_PUBLISHER}'`),
    true,
    'سكربت Debug لا يفحص الناشر الإنتاجي',
  );
  // وحزمة Debug لا تحمل إلا ناشر Google الاختباري.
  assert.equal(
    workflow.includes(`'${TEST_PUBLISHER}'*`),
    true,
    'فحص الحزمة لا يقبل ناشر Google الاختباري',
  );
  assert.equal(
    workflow.includes(`'${PRODUCTION_PUBLISHER}'*`),
    false,
    'فحص الحزمة ما زال يقبل ناشر الإنتاج في Debug',
  );
});

test('إصدار Release: كل وحدة وحدتها الإنتاجية المحددة، ولا معرّف اختباري', () => {
  for (const [name, value] of Object.entries(PRODUCTION_UNITS)) {
    assert.equal(
      value.startsWith(PRODUCTION_PUBLISHER),
      true,
      `${name} ليس معرّف وحدة إنتاج`,
    );
    assert.equal(value.includes('~'), false, `${name} بصيغة معرّف تطبيق`);
    const line = envLine(releaseWorkflow, name);
    assert.notEqual(line, '', `المتغير ${name} غير مربوط في سكربت الإصدار`);
    assert.equal(line.includes(value), true, `${name} ليس افتراضي بناء الإصدار`);
    for (const testUnit of TEST_UNIT_VALUES) {
      assert.equal(line.includes(testUnit), false, `${name}: معرّف اختبار في الإصدار`);
    }
    assert.equal(line.includes(LEGACY_BANNER_UNIT), false, `${name}: وحدة Banner في الإصدار`);
    // تحقق صريح قبل البناء: الوحدة الإنتاجية المحددة بالحرف.
    assert.equal(
      releaseWorkflow.includes(`check_unit ${name} '${value}'`),
      true,
      `سكربت الإصدار لا يثبّت وحدة ${name} الإنتاجية`,
    );
  }
  // رفض ناشر Google الاختباري في الإصدار، وغيابه من أصول الإنتاج.
  assert.equal(
    releaseWorkflow.includes(`TEST_PUBLISHER='${TEST_PUBLISHER}'`),
    true,
    'سكربت الإصدار لا يفحص ناشر Google الاختباري',
  );
  assert.equal(
    releaseWorkflow.includes(`grep -rqF '${TEST_PUBLISHER}' "$DIST/assets"`),
    true,
    'سكربت الإصدار لا يفحص أصوله بحثاً عن معرّف اختباري',
  );
});

test('وحدات الإنتاج مربوطة في الكود بأسمائها (Feed وReels وStories والنافذة)', () => {
  const formats = read('src/lib/ads/formats.ts');
  for (const name of [
    'VITE_ADS_ANDROID_UNIT_HOME_FEED',
    'VITE_ADS_ANDROID_UNIT_REELS',
    'VITE_ADS_ANDROID_UNIT_STORIES',
  ]) {
    assert.equal(formats.includes(`'${name}'`), true, `${name} غير مقروء في formats.ts`);
  }
  assert.equal(
    read('src/lib/ads/popularityBanner.ts').includes("'VITE_ADS_NATIVE_UNIT_POPULARITY_BANNER'"),
    true,
    'متغير إعلان نافذة الشعبية غير مقروء في popularityBanner.ts',
  );
});

test('معرّف تطبيق AdMob في إعداد Android وحده ولا يُستخدم وحدة إعلان', () => {
  assert.equal(strings.includes('name="admob_app_id"'), true, 'معرّف التطبيق غير معرَّف');
  assert.equal(
    strings.split(APP_ID).length - 1,
    1,
    'معرّف التطبيق مكرر أو ناقص في strings.xml',
  );
  assert.equal(manifest.includes('com.google.android.gms.ads.APPLICATION_ID'), true);
  assert.equal(manifest.includes('@string/admob_app_id'), true);
  // معرّف التطبيق ليس وحدة إعلان، والوحدات ليست معرّفات تطبيقات.
  assert.equal(/ca-app-pub-\d+\/\d+/.test(APP_ID), false, 'معرّف التطبيق بصيغة وحدة');
  for (const value of [...Object.values(PRODUCTION_UNITS), ...TEST_UNIT_VALUES]) {
    assert.notEqual(value, APP_ID);
    assert.equal(
      manifest.includes(value),
      false,
      `وحدة إعلان مكتوبة في البيان: ${value}`,
    );
  }
});

test('.env.example يحمل أسماء وحدات Android فارغة بلا قيم', () => {
  for (const name of Object.keys(PRODUCTION_UNITS)) {
    assert.match(
      envExample,
      new RegExp(`^${name}=$`, 'm'),
      `${name} ليس فارغاً في .env.example`,
    );
  }
  // المتغيرات القديمة تبقى أسماءً فارغة أيضاً (توافق Android وحده).
  for (const legacy of [
    'VITE_ADS_NATIVE_UNIT_HOME_FEED',
    'VITE_ADS_NATIVE_UNIT_REELS',
    'VITE_ADS_NATIVE_UNIT_STORIES',
  ]) {
    assert.match(envExample, new RegExp(`^${legacy}=$`, 'm'), `${legacy} ليس فارغاً`);
  }
  // ولا قيمة وحدة ولا معرّف تطبيق في قالب البيئة، فالأسماء فيه وحدها.
  assert.equal(envExample.match(UNIT_PATTERN), null, 'قيمة وحدة مكتوبة في .env.example');
  assert.equal(envExample.match(/ca-app-pub-\d+~\d+/), null, 'معرّف تطبيق في .env.example');
});

test('سكربت APK Debug: عند الطلب، بلا Release، ويرفع artifact قابلاً للتنزيل', () => {
  // التعليقات خارج الحكم: الفحص على شيفرة السكربت نفسها.
  const code = workflowCode(workflow);
  assert.equal(code.includes('workflow_dispatch:'), true, 'البناء ليس عند الطلب');
  assert.equal(code.includes('assembleDebug'), true, 'لا بناء Debug');
  // بناء Debug وحده: لا تجميع Release ولا توقيع إنتاجي (مفتاح Debug الافتراضي وحده).
  assert.equal(code.includes('assembleRelease'), false, 'بناء Release في سكربت Debug');
  assert.equal(code.includes('signingConfig'), false, 'توقيع إنتاجي في سكربت Debug');
  assert.equal(code.includes('storeFile'), false, 'signingConfig في سكربت Debug');
  // القيم الافتراضية تُتجاوز بمتغيرات المستودع بالاسم نفسه.
  for (const name of Object.keys(PRODUCTION_UNITS)) {
    assert.equal(workflow.includes(`vars.${name}`), true, `${name} غير قابل للتجاوز`);
  }
  // التحقق من ملف APK نفسه، لا الاكتفاء بنجاح Gradle.
  assert.equal(code.includes('app-debug.apk'), true);
  assert.equal(workflow.includes('unzip -tqq'), true, 'لا فحص لصلاحية ملف APK');
  assert.equal(
    workflow.includes("grep -q 'com.google.android.gms.ads.APPLICATION_ID'"),
    true,
    'لا فحص لمعرّف التطبيق في البيان المدمج',
  );
  assert.equal(workflow.includes("grep -oE 'ca-app-pub-[0-9]+/[0-9]+'"), true);
  // الرفع كـ artifact قابل للتنزيل.
  assert.equal(workflow.includes('upload-artifact@v4'), true, 'لا رفع للـartifact');
  assert.match(workflow, /name: aani-android-debug-apk/);
  assert.match(workflow, /if-no-files-found: error/);
  assert.match(
    workflow,
    /path: artifacts\/aani-social\/android\/app\/build\/outputs\/apk\/debug\/app-debug\.apk/,
  );
});


test('Reels وحدة Native في الكود والوثائق معاً، لا Interstitial', () => {
  // الصيغة في العميل Native (NativeAdFeed داخل التسلسل).
  assert.equal(read('src/lib/ads/formats.ts').includes("reels: 'native'"), true);
  // وصف الوحدة في جدولي الوثيقتين يقول Native، لا Interstitial: وحدة
  // Interstitial لموضع Native تُطلب بلا تعبئة.
  for (const doc of [
    'docs/ANDROID_ADS_AND_RELEASE_AR.md',
    'docs/ADS_PROVIDER_REQUIREMENTS_AR.md',
  ]) {
    const row = read(doc)
      .split('\n')
      .find((line) => line.includes('VITE_ADS_ANDROID_UNIT_REELS')) ?? '';
    assert.notEqual(row, '', `${doc}: صف وحدة Reels مفقود`);
    assert.equal(row.includes('Native'), true, `${doc}: Reels ليست Native`);
    assert.equal(row.includes('Interstitial'), false, `${doc}: Reels ما زالت Interstitial`);
  }
  // ونسخة Debug تحقن وحدة Native الاختبارية له، لا وحدة Interstitial.
  assert.equal(
    TEST_UNITS.VITE_ADS_ANDROID_UNIT_REELS,
    'ca-app-pub-3940256099942544/2247696110',
  );
  assert.equal(TEST_UNITS.VITE_ADS_ANDROID_UNIT_STORIES, 'ca-app-pub-3940256099942544/1033173712');
});
