-- =====================================================================
-- منصة مكافأة الويب في جلسة المكافأة (migration 20280112) — اختبار SQL.
--
-- التشغيل (وظيفة aani-ad-reward-web-platform-sql في CI، على PostgreSQL مؤقت):
--   gifts_test_harness.sql
--   -> 20261124181406_aani_gifts_popularity_final.sql
--   -> 20280107000000_aani_wallet_balance_sources.sql
--   -> harness/aani_ad_rewards_schema.sql (تعطيل الحساب)
--   -> 20280108000000_aani_ad_rewards.sql
--   -> 20280112000000_aani_ad_reward_web_platform.sql
--   -> إعادة تطبيق 20280112 (idempotency)
--   -> هذا الملف
--
-- يثبت: قبول `web` مع بقاء `android`/`ios`، ورفض أي منصة أخرى، وبقاء جلسة
-- مفتوحة واحدة لكل مستخدم (إعادة الطلب تعيد الجلسة نفسها)، وبقاء الإيقاف
-- الخادمي، ومنع الكتابة المباشرة من العميل، وعدم تغيير القيمة (5) ولا المطالبات.
--
-- يعمل داخل معاملة ويُعيد التراجع؛ لا يغيّر أي بيانات دائمة ولا يتصل بأي خدمة.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- الحسابات: A ويب، B تطبيق، C موقوف
-- ---------------------------------------------------------------------
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('11111111-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'web_a@test.local', '', now(), now(), now()),
  ('22222222-2222-4222-8222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'web_b@test.local', '', now(), now(), now()),
  ('33333333-3333-4333-8333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'web_c@test.local', '', now(), now(), now())
on conflict (id) do nothing;

insert into public.profiles (id, username, is_private) values
  ('11111111-1111-4111-8111-111111111111', 'web_a', false),
  ('22222222-2222-4222-8222-222222222222', 'web_b', false),
  ('33333333-3333-4333-8333-333333333333', 'web_c', false)
on conflict (id) do nothing;

insert into public.user_wallets (user_id, free_balance, legacy_balance, paid_balance, balance)
values
  ('11111111-1111-4111-8111-111111111111', 0, 0, 0, 0),
  ('22222222-2222-4222-8222-222222222222', 0, 0, 0, 0),
  ('33333333-3333-4333-8333-333333333333', 0, 0, 0, 0)
on conflict (user_id) do nothing;

-- ---------------------------------------------------------------------
-- 1) القيد يقبل web وandroid وios حصراً (والفراغ للجلسات القديمة)
-- ---------------------------------------------------------------------
do $$
declare
  v_def text;
begin
  select pg_get_constraintdef(c.oid) into v_def
  from pg_constraint c
  where c.conname = 'aani_ad_reward_sessions_platform_check'
    and c.conrelid = 'public.aani_ad_reward_sessions'::regclass;
  if v_def is null then
    raise exception 'FAIL: the platform check constraint is missing';
  end if;
  if v_def not like '%web%' then
    raise exception 'FAIL: the platform check must accept web';
  end if;
  if v_def not like '%android%' or v_def not like '%ios%' then
    raise exception 'FAIL: the original platforms must stay accepted';
  end if;
  if v_def not like '%IS NULL%' then
    raise exception 'FAIL: legacy sessions without a platform must stay valid';
  end if;
  raise notice 'PASS: platform check accepts web, android, ios and null';
end $$;

-- ---------------------------------------------------------------------
-- 2) جلسة ويب مقبولة، وإعادة الطلب تعيد الجلسة نفسها (جلسة مفتوحة واحدة)
-- ---------------------------------------------------------------------
do $$
declare
  v_first jsonb;
  v_again jsonb;
  v_count integer;
  v_row public.aani_ad_reward_sessions%rowtype;
begin
  perform set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111"}', true);
  v_first := public.aani_ad_reward_create_session('web', 'gam-web-unit', 5, 'coins');
  if (v_first->>'ok')::boolean is not true then
    raise exception 'FAIL: the web session was not created';
  end if;
  if v_first->>'platform' <> 'web' then
    raise exception 'FAIL: the session platform must be web';
  end if;
  if (v_first->>'duplicate')::boolean is not false then
    raise exception 'FAIL: the first web session must not be a duplicate';
  end if;

  v_again := public.aani_ad_reward_create_session('web', 'gam-web-unit', 5, 'coins');
  if (v_again->>'session_id') <> (v_first->>'session_id') then
    raise exception 'FAIL: a retry must reuse the open web session';
  end if;
  if (v_again->>'duplicate')::boolean is not true then
    raise exception 'FAIL: the retry must report duplicate';
  end if;

  select count(*) into v_count
  from public.aani_ad_reward_sessions
  where user_id = '11111111-1111-4111-8111-111111111111' and status = 'open';
  if v_count <> 1 then
    raise exception 'FAIL: exactly one open session per user is allowed, found %', v_count;
  end if;

  select * into v_row
  from public.aani_ad_reward_sessions
  where id = (v_first->>'session_id')::uuid;
  if v_row.reward_amount <> 5 or v_row.reward_item <> 'coins' then
    raise exception 'FAIL: the reward amount and item must not change';
  end if;
  if v_row.platform <> 'web' then
    raise exception 'FAIL: the stored platform must be web';
  end if;
  raise notice 'PASS: one open web session, reused on retry, value unchanged';
end $$;

-- ---------------------------------------------------------------------
-- 3) المنصتان الأصليتان ما زالتا مقبولتين (كل منصة جلسة مستقلة)
-- ---------------------------------------------------------------------
do $$
declare
  v_android jsonb;
  v_ios jsonb;
begin
  perform set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222"}', true);
  v_android := public.aani_ad_reward_create_session('android', 'android-unit', 5, 'coins');
  if v_android->>'platform' <> 'android' then
    raise exception 'FAIL: the android platform must stay accepted';
  end if;
  -- منصة مختلفة تُغلق الجلسة غير المتوافقة وتنشئ جلسة ios: لا تجاوز لقيد
  -- الجلسة المفتوحة، ولا جلسة من منصتين في الوقت نفسه.
  v_ios := public.aani_ad_reward_create_session('ios', 'ios-unit', 5, 'coins');
  if v_ios->>'platform' <> 'ios' then
    raise exception 'FAIL: the ios platform must stay accepted';
  end if;
  if v_ios->>'session_id' = v_android->>'session_id' then
    raise exception 'FAIL: a different platform must not reuse a session';
  end if;
  if exists (
    select 1 from public.aani_ad_reward_sessions
    where user_id = '22222222-2222-4222-8222-222222222222' and status = 'open'
      and platform = 'android'
  ) then
    raise exception 'FAIL: the incompatible session must be closed';
  end if;
  raise notice 'PASS: android and ios stay accepted, one open session at a time';
end $$;

-- ---------------------------------------------------------------------
-- 4) منصة غير مسموحة تُرفض (22023)، والحساب الموقوف يُرفض (42501)
-- ---------------------------------------------------------------------
do $$
declare
  v_code text;
begin
  perform set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111"}', true);
  begin
    perform public.aani_ad_reward_create_session('desktop', 'unit', 5, 'coins');
    raise exception 'FAIL: an unsupported platform must be rejected';
  exception
    when sqlstate '22023' then
      v_code := sqlstate;
  end;
  if v_code <> '22023' then
    raise exception 'FAIL: an unsupported platform must fail with 22023';
  end if;

  insert into public.aani_test_suspensions (user_id)
  values ('33333333-3333-4333-8333-333333333333');
  perform set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333"}', true);
  v_code := null;
  begin
    perform public.aani_ad_reward_create_session('web', 'gam-web-unit', 5, 'coins');
    raise exception 'FAIL: a suspended account must not get a session';
  exception
    when sqlstate '42501' then
      v_code := sqlstate;
  end;
  if v_code <> '42501' then
    raise exception 'FAIL: a suspended account must fail with 42501';
  end if;
  raise notice 'PASS: unsupported platform and suspended account are rejected';
end $$;

-- ---------------------------------------------------------------------
-- 5) العميل لا يكتب الجلسات ولا يمنح: القيمة والتوقيع لم يتغيّرا، ولا مطالبة
-- ---------------------------------------------------------------------
do $$
begin
  if has_function_privilege('anon', 'public.aani_ad_reward_create_session(text,text,integer,text)', 'EXECUTE') then
    raise exception 'FAIL: anon must not create an ad reward session';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_ad_reward_create_session(text,text,integer,text)', 'EXECUTE') then
    raise exception 'FAIL: the signed-in user must create its own session';
  end if;
  if has_table_privilege('authenticated', 'public.aani_ad_reward_sessions', 'INSERT')
     or has_table_privilege('authenticated', 'public.aani_ad_reward_sessions', 'UPDATE')
     or has_table_privilege('authenticated', 'public.aani_ad_reward_sessions', 'DELETE') then
    raise exception 'FAIL: the client must not write ad reward sessions directly';
  end if;
  if has_function_privilege('authenticated', 'public.aani_ad_reward_grant(uuid,text,text,integer,text)', 'EXECUTE') then
    raise exception 'FAIL: the client must not execute the grant';
  end if;
  -- منصة الويب لا تنشئ مطالبة ولا رصيداً: المنح يبقى في ad-reward-ssv بعد SSV.
  if exists (select 1 from public.aani_ad_reward_claims) then
    raise exception 'FAIL: creating a session must not create a claim';
  end if;
  if exists (
    select 1 from public.user_wallets
    where user_id in (
      '11111111-1111-4111-8111-111111111111',
      '22222222-2222-4222-8222-222222222222'
    ) and free_balance <> 0
  ) then
    raise exception 'FAIL: creating a session must not credit free_balance';
  end if;
  raise notice 'PASS: no client write, no client grant, no coins on session creation';
end $$;

rollback;
