-- =====================================================================
-- اختبار مكافأة الإعلان (SSV → منح 5 إلى free_balance فقط).
--
-- التشغيل (وظيفة aani-ad-rewards-sql في CI، على PostgreSQL مؤقت):
--   gifts_test_harness.sql
--   -> 20261124181406_aani_gifts_popularity_final.sql (user_wallets)
--   -> 20280107000000_aani_wallet_balance_sources.sql
--   -> harness/aani_ad_rewards_schema.sql (تعطيل الحساب)
--   -> 20280108000000_aani_ad_rewards.sql
--   -> إعادة تطبيق الترحيل نفسه (idempotency)
--   -> هذا الملف
--
-- يثبت: جلسة موقّعة واحدة، ومنح 5 إلى free حصراً مع بقاء legacy/paid،
-- ومعادلة balance، وحركة ad_reward في السجل، ورفض التكرار وإعادة الاستخدام،
-- ورفض التلاعب بالوحدة/القيمة/العنصر، والجلسة المنتهية، والحساب الموقوف،
-- وتراجعاً كاملاً عند فشل السجل، وبلا كتابة للعميل.
--
-- يعمل داخل معاملة ويُعيد التراجع؛ لا يغيّر بيانات دائمة.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- الحسابات: A صاحب الإعلان، B للتلاعب، C موقوف، D لفشل السجل
-- ---------------------------------------------------------------------
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ad_a@test.local', '', now(), now(), now()),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ad_b@test.local', '', now(), now(), now()),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ad_c@test.local', '', now(), now(), now()),
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ad_d@test.local', '', now(), now(), now()),
  ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ad_e@test.local', '', now(), now(), now())
on conflict (id) do nothing;

insert into public.profiles (id, username, is_private) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'ad_a', false),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'ad_b', false),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'ad_c', false),
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'ad_d', false),
  ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'ad_e', false)
on conflict (id) do nothing;

insert into public.user_wallets (user_id, free_balance, legacy_balance, paid_balance, balance)
values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 40, 30, 30, 100),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 0, 0, 0, 0),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 0, 0, 0, 0),
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 10, 0, 0, 10)
on conflict (user_id) do update
  set free_balance = excluded.free_balance,
      legacy_balance = excluded.legacy_balance,
      paid_balance = excluded.paid_balance,
      balance = excluded.balance;

-- ---------------------------------------------------------------------
-- 1) العقد والصلاحيات
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('public.aani_ad_reward_sessions') is null
     or to_regclass('public.aani_ad_reward_claims') is null then
    raise exception 'FAIL: ad reward tables are missing after the migration';
  end if;

  if not coalesce((select relrowsecurity from pg_class where oid = 'public.aani_ad_reward_sessions'::regclass), false)
     or not coalesce((select relrowsecurity from pg_class where oid = 'public.aani_ad_reward_claims'::regclass), false) then
    raise exception 'FAIL: RLS must be enabled on both ad reward tables';
  end if;

  if not has_table_privilege('authenticated', 'public.aani_ad_reward_sessions', 'SELECT')
     or not has_table_privilege('authenticated', 'public.aani_ad_reward_claims', 'SELECT') then
    raise exception 'FAIL: the owner cannot read its own ad reward rows';
  end if;
  if has_table_privilege('authenticated', 'public.aani_ad_reward_sessions', 'INSERT')
     or has_table_privilege('authenticated', 'public.aani_ad_reward_sessions', 'UPDATE')
     or has_table_privilege('authenticated', 'public.aani_ad_reward_sessions', 'DELETE')
     or has_table_privilege('authenticated', 'public.aani_ad_reward_claims', 'INSERT')
     or has_table_privilege('authenticated', 'public.aani_ad_reward_claims', 'UPDATE')
     or has_table_privilege('authenticated', 'public.aani_ad_reward_claims', 'DELETE') then
    raise exception 'FAIL: the client must not write ad reward rows directly';
  end if;

  if has_function_privilege('authenticated', 'public.aani_ad_reward_grant(uuid,text,text,integer,text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.aani_ad_reward_grant(uuid,text,text,integer,text)', 'EXECUTE') then
    raise exception 'FAIL: only service_role may execute the grant';
  end if;
  if not has_function_privilege('service_role', 'public.aani_ad_reward_grant(uuid,text,text,integer,text)', 'EXECUTE') then
    raise exception 'FAIL: service_role must execute the grant';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_ad_reward_create_session(text,text,integer,text)', 'EXECUTE') then
    raise exception 'FAIL: the session must be created by the signed-in user';
  end if;
  if has_function_privilege('anon', 'public.aani_ad_reward_create_session(text,text,integer,text)', 'EXECUTE') then
    raise exception 'FAIL: anon must not create an ad reward session';
  end if;

  if pg_get_functiondef('public.aani_ad_reward_grant(uuid,text,text,integer,text)'::regprocedure) like '%legacy_balance = %' then
    raise exception 'FAIL: the grant must not touch legacy_balance';
  end if;
  if pg_get_functiondef('public.aani_ad_reward_grant(uuid,text,text,integer,text)'::regprocedure) like '%paid_balance = %' then
    raise exception 'FAIL: the grant must not touch paid_balance';
  end if;
  raise notice 'PASS: contract, grants and free-only grant statement';
end $$;

-- ---------------------------------------------------------------------
-- 2) جلسة موقّعة واحدة، وإعادة الطلب تعيد الجلسة نفسها
-- ---------------------------------------------------------------------
do $$
declare
  v_first jsonb;
  v_again jsonb;
  v_count integer;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"}', true);
  v_first := public.aani_ad_reward_create_session(
    'android', 'ca-app-pub-3940256099942544/5224354917', 5, 'coins'
  );
  if (v_first ->> 'ok')::boolean is not true then
    raise exception 'FAIL: session not created: %', v_first;
  end if;
  if (v_first ->> 'reward_amount')::integer <> 5 then
    raise exception 'FAIL: session reward must be 5: %', v_first;
  end if;

  v_again := public.aani_ad_reward_create_session(
    'android', 'ca-app-pub-3940256099942544/5224354917', 5, 'coins'
  );
  if (v_again ->> 'duplicate')::boolean is not true then
    raise exception 'FAIL: repeated request must reuse the open session: %', v_again;
  end if;
  if (v_again ->> 'session_id') <> (v_first ->> 'session_id') then
    raise exception 'FAIL: repeated request created a second session';
  end if;

  select count(*) into v_count from public.aani_ad_reward_sessions
  where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' and status = 'open';
  if v_count <> 1 then
    raise exception 'FAIL: expected one open session (got %)', v_count;
  end if;
  raise notice 'PASS: one signed session per user';
end $$;

-- ---------------------------------------------------------------------
-- 2b) المنصة مثبتة في الجلسة، والجلسة غير المتطابقة تُغلق ولا تُعاد
-- ---------------------------------------------------------------------
do $$
declare
  v_first jsonb;
  v_switched jsonb;
  v_legacy jsonb;
  v_platform text;
  v_count integer;
begin
  -- العمود موجود بقيد القيمتين فقط.
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'aani_ad_reward_sessions'
      and column_name = 'platform'
  ) then
    raise exception 'FAIL: the session table has no platform column';
  end if;

  perform set_config('request.jwt.claims', '{"sub":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee"}', true);
  v_first := public.aani_ad_reward_create_session(
    'android', 'ca-app-pub-3940256099942544/5224354917', 5, 'coins'
  );
  if (v_first ->> 'platform') <> 'android' then
    raise exception 'FAIL: the session must record its platform: %', v_first;
  end if;

  -- نفس المستخدم يطلب منصة أخرى: لا تُعاد جلسة Android، وتُغلق وتُنشأ iOS.
  v_switched := public.aani_ad_reward_create_session(
    'ios', 'ca-app-pub-3940256099942544/1712485313', 5, 'coins'
  );
  if (v_switched ->> 'duplicate')::boolean is not false then
    raise exception 'FAIL: a mismatched session was reused: %', v_switched;
  end if;
  if (v_switched ->> 'platform') <> 'ios' then
    raise exception 'FAIL: the new session must be for iOS: %', v_switched;
  end if;
  if (v_switched ->> 'session_id') = (v_first ->> 'session_id') then
    raise exception 'FAIL: the mismatched session was not replaced';
  end if;
  select status into v_platform from public.aani_ad_reward_sessions
  where id = (v_first ->> 'session_id')::uuid;
  if v_platform <> 'expired' then
    raise exception 'FAIL: the mismatched session must be expired (got %)', v_platform;
  end if;

  -- جلسة قديمة بلا منصة (قبل العمود) لا تُعاد أيضاً.
  update public.aani_ad_reward_sessions
  set platform = null
  where user_id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee' and status = 'open';
  v_legacy := public.aani_ad_reward_create_session(
    'ios', 'ca-app-pub-3940256099942544/1712485313', 5, 'coins'
  );
  if (v_legacy ->> 'duplicate')::boolean is not false then
    raise exception 'FAIL: a session without a platform was reused: %', v_legacy;
  end if;

  -- ولا جلسة ثانية مفتوحة في النهاية.
  select count(*) into v_count from public.aani_ad_reward_sessions
  where user_id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee' and status = 'open';
  if v_count <> 1 then
    raise exception 'FAIL: expected exactly one open session after the switch (got %)', v_count;
  end if;
  raise notice 'PASS: platform is bound, and mismatched or legacy sessions are expired';
end $$;

-- ---------------------------------------------------------------------
-- 3) المنح الصحيح: 5 إلى free فقط، معادلة الرصيد، وسجل ad_reward
-- ---------------------------------------------------------------------
do $$
declare
  v_session uuid;
  v_wallet public.user_wallets%rowtype;
  v_result jsonb;
  v_ledger public.aani_wallet_ledger%rowtype;
begin
  select id into v_session from public.aani_ad_reward_sessions
  where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' and status = 'open';

  v_result := public.aani_ad_reward_grant(
    v_session, 'txn-ad-1', 'ca-app-pub-3940256099942544/5224354917', 5, 'coins'
  );
  if (v_result ->> 'ok')::boolean is not true
     or (v_result ->> 'duplicate')::boolean is not false then
    raise exception 'FAIL: valid grant rejected: %', v_result;
  end if;

  select * into v_wallet from public.user_wallets
  where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  if v_wallet.free_balance <> 45 then
    raise exception 'FAIL: free_balance must grow by 5 (got %)', v_wallet.free_balance;
  end if;
  if v_wallet.legacy_balance <> 30 or v_wallet.paid_balance <> 30 then
    raise exception 'FAIL: legacy/paid must not change (legacy %, paid %)',
      v_wallet.legacy_balance, v_wallet.paid_balance;
  end if;
  if v_wallet.balance <> 105 then
    raise exception 'FAIL: balance must equal the sum (got %)', v_wallet.balance;
  end if;

  select * into v_ledger from public.aani_wallet_ledger
  where reference = v_session and movement_type = 'ad_reward';
  if not found then
    raise exception 'FAIL: the reward movement is missing from the ledger';
  end if;
  if v_ledger.source <> 'free_balance' or v_ledger.amount <> 5 then
    raise exception 'FAIL: ledger must record 5 from free_balance (source %, amount %)',
      v_ledger.source, v_ledger.amount;
  end if;
  if v_ledger.balance_after <> 105 or v_ledger.free_after <> 45
     or v_ledger.legacy_after <> 30 or v_ledger.paid_after <> 30 then
    raise exception 'FAIL: ledger balances after are wrong';
  end if;
  if v_ledger.operation_reference <> 'ad_reward' then
    raise exception 'FAIL: ledger operation reference is wrong';
  end if;

  if (select status from public.aani_ad_reward_sessions where id = v_session) <> 'claimed' then
    raise exception 'FAIL: the session must be consumed';
  end if;
  if (select count(*) from public.aani_ad_reward_claims where session_id = v_session) <> 1 then
    raise exception 'FAIL: expected exactly one claim';
  end if;
  raise notice 'PASS: +5 free only, ledger ad_reward, one claim';
end $$;

-- ---------------------------------------------------------------------
-- 4) إشعار مكرر أو معاد تشغيله: لا منح ثانٍ
-- ---------------------------------------------------------------------
do $$
declare
  v_session uuid;
  v_wallet public.user_wallets%rowtype;
  v_result jsonb;
begin
  select id into v_session from public.aani_ad_reward_sessions
  where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' and status = 'claimed';

  v_result := public.aani_ad_reward_grant(
    v_session, 'txn-ad-1', 'ca-app-pub-3940256099942544/5224354917', 5, 'coins'
  );
  if (v_result ->> 'duplicate')::boolean is not true then
    raise exception 'FAIL: the same transaction must be a duplicate: %', v_result;
  end if;
  select * into v_wallet from public.user_wallets
  where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  if v_wallet.free_balance <> 45 or v_wallet.balance <> 105 then
    raise exception 'FAIL: duplicate granted coins again';
  end if;
  if (select count(*) from public.aani_wallet_ledger where reference = v_session) <> 1 then
    raise exception 'FAIL: duplicate wrote a second ledger row';
  end if;

  begin
    perform public.aani_ad_reward_grant(
      v_session, 'txn-ad-2', 'ca-app-pub-3940256099942544/5224354917', 5, 'coins'
    );
    raise exception 'FAIL: a claimed session was granted with a new transaction';
  exception when sqlstate '22023' then null;
  end;

  select * into v_wallet from public.user_wallets
  where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  if v_wallet.free_balance <> 45 then
    raise exception 'FAIL: a claimed session changed the balance';
  end if;
  raise notice 'PASS: duplicate and reused session grant nothing';
end $$;

-- ---------------------------------------------------------------------
-- 5) وحدة/قيمة/عنصر غير معتمدة: رفض بلا أي تغيير
-- ---------------------------------------------------------------------
do $$
declare
  v_session uuid;
  v_code text;
  v_rejected boolean;
begin
  perform set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"}', true);
  perform public.aani_ad_reward_create_session(
    'android', 'ca-app-pub-3940256099942544/5224354917', 5, 'coins'
  );
  select id into v_session from public.aani_ad_reward_sessions
  where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' and status = 'open';

  v_rejected := false;
  begin
    perform public.aani_ad_reward_grant(
      v_session, 'txn-ad-unit', 'ca-app-pub-3940256099942544/0000000000', 5, 'coins'
    );
    raise exception 'FAIL: unapproved ad unit accepted';
  exception when sqlstate '22023' then v_rejected := true; v_code := '22023';
  end;
  if not v_rejected then raise exception 'FAIL: ad unit rejection missing'; end if;

  v_rejected := false;
  begin
    perform public.aani_ad_reward_grant(
      v_session, 'txn-ad-amount', 'ca-app-pub-3940256099942544/5224354917', 6, 'coins'
    );
    raise exception 'FAIL: wrong reward amount accepted';
  exception when sqlstate '22023' then v_rejected := true;
  end;
  if not v_rejected then raise exception 'FAIL: amount rejection missing'; end if;

  v_rejected := false;
  begin
    perform public.aani_ad_reward_grant(
      v_session, 'txn-ad-item', 'ca-app-pub-3940256099942544/5224354917', 5, 'diamonds'
    );
    raise exception 'FAIL: wrong reward item accepted';
  exception when sqlstate '22023' then v_rejected := true;
  end;
  if not v_rejected then raise exception 'FAIL: item rejection missing'; end if;

  if (select free_balance from public.user_wallets
      where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb') <> 0 then
    raise exception 'FAIL: a rejected grant changed the balance';
  end if;
  if exists (select 1 from public.aani_ad_reward_claims
             where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb') then
    raise exception 'FAIL: a rejected grant wrote a claim';
  end if;
  raise notice 'PASS: unapproved unit/amount/item grant nothing';
end $$;

-- ---------------------------------------------------------------------
-- 6) جلسة منتهية: رفض بلا منح
-- ---------------------------------------------------------------------
do $$
declare
  v_session uuid;
  v_rejected boolean := false;
begin
  update public.aani_ad_reward_sessions
  set expires_at = now() - interval '1 minute'
  where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' and status = 'open';

  select id into v_session from public.aani_ad_reward_sessions
  where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

  begin
    perform public.aani_ad_reward_grant(
      v_session, 'txn-ad-expired', 'ca-app-pub-3940256099942544/5224354917', 5, 'coins'
    );
    raise exception 'FAIL: expired session accepted';
  exception when sqlstate '22023' then v_rejected := true;
  end;
  if not v_rejected then raise exception 'FAIL: expiry rejection missing'; end if;
  if (select free_balance from public.user_wallets
      where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb') <> 0 then
    raise exception 'FAIL: expired session changed the balance';
  end if;
  raise notice 'PASS: expired session grants nothing';
end $$;

-- ---------------------------------------------------------------------
-- 7) الحساب الموقوف: لا جلسة ولا منح
-- ---------------------------------------------------------------------
do $$
declare
  v_session uuid;
  v_rejected boolean;
begin
  perform set_config('request.jwt.claims', '{"sub":"cccccccc-cccc-4ccc-8ccc-cccccccccccc"}', true);

  -- جلسة قبل الإيقاف، ثم الإيقاف، ثم محاولة المنح.
  perform public.aani_ad_reward_create_session(
    'android', 'ca-app-pub-3940256099942544/5224354917', 5, 'coins'
  );
  select id into v_session from public.aani_ad_reward_sessions
  where user_id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' and status = 'open';

  insert into public.aani_test_suspensions (user_id)
  values ('cccccccc-cccc-4ccc-8ccc-cccccccccccc');

  v_rejected := false;
  begin
    perform public.aani_ad_reward_grant(
      v_session, 'txn-ad-suspended', 'ca-app-pub-3940256099942544/5224354917', 5, 'coins'
    );
    raise exception 'FAIL: a suspended account was granted';
  exception when sqlstate '42501' then v_rejected := true;
  end;
  if not v_rejected then raise exception 'FAIL: suspension rejection missing'; end if;

  v_rejected := false;
  begin
    perform public.aani_ad_reward_create_session(
      'android', 'ca-app-pub-3940256099942544/5224354917', 5, 'coins'
    );
    raise exception 'FAIL: a suspended account created a new session';
  exception when sqlstate '42501' then v_rejected := true;
  end;
  if not v_rejected then raise exception 'FAIL: suspended session rejection missing'; end if;

  if (select free_balance from public.user_wallets
      where user_id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc') <> 0 then
    raise exception 'FAIL: a suspended account received coins';
  end if;
  raise notice 'PASS: suspended account gets no session and no reward';
end $$;

-- ---------------------------------------------------------------------
-- 8) فشل تسجيل السجل: تراجع كامل عن الرصيد والمطالبة
-- ---------------------------------------------------------------------
do $$
declare
  v_session uuid;
  v_wallet public.user_wallets%rowtype;
  v_rejected boolean := false;
begin
  perform set_config('request.jwt.claims', '{"sub":"dddddddd-dddd-4ddd-8ddd-dddddddddddd"}', true);
  perform public.aani_ad_reward_create_session(
    'android', 'ca-app-pub-3940256099942544/5224354917', 5, 'coins'
  );
  select id into v_session from public.aani_ad_reward_sessions
  where user_id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd' and status = 'open';

  -- صف سجل بنفس مفتاح المنح يفرض فشل الإدراج داخل المعاملة.
  insert into public.aani_wallet_ledger (
    user_id, movement_type, source, amount, balance_after,
    free_after, legacy_after, paid_after, reference,
    operation_reference, idempotency_key
  ) values (
    'dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'ad_reward', 'free_balance', 5,
    15, 15, 0, 0, v_session, 'ad_reward', 'ad_reward:' || v_session::text
  );

  begin
    perform public.aani_ad_reward_grant(
      v_session, 'txn-ad-rollback', 'ca-app-pub-3940256099942544/5224354917', 5, 'coins'
    );
    raise exception 'FAIL: the grant succeeded despite the ledger failure';
  exception when unique_violation then v_rejected := true;
  end;
  if not v_rejected then raise exception 'FAIL: ledger rollback case not exercised'; end if;

  select * into v_wallet from public.user_wallets
  where user_id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  if v_wallet.free_balance <> 10 or v_wallet.balance <> 10 then
    raise exception 'FAIL: the failed grant changed the balance (free %, total %)',
      v_wallet.free_balance, v_wallet.balance;
  end if;
  if exists (select 1 from public.aani_ad_reward_claims
             where user_id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd') then
    raise exception 'FAIL: the failed grant left a claim';
  end if;
  if (select status from public.aani_ad_reward_sessions where id = v_session) <> 'open' then
    raise exception 'FAIL: the failed grant consumed the session';
  end if;
  raise notice 'PASS: ledger failure rolls back balance, claim and session';
end $$;

-- ---------------------------------------------------------------------
-- 9) العميل لا يكتب في الجداول ولا يمنح نفسه
-- ---------------------------------------------------------------------
do $$
declare
  v_rejected boolean;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"}', true);
  execute 'set local role authenticated';

  v_rejected := false;
  begin
    insert into public.aani_ad_reward_claims (
      session_id, user_id, provider_transaction_id, ad_unit_id,
      reward_amount, reward_item, status
    ) values (
      gen_random_uuid(), 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'client-forged',
      'ca-app-pub-3940256099942544/5224354917', 5, 'coins', 'granted'
    );
    raise exception 'FAIL: the client inserted a claim';
  exception when insufficient_privilege then v_rejected := true;
  end;
  if not v_rejected then raise exception 'FAIL: client claim insert not rejected'; end if;

  v_rejected := false;
  begin
    update public.aani_ad_reward_claims set status = 'granted'
    where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    raise exception 'FAIL: the client updated a claim';
  exception when insufficient_privilege then v_rejected := true;
  end;
  if not v_rejected then raise exception 'FAIL: client claim update not rejected'; end if;

  v_rejected := false;
  begin
    insert into public.aani_ad_reward_sessions (user_id, platform, ad_unit_id, reward_amount, reward_item, expires_at)
    values (
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'android', 'ca-app-pub-3940256099942544/5224354917', 5, 'coins', now() + interval '10 minutes'
    );
    raise exception 'FAIL: the client inserted a session';
  exception when insufficient_privilege then v_rejected := true;
  end;
  if not v_rejected then raise exception 'FAIL: client session insert not rejected'; end if;

  execute 'reset role';

  if (select count(*) from public.aani_ad_reward_claims) <> 1 then
    raise exception 'FAIL: the client changed the claims table';
  end if;
  raise notice 'PASS: the client cannot write ad reward rows';
end $$;

-- ---------------------------------------------------------------------
-- 10) معادلة الرصيد على كل المحافظ، والسجل إضافة فقط
-- ---------------------------------------------------------------------
do $$
declare
  v_rejected boolean;
  v_id uuid;
begin
  if exists (
    select 1 from public.user_wallets
    where balance <> free_balance + legacy_balance + paid_balance
  ) then
    raise exception 'FAIL: a wallet violates balance = free + legacy + paid';
  end if;

  select id into v_id from public.aani_wallet_ledger where movement_type = 'ad_reward' limit 1;
  v_rejected := false;
  begin
    update public.aani_wallet_ledger set amount = 0 where id = v_id;
    raise exception 'FAIL: the ledger update was allowed';
  exception when sqlstate '42501' then v_rejected := true;
  end;
  if not v_rejected then raise exception 'FAIL: ledger update not rejected'; end if;

  v_rejected := false;
  begin
    delete from public.aani_wallet_ledger where id = v_id;
    raise exception 'FAIL: the ledger delete was allowed';
  exception when sqlstate '42501' then v_rejected := true;
  end;
  if not v_rejected then raise exception 'FAIL: ledger delete not rejected'; end if;

  raise notice 'PASS: balance equation holds and the ledger stays append-only';
end $$;

rollback;
