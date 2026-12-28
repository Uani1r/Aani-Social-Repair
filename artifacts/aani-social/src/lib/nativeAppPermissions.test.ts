import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

// أذونات التطبيق الأصلي: تُفحص الملفات التي تدخل البناء فعلاً (بيان Android
// وInfo.plist وWebChromeClient وإعداد Capacitor) لا سلوك الويب. الغرض منع
// انحدار صامت: إذن ناقص في الملف = ميزة لا تعمل على الجهاز رغم نجاح الويب.

const appDir = path.resolve(import.meta.dirname, '..', '..');

function readFile(relative: string): string {
  return readFileSync(path.join(appDir, relative), 'utf8');
}

const manifest = readFile('android/app/src/main/AndroidManifest.xml');
const infoPlist = readFile('ios/App/App/Info.plist');
const chromeClient = readFile(
  'android/app/src/main/java/com/aani/social/AaniWebChromeClient.java',
);
const capacitorConfig = readFile('capacitor.config.ts');

function usesPermission(name: string): boolean {
  return new RegExp(`<uses-permission\\s+android:name="android\\.permission\\.${name}"`).test(manifest);
}

function plistString(key: string): string | null {
  const match = infoPlist.match(new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`));
  return match ? match[1] : null;
}

test('بيان Android: أذونات الوسائط والموقع والإشعارات المطلوبة', () => {
  for (const permission of [
    'INTERNET',
    'ACCESS_NETWORK_STATE',
    'CAMERA',
    'RECORD_AUDIO',
    'MODIFY_AUDIO_SETTINGS',
    'ACCESS_COARSE_LOCATION',
    'ACCESS_FINE_LOCATION',
    'POST_NOTIFICATIONS',
  ]) {
    assert.equal(usesPermission(permission), true, `إذن ناقص في البيان: ${permission}`);
  }
});

test('بيان Android: لا أذونات تخزين قديمة ولا موقع في الخلفية', () => {
  for (const permission of [
    'READ_EXTERNAL_STORAGE',
    'WRITE_EXTERNAL_STORAGE',
    'READ_MEDIA_IMAGES',
    'READ_MEDIA_VIDEO',
    'READ_MEDIA_AUDIO',
    'MANAGE_EXTERNAL_STORAGE',
    'ACCESS_BACKGROUND_LOCATION',
  ]) {
    assert.equal(usesPermission(permission), false, `إذن غير مطلوب في البيان: ${permission}`);
  }
  // الكاميرا والميكروفون غير إلزاميين: لا يُمنع التثبيت على جهاز بلا كاميرا.
  // الكاميرا والميكروفون غير إلزاميين: لا يُمنع التثبيت على جهاز بلا كاميرا.
  // اسم الميزة في البيان هو `android.hardware.camera` بنقطة لا بنقطتين، وهو
  // ما يجعل الإذن CAMERA غير مشروط بميزة إلزامية (بدونه يستبعد Google Play
  // الأجهزة بلا كاميرا خلفية).
  assert.match(manifest, /android\.hardware\.camera"\s+android:required="false"/);
  assert.match(manifest, /android\.hardware\.microphone"\s+android:required="false"/);
});

test('Info.plist: أوصاف استخدام الكاميرا والميكروفون والصور والموقع', () => {
  for (const key of [
    'NSCameraUsageDescription',
    'NSMicrophoneUsageDescription',
    'NSPhotoLibraryUsageDescription',
    'NSLocationWhenInUseUsageDescription',
  ]) {
    const value = plistString(key);
    assert.ok(value !== null, `وصف الاستخدام غائب: ${key}`);
    const text = (value ?? '').trim();
    // نص عربي غير فارغ: بلا وصف ترفض iOS الطلب ويُغلق التطبيق عند أول استخدام.
    assert.ok(text.length >= 20, `وصف الاستخدام قصير جداً: ${key}`);
    assert.match(text, /[\u0600-\u06FF]/, `وصف الاستخدام ليس عربياً: ${key}`);
  }
});

test('Info.plist: لا موقع في الخلفية بلا ميزة تطلبه', () => {
  assert.equal(plistString('NSLocationAlwaysUsageDescription'), null);
  assert.equal(plistString('NSLocationAlwaysAndWhenInUseUsageDescription'), null);
  // الخلفية للمكالمات والإشعارات فقط: لا <string>location</string> في UIBackgroundModes.
  assert.equal(/<key>UIBackgroundModes<\/key>[\s\S]*?<string>location<\/string>/.test(infoPlist), false);
  assert.match(infoPlist, /<key>UIBackgroundModes<\/key>\s*<array>[\s\S]*?<string>voip<\/string>/);
});

test('WebChromeClient: يبقى وريث BridgeWebChromeClient فلا ينكسر منتقي الملفات', () => {
  assert.match(chromeClient, /extends\s+BridgeWebChromeClient/);
  // الكاميرا والميكروفون وحدهما مسموحان في onPermissionRequest.
  assert.match(chromeClient, /PermissionRequest\.RESOURCE_VIDEO_CAPTURE/);
  assert.match(chromeClient, /PermissionRequest\.RESOURCE_AUDIO_CAPTURE/);
  // أصل الـWebView الموثوق هو ما يقرأه الإعداد نفسه.
  assert.match(capacitorConfig, /androidScheme:\s*'https'/);
  assert.match(chromeClient, /TRUSTED_HOST\s*=\s*"localhost"/);
});

test('مكالمات أصلية: خدمات FCM والمكالمة وأذونات Android الحديثة', () => {
  for (const permission of ['USE_FULL_SCREEN_INTENT', 'FOREGROUND_SERVICE', 'FOREGROUND_SERVICE_PHONE_CALL']) {
    assert.equal(usesPermission(permission), true, `إذن ناقص في البيان: ${permission}`);
  }
  assert.match(manifest, /tools:node="remove"/, 'إزالة خدمة Capacitor FCM لمنع خدمتين متنافستين');
  assert.match(manifest, /AaniMessagingService[\s\S]*?com\.google\.firebase\.MESSAGING_EVENT/);
  assert.match(manifest, /AaniCallService[\s\S]*?android:foregroundServiceType="phoneCall"/);
});

test('تخزين الجلسة الأصلية آمن: Android Keystore وiOS Keychain', () => {
  const androidSupabase = readFile('android/app/src/main/java/com/aani/social/AaniSupabase.java');
  assert.match(androidSupabase, /AndroidKeyStore/);
  assert.match(androidSupabase, /AES\/GCM\/NoPadding/);
  assert.match(androidSupabase, /queuePendingAction/);
  const iosSupabase = readFile('ios/App/App/NativeSupabase.swift');
  assert.match(iosSupabase, /kSecClassGenericPassword/);
  assert.match(iosSupabase, /SecItemAdd/);
  assert.match(iosSupabase, /consumePersistedAction/);
});

test('أصلية: CallKit ينتظر تأكيد React، وAudio Focus يُحرَّر بالمستمع الصحيح', () => {
  const manager = readFile('ios/App/App/NativeCallManager.swift');
  assert.match(manager, /pendingAnswerActions/);
  assert.match(manager, /resolveAnswer\(callId/);
  assert.match(readFile('ios/App/App/NativeCallPlugin.swift'), /resolveCallAnswer/);
  const audio = readFile('android/app/src/main/java/com/aani/social/CallAudioPlugin.java');
  assert.match(audio, /legacyFocusListener/);
  assert.match(audio, /abandonAudioFocus\(legacyFocusListener\)/);
  assert.match(audio, /abandonAudioFocusRequest\(focusRequest\)/);
  assert.doesNotMatch(audio, /abandonAudioFocus\(null\)/);
});

test('iOS: PushKit وNotification Service Extension وإعداد APNs الصريح', () => {
  const entitlements = readFile('ios/App/App/App.entitlements');
  assert.match(entitlements, /aps-environment/);
  const extensionPlist = readFile('ios/App/NotificationService/Info.plist');
  assert.match(extensionPlist, /NSExtensionPointIdentifier[\s\S]*?com\.apple\.usernotifications\.service/);
  const apns = readFile('supabase/functions/_shared/apnsPush.ts');
  assert.match(apns, /APNS_ENVIRONMENT/);
  assert.match(apns, /apns_invalid_environment/);
  assert.match(apns, /AbortController/);
  const nse = readFile('ios/App/NotificationService/NotificationService.swift');
  assert.match(nse, /serviceExtensionTimeWillExpire/);
  assert.match(nse, /guard !self\.finished else \{ return \}/);
});
