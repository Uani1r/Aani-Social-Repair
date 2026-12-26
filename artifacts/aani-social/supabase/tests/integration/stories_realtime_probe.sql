-- Test-only published table used as a realtime readiness barrier for the local
-- Supabase integration test (proves the authenticated session receives a real
-- Postgres Changes event before the story publication assertion).
drop table if exists public.realtime_probe;
create table public.realtime_probe (
  id bigint primary key,
  owner_id uuid not null,
  note text,
  created_at timestamptz not null default now()
);
grant select, insert on public.realtime_probe to authenticated;
grant select, insert on public.realtime_probe to service_role;
alter table public.realtime_probe enable row level security;

create policy realtime_probe_select_authenticated on public.realtime_probe
  for select to authenticated
  using ((select auth.uid()) = owner_id);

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
