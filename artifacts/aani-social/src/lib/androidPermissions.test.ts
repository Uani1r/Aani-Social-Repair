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
 *  6. جدول القرار الفعلي للأصل والموارد: المسموح والمرفوض، مشتقاً من قيم
 *     المصدر نفسه (المضيف والمخططان **والمنفذان** والموارد)، لا من مجرد أسماء
 *     الدوال. الأصل يُقارن كاملاً: منفذ غير افتراضي (مثل https://localhost:8443)
 *     يُرفض.
 *  7. التعليقات لا تُحسب شيفرة: البحث يجري في المصدر بلا تعليقات، والتعليق
 *     التوثيقي المفيد يبقى.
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

/**
 * مصدر Java بلا تعليقات: اسم دالة داخل تعليق توثيقي ليس تجاوزاً فعلياً،
 * ولا يجوز حذف التعليق المفيد لتمرير فحص.
 */
function stripJavaComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

const chromeCode = stripJavaComments(chromeClient);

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
  // الوراثة من Capacitor، لا WebChromeClient عادي.
  assert.match(
    chromeCode,
    /class\s+AaniWebChromeClient\s+extends\s+BridgeWebChromeClient\b/,
  );
  assert.doesNotMatch(
    chromeCode,
    /class\s+AaniWebChromeClient\s+extends\s+WebChromeClient\b/,
  );
  // لا تجاوز لمنتقي الملفات في الشيفرة: سلوك Capacitor يبقى كما هو
  // (رفع الصور/الفيديو)، أما التعليق التوثيقي فيبقى مفيداً ولا يُحذف.
  assert.doesNotMatch(chromeCode, /onShowFileChooser/);
  assert.match(chromeClient, /onShowFileChooser/);
});

test('طلبات الكاميرا والميكروفون والموقع من الأصل الموثوق وحده', () => {
  // رفض صريح للأصل غير الموثوق، ثم تفويض Capacitor (أذونات وقت التشغيل).
  assert.match(chromeCode, /onPermissionRequest\s*\(/);
  assert.match(chromeCode, /request\.deny\(\)/);
  assert.match(chromeCode, /super\.onPermissionRequest\(request\)/);
  // الرفض يقع قبل التفويض: لا تفويض لأصل غير موثوق.
  assert.ok(
    chromeCode.indexOf('request.deny()') < chromeCode.indexOf('super.onPermissionRequest(request)'),
    'التفويض قبل الرفض',
  );
  assert.match(chromeCode, /onGeolocationPermissionsShowPrompt\s*\(/);
  assert.match(chromeCode, /callback\.invoke\(origin, false, false\)/);
  // لا منح شامل لكل موارد WebView.
  assert.doesNotMatch(chromeCode, /grant\(request\.getResources\(\)\)/);
  // المضيف والمخططان والمنفذان محدَّدة في المصدر: localhost مع https/capacitor
  // وبمنفذ كل مخطط الافتراضي وحده.
  assert.match(chromeCode, /"localhost"/);
  assert.match(chromeCode, /"https"\.equals\(scheme\)/);
  assert.match(chromeCode, /"capacitor"\.equals\(scheme\)/);
});

test('الأصل يُقارن كاملاً بمنفذه: لا منفذ غير موثوق', () => {
  // المنفذ جزء من القرار لا المضيف والمخطط وحدهما، وفحصه داخل `isTrustedOrigin`.
  assert.match(chromeCode, /origin\.getPort\(\)/);
  assert.match(chromeCode, /isDefaultPort\(port, HTTPS_PORT\)/);
  assert.match(chromeCode, /isDefaultPort\(port, CAPACITOR_PORT\)/);
  const trustedStart = chromeCode.indexOf('private static boolean isTrustedOrigin');
  const trustedEnd = chromeCode.indexOf('private static boolean isDefaultPort');
  assert.ok(trustedStart > -1 && trustedEnd > trustedStart, 'دالة الأصل غير موجودة');
  const trustedMethod = chromeCode.slice(trustedStart, trustedEnd);
  // المضيف والمخطط أولاً، ثم المنفذ: كلها في قرار الأصل نفسه.
  assert.match(trustedMethod, /TRUSTED_HOST\.equals\(host\)/);
  assert.match(trustedMethod, /origin\.getPort\(\)/);
  assert.match(trustedMethod, /isDefaultPort\(port, (HTTPS|CAPACITOR)_PORT\)/);

  // والفحص يسبق التفويض إلى Capacitor داخل `onPermissionRequest` نفسه.
  const requestStart = chromeCode.indexOf('public void onPermissionRequest');
  const requestEnd = chromeCode.indexOf('public void onGeolocationPermissionsShowPrompt');
  assert.ok(requestStart > -1 && requestEnd > requestStart, 'دالة الطلب غير موجودة');
  const requestMethod = chromeCode.slice(requestStart, requestEnd);
  const trustedIndex = requestMethod.indexOf('isTrustedOrigin(');
  const delegateIndex = requestMethod.indexOf('super.onPermissionRequest(request)');
  assert.ok(
    trustedIndex > -1 && delegateIndex > trustedIndex,
    'تفويض قبل فحص الأصل كاملاً',
  );
});

/**
 * جدول قرار الأصل مبني على القيم المعلنة في المصدر نفسه (المضيف والمخططان
 * والمنفذان)، فيتحقق من السلوك المسموح والمرفوض لا من وجود اسم الدالة.
 */
const trustedHost = /TRUSTED_HOST\s*=\s*"([^"]+)"/.exec(chromeCode)?.[1] ?? '';
const trustedSchemes = [...chromeCode.matchAll(/"([a-z]+)"\.equals\(scheme\)/g)]
  .map((match) => match[1]);
/** المنفذ الذي يعيده Uri عند غياب المنفذ في الأصل. */
const noPort = Number(/NO_PORT\s*=\s*(-?\d+)/.exec(chromeCode)?.[1] ?? Number.NaN);
/** المنفذ الافتراضي لكل مخطط: https=443 وcapacitor=80. */
const schemePorts: Record<string, number> = {
  https: Number(/HTTPS_PORT\s*=\s*(\d+)/.exec(chromeCode)?.[1] ?? Number.NaN),
  capacitor: Number(/CAPACITOR_PORT\s*=\s*(\d+)/.exec(chromeCode)?.[1] ?? Number.NaN),
};

const originAllowed = (origin: string): boolean => {
  try {
    const url = new URL(origin);
    const scheme = url.protocol.replace(':', '');
    if (!trustedHost || url.hostname !== trustedHost) return false;
    if (!trustedSchemes.includes(scheme)) return false;
    const schemePort = schemePorts[scheme];
    if (!Number.isFinite(schemePort)) return false;
    // المنفذ جزء من القرار: بلا منفذ أو المنفذ الافتراضي للمخطط وحده.
    const port = url.port === '' ? noPort : Number(url.port);
    return port === noPort || port === schemePort;
  } catch {
    return false;
  }
};

test('جدول الأصل: المسموح والمرفوض', () => {
  assert.equal(trustedHost, 'localhost');
  assert.deepEqual([...trustedSchemes].sort(), ['capacitor', 'https']);
  // المنافذ المقروءة من المصدر: بلا منفذ = -1، و443/80 الافتراضي.
  assert.equal(noPort, -1);
  assert.equal(schemePorts.https, 443);
  assert.equal(schemePorts.capacitor, 80);

  // مسموح: أصل التطبيق داخل الـWebView — بلا منفذ أو بمنفذه الافتراضي.
  assert.equal(originAllowed('https://localhost'), true);
  assert.equal(originAllowed('https://localhost:443'), true);
  assert.equal(originAllowed('capacitor://localhost'), true);
  assert.equal(originAllowed('capacitor://localhost:80'), true);

  // مرفوض: منفذ غير افتراضي، أو منفذ مخطط آخر على الأصل نفسه.
  assert.equal(originAllowed('https://localhost:8443'), false, 'منفذ غير موثوق');
  assert.equal(originAllowed('https://localhost:3000'), false, 'منفذ تطوير');
  assert.equal(originAllowed('https://localhost:80'), false, 'منفذ capacitor على https');
  assert.equal(originAllowed('capacitor://localhost:8443'), false, 'منفذ غير موثوق');
  assert.equal(originAllowed('capacitor://localhost:443'), false, 'منفذ https على capacitor');

  // مرفوض: صفحة خارجية، أو http، أو مضيف يشبه المضيف الموثوق.
  assert.equal(originAllowed('https://evil.example'), false);
  assert.equal(originAllowed('https://evil.example:443'), false);
  assert.equal(originAllowed('http://localhost'), false);
  assert.equal(originAllowed('http://localhost:443'), false);
  assert.equal(originAllowed('https://localhost.evil.example'), false);
  assert.equal(originAllowed('https://example.com/capacitor://localhost'), false);
  assert.equal(originAllowed(''), false);
});

/**
 * جدول قرار الموارد مبني على الموارد المعلنة في المصدر: الكاميرا والميكروفون
 * وحدهما، وأي مورد آخر أو طلب بلا موارد مرفوض.
 */
const supportedResources = [...chromeCode.matchAll(/PermissionRequest\.(RESOURCE_[A-Z_]+)/g)]
  .map((match) => match[1]);
const supportedSet = new Set(supportedResources);

const resourcesAllowed = (resources: string[]): boolean =>
  resources.length > 0 && resources.every((resource) => supportedSet.has(resource));

test('جدول الموارد: المسموح والمرفوض', () => {
  assert.deepEqual(
    [...supportedSet].sort(),
    ['RESOURCE_AUDIO_CAPTURE', 'RESOURCE_VIDEO_CAPTURE'],
  );
  // مسموح: كاميرا/ميكروفون (رفع صورة أو فيديو وتسجيل رسالة صوتية).
  assert.equal(resourcesAllowed(['RESOURCE_VIDEO_CAPTURE']), true);
  assert.equal(resourcesAllowed(['RESOURCE_AUDIO_CAPTURE']), true);
  assert.equal(
    resourcesAllowed(['RESOURCE_VIDEO_CAPTURE', 'RESOURCE_AUDIO_CAPTURE']),
    true,
  );
  // مرفوض: موارد لا يحتاجها التطبيق، أو طلب بلا موارد معروفة.
  assert.equal(resourcesAllowed(['RESOURCE_MIDI_SYSEX']), false);
  assert.equal(resourcesAllowed(['RESOURCE_PROTECTED_MEDIA_ID']), false);
  assert.equal(
    resourcesAllowed(['RESOURCE_AUDIO_CAPTURE', 'RESOURCE_MIDI_SYSEX']),
    false,
    'منح جزئي لمورد غير مطلوب',
  );
  assert.equal(resourcesAllowed([]), false);
  // الحاجز موجود في الشيفرة ويسبق تفويض Capacitor.
  assert.match(chromeCode, /hasOnlySupportedResources\s*\(/);
  assert.ok(
    chromeCode.indexOf('hasOnlySupportedResources(request.getResources())')
      < chromeCode.indexOf('super.onPermissionRequest(request)'),
    'فحص الموارد بعد التفويض',
  );
});
