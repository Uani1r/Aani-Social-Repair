-- =====================================================================
-- هدية «باقة ورد» — إضافة سجل واحد إلى كتالوج public.gifts.
--
-- البيانات:
--   name = 'باقة ورد'  |  price = 100  |  popularity_points = 200
--   is_active = true   |  image_url = null (لا HTML ولا JavaScript)
--
-- - مستقل عن باقي الترحيلات: لا يعدّل ولا يحذف أي هدية موجودة، ولا يغيّر
--   أسعارها أو نقاطها أو صورها أو حالة تفعيلها.
-- - آمن لإعادة التشغيل: يُدرج السجل فقط إذا لم تكن هدية بالاسم نفسه موجودة،
--   فلا يُنشئ نسخاً مكررة عند تطبيقه مرة ثانية.
-- - الرقم 20280126000000 أحدث من كل ترحيلات المستودع (أعلى رقم: 20280125000000)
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
  v_count integer;
begin
  if to_regclass('public.gifts') is null then
    raise exception 'public.gifts table is missing';
  end if;

  select count(*) into v_count
  from public.gifts
  where name = 'باقة ورد';

  if v_count > 1 then
    raise exception 'gift باقة ورد must exist at most once (found %)', v_count;
  end if;

  if v_count = 0 then
    insert into public.gifts (name, price, popularity_points, image_url, is_active)
    values ('باقة ورد', 100, 200, null, true);
    raise notice 'inserted gift باقة ورد (price 100, popularity_points 200, active)';
  else
    raise notice 'gift باقة ورد already exists — no duplicate created';
  end if;
end $$;

-- تحقق نهائي: السجل الواحد موجود بالقيم المطلوبة وحالة نشطة وبلا صورة نصية.
do $$
declare
  v_gift public.gifts%rowtype;
  v_count integer;
begin
  select count(*) into v_count from public.gifts where name = 'باقة ورد';
  if v_count <> 1 then
    raise exception 'gift باقة ورد must exist exactly once after migration (found %)', v_count;
  end if;

  select * into v_gift from public.gifts where name = 'باقة ورد';
  if v_gift.price <> 100 then
    raise exception 'gift باقة ورد price is %, expected 100', v_gift.price;
  end if;
  if v_gift.popularity_points <> 200 then
    raise exception 'gift باقة ورد popularity_points is %, expected 200', v_gift.popularity_points;
  end if;
  if v_gift.is_active is not true then
    raise exception 'gift باقة ورد must be active';
  end if;
  if v_gift.image_url is not null then
    raise exception 'gift باقة ورد image_url must stay null (no HTML/JavaScript)';
  end if;
end $$;

commit;
