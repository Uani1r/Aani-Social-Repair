import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  NOTIFICATIONS_CACHE_TTL_MS,
  applyNotificationReadUpdate,
  clearNotificationsCache,
  createNotificationRealtimeBatcher,
  mergeNotificationInsert,
  readNotificationsCache,
  writeNotificationsCache,
} from './notificationsCache';

type Row = { id: string; created_at: string; is_read?: boolean; content?: string };

const row = (id: string, createdAt: string, isRead = false): Row => ({
  id,
  created_at: createdAt,
  is_read: isRead,
  content: id,
});

test('الكاش مفصول حسب المستخدم: كاش حساب لا يظهر لحساب آخر', () => {
  clearNotificationsCache();
  writeNotificationsCache('u1', { items: [row('a', '2026-01-01T00:00:00Z')], offset: 1, hasMore: true }, 1000);
  assert.equal(readNotificationsCache('u2', 1000), null, 'كاش حساب آخر ظهر');
  const own = readNotificationsCache<Row>('u1', 1000);
  assert.ok(own);
  assert.equal(own!.items.length, 1);
  assert.equal(own!.items[0].id, 'a');
  // مسح حساب واحد لا يمسّ غيره.
  writeNotificationsCache('u2', { items: [row('b', '2026-01-01T00:00:00Z')], offset: 1, hasMore: false }, 1000);
  clearNotificationsCache('u1');
  assert.equal(readNotificationsCache('u1', 1000), null);
  assert.ok(readNotificationsCache('u2', 1000));
  clearNotificationsCache();
});

test('الاستعادة الفورية: النسخة الحديثة تُقرأ fresh بلا انتظار ولا طلب', () => {
  clearNotificationsCache();
  writeNotificationsCache('u1', {
    items: [row('a', '2026-01-02T00:00:00Z'), row('b', '2026-01-01T00:00:00Z')],
    offset: 2,
    hasMore: true,
  }, 5000);
  const cached = readNotificationsCache<Row>('u1', 5000);
  assert.ok(cached);
  assert.equal(cached!.fresh, true);
  assert.equal(cached!.offset, 2);
  assert.equal(cached!.hasMore, true);
  assert.deepEqual(cached!.items.map(item => item.id), ['a', 'b']);
  clearNotificationsCache();
});

test('انتهاء الصلاحية: النسخة القديمة تُعاد للعرض مع fresh=false للتحديث الهادئ', () => {
  clearNotificationsCache();
  writeNotificationsCache('u1', { items: [row('a', '2026-01-01T00:00:00Z')], offset: 1, hasMore: false }, 1000);
  const atEdge = readNotificationsCache<Row>('u1', 1000 + NOTIFICATIONS_CACHE_TTL_MS - 1);
  assert.equal(atEdge!.fresh, true);
  const expired = readNotificationsCache<Row>('u1', 1000 + NOTIFICATIONS_CACHE_TTL_MS);
  assert.ok(expired);
  assert.equal(expired!.fresh, false, 'النسخة المنتهية يجب أن تُعيد fresh=false');
  assert.equal(expired!.items.length, 1, 'النسخة المنتهية تبقى للعرض الفوري ثم تُحدَّث');
  clearNotificationsCache();
});

test('INSERT يحفظ الترتيب ويمنع التكرار، وUPDATE يحفظ حالة القراءة والترتيب', () => {
  const initial = [row('old', '2026-01-01T00:00:00Z')];
  const inserted = mergeNotificationInsert(initial, row('new', '2026-01-03T00:00:00Z'));
  assert.deepEqual(inserted.map(item => item.id), ['new', 'old']);
  // نفس المعرّف لا يُضاف مرتين.
  const duplicate = mergeNotificationInsert(inserted, row('new', '2026-01-03T00:00:00Z'));
  assert.equal(duplicate, inserted);
  // تحديث حالة القراءة لا يغيّر الترتيب.
  const read = applyNotificationReadUpdate(inserted, 'new', true);
  assert.deepEqual(read.map(item => item.id), ['new', 'old']);
  assert.equal(read[0].is_read, true);
  assert.equal(read[1].is_read, false);
  // عنصر غير موجود: نفس المصفوفة بلا تغيير.
  assert.equal(applyNotificationReadUpdate(read, 'missing', true), read);
});

test('تجميع أحداث Realtime المتقاربة في تحديث واحد وإلغاء المؤقت عند المغادرة', async () => {
  let flushes = 0;
  const batcher = createNotificationRealtimeBatcher(() => { flushes += 1; }, 10);
  for (let i = 0; i < 5; i += 1) batcher.schedule();
  assert.equal(flushes, 0);
  assert.equal(batcher.hasPending(), true);
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(flushes, 1, 'خمسة أحداث متقاربة يجب أن تُنتج تحديثاً واحداً');
  assert.equal(batcher.hasPending(), false);

  // الإلغاء قبل الحلول يمنع أي تحديث بعد مغادرة الشاشة.
  const cancelable = createNotificationRealtimeBatcher(() => { flushes += 1; }, 10);
  cancelable.schedule();
  cancelable.cancel();
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(flushes, 1, 'تحديث وقع بعد الإلغاء');
  assert.equal(cancelable.hasPending(), false);
});

test('النافذة تستخدم الكاش والذاكرة فقط وتحمي الطلبات المتداخلة', () => {
  const source = readFileSync(new URL('../components/NotificationsModal.tsx', import.meta.url), 'utf8');
  // لا تخزين دائم للإشعارات.
  assert.doesNotMatch(source, /localStorage[^\n]*notification/i);
  assert.doesNotMatch(source, /sessionStorage[^\n]*notification/i);
  // الكاش مفصول حسب currentUserId.
  assert.match(source, /readNotificationsCache<NotificationEntry>\(currentUserId\)/);
  assert.match(source, /writeNotificationsCache<NotificationEntry>\(currentUserId/);
  // الحارس الحالي للطلبات المتداخلة وترقيم الصفحات باقٍ.
  assert.match(source, /if \(!active \|\| pageRequestInProgress \|\| \(!replace && offset !== 0 && !canLoadMore\)\) return;/);
  assert.match(source, /if \(pageRequestInProgress\) realtimeRefreshPending = true;/);
  // أحداث INSERT تمر عبر الدفعة المجمعة لا عبر طلب صفحة أولى لكل حدث.
  assert.match(source, /createNotificationRealtimeBatcher\(\(\) => \{/);
  assert.match(source, /realtimeBatcher\.schedule\(\);/);
  assert.match(source, /realtimeBatcher\.cancel\(\);/);
  assert.doesNotMatch(
    source,
    /shouldHandleRealtimeNotification\(insertedType\)\) return;\s*if \(pageRequestInProgress\) realtimeRefreshPending = true;\s*else void fetchPage\(0, false\);/,
    'كل حدث Realtime ما زال يطلب الصفحة الأولى مباشرة',
  );
});
