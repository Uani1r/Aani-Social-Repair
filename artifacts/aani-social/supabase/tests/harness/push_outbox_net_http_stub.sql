-- Stand-in for pg_net's net.http_post on the throwaway CI PostgreSQL only.
--
-- pg_net queues the request in its own table and returns at once; this stub has
-- the same parameter names the trigger reads (url, headers, body,
-- timeout_milliseconds) and records the request in net.http_calls so the tests
-- can assert what the trigger dispatched. It never sends anything and never
-- contacts a Supabase project, and it reads no response: the trigger cannot wait
-- for one, exactly as with pg_net.

begin;

create schema if not exists net;

create table if not exists net.http_calls (
  id bigserial primary key,
  url text,
  body jsonb,
  headers jsonb,
  timeout_milliseconds integer,
  created_at timestamptz not null default now()
);

create or replace function net.http_post(
  url text,
  body jsonb default '{}'::jsonb,
  params jsonb default '{}'::jsonb,
  headers jsonb default '{}'::jsonb,
  timeout_milliseconds integer default 5000
) returns bigint
language plpgsql
as $$
declare
  v_id bigint;
begin
  insert into net.http_calls (url, body, headers, timeout_milliseconds)
  values (url, body, headers, timeout_milliseconds)
  returning id into v_id;
  return v_id;
end
$$;

commit;
