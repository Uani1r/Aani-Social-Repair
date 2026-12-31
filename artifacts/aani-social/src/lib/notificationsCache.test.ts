import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  NOTIFICATIONS_CACHE_TTL_MS,
  applyNotificationReadUpdate,
  clearNotificationsCache,
  createNotificationRealtimeBatcher,
  getNotificationsReadGeneration,
  invalidateNotificationsCache,
  markNotificationsCacheRead,
  markNotificationsReadCopy,
  mergeNotificationInsert,
  readNotificationsCache,
  releaseNotificationsCacheReadLock,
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

test('إبطال الصلاحية يحتفظ بالعناصر وoffset وhasMore ويجعل fresh=false بلا مس كاش حساب آخر', () => {
  clearNotificationsCache();
  writeNotificationsCache('u1', { items: [row('a', '2026-01-02T00:00:00Z'), row('b', '2026-01-01T00:00:00Z')], offset: 2, hasMore: true }, 1000);
  writeNotificationsCache('u2', { items: [row('x', '2026-01-01T00:00:00Z')], offset: 1, hasMore: false }, 1000);
  assert.equal(readNotificationsCache('u1', 1000)!.fresh, true);
  invalidateNotificationsCache('u1');
  const stale = readNotificationsCache<Row>('u1', 1000)!;
  assert.ok(stale, 'الكاش لا يُحذف عند الإبطال');
  assert.equal(stale.fresh, false, 'الإبطال يجعل fresh=false في القراءة التالية');
  assert.deepEqual(stale.items.map(item => item.id), ['a', 'b'], 'العناصر تبقى كما هي');
  assert.equal(stale.offset, 2, 'offset لا يتغير');
  assert.equal(stale.hasMore, true, 'hasMore لا يتغير');
  assert.equal(readNotificationsCache('u2', 1000)!.fresh, true, 'كاش حساب آخر لا يتأثر');
  // جلب ناجح جديد يعيد النسخة حديثة.
  writeNotificationsCache('u1', { items: stale.items, offset: 2, hasMore: true }, 2000);
  assert.equal(readNotificationsCache('u1', 2000)!.fresh, true);
  clearNotificationsCache();
});

test('نسخة القراءة التلقائية: العرض يبقى is_read=false والكاش يصبح true والترقيم وTTL لا يتغيران', () => {
  clearNotificationsCache();
  const displayed = [row('a', '2026-01-02T00:00:00Z', false), row('b', '2026-01-01T00:00:00Z', false)];
  const originalItemsRef = displayed;
  writeNotificationsCache('u1', { items: displayed, offset: 2, hasMore: true }, 1000);
  writeNotificationsCache('u2', { items: [row('x', '2026-01-01T00:00:00Z', false)], offset: 1, hasMore: false }, 1000);

  const copy = markNotificationsReadCopy(displayed);
  assert.notEqual(copy, originalItemsRef, 'نسخة جديدة لا تعدل المصفوفة المعروضة');
  assert.equal(copy.every(item => item.is_read === true), true);
  assert.equal(displayed.every(item => item.is_read === false), true, 'العناصر المعروضة تبقى كما هي');
  assert.notEqual(copy[0], displayed[0], 'عناصر النسخة جديدة لا مشتركة');

  const generationBefore = getNotificationsReadGeneration('u1');
  const generation = markNotificationsCacheRead('u1');
  assert.equal(generation, generationBefore + 1, 'جيل القراءة يتقدم');
  const cached = readNotificationsCache<Row>('u1', 1000)!;
  assert.equal(cached.items.every(item => item.is_read === true), true, 'الكاش أصبح is_read=true');
  assert.equal(cached.offset, 2, 'offset لا يتغير');
  assert.equal(cached.hasMore, true, 'hasMore لا يتغير');
  assert.equal(displayed.every(item => item.is_read === false), true, 'العرض لم يتغير');
  // TTL الأصلي لم يُمَدَّ: يظل محسوباً من وقت الكتابة الأصلي 1000.
  assert.equal(readNotificationsCache('u1', 1000 + NOTIFICATIONS_CACHE_TTL_MS - 1)!.fresh, true);
  assert.equal(readNotificationsCache('u1', 1000 + NOTIFICATIONS_CACHE_TTL_MS)!.fresh, false);
  // كاش حساب آخر لم يتأثر.
  const other = readNotificationsCache<Row>('u2', 1000)!;
  assert.equal(other.items[0].is_read, false);
  assert.equal(getNotificationsReadGeneration('u2'), 0);
  // إعادة الفتح تقرأ is_read=true من الكاش.
  assert.equal(readNotificationsCache<Row>('u1', 1000)!.items.every(item => item.is_read === true), true);
  clearNotificationsCache();
});

test('جلب بدأ قبل القراءة التلقائية لا يعيد is_read=false فوق الكاش ولا يعلّم إشعاراً جديداً مقروءاً', () => {
  clearNotificationsCache();
  const fetchStartedGeneration = getNotificationsReadGeneration('u1');
  writeNotificationsCache('u1', {
    items: [row('a', '2026-01-03T00:00:00Z', false), row('b', '2026-01-02T00:00:00Z', false)],
    offset: 2,
    hasMore: true,
  }, 1000);
  // القراءة التلقائية تنجح أثناء الجلب.
  markNotificationsCacheRead('u1');
  // وصلت نتيجة الجلب المتأخرة: العنصران القديمان false من الخادم وعنصر جديد c false.
  writeNotificationsCache('u1', {
    items: [row('a', '2026-01-03T00:00:00Z', false), row('b', '2026-01-02T00:00:00Z', false), row('c', '2026-01-04T00:00:00Z', false)],
    offset: 2,
    hasMore: true,
  }, 2000, { readGenerationAtStart: fetchStartedGeneration });
  const cached = readNotificationsCache<Row>('u1', 2000)!;
  const byId = new Map(cached.items.map(item => [item.id, item]));
  assert.equal(byId.get('a')!.is_read, true, 'جلب متأخر لا يرجع is_read=false فوق عنصر علّمته القراءة');
  assert.equal(byId.get('b')!.is_read, true);
  assert.equal(byId.get('c')!.is_read, false, 'الإشعار الجديد لا يصبح مقروءاً بلا أن تشمله القراءة');
  assert.equal(cached.offset, 2);
  assert.equal(cached.hasMore, true);
  // كتابة Realtime (بلا رقم جيل) تحمي أيضاً العناصر المقفلة من الرجوع إلى false.
  writeNotificationsCache('u1', {
    items: [row('a', '2026-01-03T00:00:00Z', false), row('b', '2026-01-02T00:00:00Z', false), row('d', '2026-01-05T00:00:00Z', false)],
    offset: 2,
    hasMore: true,
  }, 2500);
  const afterRealtime = new Map(readNotificationsCache<Row>('u1', 2500)!.items.map(item => [item.id, item]));
  assert.equal(afterRealtime.get('a')!.is_read, true);
  assert.equal(afterRealtime.get('b')!.is_read, true);
  assert.equal(afterRealtime.get('d')!.is_read, false, 'إشعار Realtime جديد يبقى غير مقروء');
  // تراجع القراءة الفردية الفاشلة يحرر قفل العنصر نفسه فقط.
  releaseNotificationsCacheReadLock('u1', 'a');
  writeNotificationsCache('u1', {
    items: [row('a', '2026-01-03T00:00:00Z', false), row('b', '2026-01-02T00:00:00Z', false)],
    offset: 2,
    hasMore: true,
  }, 3000, { releaseReadLockIds: ['a'] });
  const afterRollback = new Map(readNotificationsCache<Row>('u1', 3000)!.items.map(item => [item.id, item]));
  assert.equal(afterRollback.get('a')!.is_read, false, 'العنصر المتراجع يعود false');
  assert.equal(afterRollback.get('b')!.is_read, true, 'بقية العناصر تبقى مقروءة');
  clearNotificationsCache();
});

test('النافذة تستعمل إبطال الكاش عند رفع الحظر ومزامنة القراءة التلقائية وحماية الجلب المتأخر', () => {
  const source = readFileSync(new URL('../components/NotificationsModal.tsx', import.meta.url), 'utf8');
  // رفع الحظر: إبطال كاش الحساب ثم زيادة blockRefreshToken بلا جلب مباشر.
  const blockStart = source.indexOf('subscribeBlockChanged');
  const blockEnd = source.indexOf('setAutoReadReady(false)', blockStart);
  const blockListener = source.slice(blockStart, blockEnd);
  assert.match(blockListener, /invalidateNotificationsCache\(currentUserId\);[\s\S]*setBlockRefreshToken\(token => token \+ 1\);/);
  assert.doesNotMatch(blockListener, /fetchPage\(/, 'مستمع الحظر لا يستدعي fetchPage مباشرة');
  // القراءة التلقائية تنتظر جاهزية أول عرض ولا تمس العناصر المعروضة.
  assert.match(source, /if \(!isOpen \|\| !supabaseConfigured \|\| !currentUserId \|\| !autoReadReady\) return undefined;/);
  assert.match(source, /\}, \[isOpen, currentUserId, autoReadReady\]\);/);
  const autoReadStart = source.indexOf('supabase.rpc(\'mark_all_notifications_as_read\')');
  const autoReadEnd = source.indexOf('جلب صفحة اقتراحات واحدة', autoReadStart);
  const autoReadEffect = source.slice(autoReadStart, autoReadEnd);
  assert.match(autoReadEffect, /markNotificationsCacheRead\(currentUserId\);/);
  assert.match(autoReadEffect, /marked = true;\s*\} catch \{/, 'نجاح المسار الاحتياطي يعامل مثل نجاح RPC');
  assert.doesNotMatch(autoReadEffect, /replaceItems\(|itemsRef\.current\s*=|setItems\(/, 'القراءة التلقائية لا تغير العرض الحالي');
  // الجلب يحمل رقم جيل القراءة ويكتبه مع الكاش، ويعرض حالة القراءة الحالية للعناصر الموجودة.
  assert.match(source, /const readGenerationAtStart = getNotificationsReadGeneration\(currentUserId\);/);
  assert.match(source, /\}, Date\.now\(\), \{ readGenerationAtStart \}\);/);
  assert.match(source, /const existingReadById = new Map\(currentItems\.map\(item => \[item\.id, item\.is_read\]\)\);/);
  // التراجع الفردي يحرر قفل العنصر نفسه.
  assert.match(source, /releaseNotificationsCacheReadLock\(currentUserId, item\.id\);/);
  assert.match(source, /isRead \? \{\} : \{ releaseReadLockIds: \[item\.id\] \}/);
});
