import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const read = (relative: string) => readFileSync(new URL(relative, import.meta.url), 'utf8');

test('بطاقة الإشعار الداخلية أُزيلت من App.tsx', () => {
  const app = read('../App.tsx');
  assert.ok(!app.includes('NotificationBanner'));
  assert.ok(!app.includes('notificationBanner'));
  assert.ok(!app.includes('resetNotificationBanners'));
  assert.ok(app.includes('createNativePushManager'));
  assert.ok(app.includes('attachForegroundNotificationsOnStartup'));
  assert.ok(app.includes('registerPushNotificationsForNative'));
});

test('بطاقة Realtime أُزيلت من Shell.tsx مع بقاء Realtime والعدادات', () => {
  const shell = read('../components/shell/Shell.tsx');
  assert.ok(!shell.includes('showNotificationBanner'));
  assert.ok(!shell.includes('showRealtimeToast'));
  assert.ok(!shell.includes("from '@/lib/notificationBanner'"));
  assert.ok(!shell.includes('notificationActionFor'));
  assert.ok(!shell.includes('openRealtimeNotification'));
  // اشتراك Realtime واستقبال INSERT/UPDATE باقيان.
  assert.ok(shell.includes("table: 'notifications'"));
  assert.ok(shell.includes("event: 'INSERT'"));
  assert.ok(shell.includes("event: 'UPDATE'"));
  assert.ok(shell.includes('refreshUnreadCount'));
  assert.ok(shell.includes('setUnreadCount'));
  assert.ok(shell.includes('playMessageChime'));
  assert.ok(shell.includes('seenNotificationIdsRef'));
});

test('ملفات البطاقة حُذفت ولا مراجع يتيمة إليها', () => {
  assert.equal(existsSync(new URL('../components/NotificationBanner.tsx', import.meta.url)), false);
  assert.equal(existsSync(new URL('./notificationBanner.ts', import.meta.url)), false);
  assert.equal(existsSync(new URL('./notificationBanner.test.ts', import.meta.url)), false);
  for (const file of ['../App.tsx', '../components/shell/Shell.tsx', '../main.tsx']) {
    assert.ok(!read(file).includes('notificationBanner'), `${file} ما زال يشير إلى notificationBanner`);
  }
});

test('قواعد aani-banner وkeyframes أُزيلت من index.css', () => {
  const css = read('../index.css');
  assert.ok(!css.includes('.aani-banner'));
  assert.ok(!css.includes('aani-banner-in'));
  assert.ok(!css.includes('aani-banner-stack'));
  // بقية CSS لم يُمسّ: شريط التنقل وSafe Area باقيان.
  assert.ok(css.includes('.mobile-nav'));
  assert.ok(css.includes('safe-area-inset-bottom'));
});

test('CI لا يشغّل notificationBanner.test.ts ويُبقي اختبارات الإشعارات الأخرى', () => {
  const ci = readFileSync(new URL('../../../../.github/workflows/ci.yml', import.meta.url), 'utf8');
  assert.ok(!ci.includes('notificationBanner.test.ts'));
  for (const name of [
    './src/lib/pushForeground.test.ts',
    './src/lib/notificationDedupe.test.ts',
    './src/lib/notificationCopy.test.ts',
    './src/lib/notificationTargets.test.ts',
  ]) {
    assert.ok(ci.includes(name), `${name} غائب من CI`);
  }
});

test('لا مسار عرض آخر للبطاقة الداخلية (لا استدعاء ولا تركيب)', () => {
  const files = [
    '../App.tsx',
    '../components/shell/Shell.tsx',
    '../components/shell/ShellOverlayControls.tsx',
    '../components/SettingsModal.tsx',
    '../pages/FeedPage.tsx',
  ];
  for (const file of files) {
    const source = read(file);
    assert.ok(!source.includes('showNotificationBanner'), file);
    assert.ok(!source.includes('<NotificationBanner'), file);
  }
});

test('الإشعارات الخارجية وService Worker محفوظان', () => {
  for (const file of [
    '../../public/firebase-messaging-sw.js',
    '../lib/pushForeground.ts',
    '../lib/pushNotifications.ts',
    '../lib/pushNative.ts',
    '../lib/capacitorPushBridge.ts',
  ]) {
    assert.ok(existsSync(new URL(file, import.meta.url)), `${file} مفقود`);
  }
});

test('توثيق الإشعارات يذكر إزالة البطاقة وبقاء Realtime وPush', () => {
  const doc = read('../../docs/NOTIFICATIONS_BRANDING_DEDUP_AR.md');
  assert.ok(doc.includes('أُزيلت بطاقة الإشعار الداخلية نهائياً'));
  assert.ok(doc.includes('Push الخارجي كما هو'));
  assert.ok(!doc.includes('البطاقة الداخلية وحدها'));
});
