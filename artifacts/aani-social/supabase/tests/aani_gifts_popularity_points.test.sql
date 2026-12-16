-- =====================================================================
-- اختبار SQL الحقيقي لترحيل نقاط شعبية الهدايا (بعد تطبيقه فعلاً).
--
-- التشغيل (وظيفة aani-gifts-popularity-points-sql في CI، على PostgreSQL مؤقت):
--   supabase/tests/gifts_test_harness.sql
--   -> supabase/migrations/20280103000000_aani_qi_purchases.sql
--   -> supabase/migrations/20261124181406_aani_gifts_popularity_final.sql
--   -> supabase/migrations/20280107000000_aani_wallet_balance_sources.sql
--   -> supabase/tests/harness/aani_gifts_popularity_points_fixture.sql
--   -> supabase/tests/aani_gifts_popularity_points_negative.sh
--   -> supabase/migrations/20280113000000_aani_gifts_popularity_points.sql
--   -> هذا الملف
--
-- يثبت:
--   1) نقاط الشعبية للهدايا الخمس: 10 / 20 / 30 / 40 / 50.
--   2) الأسعار كما هي (5 / 10 / 25 / 50 / 100) والصور وحالة التفعيل لا تتغيّر.
--   3) الإرسال يحفظ النقاط الجديدة في gift_transactions ويخصم السعر الصحيح.
--   4) إجمالي شعبية المستلم يجمع النقاط المحفوظة (150).
--   5) إعادة الإرسال بنفس المفتاح duplicate بلا خصم ثانٍ ولا صف جديد.
-- يعمل داخل معاملة ويُعيد التراجع (rollback)؛ لا Supabase حقيقي ولا شبكة.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 1) النقاط الجديدة والأسعار والصور وحالة التفعيل
-- ---------------------------------------------------------------------
do $$
declare
  v_new integer;
  v_prices integer;
  v_images integer;
  v_inactive integer;
begin
  select count(*) into v_new
  from public.gifts
  where (name, price, popularity_points) in (
    ('وردة', 5, 10),
    ('قلب', 10, 20),
    ('تاج', 25, 30),
    ('جوهرة', 50, 40),
    ('تاج ذهبي', 100, 50)
  );
  if v_new <> 5 then
    raise exception 'FAIL: expected 5 gifts with the new popularity points, found %', v_new;
  end if;

  -- لا هدية قديمة النقاط باقية ولا هدية زائدة أو ناقصة.
  select count(*) into v_prices from public.gifts;
  if v_prices <> 5 then
    raise exception 'FAIL: expected exactly 5 gifts, found %', v_prices;
  end if;

  select count(*) into v_prices
  from public.gifts
  where (name, price) in (
    ('وردة', 5), ('قلب', 10), ('تاج', 25), ('جوهرة', 50), ('تاج ذهبي', 100)
  );
  if v_prices <> 5 then
    raise exception 'FAIL: prices changed (% rows with the original prices)', v_prices;
  end if;

  select count(*) into v_images
  from public.gifts
  where image_url = 'gift-fixture/' || name || '.png';
  if v_images <> 5 then
    raise exception 'FAIL: image_url changed (% rows kept)', v_images;
  end if;

  select count(*) into v_inactive
  from public.gifts where is_active = false;
  if v_inactive <> 1 then
    raise exception 'FAIL: is_active changed (% inactive rows)', v_inactive;
  end if;
  if not exists (select 1 from public.gifts where name = 'تاج' and is_active = false) then
    raise exception 'FAIL: is_active of تاج changed';
  end if;

  raise notice 'PASS: popularity points 10/20/30/40/50 with prices, images and is_active unchanged';
end $$;

-- ---------------------------------------------------------------------
-- 2) الإرسال يحفظ النقاط الجديدة في gift_transactions
-- ---------------------------------------------------------------------
do $$
declare
  v_gift record;
  v_res jsonb;
  v_expected integer;
  v_tx record;
  v_keys text[] := array[]::text[];
  v_sender constant uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  v_recipient constant uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
begin
  -- أُثبت أعلاه أن الترحيل لم يغيّر is_active (تاج ما زالت false). الآن
  -- تُعاد للتفعيل داخل معاملة الاختبار وحدها ليكون الإرسال للهدايا الخمس
  -- ممكناً — والمعاملة تُتراجع في النهاية فلا يتغيّر شيء دائم.
  update public.gifts set is_active = true where name = 'تاج';

  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"}', true);

  for v_gift in
    select id, name, price, popularity_points
    from public.gifts
    order by price
  loop
    v_res := public.aani_send_gift(
      v_sender,
      v_recipient,
      v_gift.id,
      'pop-key-' || v_gift.name
    );
    if (v_res->>'ok')::boolean is not true then
      raise exception 'FAIL: send of % was not ok: %', v_gift.name, v_res;
    end if;
    if (v_res->>'duplicate')::boolean then
      raise exception 'FAIL: first send of % was reported duplicate', v_gift.name;
    end if;
    if (v_res->>'price_paid')::integer <> v_gift.price then
      raise exception 'FAIL: % price_paid % expected %', v_gift.name,
        v_res->>'price_paid', v_gift.price;
    end if;
    if (v_res->>'popularity_points')::integer <> v_gift.popularity_points then
      raise exception 'FAIL: % popularity_points % expected %', v_gift.name,
        v_res->>'popularity_points', v_gift.popularity_points;
    end if;

    select price_paid, popularity_points into v_tx
    from public.gift_transactions where id = (v_res->>'transaction_id')::uuid;
    if v_tx.price_paid <> v_gift.price or v_tx.popularity_points <> v_gift.popularity_points then
      raise exception 'FAIL: % stored price % / points %', v_gift.name,
        v_tx.price_paid, v_tx.popularity_points;
    end if;
    v_keys := array_append(v_keys, v_gift.name);
  end loop;

  if array_length(v_keys, 1) <> 5 then
    raise exception 'FAIL: expected 5 sent gifts, found %', array_length(v_keys, 1);
  end if;

  -- القيم المحفوظة في صفوف المعاملات هي الجديدة بالضبط (10/20/30/40/50).
  select count(*) into v_expected
  from public.gift_transactions t
  join public.gifts g on g.id = t.gift_id
  where (g.name, t.price_paid, t.popularity_points) in (
    ('وردة', 5, 10),
    ('قلب', 10, 20),
    ('تاج', 25, 30),
    ('جوهرة', 50, 40),
    ('تاج ذهبي', 100, 50)
  );
  if v_expected <> 5 then
    raise exception 'FAIL: expected 5 gift_transactions with the new points, found %', v_expected;
  end if;
  if (select count(*) from public.gift_transactions) <> 5 then
    raise exception 'FAIL: expected exactly 5 gift_transactions';
  end if;

  -- إجمالي شعبية المستلم يجمع النقاط المحفوظة (10+20+30+40+50 = 150).
  if public.aani_user_popularity(v_recipient) <> 150 then
    raise exception 'FAIL: recipient popularity %, expected 150',
      public.aani_user_popularity(v_recipient);
  end if;
  -- ولا شعبية للمرسل من الهدايا التي أرسلها.
  if public.aani_user_popularity(v_sender) <> 0 then
    raise exception 'FAIL: sender popularity should stay 0';
  end if;

  -- الخصم بمجموع الأسعار (5+10+25+50+100 = 190) من الرصيد (500 → 310).
  if (select balance from public.user_wallets where user_id = v_sender) <> 310 then
    raise exception 'FAIL: wallet balance %, expected 310',
      (select balance from public.user_wallets where user_id = v_sender);
  end if;
  if (select free_balance from public.user_wallets where user_id = v_sender) <> 310 then
    raise exception 'FAIL: free_balance should be 310';
  end if;

  -- إعادة الإرسال بنفس المفتاح: duplicate بلا خصم ثانٍ ولا صف جديد.
  select id, price, popularity_points into v_gift
  from public.gifts where name = 'تاج ذهبي';
  v_res := public.aani_send_gift(v_sender, v_recipient, v_gift.id, 'pop-key-تاج ذهبي');
  if (v_res->>'duplicate')::boolean is not true then
    raise exception 'FAIL: resend with the same key was not duplicate: %', v_res;
  end if;
  if (v_res->>'popularity_points')::integer <> 50 then
    raise exception 'FAIL: duplicate response points % expected 50', v_res->>'popularity_points';
  end if;
  if (select count(*) from public.gift_transactions) <> 5 then
    raise exception 'FAIL: resend inserted a second transaction';
  end if;
  if (select balance from public.user_wallets where user_id = v_sender) <> 310 then
    raise exception 'FAIL: resend deducted again';
  end if;
  if public.aani_user_popularity(v_recipient) <> 150 then
    raise exception 'FAIL: resend changed the recipient popularity';
  end if;

  raise notice 'PASS: sends stored 10/20/30/40/50 in gift_transactions and popularity sums 150';
end $$;

rollback;
