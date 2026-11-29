import assert from 'node:assert/strict';
import test from 'node:test';

import {
  BANNER_LIMIT,
  BANNER_TTL_MS,
  bannerInitial,
  mergeBannerItems,
  pruneBannerItems,
  type BannerItem,
} from './notificationBanner';

/**
 * بطاقة الإشعار داخل التطبيق: لا تكرار للحدث نفسه، وتجميع حقيقي بأسماء
 * الأشخاص، وعدّاد صادق، وسقف عدد، وتقليم بالعمر.
 */

const notice = (id: string, actorName: string, body: string, at: number) => ({
  id,
  actorName,
  body,
  createdAt: at,
});

test('الحدث نفسه لا يُعرض مرتين في البطاقة', () => {
  const first = mergeBannerItems([], notice('n-1', 'محمد', 'أعجب بمنشورك', 1_000));
  const second = mergeBannerItems(first, notice('n-1', 'محمد', 'أعجب بمنشورك', 1_100));
  assert.equal(second.length, 1, 'بطاقة واحدة');
  assert.deepEqual(second[0].ids, ['n-1'], 'لا يُضاف المعرّف نفسه');
  assert.equal(second[0].count, 1, 'العدّاد لا يزيد للحدث نفسه');
});

test('أحداث الشخص نفسه المتقاربة تُجمع بعدّاد حقيقي', () => {
  const first = mergeBannerItems([], notice('n-1', 'محمد', 'أعجب بمنشورك', 1_000));
  const grouped = mergeBannerItems(first, notice('n-2', 'محمد', 'علّق على منشورك', 2_500));
  assert.equal(grouped.length, 1, 'بطاقة واحدة للشخص نفسه');
  assert.equal(grouped[0].count, 2, 'العدّاد يعكس حدثين فعلاً');
  assert.equal(grouped[0].body, 'علّق على منشورك', 'النص يعرض أحدث فعل');
  assert.deepEqual(grouped[0].ids, ['n-1', 'n-2'], 'كل المعرّفات محفوظة لمنع التكرار');
});

test('أشخاص مختلفون لا يُدمجون أبداً', () => {
  const first = mergeBannerItems([], notice('n-1', 'محمد', 'أعجب بمنشورك', 1_000));
  const second = mergeBannerItems(first, notice('n-2', 'سارة', 'بدأت بمتابعتك', 1_100));
  assert.equal(second.length, 2, 'بطاقتان');
  assert.equal(second[0].actorName, 'سارة', 'الأحدث أولاً');
  assert.equal(second[0].count, 1);
});

test('أحداث الشخص نفسه بعد نافذة التجميع تبقى بطاقة مستقلة', () => {
  const first = mergeBannerItems([], notice('n-1', 'محمد', 'أعجب بمنشورك', 1_000));
  const later = mergeBannerItems(first, notice('n-2', 'محمد', 'علّق على منشورك', 20_000));
  assert.equal(later.length, 2, 'خارج النافذة لا تجميع');
  assert.equal(later[0].count, 1);
});

test('السقف يُسقط الأقدم ويُبقي الأحدث', () => {
  let items: BannerItem[] = [];
  for (let index = 0; index < BANNER_LIMIT + 3; index += 1) {
    items = mergeBannerItems(items, notice(`n-${index}`, `actor-${index}`, 'أعجب بمنشورك', 1_000 + index));
  }
  assert.equal(items.length, BANNER_LIMIT, 'لا تتراكم البطاقات');
  assert.equal(items[0].id, `n-${BANNER_LIMIT + 2}`, 'الأحدث في المقدمة');
});

test('التقليم بالعمر وتجاهل معرّف فارغ', () => {
  const items = mergeBannerItems([], notice('n-1', 'محمد', 'أعجب بمنشورك', 1_000));
  assert.equal(pruneBannerItems(items, 1_000 + BANNER_TTL_MS - 1).length, 1, 'داخل العمر');
  assert.equal(pruneBannerItems(items, 1_000 + BANNER_TTL_MS + 1).length, 0, 'بعد العمر');

  const ignored = mergeBannerItems(items, notice('', 'محمد', 'أعجب بمنشورك', 1_200));
  assert.equal(ignored.length, 1, 'بلا معرّف لا تُضاف بطاقة');
});

test('الحرف الأول لأيقونة الاسم', () => {
  assert.equal(bannerInitial('محمد'), 'م');
  assert.equal(bannerInitial('  سارة '), 'س');
  assert.equal(bannerInitial(''), 'آ', 'بلا اسم: حرف واضح لا فراغ');
});
