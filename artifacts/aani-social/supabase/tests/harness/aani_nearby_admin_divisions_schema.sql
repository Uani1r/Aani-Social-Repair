-- مخطط اختباري لترحيل 20280106000000 (التقسيم الإداري + تحديد المنطقة).
--
-- يبني الحد الأدنى الذي تلمسه الدوال: الأدوار، auth.uid()، profiles، جداول
-- التقسيم المرجعية (بالأعمدة التي يكتبها الترحيل)، جدول المواقع المستقل،
-- وحارسي التعطيل. لا Supabase ولا شبكة: قاعدة اختبار مؤقتة فقط.
--
-- PostGIS مطلوب: تحديد المنطقة يعمل باحتواء الحدود وحدها (بلا تقريب مراكز)،
-- والاختبار يحمّل حدوداً اختبارية مصطنعة. الصورة postgis/postgis توفر الامتداد.

\set ON_ERROR_STOP on

-- الامتداد أولاً: الترحيل يضيف الأعمدة boundary ويشترط وجوده للتحديد.
create extension if not exists postgis;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end
$$;

create schema if not exists auth;

create table if not exists auth.users (
  id uuid primary key,
  email text
);

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('aani.test_uid', true), '')::uuid
$$;

grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text,
  full_name text,
  display_name text,
  avatar_url text,
  is_nearby_visible boolean not null default true,
  is_deactivated boolean not null default false
);

alter table public.profiles enable row level security;

drop policy if exists aani_test_profiles_read on public.profiles;
create policy aani_test_profiles_read on public.profiles
  for select to authenticated using (true);
grant select on public.profiles to authenticated;

-- التقسيم الإداري المرجعي كما في الإنتاج (مع name_en الذي يكتبه الترحيل).
create table if not exists public.iq_governorates (
  id uuid primary key default gen_random_uuid(),
  name_ar text not null,
  name_en text not null,
  code text not null unique,
  latitude double precision,
  longitude double precision,
  created_at timestamptz not null default now()
);

create table if not exists public.iq_districts (
  id uuid primary key default gen_random_uuid(),
  governorate_id uuid not null references public.iq_governorates (id) on delete cascade,
  name_ar text not null,
  name_en text not null,
  latitude double precision,
  longitude double precision,
  created_at timestamptz not null default now()
);

create table if not exists public.iq_sub_districts (
  id uuid primary key default gen_random_uuid(),
  district_id uuid not null references public.iq_districts (id) on delete cascade,
  name_ar text not null,
  name_en text not null,
  latitude double precision,
  longitude double precision,
  created_at timestamptz not null default now()
);

alter table public.iq_governorates enable row level security;
alter table public.iq_districts enable row level security;
alter table public.iq_sub_districts enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='iq_governorates' and policyname='aani_test_iq_gov_read') then
    create policy "aani_test_iq_gov_read" on public.iq_governorates for select to authenticated using (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='iq_districts' and policyname='aani_test_iq_dist_read') then
    create policy "aani_test_iq_dist_read" on public.iq_districts for select to authenticated using (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='iq_sub_districts' and policyname='aani_test_iq_sub_read') then
    create policy "aani_test_iq_sub_read" on public.iq_sub_districts for select to authenticated using (true);
  end if;
end
$$;

grant select on public.iq_governorates to authenticated;
grant select on public.iq_districts to authenticated;
grant select on public.iq_sub_districts to authenticated;

-- جدول المواقع المستقل (20271229000000 + أعمدة التقسيم من 20271231000000).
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
revoke all on table public.user_nearby_locations from public, anon, authenticated;
grant select on public.user_nearby_locations to authenticated;

-- حارس التعطيل (20271212500000): لا يعطّل أحداً هنا.
create or replace function public.aani_assert_not_suspended()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return;
end;
$$;

grant execute on function public.aani_assert_not_suspended() to authenticated;

-- الحسابات الموقوفة إدارياً: بديل مطابق لـaani_admin_is_suspended(uuid).
create table if not exists public.aani_test_suspensions (
  user_id uuid primary key
);

create or replace function public.aani_admin_is_suspended(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.aani_test_suspensions s where s.user_id = p_user_id);
$$;

revoke all on function public.aani_admin_is_suspended(uuid) from public, anon;
grant execute on function public.aani_admin_is_suspended(uuid) to authenticated;

-- الدالة القديمة المراد استبدالها: بنوع إرجاع void كما في الإنتاج.
create or replace function public.aani_upsert_nearby_location(
  p_latitude double precision,
  p_longitude double precision,
  p_accuracy double precision default null,
  p_governorate_id uuid default null,
  p_district_id uuid default null,
  p_sub_district_id uuid default null
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  insert into public.user_nearby_locations (user_id, latitude, longitude, accuracy)
  values (auth.uid(), p_latitude, p_longitude, p_accuracy)
  on conflict (user_id) do update set
    latitude = excluded.latitude,
    longitude = excluded.longitude,
    accuracy = excluded.accuracy;
end;
$$;

grant execute on function public.aani_upsert_nearby_location(
  double precision, double precision, double precision, uuid, uuid, uuid
) to authenticated;
