import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  ADMIN_BROADCAST_MAX_BYTES,
  ADMIN_BROADCAST_MAX_LENGTH,
  ADMIN_BROADCAST_TITLE,
  ADMIN_BROADCAST_TYPE,
  adminBroadcastByteCount,
  adminBroadcastCharacterCount,
  adminBroadcastDismissedKey,
  adminBroadcastFromRow,
  buildAdminBroadcastNotification,
  createAdminBroadcastSendGuard,
  dismissAdminBroadcast,
  isAdminBroadcastDismissed,
  parseAdminBroadcastRpcResult,
  readDismissedAdminBroadcastIds,
  validateAdminBroadcastMessage,
} from './adminBroadcast';

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
}

const readModuleFile = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8');

test('النص الفارغ والفارغ بمسافات مرفوض', () => {
  const empty = validateAdminBroadcastMessage('');
  assert.equal(empty.ok, false);
  const spaces = validateAdminBroadcastMessage('   \n  ');
  assert.equal(spaces.ok, false);
  const mixedWhitespace = validateAdminBroadcastMessage(' \t\n\r  ');
  assert.equal(mixedWhitespace.ok, false);
});

test('النص الصحيح يبقى كاملاً بلا قص', () => {
  const message = 'إشعار مهم\nسطر ثانٍ مع إيموجي ✅';
  const result = validateAdminBroadcastMessage(message);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.message, message);
  assert.equal(result.length, adminBroadcastCharacterCount(message));
  assert.equal(adminBroadcastCharacterCount('✅'), 1);
});

test('النص الطويل يُرفض فوق الحد', () => {
  const tooLong = validateAdminBroadcastMessage('ا'.repeat(ADMIN_BROADCAST_MAX_LENGTH + 1));
  assert.equal(tooLong.ok, false);
  assert.equal(tooLong.length, ADMIN_BROADCAST_MAX_LENGTH + 1);
  const atLimit = validateAdminBroadcastMessage('ا'.repeat(ADMIN_BROADCAST_MAX_LENGTH));
  assert.equal(atLimit.ok, true);

  // الحد الدقيق بالبايتات: 300 إيموجي = 1200 بايت مقبول، و301 = 1204 مرفوض.
  const exactEmoji = '😀'.repeat(300);
  assert.equal(adminBroadcastByteCount(exactEmoji), ADMIN_BROADCAST_MAX_BYTES);
  const emojiAtLimit = validateAdminBroadcastMessage(exactEmoji);
  assert.equal(emojiAtLimit.ok, true, '300 إيموجي = 1200 بايت مقبول بالكامل');
  if (emojiAtLimit.ok) assert.equal(emojiAtLimit.message, exactEmoji);
  const emojiOverBytes = validateAdminBroadcastMessage('😀'.repeat(301));
  assert.equal(emojiOverBytes.ok, false, '301 إيموجي = 1204 بايت مرفوض');
  assert.equal(adminBroadcastByteCount('ا'), 2);
  assert.equal(adminBroadcastByteCount('😀'), 4);
  const arabicEmoji = 'إشعار عربي\nسطر ثانٍ مع إيموجي 😀✅\n' + 'ا'.repeat(100);
  const accepted = validateAdminBroadcastMessage(arabicEmoji);
  assert.equal(accepted.ok, true);
  if (accepted.ok) assert.equal(accepted.message, arabicEmoji, 'لا قص للنص العربي متعدد الأسطر والإيموجي');
});

test('بناء الإشعار يحفظ النص كاملاً والنوع والبيانات الوصفية', () => {
  const message = 'نص كامل\nبعدة أسطر';
  const built = buildAdminBroadcastNotification({
    message,
    broadcastId: 'broadcast-1',
    createdBy: 'admin-1',
  });
  assert.equal(built.type, ADMIN_BROADCAST_TYPE);
  assert.equal(built.content, message);
  assert.equal(built.is_read, false);
  assert.equal(built.metadata.title, ADMIN_BROADCAST_TITLE);
  assert.equal(built.metadata.broadcast_id, 'broadcast-1');
  assert.equal(built.metadata.created_by, 'admin-1');
  assert.equal(built.metadata.source, 'admin_panel');
});

test('قراءة صف الإشعار: نقبل admin_broadcast فقط ونحفظ النص', () => {
  const parsed = adminBroadcastFromRow({
    id: 'n-1',
    type: ADMIN_BROADCAST_TYPE,
    content: 'نص الإعلان',
    created_at: '2026-12-24T12:00:00Z',
    metadata: { title: ADMIN_BROADCAST_TITLE, broadcast_id: 'b-1' },
  });
  assert.ok(parsed);
  assert.equal(parsed?.content, 'نص الإعلان');
  assert.equal(parsed?.broadcastId, 'b-1');
  assert.equal(parsed?.title, ADMIN_BROADCAST_TITLE);
  assert.equal(adminBroadcastFromRow({ id: 'n-2', type: 'like', content: 'x' }), null);
});

test('الإخفاء المؤقت لكل مستخدم وإشعار، والإعلان الجديد يظهر', () => {
  const storage = memoryStorage();
  dismissAdminBroadcast('user-a', 'n-1', storage);
  assert.equal(isAdminBroadcastDismissed('user-a', 'n-1', storage), true);
  assert.equal(isAdminBroadcastDismissed('user-b', 'n-1', storage), false, 'إخفاء مستخدم لا يؤثر على غيره');
  assert.equal(isAdminBroadcastDismissed('user-a', 'n-2', storage), false, 'الإشعار الجديد يظهر');
  assert.deepEqual(readDismissedAdminBroadcastIds('user-a', storage), ['n-1']);
  assert.equal(storage.getItem(adminBroadcastDismissedKey('user-a')) !== null, true);
  dismissAdminBroadcast('user-a', 'n-1', storage);
  assert.deepEqual(readDismissedAdminBroadcastIds('user-a', storage), ['n-1'], 'لا تكرار للمعرف');
});

test('منع الإرسال المكرر أثناء الانتظار', async () => {
  const guard = createAdminBroadcastSendGuard();
  let release: (() => void) | null = null;
  let calls = 0;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const first = guard.run(async () => {
    calls += 1;
    await gate;
    return 'done';
  });
  const second = await guard.run(async () => {
    calls += 1;
    return 'duplicate';
  });
  assert.equal(second.ran, false);
  if (release) release();
  const firstResult = await first;
  assert.equal(firstResult.ran, true);
  assert.equal(calls, 1);
  const after = await guard.run(async () => 'again');
  assert.equal(after.ran, true);
});

test('تحليل نتيجة RPC يقبل الشكل الصحيح ويرفض غير الصالح', () => {
  assert.deepEqual(parseAdminBroadcastRpcResult({ broadcast_id: 'b-1', recipients: 5 }), {
    broadcastId: 'b-1',
    recipients: 5,
  });
  assert.equal(parseAdminBroadcastRpcResult({ broadcast_id: 'b-1', recipients: '5' }), null);
  assert.equal(parseAdminBroadcastRpcResult(null), null);
});

test('الواجهة: الفقاعة المستقلة والمعاينة والإغلاق والربط', () => {
  const bubble = readModuleFile('./AdminBroadcastBubble.tsx');
  const banner = readModuleFile('./AdminBroadcastBanner.tsx');
  const section = readModuleFile('./AdminBroadcastSection.tsx');
  const css = readModuleFile('./admin-broadcast.css');
  const feed = readFileSync(new URL('../../pages/FeedPage.tsx', import.meta.url), 'utf8');
  const notifications = readFileSync(new URL('../../components/NotificationsModal.tsx', import.meta.url), 'utf8');
  const shell = readFileSync(new URL('../../components/shell/Shell.tsx', import.meta.url), 'utf8');
  const consoleShell = readFileSync(new URL('../../features/admin-panel/components/console/ConsoleShell.tsx', import.meta.url), 'utf8');
  const sections = readFileSync(new URL('../../features/admin-panel/console/sections.ts', import.meta.url), 'utf8');

  assert.ok(bubble.includes('aani-admin-broadcast-bubble'));
  assert.ok(bubble.includes('AaniBrandLogo'));
  assert.ok(bubble.includes('VerifiedBadge'));
  assert.ok(bubble.includes('{message}'));
  assert.ok(!bubble.includes('dangerouslySetInnerHTML'));
  assert.ok(css.includes('white-space: pre-wrap'));
  assert.ok(css.includes('overflow-wrap: break-word'));
  assert.ok(css.includes('word-break: break-word'));
  assert.ok(css.includes('height: auto'));
  assert.ok(css.includes('max-height: none'));
  assert.ok(!css.includes('line-clamp'));
  assert.ok(!css.includes('overflow: hidden'));

  assert.ok(banner.includes("filter: `user_id=eq.${userId}`"));
  assert.ok(banner.includes("eq('type', ADMIN_BROADCAST_TYPE)"));
  assert.ok(banner.includes('order(\'created_at\', { ascending: false })'));
  assert.ok(banner.includes('limit(1)'));
  assert.ok(banner.includes('removeChannel'));
  assert.ok(banner.includes('AdminBroadcastBubble'));

  assert.ok(section.includes('إرسال إشعار لجميع المستخدمين'));
  assert.ok(section.includes('معاينة'));
  assert.ok(section.includes('إرسال للجميع'));
  assert.ok(section.includes('إلغاء'));
  assert.ok(section.includes('AdminBroadcastBubble'));
  assert.ok(section.includes('aani_admin_broadcast_notification'));
  assert.ok(section.includes('createAdminBroadcastSendGuard'));

  assert.ok(feed.includes('<AdminBroadcastBanner userId={userId} />'));
  assert.ok(feed.indexOf('<AdminBroadcastBanner') < feed.indexOf('{loading && <FeedSkeleton'));
  assert.ok(notifications.includes('ADMIN_BROADCAST_TYPE'));
  assert.ok(notifications.includes('settings[getPreferenceCategory(item)] !== false'));
  assert.ok(!shell.includes('showRealtimeToast'));
  assert.ok(!shell.includes('showNotificationBanner'));
  assert.ok(-1 === shell.indexOf('NotificationBanner'));
  assert.ok(consoleShell.includes('AdminBroadcastSection'));
  assert.ok(sections.includes("id: 'broadcast'"));
  assert.ok(sections.includes("permission: 'admin.system.diagnostics'"));

  // ضغط إشعار الإدارة في الجرس: تعليم كمقروء ثم فتح الرئيسية قبل أي وجهة اجتماعية.
  const activateStart = notifications.indexOf('const activateNotification');
  const adminBranch = notifications.indexOf('if (item.type === ADMIN_BROADCAST_TYPE)', activateStart);
  const socialTarget = notifications.indexOf('getNotificationTarget(item', activateStart);
  const adminActivation = notifications.slice(activateStart, adminBranch);
  const adminBranchBody = notifications.slice(adminBranch, socialTarget);
  assert.ok(activateStart >= 0 && adminBranch > activateStart && socialTarget > adminBranch);
  assert.ok(adminActivation.includes('markNotificationRead(item)'));
  assert.ok(adminBranchBody.includes('releaseOverlayBackForNavigation()'));
  assert.ok(adminBranchBody.includes('onClose()'));
  assert.ok(adminBranchBody.includes("setLocation('/feed')"));
  assert.ok(adminBranchBody.includes('return;'));
});
