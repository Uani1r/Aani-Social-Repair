-- بيئة اختبار لوحة الإدارة الجديدة (20261129155915).
--
-- تُبنى هنا فقط الجداول التي تلمسها الترحيلات والاختبار، بشكل مطابق للمخطط
-- الإنتاجي في الأعمدة المستخدمة: auth.users (بريد/هاتف/آخر دخول)، profiles
-- (الحقول المسموحة)، posts، stories، reports، story_reports، device_tokens،
-- notification_outbox. لا مشروع Supabase حقيقي ولا بيانات حقيقية.
--
-- الترتيب في CI: هذا الملف، ثم الترحيلات 20271201000000 و20271201000001
-- و20261129155915، ثم ملف الاختبار aani_admin_console.test.sql. (لا يُطبَّق
-- 20271201000004 لأن حارسه يخص جداول تفاعل اجتماعي لا تلمسها دوال هذه اللوحة.)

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

-- الحقول التي تقرأها aani_admin_user_details عبر to_jsonb(u).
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

-- الملفات الشخصية: الأعمدة التي تقرأها اللوحة فقط (لا تُخترع أعمدة أخرى).
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text,
  full_name text,
  avatar_url text,
  city text,
  location text,
  birth_date date,
  is_deactivated boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists profiles_console_read on public.profiles;
create policy profiles_console_read on public.profiles
  for select to authenticated using (true);
grant select on public.profiles to authenticated;

-- المنشورات: الأعمدة التي تقرأها لوحة الإدارة (النوع والوجهة والرؤية والوسائط).
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  content text not null default '',
  type text not null default 'text',
  destination text not null default 'feed',
  visibility text not null default 'public',
  media_url text,
  media_urls text[],
  created_at timestamptz not null default now()
);

-- القصص: الأعمدة التي تقرأها لوحة الإدارة (الوسائط والنص والجمهور والمدة).
create table if not exists public.stories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  media_url text,
  media_type text not null default 'text',
  caption text,
  is_close_friends boolean not null default false,
  duration_seconds integer not null default 5,
  timed_texts jsonb not null default '[]'::jsonb,
  expires_at timestamptz not null default (now() + interval '24 hours'),
  created_at timestamptz not null default now()
);

-- بلاغات المنشورات: الشكل الإنتاجي (post_id/reporter_id/reported_user_id).
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  post_id uuid references public.posts (id) on delete cascade,
  user_id uuid,
  reporter_id uuid not null references auth.users (id) on delete cascade,
  reported_user_id uuid references auth.users (id) on delete set null,
  reason text not null,
  status text not null default 'pending',
  created_at timestamptz not null default now()
);

-- بلاغات القصص: الشكل بعد الترحيل 20261125110618 (بما فيه reported_user_id
-- الإنتاجي؛ الترحيل 20271225000000 يتحقّق منه مقابل صاحب القصة).
create table if not exists public.story_reports (
  id uuid primary key default gen_random_uuid(),
  story_id uuid references public.stories (id) on delete cascade,
  reporter_id uuid not null references auth.users (id) on delete cascade,
  reported_user_id uuid references auth.users (id) on delete set null,
  reason text not null default '',
  status text not null default 'pending',
  created_at timestamptz not null default now()
);

-- بلاغات الحسابات (20261115000000/20261225000000): بلاغ الملف الشخصي ومشاهد
-- القصة والمحادثة. القائمة الموحّدة تقرأها، والقرار يكتب حالتها.
create table if not exists public.user_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references auth.users (id) on delete cascade,
  reported_user_id uuid not null references auth.users (id) on delete cascade,
  category text not null default 'other'
    check (category in ('spam', 'harassment', 'hate', 'fake_account', 'other')),
  details text not null default '',
  status text not null default 'pending'
    check (status in ('pending', 'reviewing', 'resolved', 'rejected')),
  created_at timestamptz not null default now(),
  constraint aani_user_reports_not_self check (reporter_id <> reported_user_id)
);

alter table public.user_reports enable row level security;
revoke all on table public.user_reports from public, anon, authenticated;
grant select on table public.user_reports to authenticated;

create table if not exists public.device_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  platform text not null,
  provider text not null default 'fcm',
  token text not null default '',
  installation_id text,
  device_name text,
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz,
  metadata jsonb not null default '{}'::jsonb
);

create table if not exists public.notification_outbox (
  id uuid primary key default gen_random_uuid(),
  status text not null default 'pending' check (status in ('pending', 'processing', 'sent', 'failed')),
  last_error text,
  created_at timestamptz not null default now()
);

-- الحسابات: مالي / إداري / رسمي / عادي / هدف (يبقى none).
insert into auth.users (id, email, phone, last_sign_in_at) values
  ('a0000000-0000-0000-0000-000000000001', 'anilaw2000@gmail.com', '+9647700000001', now() - interval '3 hours'),
  ('a0000000-0000-0000-0000-000000000002', 'ani.mohammed2000@gmail.com', '+9647700000002', now() - interval '2 hours'),
  ('a0000000-0000-0000-0000-000000000003', 'ilawyerm.a.a@gmail.com', '+9647700000003', now() - interval '1 hours'),
  ('a0000000-0000-0000-0000-000000000004', 'normal@example.com', null, now() - interval '30 minutes'),
  ('a0000000-0000-0000-0000-000000000005', 'target@example.com', null, now() - interval '10 minutes')
on conflict (id) do nothing;

insert into public.profiles (id, username, full_name, avatar_url, city, location, birth_date, created_at) values
  ('a0000000-0000-0000-0000-000000000001', 'founder_fin', 'الحساب المالي', null, 'بغداد', 'بغداد/الكرادة', '1990-01-01', now() - interval '60 days'),
  ('a0000000-0000-0000-0000-000000000002', 'admin_one', 'المشرف الإداري', null, 'بغداد', 'بغداد/الجادرية', '1991-02-02', now() - interval '50 days'),
  ('a0000000-0000-0000-0000-000000000003', 'official_account', 'الحساب الرسمي', null, 'بغداد', null, null, now() - interval '40 days'),
  ('a0000000-0000-0000-0000-000000000004', 'normal_user', 'مستخدم عادي', null, 'البصرة', null, null, now() - interval '30 days'),
  ('a0000000-0000-0000-0000-000000000005', 'target_user', 'حساب هدف للاختبار', null, 'الموصل', null, null, now() - interval '20 days')
on conflict (id) do nothing;

-- محتوى للترويج وللبلاغات.
insert into public.posts (id, user_id, content) values
  ('c0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000004', 'منشور تجريبي قابل للبلاغ'),
  ('c0000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000005', 'منشور آخر للترويج')
on conflict (id) do nothing;

insert into public.stories (id, user_id) values
  ('d0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000004')
on conflict (id) do nothing;

-- بلاغ منشور معلّق + بلاغ قصة معلّق + بلاغ منشور محسوم سابقاً.
insert into public.reports (id, post_id, reporter_id, reported_user_id, reason, status, created_at) values
  ('e0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-000000000001',
   'a0000000-0000-0000-0000-000000000005', 'a0000000-0000-0000-0000-000000000004',
   'إساءة في المنشور', 'pending', now() - interval '5 hours'),
  ('e0000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0000-000000000002',
   'a0000000-0000-0000-0000-000000000004', 'a0000000-0000-0000-0000-000000000005',
   'بلاغ قديم محسوم', 'resolved', now() - interval '4 days')
on conflict (id) do nothing;

insert into public.story_reports (id, story_id, reporter_id, reason, status, created_at) values
  ('f0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001',
   'a0000000-0000-0000-0000-000000000005', 'قصة مخالفة', 'pending', now() - interval '3 hours')
on conflict (id) do nothing;

-- جهازان: أحدهما ملغى.
insert into public.device_tokens (user_id, platform, device_name, installation_id, last_seen_at, revoked_at) values
  ('a0000000-0000-0000-0000-000000000004', 'ios', 'iPhone 15', 'install-ios-1', now() - interval '1 hours', null),
  ('a0000000-0000-0000-0000-000000000004', 'android', 'Pixel 8', 'install-android-1', now() - interval '6 hours', now() - interval '5 hours')
on conflict do nothing;

insert into public.notification_outbox (status, last_error, created_at) values
  ('sent', null, now() - interval '4 hours'),
  ('failed', 'FCM 400 invalid argument', now() - interval '2 hours'),
  ('pending', null, now() - interval '1 hours')
on conflict do nothing;

grant usage on schema public to anon, authenticated;
