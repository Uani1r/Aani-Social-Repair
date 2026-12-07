-- =====================================================================
-- اختبار SQL لمصادر أرصدة المحفظة (free / legacy / paid) وإرسال الهدايا.
--
-- التشغيل (وظيفة aani-wallet-sources-sql في CI، على PostgreSQL مؤقت):
--   supabase/tests/gifts_test_harness.sql
--   -> supabase/migrations/20280103000000_aani_qi_purchases.sql (جداول Qi)
--   -> supabase/migrations/20261124181406_aani_gifts_popularity_final.sql
--   -> supabase/tests/harness/aani_wallet_balance_sources_historical.sql
--   -> supabase/migrations/20280107000000_aani_wallet_balance_sources.sql
--   -> supabase/tests/harness/aani_wallet_balance_sources_post_migration.sql
--   -> إعادة تطبيق 20280107000000_aani_wallet_balance_sources.sql
--   -> هذا الملف
--
-- يغطي:
--   1) منع الإرسال للنفس (22023).
--   2) الرصيد غير الكافي (42001) مع بقاء المصادر الثلاثة بلا تغيير.
--   3) منع الإرسال لمستخدم محظور (42501).
--   4) idempotency: نفس المفتاح مرتين → معاملة واحدة وخصم واحد.
--   5) قراءة RLS: خاص/غير متابع = 0، متابع = يرى، محظور = 0.
--   6) إعادة المحاولة بنفس المفتاح بعد حظر → duplicate بلا خصم إضافي.
--   7) ترتيب الخصم: free ثم legacy ثم paid.
--   8) الخصم من paid وحده بعد نفاد free/legacy.
--   9) رفض عدم كفاية المجموع بلا خصم ولا معاملة ولا سجل.
--  10) سجل الحركات: صف لكل مصدر استُخدم، وأرصدة بعد صحيحة، ومفتاح فريد.
--  11) السجل إضافة فقط: لا تحديث/حذف حتى للمالك، ولا كتابة للعميل،
--      وقراءة الصاحب فقط عبر RLS.
--  12) قيد المصادر: صف لا يطابق إجماليه مصادره يُرفض (إدراج وتحديث).
--
-- يعمل داخل معاملة ويُعيد التراجع (rollback)؛ لا يغيّر بيانات دائمة.
-- اختبار التزامن الحقيقي (جلستان) في gifts_concurrency.sh.
-- =====================================================================
begin;

-- fixtures
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'g_sender@test.local', '', now(), now(), now()),
  ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'g_recipient@test.local', '', now(), now(), now()),
  ('33333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'g_visitor@test.local', '', now(), now(), now())
on conflict (id) do nothing;

insert into public.profiles (id, username, is_private) values
  ('11111111-1111-1111-1111-111111111111', 'g_sender', false),
  ('22222222-2222-2222-2222-222222222222', 'g_recipient', false),
  ('33333333-3333-3333-3333-333333333333', 'g_visitor', false)
on conflict (id) do nothing;

insert into public.gifts (id, name, price, popularity_points, is_active)
values ('55555555-5555-5555-5555-555555555555', 'TEST_GIFT', 10, 2, true)
on conflict (id) do nothing;

-- محفظة المرسل: ثلاثة مصادر متطابقة الإجمالي (60 + 30 + 10 = 100).
insert into public.user_wallets (user_id, free_balance, legacy_balance, paid_balance, balance)
values ('11111111-1111-1111-1111-111111111111', 60, 30, 10, 100)
on conflict (user_id) do update
  set free_balance = 60, legacy_balance = 30, paid_balance = 10, balance = 100;

-- ---------------------------------------------------------------------
-- 1) منع الإرسال للنفس → 22023
-- ---------------------------------------------------------------------
do $$
declare v_code text;
begin
  perform set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111"}', true);
  begin
    perform public.aani_send_gift(
      '11111111-1111-1111-1111-111111111111',
      '11111111-1111-1111-1111-111111111111',
      '55555555-5555-5555-5555-555555555555',
      'self-key-1'
    );
    raise exception 'FAIL: self-send did not raise';
  exception when sqlstate '22023' then v_code := '22023';
  end;
  if v_code is distinct from '22023' then raise exception 'FAIL: self-send code %', v_code; end if;
  raise notice 'PASS: self-send blocked (22023)';
end $$;

-- ---------------------------------------------------------------------
-- 2) الرصيد غير الكافي → 42001 وعدم الخصم من أي مصدر
-- ---------------------------------------------------------------------
do $$
declare v_wallet public.user_wallets%rowtype; v_code text;
begin
  update public.user_wallets
  set free_balance = 5, legacy_balance = 0, paid_balance = 0, balance = 5
  where user_id = '11111111-1111-1111-1111-111111111111';
  perform set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111"}', true);
  begin
    perform public.aani_send_gift(
      '11111111-1111-1111-1111-111111111111',
      '22222222-2222-2222-2222-222222222222',
      '55555555-5555-5555-5555-555555555555',
      'insufficient-key-1'
    );
    raise exception 'FAIL: insufficient balance did not raise';
  exception when sqlstate '42001' then v_code := '42001';
  end;
  select * into v_wallet from public.user_wallets where user_id = '11111111-1111-1111-1111-111111111111';
  if v_wallet.balance <> 5 or v_wallet.free_balance <> 5
     or v_wallet.legacy_balance <> 0 or v_wallet.paid_balance <> 0 then
    raise exception 'FAIL: balance changed on insufficient (free %, legacy %, paid %, total %)',
      v_wallet.free_balance, v_wallet.legacy_balance, v_wallet.paid_balance, v_wallet.balance;
  end if;
  raise notice 'PASS: insufficient balance (42001) with no debit';
end $$;

-- ---------------------------------------------------------------------
-- 3) منع الإرسال لمستخدم محظور → 42501
-- ---------------------------------------------------------------------
do $$
declare v_code text;
begin
  update public.user_wallets
  set free_balance = 100, legacy_balance = 0, paid_balance = 0, balance = 100
  where user_id = '11111111-1111-1111-1111-111111111111';
  insert into public.user_blocks (blocker_id, blocked_user_id)
  values ('22222222-2222-2222-2222-222222222222', '11111111-1111-1111-1111-111111111111')
  on conflict do nothing;
  perform set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111"}', true);
  begin
    perform public.aani_send_gift(
      '11111111-1111-1111-1111-111111111111',
      '22222222-2222-2222-2222-222222222222',
      '55555555-5555-5555-5555-555555555555',
      'blocked-key-1'
    );
    raise exception 'FAIL: blocked send did not raise';
  exception when sqlstate '42501' then v_code := '42501';
  end;
  if v_code is distinct from '42501' then raise exception 'FAIL: blocked code %', v_code; end if;
  delete from public.user_blocks where blocker_id = '22222222-2222-2222-2222-222222222222';
  raise notice 'PASS: blocked send prevented (42501)';
end $$;

-- ---------------------------------------------------------------------
-- 4) idempotency: نفس المفتاح مرتين → معاملة واحدة وخصم واحد
-- ---------------------------------------------------------------------
do $$
declare
  v_wallet public.user_wallets%rowtype;
  v_count integer;
  v_dup boolean;
  v_result jsonb;
begin
  update public.user_wallets
  set free_balance = 100, legacy_balance = 0, paid_balance = 0, balance = 100
  where user_id = '11111111-1111-1111-1111-111111111111';
  perform set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111"}', true);

  v_result := public.aani_send_gift(
    '11111111-1111-1111-1111-111111111111',
    '22222222-2222-2222-2222-222222222222',
    '55555555-5555-5555-5555-555555555555',
    'idem-key-1'
  );
  if (v_result->>'ok')::boolean is not true then raise exception 'FAIL: first send not ok: %', v_result; end if;

  v_result := public.aani_send_gift(
    '11111111-1111-1111-1111-111111111111',
    '22222222-2222-2222-2222-222222222222',
    '55555555-5555-5555-5555-555555555555',
    'idem-key-1'
  );
  v_dup := (v_result->>'duplicate')::boolean;

  select * into v_wallet from public.user_wallets where user_id = '11111111-1111-1111-1111-111111111111';
  select count(*) into v_count from public.gift_transactions
    where sender_id = '11111111-1111-1111-1111-111111111111' and idempotency_key = 'idem-key-1';

  if v_wallet.balance <> 90 then raise exception 'FAIL: balance not single-debited (got %)', v_wallet.balance; end if;
  if v_wallet.free_balance <> 90 or v_wallet.legacy_balance <> 0 or v_wallet.paid_balance <> 0 then
    raise exception 'FAIL: sources after single debit (free %, legacy %, paid %)',
      v_wallet.free_balance, v_wallet.legacy_balance, v_wallet.paid_balance;
  end if;
  if v_count <> 1 then raise exception 'FAIL: expected 1 transaction (got %)', v_count; end if;
  if v_dup is not true then raise exception 'FAIL: second call not marked duplicate (% )', v_result; end if;
  raise notice 'PASS: idempotency single debit/single tx (balance=%, count=%)', v_wallet.balance, v_count;
end $$;

-- ---------------------------------------------------------------------
-- 5) قراءة RLS: خاص/غير متابع = 0، متابع = يرى، محظور = 0
-- ---------------------------------------------------------------------
do $$
declare v_count integer;
begin
  -- هدية إضافية للمتلقي لضمان وجود صفوف.
  perform set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111"}', true);
  perform public.aani_send_gift(
    '11111111-1111-1111-1111-111111111111',
    '22222222-2222-2222-2222-222222222222',
    '55555555-5555-5555-5555-555555555555',
    'rls-seed-1'
  );

  update public.profiles set is_private = true where id = '22222222-2222-2222-2222-222222222222';

  -- زائر غير متابع → 0.
  perform set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333"}', true);
  execute 'set local role authenticated';
  select count(*) into v_count from public.gift_transactions
    where recipient_id = '22222222-2222-2222-2222-222222222222';
  execute 'reset role';
  if v_count <> 0 then raise exception 'FAIL: non-follower saw private gifts (%)', v_count; end if;
  raise notice 'PASS: private + non-follower sees 0';

  -- متابعة معتمدة → يرى.
  insert into public.follows (follower_id, following_id)
  values ('33333333-3333-3333-3333-333333333333', '22222222-2222-2222-2222-222222222222')
  on conflict do nothing;

  perform set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333"}', true);
  execute 'set local role authenticated';
  select count(*) into v_count from public.gift_transactions
    where recipient_id = '22222222-2222-2222-2222-222222222222';
  execute 'reset role';
  if v_count < 1 then raise exception 'FAIL: follower could not see gifts (%)', v_count; end if;
  raise notice 'PASS: accepted follower sees gifts (%)', v_count;

  -- حظر (المتلقي يحظر الزائر) → 0.
  insert into public.user_blocks (blocker_id, blocked_user_id)
  values ('22222222-2222-2222-2222-222222222222', '33333333-3333-3333-3333-333333333333')
  on conflict do nothing;

  perform set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333"}', true);
  execute 'set local role authenticated';
  select count(*) into v_count from public.gift_transactions
    where recipient_id = '22222222-2222-2222-2222-222222222222';
  execute 'reset role';
  if v_count <> 0 then raise exception 'FAIL: blocked viewer saw gifts (%)', v_count; end if;
  raise notice 'PASS: blocked viewer sees 0';
end $$;

-- ---------------------------------------------------------------------
-- 6) إعادة المحاولة بنفس المفتاح بعد حظر المستلم → duplicate بلا خصم إضافي،
--    مع بقاء منع الإرسال الجديد للمحظور.
-- ---------------------------------------------------------------------
do $$
declare
  v_wallet public.user_wallets%rowtype;
  v_count integer;
  v_result jsonb;
  v_dup boolean;
  v_code text;
begin
  update public.user_wallets
  set free_balance = 100, legacy_balance = 0, paid_balance = 0, balance = 100
  where user_id = '11111111-1111-1111-1111-111111111111';
  delete from public.gift_transactions where idempotency_key = 'retry-after-block-1';
  perform set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111"}', true);

  -- إرسال أول ناجح.
  v_result := public.aani_send_gift(
    '11111111-1111-1111-1111-111111111111',
    '22222222-2222-2222-2222-222222222222',
    '55555555-5555-5555-5555-555555555555',
    'retry-after-block-1'
  );
  if (v_result->>'ok')::boolean is not true then raise exception 'FAIL: initial send not ok: %', v_result; end if;

  -- المستلم يحظر المرسل.
  insert into public.user_blocks (blocker_id, blocked_user_id)
  values ('22222222-2222-2222-2222-222222222222', '11111111-1111-1111-1111-111111111111')
  on conflict do nothing;

  -- إعادة المحاولة بنفس المفتاح → duplicate (لا تُحجب)، وبلا خصم إضافي.
  v_result := public.aani_send_gift(
    '11111111-1111-1111-1111-111111111111',
    '22222222-2222-2222-2222-222222222222',
    '55555555-5555-5555-5555-555555555555',
    'retry-after-block-1'
  );
  v_dup := (v_result->>'duplicate')::boolean;
  select * into v_wallet from public.user_wallets where user_id = '11111111-1111-1111-1111-111111111111';
  select count(*) into v_count from public.gift_transactions
    where sender_id = '11111111-1111-1111-1111-111111111111' and idempotency_key = 'retry-after-block-1';
  if v_dup is not true then raise exception 'FAIL: retry after block not duplicate: %', v_result; end if;
  if v_wallet.balance <> 90 then raise exception 'FAIL: retry after block debited again (balance=%)', v_wallet.balance; end if;
  if v_count <> 1 then raise exception 'FAIL: retry after block created extra tx (%)', v_count; end if;
  raise notice 'PASS: retry same key after block -> duplicate, balance=%, count=%', v_wallet.balance, v_count;

  -- إرسال جديد (مفتاح مختلف) إلى نفس المستلم المحظور → 42501.
  begin
    perform public.aani_send_gift(
      '11111111-1111-1111-1111-111111111111',
      '22222222-2222-2222-2222-222222222222',
      '55555555-5555-5555-5555-555555555555',
      'new-after-block-1'
    );
    raise exception 'FAIL: new send to blocked did not raise';
  exception when sqlstate '42501' then v_code := '42501';
  end;
  if v_code is distinct from '42501' then raise exception 'FAIL: new blocked code %', v_code; end if;
  raise notice 'PASS: new send to blocked still prevented (42501)';

  delete from public.user_blocks
  where blocker_id = '22222222-2222-2222-2222-222222222222'
    and blocked_user_id = '11111111-1111-1111-1111-111111111111';
end $$;

-- ---------------------------------------------------------------------
-- 7) ترتيب الخصم: free ثم legacy ثم paid
-- ---------------------------------------------------------------------
do $$
declare
  v_wallet public.user_wallets%rowtype;
  v_result jsonb;
begin
  update public.user_wallets
  set free_balance = 5, legacy_balance = 100, paid_balance = 100, balance = 205
  where user_id = '11111111-1111-1111-1111-111111111111';
  perform set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111"}', true);

  v_result := public.aani_send_gift(
    '11111111-1111-1111-1111-111111111111',
    '22222222-2222-2222-2222-222222222222',
    '55555555-5555-5555-5555-555555555555',
    'order-free-first-1'
  );
  if (v_result->>'ok')::boolean is not true then raise exception 'FAIL: free-first send not ok: %', v_result; end if;
  if (v_result->>'balance')::integer <> 195 then raise exception 'FAIL: total after deduction: %', v_result; end if;
  if (v_result->>'free_balance')::integer <> 0
     or (v_result->>'legacy_balance')::integer <> 95
     or (v_result->>'paid_balance')::integer <> 100 then
    raise exception 'FAIL: deduction order wrong: %', v_result;
  end if;
  if (v_result->'deducted'->>'free_balance')::integer <> 5
     or (v_result->'deducted'->>'legacy_balance')::integer <> 5
     or (v_result->'deducted'->>'paid_balance')::integer <> 0 then
    raise exception 'FAIL: deducted per source wrong: %', v_result;
  end if;
  if (v_result->>'total_deducted')::integer <> 10 then
    raise exception 'FAIL: total deducted wrong: %', v_result;
  end if;

  select * into v_wallet from public.user_wallets where user_id = '11111111-1111-1111-1111-111111111111';
  if v_wallet.free_balance <> 0 or v_wallet.legacy_balance <> 95
     or v_wallet.paid_balance <> 100 or v_wallet.balance <> 195 then
    raise exception 'FAIL: stored wallet after free-first send (free %, legacy %, paid %, total %)',
      v_wallet.free_balance, v_wallet.legacy_balance, v_wallet.paid_balance, v_wallet.balance;
  end if;
  raise notice 'PASS: free first then legacy (5 + 5), paid untouched';
end $$;

-- ---------------------------------------------------------------------
-- 8) الخصم من paid وحده بعد نفاد free/legacy
-- ---------------------------------------------------------------------
do $$
declare
  v_wallet public.user_wallets%rowtype;
  v_result jsonb;
begin
  update public.user_wallets
  set free_balance = 0, legacy_balance = 0, paid_balance = 100, balance = 100
  where user_id = '11111111-1111-1111-1111-111111111111';
  perform set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111"}', true);

  v_result := public.aani_send_gift(
    '11111111-1111-1111-1111-111111111111',
    '22222222-2222-2222-2222-222222222222',
    '55555555-5555-5555-5555-555555555555',
    'paid-only-1'
  );
  if (v_result->>'ok')::boolean is not true then raise exception 'FAIL: paid-only send not ok: %', v_result; end if;
  if (v_result->>'free_balance')::integer <> 0
     or (v_result->>'legacy_balance')::integer <> 0
     or (v_result->>'paid_balance')::integer <> 90
     or (v_result->>'balance')::integer <> 90 then
    raise exception 'FAIL: paid-only deduction wrong: %', v_result;
  end if;
  if (v_result->'deducted'->>'paid_balance')::integer <> 10
     or (v_result->'deducted'->>'free_balance')::integer <> 0
     or (v_result->'deducted'->>'legacy_balance')::integer <> 0 then
    raise exception 'FAIL: paid-only deducted per source wrong: %', v_result;
  end if;

  select * into v_wallet from public.user_wallets where user_id = '11111111-1111-1111-1111-111111111111';
  if v_wallet.free_balance <> 0 or v_wallet.legacy_balance <> 0
     or v_wallet.paid_balance <> 90 or v_wallet.balance <> 90 then
    raise exception 'FAIL: stored wallet after paid-only send';
  end if;
  raise notice 'PASS: paid only after free/legacy ran out';
end $$;

-- ---------------------------------------------------------------------
-- 9) رفض عدم كفاية المجموع بلا خصم ولا معاملة ولا سجل
-- ---------------------------------------------------------------------
do $$
declare
  v_wallet public.user_wallets%rowtype;
  v_code text;
begin
  update public.user_wallets
  set free_balance = 4, legacy_balance = 3, paid_balance = 2, balance = 9
  where user_id = '11111111-1111-1111-1111-111111111111';
  perform set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111"}', true);
  begin
    perform public.aani_send_gift(
      '11111111-1111-1111-1111-111111111111',
      '22222222-2222-2222-2222-222222222222',
      '55555555-5555-5555-5555-555555555555',
      'insufficient-split-1'
    );
    raise exception 'FAIL: split insufficient total did not raise';
  exception when sqlstate '42001' then v_code := '42001';
  end;
  if v_code is distinct from '42001' then raise exception 'FAIL: split insufficient code %', v_code; end if;

  select * into v_wallet from public.user_wallets where user_id = '11111111-1111-1111-1111-111111111111';
  if v_wallet.free_balance <> 4 or v_wallet.legacy_balance <> 3
     or v_wallet.paid_balance <> 2 or v_wallet.balance <> 9 then
    raise exception 'FAIL: insufficient split changed sources (free %, legacy %, paid %, total %)',
      v_wallet.free_balance, v_wallet.legacy_balance, v_wallet.paid_balance, v_wallet.balance;
  end if;
  if exists (
    select 1 from public.gift_transactions
    where sender_id = '11111111-1111-1111-1111-111111111111'
      and idempotency_key = 'insufficient-split-1'
  ) then
    raise exception 'FAIL: insufficient total created a transaction';
  end if;
  if exists (
    select 1 from public.aani_wallet_ledger
    where idempotency_key like 'insufficient-split-1%'
  ) then
    raise exception 'FAIL: insufficient total wrote a ledger row';
  end if;
  raise notice 'PASS: insufficient total rejected with no debit/tx/ledger';
end $$;

-- ---------------------------------------------------------------------
-- 10) سجل الحركات: صف لكل مصدر استُخدم وأرصدة بعد صحيحة ومفتاح فريد
-- ---------------------------------------------------------------------
do $$
declare
  v_tx uuid;
  v_wallet public.user_wallets%rowtype;
  v_rows integer;
  v_sum integer;
begin
  update public.user_wallets
  set free_balance = 4, legacy_balance = 3, paid_balance = 20, balance = 27
  where user_id = '11111111-1111-1111-1111-111111111111';
  perform set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111"}', true);

  perform public.aani_send_gift(
    '11111111-1111-1111-1111-111111111111',
    '22222222-2222-2222-2222-222222222222',
    '55555555-5555-5555-5555-555555555555',
    'ledger-three-sources-1'
  );

  select id into v_tx from public.gift_transactions
  where sender_id = '11111111-1111-1111-1111-111111111111'
    and idempotency_key = 'ledger-three-sources-1';
  if v_tx is null then raise exception 'FAIL: ledger test transaction missing'; end if;

  select count(*), coalesce(sum(amount), 0) into v_rows, v_sum
  from public.aani_wallet_ledger
  where reference = v_tx
    and movement_type = 'gift_deduction'
    and operation_reference = 'gift';
  if v_rows <> 3 then raise exception 'FAIL: expected 3 ledger rows (got %)', v_rows; end if;
  if v_sum <> 10 then raise exception 'FAIL: ledger amount sum % (expected 10)', v_sum; end if;

  if (select count(distinct idempotency_key) from public.aani_wallet_ledger where reference = v_tx) <> 3 then
    raise exception 'FAIL: ledger idempotency keys are not unique per row';
  end if;
  if exists (
    select 1 from public.aani_wallet_ledger as ledger
    where ledger.reference = v_tx
      and (
        ledger.balance_after <> 17
        or ledger.free_after <> 0
        or ledger.legacy_after <> 0
        or ledger.paid_after <> 17
      )
  ) then
    raise exception 'FAIL: ledger balances after do not match the resulting wallet';
  end if;
  if (select count(*) from public.aani_wallet_ledger where reference = v_tx and source = 'free_balance' and amount = 4) <> 1
     or (select count(*) from public.aani_wallet_ledger where reference = v_tx and source = 'legacy_balance' and amount = 3) <> 1
     or (select count(*) from public.aani_wallet_ledger where reference = v_tx and source = 'paid_balance' and amount = 3) <> 1 then
    raise exception 'FAIL: ledger amounts do not match the deduction per source';
  end if;

  select * into v_wallet from public.user_wallets where user_id = '11111111-1111-1111-1111-111111111111';
  if v_wallet.free_balance <> 0 or v_wallet.legacy_balance <> 0
     or v_wallet.paid_balance <> 17 or v_wallet.balance <> 17 then
    raise exception 'FAIL: wallet after three-source deduction (free %, legacy %, paid %, total %)',
      v_wallet.free_balance, v_wallet.legacy_balance, v_wallet.paid_balance, v_wallet.balance;
  end if;
  raise notice 'PASS: 3 ledger rows (4 + 3 + 3), balances after = 17';
end $$;

-- ---------------------------------------------------------------------
-- 11) السجل إضافة فقط: لا تحديث/حذف حتى للمالك، ولا كتابة للعميل، وقراءة
--     الصاحب فقط
-- ---------------------------------------------------------------------
do $$
declare
  v_tx uuid;
  v_rejected boolean;
  v_count integer;
begin
  select id into v_tx from public.gift_transactions
  where sender_id = '11111111-1111-1111-1111-111111111111'
    and idempotency_key = 'ledger-three-sources-1';
  if v_tx is null then raise exception 'FAIL: ledger append-only fixture missing'; end if;

  -- المالك نفسه لا يعدّل صفاً في السجل (المشغّل يرفض).
  v_rejected := false;
  begin
    update public.aani_wallet_ledger set amount = 0 where reference = v_tx;
    raise exception 'FAIL: ledger update allowed';
  exception when sqlstate '42501' then v_rejected := true;
  end;
  if not v_rejected then raise exception 'FAIL: ledger update not rejected'; end if;

  v_rejected := false;
  begin
    delete from public.aani_wallet_ledger where reference = v_tx;
    raise exception 'FAIL: ledger delete allowed';
  exception when sqlstate '42501' then v_rejected := true;
  end;
  if not v_rejected then raise exception 'FAIL: ledger delete not rejected'; end if;

  if (select count(*) from public.aani_wallet_ledger where reference = v_tx) <> 3 then
    raise exception 'FAIL: ledger rows changed by rejected update/delete';
  end if;
  raise notice 'PASS: ledger rejects update and delete (append-only, 42501)';

  -- العميل لا يكتب في السجل مباشرة.
  perform set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111"}', true);
  execute 'set local role authenticated';
  v_rejected := false;
  begin
    insert into public.aani_wallet_ledger (
      user_id, movement_type, source, amount, balance_after,
      free_after, legacy_after, paid_after, idempotency_key
    ) values (
      '11111111-1111-1111-1111-111111111111', 'gift_deduction', 'free_balance',
      1, 1, 1, 0, 0, 'client-forged-1'
    );
    raise exception 'FAIL: client inserted a ledger row';
  exception when insufficient_privilege then v_rejected := true;
  end;
  if not v_rejected then raise exception 'FAIL: client insert not rejected'; end if;

  v_rejected := false;
  begin
    update public.aani_wallet_ledger set amount = amount
    where user_id = '11111111-1111-1111-1111-111111111111';
    raise exception 'FAIL: client updated a ledger row';
  exception when insufficient_privilege then v_rejected := true;
  end;
  if not v_rejected then raise exception 'FAIL: client update not rejected'; end if;
  execute 'reset role';
  raise notice 'PASS: client cannot insert or update the ledger';

  -- قراءة الصاحب فقط: مستخدم آخر يرى 0، والصاحب يرى صفوفه.
  perform set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333"}', true);
  execute 'set local role authenticated';
  select count(*) into v_count from public.aani_wallet_ledger
    where user_id = '11111111-1111-1111-1111-111111111111';
  execute 'reset role';
  if v_count <> 0 then raise exception 'FAIL: other user read ledger rows (%)', v_count; end if;
  raise notice 'PASS: other user sees 0 ledger rows';

  perform set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111"}', true);
  execute 'set local role authenticated';
  select count(*) into v_count from public.aani_wallet_ledger
    where user_id = '11111111-1111-1111-1111-111111111111';
  execute 'reset role';
  if v_count < 1 then raise exception 'FAIL: owner cannot read own ledger'; end if;
  raise notice 'PASS: owner reads own ledger rows (%)', v_count;
end $$;

-- ---------------------------------------------------------------------
-- 12) قيد المصادر: صف لا يطابق إجماليه مصادره يُرفض (إدراج وتحديث)
-- ---------------------------------------------------------------------
do $$
declare v_rejected boolean;
begin
  -- إدراج صف جديد بإجمالي بلا مصادر → رفض.
  v_rejected := false;
  begin
    insert into public.user_wallets (user_id, balance)
    values ('33333333-3333-3333-3333-333333333333', 10);
    raise exception 'FAIL: wallet row with total <> sources accepted';
  exception when check_violation then v_rejected := true;
  end;
  if not v_rejected then raise exception 'FAIL: wallet sources constraint not enforced on insert'; end if;

  -- تحديث الإجمالي وحده → رفض.
  v_rejected := false;
  begin
    update public.user_wallets
    set balance = balance + 5
    where user_id = '11111111-1111-1111-1111-111111111111';
    raise exception 'FAIL: total changed without sources';
  exception when check_violation then v_rejected := true;
  end;
  if not v_rejected then raise exception 'FAIL: wallet sources constraint not enforced on update'; end if;

  -- مصدر سالب → رفض.
  v_rejected := false;
  begin
    update public.user_wallets
    set free_balance = free_balance - 1,
        balance = balance - 1
    where user_id = '11111111-1111-1111-1111-111111111111';
    raise exception 'FAIL: negative source accepted';
  exception when check_violation then v_rejected := true;
  end;
  if not v_rejected then raise exception 'FAIL: negative source constraint not enforced'; end if;

  raise notice 'PASS: wallet sources constraints enforced on insert and update';
end $$;

rollback;
