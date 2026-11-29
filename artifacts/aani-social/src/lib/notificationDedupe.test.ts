import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEDUPE_LIMIT,
  DEDUPE_TTL_MS,
  createDedupeClaim,
  dedupeKeyFor,
  eventIdFromData,
  isDuplicateRecord,
  pruneDedupeRecords,
  type DedupeStore,
} from './notificationDedupe';

/**
 * منع تكرار الإشعار: المفتاح معرّف الحدث الحقيقي، والبصمة دائمة (مخزن محقون)،
 * وحدثان مختلفان من النوع نفسه لا يُدمجان.
 */

const memoryStore = (): DedupeStore & { records: Map<string, number> } => {
  const records = new Map<string, number>();
  return {
    records,
    async read(key) {
      const at = records.get(key);
      return at === undefined ? null : at;
    },
    async write(key, at) {
      records.set(key, at);
    },
    async prune() {
      /* التقليم مُختبر وحده أدناه */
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

test('البصمة الدائمة: أول حدث يُعرض، والثاني لا، وبعد نافذة العمر يُعرض', async () => {
  const store = memoryStore();
  let now = 1_000;
  const claim = createDedupeClaim({ store, now: () => now });

  assert.equal(await claim('aani-n-1'), true, 'الحدث الأول يُعرض');
  assert.equal(await claim('aani-n-1'), false, 'الحدث نفسه لا يُعرض ثانياً');
  assert.equal(store.records.size, 1, 'بصمة واحدة للحدث الواحد');

  assert.equal(await claim('aani-n-2'), true, 'حدث آخر يُعرض');

  now += DEDUPE_TTL_MS + 1;
  assert.equal(await claim('aani-n-1'), true, 'بعد نافذة العمر يُقبل الحدث من جديد');
});

test('فشل المخزن لا يُسقط الإشعار', async () => {
  const claim = createDedupeClaim({
    store: {
      async read() {
        throw new Error('storage failed');
      },
      async write() {
        throw new Error('storage failed');
      },
      async prune() {
        throw new Error('storage failed');
      },
    },
  });
  assert.equal(await claim('aani-n-1'), true, 'خطأ التخزين يعني عدم المنع لا إسقاط الإشعار');
});

test('البصمة المنتهية لا تمنع، والتقليم يحدّ العمر والعدد', () => {
  const now = 10 * DEDUPE_TTL_MS;
  assert.equal(isDuplicateRecord({ at: now - 1_000 }, now), true);
  assert.equal(isDuplicateRecord({ at: now - DEDUPE_TTL_MS - 1 }, now), false);
  assert.equal(isDuplicateRecord(null, now), false);
  assert.equal(isDuplicateRecord({ at: 'bad' }, now), false);

  const records = Array.from({ length: DEDUPE_LIMIT + 25 }, (_, index) => ({
    eventId: `event-${index}`,
    at: now - index,
  }));
  records.push({ eventId: 'expired', at: now - DEDUPE_TTL_MS - 1 });

  const kept = pruneDedupeRecords(records, now);
  assert.equal(kept.length, DEDUPE_LIMIT, 'السقف يحدّ عدد البصمات');
  assert.equal(kept.some(record => record.eventId === 'expired'), false, 'المنتهي يُسقط');
  assert.equal(kept[0].eventId, 'event-0', 'الأحدث يبقى أولاً');
});
