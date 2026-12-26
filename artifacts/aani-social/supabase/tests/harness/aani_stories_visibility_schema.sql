-- =====================================================================
-- بيئة اختبار قصص الحسابين وظهورها للمشاهد (PostgreSQL مؤقت، بلا Supabase).
--
-- تنشئ الجداول والأدوار والدوال المساعدة الأساسية فقط. أما دوال الرؤية
-- والسياسات الفعلية لجدول public.stories فتُولَّد من ترحيلات المشروع الحالية
-- عبر scripts/sql/extract-stories-rls.mjs وتُطبَّق بعد هذا الملف، فلا توجد
-- نسخة يدوية ثانية قد تختلف عن الإنتاج.
-- =====================================================================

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
  email text
);

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'
  )::uuid;
$$;

grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text,
  full_name text,
  is_private boolean not null default false,
  is_verified boolean not null default false
);

create table public.follows (
  follower_id uuid not null references public.profiles (id) on delete cascade,
  following_id uuid not null references public.profiles (id) on delete cascade,
  primary key (follower_id, following_id)
);

create table public.close_friends (
  user_id uuid not null references public.profiles (id) on delete cascade,
  friend_id uuid not null references public.profiles (id) on delete cascade,
  primary key (user_id, friend_id)
);

create table public.user_blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  primary key (blocker_id, blocked_id)
);

create table public.story_hides (
  hider_id uuid not null references public.profiles (id) on delete cascade,
  hidden_user_id uuid not null references public.profiles (id) on delete cascade,
  primary key (hider_id, hidden_user_id)
);

create table public.aani_admin_suspensions (
  user_id uuid not null,
  state text not null default 'active',
  end_at timestamptz
);

create table public.stories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  media_url text,
  media_type text not null default 'photo',
  thumbnail_url text,
  caption text,
  is_close_friends boolean not null default false,
  duration_seconds integer not null default 60,
  timed_texts jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours'),
  filter_key text,
  original_story_id uuid references public.stories (id) on delete set null,
  share_type text not null default 'original',
  sound_id uuid,
  sound_trim_start real,
  sound_trim_end real
);

grant usage on schema public to anon, authenticated, service_role;
grant select on public.profiles, public.follows, public.close_friends,
  public.user_blocks, public.story_hides, public.stories to authenticated;
grant insert, delete on public.stories to authenticated;

alter table public.stories enable row level security;

-- منشور Realtime لاختبار ترحيل عضوية stories.
do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
end
$$;
