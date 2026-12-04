-- مخطط اختباري مصغّر لمنع مراسلة الحساب المعطّل (20271219000000).
-- يُبنى قبل الترحيل: الأدوار، auth.uid()، auth.users، profiles، جدول التعطيل
-- القائم (20271201000004)، وجدول الرسائل. لا Supabase ولا شبكة.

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

-- الجدول القائم: الحالة والبداية والنهاية (نهاية NULL = تعطيل دائم).
create table public.aani_admin_suspensions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  state text not null default 'active' check (state in ('active', 'reinstated', 'revoked')),
  start_at timestamptz not null default now(),
  end_at timestamptz,
  reason text not null default 'test',
  created_at timestamptz not null default now()
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users (id) on delete cascade,
  recipient_id uuid references auth.users (id) on delete cascade,
  content text not null default '',
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.aani_admin_suspensions enable row level security;
alter table public.messages enable row level security;

revoke all on table public.profiles from public, anon, authenticated;
revoke all on table public.aani_admin_suspensions from public, anon, authenticated;
revoke all on table public.messages from public, anon, authenticated;

grant usage on schema public to anon, authenticated, service_role;
