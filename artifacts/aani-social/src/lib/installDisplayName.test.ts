import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

// اسم التطبيق الظاهر عند التثبيت (تحت الأيقونة) في إعدادات المنصتين
// وCapacitor. الاختبار يثبت الاسم الصحيح في الملفات التي تدخل البناء،
// ويثبت أن معرّفات الحزم ومخطط الروابط لم تتغير.

const appDir = path.resolve(import.meta.dirname, '..', '..');
const DISPLAY_NAME = 'آني | Ani';

function read(relative: string): string {
  return readFileSync(path.join(appDir, relative), 'utf8');
}

const capacitorConfig = read('capacitor.config.ts');
const stringsXml = read('android/app/src/main/res/values/strings.xml');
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

test('Capacitor: appName هو الاسم المطلوب والمعرّف كما هو', () => {
  assert.match(capacitorConfig, /appName:\s*'آني \| Ani'/);
  assert.match(capacitorConfig, /appId:\s*'com\.aani\.social'/);
});

test('Android: app_name وtitle_activity_main بالاسم المطلوب والمعرّفات كما هي', () => {
  assert.equal(androidString('app_name'), DISPLAY_NAME);
  assert.equal(androidString('title_activity_main'), DISPLAY_NAME);
  assert.equal(androidString('package_name'), 'com.aani.social');
  assert.equal(androidString('custom_url_scheme'), 'com.aani.social');
});

test('iOS: CFBundleDisplayName بالاسم المطلوب والمعرّفات ومخطط الروابط كما هي', () => {
  assert.equal(plistString('CFBundleDisplayName'), DISPLAY_NAME);
  assert.equal(plistString('CFBundleIdentifier'), '$(PRODUCT_BUNDLE_IDENTIFIER)');
  assert.match(infoPlist, /<key>CFBundleURLName<\/key>\s*<string>com\.aani\.social<\/string>/);
  assert.match(infoPlist, /<key>CFBundleURLSchemes<\/key>\s*<array>\s*<string>anisocial<\/string>/);
  const bundleIds = Array.from(pbxproj.matchAll(/PRODUCT_BUNDLE_IDENTIFIER = ([^;]+);/g), match => match[1].trim());
  assert(bundleIds.length > 0, 'iOS bundle identifier must exist');
  assert(bundleIds.every(id => id === 'com.aani.social'));
});
