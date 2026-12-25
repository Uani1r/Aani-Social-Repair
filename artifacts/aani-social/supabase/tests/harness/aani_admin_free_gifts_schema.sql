-- بيئة اختبار الهدايا المجانية للإدارة (20280115000000).
-- تُبنى الجداول الدنيا: auth.users, profiles, follows, user_blocks,
-- notifications, gifts, user_wallets, gift_transactions, aani_wallet_ledger.
-- ثم تُطبَّق الترحيلات (RBAC + permission management + Qi + gifts +
-- wallet sources) ثم 20280115000000، ثم ملف الاختبار.

\set ON_ERROR_STOP on

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end
$$;

create schema if not exists auth;

create table if not exists auth.users (
  id uuid primary key,
  instance_id uuid,
  aud text,
  role text,
  email text,
  encrypted_password text,
  email_confirmed_at timestamptz,
  phone text,
  last_sign_in_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'sub', '')::uuid
$$;

grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text,
  is_private boolean not null default false,
  full_name text,
  avatar_url text,
  city text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.follows (
  follower_id uuid not null references public.profiles (id) on delete cascade,
  following_id uuid not null references public.profiles (id) on delete cascade,
  primary key (follower_id, following_id)
);

create table if not exists public.user_blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_user_id uuid not null references public.profiles (id) on delete cascade,
  primary key (blocker_id, blocked_user_id)
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid,
  actor_id uuid,
  type text,
  content text,
  reference_id uuid,
  created_at timestamptz not null default now()
);

create or replace function public.aani_is_user_blocked(p_user_a uuid, p_user_b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    auth.uid() is not null
    and auth.uid() in (p_user_a, p_user_b)
    and exists (
      select 1
      from public.user_blocks as blocked
      where (blocked.blocker_id = p_user_a and blocked.blocked_user_id = p_user_b)
         or (blocked.blocker_id = p_user_b and blocked.blocked_user_id = p_user_a)
    ),
    false
  );
$$;

-- الحسابات: مالي/إداري/رسمي + عادي + هدف.
insert into auth.users (id, email, phone, last_sign_in_at, created_at) values
  ('a0000000-0000-0000-0000-000000000001', 'anilaw2000@gmail.com', '+9647700000001', now(), now()),
  ('a0000000-0000-0000-0000-000000000002', 'ani.mohammed2000@gmail.com', '+9647700000002', now(), now()),
  ('a0000000-0000-0000-0000-000000000003', 'ilawyerm.a.a@gmail.com', '+9647700000003', now(), now()),
  ('a0000000-0000-0000-0000-000000000004', 'normal@example.com', null, now(), now()),
  ('a0000000-0000-0000-0000-000000000005', 'recipient@example.com', null, now(), now())
on conflict (id) do nothing;

insert into public.profiles (id, username, is_private, full_name) values
  ('a0000000-0000-0000-0000-000000000001', 'founder_fin', false, 'الحساب المالي'),
  ('a0000000-0000-0000-0000-000000000002', 'admin_one', false, 'المشرف الإداري'),
  ('a0000000-0000-0000-0000-000000000003', 'official_account', false, 'الحساب الرسمي'),
  ('a0000000-0000-0000-0000-000000000004', 'normal_user', false, 'مستخدم عادي'),
  ('a0000000-0000-0000-0000-000000000005', 'recipient_user', false, 'مستلم')
on conflict (id) do nothing;

grant usage on schema public to anon, authenticated;
grant select, insert on public.notifications to authenticated;

-- صلاحيات الإنتاج على profiles: RLS (قراءة كل الصفوف، تعديل صاحبها فقط)
-- + منح أعمدة (أقل صلاحية) — لتعكس Supabase production، ولا تتجاوز RLS.
alter table public.profiles enable row level security;
drop policy if exists "Signed-in users can read profiles" on public.profiles;
create policy "Signed-in users can read profiles"
  on public.profiles for select to authenticated
  using (true);
drop policy if exists "Users can create their own profile" on public.profiles;
create policy "Users can create their own profile"
  on public.profiles for insert to authenticated
  with check (id = (select auth.uid()));
drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile"
  on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));
grant select (id, username, is_private, full_name, avatar_url, city, created_at, updated_at)
  on table public.profiles to authenticated;
grant insert on public.profiles to authenticated;