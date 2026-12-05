-- بيئة اختبار إدارة الصلاحيات الفردية (20280102000000).
--
-- تُبنى هنا فقط الجداول التي تلمسها الترحيلات والاختبار، بشكل مطابق للمخطط
-- الإنتاجي في الأعمدة المستخدمة: auth.users (بريد/اسم/آخر دخول)، profiles
-- (الحقول التي يقرأها بحث الحسابات)، والحسابات المعتمدة الثلاثة.
-- لا مشروع Supabase حقيقي ولا بيانات حقيقية.
--
-- الترتيب في CI: هذا الملف، ثم 20271201000000، ثم 20271201000001، ثم
-- 20280102000000، ثم ملف الاختبار aani_admin_permission_management.test.sql.

\set ON_ERROR_STOP on

create schema if not exists auth;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin;
  end if;
end
$$;

create table if not exists auth.users (
  id uuid primary key,
  email text,
  phone text,
  last_sign_in_at timestamptz,
  created_at timestamptz not null default now()
);

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text,
  full_name text,
  avatar_url text,
  city text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
revoke all on table public.profiles from public, anon;
grant select on table public.profiles to authenticated;

-- الحسابات: مالي / إداري / رسمي (المعتمدة الثلاثة، تُشتق نطاقاتها من الترحيل
-- بالبريد) + ثلاثة حسابات عادية بلا نطاق، اثنان منها هدفان للمنح، وحساب سابع
-- مسجّل في auth.users **بلا صف profiles**: يثبت أن البحث يبدأ من auth.users
-- فلا يُستبعد أي حساب مسجّل عند غياب ملفه الشخصي.
insert into auth.users (id, email, phone, last_sign_in_at, created_at) values
  ('a0000000-0000-0000-0000-000000000001', 'anilaw2000@gmail.com', '+9647700000001', now() - interval '3 hours', now() - interval '90 days'),
  ('a0000000-0000-0000-0000-000000000002', 'ani.mohammed2000@gmail.com', '+9647700000002', now() - interval '2 hours', now() - interval '80 days'),
  ('a0000000-0000-0000-0000-000000000003', 'ilawyerm.a.a@gmail.com', '+9647700000003', now() - interval '1 hours', now() - interval '70 days'),
  ('a0000000-0000-0000-0000-000000000004', 'normal@example.com', null, now() - interval '40 minutes', now() - interval '30 days'),
  ('a0000000-0000-0000-0000-000000000005', 'second@example.com', null, now() - interval '30 minutes', now() - interval '20 days'),
  ('a0000000-0000-0000-0000-000000000006', 'third@example.com', null, now() - interval '20 minutes', now() - interval '10 days'),
  ('a0000000-0000-0000-0000-000000000007', 'noprofile@example.com', null, now() - interval '10 minutes', now() - interval '5 days')
on conflict (id) do nothing;

insert into public.profiles (id, username, full_name, avatar_url, city, created_at) values
  ('a0000000-0000-0000-0000-000000000001', 'founder_fin', 'الحساب المالي', null, 'بغداد', now() - interval '90 days'),
  ('a0000000-0000-0000-0000-000000000002', 'admin_one', 'المشرف الإداري', null, 'بغداد', now() - interval '80 days'),
  ('a0000000-0000-0000-0000-000000000003', 'official_account', 'الحساب الرسمي', null, 'بغداد', now() - interval '70 days'),
  ('a0000000-0000-0000-0000-000000000004', 'normal_user', 'مستخدم عادي', null, 'البصرة', now() - interval '30 days'),
  ('a0000000-0000-0000-0000-000000000005', 'second_user', 'مستخدم ثانٍ', null, 'الموصل', now() - interval '20 days'),
  ('a0000000-0000-0000-0000-000000000006', 'third_user', 'مستخدم ثالث', null, 'كربلاء', now() - interval '10 days')
on conflict (id) do nothing;

grant usage on schema public to anon, authenticated;
