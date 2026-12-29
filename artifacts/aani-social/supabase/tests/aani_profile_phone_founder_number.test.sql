-- =====================================================================
-- اختبار ترحيل phone/founder (20280202000001) فوق تعريف aani_public_profile
-- القديم (22 عموداً): الرؤية، الحجب المباشر، منع تعديل founder_number،
-- بقاء الحسابات القديمة على 0، إيقاف/إعادة تشغيل بدون إعادة استخدام،
-- وعدم حجز رقم عند فشل، ورفض RPC الإدارية لغير صاحب الصلاحية.
-- =====================================================================

\set ON_ERROR_STOP on

-- حماية: هذا الاختبار يغيّر Triggers وبيانات التسجيل والعداد؛ لا يعمل إلا على قاعدة اختبارية.
do $$
begin
  if current_database() not ilike '%test%' then
    raise exception 'ASSERT: refusing to run destructive profile test on non-test database %', current_database();
  end if;
end
$$;

begin;

\set A 'a0000000-0000-0000-0000-000000000001'
\set B 'a0000000-0000-0000-0000-000000000004'
\set C 'a0000000-0000-0000-0000-000000000002'

create or replace function public.aani_pf_test_assert(p_condition boolean, p_message text)
returns void
language plpgsql
as $$
begin
  if p_condition is not true then
    raise exception 'ASSERT: %', p_message;
  end if;
end
$$;

create or replace function public.aani_pf_test_expect(p_sql text, p_state text)
returns void
language plpgsql
as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlstate <> p_state then
      raise exception 'ASSERT: expected %, got % (%) for %', p_state, sqlstate, sqlerrm, p_sql;
    end if;
    return;
  end;
  raise exception 'ASSERT: statement passed but % was expected: %', p_state, p_sql;
end
$$;

-- إعداد: قيم للحساب A (مخفي) وB (ظاهر).
reset role;
update public.profiles
set phone_number = '12345',
    show_phone = false,
    website = 'https://a.example',
    show_website = false,
    founder_number = 1,
    show_founder_number = false
where id = :'A'::uuid;

update public.profiles
set phone_number = '67890',
    show_phone = true,
    website = 'https://b.example',
    show_website = true,
    founder_number = 2,
    show_founder_number = true
where id = :'B'::uuid;

-- الحسابات القديمة تبقى على 0.
select public.aani_pf_test_assert(
  (select founder_number from public.profiles where id = :'C'::uuid) = 0,
  'legacy accounts must keep founder_number 0'
);

-- 1) الرؤية: صاحب الحساب يرى قيمه مهما كانت الأعلام.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'A', false);

select public.aani_pf_test_assert(
  (select phone_number from public.aani_public_profile(:'A'::uuid)) = '12345'
  and (select website from public.aani_public_profile(:'A'::uuid)) = 'https://a.example'
  and (select founder_number from public.aani_public_profile(:'A'::uuid)) = 1,
  'owner must read its own phone/website/founder_number'
);

-- 2) الرؤية: حساب آخر يرى فقط ما تسمح به الأعلام.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'B', false);

select public.aani_pf_test_assert(
  (select phone_number from public.aani_public_profile(:'A'::uuid)) is null
  and (select website from public.aani_public_profile(:'A'::uuid)) is null
  and (select founder_number from public.aani_public_profile(:'A'::uuid)) is null,
  'hidden phone/website/founder must be null for others'
);

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'A', false);

select public.aani_pf_test_assert(
  (select phone_number from public.aani_public_profile(:'B'::uuid)) = '67890'
  and (select website from public.aani_public_profile(:'B'::uuid)) = 'https://b.example'
  and (select founder_number from public.aani_public_profile(:'B'::uuid)) = 2,
  'shown phone/website/founder must be readable'
);

-- 3) منع قراءة القيم المخفية مباشرة عبر REST.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'A', false);

select public.aani_pf_test_expect(
  $sql$select phone_number from public.profiles where id = 'a0000000-0000-0000-0000-000000000001'$sql$,
  '42501'
);
select public.aani_pf_test_expect(
  $sql$select website from public.profiles where id = 'a0000000-0000-0000-0000-000000000001'$sql$,
  '42501'
);
select public.aani_pf_test_expect(
  $sql$select founder_number from public.profiles where id = 'a0000000-0000-0000-0000-000000000001'$sql$,
  '42501'
);

-- 4) منع المستخدم من تعديل founder_number.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'A', false);

select public.aani_pf_test_expect(
  $sql$update public.profiles set founder_number = 9 where id = 'a0000000-0000-0000-0000-000000000001'$sql$,
  '42501'
);

-- تعديل phone_number وwebsite وأعلام الظهور مسموح لصاحب الحساب.
do $$
declare
  v_count integer;
begin
  update public.profiles
  set phone_number = '99999',
      website = 'https://a-updated.example',
      show_phone = true,
      show_website = true,
      show_founder_number = false
  where id = 'a0000000-0000-0000-0000-000000000001';
  get diagnostics v_count = row_count;
  if v_count <> 1 then
    raise exception 'ASSERT: owner must update its own phone_number, website and flags';
  end if;
end
$$;

reset role;
select public.aani_pf_test_assert(
  (select phone_number = '99999'
      and website = 'https://a-updated.example'
      and show_phone = true
      and show_website = true
      and show_founder_number = false
   from public.profiles where id = :'A'::uuid),
  'the owner update of phone/website/flags must persist'
);
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'A', false);

-- تكرار رقم تأسيسي موجب مرفوض (فهرس فريد جزئي) حتى من المالك، وتكرار الصفر مسموح.
reset role;
select public.aani_pf_test_expect(
  $sql$update public.profiles set founder_number = 2 where id = 'a0000000-0000-0000-0000-000000000002'$sql$,
  '23505'
);
select public.aani_pf_test_expect(
  $sql$update public.profiles set founder_number = -1 where id = 'a0000000-0000-0000-0000-000000000002'$sql$,
  '23514'
);
select public.aani_pf_test_assert(
  (select founder_number from public.profiles where id = :'C'::uuid) = 0,
  'legacy account must stay at founder_number 0'
);
-- تكرار الصفر مسموح: حسابان بقيمة 0 (حساب قديم إضافي).
insert into auth.users (id, email)
values ('b0000000-0000-0000-0000-000000000009', 'pf_legacy_zero@test.local')
on conflict (id) do nothing;
insert into public.profiles (id, username, full_name, founder_number)
values ('b0000000-0000-0000-0000-000000000009', 'pf_legacy_zero', 'Legacy Zero', 0)
on conflict (id) do update set founder_number = 0;
select public.aani_pf_test_assert(
  (select count(*) from public.profiles where founder_number = 0) >= 2,
  'duplicate zero founder_number must remain allowed'
);
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'A', false);

-- 5) رفض RPC الإدارية لغير صاحب الصلاحية.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'A', false);

select public.aani_pf_test_expect(
  $sql$select public.aani_admin_founder_numbers_state()$sql$,
  '42501'
);
select public.aani_pf_test_expect(
  $sql$select public.aani_admin_founder_numbers_set_enabled(true)$sql$,
  '42501'
);

-- 5ب) نجاح RPC الإدارية للمسؤول صاحب admin.system.diagnostics + التدقيق.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', false);

select public.aani_pf_test_assert(
  (public.aani_admin_founder_numbers_state() ->> 'ok')::boolean,
  'admin must read founder number state'
);
select public.aani_pf_test_assert(
  (public.aani_admin_founder_numbers_set_enabled(true) ->> 'enabled')::boolean,
  'admin must change founder number state'
);

reset role;
select public.aani_pf_test_assert(
  (select founder_numbers_enabled from public.aani_founder_number_settings where id = 1),
  'admin toggle must persist enabled=true'
);
select public.aani_pf_test_assert(
  exists (
    select 1 from public.aani_admin_audit_log
    where actor_user_id = 'a0000000-0000-0000-0000-000000000002'::uuid
      and action = 'founder_numbers.toggle'
      and result = 'ok'
  ),
  'admin toggle must write an audit log entry'
);

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', false);
select public.aani_pf_test_assert(
  (public.aani_admin_founder_numbers_set_enabled(false) ->> 'enabled')::boolean is false,
  'admin must disable founder number state again'
);

-- 6) إيقاف/إعادة تشغيل بدون إعادة استخدام الأرقام.
reset role;
drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
  after insert on auth.users
  for each row execute function public.create_profile_for_new_user();

update public.aani_founder_number_settings
set founder_numbers_enabled = false,
    last_founder_number = 5
where id = 1;

-- while disabled: new account gets 0, counter unchanged.
insert into auth.users (id, email) values
  ('b0000000-0000-0000-0000-000000000001', 'pf_disabled@test.local')
on conflict (id) do nothing;

select public.aani_pf_test_assert(
  (select founder_number from public.profiles where id = 'b0000000-0000-0000-0000-000000000001'::uuid) = 0,
  'disabled feature must assign 0'
);
select public.aani_pf_test_assert(
  (select last_founder_number from public.aani_founder_number_settings where id = 1) = 5,
  'disabled feature must not advance the counter'
);

-- enable: next account gets 6.
update public.aani_founder_number_settings
set founder_numbers_enabled = true
where id = 1;

insert into auth.users (id, email) values
  ('b0000000-0000-0000-0000-000000000002', 'pf_enabled@test.local')
on conflict (id) do nothing;

select public.aani_pf_test_assert(
  (select founder_number from public.profiles where id = 'b0000000-0000-0000-0000-000000000002'::uuid) = 6,
  'enabled feature must continue from last number'
);
select public.aani_pf_test_assert(
  (select last_founder_number from public.aani_founder_number_settings where id = 1) = 6,
  'counter must advance to 6'
);

-- disable again: no reuse.
update public.aani_founder_number_settings
set founder_numbers_enabled = false
where id = 1;

insert into auth.users (id, email) values
  ('b0000000-0000-0000-0000-000000000003', 'pf_disabled2@test.local')
on conflict (id) do nothing;

select public.aani_pf_test_assert(
  (select founder_number from public.profiles where id = 'b0000000-0000-0000-0000-000000000003'::uuid) = 0,
  'disabled feature must assign 0 again'
);

-- re-enable: next number is 7, not reused.
update public.aani_founder_number_settings
set founder_numbers_enabled = true
where id = 1;

insert into auth.users (id, email) values
  ('b0000000-0000-0000-0000-000000000004', 'pf_enabled2@test.local')
on conflict (id) do nothing;

select public.aani_pf_test_assert(
  (select founder_number from public.profiles where id = 'b0000000-0000-0000-0000-000000000004'::uuid) = 7,
  're-enabled feature must not reuse numbers'
);

-- 7) عدم حجز رقم عند فشل إنشاء الملف (rollback ذري عبر مسار Trigger).
--    trigger اختبار مؤقت يرفض المستخدم المحدد بعد تخصيص الرقم، فيثبت تراجع
--    إدراج auth.users والعداد معاً، ثم يُنظَّف trigger الاختبار.
reset role;

create or replace function public.aani_pf_test_reject_profile_insert()
returns trigger
language plpgsql
as $$
begin
  if new.id = 'e0000000-0000-0000-0000-000000000001'::uuid then
    raise exception 'forced profile insert failure';
  end if;
  return new;
end
$$;

drop trigger if exists aani_pf_test_reject_profile_insert on public.profiles;
create trigger aani_pf_test_reject_profile_insert
  before insert on public.profiles
  for each row execute function public.aani_pf_test_reject_profile_insert();

update public.aani_founder_number_settings
set founder_numbers_enabled = true
where id = 1;

do $$
declare
  v_before integer;
  v_failed boolean := false;
  v_state text;
begin
  select last_founder_number into v_before
  from public.aani_founder_number_settings where id = 1;

  begin
    insert into auth.users (id, email)
    values ('e0000000-0000-0000-0000-000000000001', 'pf_fail@test.local');
  exception when others then
    v_failed := true;
    v_state := sqlstate;
  end;

  if not v_failed then
    raise exception 'ASSERT: the profile insert must fail after number allocation';
  end if;
  if v_state <> 'P0001' then
    raise exception 'ASSERT: unexpected failure state % (expected the test trigger failure)', v_state;
  end if;
  if exists (
    select 1 from auth.users
    where id = 'e0000000-0000-0000-0000-000000000001'::uuid
  ) then
    raise exception 'ASSERT: auth.users insert must roll back with the profile failure';
  end if;
  if (select last_founder_number from public.aani_founder_number_settings where id = 1) <> v_before then
    raise exception 'ASSERT: a failed profile insert must not reserve a number';
  end if;
end
$$;

drop trigger if exists aani_pf_test_reject_profile_insert on public.profiles;
drop function if exists public.aani_pf_test_reject_profile_insert();

reset role;
select set_config('request.jwt.claim.sub', '', false);

rollback;

\echo 'PASS: profile phone/founder migration behavior verified'
