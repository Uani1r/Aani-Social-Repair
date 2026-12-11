/**
 * اختبار إعلان Reels (Interstitial بين المقاطع) — نقي بلا SDK ولا شبكة.
 *
 * يثبت:
 *  1. لا إعلان قبل أول ريل ولا على شريحة بلا معرّف ريل.
 *  2. الإعلان يقع عند الشريحة التي تلي موضعاً مخططاً فقط (بين مقطعين).
 *  3. المفتاح يعتمد على معرّف الريل لا رقم الفهرس (استقرار عند إعادة الترتيب).
 *  4. البوّابة تسمح بإعلان واحد لكل موضع/ريل في الجلسة، وتُصفَّر بجلسة جديدة.
 *  5. لا إعلان عند فهرس غير صالح أو قائمة مواضع فارغة.
 *  6. هوية الريل تُثبَّت عند بدء الطلب: لا طلب ثانٍ ولا إعادة ربط بمقطع جديد
 *     عند تغيير المقطع أثناء انتظار الطلب.
 *  7. تبدّل المقطع يُلغي الطلب ويُصفَّر الموضع، فلا إعلان لمقطع آخر ولا موضع
 *     عالق (خارج نطاق `reelsInterstitialMoved`).
 *  8. بعد الإلغاء يُسمح بطلب جديد لموضع/مقطع آخر، والملغى لا يُكمل إتمامه.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  beginReelsInterstitialAttempt,
  createReelsInterstitialGate,
  reelsInterstitialKey,
  reelsInterstitialMoved,
  reelsInterstitialSlot,
  type ReelsInterstitialAttempt,
} from './reelsInterstitial';

test('لا إعلان قبل أول ريل ولا على شريحة بلا معرّف ريل', () => {
  assert.equal(reelsInterstitialSlot({ slotIndices: [0], activeIndex: 0, reelId: 'r1' }), null);
  assert.equal(reelsInterstitialSlot({ slotIndices: [0], activeIndex: 1, reelId: '' }), null);
  assert.equal(reelsInterstitialSlot({ slotIndices: [0], activeIndex: 1, reelId: null }), null);
  assert.equal(reelsInterstitialSlot({ slotIndices: [0], activeIndex: 1, reelId: '   ' }), null);
});

test('الإعلان بين مقطعين: عند الشريحة التي تلي الموضع المخطط', () => {
  // الموضع 1 يعني: بعد الريل الثاني، فيظهر الإعلان عند الشريحة الثالثة.
  assert.equal(reelsInterstitialSlot({ slotIndices: [1], activeIndex: 1, reelId: 'r2' }), null);
  assert.equal(reelsInterstitialSlot({ slotIndices: [1], activeIndex: 2, reelId: 'r3' }), 1);
  // بلا مواضع مخطط لها: لا إعلان إطلاقاً.
  assert.equal(reelsInterstitialSlot({ slotIndices: [], activeIndex: 3, reelId: 'r4' }), null);
  // شريحة ليست بعد موضع مخطط: لا إعلان.
  assert.equal(reelsInterstitialSlot({ slotIndices: [1], activeIndex: 4, reelId: 'r5' }), null);
});

test('فهرس غير صالح لا ينتج إعلاناً', () => {
  assert.equal(reelsInterstitialSlot({ slotIndices: [0], activeIndex: -1, reelId: 'r1' }), null);
  assert.equal(
    reelsInterstitialSlot({ slotIndices: [0], activeIndex: Number.NaN, reelId: 'r1' }),
    null,
  );
});

test('المفتاح بالريل لا بالفهرس: نفس الريل يعطي نفس المفتاح', () => {
  const first = reelsInterstitialKey(1, 'reel-abc');
  assert.equal(first, reelsInterstitialKey(1, 'reel-abc'));
  assert.notEqual(first, reelsInterstitialKey(1, 'reel-xyz'));
  // ترتيب جديد (موضع آخر) مفتاح آخر، وإن كان الريل نفسه.
  assert.notEqual(first, reelsInterstitialKey(2, 'reel-abc'));
});

test('البوّابة: إعلان واحد لكل موضع/ريل وتُصفَّر بجلسة جديدة', () => {
  const gate = createReelsInterstitialGate();
  const key = reelsInterstitialKey(1, 'reel-c');
  assert.equal(gate.claim(key), true);
  // إعادة الرسم والتمرير ذهاباً وإياباً: لا طلب ثانٍ.
  assert.equal(gate.claim(key), false);
  assert.equal(gate.claimed(key), true);
  assert.equal(gate.claim(reelsInterstitialKey(1, 'reel-d')), true, 'ريل آخر بعد موضع جديد');
  assert.equal(gate.claim(''), false, 'مفتاح فارغ لا يُحجز');

  gate.reset();
  assert.equal(gate.claimed(key), false);
  assert.equal(gate.claim(key), true, 'جلسة عرض جديدة تسمح بإعلان جديد');
});

test('هوية المحاولة: تُثبَّت عند البدء ولا تبدأ محاولة ثانية', () => {
  // محاولة جارية: لا بدء ثانٍ ولا إعادة ربط بمقطع جديد.
  const active: ReelsInterstitialAttempt = { slot: 1, reelId: 'r2' };
  assert.equal(
    beginReelsInterstitialAttempt({ slot: 1, reelId: 'r3', active }),
    null,
    'إعادة ربط الطلب المعلّق بمقطع آخر',
  );
  // بلا موضع أو بلا معرّف ريل: لا محاولة.
  assert.equal(beginReelsInterstitialAttempt({ slot: null, reelId: 'r2', active: null }), null);
  assert.equal(beginReelsInterstitialAttempt({ slot: 1, reelId: null, active: null }), null);
  assert.equal(beginReelsInterstitialAttempt({ slot: 1, reelId: '  ', active: null }), null);
  // هوية المقطع تُثبَّت من الريل الظاهر عند البدء.
  assert.deepEqual(
    beginReelsInterstitialAttempt({ slot: 1, reelId: '  r2  ', active: null }),
    { slot: 1, reelId: 'r2' },
  );
  // الإلغاء يُقرَّر بتبدّل الهوية وحده، لا بإعادة الرسم.
  assert.equal(reelsInterstitialMoved(active, 'r2'), false, 'إلغاء بلا تبدّل');
  assert.equal(reelsInterstitialMoved(active, '  r2 '), false, 'إلغاء بمقطع مطابق');
  assert.equal(reelsInterstitialMoved(active, 'r3'), true, 'لم يُكتشف تبدّل المقطع');
  assert.equal(reelsInterstitialMoved(active, null), false, 'إلغاء على شريحة تحميل');
  assert.equal(reelsInterstitialMoved(active, ''), false, 'إلغاء بمقطع فارغ');
  assert.equal(reelsInterstitialMoved(null, 'r3'), false, 'إلغاء بلا محاولة');
});

/** وعد مؤجّل: طلب إعلان لم يكتمل بعد (شبكة/SDK). */
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

/** دورة مهام دقيقة: تحسم وعود الطلب/الإتمام بلا مؤقتات. */
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

test('تغيير المقطع أثناء انتظار الطلب: لا طلب ثانٍ ولا موضع عالق', async () => {
  const session = createReelsInterstitialGate();
  const requests: string[] = [];
  const played: string[] = [];
  const inFlight: Array<ReturnType<typeof deferred>> = [];
  let active: ReelsInterstitialAttempt | null = null;
  let activeController: AbortController | null = null;
  let slot: number | null = null;
  let currentReel = 'r2';
  let doneCount = 0;

  /** يصفّر الموضع كما يفعل `onDone` في شاشة Reels. */
  const finish = (): void => {
    doneCount += 1;
    slot = null;
  };

  /** طلب إعلان وهمي يبقى معلّقاً حتى نُكمله أو نُلغيه. */
  const requestAd = async (signal: AbortSignal): Promise<void> => {
    const gate = deferred();
    inFlight.push(gate);
    await gate.promise;
    if (signal.aborted) throw new Error('aborted');
  };

  /** كما في المكوّن: بدء واحد بهوية مثبّتة، ثم إتمام واحد فقط. */
  const begin = (): boolean => {
    const identity = beginReelsInterstitialAttempt({
      slot,
      reelId: currentReel,
      active,
    });
    if (!identity) return false;
    const key = reelsInterstitialKey(identity.slot, identity.reelId);
    if (!session.claim(key)) {
      finish();
      return false;
    }
    active = identity;
    requests.push(key);
    const controller = new AbortController();
    activeController = controller;
    const attempt = { identity, controller };
    void (async () => {
      try {
        await requestAd(controller.signal);
      } catch {
        // ملغى: لا إتمام.
      }
      if (controller.signal.aborted) return;
      if (active !== attempt.identity) return;
      active = null;
      played.push(attempt.identity.reelId);
      finish();
    })();
    return true;
  };

  // الوصول إلى الموضع 1 عند الريل الثاني: طلب واحد معلّق.
  slot = 1;
  assert.equal(begin(), true);
  assert.deepEqual(requests, [reelsInterstitialKey(1, 'r2')]);
  assert.deepEqual(active, { slot: 1, reelId: 'r2' });

  // إعادة الرسم/الطلب المتزامن: لا طلب ثانٍ لنفس المحاولة.
  assert.equal(begin(), false);
  assert.equal(requests.length, 1, 'طلب مكرر قبل انتهاء الأول');

  // المستخدم تجاوز الموضع إلى مقطع آخر قبل اكتمال الطلب.
  currentReel = 'r3';
  assert.equal(reelsInterstitialMoved(active, currentReel), true, 'لم يُكتشف تبدّل المقطع');
  const pending = active;
  const first = inFlight[0];
  assert.ok(first, 'لم يبدأ طلب الإعلان');
  active = null;
  // كما في المكوّن: إلغاء الطلب المعلّق ثم تصفير الموضع.
  activeController?.abort();
  activeController = null;
  finish();
  assert.deepEqual(pending, { slot: 1, reelId: 'r2' });
  assert.equal(slot, null, 'الموضع بقي عالقاً بعد الإلغاء');
  assert.equal(doneCount, 1);

  // اكتمل الطلب الملغى متأخراً: لا ظهور ولا تصفير ثانٍ، ولا إعلان لمقطع آخر.
  first.resolve();
  await flush();
  assert.deepEqual(played, [], 'عُرض إعلان بعد الإلغاء');
  assert.equal(doneCount, 1, 'تصفير مكرر بعد الإلغاء');

  // موضع جديد بعد الإلغاء: طلب جديد لمقطع جديد وحده.
  slot = 2;
  currentReel = 'r4';
  assert.equal(begin(), true);
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[1], reelsInterstitialKey(2, 'r4'));

  const second = inFlight[1];
  assert.ok(second, 'لم يبدأ طلب الإعلان الثاني');
  second.resolve();
  await flush();
  assert.deepEqual(played, ['r4'], 'الإعلان اكتمل لمقطع غير الذي بدأ الطلب من أجله');
  assert.equal(doneCount, 2);
  assert.equal(slot, null);
  assert.equal(active, null);
});
