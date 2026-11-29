-- CI scenario: pg_net is installed but creating the request itself fails (a
-- broken network setting, a permission error, a queue that rejects the row). The
-- function raises before recording anything, so the task insert must survive with
-- no request and the task row must stay pending for the recovery path.

begin;

create or replace function net.http_post(
  url text,
  body jsonb default '{}'::jsonb,
  params jsonb default '{}'::jsonb,
  headers jsonb default '{}'::jsonb,
  timeout_milliseconds integer default 5000
) returns bigint
language plpgsql
as $$
begin
  raise exception 'ci-only: request creation failed' using errcode = '08000';
end
$$;

commit;
