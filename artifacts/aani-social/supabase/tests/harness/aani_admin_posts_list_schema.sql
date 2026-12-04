-- مخطط اختباري مصغّر لقائمة منشورات لوحة الإدارة (20271218000000).
-- يُبنى قبل الترحيل: الأدوار، auth.uid()، profiles، posts، جدول التوصية القائم
-- (20271201000001)، ودالة الصلاحية المساعدة. لا Supabase ولا شبكة.

create role anon;
create role authenticated;
create role service_role;

create schema if not exists auth;

create table auth.users (
  id uuid primary key
);

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('aani.test_uid', true), '')::uuid
$$;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text,
  full_name text,
  avatar_url text
);

create table public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  content text not null default '',
  post_metadata jsonb not null default '[]'::jsonb,
  media_url text,
  media_urls text[],
  type text not null default 'text',
  destination text not null default 'feed',
  visibility text not null default 'public',
  created_at timestamptz not null default now()
);

-- الجدول القائم (20271201000001): حالة التوصية وأولويّتها ومدّتها ومسؤولها.
create table public.aani_admin_post_recommendations (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
  admin_id uuid references auth.users (id) on delete set null,
  reason text not null,
  priority integer not null default 0,
  promoted_until timestamptz,
  state text not null default 'recommended' check (state in ('recommended', 'removed')),
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.posts enable row level security;
alter table public.aani_admin_post_recommendations enable row level security;

revoke all on table public.profiles from public, anon, authenticated;
revoke all on table public.posts from public, anon, authenticated;
revoke all on table public.aani_admin_post_recommendations from public, anon, authenticated;

-- دوال الإدارة المساعدة: الصلاحية تُحاكى بمفتاح جلسة خادمي.
create or replace function public._aani_admin_require(p_permission text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if coalesce(current_setting('aani.test_permission', true), '') <> p_permission then
    raise exception 'permission denied' using errcode = '42501';
  end if;
end;
$$;

grant usage on schema public to anon, authenticated, service_role;
