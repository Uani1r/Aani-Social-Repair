-- مخطط اختباري مصغّر لحالة "الكائنات موجودة مسبقاً" (20271216000000).
-- يُنشأ قبل الترحيل: الجدولان (بأعمدة إضافية وإعدادات fillfactor) والدالتان
-- بعقدهما الصحيح وصلاحيات إضافية (service_role) لاختبار أن الترحيل لا يغيّر
-- أي شيء قائم. أدوار Supabase + auth.uid() فقط: لا Supabase ولا شبكة.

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

-- الجدولان الموجودان مسبقاً: عمود إضافي وإعداد fillfactor يجب ألا يتغيّرا.
create table public.aani_admin_suspensions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  state text not null default 'active' check (state in ('active', 'reinstated', 'revoked')),
  start_at timestamptz not null default now(),
  end_at timestamptz,
  reason text not null,
  admin_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  pre_existing_marker text
) with (fillfactor = 70);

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
  updated_at timestamptz not null default now(),
  pre_existing_marker text
) with (fillfactor = 70);

alter table public.aani_admin_suspensions enable row level security;
alter table public.aani_admin_appeals enable row level security;

revoke all on table public.aani_admin_suspensions from public, anon, authenticated;
revoke all on table public.aani_admin_appeals from public, anon, authenticated;
grant select, insert, update, delete on public.aani_admin_suspensions to service_role;
grant select, insert, update, delete on public.aani_admin_appeals to service_role;

-- الدالة الموجودة فعلاً (20271201000001) بنفس تعريفها.
create or replace function public.aani_admin_is_suspended(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.aani_admin_suspensions as s
    where s.user_id = p_user_id
      and s.state = 'active'
      and (s.end_at is null or s.end_at > now())
  )
$$;

-- الدالة الموجودة فعلاً (20271206000000) بنفس تعريفها.
create or replace function public.aani_admin_my_suspension()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_s public.aani_admin_suspensions;
  v_a public.aani_admin_appeals;
  v_admin_username text;
  v_pending boolean := false;
begin
  if v_uid is null then
    return jsonb_build_object('suspended', false, 'suspension', null, 'appeal', null, 'canAppeal', false);
  end if;

  select * into v_s
  from public.aani_admin_suspensions
  where user_id = v_uid
    and state = 'active'
    and (end_at is null or end_at > now())
  order by start_at desc
  limit 1;

  if not found then
    select * into v_a
    from public.aani_admin_appeals
    where user_id = v_uid
    order by created_at desc
    limit 1;

    return jsonb_build_object(
      'suspended', false,
      'suspension', null,
      'appeal', case when v_a.id is null then null else to_jsonb(v_a) end,
      'canAppeal', false
    );
  end if;

  select p.username into v_admin_username
  from public.profiles p
  where p.id = v_s.admin_id;

  select * into v_a
  from public.aani_admin_appeals
  where suspension_id = v_s.id
  order by created_at desc
  limit 1;

  v_pending := coalesce(v_a.status in ('new', 'under_review'), false);

  return jsonb_build_object(
    'suspended', true,
    'suspension', to_jsonb(v_s) || jsonb_build_object(
      'admin_username', v_admin_username,
      'effective_state', 'active'
    ),
    'appeal', case when v_a.id is null then null else to_jsonb(v_a) end,
    'canAppeal', not v_pending
  );
end;
$$;

-- الصلاحيات كما وضعها الترحيل الأصلي، مع منحة إضافية مقصودة (service_role)
-- لإثبات أن الترحيل الجديد لا يسحبها ولا يغيّرها.
revoke all on function public.aani_admin_is_suspended(uuid) from public, anon, authenticated;
revoke all on function public.aani_admin_my_suspension() from public, anon;
grant execute on function public.aani_admin_my_suspension() to authenticated, service_role;

-- معرّفات الكائنات القائمة قبل الترحيل: تُقارن بعده لإثبات عدم إعادة الإنشاء.
create table public.aani_test_preexisting_ids (
  kind text primary key,
  object_oid oid not null
);

insert into public.aani_test_preexisting_ids (kind, object_oid) values
  ('suspensions_table', 'public.aani_admin_suspensions'::regclass),
  ('appeals_table', 'public.aani_admin_appeals'::regclass),
  ('is_suspended_function', 'public.aani_admin_is_suspended(uuid)'::regprocedure),
  ('my_suspension_function', 'public.aani_admin_my_suspension()'::regprocedure);

grant usage on schema public to anon, authenticated, service_role;
grant select, insert, update, delete on public.aani_test_preexisting_ids to service_role;
