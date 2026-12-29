begin;

create or replace function public.aani_admin_effective_suspension_state(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case
      when s.state = 'active' and (s.end_at is null or s.end_at > now()) then 'active'
      when s.state = 'active' then 'expired'
      else s.state
    end
    from public.aani_admin_suspensions s
    where s.user_id = p_user_id
    order by
      case when s.state = 'active' and (s.end_at is null or s.end_at > now()) then 0 else 1 end,
      s.start_at desc
    limit 1
  ), 'none');
$$;

revoke all on function public.aani_admin_effective_suspension_state(uuid)
  from public, anon, authenticated;

do $$
declare
  v_source text;
  v_result text;
begin
  if to_regclass('public.aani_admin_suspensions') is null then
    raise exception 'ASSERT: aani_admin_suspensions table is missing';
  end if;

  if not exists (
    select 1
    from pg_proc proc
    join pg_namespace namespace on namespace.oid = proc.pronamespace
    where namespace.nspname = 'public'
      and proc.proname = 'aani_admin_effective_suspension_state'
      and proc.prosecdef
      and proc.provolatile = 's'
      and coalesce(array_to_string(proc.proconfig, ','), '') ~ '^search_path=(""|)$'
  ) then
    raise exception 'ASSERT: helper must be SECURITY DEFINER, STABLE, with empty search_path';
  end if;

  v_source := pg_get_functiondef(
    to_regprocedure('public.aani_admin_effective_suspension_state(uuid)')
  );

  if position('end_at > now()' in v_source) = 0 then
    raise exception 'ASSERT: helper must evaluate suspension expiry using database time';
  end if;

  v_result := public.aani_admin_effective_suspension_state(
    'a0000000-0000-0000-0000-0000000000ff'
  );

  if v_result <> 'none' then
    raise exception 'ASSERT: account without suspensions must return none, got %', v_result;
  end if;
end
$$;

commit;
