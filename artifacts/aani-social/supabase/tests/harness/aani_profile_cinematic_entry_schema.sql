-- بيئة اختبار Profile Cinematic Entry (20280125000000).
--
-- تُبنى هنا الجداول الدنيا فقط: auth.users وprofiles (كما في بيئة اختبار
-- الهدايا المجانية)، ثم تُطبَّق الترحيلات: RBAC الإدارة، أفعال اللوحة، إدارة
-- الصلاحيات الفردية، ثم 20280125000000، ثم ملف الاختبار.
-- لا مشروع Supabase حقيقي ولا بيانات حقيقية.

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

-- الحسابات: مالي/إداري/رسمي (المعتمدة الثلاثة) + حسابان عاديان للمنح.
insert into auth.users (id, email, phone, last_sign_in_at, created_at) values
  ('a0000000-0000-0000-0000-000000000001', 'anilaw2000@gmail.com', '+9647700000001', now(), now()),
  ('a0000000-0000-0000-0000-000000000002', 'ani.mohammed2000@gmail.com', '+9647700000002', now(), now()),
  ('a0000000-0000-0000-0000-000000000003', 'ilawyerm.a.a@gmail.com', '+9647700000003', now(), now()),
  ('a0000000-0000-0000-0000-000000000004', 'normal@example.com', null, now(), now()),
  ('a0000000-0000-0000-0000-000000000005', 'second@example.com', null, now(), now()),
  ('a0000000-0000-0000-0000-000000000006', 'delete@example.com', null, now(), now())
on conflict (id) do nothing;

insert into public.profiles (id, username, is_private, full_name) values
  ('a0000000-0000-0000-0000-000000000001', 'founder_fin', false, 'الحساب المالي'),
  ('a0000000-0000-0000-0000-000000000002', 'admin_one', false, 'المشرف الإداري'),
  ('a0000000-0000-0000-0000-000000000003', 'official_account', false, 'الحساب الرسمي'),
  ('a0000000-0000-0000-0000-000000000004', 'normal_user', false, 'مستخدم عادي'),
  ('a0000000-0000-0000-0000-000000000005', 'second_user', false, 'مستخدم ثانٍ')
on conflict (id) do nothing;

grant usage on schema public to anon, authenticated;
