-- هارنس اختبار محادثات الدعم (CI فقط، قاعدة معزولة).
-- يوفّر auth.users/auth.uid والأدوار وpublic.profiles وstubs الحد الأدنى من
-- نظام RBAC بنفس توقيعات الدوال الإنتاجية التي يعتمد عليها الترحيل.

create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

create schema if not exists auth;
create table auth.users (
  id uuid primary key,
  email text
);
create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text,
  full_name text,
  avatar_url text
);

-- أدوار صلاحيات الإدارة (نسخة مبسطة faithful لتوقيعات الإنتاج).
create or replace function public._aani_admin_default_permissions(p_capability text)
returns text[]
language sql
immutable
as $$
  select case p_capability
    when 'financial' then array[
      'financial.balance.read','financial.payments.read','financial.transfers.write',
      'financial.withdrawals.manage','financial.records.read'
    ]
    when 'admin' then array[
      'admin.users.manage','admin.users.suspend','admin.users.delete','admin.content.moderate',
      'admin.posts.recommend','admin.reports.review','admin.messages.review',
      'admin.roles.delegate','admin.system.diagnostics','admin.audit.read','admin.ads.manage'
    ]
    when 'official' then array[
      'core.official.posts.create','core.official.announcements.create','core.official.notifications.send'
    ]
    else array[]::text[]
  end
$$;

create or replace function public._aani_admin_opt_in_permissions()
returns text[]
language sql
immutable
as $$
  select array['admin.problem_reports.read','admin.gifts.grant','profile.visitors.read']::text[]
$$;

create or replace function public._aani_admin_is_opt_in(p_permission text)
returns boolean
language sql
immutable
as $$
  select p_permission = any (public._aani_admin_opt_in_permissions())
$$;

create or replace function public._aani_admin_capability()
returns text
language sql
stable
as $$
  select coalesce(nullif(current_setting('test.capability', true), ''), 'admin')
$$;

create or replace function public._aani_admin_override_state(p_user_id uuid, p_permission text)
returns text
language sql
stable
as $$
  select case
    when p_permission = any (string_to_array(coalesce(current_setting('test.granted', true), ''), ',')) then 'granted'
    when p_permission = any (string_to_array(coalesce(current_setting('test.revoked', true), ''), ',')) then 'revoked'
    else ''
  end
$$;

create or replace function public._aani_admin_is_delegable(p_permission text)
returns boolean
language sql
stable
as $$
  select p_permission = any (public._aani_admin_default_permissions('admin'))
    or p_permission = any (public._aani_admin_opt_in_permissions())
$$;

create or replace function public.aani_admin_has_permission(p_permission text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cap text := coalesce(public._aani_admin_capability(), 'none');
  v_state text;
begin
  if auth.uid() is null then
    return false;
  end if;
  if v_cap in ('financial', 'official') then
    return p_permission = any (public._aani_admin_default_permissions(v_cap));
  end if;
  if p_permission = 'admin.roles.delegate' then
    return v_cap = 'admin';
  end if;
  if not public._aani_admin_is_delegable(p_permission) then
    return false;
  end if;
  v_state := public._aani_admin_override_state(auth.uid(), p_permission);
  if v_state = 'revoked' then return false; end if;
  if v_state = 'granted' then return true; end if;
  if public._aani_admin_is_opt_in(p_permission) then return false; end if;
  return v_cap = 'admin';
end;
$$;

create or replace function public._aani_admin_require(p_permission text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.aani_admin_has_permission(p_permission) then
    raise exception 'ADMIN_PERMISSION_REQUIRED: %', p_permission using errcode = '42501';
  end if;
end;
$$;

grant usage on schema public to anon, authenticated, service_role;

-- بديل مبسط لجدول Realtime في Supabase لاختبار سياسة القنوات الخاصة.
create schema if not exists realtime;
create table realtime.messages (
  id bigserial primary key,
  topic text not null,
  extension text not null default 'broadcast',
  payload jsonb,
  event text,
  private boolean not null default true,
  inserted_at timestamptz not null default now()
);
create or replace function realtime.topic()
returns text
language sql
stable
as $$
  select nullif(current_setting('realtime.topic', true), '')
$$;
grant usage on schema realtime to anon, authenticated, service_role;
grant select, insert on realtime.messages to anon, authenticated, service_role;
grant usage, select on sequence realtime.messages_id_seq to anon, authenticated, service_role;
grant execute on function realtime.topic() to anon, authenticated, service_role;
alter table realtime.messages enable row level security;
