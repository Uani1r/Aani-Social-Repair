/**
 * اختبار ربط وحدات AdMob النهائية لـAndroid وبناء APK Debug — فحص مصدر ثابت،
 * بلا SDK ولا شبكة ولا Gradle.
 *
 * يثبت:
 *  1. الوحدات الأربع مربوطة بأسمائها المحددة، ومعرّفاتها في بناء APK Debug
 *     (`android-debug-apk.yml`)، والأسماء تُقرأ من مصدرها في الكود.
 *  2. الوحدات الأربع وحدها: أي معرّف وحدة خامس (وحدة المكافأة الخادمية) في
 *     مصدر العميل أو سكربت البناء يُفشل هذا الاختبار — بلا كتابة قيمته هنا.
 *  3. معرّف تطبيق AdMob في إعداد Android مرة واحدة، ولا يُستخدم وحدة إعلان،
 *     والوحدات ليست معرّفات تطبيقات.
 *  4. `.env.example` يحمل أسماء وحدات Android فارغة: لا قيمة إعلان مكتوبة فيه.
 *  5. سكربت APK Debug: عند الطلب، بلا Release ولا توقيع إنتاجي، ويتحقق من ملف
 *     APK نفسه ويرفعه كـ artifact قابل للتنزيل. الحكم على شيفرة السكربت وحدها:
 *     أسطر التعليقات (`#`) تُسقَط قبل الفحص، فلا كلمة في شرح تُفشل الاختبار.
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

/** الأسماء المحددة ومعرّفاتها — لا تُغيَّر الأسماء. */
const UNITS: Record<string, string> = {
  VITE_ADS_ANDROID_UNIT_HOME_FEED: 'ca-app-pub-9250862386959827/8670094712',
  VITE_ADS_ANDROID_UNIT_REELS: 'ca-app-pub-9250862386959827/8478523020',
  VITE_ADS_ANDROID_UNIT_STORIES: 'ca-app-pub-9250862386959827/9551223700',
  VITE_ADS_NATIVE_UNIT_POPULARITY_BANNER: 'ca-app-pub-9250862386959827/8781775355',
};
const UNIT_VALUES = Object.values(UNITS);
const UNIT_PATTERN = /ca-app-pub-\d+\/\d+/g;
/** معرّف تطبيق: `~` بين الناشر والتطبيق، لا `/` كما في وحدة الإعلان. */
const APP_ID = 'ca-app-pub-9250862386959827~9622418030';

const WORKFLOW_PATH = join(REPO_DIR, '.github', 'workflows', 'android-debug-apk.yml');
const workflow = readFileSync(WORKFLOW_PATH, 'utf8');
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

test('الوحدات الأربع بأسمائها المحددة ومعرّفاتها في بناء APK Debug', () => {
  for (const [name, value] of Object.entries(UNITS)) {
    assert.equal(workflow.includes(`${name}:`), true, `المتغير ${name} غير مربوط`);
    assert.equal(workflow.includes(value), true, `قيمة ${name} غير مربوطة`);
    assert.equal(
      value.startsWith('ca-app-pub-9250862386959827/'),
      true,
      `${name} ليس معرّف وحدة إعلان`,
    );
    assert.equal(value.includes('~'), false, `${name} بصيغة معرّف تطبيق`);
  }
  // الأسماء تُقرأ من مصدرها الوحيد في الكود، فلا نسخة ثانية في المكوّنات.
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
    'متغير بانر الشعبية غير مقروء في popularityBanner.ts',
  );
});

test('لا معرّف وحدة خامس في العميل ولا في سكربت البناء: المكافأة خادمية', () => {
  const found = new Set<string>();
  for (const file of [...clientSources(join(APP_DIR, 'src')), WORKFLOW_PATH]) {
    for (const match of readFileSync(file, 'utf8').matchAll(UNIT_PATTERN)) {
      found.add(match[0]);
    }
  }
  assert.deepEqual(
    [...found].sort(),
    [...UNIT_VALUES].sort(),
    'معرّفات وحدات في العميل أو البناء غير الوحدات الأربع (وحدة المكافأة خادمية)',
  );
  // ولا قيمة وحدة ولا معرّف تطبيق في قالب البيئة، فالأسماء فيه وحدها.
  assert.equal(envExample.match(UNIT_PATTERN), null, 'قيمة وحدة مكتوبة في .env.example');
  assert.equal(envExample.match(/ca-app-pub-\d+~\d+/), null, 'معرّف تطبيق في .env.example');
});

test('معرّف التطبيق في إعداد Android وحده ولا يُستخدم وحدة إعلان', () => {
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
  for (const value of UNIT_VALUES) {
    assert.notEqual(value, APP_ID);
    assert.equal(
      manifest.includes(value),
      false,
      `وحدة إعلان مكتوبة في البيان: ${value}`,
    );
  }
});

test('.env.example يحمل أسماء وحدات Android فارغة بلا قيم', () => {
  for (const name of Object.keys(UNITS)) {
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
  for (const name of Object.keys(UNITS)) {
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
