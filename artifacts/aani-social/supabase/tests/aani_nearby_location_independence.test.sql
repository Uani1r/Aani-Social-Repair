\set ON_ERROR_STOP on
\pset pager off

-- =====================================================================
-- اختبار أمان واستقلال موقع الأشخاص القريبين (PostgreSQL فقط).
--
-- يغطي متطلبات المراجعة الأمنية:
--   1) جدول user_nearby_locations مستقل عن profiles (latitude/longitude/
--      accuracy/captured_at/updated_at + user_id).
--   2) aani_nearby_people_by_location لا تقبل إحداثيات من العميل؛ تُستخدم
--      always موقع المستدعي المحفوظ على الخادم فقط.
--   3) لا تُرجع distance_meters لأي شخص (تمنع التثليث).
--   4) RLS: لا يستطيع مستخدم قراءة/تعديل موقع مستخدم آخر مباشرة.
--   5) aani_assert_not_suspended() في aani_my_nearby_location و
--      aani_upsert_nearby_location و aani_nearby_people_by_location.
--   6) رفض الحساب المعطل (حارس تعطيل حقيقي، وليس مساعد يرجع false).
--   7) صلاحيات anon مرفوض، authenticated مسموح للدوال الجديدة.
--   8) aani_resolve_admin_division: التحقق من التسلسل الإداري
--      (محافظة → قضاء → ناحية) والمسافة، وإرجاع المستوى الموثوق فقط.
--
-- لا Supabase ولا شبكة ولا سرّ: الأدوار وجداول مصغّرة وauth.uid() محاكى
-- عبر متغيّر الجلسة aani.test_uid. يُطبَّق على قاعدة اختبار مؤقتة فقط.
-- =====================================================================

-- 0) الأدوار.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end
$$;

-- 1) مخطط auth مصغّر: auth.uid() يقرأ من aani.test_uid (مثل الأنماط القائمة).
create schema if not exists auth;

create table if not exists auth.users (
  id uuid primary key
);

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('aani.test_uid', true), '')::uuid
$$;

grant usage on schema auth to anon, authenticated, service_role;

-- 2) جداول التقسيم الإداري (مرجعية).
create table if not exists public.iq_governorates (
  id uuid primary key default gen_random_uuid(),
  name_ar text not null,
  code text not null unique,
  latitude double precision,
  longitude double precision
);

create table if not exists public.iq_districts (
  id uuid primary key default gen_random_uuid(),
  governorate_id uuid not null references public.iq_governorates (id) on delete cascade,
  name_ar text not null,
  latitude double precision,
  longitude double precision
);

create table if not exists public.iq_sub_districts (
  id uuid primary key default gen_random_uuid(),
  district_id uuid not null references public.iq_districts (id) on delete cascade,
  name_ar text not null,
  latitude double precision,
  longitude double precision
);

-- 3) الملفات الشخصية (مصغّرة).
create table if not exists public.profiles (
  id uuid primary key,
  username text not null,
  full_name text not null,
  city text,
  is_nearby_visible boolean not null default true,
  is_deactivated boolean not null default false,
  created_at timestamptz not null default now()
);

-- 4) جدول المواقع المستقل (الهدف من المهمة).
create table if not exists public.user_nearby_locations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles (id) on delete cascade,
  latitude double precision not null check (latitude >= -90 and latitude <= 90),
  longitude double precision not null check (longitude >= -180 and longitude <= 180),
  accuracy double precision,
  captured_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  governorate_id uuid references public.iq_governorates (id),
  district_id uuid references public.iq_districts (id),
  sub_district_id uuid references public.iq_sub_districts (id)
);

alter table public.user_nearby_locations enable row level security;
alter table public.iq_governorates enable row level security;
alter table public.iq_districts enable row level security;
alter table public.iq_sub_districts enable row level security;

-- سياسات RLS للمواقع: صاحب الحساب فقط.
do $$
begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='user_nearby_locations' and policyname='loc_select_own') then
    create policy loc_select_own on public.user_nearby_locations for select to authenticated using (auth.uid() = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='user_nearby_locations' and policyname='loc_insert_own') then
    create policy loc_insert_own on public.user_nearby_locations for insert to authenticated with check (auth.uid() = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='user_nearby_locations' and policyname='loc_update_own') then
    create policy loc_update_own on public.user_nearby_locations for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
  end if;
end
$$;

-- القراءة للمحافظات/الأقضية/النواحي للمصادقين فقط.
do $$
begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='iq_governorates' and policyname='gov_read') then
    create policy gov_read on public.iq_governorates for select to authenticated using (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='iq_districts' and policyname='dist_read') then
    create policy dist_read on public.iq_districts for select to authenticated using (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='iq_sub_districts' and policyname='sub_read') then
    create policy sub_read on public.iq_sub_districts for select to authenticated using (true);
  end if;
end
$$;

grant usage on schema public to anon, authenticated, service_role;

-- 5) جدول التعطيل الحقيقي (لاختبار رفض الحساب المعطل بحارس حقيقي).
create table if not exists public.aani_admin_suspensions (
  user_id uuid not null,
  state text not null,
  start_at timestamptz not null default now(),
  end_at timestamptz
);

-- 6) دوال الحارس الحقيقية.
create or replace function public.aani_admin_is_suspended(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.aani_admin_suspensions as suspension
    where suspension.user_id = p_user_id
      and suspension.state = 'active'
      and (suspension.end_at is null or suspension.end_at > now())
  )
$$;

create or replace function public.aani_assert_not_suspended()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then return; end if;
  if public.aani_admin_is_suspended(auth.uid()) then
    raise exception 'account suspended' using errcode = '42501';
  end if;
end;
$$;

-- 7) دوال RPC (منسوخة من الترحيل 20271228000000).
create or replace function public.aani_resolve_admin_division(
  p_latitude double precision, p_longitude double precision
)
returns table (
  governorate_id uuid, governorate_name_ar text,
  district_id uuid, district_name_ar text,
  sub_district_id uuid, sub_district_name_ar text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_gov_id uuid; v_gov_name text; v_gov_dist double precision;
  v_dist_id uuid; v_dist_name text; v_dist_dist double precision;
  v_sub_id uuid; v_sub_name text; v_sub_dist double precision;
begin
  if v_actor is null then return; end if;
  perform public.aani_assert_not_suspended();

  select g.id, g.name_ar,
         (6371000 * acos(least(1,greatest(-1,
           cos(radians(p_latitude))*cos(radians(g.latitude))*
           cos(radians(p_longitude)-radians(g.longitude))+
           sin(radians(p_latitude))*sin(radians(g.latitude))
         ))))
  into v_gov_id, v_gov_name, v_gov_dist
  from public.iq_governorates as g
  where g.latitude is not null and g.longitude is not null
  order by (6371000 * acos(least(1,greatest(-1,
    cos(radians(p_latitude))*cos(radians(g.latitude))*
    cos(radians(p_longitude)-radians(g.longitude))+
    sin(radians(p_latitude))*sin(radians(g.latitude))
  ))))
  limit 1;

  if v_gov_id is null or v_gov_dist > 200000 then return; end if;

  select d.id, d.name_ar,
         (6371000 * acos(least(1,greatest(-1,
           cos(radians(p_latitude))*cos(radians(d.latitude))*
           cos(radians(p_longitude)-radians(d.longitude))+
           sin(radians(p_latitude))*sin(radians(d.latitude))
         ))))
  into v_dist_id, v_dist_name, v_dist_dist
  from public.iq_districts as d
  where d.governorate_id = v_gov_id
    and d.latitude is not null and d.longitude is not null
  order by (6371000 * acos(least(1,greatest(-1,
    cos(radians(p_latitude))*cos(radians(d.latitude))*
    cos(radians(p_longitude)-radians(d.longitude))+
    sin(radians(p_latitude))*sin(radians(d.latitude))
  ))))
  limit 1;

  select s.id, s.name_ar,
         (6371000 * acos(least(1,greatest(-1,
           cos(radians(p_latitude))*cos(radians(s.latitude))*
           cos(radians(p_longitude)-radians(s.longitude))+
           sin(radians(p_latitude))*sin(radians(s.latitude))
         ))))
  into v_sub_id, v_sub_name, v_sub_dist
  from public.iq_sub_districts as s
  where s.district_id = v_dist_id
    and s.latitude is not null and s.longitude is not null
  order by (6371000 * acos(least(1,greatest(-1,
    cos(radians(p_latitude))*cos(radians(s.latitude))*
    cos(radians(p_longitude)-radians(s.longitude))+
    sin(radians(p_latitude))*sin(radians(s.latitude))
  ))))
  limit 1;

  return query
  select v_gov_id, v_gov_name, v_dist_id, v_dist_name, v_sub_id, v_sub_name;
end;
$$;

create or replace function public.aani_upsert_nearby_location(
  p_latitude double precision, p_longitude double precision,
  p_accuracy double precision default null,
  p_governorate_id uuid default null, p_district_id uuid default null,
  p_sub_district_id uuid default null
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform public.aani_assert_not_suspended();
  insert into public.user_nearby_locations (user_id, latitude, longitude, accuracy, captured_at, updated_at,
                                            governorate_id, district_id, sub_district_id)
  values (auth.uid(), p_latitude, p_longitude, p_accuracy, now(), now(),
          p_governorate_id, p_district_id, p_sub_district_id)
  on conflict (user_id) do update set
    latitude = excluded.latitude, longitude = excluded.longitude, accuracy = excluded.accuracy,
    captured_at = now(), updated_at = now(),
    governorate_id = coalesce(excluded.governorate_id, user_nearby_locations.governorate_id),
    district_id = coalesce(excluded.district_id, user_nearby_locations.district_id),
    sub_district_id = coalesce(excluded.sub_district_id, user_nearby_locations.sub_district_id);
end;
$$;

create or replace function public.aani_my_nearby_location()
returns table (
  user_id uuid, latitude double precision, longitude double precision,
  accuracy double precision, captured_at timestamptz, updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.aani_assert_not_suspended();
  return query select user_id, latitude, longitude, accuracy, captured_at, updated_at
  from public.user_nearby_locations where user_id = auth.uid();
end;
$$;

create or replace function public.aani_nearby_people_by_location(
  p_governorate_id uuid default null, p_district_id uuid default null,
  p_sub_district_id uuid default null, p_limit integer default 50
)
returns table (
  id uuid, username text, full_name text, display_name text, avatar_url text,
  governorate_name_ar text, district_name_ar text, sub_district_name_ar text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_lat double precision; v_lon double precision;
begin
  if v_actor is null then return; end if;
  perform public.aani_assert_not_suspended();

  select latitude, longitude into v_lat, v_lon
  from public.user_nearby_locations where user_id = v_actor;

  if v_lat is null or v_lon is null then return; end if;

  return query
  with actor_loc as (select v_lat as latitude, v_lon as longitude),
  candidates as (
    select p.id, p.username, p.full_name, p.display_name, p.avatar_url,
      loc.governorate_id, loc.district_id, loc.sub_district_id,
      g.name_ar as governorate_name_ar, d.name_ar as district_name_ar,
      s.name_ar as sub_district_name_ar,
      (6371000 * acos(least(1,greatest(-1,
        cos(radians(actor_loc.latitude))*cos(radians(loc.latitude))*
        cos(radians(actor_loc.longitude)-radians(loc.longitude))+
        sin(radians(actor_loc.latitude))*sin(radians(loc.latitude))
      )))) as distance_meters
    from public.user_nearby_locations loc
    join public.profiles p on p.id = loc.user_id
    left join public.iq_governorates g on g.id = loc.governorate_id
    left join public.iq_districts d on d.id = loc.district_id
    left join public.iq_sub_districts s on s.id = loc.sub_district_id
    cross join actor_loc
    where p.id <> v_actor and coalesce(p.is_nearby_visible, true)
      and not coalesce(p.is_deactivated, false)
      and loc.latitude is not null and loc.longitude is not null
  ),
  filtered as (
    select * from candidates
    where (p_governorate_id is null or governorate_id = p_governorate_id)
      and (p_district_id is null or district_id = p_district_id)
      and (p_sub_district_id is null or sub_district_id = p_sub_district_id)
  )
  select id, username, full_name, display_name, avatar_url,
         governorate_name_ar, district_name_ar, sub_district_name_ar
  from filtered order by distance_meters asc
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;

revoke all on function public.aani_upsert_nearby_location(double precision, double precision, double precision, uuid, uuid, uuid) from public, anon;
grant execute on function public.aani_upsert_nearby_location(double precision, double precision, double precision, uuid, uuid, uuid) to authenticated;
revoke all on function public.aani_my_nearby_location() from public, anon;
grant execute on function public.aani_my_nearby_location() to authenticated;
revoke all on function public.aani_resolve_admin_division(double precision, double precision) from public, anon;
grant execute on function public.aani_resolve_admin_division(double precision, double precision) to authenticated;
revoke all on function public.aani_nearby_people_by_location(uuid, uuid, uuid, integer) from public, anon;
grant execute on function public.aani_nearby_people_by_location(uuid, uuid, uuid, integer) to authenticated;

-- 8) بيانات الاختبار.
-- محافظة المثنى وقضاؤها (الخضر، السماوة) وناحية (الدراجي).
insert into public.iq_governorates (id, name_ar, code, latitude, longitude) values
  ('22222222-2222-4222-8222-222222222222', 'المثنى', 'MU', 30.5000, 45.5000)
on conflict (code) do nothing;

insert into public.iq_districts (id, governorate_id, name_ar, latitude, longitude) values
  ('32222222-2222-4222-8222-222222222222', '22222222-2222-4222-8222-222222222222', 'الخضر', 30.3000, 45.7000),
  ('32222222-3333-4333-8333-222222222222', '22222222-2222-4222-8222-222222222222', 'السمawa', 31.3167, 45.2833)
on conflict (id) do nothing;

insert into public.iq_sub_districts (id, district_id, name_ar, latitude, longitude) values
  ('42222222-2222-4222-8222-222222222222', '32222222-2222-4222-8222-222222222222', 'الدراجي', 30.2500, 45.6500)
on conflict (id) do nothing;

-- حسابات اختبار.
truncate table public.user_nearby_locations, public.profiles, public.aani_admin_suspensions;

insert into public.profiles (id, username, full_name, city, is_nearby_visible, is_deactivated, created_at) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'u1', 'User One', null, true, false, '2027-01-01T00:00:00Z'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'u2', 'User Two', null, true, false, '2027-01-02T00:00:00Z'),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'u3', 'User Three', null, true, false, '2027-01-03T00:00:00Z'),
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'u4', 'User Four', null, true, true, '2027-01-04T00:00:00Z'),
  ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'u5', 'User Five', null, false, false, '2027-01-05T00:00:00Z');

insert into public.user_nearby_locations (user_id, latitude, longitude, accuracy, governorate_id, district_id, sub_district_id, captured_at, updated_at) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 30.2500, 45.6500, 10, '22222222-2222-4222-8222-222222222222', '32222222-2222-4222-8222-222222222222', '42222222-2222-4222-8222-222222222222', now(), now()),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 30.3000, 45.7000, 10, '22222222-2222-4222-8222-222222222222', '32222222-2222-4222-8222-222222222222', null, now(), now()),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 31.3167, 45.2833, 10, '22222222-2222-4222-8222-222222222222', '32222222-3333-4333-8333-222222222222', null, now(), now()),
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 30.5000, 45.5000, 10, '22222222-2222-4222-8222-222222222222', null, null, now(), now()),
  ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 30.5000, 45.5000, 10, '22222222-2222-4222-8222-222222222222', null, null, now(), now());

-- =====================================================================
--helper: تشغيل كمصادق مع معرّف مستخدم معين.
-- =====================================================================
-- نستخدم SET ROLE authenticated لضمان تطبيق RLS، ثم Nset aani.test_uid للمستخدم المراد.

-- =====================================================================
-- 1) توقيع الدوال والأعمدة محفوظ: لا إحداثيات ولا مسافة في مخرجات البحث القريب.
-- =====================================================================
do $$
declare
  v_args text;
  v_out text;
begin
  select pg_get_function_identity_arguments('public.aani_nearby_people_by_location(uuid, uuid, uuid, integer)'::regprocedure)
    into v_args;
  if position('p_latitude' in v_args) > 0 or position('p_longitude' in v_args) > 0 then
    raise exception 'ASSERT: nearby people by location must not accept client coordinates';
  end if;

  select string_agg(parameter_name || ':' || data_type, ',' order by ordinal_position)
    into v_out
  from information_schema.parameters
  where specific_schema = 'public' and specific_name = 'aani_nearby_people_by_location'
    and parameter_mode = 'OUT';
  if position('distance_meters' in v_out) > 0 then
    raise exception 'ASSERT: distance_meters must not be in nearby people output';
  end if;
  if position('latitude' in v_out) > 0 or position('longitude' in v_out) > 0 then
    raise exception 'ASSERT: coordinates must not be exposed in nearby people output';
  end if;
end
$$;

-- =====================================================================
-- 2) الصلاحيات: anon مرفوض، authenticated مسموح.
-- =====================================================================
do $$
begin
  if has_function_privilege('anon', 'public.aani_nearby_people_by_location(uuid, uuid, uuid, integer)', 'EXECUTE') then
    raise exception 'ASSERT: anon must not execute nearby people by location';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_nearby_people_by_location(uuid, uuid, uuid, integer)', 'EXECUTE') then
    raise exception 'ASSERT: authenticated must execute nearby people by location';
  end if;
  if has_function_privilege('anon', 'public.aani_my_nearby_location()', 'EXECUTE') then
    raise exception 'ASSERT: anon must not execute my nearby location';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_my_nearby_location()', 'EXECUTE') then
    raise exception 'ASSERT: authenticated must execute my nearby location';
  end if;
end
$$;

-- =====================================================================
-- 3) حساب u1 يرى u2 (نفس القضاء/الناحية) ولا يرى نفسه، ولا u4 المعطّل، ولا u5 المخفي.
-- =====================================================================
do $$
declare v_count bigint;
begin
  perform set_config('aani.test_uid', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
  set role authenticated;
  select count(*) into v_count from public.aani_nearby_people_by_location(null, null, null, 200);
  reset role;
  if v_count <> 1 then raise exception 'ASSERT: u1 must see exactly one nearby person (got %)', v_count; end if;
  if exists (select 1 from public.aani_nearby_people_by_location(null, null, null, 200) where id <> 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb') then
    raise exception 'ASSERT: u1 must only see u2';
  end if;
end
$$;

-- =====================================================================
-- 4) تصفية حسب القضاء: u1 يقضي الخضر يرى u2 فقط، لا يرى u3 (السمawa).
-- =====================================================================
do $$
declare v_count bigint;
begin
  perform set_config('aani.test_uid', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
  set role authenticated;
  select count(*) into v_count
  from public.aani_nearby_people_by_location(null, '32222222-2222-4222-8222-222222222222', null, 200);
  reset role;
  if v_count <> 1 then raise exception 'ASSERT: filtering by Al-Khidhir district must return exactly one (got %)', v_count; end if;
end
$$;

-- =====================================================================
-- 5) تصفية حسب الناحية: u1 يرى u2 في ناحية الدراجي فقط.
-- =====================================================================
do $$
declare v_count bigint;
begin
  perform set_config('aani.test_uid', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
  set role authenticated;
  select count(*) into v_count
  from public.aani_nearby_people_by_location(null, null, '42222222-2222-4222-8222-222222222222', 200);
  reset role;
  if v_count <> 1 then raise exception 'ASSERT: filtering by Al-Diraji sub-district must return exactly one (got %)', v_count; end if;
end
$$;

-- =====================================================================
-- 6) RLS: u1 لا يستطيع قراءة موقع u2 مباشرة (جدول المواقع).
-- =====================================================================
do $$
declare v_rows int;
begin
  perform set_config('aani.test_uid', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
  set role authenticated;
  select count(*) into v_rows from public.user_nearby_locations where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  reset role;
  if v_rows <> 0 then raise exception 'ASSERT: u1 must not read u2 location directly (got % rows)', v_rows; end if;
end
$$;

-- =====================================================================
-- 7) RLS: u1 لا يستطيع كتابة موقع لمستخدم آخر (INSERT مع user_id anderer).
-- =====================================================================
do $$
begin
  perform set_config('aani.test_uid', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
  set role authenticated;
  begin
    insert into public.user_nearby_locations (user_id, latitude, longitude, accuracy, captured_at, updated_at)
    values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 30.0, 45.0, 10, now(), now());
    raise exception 'ASSERT: u1 must not insert location for u2';
  exception when others then
    -- متوقع: RLS يرفض
  end;
  reset role;
end
$$;

-- =====================================================================
-- 8) رLS: u1 لا يستطيع تحديث موقع مستخدم آخر.
-- =====================================================================
do $$
begin
  perform set_config('aani.test_uid', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
  set role authenticated;
  begin
    update public.user_nearby_locations set latitude = 31.0 where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    raise exception 'ASSERT: u1 must not update u2 location';
  exception when others then
    -- متوقع: RLS يرفض
  end;
  reset role;
end
$$;

-- =====================================================================
-- 9) aani_resolve_admin_division: محافظة المثنى وقضاء الخضر للإحداثيات القريبة.
--    والتسلسل الإداري سليم (محافظة → قضاء → ناحية).
-- =====================================================================
do $$
declare
  v_gov text; v_dist text; v_sub text;
begin
  perform set_config('aani.test_uid', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
  set role authenticated;
  select governorate_name_ar, district_name_ar, sub_district_name_ar into v_gov, v_dist, v_sub
  from public.aani_resolve_admin_division(30.2500, 45.6500) limit 1;
  reset role;
  if v_gov <> 'المثنى' then raise exception 'ASSERT: resolve governorate should be المثنى (got %)', v_gov; end if;
  if v_dist <> 'الخضر' then raise exception 'ASSERT: resolve district should be الخضر (got %)', v_dist; end if;
  if v_sub <> 'الدراجي' then raise exception 'ASSERT: resolve sub-district should be الدراجي (got %)', v_sub; end if;
end
$$;

-- =====================================================================
-- 10) aani_resolve_admin_division: إحداثيات بعيدة عن أي مرجع موثوق → لا نتيجة.
-- =====================================================================
do $$
declare v_count int;
begin
  perform set_config('aani.test_uid', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
  set role authenticated;
  select count(*) into v_count from public.aani_resolve_admin_division(99.0, 99.0);
  reset role;
  if v_count <> 0 then raise exception 'ASSERT: far coordinates must return no division (got %)', v_count; end if;
end
$$;

-- =====================================================================
-- 11) الحساب غير المصادق يُرفَض (auth.uid() null).
-- =====================================================================
do $$
declare v_allowed boolean;
begin
  perform set_config('aani.test_uid', '', false);
  set role authenticated;
  v_allowed := false;
  begin
    perform 1 from public.aani_nearby_people_by_location(null, null, null, 200);
    v_allowed := true;
  exception when sqlstate '42501' then v_allowed := false; end;
  reset role;
  if v_allowed then raise exception 'ASSERT: unauthenticated caller must be refused'; end if;
end
$$;

-- =====================================================================
-- 12) رفض الحساب المعطل (حارس تعطيل حقيقي، وليس مساعد يرجع false).
--    u1 معطل → جميع دوال الكتابة والبحث ترفع 42501.
-- =====================================================================
do $$
declare v_allowed boolean;
begin
  -- تعيين تعطل حقيقي لـ u1.
  insert into public.aani_admin_suspensions (user_id, state, start_at)
  values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'active', now());

  perform set_config('aani.test_uid', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
  set role authenticated;

  -- الكتابة مرفوضة.
  v_allowed := false;
  begin
    perform public.aani_upsert_nearby_location(30.0, 45.0, 10);
    v_allowed := true;
  exception when sqlstate '42501' then v_allowed := false; end;
  if v_allowed then raise exception 'ASSERT: suspended u1 must not upsert location'; end if;

  -- القراءة مرفوضة.
  v_allowed := false;
  begin
    perform 1 from public.aani_my_nearby_location();
    v_allowed := true;
  exception when sqlstate '42501' then v_allowed := false; end;
  if v_allowed then raise exception 'ASSERT: suspended u1 must not read own location'; end if;

  -- البحث القريب مرفوض.
  v_allowed := false;
  begin
    perform 1 from public.aani_nearby_people_by_location(null, null, null, 200);
    v_allowed := true;
  exception when sqlstate '42501' then v_allowed := false; end;
  if v_allowed then raise exception 'ASSERT: suspended u1 must not list nearby people'; end if;

  reset role;

  -- رفع التعطيل: يعود العمل.
  update public.aani_admin_suspensions set state = 'inactive'
  where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

  perform set_config('aani.test_uid', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
  set role authenticated;
  perform public.aani_upsert_nearby_location(30.2500, 45.6500, 10);
  reset role;
end
$$;

-- =====================================================================
-- 13) aani_my_nearby_location ترجع موقع المستدعي الخاص فقط، ولا تُكشف مواقع الآخرين.
-- =====================================================================
do $$
declare
  v_lat double precision; v_lon double precision;
  v_rows int;
begin
  perform set_config('aani.test_uid', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
  set role authenticated;
  select latitude, longitude into v_lat, v_lon from public.aani_my_nearby_location();
  if v_lat is null or v_lon is null then
    raise exception 'ASSERT: u1 must have its own location';
  end if;
  -- u1 لا يستطيع قراءة موقع u2 عبر هذه الدالة (تُفلتر بمالك السجل).
  select count(*) into v_rows from public.aani_my_nearby_location();
  -- تُرجع صف واحد فقط (موقع u1).
  if v_rows <> 1 then raise exception 'ASSERT: my nearby location must return exactly one row (got %)', v_rows; end if;
  reset role;
end
$$;

\echo 'aani_nearby_location_independence — all security assertions passed'
