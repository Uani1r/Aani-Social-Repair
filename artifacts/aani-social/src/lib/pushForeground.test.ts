import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  buildForegroundNotification,
  createForegroundNotifier,
  foregroundDedupeKey,
  foregroundUrl,
  shouldAttachForegroundOnStartup,
  shouldShowForeground,
  type ForegroundNotification,
} from './pushForeground';

/**
 * FCM والصفحة مفتوحة: البطاقة الداخلية وحدها.
 *
 * الاختبارات تثبت أن مسار `onMessage` لا يستدعي عرض إشعار نظام أبداً (لا
 * `registration.showNotification`)، وأن حالة الصفحة وحدها تُقرأ، وأن عقد الحمولة
 * (العنوان، النص، الوجهة، البصمة) لم يتغير.
 */

const ORIGIN = 'https://aani.example';

const messagePayload = (overrides: { id?: string; url?: string; body?: string } = {}) => ({
  data: {
    type: 'message',
    sid: 'sender-1',
    notification_id: overrides.id ?? 'notification-1',
    title: 'رسالة جديدة',
    body: overrides.body ?? 'لديك رسالة جديدة',
    url: overrides.url ?? '/messages/sender-1',
  },
});

const LIB_DIR = fileURLToPath(new URL('.', import.meta.url));
const readSource = (file: string): string => readFileSync(join(LIB_DIR, file), 'utf8');

test('إشعار الرسالة يُبنى من data برابط المحادثة الصحيح', () => {
  const notification = buildForegroundNotification(messagePayload(), { origin: ORIGIN, now: 10 });
  assert.equal(notification.title, 'رسالة جديدة');
  assert.equal(notification.body, 'لديك رسالة جديدة');
  assert.equal(notification.url, '/messages/sender-1');
  assert.equal(notification.tag, 'aani-notification-1');
  assert.equal(notification.timestamp, 10);
});

test('احتياطي payload.notification عندما تغيب حقول data', () => {
  const notification = buildForegroundNotification(
    { notification: { title: 'عنوان', body: 'نص' } },
    { origin: ORIGIN, now: 1 },
  );
  assert.equal(notification.title, 'عنوان');
  assert.equal(notification.body, 'نص');
  assert.equal(notification.url, '/feed');
});

test('حمولة ناقصة: العنوان اسم التطبيق والنص فعل عام لا يساوي العنوان', () => {
  const notification = buildForegroundNotification({ data: {} }, { origin: ORIGIN, now: 7 });
  assert.equal(notification.title, 'آني', 'بلا عنوان: اسم التطبيق');
  assert.equal(notification.body, 'نشاط جديد على حسابك', 'نص احتياطي لا يدّعي فعلاً');
  assert.notEqual(notification.body, notification.title, 'النص لا يساوي العنوان');
});

test('وجهة خارجية أو رابط غير صالح يعود إلى /feed', () => {
  assert.equal(foregroundUrl('/post/post-1?showComments=1', ORIGIN), '/post/post-1?showComments=1');
  assert.equal(foregroundUrl('https://evil.example/x', ORIGIN), '/feed');
  assert.equal(foregroundUrl('', ORIGIN), '/feed');
  assert.equal(foregroundUrl('http://[', ORIGIN), '/feed');
});

test('بصمة منع التكرار: معرّف الإشعار أولاً ثم النوع والمرجع', () => {
  assert.equal(foregroundDedupeKey(messagePayload()), 'aani-notification-1');
  assert.equal(
    foregroundDedupeKey({ data: { type: 'like', reference_id: 'post-9' } }),
    'aani-like:post-9',
  );
  assert.equal(foregroundDedupeKey({ data: {} }), 'aani-notification:general');
});

test('الصفحة الظاهرة: البطاقة الداخلية وحدها ولا استدعاء showNotification', async () => {
  let showCalls = 0;
  const notifier = createForegroundNotifier({
    state: () => ({ permission: 'granted', visibility: 'visible' }),
    // فخ: أي محاولة عرض إشعار نظام من هذا المسار تُفشل الاختبار.
    show: async () => {
      showCalls += 1;
      throw new Error('the foreground path must not display a system notification');
    },
  });

  assert.equal(await notifier.handle(messagePayload()), 'in-app', 'الصفحة الظاهرة: بطاقة داخلية');
  assert.equal(await notifier.handle(messagePayload()), 'in-app', 'الحدث نفسه: البطاقة نفسها');
  assert.equal(await notifier.handle(messagePayload({ id: 'notification-2' })), 'in-app');
  assert.equal(showCalls, 0, 'لا نداء عرض واحد من مسار foreground');
});

test('لا عرض بلا إذن ولا والصفحة مخفية', async () => {
  const shown: ForegroundNotification[] = [];
  const hidden = createForegroundNotifier({
    state: () => ({ permission: 'granted', visibility: 'hidden' }),
    show: async notification => {
      shown.push(notification);
      return true;
    },
  });
  assert.equal(await hidden.handle(messagePayload()), 'skipped-hidden', 'الصفحة مخفية: يتولاها عامل الخدمة');

  const denied = createForegroundNotifier({
    state: () => ({ permission: 'denied', visibility: 'visible' }),
    show: async notification => {
      shown.push(notification);
      return true;
    },
  });
  assert.equal(await denied.handle(messagePayload()), 'skipped-permission', 'لا إذن: لا عرض');
  assert.equal(shown.length, 0, 'لا عرض بلا إذن أو والصفحة مخفية');
});

test('مسار الصفحة الأمامية لا يستدعي showNotification في المصدر', () => {
  const source = readSource('pushNotifications.ts');
  assert(!source.includes('showNotification'), 'لا نداء showNotification في مسار الصفحة');
  assert(!source.includes('showForegroundNotification'), 'لا دالة عرض في الصفحة');
  assert(!source.includes('serviceWorker.ready'), 'لا انتظار لعامل خدمة من أجل العرض');
  // الربط يمرّر الحالة وحدها إلى متخذ القرار.
  assert(source.includes('createForegroundNotifier({'), 'الربط يستخدم متخذ القرار نفسه');
  assert(source.includes('state: overrides.state ?? readForegroundState'), 'الحالة وحدها تُقرأ');

  const module = readSource('pushForeground.ts');
  assert(!module.includes('showNotification'), 'وحدة القرار لا تعرض إشعارات');
  assert(
    module.includes("export type ForegroundOutcome = 'in-app' | 'skipped-hidden' | 'skipped-permission'"),
    'النتائج الثلاث صريحة: بطاقة داخلية أو تخطي',
  );
  assert(module.includes("return 'in-app'"), 'الصفحة الظاهرة: البطاقة الداخلية');
});

test('حالة العرض: مرئية وإذن ممنوح فقط', () => {
  assert.equal(shouldShowForeground({ permission: 'granted', visibility: 'visible' }), true);
  assert.equal(shouldShowForeground({ permission: 'granted', visibility: 'hidden' }), false);
  assert.equal(shouldShowForeground({ permission: 'default', visibility: 'visible' }), false);
  assert.equal(shouldShowForeground({ permission: 'denied', visibility: 'visible' }), false);
  assert.equal(shouldShowForeground({ permission: 'unsupported', visibility: 'visible' }), false);
});

test('إعادة الربط عند فتح التطبيق: كل شرط مطلوب، ولا طلب إذن ولا تسجيل جديد', () => {
  const base = {
    configured: true,
    permission: 'granted' as const,
    hasServiceWorkerRegistration: true,
    alreadyAttached: false,
  };

  assert.equal(shouldAttachForegroundOnStartup(base), true, 'الإذن ممنوح وعامل الخدمة مسجَّل مسبقاً');
  assert.equal(
    shouldAttachForegroundOnStartup({ ...base, permission: 'default' }),
    false,
    'لا يُطلب إذن عند بدء التطبيق',
  );
  assert.equal(shouldAttachForegroundOnStartup({ ...base, permission: 'denied' }), false);
  assert.equal(shouldAttachForegroundOnStartup({ ...base, permission: 'unsupported' }), false);
  assert.equal(
    shouldAttachForegroundOnStartup({ ...base, hasServiceWorkerRegistration: false }),
    false,
    'لا يُسجَّل عامل خدمة جديد عند البدء',
  );
  assert.equal(
    shouldAttachForegroundOnStartup({ ...base, alreadyAttached: true }),
    false,
    'لا ربط ثانٍ في الصفحة نفسها',
  );
  assert.equal(shouldAttachForegroundOnStartup({ ...base, configured: false }), false);
});

test('صورة صاحب الحدث تُضاف عند توفرها فقط، ولا تحل مكان هوية التطبيق', () => {
  const withAvatar = buildForegroundNotification(
    { data: { ...messagePayload().data, actor_avatar: `${ORIGIN}/avatar.png` } },
    { origin: ORIGIN, now: 3 },
  );
  assert.equal(withAvatar.image, `${ORIGIN}/avatar.png`, 'صورة صاحب الحدث تُوصف عند توفرها');

  const withoutAvatar = buildForegroundNotification(messagePayload(), { origin: ORIGIN, now: 3 });
  assert.equal('image' in withoutAvatar, false, 'بلا صورة لا يُضاف حقل image فارغ');
});

test('معرّف الحدث الحقيقي هو الأساس: حدثان من النوع نفسه لا يُدمجان', () => {
  const first = { data: { type: 'like', notification_id: 'notification-1', reference_id: 'post-1' } };
  const second = { data: { type: 'like', notification_id: 'notification-2', reference_id: 'post-1' } };
  assert.notEqual(foregroundDedupeKey(first), foregroundDedupeKey(second), 'مفتاح كل حدث من معرّفه لا من نوعه');
});
