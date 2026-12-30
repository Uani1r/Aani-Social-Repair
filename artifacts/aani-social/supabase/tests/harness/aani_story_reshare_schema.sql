-- Minimal throwaway schema for the story reshare behavior and notification emit
-- ACL tests. Reuses the comprehensive blocking harness for the surrounding
-- tables, then adds the sounds table required by 20270113000000.
-- Runs only on temporary CI PostgreSQL, never on a Supabase project.
\ir aani_blocking_system_schema.sql

-- الأعمدة التي تضيفها ترحيلات القصص الفعلية وتتوقعها 20261108 و20261113
-- و20270113 (جدول stories في harness الحظر يحوي الأعمدة المحيطة فقط).
alter table public.stories
  add column if not exists caption text,
  add column if not exists duration_seconds integer not null default 30,
  add column if not exists timed_texts jsonb not null default '[]'::jsonb,
  add column if not exists filter_key text;

create table if not exists public.sounds (
  id uuid primary key default gen_random_uuid(),
  title text
);

grant select on public.sounds to authenticated;
