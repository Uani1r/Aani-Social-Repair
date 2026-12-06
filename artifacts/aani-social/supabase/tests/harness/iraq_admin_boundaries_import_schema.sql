-- مخطط اختباري لاستيراد حدود OCHA/HDX (ADM1 + ADM2) إلى آني.
--
-- يبني الحد الأدنى الذي يلمسه الاستيراد: الأدوار، auth.uid()، جداول التقسيم
-- المرجعية بشكلها في الإنتاج (name_ar/name_en/code/الوالد)، وعمودَي boundary
-- كما يضيفهما 20280106000000 (MultiPolygon, 4326) مع فهارس GIST.
--
-- بعد اختبار البيانات يُطبَّق 20280106000000 نفسه (المدموج في main) على القاعدة
-- نفسها لتشغيل دالة التحديد بالاحتواء؛ لذلك يُنشئ هذا المخطط المتطلبات التي
-- يفحصها: profiles، user_nearby_locations، aani_assert_not_suspended()،
-- aani_admin_is_suspended(uuid) — نسخ اختبارية بسيطة، لا منطق إنتاج.
--
-- البيانات هنا بيانات اختبارية مصطنعة (لا حدود العراق الحقيقية): الحدود تأتي
-- من ملف المصدر الرسمي، وهذا الملف يبني السجلات المرجعية فقط.
--
-- لا Supabase ولا شبكة. الصورة: postgis/postgis.

\set ON_ERROR_STOP on
\pset pager off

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

-- 1) الجداول المرجعية كما في 20271230000000 (بلا حدود).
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

-- 2) عمودا الحدود كما في 20280106000000: MultiPolygon بSRID 4326 وGIST.
alter table public.iq_governorates
  add column if not exists boundary geometry(MultiPolygon, 4326);
alter table public.iq_districts
  add column if not exists boundary geometry(MultiPolygon, 4326);

create index if not exists iq_governorates_boundary_gix on public.iq_governorates using gist (boundary);
create index if not exists iq_districts_boundary_gix on public.iq_districts using gist (boundary);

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

-- 3) السجلات المرجعية: 19 محافظة (منها حلبجة المستقلة) و9 أقضية وناحيتان.
insert into public.iq_governorates (id, name_ar, name_en, code, latitude, longitude) values
  ('10000000-0000-4000-8000-000000000001', 'بغداد', 'Baghdad', 'BG', 33.3152, 44.3661),
  ('10000000-0000-4000-8000-000000000002', 'البصرة', 'Basra', 'BA', 30.5084, 47.7587),
  ('10000000-0000-4000-8000-000000000003', 'نينوى', 'Nineveh', 'NI', 36.3416, 43.1367),
  ('10000000-0000-4000-8000-000000000004', 'أربيل', 'Erbil', 'ER', 36.1911, 44.0091),
  ('10000000-0000-4000-8000-000000000005', 'السليمانية', 'Sulaymaniyah', 'SU', 35.5532, 45.4367),
  ('10000000-0000-4000-8000-000000000006', 'دهوك', 'Duhok', 'DA', 36.8675, 42.9885),
  ('10000000-0000-4000-8000-000000000007', 'حلبجة', 'Halabja', 'HA', 35.1778, 45.9861),
  ('10000000-0000-4000-8000-000000000008', 'كركوك', 'Kirkuk', 'KI', 35.4681, 44.3922),
  ('10000000-0000-4000-8000-000000000009', 'صلاح الدين', 'Saladin', 'SD', 34.6000, 43.6800),
  ('10000000-0000-4000-8000-000000000010', 'ديالى', 'Diyala', 'DI', 33.7500, 44.6400),
  ('10000000-0000-4000-8000-000000000011', 'الأنبار', 'Anbar', 'AN', 33.4258, 43.3078),
  ('10000000-0000-4000-8000-000000000012', 'بابل', 'Babil', 'BB', 32.4833, 44.4333),
  ('10000000-0000-4000-8000-000000000013', 'كربلاء', 'Karbala', 'KA', 32.6160, 44.0249),
  ('10000000-0000-4000-8000-000000000014', 'النجف', 'Najaf', 'NA', 32.0000, 44.3333),
  ('10000000-0000-4000-8000-000000000015', 'القادسية', 'Al-Qadisiyah', 'QA', 31.9900, 44.9300),
  ('10000000-0000-4000-8000-000000000016', 'المثنى', 'Al-Muthanna', 'MU', 31.3167, 45.2833),
  ('10000000-0000-4000-8000-000000000017', 'ذي قار', 'Dhi Qar', 'DQ', 31.0439, 46.2573),
  ('10000000-0000-4000-8000-000000000018', 'ميسان', 'Maysan', 'MA', 31.8356, 47.1449),
  ('10000000-0000-4000-8000-000000000019', 'واسط', 'Wasit', 'WA', 32.5128, 45.8181)
on conflict (id) do nothing;

insert into public.iq_districts (id, governorate_id, name_ar, name_en, latitude, longitude) values
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'الكرخ', 'Al-Karkh', 33.3300, 44.3500),
  ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'الرصافة', 'Al-Rusafa', 33.3200, 44.4000),
  ('20000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000016', 'السماوة', 'Al-Samawa', 31.3167, 45.2833),
  ('20000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000016', 'الخضر', 'Al-Khidhir', 30.3000, 45.7000),
  ('20000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000007', 'حلبجة', 'Halabja', 35.1778, 45.9861),
  ('20000000-0000-4000-8000-000000000006', '10000000-0000-4000-8000-000000000011', 'الرمادي', 'Ramadi', 33.4258, 43.3078),
  ('20000000-0000-4000-8000-000000000007', '10000000-0000-4000-8000-000000000011', 'الرمادى', 'Al-Ramadi', 33.4258, 43.3078),
  ('20000000-0000-4000-8000-000000000008', '10000000-0000-4000-8000-000000000011', 'هيت', 'Heet', 33.6386, 42.8250),
  ('20000000-0000-4000-8000-000000000009', '10000000-0000-4000-8000-000000000003', 'الموصل', 'Mosul', 36.3416, 43.1367)
on conflict (id) do nothing;

insert into public.iq_sub_districts (id, district_id, name_ar, name_en, latitude, longitude) values
  ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'المنصور', 'Al-Mansour', 33.3150, 44.3400),
  ('30000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000005', 'حلبجة', 'Halabja', 35.1778, 45.9861)
on conflict (id) do nothing;



-- 4) متطلبات 20280106000000 (يُطبَّق بعد اختبار البيانات لتشغيل التحديد):
--    profiles وuser_nearby_locations وحارسا التعطيل — نسخ اختبارية بسيطة.
create table if not exists public.profiles (
  id uuid primary key,
  username text,
  full_name text,
  display_name text,
  avatar_url text,
  is_nearby_visible boolean not null default true,
  is_deactivated boolean not null default false
);

create table if not exists public.user_nearby_locations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles (id) on delete cascade,
  latitude double precision not null,
  longitude double precision not null,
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

create or replace function public.aani_admin_is_suspended(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select false;
$$;

revoke all on function public.aani_admin_is_suspended(uuid) from public, anon;
grant execute on function public.aani_admin_is_suspended(uuid) to authenticated;
