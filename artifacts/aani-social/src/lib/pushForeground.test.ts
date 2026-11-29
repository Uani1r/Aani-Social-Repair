import assert from 'node:assert/strict';
import test from 'node:test';

import {
  FOREGROUND_TTL_MS,
  buildForegroundNotification,
  createForegroundNotifier,
  foregroundDedupeKey,
  foregroundUrl,
  shouldAttachForegroundOnStartup,
  shouldShowForeground,
  takeOnce,
  type ForegroundNotification,
} from './pushForeground';

/**
 * إشعار الرسالة والصفحة مفتوحة: يعرض من الصفحة نفسها بلا تكرار، ويحترم
 * الإذن وحالة الصفحة، ولا يدّعي العرض بلا نتيجة عرض فعلية.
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

function depsFor(input: {
  visible?: boolean;
  permission?: 'granted' | 'denied' | 'default' | 'unsupported';
  shown?: Array<ForegroundNotification>;
  shownResult?: boolean;
}) {
  return {
    now: () => 1_760_000_000_000,
    origin: () => ORIGIN,
    state: () => ({
      permission: input.permission ?? ('granted' as const),
      visibility: input.visible === false ? 'hidden' : 'visible',
    }),
    shown: input.shown ?? [],
    shownResult: input.shownResult ?? true,
  };
}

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

test('لا عرض بلا إذن ولا والصفحة مخفية', async () => {
  const shown: ForegroundNotification[] = [];
  const hidden = createForegroundNotifier({
    now: () => 1,
    origin: () => ORIGIN,
    state: () => ({ permission: 'granted', visibility: 'hidden' }),
    show: async notification => {
      shown.push(notification);
      return true;
    },
  });
  assert.equal(await hidden.handle(messagePayload()), 'skipped-hidden');

  const denied = createForegroundNotifier({
    now: () => 1,
    origin: () => ORIGIN,
    state: () => ({ permission: 'denied', visibility: 'visible' }),
    show: async notification => {
      shown.push(notification);
      return true;
    },
  });
  assert.equal(await denied.handle(messagePayload()), 'skipped-permission');
  assert.equal(shown.length, 0, 'لا عرض بلا إذن أو والصفحة مخفية');
});

test('الصفحة المفتوحة تعرض إشعار الرسالة مرة واحدة للحدث نفسه', async () => {
  const shown: ForegroundNotification[] = [];
  const notifier = createForegroundNotifier({
    now: () => 1_760_000_000_000,
    origin: () => ORIGIN,
    state: () => ({ permission: 'granted', visibility: 'visible' }),
    show: async notification => {
      shown.push(notification);
      return true;
    },
  });

  assert.equal(await notifier.handle(messagePayload()), 'shown');
  assert.equal(await notifier.handle(messagePayload()), 'skipped-duplicate');
  assert.equal(shown.length, 1, 'الحدث نفسه لا يُعرض مرتين');
  // حدث مختلف لمستخدم آخر في المحادثة نفسها يبقى إشعاراً مستقلاً.
  assert.equal(await notifier.handle(messagePayload({ id: 'notification-2' })), 'shown');
  assert.equal(shown.length, 2);
});

test('فشل العرض يُعلن فشلاً لا نجاحاً', async () => {
  const failing = createForegroundNotifier({
    now: () => 5,
    origin: () => ORIGIN,
    state: () => ({ permission: 'granted', visibility: 'visible' }),
    show: async () => false,
  });
  assert.equal(await failing.handle(messagePayload()), 'failed');

  const throwing = createForegroundNotifier({
    now: () => 5,
    origin: () => ORIGIN,
    state: () => ({ permission: 'granted', visibility: 'visible' }),
    show: async () => {
      throw new Error('show failed');
    },
  });
  assert.equal(await throwing.handle(messagePayload()), 'failed');
});

test('حارس التكرار: نافذة محدودة وسقف بصمات', () => {
  const seen = new Map<string, number>();
  assert.equal(takeOnce(seen, 'a', 0), true);
  assert.equal(takeOnce(seen, 'a', FOREGROUND_TTL_MS - 1), false);
  assert.equal(takeOnce(seen, 'a', FOREGROUND_TTL_MS + 1), true, 'بعد انتهاء النافذة يُقبل من جديد');

  const capped = new Map<string, number>();
  for (let index = 0; index < 25; index += 1) takeOnce(capped, `k${index}`, index);
  assert.equal(capped.size <= 20, true, 'الذاكرة مقيّدة');
});

test('حالة العرض: مرئية وإذن ممنوح فقط', () => {
  assert.equal(shouldShowForeground({ permission: 'granted', visibility: 'visible' }), true);
  assert.equal(shouldShowForeground({ permission: 'granted', visibility: 'hidden' }), false);
  assert.equal(shouldShowForeground({ permission: 'default', visibility: 'visible' }), false);
  assert.equal(shouldShowForeground({ permission: 'denied', visibility: 'visible' }), false);
  assert.equal(shouldShowForeground({ permission: 'unsupported', visibility: 'visible' }), false);
});


test('نجاح نداء العرض يُسمّى shown، ولا يدّعي وصولاً', async () => {
  const calls: ForegroundNotification[] = [];
  const notifier = createForegroundNotifier({
    now: () => 2,
    origin: () => ORIGIN,
    state: () => ({ permission: 'granted', visibility: 'visible' }),
    show: async notification => {
      calls.push(notification);
      return true;
    },
  });

  assert.equal(await notifier.handle(messagePayload()), 'shown');
  assert.equal(calls.length, 1, 'النداء نُفِّذ مرة واحدة');
  assert.deepEqual(
    Object.keys(calls[0]).sort(),
    ['body', 'tag', 'timestamp', 'title', 'url'],
    'النتيجة حمولة عرض فقط: لا حقل يقول إن النظام عرض الإشعار',
  );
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
  assert.equal(withAvatar.image, `${ORIGIN}/avatar.png`, 'صورة صاحب الحدث تُعرض عند توفرها');

  const withoutAvatar = buildForegroundNotification(messagePayload(), { origin: ORIGIN, now: 3 });
  assert.equal('image' in withoutAvatar, false, 'بلا صورة لا يُضاف حقل image فارغ');
});

test('معرّف الحدث الحقيقي هو الأساس: حدثان من النوع نفسه لا يُدمجان', async () => {
  const shown: ForegroundNotification[] = [];
  const notifier = createForegroundNotifier({
    now: () => 1,
    origin: () => ORIGIN,
    state: () => ({ permission: 'granted', visibility: 'visible' }),
    show: async notification => {
      shown.push(notification);
      return true;
    },
  });

  const first = { data: { type: 'like', notification_id: 'notification-1', reference_id: 'post-1' } };
  const second = { data: { type: 'like', notification_id: 'notification-2', reference_id: 'post-1' } };
  assert.equal(await notifier.handle(first), 'shown');
  assert.equal(await notifier.handle(second), 'shown', 'حدث آخر من النوع نفسه يُعرض');
  assert.equal(shown.length, 2);
  assert.notEqual(shown[0].tag, shown[1].tag, 'مفتاح كل حدث من معرّفه لا من نوعه');
});

