-- =====================================================================
-- اختبار إتاحة الرقم التأسيسي وتاريخ الإنشاء لقائمة الحساب الصغيرة
-- (فوق aani_public_profile المنشأة بالترحيلات الحقيقية ثم 20280213000000)
-- =====================================================================
-- يثبت:
--   1) المستخدم المصادق عليه يرى الرقم التأسيسي لحساب آخر وإن كان
--      show_founder_number = false.
--   2) الرقم 0 يظهر صفراً ولا يتحول إلى null.
--   3) created_at متاح.
--   4) بقية الحقول الخصوصية (الهاتف/الميلاد/الموقع/الوظيفة/الموقع الإلكتروني)
--      لا تزال مخفية وفق إعداداتها.
--   5) غير المصادق عليه لا يحصل على صلاحيات جديدة.
--   6) لا يمكن تعديل founder_number عبر الدالة أو بصلاحية العمود.
--   7) أرقام الحسابات لم تتغير بتغيير show_founder_number ولا بالنداء.
-- =====================================================================

\set ON_ERROR_STOP on

\set A 'a0000000-0000-0000-0000-000000000001'
\set B 'a0000000-0000-0000-0000-000000000004'
\set C 'a0000000-0000-0000-0000-000000000002'

create or replace function public.aani_ufp_test_assert(p_condition boolean, p_message text)
returns void
language plpgsql
as $$
begin
  if p_condition is not true then
    raise exception 'ASSERT: %', p_message;
  end if;
end
$$;

create or replace function public.aani_ufp_test_expect(p_sql text, p_state text)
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

begin;

-- 0) البنية والصلاحيات: 27 حقلاً، SECURITY DEFINER، search_path ''،
--    والمصادق عليه وحده يملك EXECUTE، وanon لا يملك قراءة الجدول.
do $$
declare
  v_proc record;
begin
  select p.prosecdef, p.proconfig, p.provolatile
    into v_proc
  from pg_proc p
  where p.oid = 'public.aani_public_profile(uuid)'::regprocedure;
  if v_proc.prosecdef is not true then
    raise exception 'ASSERT: aani_public_profile must stay SECURITY DEFINER';
  end if;
  if v_proc.proconfig is null
     or not exists (
       select 1 from unnest(v_proc.proconfig) as cfg(value)
       where cfg.value ~ '^search_path=(""|''''|)$'
     ) then
    raise exception 'ASSERT: aani_public_profile must keep set search_path = "" (got %)', v_proc.proconfig;
  end if;
  if v_proc.provolatile <> 's' then
    raise exception 'ASSERT: aani_public_profile must stay stable (read-only)';
  end if;
end
$$;

select public.aani_ufp_test_assert(
  not has_function_privilege('anon', 'public.aani_public_profile(uuid)'::regprocedure, 'EXECUTE'),
  'anon must not get EXECUTE on aani_public_profile'
);
select public.aani_ufp_test_assert(
  not has_function_privilege('public', 'public.aani_public_profile(uuid)'::regprocedure, 'EXECUTE'),
  'PUBLIC must not get EXECUTE on aani_public_profile'
);
select public.aani_ufp_test_assert(
  has_function_privilege('authenticated', 'public.aani_public_profile(uuid)'::regprocedure, 'EXECUTE'),
  'authenticated must keep EXECUTE on aani_public_profile'
);
select public.aani_ufp_test_assert(
  not has_table_privilege('anon', 'public.profiles', 'SELECT')
  and not has_table_privilege('authenticated', 'public.profiles', 'SELECT'),
  'table-level SELECT on public.profiles must stay revoked'
);
select public.aani_ufp_test_assert(
  not has_column_privilege('authenticated', 'public.profiles', 'founder_number', 'SELECT')
  and not has_column_privilege('authenticated', 'public.profiles', 'founder_number', 'UPDATE'),
  'founder_number must not gain direct column privileges'
);

-- إعداد قيم اختبارية: A رقم 5 وكل أعلام الخصوصية مطفأة، B رقم 0 مخفي،
-- C رقم 7 مخفي.
reset role;
update public.profiles
set founder_number = 5,
    show_founder_number = false,
    phone_number = '12345',
    show_phone = false,
    website = 'https://a.example',
    show_website = false,
    job = 'مهنة سرية',
    show_job = false,
    city = 'مدينة سرية',
    location = 'موقع سري',
    show_city = false,
    birth_date = date '1990-01-01',
    show_birth_date = false
where id = :'A'::uuid;

update public.profiles
set founder_number = 0,
    show_founder_number = false
where id = :'B'::uuid;

update public.profiles
set founder_number = 7,
    show_founder_number = false
where id = :'C'::uuid;

-- لقطة أرقام الحسابات قبل أي نداء (لإثبات عدم التغيير).
create temp table ufp_before on commit drop as
select id, founder_number, show_founder_number, created_at
from public.profiles
where id in (:'A'::uuid, :'B'::uuid, :'C'::uuid);

-- 1) المستخدم المصادق عليه (A) يرى الرقم التأسيسي لـB (0) ولـC (7) رغم
--    أن show_founder_number = false لكل منهما.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'A', false);

select public.aani_ufp_test_assert(
  (select founder_number from public.aani_public_profile(:'B'::uuid)) = 0,
  'founder_number 0 must be visible as 0 for an authenticated viewer even when show_founder_number is false'
);
select public.aani_ufp_test_assert(
  (select founder_number from public.aani_public_profile(:'B'::uuid)) is not null,
  'founder_number 0 must not become null'
);
select public.aani_ufp_test_assert(
  (select founder_number from public.aani_public_profile(:'C'::uuid)) = 7,
  'founder_number 7 must be visible for an authenticated viewer even when show_founder_number is false'
);
select public.aani_ufp_test_assert(
  (select founder_number from public.aani_public_profile(:'A'::uuid)) = 5,
  'owner must keep reading its own founder_number'
);

-- 2) created_at متاح لهما.
select public.aani_ufp_test_assert(
  (select created_at from public.aani_public_profile(:'B'::uuid)) is not null,
  'created_at must be returned for another account'
);
select public.aani_ufp_test_assert(
  (select created_at from public.aani_public_profile(:'B'::uuid))
    = (select created_at from public.profiles where id = :'B'::uuid),
  'created_at must equal the stored value'
);

-- 3) الحقول الخصوصية الأخرى لـA تبقى مخفية عن B وفق إعداداتها.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'B', false);

select public.aani_ufp_test_assert(
  (select phone_number from public.aani_public_profile(:'A'::uuid)) is null,
  'phone_number must stay hidden when show_phone is false'
);
select public.aani_ufp_test_assert(
  (select birth_date from public.aani_public_profile(:'A'::uuid)) is null,
  'birth_date must stay hidden when show_birth_date is false'
);
select public.aani_ufp_test_assert(
  (select website from public.aani_public_profile(:'A'::uuid)) is null,
  'website must stay hidden when show_website is false'
);
select public.aani_ufp_test_assert(
  (select job from public.aani_public_profile(:'A'::uuid)) is null,
  'job must stay hidden when show_job is false'
);
select public.aani_ufp_test_assert(
  (select city from public.aani_public_profile(:'A'::uuid)) is null
  and (select location from public.aani_public_profile(:'A'::uuid)) is null,
  'city/location must stay hidden when show_city is false'
);
select public.aani_ufp_test_assert(
  (select founder_number from public.aani_public_profile(:'A'::uuid)) = 5,
  'founder_number must still be visible while other private fields stay hidden'
);

-- 4) تغيير show_founder_number لا يغيّر الرقم المعروض ولا القيمة المخزنة.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'A', false);
update public.profiles
set show_founder_number = true
where id = :'A'::uuid;

select public.aani_ufp_test_assert(
  (select founder_number from public.aani_public_profile(:'A'::uuid)) = 5,
  'founder_number must remain 5 with show_founder_number=true'
);

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'B', false);
select public.aani_ufp_test_assert(
  (select founder_number from public.aani_public_profile(:'A'::uuid)) = 5,
  'another viewer must still see 5 with show_founder_number=true'
);

-- 5) المستخدم غير المصادق عليه لا يملك EXECUTE ولا SELECT.
reset role;
set role anon;
select set_config('request.jwt.claim.sub', '', false);

select public.aani_ufp_test_expect(
  format('select * from public.aani_public_profile(%L::uuid)', :'A'),
  '42501'
);
select public.aani_ufp_test_expect(
  format('select founder_number from public.profiles where id = %L::uuid', :'A'),
  '42501'
);

-- 6) لا يمكن تعديل founder_number مباشرة ولا عبر الدالة (وهي STABLE للقراءة).
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'A', false);

select public.aani_ufp_test_expect(
  format('update public.profiles set founder_number = 99 where id = %L::uuid', :'A'),
  '42501'
);

-- 7) أرقام الحسابات لم تتغير بعد كل النداءات والتغيير.
reset role;
select public.aani_ufp_test_assert(
  not exists (
    select 1
    from public.profiles p
    join ufp_before b on b.id = p.id
    where p.founder_number is distinct from b.founder_number
  ),
  'founder_number values must not change by calling the function or toggling visibility'
);
select public.aani_ufp_test_assert(
  (select founder_number from public.profiles where id = :'A'::uuid) = 5
  and (select founder_number from public.profiles where id = :'B'::uuid) = 0
  and (select founder_number from public.profiles where id = :'C'::uuid) = 7,
  'seeded founder numbers must stay 5, 0 and 7'
);

rollback;
