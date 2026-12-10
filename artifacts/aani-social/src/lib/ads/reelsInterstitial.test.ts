/**
 * اختبار إعلان Reels (Interstitial بين المقاطع) — نقي بلا SDK ولا شبكة.
 *
 * يثبت:
 *  1. لا إعلان قبل أول ريل ولا على شريحة بلا معرّف ريل.
 *  2. الإعلان يقع عند الشريحة التي تلي موضعاً مخططاً فقط (بين مقطعين).
 *  3. المفتاح يعتمد على معرّف الريل لا رقم الفهرس (استقرار عند إعادة الترتيب).
 *  4. البوّابة تسمح بإعلان واحد لكل موضع/ريل في الجلسة، وتُصفَّر بجلسة جديدة.
 *  5. لا إعلان عند فهرس غير صالح أو قائمة مواضع فارغة.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createReelsInterstitialGate,
  reelsInterstitialKey,
  reelsInterstitialSlot,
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
