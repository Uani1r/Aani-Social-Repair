-- اختبار هدية «باقة ورد» (20280126000000).
-- يُشغَّل بعد: aani_admin_free_gifts_schema + RBAC + admin actions + permission
-- management + problem reports + Qi + gifts + wallet sources + admin free gifts
-- + admin gifts grant delegation + ترحيل «باقة ورد» (يُطبَّق مرتين لإثبات
-- عدم التكرار). لا Supabase حقيقي ولا شبكة.
--
-- تنظيف fixture الاختبار: اختبار الهدايا المجانية (aani_admin_free_gifts.test.sql)
-- يُدرج هدية اختبار ثابتة (id 55555555-5555-5555-5555-555555555555،
-- name TEST_GIFT، price 10، popularity_points 7، active) ولا يحذفها بعده،
-- فتبقى في قاعدة الاختبار نفسها كهدية سابعة بسعر 10 وتدخل في ترتيب الكتالوج.
-- هذه بيانات اختبار غير مقصودة وليست جزءاً من كتالوج الإنتاج (الذي يضم
-- الهدايا الخمس الأصلية + باقة ورد فقط). نحذفها هنا في قاعدة الاختبار وحدها
-- قبل قياس الكتالوج والترتيب، دون تعديل أي هدية حقيقية. الحذف يتالي تلقائياً
-- معاملات TEST_GIFT من اختبار الهدايا المجانية (gift_id ON DELETE CASCADE).

\set ON_ERROR_STOP on

grant select, insert, update on public.user_wallets to authenticated;
grant select on public.gift_transactions to authenticated;
grant select on public.aani_wallet_ledger to authenticated;

delete from public.gifts
where id = '55555555-5555-5555-5555-555555555555'
  and name = 'TEST_GIFT';

-- ---------------------------------------------------------------------
-- 1) الهدية في الكتالوج: الاسم والسعر والنقاط والتفعيل، وبلا تكرار،
--    والهدايا الخمس السابقة باقية وترتيبها لم يتغيّر.
-- ---------------------------------------------------------------------
do $$
declare
  v_gift public.gifts%rowtype;
  v_count integer;
  v_existing integer;
  v_ordered text[];
begin
  select count(*) into v_count from public.gifts where name = 'باقة ورد';
  if v_count <> 1 then
    raise exception 'FAIL: expected exactly one باقة ورد after re-applying migration, found %', v_count;
  end if;

  select * into v_gift from public.gifts where name = 'باقة ورد';
  if v_gift.price <> 100 then
    raise exception 'FAIL: باقة ورد price %, expected 100', v_gift.price;
  end if;
  if v_gift.popularity_points <> 200 then
    raise exception 'FAIL: باقة ورد popularity_points %, expected 200', v_gift.popularity_points;
  end if;
  if v_gift.is_active is not true then
    raise exception 'FAIL: باقة ورد must be active';
  end if;
  if v_gift.image_url is not null then
    raise exception 'FAIL: باقة ورد image_url must be null (no HTML/JavaScript)';
  end if;

  -- الهدايا الخمس السابقة موجودة بأسعارها وحالتها ولم تُحذف أو تُستبدل.
  select count(*) into v_existing
  from public.gifts
  where (name, price, is_active) in (
    ('وردة', 5, true),
    ('قلب', 10, true),
    ('تاج', 25, true),
    ('جوهرة', 50, true),
    ('تاج ذهبي', 100, true)
  );
  if v_existing <> 5 then
    raise exception 'FAIL: existing five gifts changed (found % intact)', v_existing;
  end if;
  if (select count(*) from public.gifts) <> 6 then
    raise exception 'FAIL: expected 6 gifts in catalog, found %',
      (select count(*) from public.gifts);
  end if;

  -- ترتيب الكتالوج النشط (السعر تصاعدياً ثم الأقدم إنشاءً): الخانة السادسة
  -- هي «باقة ورد» بعد كل الهدايا الأقل أو المساوية سعراً.
  select array_agg(name order by price asc, created_at asc)
  into v_ordered
  from public.gifts
  where is_active = true;

  if array_length(v_ordered, 1) <> 6 then
    raise exception 'FAIL: expected 6 active gifts for the grid, found %', array_length(v_ordered, 1);
  end if;
  if v_ordered[1] <> 'وردة' or v_ordered[2] <> 'قلب' or v_ordered[3] <> 'تاج'
     or v_ordered[4] <> 'جوهرة' or v_ordered[5] <> 'تاج ذهبي' then
    raise exception 'FAIL: existing gift order changed: %', v_ordered;
  end if;
  if v_ordered[6] <> 'باقة ورد' then
    raise exception 'FAIL: slot 6 must be باقة ورد, found %', v_ordered[6];
  end if;

  raise notice 'PASS: باقة ورد exists once (100 / 200 / active / null image), existing gifts kept, slot 6';
end $$;

-- ---------------------------------------------------------------------
-- 2) إرسال مدفوع: خصم 100 عملة، تسجيل price_paid=100، إضافة 200 نقطة،
--    معاملة في gift_transactions، ومنع الخصم المكرر (idempotency).
-- ---------------------------------------------------------------------
insert into public.user_wallets (user_id, free_balance, legacy_balance, paid_balance, balance)
values ('a0000000-0000-0000-0000-000000000004', 500, 0, 0, 500)
on conflict (user_id) do update
set free_balance = 500, legacy_balance = 0, paid_balance = 0, balance = 500;

select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000004"}', false);
set role authenticated;
do $$
declare
  v_gift_id uuid;
  v_res jsonb;
  v_dup jsonb;
  v_before integer;
  v_after integer;
  v_popularity_before integer;
  v_popularity_after integer;
  v_tx public.gift_transactions%rowtype;
begin
  if public.aani_can_send_gifts_free() then
    raise exception 'FAIL: normal user must not be eligible for free gifts';
  end if;

  select id into v_gift_id from public.gifts where name = 'باقة ورد';

  select balance into v_before from public.user_wallets
  where user_id = 'a0000000-0000-0000-0000-000000000004';
  select public.aani_user_popularity('a0000000-0000-0000-0000-000000000005')
  into v_popularity_before;

  v_res := public.aani_send_gift(
    'a0000000-0000-0000-0000-000000000004',
    'a0000000-0000-0000-0000-000000000005',
    v_gift_id,
    'bouquet-paid-1'
  );

  if (v_res->>'ok')::boolean is not true then
    raise exception 'FAIL: paid send not ok: %', v_res;
  end if;
  if (v_res->>'duplicate')::boolean then
    raise exception 'FAIL: first paid send was reported duplicate';
  end if;
  if (v_res->>'price_paid')::integer <> 100 then
    raise exception 'FAIL: price_paid %, expected 100', v_res->>'price_paid';
  end if;
  if (v_res->>'popularity_points')::integer <> 200 then
    raise exception 'FAIL: popularity_points %, expected 200', v_res->>'popularity_points';
  end if;
  if (v_res->>'total_deducted')::integer <> 100 then
    raise exception 'FAIL: total_deducted %, expected 100', v_res->>'total_deducted';
  end if;

  select balance into v_after from public.user_wallets
  where user_id = 'a0000000-0000-0000-0000-000000000004';
  if v_after <> v_before - 100 then
    raise exception 'FAIL: balance % -> %, expected deduction of 100', v_before, v_after;
  end if;

  select * into v_tx from public.gift_transactions
  where id = (v_res->>'transaction_id')::uuid;
  if v_tx.gift_id <> v_gift_id or v_tx.price_paid <> 100 or v_tx.popularity_points <> 200 then
    raise exception 'FAIL: gift_transactions row mismatch: gift %, price %, points %',
      v_tx.gift_id, v_tx.price_paid, v_tx.popularity_points;
  end if;
  if v_tx.sender_id <> 'a0000000-0000-0000-0000-000000000004'
     or v_tx.recipient_id <> 'a0000000-0000-0000-0000-000000000005' then
    raise exception 'FAIL: gift_transactions sender/recipient mismatch';
  end if;

  select public.aani_user_popularity('a0000000-0000-0000-0000-000000000005')
  into v_popularity_after;
  if v_popularity_after <> v_popularity_before + 200 then
    raise exception 'FAIL: recipient popularity % -> %, expected +200',
      v_popularity_before, v_popularity_after;
  end if;

  -- إعادة الإرسال بنفس المفتاح: duplicate بلا خصم ثانٍ ولا صف أو نقاط إضافية.
  v_dup := public.aani_send_gift(
    'a0000000-0000-0000-0000-000000000004',
    'a0000000-0000-0000-0000-000000000005',
    v_gift_id,
    'bouquet-paid-1'
  );
  if (v_dup->>'duplicate')::boolean is not true then
    raise exception 'FAIL: resend with same key was not duplicate: %', v_dup;
  end if;
  if (select balance from public.user_wallets where user_id = 'a0000000-0000-0000-0000-000000000004') <> v_after then
    raise exception 'FAIL: duplicate send deducted the wallet again';
  end if;
  if (select count(*) from public.gift_transactions where idempotency_key = 'bouquet-paid-1') <> 1 then
    raise exception 'FAIL: duplicate send inserted a second transaction';
  end if;
  if public.aani_user_popularity('a0000000-0000-0000-0000-000000000005') <> v_popularity_after then
    raise exception 'FAIL: duplicate send changed recipient popularity';
  end if;

  raise notice 'PASS: paid send deducts 100, records price_paid 100 and adds 200 popularity, idempotent';
end $$;
reset role;
select set_config('request.jwt.claims', '{}', false);

-- ---------------------------------------------------------------------
-- 3) إرسال مجاني لصاحب صلاحية الهدايا المجانية: لا خصم، price_paid=0،
--    ونقاط المستلم كاملة (200).
-- ---------------------------------------------------------------------
insert into public.user_wallets (user_id, free_balance, legacy_balance, paid_balance, balance)
values ('a0000000-0000-0000-0000-000000000002', 50, 0, 0, 50)
on conflict (user_id) do update
set free_balance = 50, legacy_balance = 0, paid_balance = 0, balance = 50;

select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000002"}', false);
set role authenticated;
do $$
declare
  v_gift_id uuid;
  v_res jsonb;
  v_before integer;
  v_after integer;
  v_popularity_before integer;
  v_popularity_after integer;
  v_tx public.gift_transactions%rowtype;
begin
  if not public.aani_can_send_gifts_free() then
    raise exception 'FAIL: admin account should be eligible for free gifts';
  end if;

  select id into v_gift_id from public.gifts where name = 'باقة ورد';

  select balance into v_before from public.user_wallets
  where user_id = 'a0000000-0000-0000-0000-000000000002';
  select public.aani_user_popularity('a0000000-0000-0000-0000-000000000005')
  into v_popularity_before;

  v_res := public.aani_send_gift(
    'a0000000-0000-0000-0000-000000000002',
    'a0000000-0000-0000-0000-000000000005',
    v_gift_id,
    'bouquet-free-1'
  );

  if (v_res->>'ok')::boolean is not true then
    raise exception 'FAIL: free send not ok: %', v_res;
  end if;
  if (v_res->>'price_paid')::integer <> 0 then
    raise exception 'FAIL: free send price_paid %, expected 0', v_res->>'price_paid';
  end if;
  if (v_res->>'total_deducted')::integer <> 0 then
    raise exception 'FAIL: free send total_deducted %, expected 0', v_res->>'total_deducted';
  end if;
  if (v_res->>'popularity_points')::integer <> 200 then
    raise exception 'FAIL: free send popularity_points %, expected 200', v_res->>'popularity_points';
  end if;

  select balance into v_after from public.user_wallets
  where user_id = 'a0000000-0000-0000-0000-000000000002';
  if v_after is distinct from v_before then
    raise exception 'FAIL: free send changed the wallet (% -> %)', v_before, v_after;
  end if;

  select * into v_tx from public.gift_transactions
  where id = (v_res->>'transaction_id')::uuid;
  if v_tx.price_paid <> 0 or v_tx.popularity_points <> 200 then
    raise exception 'FAIL: free gift_transactions row mismatch: price %, points %',
      v_tx.price_paid, v_tx.popularity_points;
  end if;

  select public.aani_user_popularity('a0000000-0000-0000-0000-000000000005')
  into v_popularity_after;
  if v_popularity_after <> v_popularity_before + 200 then
    raise exception 'FAIL: free send popularity % -> %, expected +200',
      v_popularity_before, v_popularity_after;
  end if;

  raise notice 'PASS: free send does not deduct balance and adds 200 popularity';
end $$;
reset role;
select set_config('request.jwt.claims', '{}', false);
