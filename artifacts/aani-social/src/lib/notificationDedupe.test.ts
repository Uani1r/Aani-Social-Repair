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
  planDedupeDeletions,
  pruneDedupeRecords,
  type DedupeRecord,
  type DedupeStore,
} from './notificationDedupe';

/**
 * منع تكرار الإشعار: المفتاح معرّف الحدث، والحجز ذرّي في معاملة واحدة مع
 * معرّف محاولة، والتأكيد بعد النجاح فقط، والتقليم يحتفظ بأحدث 500.
 */

const memoryStore = (): DedupeStore & { records: Map<string, DedupeRecord> } => {
  const records = new Map<string, DedupeRecord>();
  return {
    records,
    // حجز «ذرّي» بنفس معنى المعاملة الواحدة: لا await بين الفحص والكتابة.
    async claim(record, options) {
      const existing = records.get(record.key);
      if (isDuplicateRecord(existing || null, record.at, options)) return false;
      records.set(record.key, { key: record.key, at: record.at, state: 'claim', token: record.token });
      return true;
    },
    async confirm(key, token, at) {
      const existing = records.get(key);
      if (!existing || existing.token !== token) return;
      records.set(key, { key, at, state: 'shown', token });
    },
    async release(key, token) {
      const existing = records.get(key);
      if (!existing || existing.token !== token) return;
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
  const first = await guard.claim('aani-n-1');
  const second = await guard.claim('aani-n-1');
  assert(first !== null, 'المسار الأول يحجز');
  assert.equal(second, null, 'المسار الثاني يُرفض قبل العرض');
  assert.equal(store.records.get('aani-n-1')?.state, 'claim', 'الحجز مسجَّل كحجز لا كعرض');
});

test('مساران يستبدلان الحجز المنتهي نفسه: واحد فقط ينجح', async () => {
  const store = memoryStore();
  let now = 1_000;
  const guard = createDedupeGuard({ store, now: () => now });
  assert(await guard.claim('aani-n-1') !== null, 'حجز أول');

  now += DEDUPE_CLAIM_TTL_MS + 1;
  const [left, right] = await Promise.all([guard.claim('aani-n-1'), guard.claim('aani-n-1')]);
  const winners = [left, right].filter(token => token !== null);
  assert.equal(winners.length, 1, 'مسار واحد فقط يحصل على الحجز بعد انتهاء الحجز القديم');
  assert.equal(store.records.get('aani-n-1')?.token, winners[0], 'الحجز المخزَّن ملك الفائز');
});

test('لا يؤكد أو يحرر إلا مالك المحاولة', async () => {
  const store = memoryStore();
  let now = 1_000;
  const guard = createDedupeGuard({ store, now: () => now });
  const first = await guard.claim('aani-n-1');
  assert(first !== null, 'المحاولة الأولى تحجز');

  now += DEDUPE_CLAIM_TTL_MS + 1;
  const second = await guard.claim('aani-n-1');
  assert(second !== null, 'المحاولة الأحدث تحجز بعد انتهاء الأولى');

  await guard.confirm('aani-n-1', first as string);
  const afterConfirm = store.records.get('aani-n-1');
  assert.equal(afterConfirm?.token, second, 'تأكيد محاولة قديمة لا يغيّر مالك الحجز');
  assert.equal(afterConfirm?.state, 'claim', 'تأكيد محاولة قديمة لا يعلن العرض');

  await guard.release('aani-n-1', first as string);
  assert(store.records.has('aani-n-1'), 'تحرير محاولة قديمة لا يحذف حجز الأحدث');

  await guard.confirm('aani-n-1', second as string);
  assert.equal(store.records.get('aani-n-1')?.state, 'shown', 'المالك وحده يؤكد العرض');
});

test('لا يُسجَّل «معروض» قبل نجاح العرض، والفشل يسمح بإعادة المحاولة', async () => {
  const store = memoryStore();
  const guard = createDedupeGuard({ store, now: () => 1_000 });

  const first = await guard.claim('aani-n-1');
  assert(first !== null, 'حجز أول');
  await guard.release('aani-n-1', first as string);
  assert.equal(store.records.size, 0, 'فشل العرض لا يترك بصمة');

  const second = await guard.claim('aani-n-1');
  assert(second !== null, 'يُعاد الحجز بعد الفشل');
  await guard.confirm('aani-n-1', second as string);
  assert.equal(store.records.get('aani-n-1')?.state, 'shown', 'التأكيد بعد العرض');

  assert.equal(await guard.claim('aani-n-1'), null, 'الحدث المعروض لا يُعرض ثانياً');
});

test('الحجز المهجور يعود بعد نافذة قصيرة بدل ضياع الحدث', async () => {
  const store = memoryStore();
  let now = 1_000;
  const guard = createDedupeGuard({ store, now: () => now });
  assert(await guard.claim('aani-n-1') !== null);
  now += DEDUPE_CLAIM_TTL_MS + 1;
  assert(await guard.claim('aani-n-1') !== null, 'الحجز المهجور لا يمنع للأبد');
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
  const failing: DedupeStore = {
    async claim() {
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
  };
  const guard = createDedupeGuard({ store: failing });
  assert(await guard.claim('aani-n-1') !== null, 'خطأ التخزين يعني عدم المنع');
});


test('التقليم لا يحذف حجزاً أحدث حلّ محل صف قديم في اللقطة', async () => {
  const now = 10 * DEDUPE_TTL_MS;
  // لقطة قديمة: صف منتهٍ بمعرّف محاولة قديم.
  const snapshot: DedupeRecord[] = [{ key: 'aani-n-1', at: now - DEDUPE_TTL_MS - 60_000, state: 'shown', token: 'old' }];
  // الواقع الآن: حجز جديد بالكامل على المفتاح نفسه.
  const live: DedupeRecord[] = [{ key: 'aani-n-1', at: now, state: 'claim', token: 'new' }];

  assert.deepEqual(
    planDedupeDeletions(snapshot, live, now),
    [],
    'لا يُحذف الحجز الأحدث لأن اللقطة لا تطابق الحالة الحيّة',
  );

  // ومحاكاة التزامن: التقليم قرأ اللقطة ثم حجز مسار آخر المفتاح نفسه قبل الحذف.
  const store = memoryStore();
  store.records.set('aani-n-1', { key: 'aani-n-1', at: now, state: 'claim', token: 'new' });
  for (const key of planDedupeDeletions(snapshot, [...store.records.values()], now)) {
    store.records.delete(key);
  }
  assert(store.records.has('aani-n-1'), 'الحجز الجديد ينجو من تنظيف قرأ سجلاً قديماً');
  assert.equal(store.records.get('aani-n-1')?.token, 'new', 'ملكية الحجز الجديد لم تتغير');
});

test('التقليم يحذف الصف المنتهي نفسه، ويُبقي الأحدث ضمن السقف', () => {
  const now = 10 * DEDUPE_TTL_MS;
  const expired: DedupeRecord = { key: 'old', at: now - DEDUPE_TTL_MS - 1, state: 'shown', token: 't-old' };
  assert.deepEqual(planDedupeDeletions([expired], [expired], now), ['old'], 'الصف المنتهي نفسه يُحذف');

  const fresh: DedupeRecord = { key: 'fresh', at: now - 1_000, state: 'shown', token: 't-fresh' };
  assert.deepEqual(planDedupeDeletions([fresh], [fresh], now), [], 'الصف داخل العمر يبقى');

  // السقف: الأقدم خارج أحدث 500 يُحذف، والأحدث يبقى.
  const rows: DedupeRecord[] = Array.from({ length: DEDUPE_LIMIT + 1 }, (_, index) => ({
    key: `event-${index}`,
    at: now - index,
    state: 'shown' as const,
    token: `token-${index}`,
  }));
  const deletions = planDedupeDeletions(rows, rows, now);
  assert.deepEqual(deletions, [`event-${DEDUPE_LIMIT}`], 'الأقدم وحده يُحذف عند تجاوز السقف');
});
