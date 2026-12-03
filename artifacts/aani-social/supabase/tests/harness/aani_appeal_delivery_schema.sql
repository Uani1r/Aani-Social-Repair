-- مخطط اختباري مصغّر لتسليم الطعن (20271217000000) — PostgreSQL 17 فقط.
-- يُبنى قبل الترحيل: الأدوار، auth.uid()، جداول التعطيل والطعون (موجودة مسبقاً)،
-- دوال الإدارة المساعدة، ومخطط storage مصغّر (buckets/objects/foldername).
-- الترحيل موجود أيضاً بالواجهة القديمة (uuid,text,text) بصلاحيات عملاء، ليثبت
-- الترحيل سحب تنفيذها. لا Supabase ولا شبكة.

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

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text
);

-- جداول موجودة مسبقاً (تُطبَّق في الإنتاج بـ20271201000001/20271206000000).
create table public.aani_admin_suspensions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  state text not null default 'active' check (state in ('active', 'reinstated', 'revoked')),
  start_at timestamptz not null default now(),
  end_at timestamptz,
  reason text not null,
  admin_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.aani_admin_appeals (
  id uuid primary key default gen_random_uuid(),
  suspension_id uuid not null references public.aani_admin_suspensions (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  status text not null default 'new' check (status in ('new', 'under_review', 'accepted', 'rejected')),
  reason text not null,
  notes text,
  attachments jsonb not null default '[]'::jsonb,
  reviewer_id uuid references auth.users (id) on delete set null,
  review_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index aani_admin_appeals_open_unique
  on public.aani_admin_appeals (user_id)
  where status in ('new', 'under_review');

alter table public.aani_admin_suspensions enable row level security;
alter table public.aani_admin_appeals enable row level security;
revoke all on table public.aani_admin_suspensions from public, anon, authenticated;
revoke all on table public.aani_admin_appeals from public, anon, authenticated;

-- دوال الإدارة المساعدة (تُطبَّق في الإنتاج بـ20271201000000/20271201000001):
-- الصلاحية تُحاكى بمفتاح جلسة `aani.test_admin` (on = مسؤول مخوّل).
create table public.aani_test_audit (
  id bigserial primary key,
  action text not null,
  target_id uuid,
  reason text,
  result text,
  ref_id text
);

create or replace function public.aani_admin_has_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(current_setting('aani.test_admin', true), '') = 'on'
    and p_permission = 'admin.users.suspend'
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
    raise exception 'permission denied' using errcode = '42501';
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
  p_changed boolean
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.aani_test_audit (action, target_id, reason, result, ref_id)
  values (p_action, p_target_id, p_reason, p_result, p_ref_id)
$$;

-- الواجهة القديمة المسببة للخلل: يتجاوز المرفق ومنع التكرار، ويُمنح للعملاء.
create or replace function public.aani_admin_submit_appeal(
  p_suspension_id uuid,
  p_reason text,
  p_notes text
)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select jsonb_build_object('ok', true)
$$;
grant execute on function public.aani_admin_submit_appeal(uuid, text, text) to authenticated, anon;

-- ---------------------------------------------------------------------
-- مخطط storage المصغّر: الحاوية والكائنات ودالة المجلد (سياسات RLS).
-- ---------------------------------------------------------------------
create schema storage;

create table storage.buckets (
  id text primary key,
  name text not null,
  public boolean not null default false,
  file_size_limit bigint,
  allowed_mime_types text[]
);

create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text not null references storage.buckets (id),
  name text not null,
  owner_id text,
  metadata jsonb
);

alter table storage.objects enable row level security;

create or replace function storage.foldername(name text)
returns text[]
language sql
immutable
as $$
  select (string_to_array(name, '/'))[1:greatest(array_length(string_to_array(name, '/'), 1) - 1, 0)]
$$;

grant usage on schema public to anon, authenticated, service_role;
