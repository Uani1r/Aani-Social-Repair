-- =====================================================================
-- بيئة اختبار دوال النطاق الشخصي (تُطبَّق قبل الترحيلات الحقيقية)
-- =====================================================================
-- توفّر فقط ما تحتاجه الترحيلات المسجّلة نفسها: auth (users/sessions/uid)،
-- الأدوار، public.profiles بالأعمدة التي تسمّيها، وجدول مجتمع واحد ليُغلَّف
-- ويُثبت أن قراءته تبقى محجوبة عن الحساب المعطّل.
-- لا تُنسخ أي دالة إنتاجية هنا: الدوال تُنشأ بترحيلاتها الحقيقية لاحقاً.
-- =====================================================================

create schema if not exists auth;
create schema if not exists storage;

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

-- أدوار العميل ليست فائقة ولا مالكة: سحب الصلاحيات فعّال عليها.
do $$
begin
  if (select rolsuper from pg_roles where rolname = 'service_role') then
    alter role service_role nosuperuser;
  end if;
end
$$;

create table if not exists auth.users (
  id uuid primary key,
  email text
);

create table if not exists auth.sessions (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  refreshed_at timestamptz,
  user_agent text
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

-- الملفات: الأعمدة التي تسمّيها الترحيلات (20270308000000، 20270312000000،
-- 20270314000000، 20271201000000/01، 20271206000000).
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text,
  full_name text,
  display_name text not null default 'New member',
  avatar_url text,
  birth_date date,
  gender text,
  is_verified boolean not null default false,
  is_deactivated boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists aani_scope_profiles_select on public.profiles;
create policy aani_scope_profiles_select on public.profiles
  for select to authenticated using (true);

drop policy if exists aani_scope_profiles_update on public.profiles;
create policy aani_scope_profiles_update on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

grant select, update, insert on public.profiles to authenticated;

-- وسائط التخزين: سياسات مرفقات الطعن في 20271206000000 تحتاج الجدول.
create table if not exists storage.buckets (
  id text primary key,
  name text,
  public boolean not null default false,
  file_size_limit bigint,
  allowed_mime_types text[]
);

create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text,
  name text,
  owner uuid,
  owner_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- مرفق واحد للحساب الثاني، بالملكية والبيانات الوصفية التي يقرأها تقديم الطعن.
insert into storage.objects (bucket_id, name, owner, owner_id, metadata)
values (
  'appeal-attachments',
  'a0000000-0000-0000-0000-000000000004/scope.png',
  'a0000000-0000-0000-0000-000000000004',
  'a0000000-0000-0000-0000-000000000004',
  '{"mimetype": "image/png", "size": "1024"}'::jsonb
)
on conflict do nothing;

alter table storage.objects enable row level security;

-- دالتا مسار التخزين اللتان تستخدمهما سياسات المرفقات (نسخ دلالة Supabase).
create or replace function storage.foldername(p_name text)
returns text[]
language sql
immutable
as $$
  select string_to_array(coalesce(p_name, ''), '/');
$$;

create or replace function storage.filename(p_name text)
returns text
language sql
immutable
as $$
  select (string_to_array(coalesce(p_name, ''), '/'))[
    greatest(array_length(string_to_array(coalesce(p_name, ''), '/'), 1), 1)
  ];
$$;

-- سطح مجتمع واحد: يُغلَّف بغلاف التعطيل، فتُثبت الاختبارات أن قراءته تبقى
-- محجوبة عن المعطّل بينما دوال النطاق الشخصي تعمل له.
create table if not exists public.aani_scope_test_posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  body text not null
);

alter table public.aani_scope_test_posts enable row level security;
revoke all on table public.aani_scope_test_posts from public, anon, authenticated;

create or replace function public.aani_scope_test_feed()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(to_jsonb(post) order by post.body), '[]'::jsonb)
  from public.aani_scope_test_posts as post;
$$;

revoke all on function public.aani_scope_test_feed() from public, anon;
grant execute on function public.aani_scope_test_feed() to authenticated;

-- الحسابات المعتمدة الخمسة (البريد يحدد النطاق في 20271201000000).
insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-000000000001', 'anilaw2000@gmail.com'),
  ('a0000000-0000-0000-0000-000000000002', 'ani.mohammed2000@gmail.com'),
  ('a0000000-0000-0000-0000-000000000003', 'ilawyerm.a.a@gmail.com'),
  ('a0000000-0000-0000-0000-000000000004', 'normal@example.com'),
  ('a0000000-0000-0000-0000-000000000005', 'second.admin@example.com')
on conflict (id) do nothing;

insert into public.profiles (id, username, full_name) values
  ('a0000000-0000-0000-0000-000000000001', 'founder_fin', 'Founder Fin'),
  ('a0000000-0000-0000-0000-000000000002', 'admin_one', 'Admin One'),
  ('a0000000-0000-0000-0000-000000000003', 'official_account', 'Official Account'),
  ('a0000000-0000-0000-0000-000000000004', 'normal_user', 'Normal User'),
  ('a0000000-0000-0000-0000-000000000005', 'target_user', 'Target User')
on conflict (id) do nothing;

-- جلستان للمستخدم المالي، وجلسة واحدة للحساب العادي: يكفي لإثبات أن قراءة
-- الجلسات تخصّ صاحبها وحده.
insert into auth.sessions (id, user_id, user_agent) values
  ('c0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'scope-current'),
  ('c0000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000001', 'scope-other'),
  ('c0000000-0000-0000-0000-000000000003', 'a0000000-0000-0000-0000-000000000004', 'scope-normal')
on conflict (id) do nothing;

insert into public.aani_scope_test_posts (user_id, body) values
  ('a0000000-0000-0000-0000-000000000001', 'منشور اختباري أول'),
  ('a0000000-0000-0000-0000-000000000004', 'منشور اختباري ثانٍ');
