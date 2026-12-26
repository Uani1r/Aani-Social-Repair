/**
 * عقد الجسر الأصلي لخدمة الموقع على Android (فحص المصدر الذي يدخل البناء).
 *
 * يثبت أن:
 *  - الإضافة الأصلية @CapacitorPlugin(name="AaniLocationSettings") تُسجَّل في
 *    MainActivity قبل super.onCreate (متوافقة مع Capacitor 8).
 *  - تستخدم SettingsClient + LocationSettingsRequest + ResolvableApiException
 *    وتعرض نافذة النظام عبر ActivityResult، مع بديل صفحة إعدادات الموقع الرسمية.
 *  - تعيد قراءة الحالة الفعلية من LocationManager ولا تفعّل GPS بنفسها.
 *  - تبعية play-services-location معلنة في Gradle.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const SRC_ROOT = fileURLToPath(new URL('..', import.meta.url));
const APP_ROOT = join(SRC_ROOT, '..');
const MAIN = join(APP_ROOT, 'android', 'app', 'src', 'main');
const read = (path: string): string => readFileSync(join(MAIN, path), 'utf8');

const plugin = read(join('java', 'com', 'aani', 'social', 'AaniLocationSettingsPlugin.java'));
const mainActivity = read(join('java', 'com', 'aani', 'social', 'MainActivity.java'));
const appGradle = readFileSync(join(APP_ROOT, 'android', 'app', 'build.gradle'), 'utf8');
const variables = readFileSync(join(APP_ROOT, 'android', 'variables.gradle'), 'utf8');
const jsBridge = readFileSync(join(SRC_ROOT, 'lib', 'nearbyLocationAndroid.ts'), 'utf8');

test('الإضافة الأصلية مسجّلة في MainActivity قبل super.onCreate', () => {
  assert.match(plugin, /@CapacitorPlugin\(name\s*=\s*"AaniLocationSettings"\)/);
  assert.match(mainActivity, /registerPlugin\(AaniLocationSettingsPlugin\.class\)/);
  const registerIndex = mainActivity.indexOf('registerPlugin(AaniLocationSettingsPlugin.class)');
  const superIndex = mainActivity.indexOf('super.onCreate(');
  assert.ok(registerIndex > -1 && registerIndex < superIndex, 'التسجيل يجب أن يسبق إنشاء الجسر');
});

test('نافذة النظام عبر SettingsClient وResolvableApiException وبديل الإعدادات الرسمية', () => {
  assert.match(plugin, /LocationServices\.getSettingsClient/);
  assert.match(plugin, /LocationSettingsRequest\.Builder/);
  assert.match(plugin, /LocationRequest\.Builder/);
  assert.match(plugin, /ResolvableApiException/);
  assert.match(plugin, /getResolution\(\)/);
  assert.match(plugin, /StartIntentSenderForResult/);
  assert.match(plugin, /Settings\.ACTION_LOCATION_SOURCE_SETTINGS/);
  assert.match(plugin, /LocationManagerCompat\.isLocationEnabled/);
  // لا Toast أو واجهة HTML بديلة عن نافذة النظام.
  assert.doesNotMatch(plugin, /Toast/);
  // بعد عودة النافذة/الإعدادات تُقرأ الحالة الفعلية ولا يُفترض true.
  assert.match(plugin, /private void finishServiceRequest[\s\S]*?serviceState\(\)/);
});

test('صلاحية الجسر JS والتبعية الأصلية معلنة', () => {
  assert.match(jsBridge, /registerPlugin<AndroidLocationSettingsPlugin>\('AaniLocationSettings'\)/);
  assert.match(jsBridge, /Capacitor\.getPlatform\(\) === 'android'/);
  assert.match(appGradle, /com\.google\.android\.gms:play-services-location:\$playServicesLocationVersion/);
  assert.match(variables, /playServicesLocationVersion\s*=\s*'\d+\.\d+\.\d+'/);
});
