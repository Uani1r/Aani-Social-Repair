-- =====================================================================
-- هدية «الأسد الذهبي» — إضافة سجل واحد إلى كتالوج public.gifts.
--
-- البيانات:
--   name = 'الأسد الذهبي'  |  price = 100  |  popularity_points = 200
--   is_active = true       |  image_url = null (الرسم مكوّن SVG متحرك)
--
-- - مستقل عن باقي الترحيلات: لا يعدّل ولا يحذف أي هدية موجودة، ولا يغيّر
--   أسعارها أو نقاطها أو صورها أو حالة تفعيلها.
-- - آمن لإعادة التطبيق:
--     * غير موجودة → تُدرج بالقيم المحددة.
--     * موجودة بالقيم نفسها → لا تغيير.
--     * موجودة بقيم مختلفة → يتوقف الترحيل برسالة خطأ واضحة بلا تعديل صامت.
--     * مكررة بالاسم → يتوقف الترحيل برسالة خطأ واضحة.
-- - الرقم 20280127000000 أحدث من كل ترحيلات المستودع (أعلى رقم: 20280126000000)
--   وغير مستخدم، فلا تعارض في إصدار الترحيل.
-- - لا يُطبَّق تلقائياً على الإنتاج: يُطبَّق يدوياً عبر Supabase (Migration).
--
-- ملاحظة الإرسال: aani_send_gift الحالية (20280115000000) تقرأ price
-- وpopularity_points من سجل الهدية نفسه في public.gifts؛ لذلك خصم 100 عملة
-- للمستخدم العادي وتسجيل price_paid=100 وإضافة 200 نقطة للمستلم تعمل تلقائياً،
-- ومسار الهدايا المجانية (aani_can_send_gifts_free) يبقى كما هو بلا خصم.
-- =====================================================================
begin;

do $$
declare
  v_gift public.gifts%rowtype;
  v_count integer;
begin
  if to_regclass('public.gifts') is null then
    raise exception 'public.gifts table is missing';
  end if;

  select count(*) into v_count
  from public.gifts
  where name = 'الأسد الذهبي';

  if v_count > 1 then
    raise exception 'gift «الأسد الذهبي» must exist at most once (found %)', v_count;
  end if;

  if v_count = 0 then
    insert into public.gifts (name, price, popularity_points, image_url, is_active)
    values ('الأسد الذهبي', 100, 200, null, true);
    raise notice 'inserted gift «الأسد الذهبي» (price 100, popularity_points 200, active)';
  else
    select * into v_gift
    from public.gifts
    where name = 'الأسد الذهبي';

    if v_gift.price <> 100
       or v_gift.popularity_points <> 200
       or v_gift.is_active is not true
       or v_gift.image_url is not null then
      raise exception
        'gift «الأسد الذهبي» already exists with different values (price=%, popularity_points=%, is_active=%, image_url=%); expected price=100, popularity_points=200, is_active=true, image_url=null. Refusing to modify the existing gift.',
        v_gift.price, v_gift.popularity_points, v_gift.is_active, v_gift.image_url;
    end if;

    raise notice 'gift «الأسد الذهبي» already exists with expected values — no change';
  end if;
end $$;

-- تحقق نهائي: السجل الواحد موجود بالقيم المطلوبة وحالة نشطة وبلا صورة نصية.
do $$
declare
  v_gift public.gifts%rowtype;
  v_count integer;
begin
  select count(*) into v_count from public.gifts where name = 'الأسد الذهبي';
  if v_count <> 1 then
    raise exception 'gift «الأسد الذهبي» must exist exactly once after migration (found %)', v_count;
  end if;

  select * into v_gift from public.gifts where name = 'الأسد الذهبي';
  if v_gift.price <> 100 then
    raise exception 'gift «الأسد الذهبي» price is %, expected 100', v_gift.price;
  end if;
  if v_gift.popularity_points <> 200 then
    raise exception 'gift «الأسد الذهبي» popularity_points is %, expected 200', v_gift.popularity_points;
  end if;
  if v_gift.is_active is not true then
    raise exception 'gift «الأسد الذهبي» must be active';
  end if;
  if v_gift.image_url is not null then
    raise exception 'gift «الأسد الذهبي» image_url must stay null (rendered by GoldenLionGiftAnimation)';
  end if;
end $$;

commit;
