-- مخطط اختباري لإصلاح 42702 (aani_nearby_people_by_location): يعيد استخدام
-- مخطط لوحة الإدارة (الأدوار وauth.uid والملفات الشخصية)، ويضيف جداول التقسيم
-- الإداري وجدول المواقع المستقل، ثم يطبّق الترحيلات الحقيقية قبل الاختبار.

\set ON_ERROR_STOP on

\i artifacts/aani-social/supabase/tests/harness/aani_admin_console_schema.sql

-- أعمدة الدالة المطلوبة في الملفات الشخصية (لا تُخترع أعمدة أخرى).
alter table public.profiles
  add column if not exists display_name text,
  add column if not exists is_nearby_visible boolean not null default true,
  add column if not exists is_deactivated boolean not null default false;

-- التقسيم الإداري المرجعي (كما في الإنتاج).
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

-- جدول المواقع المستقل عن profiles (20271229000000) بأعمدة التقسيم (20271231000000).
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

-- حارس التعطيل (20271212500000) مبسّط للاختبار: لا يعطّل أحداً هنا.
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
