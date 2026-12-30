-- =====================================================================
-- نقاط شعبية الهدايا الخمس: 10 / 20 / 30 / 40 / 50 نقطة للمستلم.
--
-- - تُحدَّث public.gifts.popularity_points للهدايا الخمس بالاسم بعد التحقق
--   من وجود كل هدية مرة واحدة بالضبط ومن أن سعرها هو السعر الحالي نفسه
--   (5 / 10 / 25 / 50 / 100). لا تُنشأ هدايا جديدة، ولا تتغيّر الأسعار ولا
--   الصور ولا حالة التفعيل ولا أي عمود آخر.
-- - aani_send_gift يقرأ price وpopularity_points من public.gifts عند الإرسال
--   ويكتبهما في gift_transactions، وaani_user_popularity يجمع نقاط المستلم من
--   gift_transactions — فالنقاط الجديدة تُحفظ من الخادم والقاعدة لا من الواجهة.
--   هذا الترحيل يتحقق من ذلك ولا يستبدل الدالتين (لا تغيير في الحماية أو
--   قفل التزامن أو مفتاح منع التكرار أو المحفظة).
-- - آمن على البيانات الحالية: لا يمسّ إلا popularity_points، ويفشل بوضوح إن
--   غابت هدية أو تكرّر اسمها أو تغيّر سعرها بدل تعديل صامت لغير المقصود.
-- - لا يُنفَّذ تلقائياً على الإنتاج: يُطبَّق يدوياً عبر Supabase (Migration).
-- =====================================================================
begin;

do $$
declare
  v_expected constant jsonb := '[
    {"name":"وردة","price":5,"points":10},
    {"name":"قلب","price":10,"points":20},
    {"name":"تاج","price":25,"points":30},
    {"name":"جوهرة","price":50,"points":40},
    {"name":"تاج ذهبي","price":100,"points":50}
  ]'::jsonb;
  v_item jsonb;
  v_count integer;
  v_id uuid;
  v_price integer;
  v_points integer;
  v_send text;
  v_total text;
begin
  -- الهويات المرجعية للدالتين: غيابهما يُوقف الترحيل برسالة واضحة.
  if to_regprocedure('public.aani_send_gift(uuid,uuid,uuid,text)') is null then
    raise exception 'aani_send_gift(uuid,uuid,uuid,text) is missing';
  end if;
  if to_regprocedure('public.aani_user_popularity(uuid)') is null then
    raise exception 'aani_user_popularity(uuid) is missing';
  end if;

  for v_item in select value from jsonb_array_elements(v_expected) loop
    select count(*) into v_count from public.gifts where name = v_item->>'name';
    if v_count <> 1 then
      raise exception 'gift % must exist exactly once (found %)', v_item->>'name', v_count;
    end if;

    select id, price, popularity_points into v_id, v_price, v_points
    from public.gifts
    where name = v_item->>'name';

    if v_price <> (v_item->>'price')::integer then
      raise exception 'gift % price is %, expected % — prices must not change',
        v_item->>'name', v_price, (v_item->>'price')::integer;
    end if;

    -- popularity_points وحدها: price وimage_url وis_active لا تُلمس.
    update public.gifts
    set popularity_points = (v_item->>'points')::integer
    where id = v_id;

    raise notice 'gift % (%): popularity_points % -> %',
      v_item->>'name', v_id, v_points, (v_item->>'points')::integer;
  end loop;

  -- دالة الإرسال تقرأ السعر والنقاط من الجدول (لا قيم ثابتة في الواجهة).
  v_send := pg_get_functiondef('public.aani_send_gift(uuid,uuid,uuid,text)'::regprocedure);
  if position('select price, popularity_points into v_price, v_points from public.gifts' in v_send) = 0 then
    raise exception 'aani_send_gift must select price and popularity_points from public.gifts';
  end if;
  if position('insert into public.gift_transactions (gift_id,sender_id,recipient_id,price_paid,popularity_points' in v_send) = 0 then
    raise exception 'aani_send_gift must store price_paid and popularity_points in gift_transactions';
  end if;

  -- إجمالي الشعبية يُجمع من صفوف المعاملات المحفوظة (بلا حساسية لحالة الأحرف).
  -- قد تكون الدالة مغلَّفة بغلاف فحص التعطيل (20271207000000) الذي يفوّض إلى
  -- نسخة __suspended_impl؛ يُفحص جسم النسخة المنفِّذة فعلياً.
  v_total := pg_get_functiondef('public.aani_user_popularity(uuid)'::regprocedure);
  if position('sum(gt.popularity_points)' in lower(v_total)) = 0
     and v_total ~* 'aani_user_popularity__suspended_impl'
     and to_regprocedure('public.aani_user_popularity__suspended_impl(uuid)') is not null then
    v_total := pg_get_functiondef('public.aani_user_popularity__suspended_impl(uuid)'::regprocedure);
  end if;
  if position('sum(gt.popularity_points)' in lower(v_total)) = 0 then
    raise exception 'aani_user_popularity must sum gift_transactions.popularity_points';
  end if;
end $$;

-- تحقق نهائي بعد التحديث: القيم الخمس الجديدة والأسعار كما هي.
do $$
declare
  v_row record;
  v_count integer;
begin
  select count(*) into v_count
  from public.gifts
  where (name, price, popularity_points) in (
    ('وردة', 5, 10),
    ('قلب', 10, 20),
    ('تاج', 25, 30),
    ('جوهرة', 50, 40),
    ('تاج ذهبي', 100, 50)
  );
  if v_count <> 5 then
    raise exception 'expected 5 updated gifts with the new popularity points, found %', v_count;
  end if;
end $$;

commit;
