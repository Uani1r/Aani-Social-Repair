/**
 * اختبار إعلان Reels الأصلي داخل التسلسل — نقي بلا SDK ولا شبكة.
 *
 * يثبت:
 *  1. مفتاح الشريحة ثابت للموضع المنطقي (لا للفهرس)، ويُرفض المفتاح الفارغ.
 *  2. الشريحة تُجهَّز عند اقترابها (هي أو التالية) لا وهي بعيدة، والفهرس
 *     غير الصالح لا يُجهّز شيئاً.
 *  3. منطقة العرض مقصوصة على نافذة العرض: لا إعلان خارج الشاشة ولا بارتفاع
 *     سالب، والشريحة الخارجة تماماً تعطي مساحة صفرية (فتُخفى).
 *  4. لقطة التمرير (androidScrollSnapshot) على Android وحده، فلا تغيير على iOS.
 *  5. سبب تعليق الفيديو خاص بإعلان الريلز، فلا يتعارض مع بقية الأسباب.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  REELS_AD_FEED_ID,
  REELS_AD_SUSPENSION,
  clipToViewport,
  reelsAdNear,
  reelsAdSlotKey,
  usesScrollSnapshot,
} from './reelsNativeAd';

test('مفتاح الشريحة ثابت للموضع المنطقي لا للفهرس', () => {
  assert.equal(reelsAdSlotKey('reels:3:12'), 'aani-reels-reels:3:12');
  // نفس الموضع يعطي المفتاح نفسه بعد إعادة الرسم.
  assert.equal(reelsAdSlotKey('reels:3:12'), reelsAdSlotKey(' reels:3:12 '));
  // موضع آخر يعطي مفتاحاً آخر، فلا يختلط إعلانان.
  assert.notEqual(reelsAdSlotKey('reels:3:12'), reelsAdSlotKey('reels:7:12'));
  // مفتاح فارغ لا يُنشئ شريحة.
  assert.equal(reelsAdSlotKey('   '), '');
  assert.equal(reelsAdSlotKey(''), '');
});

test('التجهيز عند اقتراب الشريحة فقط: الظاهرة أو التالية', () => {
  assert.equal(reelsAdNear(0, 0), true, 'الشريحة الظاهرة');
  assert.equal(reelsAdNear(0, 1), true, 'الشريحة التالية');
  assert.equal(reelsAdNear(0, 2), false, 'شريحة بعيدة');
  assert.equal(reelsAdNear(3, 2), false, 'السابقة لا تُجهَّز من نفسها');
  assert.equal(reelsAdNear(3, 3), true);
  assert.equal(reelsAdNear(3, 4), true);
  // فهرس غير صالح لا يُجهّز شيئاً.
  assert.equal(reelsAdNear(Number.NaN, 0), false);
  assert.equal(reelsAdNear(0, Number.NaN), false);
  assert.equal(reelsAdNear(-1, 0), false);
  // الأعداد العشرية تُقرَّب لفهرس صحيح (لا شريحة عائمة).
  assert.equal(reelsAdNear(1.4, 1), true);
});

test('منطقة العرض مقصوصة على نافذة العرض الفعلية', () => {
  // شريحة تملأ الشاشة: نفس النافذة.
  assert.deepEqual(
    clipToViewport({ left: 0, top: 0, width: 390, height: 844 }, { width: 390, height: 844 }),
    { x: 0, y: 0, width: 390, height: 844 },
  );
  // شريحة أعلاها فوق الشاشة: تُقصّ إلى الجزء الظاهر.
  assert.deepEqual(
    clipToViewport({ left: 0, top: -200, width: 390, height: 844 }, { width: 390, height: 844 }),
    { x: 0, y: 0, width: 390, height: 644 },
  );
  // شريحة أسفل الشاشة: تُقصّ إلى الجزء الظاهر.
  assert.deepEqual(
    clipToViewport({ left: 0, top: 700, width: 390, height: 844 }, { width: 390, height: 844 }),
    { x: 0, y: 700, width: 390, height: 144 },
  );
  // شريحة خارج الشاشة تماماً: مساحة صفرية (فيُخفى الإعلان لا يُرسم فوق غيره).
  assert.deepEqual(
    clipToViewport({ left: 0, top: 1000, width: 390, height: 844 }, { width: 390, height: 844 }),
    { x: 0, y: 844, width: 390, height: 0 },
  );
  assert.deepEqual(
    clipToViewport({ left: 0, top: -900, width: 390, height: 844 }, { width: 390, height: 844 }),
    { x: 0, y: 0, width: 390, height: 0 },
  );
});

test('لقطة التمرير على Android وحده، ولا تغيير على iOS أو الويب', () => {
  assert.equal(usesScrollSnapshot('android'), true);
  assert.equal(usesScrollSnapshot('ios'), false);
  assert.equal(usesScrollSnapshot(null), false);
});

test('معرّفات إعلان الريلز مستقلة عن تدفق Feed', () => {
  // تدفق مستقل: مدير الريلز لا يشارك مدير التدفق.
  assert.equal(REELS_AD_FEED_ID, 'aani-reels');
  assert.notEqual(REELS_AD_FEED_ID, 'aani-home_feed');
  // سبب تعليق خاص بإعلان الريلز، فلا يتعارض مع أسباب أخرى.
  assert.equal(REELS_AD_SUSPENSION, 'reels-ad');
  assert.notEqual(REELS_AD_SUSPENSION, 'reels-interstitial');
});
