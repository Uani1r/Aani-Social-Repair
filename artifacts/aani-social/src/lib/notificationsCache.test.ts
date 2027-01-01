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

test('أقفال القراءة التلقائية تبقى عند غياب CacheEntry وتُطبّق عند إنشاء الكاش لاحقاً', () => {
  clearNotificationsCache();
  // نجاح القراءة قبل إنشاء CacheEntry.
  markNotificationsCacheRead('u1', ['a', 'b']);
  assert.equal(readNotificationsCache('u1', 1000), null);
  // يصل جلب لاحق ببيانات الخادم القديمة.
  writeNotificationsCache('u1', {
    items: [
      row('a', '2026-01-03T00:00:00Z', false),
      row('b', '2026-01-02T00:00:00Z', false),
      row('c', '2026-01-01T00:00:00Z', false),
    ],
    offset: 3,
    hasMore: true,
  }, 1000);
  const cached = readNotificationsCache<Row>('u1', 1000)!;
  const byId = new Map(cached.items.map(item => [item.id, item]));
  assert.equal(byId.get('a')!.is_read, true);
  assert.equal(byId.get('b')!.is_read, true);
  assert.equal(byId.get('c')!.is_read, false);
  // التحرير الفردي لا يحرر قفل العنصر الآخر.
  releaseNotificationsCacheReadLock('u1', 'a');
  writeNotificationsCache('u1', {
    items: [
      row('a', '2026-01-03T00:00:00Z', false),
      row('b', '2026-01-02T00:00:00Z', false),
      row('c', '2026-01-01T00:00:00Z', false),
    ],
    offset: 3,
    hasMore: true,
  }, 2000);
  const afterRelease = new Map(
    readNotificationsCache<Row>('u1', 2000)!.items.map(item => [item.id, item]),
  );
  assert.equal(afterRelease.get('a')!.is_read, false);
  assert.equal(afterRelease.get('b')!.is_read, true);
  assert.equal(afterRelease.get('c')!.is_read, false);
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

// ============================================================================
// القراءة التلقائية: لقطة المعرّفات، الأقفال، التمييز، الأجيال والتراجع
// ============================================================================

test('1+2: القراءة التلقائية تعلّم IDs الموجودة عند بداية العملية فقط وINSERT أثناء RPC لا يصبح مقروءاً', () => {
  clearNotificationsCache();
  writeNotificationsCache('u1', {
    items: [row('a', '2026-01-03T00:00:00Z', false), row('b', '2026-01-02T00:00:00Z', false)],
    offset: 2,
    hasMore: true,
  }, 1000);
  // اللقطة تُؤخذ قبل أول await: المعروض + كاش الحساب.
  const snapshotIds = ['a', 'b'];
  // إشعار INSERT وصل أثناء انتظار RPC وكُتب في الكاش via Realtime (is_read=false).
  writeNotificationsCache('u1', {
    items: [row('c', '2026-01-04T00:00:00Z', false), row('a', '2026-01-03T00:00:00Z', false), row('b', '2026-01-02T00:00:00Z', false)],
    offset: 3,
    hasMore: true,
  }, 1500);
  // نجاح RPC: تُعلَّم العناصر المشمولة في اللقطة وحدها.
  markNotificationsCacheRead('u1', snapshotIds);
  const cached = readNotificationsCache<Row>('u1', 1500)!;
  const byId = new Map(cached.items.map(item => [item.id, item]));
  assert.equal(byId.get('a')!.is_read, true, 'العنصر الموجود عند بدء RPC أصبح مقروءاً');
  assert.equal(byId.get('b')!.is_read, true);
  assert.equal(byId.get('c')!.is_read, false, 'INSERT أثناء RPC لا يصبح مقروءاً تلقائياً');
  // وحتى كتابة عادية لاحقة لا تحوّل c إلى true لأنه غير مقفول.
  writeNotificationsCache('u1', { items: cached.items, offset: 3, hasMore: true }, 1600);
  const again = new Map(readNotificationsCache<Row>('u1', 1600)!.items.map(item => [item.id, item]));
  assert.equal(again.get('c')!.is_read, false);
  clearNotificationsCache();
});

test('3: INSERT بقيمة خادم is_read=true يحتفظ بها، وغير المقفول لا يُحوَّل إلى true', () => {
  clearNotificationsCache();
  writeNotificationsCache('u1', { items: [row('a', '2026-01-01T00:00:00Z', false)], offset: 1, hasMore: false }, 1000);
  markNotificationsCacheRead('u1', ['a']);
  // إشعار جديد من الخادم بقيمة true.
  writeNotificationsCache('u1', {
    items: [row('d', '2026-01-05T00:00:00Z', true), row('a', '2026-01-01T00:00:00Z', false)],
    offset: 2,
    hasMore: false,
  }, 2000);
  const byId = new Map(readNotificationsCache<Row>('u1', 2000)!.items.map(item => [item.id, item]));
  assert.equal(byId.get('d')!.is_read, true, 'قيمة الخادم true محفوظة');
  assert.equal(byId.get('a')!.is_read, true, 'المقفول يبقى true');
  // إشعار جديد بقيمة false يبقى false.
  writeNotificationsCache('u1', {
    items: [row('e', '2026-01-06T00:00:00Z', false), row('a', '2026-01-01T00:00:00Z', false)],
    offset: 2,
    hasMore: false,
  }, 2500);
  const second = new Map(readNotificationsCache<Row>('u1', 2500)!.items.map(item => [item.id, item]));
  assert.equal(second.get('e')!.is_read, false, 'الإشعار الجديد غير المقفول لا يتحول إلى true');
  assert.equal(second.get('a')!.is_read, true);
  clearNotificationsCache();
});

test('4+5: جلب بدأ قبل القراءة أو بعدها بنفس الجيل لا يعيد العناصر المقفولة إلى false', () => {
  clearNotificationsCache();
  // 4: جلب بدأ قبل نجاح القراءة.
  const startedBefore = getNotificationsReadGeneration('u1');
  writeNotificationsCache('u1', {
    items: [row('a', '2026-01-03T00:00:00Z', false), row('b', '2026-01-02T00:00:00Z', false)],
    offset: 2,
    hasMore: true,
  }, 1000);
  markNotificationsCacheRead('u1', ['a', 'b']);
  writeNotificationsCache('u1', {
    items: [row('a', '2026-01-03T00:00:00Z', false), row('b', '2026-01-02T00:00:00Z', false), row('c', '2026-01-04T00:00:00Z', false)],
    offset: 2,
    hasMore: true,
  }, 2000, { readGenerationAtStart: startedBefore });
  const afterOldFetch = new Map(readNotificationsCache<Row>('u1', 2000)!.items.map(item => [item.id, item]));
  assert.equal(afterOldFetch.get('a')!.is_read, true, 'جلب بدأ قبل القراءة لا يرجع false');
  assert.equal(afterOldFetch.get('b')!.is_read, true);
  assert.equal(afterOldFetch.get('c')!.is_read, false, 'العنصر الجديد يتبع الخادم');

  // 5+6: جلب بدأ بعد نجاح القراءة وكتابة تحمل الجيل نفسه.
  const startedAfter = getNotificationsReadGeneration('u1');
  clearNotificationsCache();
  writeNotificationsCache('u2', { items: [row('x', '2026-01-03T00:00:00Z', false)], offset: 1, hasMore: true }, 1000);
  markNotificationsCacheRead('u2', ['x']);
  const generationAtStart = getNotificationsReadGeneration('u2');
  assert.equal(startedAfter, 1, 'جيل الحساب الأول تقدم مرة واحدة');
  assert.equal(generationAtStart, 1, 'جيل الحساب الثاني مستقل' + ' عن الأول');
  writeNotificationsCache('u2', {
    items: [row('x', '2026-01-03T00:00:00Z', false), row('y', '2026-01-04T00:00:00Z', false)],
    offset: 2,
    hasMore: true,
  }, 2000, { readGenerationAtStart: generationAtStart });
  const afterNewFetch = new Map(readNotificationsCache<Row>('u2', 2000)!.items.map(item => [item.id, item]));
  assert.equal(afterNewFetch.get('x')!.is_read, true, 'جلب بدأ بعد القراءة بنفس الجيل لا يرجع false');
  assert.equal(afterNewFetch.get('y')!.is_read, false, 'الجديد غير المقفول يبقى false');
  clearNotificationsCache();
});

test('7+8: UPDATE عادي لا يعيد عنصراً مقفولاً إلى false ولا يحوّل الجديد إلى true', () => {
  clearNotificationsCache();
  writeNotificationsCache('u1', {
    items: [row('a', '2026-01-03T00:00:00Z', false), row('b', '2026-01-02T00:00:00Z', false)],
    offset: 2,
    hasMore: true,
  }, 1000);
  markNotificationsCacheRead('u1', ['a', 'b']);
  const cached = readNotificationsCache<Row>('u1', 1000)!;
  // تحديث Realtime عادي يقول a غير مقروء (قيمة خادم قديمة أو متأخرة).
  const updated = applyNotificationReadUpdate(cached.items, 'a', false);
  writeNotificationsCache('u1', { items: updated, offset: 2, hasMore: true }, 2000);
  const after = new Map(readNotificationsCache<Row>('u1', 2000)!.items.map(item => [item.id, item]));
  assert.equal(after.get('a')!.is_read, true, 'UPDATE عادي لا يتغلب على القفل');
  assert.equal(after.get('b')!.is_read, true);
  // إشعار جديد غير مقفول يصل UPDATE بـtrue: يُحترم.
  const withNew = mergeNotificationInsert(updated, row('n', '2026-01-05T00:00:00Z', false));
  writeNotificationsCache('u1', { items: withNew, offset: 3, hasMore: true }, 2500);
  const newUpdated = applyNotificationReadUpdate(readNotificationsCache<Row>('u1', 2500)!.items, 'n', true);
  writeNotificationsCache('u1', { items: newUpdated, offset: 3, hasMore: true }, 3000);
  const finalMap = new Map(readNotificationsCache<Row>('u1', 3000)!.items.map(item => [item.id, item]));
  assert.equal(finalMap.get('n')!.is_read, true, 'تحديث إشعار جديد يصل إلى الكاش');
  assert.equal(finalMap.get('a')!.is_read, true);
  clearNotificationsCache();
});

test('9: rollback فردي يحرر قفل العنصر نفسه فقط', () => {
  clearNotificationsCache();
  writeNotificationsCache('u1', {
    items: [row('a', '2026-01-03T00:00:00Z', false), row('b', '2026-01-02T00:00:00Z', false)],
    offset: 2,
    hasMore: true,
  }, 1000);
  markNotificationsCacheRead('u1', ['a', 'b']);
  releaseNotificationsCacheReadLock('u1', 'a');
  writeNotificationsCache('u1', {
    items: [row('a', '2026-01-03T00:00:00Z', false), row('b', '2026-01-02T00:00:00Z', false)],
    offset: 2,
    hasMore: true,
  }, 2000, { releaseReadLockIds: ['a'] });
  const byId = new Map(readNotificationsCache<Row>('u1', 2000)!.items.map(item => [item.id, item]));
  assert.equal(byId.get('a')!.is_read, false, 'العنصر المتراجع يعود false');
  assert.equal(byId.get('b')!.is_read, true, 'بقية العناصر تبقى مقروءة');
  // كتابة لاحقة لا تحرر a تلقائياً، لكن الـrollback الثاني بنجاح قراءة تلقائية يبقى.
  assert.equal(requireLockCount('u1'), 1);
  clearNotificationsCache();
});

function requireLockCount(_userId: string): number {
  // لا واجهة لكشف عدد الأقفال؛ نتحقق سلوكياً: كتابة false لاحقة لـa تبقى false.
  writeNotificationsCache('u1', {
    items: [row('a', '2026-01-03T00:00:00Z', false), row('b', '2026-01-02T00:00:00Z', false)],
    offset: 2,
    hasMore: true,
  }, 2500);
  const byId = new Map(readNotificationsCache<Row>('u1', 2500)!.items.map(item => [item.id, item]));
  return byId.get('a')!.is_read === false && byId.get('b')!.is_read === true ? 1 : 0;
}

test('10: rollback فردي لا يتغلب على نجاح قراءة تلقائية أحدث', () => {
  clearNotificationsCache();
  writeNotificationsCache('u1', {
    items: [row('a', '2026-01-03T00:00:00Z', false), row('b', '2026-01-02T00:00:00Z', false)],
    offset: 2,
    hasMore: true,
  }, 1000);
  // تحديث فردي بدأ في الجيل 0.
  const readGenerationAtStart = getNotificationsReadGeneration('u1');
  // نجحت القراءة التلقائية أثناءه (الجيل تقدم وقُفل العنصران).
  markNotificationsCacheRead('u1', ['a', 'b']);
  assert.notEqual(getNotificationsReadGeneration('u1'), readGenerationAtStart);
  // فشل التحديث الفردي: لا rollback لأن قراءة أحدث نجحت.
  if (getNotificationsReadGeneration('u1') === readGenerationAtStart) {
    releaseNotificationsCacheReadLock('u1', 'a');
    writeNotificationsCache('u1', { items: [row('a', '2026-01-03T00:00:00Z', false)], offset: 2, hasMore: true }, 2000, { releaseReadLockIds: ['a'] });
  }
  const byId = new Map(readNotificationsCache<Row>('u1', 2000)!.items.map(item => [item.id, item]));
  assert.equal(byId.get('a')!.is_read, true, 'rollback لا يتغلب على نجاح القراءة التلقائية الأحدث');
  assert.equal(byId.get('b')!.is_read, true);
  clearNotificationsCache();
});

test('11+12: العرض يبقى كما هو في الجلسة بينما الكاش صحيح، وإعادة الفتح تستعيد الحالة الصحيحة', () => {
  clearNotificationsCache();
  const displayed = [row('a', '2026-01-02T00:00:00Z', false), row('b', '2026-01-01T00:00:00Z', false)];
  writeNotificationsCache('u1', { items: displayed, offset: 2, hasMore: true }, 1000);
  writeNotificationsCache('u2', { items: [row('x', '2026-01-01T00:00:00Z', false)], offset: 1, hasMore: false }, 1000);

  const copy = markNotificationsReadCopy(displayed);
  assert.notEqual(copy, displayed, 'نسخة جديدة لا تعدل المصفوفة المعروضة');
  assert.equal(copy.every(item => item.is_read === true), true);
  const generation = markNotificationsCacheRead('u1', displayed.map(item => item.id));
  assert.equal(generation, 1, 'جيل القراءة يتقدم');
  // العرض الحالي لم يتغير (نقاط التمييز باقية).
  assert.equal(displayed.every(item => item.is_read === false), true, 'العرض لم يتغير');
  // الكاش أصبح مقروءاً ومقفولاً.
  const cached = readNotificationsCache<Row>('u1', 1000)!;
  assert.equal(cached.items.every(item => item.is_read === true), true, 'الكاش أصبح is_read=true');
  assert.equal(cached.offset, 2, 'offset لا يتغير');
  assert.equal(cached.hasMore, true, 'hasMore لا يتغير');
  // 12: إعادة الفتح تقرأ is_read=true من الكاش.
  assert.equal(readNotificationsCache<Row>('u1', 1000)!.items.every(item => item.is_read === true), true);
  // 13: TTL الأصلي لم يُمَدَّ: يظل محسوباً من وقت الكتابة الأصلي 1000.
  assert.equal(readNotificationsCache('u1', 1000 + NOTIFICATIONS_CACHE_TTL_MS - 1)!.fresh, true);
  assert.equal(readNotificationsCache('u1', 1000 + NOTIFICATIONS_CACHE_TTL_MS)!.fresh, false);
  // 14: offset وhasMore لم يتغيرا.
  assert.equal(readNotificationsCache('u1', 1000 + NOTIFICATIONS_CACHE_TTL_MS)!.offset, 2);
  assert.equal(readNotificationsCache('u1', 1000 + NOTIFICATIONS_CACHE_TTL_MS)!.hasMore, true);
  // 15: كاش حساب آخر لم يتأثر.
  const other = readNotificationsCache<Row>('u2', 1000)!;
  assert.equal(other.items[0].is_read, false);
  assert.equal(getNotificationsReadGeneration('u2'), 0);
  clearNotificationsCache();
});

test('15: قراءة تلقائية لحساب لا تتسرب إلى حساب آخر', () => {
  clearNotificationsCache();
  writeNotificationsCache('u1', { items: [row('a', '2026-01-01T00:00:00Z', false)], offset: 1, hasMore: false }, 1000);
  writeNotificationsCache('u2', { items: [row('z', '2026-01-01T00:00:00Z', false)], offset: 1, hasMore: false }, 1000);
  markNotificationsCacheRead('u1', ['a']);
  const other = readNotificationsCache<Row>('u2', 1000)!;
  assert.equal(other.items[0].is_read, false, 'كاش الحساب الآخر لم يتأثر');
  assert.equal(getNotificationsReadGeneration('u2'), 0);
  // كتابة بـis_read=false على u2 لا تُقفل من قفل u1.
  writeNotificationsCache('u2', { items: [row('z', '2026-01-01T00:00:00Z', false)], offset: 1, hasMore: false }, 1500);
  assert.equal(readNotificationsCache<Row>('u2', 1500)!.items[0].is_read, false);
  clearNotificationsCache();
});

test('النافذة: اللقطة قبل await، أقفال بالأقفال، فصل العرض عن الكاش، وجاهزية بعد النجاح فقط', () => {
  const source = readFileSync(new URL('../components/NotificationsModal.tsx', import.meta.url), 'utf8');
  // لا متغير عام يمنع تحديث كل الإشعارات.
  assert.doesNotMatch(source, /autoMarkedRef/, 'ما زال هناك متغير عام للقراءة التلقائية');
  assert.match(source, /const autoReadSessionRef = useRef<\{\s*userId: string;\s*ids: Set<string>;\s*status: 'pending' \| 'succeeded';\s*\} \| null>\(null\);/);
  assert.match(source, /const isSessionAutoRead = \(id: string\): boolean => \{/);
  assert.match(source, /setAutoReadReadyUserId\(null\);\s*autoReadSessionRef\.current = null;\s*pendingAutoReadUpdatesRef\.current\.clear\(\);/, 'مجموعة الجلسة تُلغى عند الإغلاق أو تبديل الحساب');
  // اللقطة تُؤخذ قبل أول await وأن RPC يُستدعى بعدها.
  const autoReadStart = source.indexOf("supabase.rpc('mark_all_notifications_as_read')");
  const snapshotIndex = source.lastIndexOf('autoReadSessionRef.current = readSession;', autoReadStart);
  assert.ok(snapshotIndex > -1, 'لقطة معرفات الجلسة غير موجودة');
  const between = source.slice(snapshotIndex, autoReadStart);
  assert.doesNotMatch(between, /await\s+supabase/, 'اللقطة يجب أن تؤخذ قبل أول await');
  const autoReadEffect = source.slice(snapshotIndex, source.indexOf('جلب صفحة اقتراحات واحدة', autoReadStart));
  assert.match(autoReadEffect, /markNotificationsCacheRead\(currentUserId, Array\.from\(includedIds\)\);/);
  assert.match(autoReadEffect, /marked = true;\s*\} catch \{/, 'نجاح المسار الاحتياطي يعامل مثل نجاح RPC');
  assert.match(autoReadEffect, /pendingAutoReadUpdatesRef\.current\.clear\(\);/, 'تحديثات UPDATE المؤجلة تُفرَّغ عند بدء الجلسة أو نجاحها أو فشلها');
  assert.match(autoReadEffect, /autoReadSessionRef\.current = null;/, 'فشل المسارين يحرر جلسة القراءة');
  assert.match(autoReadEffect, /readSession\.status = 'succeeded';/, 'النجاح يثبت حالة الجلسة ناجحة');
  assert.doesNotMatch(
    autoReadEffect.slice(0, autoReadEffect.indexOf('// فشل المسارين')),
    /replaceItems\(|itemsRef\.current\s*=|setItems\(/,
    'القراءة التلقائية لا تغير العرض الحالي في مسار النجاح',
  );
  // رفع الحظر: إبطال الكاش ثم زيادة blockRefreshToken بلا جلب مباشر.
  const blockStart = source.indexOf('subscribeBlockChanged');
  const blockEnd = source.indexOf('setAutoReadReadyUserId(null)', blockStart);
  const blockListener = source.slice(blockStart, blockEnd);
  assert.match(blockListener, /invalidateNotificationsCache\(currentUserId\);[\s\S]*setBlockRefreshToken\(token => token \+ 1\);/);
  assert.doesNotMatch(blockListener, /fetchPage\(/, 'مستمع الحظر لا يستدعي fetchPage مباشرة');
  // القراءة التلقائية تنتظر جاهزية أول عرض.
  assert.match(source, /autoReadReadyUserId !== currentUserId/);
  assert.match(source, /\}, \[isOpen, currentUserId, autoReadReadyUserId\]\);/);
  // الجاهزية تُفعَّل بعد نجاح جلب الصفحة الأولى وليس في finally.
  const fetchStart = source.indexOf('fetchPage = async');
  const fetchEnd = source.indexOf('const loadMore = () =>', fetchStart);
  const fetchBody = source.slice(fetchStart, fetchEnd);
  assert.doesNotMatch(fetchBody, /finally\s*\{[\s\S]*setAutoReadReadyUserId\(currentUserId\)/, 'جاهزية القراءة التلقائية ما زالت في finally');
  assert.match(fetchBody, /if \(offset === 0\) setAutoReadReadyUserId\(currentUserId\);/);
  // فصل نسخة العرض عن نسخة الكاش: العرض يحفظ حالة الجلسة للمشمولين فقط،
  // والكاش يُبنى من بيانات الخادم والصفحات المحفوظة.
  assert.match(fetchBody, /if \(isSessionAutoRead\(item\.id\) && existingReadById\.has\(item\.id\)\)/);
  assert.match(fetchBody, /const savedCache = readNotificationsCache<NotificationEntry>\(currentUserId\);/);
  assert.match(fetchBody, /for \(const item of rows\) \{[\s\S]*cacheById\.set\(item\.id/);
  assert.match(fetchBody, /replaceItems\(displayedMerged\);/);
  assert.match(fetchBody, /writeNotificationsCache<NotificationEntry>\(currentUserId, \{\s*items: cacheMerged,/);
  // أحداث UPDATE: المشمول بالجلسة يبقى بلا تغيير في العرض، وغير المشمول يصل للعرض والكاش.
  const updateStart = source.indexOf("event: 'UPDATE',\n        schema: 'public',\n        table: 'notifications'");
  const updateBody = source.slice(updateStart, updateStart + 1400);
  assert.match(updateBody, /readSession\.status === 'pending'/);
  assert.match(updateBody, /pendingAutoReadUpdatesRef\.current\.set\(updated\.id, updated\.is_read\);/);
  assert.match(updateBody, /applyNotificationReadUpdate\(itemsRef\.current, updated\.id, updated\.is_read\)/);
  // القراءة الفردية: جيل عند البداية وحارس عند الفشل.
  const singleStart = source.indexOf('const markNotificationRead = async');
  const singleBody = source.slice(singleStart, singleStart + 1500);
  assert.match(singleBody, /const readGenerationAtStart = getNotificationsReadGeneration\(currentUserId\);/);
  assert.match(singleBody, /if \(getNotificationsReadGeneration\(currentUserId\) === readGenerationAtStart\) \{\s*markRead\(false\);/);
  assert.match(singleBody, /releaseNotificationsCacheReadLock\(currentUserId, item\.id\);/);
  assert.match(singleBody, /isRead \? \{\} : \{ releaseReadLockIds: \[item\.id\] \}/);
});
