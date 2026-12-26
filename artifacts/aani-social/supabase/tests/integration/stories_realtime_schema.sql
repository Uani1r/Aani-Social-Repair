-- Base schema for the local Supabase Realtime integration test.
-- Actual story visibility functions and RLS policies for public.stories are
-- generated from supabase/migrations by scripts/sql/extract-stories-rls.mjs
-- and applied immediately after this file (see CI workflow).

grant usage on schema public to anon, authenticated, service_role;

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text,
  full_name text,
  display_name text,
  avatar_url text,
  gender text,
  is_verified boolean not null default false,
  is_private boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.follows (
  follower_id uuid not null references public.profiles (id) on delete cascade,
  following_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, following_id)
);

create table if not exists public.close_friends (
  user_id uuid not null references public.profiles (id) on delete cascade,
  friend_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, friend_id)
);

create table if not exists public.user_blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id)
);

create table if not exists public.story_hides (
  hider_id uuid not null references public.profiles (id) on delete cascade,
  hidden_user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (hider_id, hidden_user_id)
);

create table if not exists public.aani_admin_suspensions (
  user_id uuid not null,
  state text not null default 'active',
  end_at timestamptz
);

create table if not exists public.sounds (
  id uuid primary key default gen_random_uuid(),
  source_video_url text,
  created_at timestamptz not null default now()
);

create table if not exists public.stories (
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
  sound_id uuid references public.sounds (id) on delete set null,
  sound_trim_start real,
  sound_trim_end real
);

create index if not exists stories_user_created_idx
  on public.stories (user_id, created_at);

grant select on public.profiles to authenticated;
grant select on public.follows to authenticated;
grant select on public.close_friends to authenticated;
grant select on public.user_blocks to authenticated;
grant select on public.story_hides to authenticated;
grant select on public.sounds to authenticated;
grant select, insert, delete on public.stories to authenticated;

alter table public.profiles enable row level security;
alter table public.follows enable row level security;
alter table public.stories enable row level security;

drop policy if exists profiles_select_authenticated on public.profiles;
create policy profiles_select_authenticated on public.profiles
  for select to authenticated using (true);

drop policy if exists follows_select_participant on public.follows;
create policy follows_select_participant on public.follows
  for select to authenticated using (
    follower_id = (select auth.uid())
    or following_id = (select auth.uid())
  );

-- The integration test seeds accounts/follows and verifies persisted rows with
-- the service_role key; explicit policies keep that true even if a local role
-- does not inherit BYPASSRLS.
drop policy if exists service_role_profiles_all on public.profiles;
create policy service_role_profiles_all on public.profiles
  for all to service_role using (true) with check (true);

drop policy if exists service_role_follows_all on public.follows;
create policy service_role_follows_all on public.follows
  for all to service_role using (true) with check (true);

drop policy if exists service_role_stories_all on public.stories;
create policy service_role_stories_all on public.stories
  for all to service_role using (true) with check (true);

do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
end
$$;

-- Diagnostic-only published table with a plain authenticated policy: proves the
-- local Realtime pipeline delivers Postgres Changes to the browser session.
create table if not exists public.realtime_probe (
  id bigint primary key,
  note text,
  created_at timestamptz not null default now()
);
grant select, insert on public.realtime_probe to authenticated;
grant select, insert on public.realtime_probe to service_role;
alter table public.realtime_probe enable row level security;
drop policy if exists realtime_probe_select_authenticated on public.realtime_probe;
create policy realtime_probe_select_authenticated on public.realtime_probe
  for select to authenticated using (true);
drop policy if exists realtime_probe_service_role on public.realtime_probe;
create policy realtime_probe_service_role on public.realtime_probe
  for all to service_role using (true) with check (true);
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'realtime_probe'
  ) then
    alter publication supabase_realtime add table public.realtime_probe;
  end if;
end
$$;

notify pgrst, 'reload schema';
