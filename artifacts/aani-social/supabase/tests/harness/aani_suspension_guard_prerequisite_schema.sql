-- مخطط اختباري مصغّر لمتطلب حارس التعطيل (20271212500000).
-- أدوار Supabase + auth.uid() + جدول التعطيل ودالته فقط: لا Supabase ولا شبكة.

create role anon;
create role authenticated;
create role service_role;

create schema if not exists auth;

create table auth.users (
  id uuid primary key
);

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('aani.test_uid', true), '')::uuid
$$;

create table public.aani_admin_suspensions (
  user_id uuid not null,
  state text not null,
  start_at timestamptz not null default now(),
  end_at timestamptz
);

create or replace function public.aani_admin_is_suspended(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.aani_admin_suspensions as suspension
    where suspension.user_id = p_user_id
      and suspension.state = 'active'
      and (suspension.end_at is null or suspension.end_at > now())
  )
$$;

grant usage on schema public to anon, authenticated, service_role;
