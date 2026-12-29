-- بيئة اختبار «زوار الملف» (20280207000000).
--
-- تُبنى هنا الجداول المصغّرة التي تلمسها الترحيلات والاختبار: auth.users،
-- profiles، follows، follow_requests، user_blocks، مع بدائل مبسّطة لدالتي
-- الحظر ورؤية الملف من ترحيل 20280202000000 و20271224000000 (نفس العقد
-- المستخدم في الترحيل). لا مشروع Supabase حقيقي ولا بيانات حقيقية.
--
-- الترتيب في CI: هذا الملف، ثم 20271201000000، ثم 20271201000001، ثم
-- 20280102000000، ثم 20280120000000، ثم 20280207000000 (مرتين)، ثم
-- 20280208000000 (مرتين)، ثم aani_profile_visitors.test.sql.

\set ON_ERROR_STOP on

create schema if not exists auth;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin;
  end if;
end
$$;

create table if not exists auth.users (
  id uuid primary key,
  email text,
  phone text,
  last_sign_in_at timestamptz,
  created_at timestamptz not null default now()
);

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text,
  full_name text,
  display_name text,
  avatar_url text,
  is_private boolean not null default false,
  is_verified boolean not null default false,
  is_deactivated boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
revoke all on table public.profiles from public, anon;
grant select on table public.profiles to authenticated;

create table if not exists public.follows (
  follower_id uuid not null references auth.users (id) on delete cascade,
  following_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, following_id)
);

create table if not exists public.follow_requests (
  requester_id uuid not null references auth.users (id) on delete cascade,
  recipient_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (requester_id, recipient_id)
);

create table if not exists public.user_blocks (
  blocker_id uuid not null references auth.users (id) on delete cascade,
  blocked_user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_user_id)
);

-- بديل 20280202000000: حظر في اتجاه واحد (الحاظر حظر المحظور).
create or replace function public.aani_blocks_exist(p_blocker_id uuid, p_blocked_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_blocker_id is not null
    and p_blocked_id is not null
    and exists (
      select 1 from public.user_blocks b
      where b.blocker_id = p_blocker_id and b.blocked_user_id = p_blocked_id
    );
$$;
revoke all on function public.aani_blocks_exist(uuid, uuid) from public, anon, authenticated;

-- بديل 20280202000000: هل حظر صاحب الملف المستدعي الحالي؟ (اتجاه واحد)
create or replace function public.aani_profile_blocked_for_viewer(p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    auth.uid() is not null
    and p_profile_id is not null
    and p_profile_id <> auth.uid()
    and public.aani_blocks_exist(p_profile_id, auth.uid()),
    false
  );
$$;
revoke all on function public.aani_profile_blocked_for_viewer(uuid) from public, anon;
grant execute on function public.aani_profile_blocked_for_viewer(uuid) to authenticated;

-- بديل 20271224000000: الملف مرئي لصاحبه أو لحساب نشط.
create or replace function public.aani_account_profile_visible(p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    auth.uid() is not null
    and p_profile_id is not null
    and exists (
      select 1 from public.profiles p
      where p.id = p_profile_id
        and (p.id = auth.uid() or p.is_deactivated = false)
    ),
    false
  );
$$;
revoke all on function public.aani_account_profile_visible(uuid) from public, anon;
grant execute on function public.aani_account_profile_visible(uuid) to authenticated;

grant usage on schema public to anon, authenticated, service_role;
