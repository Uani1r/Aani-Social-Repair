/**
 * عزل نتيجة كل وحدة إعلان ويب — اختبار نقي بلا شبكة وبلا GPT حقيقي.
 *
 * يثبت:
 *  1. `slotRenderEnded` لا يُنهي الطلب إلا عندما `event.slot` هو slot الطلب
 *     نفسه؛ حدث وحدة أخرى لا يُقبل ولا يخلط النتائج.
 *  2. يُزال المستمع ويُدمَّر الـslot بعد كل انتهاء (نجاح/فراغ/مهلة)، فلا تتراكم
 *     المستمعات ولا الوحدات عند إعادة الرسم.
 *  3. الرد الناجح يحمل مسار وحدة الطلب نفسه لا مسار غيره.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import { requestSlotRender, type Googletag } from './providerWeb';
import type { AdResult } from './types';

type FakeSlot = {
  id: string;
  path: string;
  elementId: string;
  addService: (service: unknown) => FakeSlot;
};

type RenderEvent = { isEmpty?: boolean; slot?: FakeSlot };

function createFakeGpt() {
  const handlers: Array<(event: RenderEvent) => void> = [];
  const slots: FakeSlot[] = [];
  const destroyedSlots: string[] = [];
  const displayed: string[] = [];
  let seq = 0;

  const pubads = {
    addEventListener(name: string, handler: (event: RenderEvent) => void) {
      if (name === 'slotRenderEnded') handlers.push(handler);
    },
    removeEventListener(name: string, handler: (event: RenderEvent) => void) {
      if (name !== 'slotRenderEnded') return;
      const index = handlers.indexOf(handler);
      if (index >= 0) handlers.splice(index, 1);
    },
  };

  const api = {
    cmd: { push: (fn: () => void) => fn() },
    pubads: () => pubads,
    enableServices() {
      /* لا شيء: المكتبة الحقيقية تفعّل الخدمات فقط. */
    },
    display(elementId: string) {
      displayed.push(elementId);
    },
    destroySlots(targets: FakeSlot[]) {
      for (const slot of targets) destroyedSlots.push(slot.id);
    },
    defineSlot(path: string, _size: unknown, elementId: string): FakeSlot {
      seq += 1;
      const slot: FakeSlot = {
        id: `${elementId}#${seq}`,
        path,
        elementId,
        addService: () => slot,
      };
      slots.push(slot);
      return slot;
    },
  };

  return {
    gpt: api as unknown as Googletag,
    slots,
    destroyedSlots,
    displayed,
    handlerCount: () => handlers.length,
    slotFor: (elementId: string): FakeSlot => {
      const slot = slots.find((item) => item.elementId === elementId);
      assert.ok(slot, `لم تُعرَّف وحدة للحاوية ${elementId}`);
      return slot as FakeSlot;
    },
    emit(event: RenderEvent) {
      for (const handler of [...handlers]) handler(event);
    },
  };
}

test('حدث وحدة أخرى لا يُنهي طلب هذه الوحدة ولا يخلط النتائج', async () => {
  const fake = createFakeGpt();
  const feed = requestSlotRender({ gpt: fake.gpt, path: '/net/feed', elementId: 'el-feed' });
  const reels = requestSlotRender({ gpt: fake.gpt, path: '/net/reels', elementId: 'el-reels' });

  const feedSlot = fake.slotFor('el-feed');
  const reelsSlot = fake.slotFor('el-reels');

  let feedResult: AdResult | null = null;
  let reelsResult: AdResult | null = null;
  void feed.then((result) => { feedResult = result; });
  void reels.then((result) => { reelsResult = result; });

  // حدث وحدة الريلز أولاً: طلب التغذية يبقى معلّقاً، والريلز يأخذ نتيجته.
  fake.emit({ isEmpty: false, slot: reelsSlot });
  await Promise.resolve();
  assert.equal(feedResult, null, 'حدث وحدة أخرى أنهى طلب التغذية');
  assert.equal(reelsResult?.kind, 'ad');

  fake.emit({ isEmpty: false, slot: feedSlot });
  await Promise.resolve();
  assert.equal(feedResult?.kind, 'ad');
  assert.equal(
    feedResult && feedResult.kind === 'ad' ? feedResult.adUnit : null,
    '/net/feed',
    'النتيجة يجب أن تحمل مسار وحدة الطلب نفسه',
  );
  assert.equal(
    reelsResult && reelsResult.kind === 'ad' ? reelsResult.adUnit : null,
    '/net/reels',
  );
});

test('يُزال المستمع ويُدمَّر الـslot بعد انتهاء كل طلب', async () => {
  const fake = createFakeGpt();
  const first = requestSlotRender({ gpt: fake.gpt, path: '/net/feed', elementId: 'el-a' });
  assert.equal(fake.handlerCount(), 1, 'مستمع واحد لكل طلب');
  fake.emit({ isEmpty: false, slot: fake.slotFor('el-a') });
  assert.equal((await first).kind, 'ad');
  assert.equal(fake.handlerCount(), 0, 'المستمع لم يُزل بعد الانتهاء');
  assert.deepEqual(fake.destroyedSlots, [fake.slotFor('el-a').id], 'الـslot لم يُدمَّر');

  // طلب ثانٍ لا يترك مستمعاً متراكماً من الطلب الأول.
  const second = requestSlotRender({ gpt: fake.gpt, path: '/net/reels', elementId: 'el-b' });
  assert.equal(fake.handlerCount(), 1);
  fake.emit({ isEmpty: false, slot: fake.slotFor('el-b') });
  assert.equal((await second).kind, 'ad');
  assert.equal(fake.handlerCount(), 0);
  assert.equal(fake.destroyedSlots.length, 2);
});

test('مهلة العرض تُنظّف المستمع والـslot وتُعيد no_inventory', async () => {
  const fake = createFakeGpt();
  let scheduled: (() => void) | null = null;
  const pending = requestSlotRender({
    gpt: fake.gpt,
    path: '/net/stories',
    elementId: 'el-stories',
    schedule: (callback) => {
      scheduled = callback;
      return 1;
    },
    cancelSchedule: () => {
      scheduled = null;
    },
  });

  assert.equal(fake.handlerCount(), 1);
  assert.ok(scheduled, 'لم تُجدول المهلة');
  (scheduled as () => void)();

  const result = await pending;
  assert.equal(result.kind, 'none');
  assert.equal(result.kind === 'none' ? result.reason : null, 'no_inventory');
  assert.equal(fake.handlerCount(), 0, 'المستمع بقي بعد المهلة');
  assert.deepEqual(fake.destroyedSlots, [fake.slotFor('el-stories').id]);
});

test('وحدة بلا مخزون (isEmpty) تعطي no_inventory وتُزيل المستمع', async () => {
  const fake = createFakeGpt();
  const pending = requestSlotRender({ gpt: fake.gpt, path: '/net/feed', elementId: 'el-x' });
  fake.emit({ isEmpty: true, slot: fake.slotFor('el-x') });

  const result = await pending;
  assert.equal(result.kind, 'none');
  assert.equal(result.kind === 'none' ? result.reason : null, 'no_inventory');
  assert.equal(fake.handlerCount(), 0);
  assert.deepEqual(fake.destroyedSlots, [fake.slotFor('el-x').id]);
});

test('حدث وحدة ثالثة غير معروفة لا يُنهي طلباً معلّقاً', async () => {
  const fake = createFakeGpt();
  let settled = false;
  void requestSlotRender({
    gpt: fake.gpt,
    path: '/net/feed',
    elementId: 'el-z',
    // مهلة لا تُنفَّذ: يبقى الطلب معلّقاً بلا مؤقّت يُبقي العملية حيّة.
    schedule: () => 1,
    cancelSchedule: () => undefined,
  }).then(() => { settled = true; });

  const foreign = {
    id: 'foreign',
    path: '/net/other',
    elementId: 'el-other',
    addService: () => undefined,
  } as unknown as Parameters<typeof fake.emit>[0]['slot'];

  fake.emit({ isEmpty: false, slot: undefined });
  fake.emit({ isEmpty: false, slot: foreign });
  await Promise.resolve();
  assert.equal(settled, false, 'حدث وحدة أخرى أنهى الطلب');
});
