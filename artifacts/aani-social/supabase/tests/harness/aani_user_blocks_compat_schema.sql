-- Minimal throwaway schema for the user_blocks column compatibility checks of
-- 20270204000000_follow_request_accept_rpc.sql. Runs only on temporary CI
-- PostgreSQL, never against a Supabase project or production.
--
-- public.user_blocks itself is created by each scenario before the migration
-- runs, so the four starting shapes (blocked_user_id only, blocked_id only,
-- both matching, both conflicting) are exercised against their real state.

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
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text,
  is_private boolean not null default false
);

create table if not exists public.follows (
  follower_id uuid not null references public.profiles (id) on delete cascade,
  following_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, following_id)
);

grant usage on schema public to anon, authenticated, service_role;
grant select on public.profiles, public.follows to authenticated;
grant insert, delete on public.follows to authenticated;

insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-0000000000a1', 'ub_a@test.local'),
  ('b0000000-0000-4000-8000-0000000000b1', 'ub_b@test.local'),
  ('c0000000-0000-4000-8000-0000000000c1', 'ub_c@test.local'),
  ('d0000000-0000-4000-8000-0000000000d1', 'ub_d@test.local');

insert into public.profiles (id, username, is_private) values
  ('a0000000-0000-4000-8000-0000000000a1', 'ub_a', false),
  ('b0000000-0000-4000-8000-0000000000b1', 'ub_b', false),
  ('c0000000-0000-4000-8000-0000000000c1', 'ub_c', true),
  ('d0000000-0000-4000-8000-0000000000d1', 'ub_d', false);
