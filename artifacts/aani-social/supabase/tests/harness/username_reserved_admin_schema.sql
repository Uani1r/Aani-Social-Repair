-- امتداد بيئة اختبار الأسماء المحمية والمميزة (فوق username_registry_schema.sql).
-- يضيف بدائل RBAC الفعلية اللازمة للوحة الإدارة (نفس عقد 20271201000000/1
-- و20280102000000: _aani_admin_require و_aani_admin_has_permission
-- و_aani_admin_write_audit وسجل التدقيق الإداري)، وحسابات اختبار إضافية.
-- لا مشروع Supabase حقيقي ولا شبكة: قاعدة CI مؤقتة وحدها.

create table if not exists public.aani_admin_accounts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  capability text not null default 'none'
    check (capability in ('admin', 'financial', 'official', 'none')),
  created_at timestamptz not null default now()
);

create table if not exists public.aani_admin_audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid not null,
  action text not null,
  target_type text not null,
  target_id uuid,
  reason text not null default '',
  result text not null check (result in ('ok', 'error')),
  ref_type text,
  ref_id text,
  sensitive boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.aani_admin_accounts enable row level security;
alter table public.aani_admin_audit_log enable row level security;
revoke all on table public.aani_admin_accounts from public, anon, authenticated;
revoke all on table public.aani_admin_audit_log from public, anon, authenticated;

create or replace function public._aani_admin_capability()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select a.capability from public.aani_admin_accounts as a where a.user_id = auth.uid() limit 1),
    'none');
$$;

-- نفس عقد الصلاحيات الفعلية: الحساب الإداري يملك admin.users.manage افتراضاً،
-- وغيره لا يملكها (يفي باختبار رفض غير المخوّل والاستدعاء المباشر).
create or replace function public.aani_admin_has_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when auth.uid() is null then false
    when public._aani_admin_capability() = 'admin' then p_permission = 'admin.users.manage'
    else false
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
    raise exception 'not authorized: %', p_permission using errcode = '42501';
  end if;
end;
$$;

create or replace function public._aani_admin_write_audit(
  p_action text,
  p_target_type text,
  p_target_id uuid,
  p_reason text,
  p_result text,
  p_ref_type text,
  p_ref_id text,
  p_sensitive boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'auth required' using errcode = '42501';
  end if;
  insert into public.aani_admin_audit_log
    (actor_user_id, action, target_type, target_id, reason, result, ref_type, ref_id, sensitive)
  values
    (auth.uid(), p_action, p_target_type, p_target_id, coalesce(p_reason, ''),
     p_result, p_ref_type, p_ref_id, coalesce(p_sensitive, false));
end;
$$;

revoke all on function public._aani_admin_capability() from public, anon, authenticated;
revoke all on function public.aani_admin_has_permission(text) from public, anon, authenticated;
revoke all on function public._aani_admin_require(text) from public, anon, authenticated;
revoke all on function public._aani_admin_write_audit(text, text, uuid, text, text, text, text, boolean)
  from public, anon, authenticated;

-- حسابات إضافية: مسؤول إداري، وحسابان مستهدفان، وحساب بلا ملف شخصي.
insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'admin@example.com'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'target1@example.com'),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'target2@example.com'),
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'noprofile@example.com')
on conflict (id) do nothing;

insert into public.profiles (id, username, full_name, created_at) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'adminuser', 'Admin Account', now() - interval '9 days'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'target_one', 'Target One', now() - interval '8 days'),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'target_two', 'Target Two', now() - interval '7 days')
on conflict (id) do nothing;

insert into public.aani_admin_accounts (user_id, capability) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'admin')
on conflict (user_id) do update set capability = excluded.capability;
