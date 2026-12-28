import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

// اسم التطبيق الظاهر عند التثبيت (تحت الأيقونة) في إعدادات المنصتين
// وCapacitor. الاختبار يتحقق من القيم الفعلية في الملفات التي تدخل البناء،
// ومن ربط البيان وإعدادات Xcode بها، ويثبت أن معرّفات الحزم ومخطط الروابط
// لم تتغير وأن لا إعداداً آخر يتغلب على الاسم.

const appDir = path.resolve(import.meta.dirname, '..', '..');
const DISPLAY_NAME = 'آني | Ani';

function read(relative: string): string {
  return readFileSync(path.join(appDir, relative), 'utf8');
}

const stringsXml = read('android/app/src/main/res/values/strings.xml');
const androidManifest = read('android/app/src/main/AndroidManifest.xml');
const androidAppGradle = read('android/app/build.gradle');
const infoPlist = read('ios/App/App/Info.plist');
const pbxproj = read('ios/App/App.xcodeproj/project.pbxproj');

function androidString(name: string): string | undefined {
  const match = new RegExp(`<string\\s+name="${name}"[^>]*>([\\s\\S]*?)</string>`).exec(stringsXml);
  return match?.[1];
}

function plistString(key: string): string | undefined {
  const match = new RegExp(`<key>${key}</key>\\s*<string([^>]*)>([\\s\\S]*?)</string>`).exec(infoPlist);
  if (!match) return undefined;
  return match[1].includes('{{') ? undefined : match[2];
}

test('Capacitor: appName هو الاسم المطلوب والمعرّف كما هو', async () => {
  const { default: config } = await import('../../capacitor.config');
  assert.equal(config.appName, DISPLAY_NAME);
  assert.equal(config.appId, 'com.aani.social');
});

test('Android: app_name وtitle_activity_main بالاسم المطلوب والمعرّفات كما هي', () => {
  assert.equal(androidString('app_name'), DISPLAY_NAME);
  assert.equal(androidString('title_activity_main'), DISPLAY_NAME);
  assert.equal(androidString('package_name'), 'com.aani.social');
  assert.equal(androidString('custom_url_scheme'), 'com.aani.social');
});

test('Android: البيان يستخدم موارد الاسم وإعداد البناء لا يتغلب عليهما', () => {
  assert.match(androidManifest, /<application\b[^>]*\bandroid:label="@string\/app_name"/);
  assert.match(androidManifest, /<activity\b[^>]*\bandroid:label="@string\/title_activity_main"/);
  assert.equal(Array.from(androidManifest.matchAll(/android:label="([^"]*)"/g)).length, 2);
  assert.match(androidAppGradle, /\bnamespace\s*=\s*"com\.aani\.social"/);
  assert.match(androidAppGradle, /\bapplicationId\s+"com\.aani\.social"/);
  assert.doesNotMatch(androidAppGradle, /resValue\s*\("?string"?\s*,\s*"app_name"/);
  assert.doesNotMatch(androidAppGradle, /applicationIdSuffix/);
});

test('iOS: CFBundleDisplayName بالاسم المطلوب والمعرّفات ومخطط الروابط كما هي', () => {
  assert.equal(plistString('CFBundleDisplayName'), DISPLAY_NAME);
  assert.equal(plistString('CFBundleIdentifier'), '$(PRODUCT_BUNDLE_IDENTIFIER)');
  assert.equal(plistString('CFBundleName'), '$(PRODUCT_NAME)');
  assert.match(infoPlist, /<key>CFBundleURLName<\/key>\s*<string>com\.aani\.social<\/string>/);
  assert.match(infoPlist, /<key>CFBundleURLSchemes<\/key>\s*<array>\s*<string>anisocial<\/string>/);
  const bundleIds = Array.from(pbxproj.matchAll(/PRODUCT_BUNDLE_IDENTIFIER = ([^;]+);/g), match => match[1].trim());
  assert(bundleIds.length > 0, 'iOS bundle identifier must exist');
  assert(bundleIds.every(id => id === 'com.aani.social'));
});

test('iOS: إعدادا البناء يقرآن Info.plist ولا يوجد مفتاح اسم عرض بديل', () => {
  const plistFiles = Array.from(pbxproj.matchAll(/INFOPLIST_FILE = ([^;]+);/g), match => match[1].trim());
  assert.equal(plistFiles.length, 2);
  assert(plistFiles.every(file => file === 'App/Info.plist'));
  assert.doesNotMatch(pbxproj, /INFOPLIST_KEY_CFBundleDisplayName/);
});
