-- Minimal throwaway schema for the story_views RLS/ACL tests.
-- Reuses the comprehensive blocking harness for the surrounding tables, then
-- replaces public.story_views with the exact schema created by
-- 20261109000000_story_views.sql so that migration and the later hardening and
-- blocking migrations run against their real production shape.
\ir aani_blocking_system_schema.sql

-- الأعمدة التي تضيفها ترحيلات القصص الفعلية وتتوقعها 20261108 وتاليها.
alter table public.stories
  add column if not exists caption text,
  add column if not exists duration_seconds integer not null default 30,
  add column if not exists timed_texts jsonb not null default '[]'::jsonb,
  add column if not exists filter_key text;

drop table if exists public.story_views cascade;

create table public.story_views (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references public.stories (id) on delete cascade,
  viewer_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  viewed_at timestamptz generated always as (created_at) stored,
  unique (story_id, viewer_id)
);

alter table public.story_views enable row level security;
grant select, insert on public.story_views to authenticated;
