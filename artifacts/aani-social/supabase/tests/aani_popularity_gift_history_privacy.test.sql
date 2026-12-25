\set ON_ERROR_STOP on
\pset pager off

-- =====================================================================
-- خصوصية سجل هدايا «وسم الشعبية» (20280128000000) — PostgreSQL فقط.
-- يثبت: العمود والافتراضي والصلاحيات، إخفاء السجل، RLS، التزوير، الحظر.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1) عمود hide_received_gift_history: boolean NOT NULL DEFAULT false.
-- ---------------------------------------------------------------------
do $$
declare
  v_column record;
begin
  select data_type, is_nullable, column_default
    into v_column
  from information_schema.columns
  where table_schema = 'public'
    and table_name = 'profiles'
    and column_name = 'hide_received_gift_history';

  if v_column is null then
    raise exception 'ASSERT: profiles.hide_received_gift_history column must exist';
  end if;

  if v_column.data_type <> 'boolean'
     or v_column.is_nullable <> 'NO'
     or v_column.column_default not like 'false%' then
    raise exception 'ASSERT: hide_received_gift_history must be boolean NOT NULL DEFAULT false, got (%, %, %)',
      v_column.data_type, v_column.is_nullable, v_column.column_default;
  end if;

  if not has_column_privilege('authenticated', 'public.profiles', 'hide_received_gift_history', 'select') then
    raise exception 'ASSERT: authenticated must read hide_received_gift_history';
  end if;

  if not has_column_privilege('authenticated', 'public.profiles', 'hide_received_gift_history', 'update') then
    raise exception 'ASSERT: authenticated must update its own hide_received_gift_history';
  end if;

  if has_column_privilege('anon', 'public.profiles', 'hide_received_gift_history', 'update') then
    raise exception 'ASSERT: anon must not update hide_received_gift_history';
  end if;

  raise notice 'PASS: hide_received_gift_history column metadata and privileges are correct';
end $$;

do $$
begin
  if exists (
    select 1 from public.profiles where hide_received_gift_history is not false
  ) then
    raise exception 'ASSERT: hide_received_gift_history must default to false for existing accounts';
  end if;
  raise notice 'PASS: hide_received_gift_history defaults to false';
end $$;

-- ---------------------------------------------------------------------
-- 2) صاحب الحساب يعدّل عموده وحده؛ anon مرفوض.
-- ---------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000005"}', false);
set role authenticated;

do $$
declare
  v_rows integer;
begin
  update public.profiles
  set hide_received_gift_history = true
  where id = 'a0000000-0000-0000-0000-000000000005';
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then
    raise exception 'ASSERT: the owner must be able to update their own hide_received_gift_history';
  end if;

  update public.profiles
  set hide_received_gift_history = true
  where id = 'a0000000-0000-0000-0000-000000000004';
  get diagnostics v_rows = row_count;
  if v_rows <> 0 then
    raise exception 'ASSERT: the owner must not update another profile''s hide_received_gift_history';
  end if;

  raise notice 'PASS: only the account owner can toggle hide_received_gift_history';
end $$;

reset role;

do $$
declare
  v_refused boolean := false;
begin
  execute 'set local role anon';
  begin
    update public.profiles
    set hide_received_gift_history = false
    where id = 'a0000000-0000-0000-0000-000000000005';
  exception when insufficient_privilege then
    v_refused := true;
  end;
  execute 'reset role';

  if not v_refused then
    raise exception 'ASSERT: anon must be refused when updating hide_received_gift_history';
  end if;

  raise notice 'PASS: anon cannot modify hide_received_gift_history';
end $$;

-- ---------------------------------------------------------------------
-- 3) تجهيز بيانات: متابع + معاملة هدية + حالة خصوصية.
-- ---------------------------------------------------------------------
reset role;

insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-000000000004', 'normal@example.com'),
  ('a0000000-0000-0000-0000-000000000005', 'recipient@example.com'),
  ('a0000000-0000-0000-0000-000000000002', 'admin_one@example.com')
on conflict (id) do nothing;

insert into public.profiles (id, username, is_private) values
  ('a0000000-0000-0000-0000-000000000004', 'normal_user', false),
  ('a0000000-0000-0000-0000-000000000005', 'recipient_user', false),
  ('a0000000-0000-0000-0000-000000000002', 'admin_one', false)
on conflict (id) do nothing;

-- متابع: 004 يتابع 005. 002 لا يتابع.
delete from public.follows
where (follower_id = 'a0000000-0000-0000-0000-000000000002'
   and following_id = 'a0000000-0000-0000-0000-000000000005');
insert into public.follows (follower_id, following_id)
values ('a0000000-0000-0000-0000-000000000004', 'a0000000-0000-0000-0000-000000000005')
on conflict do nothing;

-- معاملة هدية واحدة للمستلم (لاختبار RLS).
insert into public.gift_transactions (id, gift_id, sender_id, recipient_id, price_paid, popularity_points, created_at)
select gen_random_uuid(), g.id,
       'a0000000-0000-0000-0000-000000000004',
       'a0000000-0000-0000-0000-000000000005',
       5, 1, now()
from public.gifts g
where g.name = 'وردة'
limit 1;

-- ---------------------------------------------------------------------
-- 4) إخفاء مُفعّل: صاحب الحساب يقرأ؛ المتابع والزائر مرفوضان.
-- ---------------------------------------------------------------------
update public.profiles
set hide_received_gift_history = true, is_private = false
where id = 'a0000000-0000-0000-0000-000000000005';

-- صاحب الحساب
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000005"}', false);
set role authenticated;
do $$
begin
  if not public.aani_can_read_received_gifts(
       'a0000000-0000-0000-0000-000000000005',
       'a0000000-0000-0000-0000-000000000005') then
    raise exception 'ASSERT: owner must read their own history even when hidden';
  end if;
  raise notice 'PASS: owner reads own history even when hidden';
end $$;
reset role;

-- متابع (004)
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000004"}', false);
set role authenticated;
do $$
begin
  if public.aani_can_read_received_gifts(
       'a0000000-0000-0000-0000-000000000005',
       'a0000000-0000-0000-0000-000000000004') then
    raise exception 'ASSERT: follower must not read hidden history';
  end if;
  raise notice 'PASS: follower denied when history hidden';
end $$;

-- RLS: لا صفوف للمتابع.
do $$
declare
  v_count integer;
begin
  select count(*) into v_count
  from public.gift_transactions
  where recipient_id = 'a0000000-0000-0000-0000-000000000005';
  if v_count <> 0 then
    raise exception 'ASSERT: RLS must hide rows when history hidden (found %)', v_count;
  end if;
  raise notice 'PASS: RLS hides received gift rows when hidden';
end $$;
reset role;

-- زائر غير متابع (002)
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000002"}', false);
set role authenticated;
do $$
begin
  if public.aani_can_read_received_gifts(
       'a0000000-0000-0000-0000-000000000005',
       'a0000000-0000-0000-0000-000000000002') then
    raise exception 'ASSERT: non-follower must not read hidden history';
  end if;
  raise notice 'PASS: non-follower denied when history hidden';
end $$;
reset role;

-- ---------------------------------------------------------------------
-- 5) تزوير p_viewer_id: لا يتجاوز auth.uid().
-- ---------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000004"}', false);
set role authenticated;
do $$
begin
  -- p_viewer_id = owner (مختلف عن auth.uid()) → يجب أن يُرفض.
  if public.aani_can_read_received_gifts(
       'a0000000-0000-0000-0000-000000000005',
       'a0000000-0000-0000-0000-000000000005') then
    raise exception 'ASSERT: forged p_viewer_id must not bypass auth.uid()';
  end if;
  raise notice 'PASS: forged p_viewer_id is rejected';
end $$;
reset role;

-- ---------------------------------------------------------------------
-- 6) إخفاء معطّل: قواعد الحساب العام/الخاص/المتابعين كما كانت.
-- ---------------------------------------------------------------------
reset role;
update public.profiles
set hide_received_gift_history = false, is_private = false
where id = 'a0000000-0000-0000-0000-000000000005';

-- حساب عام: أي مشاهد يقرأ.
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000002"}', false);
set role authenticated;
do $$
begin
  if not public.aani_can_read_received_gifts(
       'a0000000-0000-0000-0000-000000000005',
       'a0000000-0000-0000-0000-000000000002') then
    raise exception 'ASSERT: public account history must be readable when not hidden';
  end if;
  raise notice 'PASS: public account history readable when not hidden';
end $$;
reset role;

-- حساب خاص: متابع يقرأ، غير متابع مرفوض.
reset role;
update public.profiles
set hide_received_gift_history = false, is_private = true
where id = 'a0000000-0000-0000-0000-000000000005';

select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000004"}', false);
set role authenticated;
do $$
begin
  if not public.aani_can_read_received_gifts(
       'a0000000-0000-0000-0000-000000000005',
       'a0000000-0000-0000-0000-000000000004') then
    raise exception 'ASSERT: follower must read private (not hidden) history';
  end if;
  raise notice 'PASS: follower reads private history when not hidden';
end $$;
reset role;

select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000002"}', false);
set role authenticated;
do $$
begin
  if public.aani_can_read_received_gifts(
       'a0000000-0000-0000-0000-000000000005',
       'a0000000-0000-0000-0000-000000000002') then
    raise exception 'ASSERT: non-follower must not read private (not hidden) history';
  end if;
  raise notice 'PASS: non-follower denied for private history when not hidden';
end $$;
reset role;

-- صاحب الحساب يقرأ حتى عندما خاص.
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000005"}', false);
set role authenticated;
do $$
begin
  if not public.aani_can_read_received_gifts(
       'a0000000-0000-0000-0000-000000000005',
       'a0000000-0000-0000-0000-000000000005') then
    raise exception 'ASSERT: owner must read their own history even when private';
  end if;
  raise notice 'PASS: owner reads own history when private and not hidden';
end $$;
reset role;

-- ---------------------------------------------------------------------
-- 7) حارس الحظر (restrictive) لا يُلغى.
-- ---------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'gift_transactions'
      and policyname = 'aani_gift_transactions_block_guard'
  ) then
    raise exception 'ASSERT: block guard policy on gift_transactions must exist';
  end if;
  raise notice 'PASS: gift_transactions block guard policy preserved';
end $$;

rollback;

\echo 'ALL POPULARITY GIFT HISTORY PRIVACY SQL TESTS PASSED'