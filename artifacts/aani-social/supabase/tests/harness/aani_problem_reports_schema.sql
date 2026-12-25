-- مخطط اختباري مصغّر لبلاغات المشاكل (20280105000000).
-- أدوار Supabase + auth.uid + profiles + بدائل مطابقة لدوال RBAC القائمة
-- (النطاق والصلاحية الفعلية والمنح/السحب). لا Supabase ولا شبكة.

create role anon;
create role authenticated;
create role service_role;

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
  select nullif(current_setting('aani.test_uid', true), '')::uuid
$$;

create table public.profiles (
  id uuid primary key,
  full_name text,
  username text,
  avatar_url text
);

-- جدول بلاغات المنشورات الحالي (لقطة مستقلة): يجب ألّا يمسّه شيء هنا.
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid,
  reason text
);

-- نطاق الحساب (بديل الجدول القائم aani_admin_accounts) وصلاحياته الفردية.
create table public.aani_admin_accounts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  capability text not null check (capability in ('financial', 'admin', 'official'))
);

create table public.aani_admin_permissions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  permission text not null,
  granted_by uuid,
  reason text not null default '',
  granted_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  unique (user_id, permission)
);

-- بديل مؤقت قبل الترحيل: يستبدله الترحيل بقائمة الإداريين الفعلية.
create or replace function public._aani_admin_default_permissions(p_capability text)
returns text[]
language sql
immutable
as $$
  select array[]::text[]
$$;

-- بديل مؤقت قبل الترحيل: يستبدله الترحيل بقائمة التفويض الفعلية.
create or replace function public._aani_admin_delegable_permissions()
returns text[]
language sql
immutable
as $$
  select array[]::text[]
$$;

create or replace function public._aani_admin_capability()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select a.capability from public.aani_admin_accounts a where a.user_id = auth.uid() limit 1
$$;

create or replace function public._aani_admin_capability_of(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select a.capability from public.aani_admin_accounts a where a.user_id = p_user_id limit 1
$$;

create or replace function public._aani_admin_is_suspended(p_user_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select false
$$;

-- دالة توافقية باسم الدالة الإنتاجية: جسمها يستدعي البديل الاختباري أعلاه.
create or replace function public.aani_admin_is_suspended(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public._aani_admin_is_suspended(p_user_id)
$$;
revoke all on function public.aani_admin_is_suspended(uuid)
  from public, anon, authenticated;

-- حساب محمي واحد في الاختبار (كما في الحسابات الثلاثة المعتمدة).
create or replace function public._aani_admin_is_protected(p_user_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_user_id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'::uuid
$$;

create or replace function public._aani_admin_is_delegable(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_permission = any (public._aani_admin_delegable_permissions())
$$;

create or replace function public._aani_admin_override_state(p_user_id uuid, p_permission text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when o.revoked_at is not null then 'revoked' else 'granted' end
  from public.aani_admin_permissions o
  where o.user_id = p_user_id
    and o.permission = p_permission
    and (o.revoked_at is not null or o.expires_at is null or o.expires_at > now())
  limit 1
$$;

-- الصلاحيات الفعلية: الافتراضية (دون المسحوبة) + الممنوحة غير المنتهية.
create or replace function public._aani_admin_effective_permissions(
  p_user_id uuid,
  p_capability text
)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(x.permission order by x.permission), '{}'::text[])
  from (
    select d.permission
    from unnest(public._aani_admin_default_permissions(coalesce(p_capability, 'none'))) as d (permission)
    where not exists (
      select 1 from public.aani_admin_permissions o
      where o.user_id = p_user_id and o.permission = d.permission and o.revoked_at is not null
    )
    union
    select o.permission
    from public.aani_admin_permissions o
    where o.user_id = p_user_id
      and o.revoked_at is null
      and (o.expires_at is null or o.expires_at > now())
      and o.permission = any (public._aani_admin_delegable_permissions())
  ) as x
$$;

create or replace function public._aani_admin_require(p_permission text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.aani_admin_has_permission(p_permission) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
end;
$$;

-- رفض منظّم مطابق للدالة القائمة: ok=false وسبب عربي بلا تغيير.
create or replace function public._aani_admin_refuse(
  p_action text,
  p_target_id uuid,
  p_permission text,
  p_reason text,
  p_message text
)
returns jsonb
language sql
as $$
  select jsonb_build_object('ok', false, 'error', p_message)
$$;

-- سطر تدقيق وهمي (التدقيق الحقيقي في الإنتاج).
create or replace function public._aani_admin_write_audit(
  p_action text,
  p_target_type text,
  p_target_id uuid,
  p_reason text,
  p_result text,
  p_permission_kind text,
  p_permission text,
  p_critical boolean
)
returns void
language sql
as $$
  select null
$$;

-- بديل مطابق لدالة السحب القائمة (لم تُغيَّر في هذا الترحيل): تكتب صف السحب
-- نفسه (revoked_at) بعد التحقق من أن الصلاحية فعّالة، فلا تتغيّر بقية الصلاحيات.
create or replace function public.aani_admin_revoke_permission(
  p_user_id uuid,
  p_permission text,
  p_reason text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not (
    p_permission = any (
      public._aani_admin_effective_permissions(
        p_user_id, coalesce(public._aani_admin_capability_of(p_user_id), 'none')
      )
    )
  ) then
    return jsonb_build_object('ok', false, 'error', 'لا صلاحية فعّالة بهذا المفتاح.');
  end if;
  insert into public.aani_admin_permissions
    (user_id, permission, granted_by, reason, granted_at, revoked_at)
  values (p_user_id, p_permission, auth.uid(), coalesce(p_reason, ''), now(), now())
  on conflict (user_id, permission) do update
    set granted_by = excluded.granted_by,
        reason = excluded.reason,
        revoked_at = now();
  return jsonb_build_object('ok', true, 'userId', p_user_id, 'permission', p_permission, 'granted', false);
end;
$$;

grant usage on schema public to anon, authenticated, service_role;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
grant select, insert, update, delete on public.profiles to service_role;
grant select, insert, update, delete on public.reports to service_role;
grant select, insert, update, delete on public.aani_admin_accounts to service_role;
grant select, insert, update, delete on public.aani_admin_permissions to service_role;
