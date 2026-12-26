-- Diagnostic-only published table for the local Realtime integration test.
-- Must run after the actual story visibility functions and policies exist.
drop table if exists public.realtime_probe;
create table public.realtime_probe (
  id bigint primary key,
  owner_id uuid not null,
  story_id uuid,
  note text,
  created_at timestamptz not null default now()
);
grant select, insert on public.realtime_probe to authenticated;
grant select, insert on public.realtime_probe to service_role;
alter table public.realtime_probe enable row level security;

create policy realtime_probe_select_authenticated on public.realtime_probe
  for select to authenticated
  using (
    (select auth.uid()) = owner_id
    and (
      story_id is null
      or public.aani_can_view_story(story_id, (select auth.uid()))
    )
  );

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
