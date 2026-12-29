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

// يستخرج جسم دالة بطريقة عدّ الأقواس (بعد تجاهل التعليقات والنصوص) لفحص
// فرع محدد فعلاً لا مجرد وجود كلمة في الملف.
function methodBody(source: string, marker: string): string {
  const start = source.indexOf(marker);
  assert.ok(start >= 0, `الدالة غير موجودة: ${marker}`);
  const brace = source.indexOf('{', start);
  assert.ok(brace >= 0, `لا جسم للدالة: ${marker}`);
  let depth = 0;
  let seen = false;
  let inString = false;
  let inLineComment = false;
  let inBlockComment = false;
  for (let index = brace; index < source.length; index++) {
    const char = source[index];
    const next = source[index + 1];
    if (inLineComment) {
      if (char === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (char === '*' && next === '/') {
        inBlockComment = false;
        index++;
      }
      continue;
    }
    if (inString) {
      if (char === '\\') {
        index++;
        continue;
      }
      if (char === '"') inString = false;
      continue;
    }
    if (char === '/' && next === '/') {
      inLineComment = true;
      index++;
      continue;
    }
    if (char === '/' && next === '*') {
      inBlockComment = true;
      index++;
      continue;
    }
    if (char === '"') {
      inString = true;
      continue;
    }
    if (char === '{') {
      depth++;
      seen = true;
      continue;
    }
    if (char === '}') {
      depth--;
      if (seen && depth === 0) return source.slice(brace, index + 1);
    }
  }
  throw new Error(`جسم الدالة غير مكتمل: ${marker}`);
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
  const iosAuth = readFile('ios/App/App/NativeAuthSession.swift');
  assert.match(iosAuth, /kSecClassGenericPassword/);
  assert.match(iosAuth, /SecItemAdd/);
  assert.match(iosAuth, /consumePersistedAction/);
  assert.match(iosSupabase, /NativeAuthSessionStore/);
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

test('iOS: جلسة صالحة ثم تسجيل خروج بقيمة null يمسح الرمز والإجراءات والطابور', () => {
  const iosAuth = readFile('ios/App/App/NativeAuthSession.swift');
  const setAuth = methodBody(iosAuth, 'func setAuthSession(');
  // لا يوجد غلاف `if let token = accessToken` يُسقط nil بلا فعل.
  assert.match(setAuth, /let trimmed = \(accessToken \?\? ""\)\.trimmingCharacters/);
  assert.doesNotMatch(setAuth, /if let token = accessToken\s*\{/);
  assert.match(setAuth, /if trimmed\.isEmpty \{\s*clearSession\(\)/);
  const clearSession = methodBody(iosAuth, 'func clearSession()');
  assert.match(clearSession, /deleteToken\(\)/);
  assert.match(clearSession, /removeObject\(forKey: Self\.activeKey\)/);
  assert.match(clearSession, /removeObject\(forKey: Self\.subjectKey\)/);
  assert.match(clearSession, /clearPendingActions\(\)/);
});

test('iOS: تسجيل خروج بنص فارغ أو مسافات يسلك فرع trimmed.isEmpty نفسه', () => {
  const iosAuth = readFile('ios/App/App/NativeAuthSession.swift');
  const setAuth = methodBody(iosAuth, 'func setAuthSession(');
  assert.match(setAuth, /trimmingCharacters\(in: \.whitespacesAndNewlines\)/);
  assert.match(setAuth, /if trimmed\.isEmpty \{\s*clearSession\(\)/);
  // لا يوجد مسار يكتب رمزاً فارغاً في Keychain.
  assert.match(setAuth, /\} else \{\s*let subject = Self\.tokenSubject\(trimmed\)/);
});

test('iOS: الانتقال من حساب A إلى حساب B يمسح رمز A وإجراءاته قبل حفظ B', () => {
  const iosAuth = readFile('ios/App/App/NativeAuthSession.swift');
  const plugin = readFile('ios/App/App/NativeCallPlugin.swift');
  const setAuth = methodBody(iosAuth, 'func setAuthSession(');
  assert.match(setAuth, /let subject = Self\.tokenSubject\(trimmed\)/);
  assert.match(setAuth, /let hadSession = rawToken\(\) != nil \|\| !previous\.isEmpty \|\| defaults\.bool\(forKey: Self\.activeKey\)/);
  assert.match(
    setAuth,
    /if hadSession && subject != previous \{[\s\S]*?clearPendingActions\(\)/,
  );
  const switchIndex = setAuth.indexOf('if hadSession && subject != previous');
  const writeIndex = setAuth.indexOf('if writeToken(trimmed)');
  assert.ok(switchIndex >= 0 && writeIndex > switchIndex, 'يجب مسح إجراءات الحساب السابق قبل حفظ الجلسة الجديدة');
  const writeToken = methodBody(iosAuth, 'private func writeToken(');
  assert.ok(writeToken.indexOf('deleteToken()') < writeToken.indexOf('keychain.addItem('), 'حذف رمز A قبل إضافة رمز B');
  assert.match(writeToken, /guard deleteToken\(\) else/);
  assert.match(writeToken, /addStatus == errSecSuccess/);
  const subject = methodBody(iosAuth, 'static func tokenSubject(');
  assert.match(subject, /json\["sub"\]/);
  assert.match(plugin, /static func clearPendingAction\(\)/);
});

test('iOS: فشل حفظ الرمز لا يُبقي رمزاً قديماً كجلسة صالحة', () => {
  const iosAuth = readFile('ios/App/App/NativeAuthSession.swift');
  const setAuth = methodBody(iosAuth, 'func setAuthSession(');
  assert.match(setAuth, /if writeToken\(trimmed\) \{/);
  assert.match(
    setAuth,
    /\} else \{[\s\S]*?removeObject\(forKey: Self\.activeKey\)[\s\S]*?removeObject\(forKey: Self\.subjectKey\)/,
  );
  const accessToken = methodBody(iosAuth, 'var accessToken: String?');
  assert.match(accessToken, /guard defaults\.bool\(forKey: Self\.activeKey\)/);
});

test('iOS: فحص نتيجة SecItemDelete وعدم اعتماد رمز Keychain بعد فشل الحذف', () => {
  const iosAuth = readFile('ios/App/App/NativeAuthSession.swift');
  const deleteToken = methodBody(iosAuth, 'private func deleteToken(');
  assert.match(deleteToken, /let status = keychain\.deleteItem\(\)/);
  assert.match(deleteToken, /status == errSecSuccess \|\| status == errSecItemNotFound/);
  assert.match(deleteToken, /if !deleted \{[\s\S]*?removeObject\(forKey: Self\.activeKey\)/);
  const writeToken = methodBody(iosAuth, 'private func writeToken(');
  assert.match(writeToken, /let addStatus = keychain\.addItem\(data\)/);
  assert.match(writeToken, /guard addStatus == errSecSuccess else/);
  assert.match(writeToken, /let cleanupStatus = keychain\.deleteItem\(\)/);
});

test('iOS: إجراء مكالمة معلّق لحساب سابق لا يبقى بعد تسجيل الخروج أو تبديل الحساب', () => {
  const iosAuth = readFile('ios/App/App/NativeAuthSession.swift');
  const plugin = readFile('ios/App/App/NativeCallPlugin.swift');
  const queue = methodBody(iosAuth, 'func queuePendingAction(');
  assert.match(queue, /defaults\.set\(data, forKey: Self\.pendingActionKey\)/);
  const consume = methodBody(iosAuth, 'func consumePersistedAction(');
  assert.ok(consume.indexOf('defaults.removeObject(forKey: Self.pendingActionKey)') >= 0, 'قراءة الإجراء تمسحه فلا يتكرر');
  const clearPending = methodBody(iosAuth, 'private func clearPendingActions(');
  assert.match(clearPending, /removeObject\(forKey: Self\.pendingActionKey\)/);
  assert.match(clearPending, /removeObject\(forKey: Self\.queueKey\)/);
  assert.match(clearPending, /onClearPendingAction\(\)/);
  const clearSession = methodBody(iosAuth, 'func clearSession()');
  assert.match(clearSession, /clearPendingActions\(\)/);
  const setAuth = methodBody(iosAuth, 'func setAuthSession(');
  assert.match(setAuth, /if hadSession && subject != previous \{[\s\S]*?clearPendingActions\(\)/);
  const clearPluginAction = methodBody(plugin, 'static func clearPendingAction(');
  assert.match(clearPluginAction, /pendingAction = nil/);
  assert.match(clearPluginAction, /lock\.unlock\(\)/);
});

test('iOS: تسجيل الخروج لا يمسح إعدادات Supabase العامة (العنوان والمفتاح العام)', () => {
  const iosAuth = readFile('ios/App/App/NativeAuthSession.swift');
  const clearSession = methodBody(iosAuth, 'func clearSession()');
  assert.doesNotMatch(clearSession, /removeObject\(forKey:\s*(Self\.)?(urlKey|keyKey)\)/);
  assert.doesNotMatch(iosAuth, /removeObject\(forKey:\s*"aani_native_supabase_url"\)/);
  assert.doesNotMatch(iosAuth, /removeObject\(forKey:\s*"aani_native_supabase_key"\)/);
  const setAuth = methodBody(iosAuth, 'func setAuthSession(');
  assert.match(setAuth, /defaults\.set\(url, forKey: Self\.urlKey\)/);
  assert.match(setAuth, /defaults\.set\(key, forKey: Self\.keyKey\)/);
});

test('جسر الجلسة: null من JavaScript يصل إلى iOS كتسجيل خروج صريح لا كعمل صامت', () => {
  const bridge = readFile('src/lib/nativeCallBridge.ts');
  assert.match(bridge, /accessToken\?: string \| null/);
  assert.match(bridge, /await NativeCall\.setAuthSession\(\{ accessToken, supabaseUrl, supabaseKey \}\)/);
  const callManager = readFile('src/components/CallManager.tsx');
  assert.match(callManager, /data\.session\?\.access_token \?\? null/);
  assert.match(callManager, /session\?\.access_token \?\? null/);
  const plugin = readFile('ios/App/App/NativeCallPlugin.swift');
  const pluginSetAuth = methodBody(plugin, '@objc func setAuthSession(');
  assert.match(pluginSetAuth, /accessToken: call\.getString\("accessToken"\) \?\? ""/);
  const iosSupabase = readFile('ios/App/App/NativeSupabase.swift');
  const iosAuth = readFile('ios/App/App/NativeAuthSession.swift');
  assert.match(iosSupabase, /static func setAuthSession\(accessToken: String\?/);
  assert.match(iosSupabase, /session\.setAuthSession\(/);
  const setAuth = methodBody(iosAuth, 'func setAuthSession(');
  assert.match(setAuth, /\(accessToken \?\? ""\)/);
});

test('Android: null في accessToken يسلك مسار تسجيل الخروج ويمسح الإجراءات المعلقة', () => {
  const androidSupabase = readFile('android/app/src/main/java/com/aani/social/AaniSupabase.java');
  const setAuth = methodBody(androidSupabase, 'static void setAuthSession(');
  assert.match(setAuth, /accessToken == null \? "" : accessToken\.trim\(\)/);
  const logoutStart = setAuth.indexOf('if (trimmed.isEmpty()) {');
  const logoutEnd = setAuth.indexOf('} else {', logoutStart);
  assert.ok(logoutStart >= 0 && logoutEnd > logoutStart, 'فرع تسجيل الخروج موجود');
  const logoutBranch = setAuth.slice(logoutStart, logoutEnd);
  for (const key of ['KEY_TOKEN_CIPHER', 'KEY_TOKEN_LEGACY', 'KEY_TOKEN_SUB', 'KEY_PENDING_ACTION', 'KEY_QUEUE']) {
    assert.match(logoutBranch, new RegExp(`editor\\.remove\\(${key}\\)`));
  }
  assert.match(logoutBranch, /AaniCallState\.clearPendingAction\(\)/);
  assert.doesNotMatch(logoutBranch, /KEY_URL|KEY_PUBLIC/, 'إعدادات Supabase العامة لا تُمسح عند تسجيل الخروج');
  assert.match(
    setAuth,
    /if \(hadSession && !subject\.equals\(previousSubject\)\) \{[\s\S]*?editor\.remove\(KEY_PENDING_ACTION\)[\s\S]*?editor\.remove\(KEY_QUEUE\)[\s\S]*?AaniCallState\.clearPendingAction\(\)/,
  );
  const callState = readFile('android/app/src/main/java/com/aani/social/AaniCallState.java');
  const clearPending = methodBody(callState, 'static void clearPendingAction(');
  for (const field of ['pendingAction', 'pendingCallId', 'pendingCallerId', 'pendingUrl']) {
    assert.match(clearPending, new RegExp(`${field} = null`));
  }
});

test('Android: تحقق JWT صارم وsubject مطابق قبل إعادة accessToken', () => {
  const androidSupabase = readFile('android/app/src/main/java/com/aani/social/AaniSupabase.java');
  const subject = methodBody(androidSupabase, 'static String tokenSubject(');
  assert.match(subject, /split\("\\\\\.", -1\)/);
  assert.match(subject, /parts\.length != 3/);
  assert.match(subject, /parts\[0\]\.isEmpty\(\) \|\| parts\[1\]\.isEmpty\(\) \|\| parts\[2\]\.isEmpty\(\)/);
  assert.match(subject, /decodeJwtSegment\(parts\[0\]\) == null/);
  assert.match(subject, /decodeJwtSegment\(parts\[1\]\)/);
  assert.match(subject, /sub instanceof String/);
  const valid = methodBody(androidSupabase, 'static String tokenForSubject(');
  assert.match(valid, /expected\.isEmpty\(\) \|\| !subject\.equals\(expected\)/);
  const access = methodBody(androidSupabase, 'private static String accessToken(');
  assert.match(access, /tokenForSubject\(token, expected\)/);
  assert.match(access, /remove\(KEY_TOKEN_SUB\)/);
  const setAuth = methodBody(androidSupabase, 'static void setAuthSession(');
  assert.match(setAuth, /if \(subject\.isEmpty\(\)\) \{[\s\S]*?editor\.remove\(KEY_TOKEN_SUB\)/);
  assert.match(androidSupabase, /AES\/GCM\/NoPadding/);
  const tokenTest = readFile('android/app/src/test/java/com/aani/social/AaniSupabaseTokenTest.java');
  assert.match(tokenTest, /rejectsTwoPartJwtEvenWithValidSub/);
  assert.match(tokenTest, /rejectsFourPartJwt/);
  assert.match(tokenTest, /rejectsEmptySegments/);
  assert.match(tokenTest, /rejectsInvalidHeader/);
  assert.match(tokenTest, /rejectsInvalidPayload/);
  assert.match(tokenTest, /accountSwitchDoesNotReturnPreviousAccountToken/);
});

test('Android: BroadcastReceiver ينفّذ الشبكة على خيط خلفي وينهي goAsync في finally', () => {
  const receiver = readFile('android/app/src/main/java/com/aani/social/AaniCallActionReceiver.java');
  const receive = methodBody(receiver, 'public void onReceive(');
  assert.match(receive, /final PendingResult pending = goAsync\(\)/);
  assert.match(receive, /AaniCallState\.runBackground\(/);
  assert.match(receive, /try \{[\s\S]*?finally \{[\s\S]*?pending\.finish\(\)/);
  assert.match(receive, /AaniSupabase\.declineCall\(app, callId, callerId\)/);
  assert.match(receive, /AaniSupabase\.endCall\(app, callId, callerId, "ended"\)/);
  // القبول يفتح التطبيق بلا طلب شبكي على الخيط الرئيسي ولا يكرر الحفظ.
  const acceptStart = receive.indexOf('ACTION_CALL_ACCEPT.equals(action)');
  const acceptEnd = receive.indexOf('if (!AaniCallNotifications.ACTION_CALL_DECLINE', acceptStart);
  const acceptBranch = receive.slice(acceptStart, acceptEnd);
  assert.match(acceptBranch, /context\.startActivity\(launch\)/);
  assert.doesNotMatch(acceptBranch, /AaniSupabase\.(declineCall|endCall)|queuePendingAction|setPendingAction/);
});

test('أصلية: مسار تسليم واحد للإجراء (consume يمسح الذاكرة والملفات معاً)', () => {
  const androidPlugin = readFile('android/app/src/main/java/com/aani/social/NativeCallPlugin.java');
  const androidConsume = methodBody(androidPlugin, 'public void consumePendingAction(');
  assert.match(androidConsume, /synchronized \(AaniCallState\.LOCK\)/);
  assert.match(androidConsume, /AaniCallState\.consumePendingAction\(\)/);
  assert.match(androidConsume, /AaniSupabase\.consumePersistedAction\(getContext\(\)\)/);
  const androidDispatch = methodBody(androidPlugin, 'static void dispatchPendingAction(');
  assert.doesNotMatch(androidDispatch, /consumePendingAction\(\)/);
  assert.match(androidDispatch, /plugin\.notifyListeners\("callAction", object\)/);

  const iosPlugin = readFile('ios/App/App/NativeCallPlugin.swift');
  const iosConsumeBody = methodBody(iosPlugin, '@objc func consumePendingAction(');
  assert.match(iosConsumeBody, /NativeCallPlugin\.pendingAction = nil/);
  assert.match(iosConsumeBody, /NativeSupabase\.consumePersistedAction\(\)/);
  const iosDeliver = methodBody(iosPlugin, 'static func deliverAction(');
  assert.match(iosDeliver, /NativeSupabase\.queuePendingAction\(action: actionName, callId: callId, callerId: callerId\)/);
  assert.match(iosDeliver, /plugin\.notifyListeners\("callAction", data: \["pending": true\]\)/);
  assert.doesNotMatch(iosDeliver, /pendingAction = nil/);
  assert.ok(
    iosDeliver.indexOf('queuePendingAction') < iosDeliver.indexOf('lock.unlock()'),
    'حفظ الإجراء وذاكرته تحت القفل نفسه فلا يستهلك consume نسخة قديمة ثم تبقى الثانية',
  );

  const callManager = readFile('src/components/CallManager.tsx');
  assert.match(callManager, /addNativeCallListener\('callAction', \(\) => \{\s*\/\/[^\n]*\n\s*consume\(\);\s*\}\)/);
  assert.match(callManager, /handledNativeActionsRef/);
  // لا إدراج إشعار مكالمة عاماً من العميل بعد trigger الخادم.
  assert.doesNotMatch(callManager, /\.from\('notifications'\)\.insert\(notificationPayload\)/);
  assert.doesNotMatch(callManager, /type: 'call',\s*content: mode === 'video'/);
});

test('iOS: CallKit لا يُخفي واجهة React إلا بعد نجاح reportNewIncomingCall', () => {
  const manager = readFile('ios/App/App/NativeCallManager.swift');
  const receive = methodBody(manager, 'didReceiveIncomingPushWith payload:');
  const reportIndex = receive.indexOf('reportNewIncomingCall');
  const presentedIndex = receive.indexOf('NativeCallPlugin.deliverIncomingPresented');
  assert.ok(reportIndex >= 0 && presentedIndex > reportIndex, 'incomingCallPresented بعد reportNewIncomingCall');
  const callbackStart = receive.indexOf('reportNewIncomingCall');
  const callback = receive.slice(callbackStart);
  const failureIndex = callback.indexOf('cleanup(uuid: uuid)');
  const successPresented = callback.indexOf('NativeCallPlugin.deliverIncomingPresented');
  assert.ok(failureIndex >= 0 && successPresented > failureIndex, 'الفشل ينظف الحالة قبل مسار النجاح');
  assert.match(callback, /if error != nil \{[\s\S]*?self\.cleanup\(uuid: uuid\)[\s\S]*?return[\s\S]*?\}[\s\S]*?deliverIncomingPresented/);
  assert.match(receive, /completeOnce/);
  assert.match(receive, /guard !completionCalled else \{ return \}/);
  // الرفض/الإنهاء من CallKit لا يعيد إرسال الإجراء عند نجاح RPC الأصلي.
  const endAction = methodBody(manager, 'perform action: CXEndCallAction');
  assert.doesNotMatch(endAction, /NativeCallPlugin\.deliverAction/);
  const expiry = methodBody(manager, 'private func scheduleExpiry(');
  assert.doesNotMatch(expiry, /NativeCallPlugin\.deliverAction/);
});

test('iOS: entitlements منفصلة لـDebug (development) وRelease (production)', () => {
  const debugEntitlements = readFile('ios/App/App/App.entitlements');
  assert.match(debugEntitlements, /<key>aps-environment<\/key>\s*<string>development<\/string>/);
  const releaseEntitlements = readFile('ios/App/App/App.Release.entitlements');
  assert.match(releaseEntitlements, /<key>aps-environment<\/key>\s*<string>production<\/string>/);
  const project = readFile('ios/App/App.xcodeproj/project.pbxproj');
  const debugConfig = methodBody(project, '504EC3171FED79650016851F /* Debug */ =');
  assert.match(debugConfig, /CODE_SIGN_ENTITLEMENTS = App\/App\.entitlements;/);
  const releaseConfig = methodBody(project, '504EC3181FED79650016851F /* Release */ =');
  assert.match(releaseConfig, /CODE_SIGN_ENTITLEMENTS = App\/App\.Release\.entitlements;/);
});
