import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEDUPE_CLAIM_TTL_MS,
  DEDUPE_LIMIT,
  DEDUPE_TTL_MS,
  createDedupeGuard,
  dedupeKeyFor,
  eventIdFromData,
  isDuplicateRecord,
  pruneDedupeRecords,
  type DedupeRecord,
  type DedupeStore,
} from './notificationDedupe';

/**
 * منع تكرار الإشعار: المفتاح معرّف الحدث، والحجز ذرّي مرحلتان (حجز قبل
 * العرض، تأكيد بعد النجاح، تحرير بعد الفشل)، والتقليم يحتفظ بأحدث 500.
 */

const memoryStore = (): DedupeStore & { records: Map<string, DedupeRecord> } => {
  const records = new Map<string, DedupeRecord>();
  return {
    records,
    async read(key) {
      return records.get(key) || null;
    },
    async add(record) {
      if (records.has(record.key)) return false;
      records.set(record.key, record);
      return true;
    },
    async confirm(key, at) {
      records.set(key, { key, at, state: 'shown' });
    },
    async release(key) {
      records.delete(key);
    },
    async prune() {
      /* التقليم مُختبر وحده */
    },
  };
};

test('معرّف الحدث: event_id ثم معرّفات الحدث نفسها', () => {
  assert.equal(eventIdFromData({ event_id: 'event-1', notification_id: 'n-1' }), 'event-1');
  assert.equal(eventIdFromData({ notification_id: 'n-1' }), 'n-1');
  assert.equal(eventIdFromData({ message_id: 'm-1' }), 'm-1');
  assert.equal(eventIdFromData({ call_id: 'c-1' }), 'c-1');
  assert.equal(eventIdFromData({ type: 'like' }), '', 'النوع وحده ليس معرّف حدث');
  assert.equal(eventIdFromData(undefined), '');
});

test('المفتاح من معرّف الحدث، والوسم البديل عند غيابه', () => {
  assert.equal(dedupeKeyFor({ event_id: 'event-1' }), 'aani-event-1');
  assert.equal(dedupeKeyFor({ notification_id: 'n-1' }), 'aani-n-1');
  assert.equal(dedupeKeyFor({ type: 'like', reference_id: 'post-1' }), 'aani-like:post-1');
  assert.equal(dedupeKeyFor({ type: 'follow' }), 'aani-follow:general');
});

test('حدثان مختلفان من النوع نفسه مفتاحاهما مختلفان', () => {
  const first = dedupeKeyFor({ notification_id: 'n-1', type: 'like', reference_id: 'post-1' });
  const second = dedupeKeyFor({ notification_id: 'n-2', type: 'like', reference_id: 'post-1' });
  assert.notEqual(first, second, 'لا يُدمج حدثان لمجرد تطابق النوع');
});

test('الحجز ذرّي: مسار واحد يحجز، والثاني يُرفض', async () => {
  const store = memoryStore();
  const guard = createDedupeGuard({ store, now: () => 1_000 });
  assert.equal(await guard.claim('aani-n-1'), true, 'المسار الأول يحجز');
  assert.equal(await guard.claim('aani-n-1'), false, 'المسار الثاني يُرفض قبل العرض');
  assert.equal(store.records.get('aani-n-1')?.state, 'claim', 'الحجز مسجَّل كحجز لا كعرض');
});

test('لا يُسجَّل «معروض» قبل نجاح العرض، والفشل يسمح بإعادة المحاولة', async () => {
  const store = memoryStore();
  let now = 1_000;
  const guard = createDedupeGuard({ store, now: () => now });

  assert.equal(await guard.claim('aani-n-1'), true, 'حجز أول');
  await guard.release('aani-n-1');
  assert.equal(store.records.size, 0, 'فشل العرض لا يترك بصمة');

  assert.equal(await guard.claim('aani-n-1'), true, 'يُعاد الحجز بعد الفشل');
  await guard.confirm('aani-n-1');
  assert.equal(store.records.get('aani-n-1')?.state, 'shown', 'التأكيد بعد العرض');

  assert.equal(await guard.claim('aani-n-1'), false, 'الحدث المعروض لا يُعرض ثانياً');
});

test('الحجز المهجور يعود بعد نافذة قصيرة بدل ضياع الحدث', async () => {
  const store = memoryStore();
  let now = 1_000;
  const guard = createDedupeGuard({ store, now: () => now });
  assert.equal(await guard.claim('aani-n-1'), true);
  now += DEDUPE_CLAIM_TTL_MS + 1;
  assert.equal(await guard.claim('aani-n-1'), true, 'الحجز المهجور لا يمنع للأبد');
});

test('البصمة المنتهية لا تمنع، والتقليم يحتفظ بأحدث 500 حسب الوقت', () => {
  const now = 10 * DEDUPE_TTL_MS;
  assert.equal(isDuplicateRecord({ key: 'k', at: now - 1_000, state: 'shown' }, now), true);
  assert.equal(isDuplicateRecord({ key: 'k', at: now - DEDUPE_TTL_MS - 1, state: 'shown' }, now), false);
  assert.equal(isDuplicateRecord(null, now), false);

  const records: DedupeRecord[] = Array.from({ length: DEDUPE_LIMIT + 25 }, (_, index) => ({
    key: `event-${index}`,
    at: now - index,
    state: 'shown' as const,
  }));
  records.push({ key: 'expired', at: now - DEDUPE_TTL_MS - 1, state: 'shown' });

  const kept = pruneDedupeRecords(records, now);
  assert.equal(kept.length, DEDUPE_LIMIT, 'السقف يحدّ عدد البصمات');
  assert.equal(kept.some(record => record.key === 'expired'), false, 'المنتهي يُسقط');
  assert.equal(kept[0].key, 'event-0', 'الأحدث يبقى أولاً');
  assert.equal(kept[kept.length - 1].key, `event-${DEDUPE_LIMIT - 1}`, 'الأقدم خارج السقف');
});

test('فشل المخزن لا يُسقط الإشعار', async () => {
  const guard = createDedupeGuard({
    store: {
      async read() {
        throw new Error('storage failed');
      },
      async add() {
        throw new Error('storage failed');
      },
      async confirm() {
        throw new Error('storage failed');
      },
      async release() {
        throw new Error('storage failed');
      },
      async prune() {
        throw new Error('storage failed');
      },
    },
  });
  assert.equal(await guard.claim('aani-n-1'), true, 'خطأ التخزين يعني عدم المنع');
});
