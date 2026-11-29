import assert from 'node:assert/strict';
import test from 'node:test';

import {
  BANNER_LIMIT,
  BANNER_TTL_MS,
  bannerInitial,
  bannerItems,
  mergeBannerItems,
  openNotificationBanner,
  pruneBannerItems,
  resetNotificationBanners,
  showNotificationBanner,
  type BannerItem,
} from './notificationBanner';

/**
 * بطاقة الإشعار داخل التطبيق: التجميع بمعرّف صاحب الحدث لا باسمه، ولا تجميع
 * بلا هوية، ولا تكرار للحدث نفسه، وعدّاد حقيقي، وسقف وتقليم.
 */

const notice = (id: string, actorId: string, actorName: string, body: string, at: number) => ({
  id,
  actorId,
  actorName,
  body,
  createdAt: at,
});

test('الحدث نفسه لا يُعرض مرتين في البطاقة', () => {
  const first = mergeBannerItems([], notice('n-1', 'actor-1', 'محمد', 'أعجب بمنشورك', 1_000));
  const second = mergeBannerItems(first, notice('n-1', 'actor-1', 'محمد', 'أعجب بمنشورك', 1_100));
  assert.equal(second.length, 1, 'بطاقة واحدة');
  assert.deepEqual(second[0].ids, ['n-1'], 'لا يُضاف المعرّف نفسه');
  assert.equal(second[0].count, 1, 'العدّاد لا يزيد للحدث نفسه');
});

test('أحداث الشخص نفسه المتقاربة تُجمع بعدّاد حقيقي', () => {
  const first = mergeBannerItems([], notice('n-1', 'actor-1', 'محمد', 'أعجب بمنشورك', 1_000));
  const grouped = mergeBannerItems(first, notice('n-2', 'actor-1', 'محمد', 'علّق على منشورك', 2_500));
  assert.equal(grouped.length, 1, 'بطاقة واحدة للشخص نفسه');
  assert.equal(grouped[0].count, 2, 'العدّاد يعكس حدثين فعلاً');
  assert.equal(grouped[0].body, 'علّق على منشورك', 'النص يعرض أحدث فعل');
  assert.deepEqual(grouped[0].ids, ['n-1', 'n-2'], 'كل المعرّفات محفوظة لمنع التكرار');
});

test('حسابان مختلفان لهما الاسم نفسه لا يُدمجان', () => {
  const first = mergeBannerItems([], notice('n-1', 'actor-1', 'محمد', 'أعجب بمنشورك', 1_000));
  const second = mergeBannerItems(first, notice('n-2', 'actor-2', 'محمد', 'أعجب بمنشورك', 1_100));
  assert.equal(second.length, 2, 'بطاقتان لاسمين متطابقين لكن حسابين مختلفين');
  assert.equal(second[0].actorId, 'actor-2', 'الأحدث أولاً');
  assert.equal(second[0].count, 1);
  assert.equal(second[1].count, 1);
});

test('أصحاب الهوية المفقودة لا يُجمعون أبداً', () => {
  const first = mergeBannerItems([], notice('n-1', '', '', 'أعجب بمنشورك', 1_000));
  const second = mergeBannerItems(first, notice('n-2', '', '', 'علق على منشورك', 1_100));
  const third = mergeBannerItems(second, notice('n-3', '', '', 'بدأ بمتابعتك', 1_200));
  assert.equal(third.length, 3, 'كل حدث بلا معرّف فاعل بطاقة مستقلة');
  assert(third.every(item => item.actorId === ''), 'لا يُخترع معرّف');
  assert(third.every(item => item.count === 1), 'لا عدّاد بلا هوية');
});

test('أحداث بعد نافذة التجميع تبقى بطاقة مستقلة', () => {
  const first = mergeBannerItems([], notice('n-1', 'actor-1', 'محمد', 'أعجب بمنشورك', 1_000));
  const later = mergeBannerItems(first, notice('n-2', 'actor-1', 'محمد', 'علق على منشورك', 20_000));
  assert.equal(later.length, 2, 'خارج النافذة لا تجميع');
  assert.equal(later[0].count, 1);
});

test('السقف يُسقط الأقدم ويُبقي الأحدث', () => {
  let items: BannerItem[] = [];
  for (let index = 0; index < BANNER_LIMIT + 3; index += 1) {
    items = mergeBannerItems(
      items,
      notice(`n-${index}`, `actor-${index}`, `actor-${index}`, 'أعجب بمنشورك', 1_000 + index),
    );
  }
  assert.equal(items.length, BANNER_LIMIT, 'لا تتراكم البطاقات');
  assert.equal(items[0].id, `n-${BANNER_LIMIT + 2}`, 'الأحدث في المقدمة');
});

test('التقليم بالعمر وتجاهل معرّف فارغ', () => {
  const items = mergeBannerItems([], notice('n-1', 'actor-1', 'محمد', 'أعجب بمنشورك', 1_000));
  assert.equal(pruneBannerItems(items, 1_000 + BANNER_TTL_MS - 1).length, 1, 'داخل العمر');
  assert.equal(pruneBannerItems(items, 1_000 + BANNER_TTL_MS + 1).length, 0, 'بعد العمر');

  const ignored = mergeBannerItems(items, notice('', 'actor-1', 'محمد', 'أعجب بمنشورك', 1_200));
  assert.equal(ignored.length, 1, 'بلا معرّف حدث لا تُضاف بطاقة');
});

test('الحرف الأول لأيقونة الاسم', () => {
  assert.equal(bannerInitial('محمد'), 'م');
  assert.equal(bannerInitial('  سارة '), 'س');
  assert.equal(bannerInitial(''), 'آ', 'بلا اسم: حرف واضح لا فراغ');
});


test('تبديل الحساب يمسح بطاقات الحساب السابق ومؤشرات ضغطها', () => {
  resetNotificationBanners();
  let opened = '';

  showNotificationBanner(
    { id: 'n-1', actorId: 'actor-1', actorName: 'محمد', body: 'أعجب بمنشورك', createdAt: 1_000 },
    () => { opened = 'actor-1'; },
  );
  assert.equal(bannerItems().length, 1, 'بطاقة الحساب الأول');

  // مفتاح الحساب تغيّر (خروج أو دخول حساب آخر): يُمسح المخزن كاملاً.
  resetNotificationBanners();
  assert.equal(bannerItems().length, 0, 'لا بطاقة لحساب سابق');

  // الضغط على معرّف الحساب السابق بعد المسح لا ينفّذ وجهته.
  openNotificationBanner('n-1');
  assert.equal(opened, '', 'لا فتح بوجهة الحساب السابق');

  // بطاقة الحساب الجديد تُعرض وحدها، ولا تُجمع مع بطاقة الحساب السابق.
  showNotificationBanner(
    { id: 'n-2', actorId: 'actor-2', actorName: 'سارة', body: 'بدأ بمتابعتك', createdAt: 2_000 },
    () => { opened = 'actor-2'; },
  );
  assert.equal(bannerItems().length, 1, 'بطاقة واحدة للحساب الجديد');
  assert.equal(bannerItems()[0].actorId, 'actor-2', 'هوية الحساب الجديد');
  openNotificationBanner('n-2');
  assert.equal(opened, 'actor-2', 'وجهة الحساب الجديد');

  resetNotificationBanners();
});
