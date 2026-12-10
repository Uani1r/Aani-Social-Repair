/*
 * حراسة أذونات Android ودورة حياتها — فحص مصدر ثابت، بلا Gradle ولا جهاز.
 *
 * يثبت:
 *  1. الأذونات الضرورية معلنة: الشبكة، الكاميرا، الميكروفون، والموقع.
 *  2. لا أذونات زائدة: لا تخزين (منتقي النظام لا يحتاجها) ولا وسائط.
 *  3. لا تشغيل cleartext ولا استثناءات شبكة في البيان.
 *  4. MainActivity يبقى BridgeActivity ويُركّب WebChromeClient مخصّصاً بعده.
 *  5. الـWebChromeClient يرث سلوك Capacitor (منتقي الملفات) ولا يستبدله،
 *     ويرفض طلبات الأصول غير الموثوقة ولا يمنح كل موارد WebView.
 *
 * التغطية الحقيقية على جهاز: تثبيت Release APK ثم رفع صورة من الكاميرا،
 * تسجيل رسالة صوتية، وفتح «قريب منك» — وتلك خطوة يدوية لا يثبتها هذا الملف.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const SRC_ROOT = fileURLToPath(new URL('..', import.meta.url));
const ANDROID = join(SRC_ROOT, '..', 'android', 'app', 'src', 'main');
const read = (path: string): string => readFileSync(join(ANDROID, path), 'utf8');

const manifest = read('AndroidManifest.xml');
const mainActivity = read(join('java', 'com', 'aani', 'social', 'MainActivity.java'));
const chromeClient = read(
  join('java', 'com', 'aani', 'social', 'AaniWebChromeClient.java'),
);

test('الأذونات الضرورية معلنة والزائدة غائبة', () => {
  for (const permission of [
    'android.permission.INTERNET',
    'android.permission.ACCESS_NETWORK_STATE',
    'android.permission.CAMERA',
    'android.permission.RECORD_AUDIO',
    'android.permission.MODIFY_AUDIO_SETTINGS',
    'android.permission.ACCESS_COARSE_LOCATION',
    'android.permission.ACCESS_FINE_LOCATION',
  ]) {
    assert.match(
      manifest,
      new RegExp(`<uses-permission android:name="${permission.replace(/\./g, '\\.')}"`),
      `البيان لا يعلن ${permission}`,
    );
  }

  // لا أذونات تخزين أو وسائط: منتقي الملفات يمر عبر Storage Access Framework.
  for (const permission of [
    'android.permission.READ_EXTERNAL_STORAGE',
    'android.permission.WRITE_EXTERNAL_STORAGE',
    'android.permission.READ_MEDIA_IMAGES',
    'android.permission.READ_MEDIA_VIDEO',
    'android.permission.READ_MEDIA_AUDIO',
    'android.permission.MANAGE_EXTERNAL_STORAGE',
    'android.permission.ACCESS_BACKGROUND_LOCATION',
  ]) {
    assert.doesNotMatch(
      manifest,
      new RegExp(`<uses-permission android:name="${permission.replace(/\./g, '\\.')}"`),
      `البيان يعلن إذناً زائداً: ${permission}`,
    );
  }

  // الكاميرا والميكروفون غير إلزاميين: لا يُمنع التثبيت على جهاز بلا كاميرا.
  assert.match(manifest, /android\.hardware\.camera" android:required="false"/);
  assert.match(manifest, /android\.hardware\.microphone" android:required="false"/);
});

test('لا cleartext ولا استثناء شبكة في البيان', () => {
  assert.doesNotMatch(manifest, /usesCleartextTraffic\s*=\s*"true"/);
  assert.doesNotMatch(manifest, /networkSecurityConfig/);
  // النطاقات الأصلية تبقى على https (androidScheme=https في capacitor.config).
  assert.doesNotMatch(manifest, /android:scheme="http"/);
});

test('MainActivity يبقي BridgeActivity ويركّب WebChromeClient بعده', () => {
  assert.match(mainActivity, /extends BridgeActivity/);
  assert.match(mainActivity, /super\.onCreate\(savedInstanceState\)/);
  // التركيب بعد super.onCreate: الجسر والـWebView يُنشآن هناك.
  const superIndex = mainActivity.indexOf('super.onCreate(');
  const clientIndex = mainActivity.indexOf('setWebChromeClient(');
  assert.ok(superIndex > -1 && clientIndex > superIndex, 'التركيب قبل إنشاء الجسر');
  assert.match(mainActivity, /new AaniWebChromeClient\(getBridge\(\)\)/);
});

test('الـWebChromeClient يرث سلوك Capacitor ولا يستبدل منتقي الملفات', () => {
  assert.match(chromeClient, /extends BridgeWebChromeClient/);
  // لا تجاوز لمنتقي الملفات: سلوك Capacitor يبقى كما هو (رفع الصور/الفيديو).
  assert.doesNotMatch(chromeClient, /onShowFileChooser/);
  assert.doesNotMatch(chromeClient, /class\s+AaniWebChromeClient\s+extends\s+WebChromeClient\b/);
});

test('طلبات الكاميرا والميكروفون والموقع من الأصل الموثوق وحده', () => {
  // رفض صريح للأصل غير الموثوق، ثم تفويض Capacitor (أذونات وقت التشغيل).
  assert.match(chromeClient, /onPermissionRequest\(/);
  assert.match(chromeClient, /request\.deny\(\)/);
  assert.match(chromeClient, /super\.onPermissionRequest\(request\)/);
  assert.match(chromeClient, /onGeolocationPermissionsShowPrompt\(/);
  assert.match(chromeClient, /callback\.invoke\(origin, false, false\)/);
  // لا منح شامل لكل موارد WebView.
  assert.doesNotMatch(chromeClient, /grant\(request\.getResources\(\)\)/);
  // المضيف الموثوق محدَّد: localhost مع https/capacitor فقط.
  assert.match(chromeClient, /"localhost"/);
  assert.match(chromeClient, /"https"\.equals\(scheme\)/);
  assert.match(chromeClient, /"capacitor"\.equals\(scheme\)/);
});
