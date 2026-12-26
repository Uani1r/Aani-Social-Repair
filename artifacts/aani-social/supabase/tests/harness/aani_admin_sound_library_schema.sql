-- بيئة اختبار مكتبة الأصوات الإدارية (20280130000000).
--
-- تُبنى هنا فقط المتطلبات الفعلية للترحيل: auth.uid()، وpublic.profiles،
-- وpublic.sounds، والمنشورات والقصص بعلاقة sound_id مضبوطة بـ ON DELETE SET NULL،
-- وجدول media_assets لملفات الوسائط المشتركة. RBAC وسجل التدقيق يأتيان من
-- ترحيلَي لوحة الإدارة 20271201000000 و20271201000001 المطبَّقين بعده.
-- لا مشروع Supabase حقيقي ولا بيانات حقيقية.
--
-- الترتيب في CI: هذا الملف، ثم 20271201000000، ثم 20271201000001، ثم
-- 20280130000000 مرتين (idempotency)، ثم ملف الاختبار
-- aani_admin_sound_library.test.sql.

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

-- الملفات الشخصية: الحقول التي يقرأها الترحيل (اسم العرض والأسماء) فقط.
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text,
  full_name text,
  display_name text not null default 'New member',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- الأصوات: الشكل الإنتاجي للحقول التي تقرأها دالة القائمة وتُحذف بها الصفوف.
create table if not exists public.sounds (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  source_video_url text,
  preview_url text,
  creator_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists sounds_created_at_idx
  on public.sounds (created_at desc);

alter table public.sounds enable row level security;

-- المنشورات: علاقة sound_id مضبوطة بـ ON DELETE SET NULL كما في الإنتاج.
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  content text not null default '',
  media_url text,
  type text not null default 'text',
  destination text not null default 'feed',
  visibility text not null default 'public',
  sound_id uuid references public.sounds (id) on delete set null,
  created_at timestamptz not null default now()
);

-- القصص: علاقة sound_id مضبوطة بـ ON DELETE SET NULL كما في الإنتاج.
create table if not exists public.stories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  media_url text,
  media_type text not null default 'text',
  caption text,
  sound_id uuid references public.sounds (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours')
);

-- ملفات الوسائط المشتركة: الترحيل يحذف سجل الصوت وحده ولا يمسّ هذه الملفات.
create table if not exists public.media_assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  original_path text not null,
  storage_path text,
  video_url text,
  status text not null default 'ready',
  processing_status text not null default 'ready',
  created_at timestamptz not null default now()
);

grant usage on schema public to anon, authenticated;

-- الحسابات: الإداري (ani.mohammed2000@gmail.com يجعله ترحيل RBAC حساب admin
-- بصلاحية admin.content.moderate الافتراضية)، وحساب عادي بلا صلاحية، ومنشئ الأصوات.
insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-00000000b002', 'ani.mohammed2000@gmail.com'),
  ('a0000000-0000-4000-8000-00000000b004', 'normal@example.com'),
  ('a0000000-0000-4000-8000-00000000b005', 'creator@example.com')
on conflict (id) do nothing;

insert into public.profiles (id, username, full_name, display_name, created_at) values
  ('a0000000-0000-4000-8000-00000000b002', 'admin_one', 'المشرف الإداري', 'المشرف', now() - interval '60 days'),
  ('a0000000-0000-4000-8000-00000000b004', 'normal_user', 'مستخدم عادي', 'عادي', now() - interval '30 days'),
  ('a0000000-0000-4000-8000-00000000b005', 'creator_user', 'منشئ الأصوات', 'صانع المحتوى', now() - interval '20 days')
on conflict (id) do nothing;

-- صوتان: الأول سيُحذف إدارياً والثاني يبقى، وكلاهما لمنشئ الأصوات.
insert into public.sounds (id, title, source_video_url, preview_url, creator_id, created_at) values
  (
    '50000000-0000-4000-8000-000000000001',
    'صوت المطر',
    'https://media.example/audio/rain-original.mp4',
    'https://media.example/audio/rain-preview.m4a',
    'a0000000-0000-4000-8000-00000000b005',
    now() - interval '3 hours'
  ),
  (
    '50000000-0000-4000-8000-000000000002',
    'صوت البحر',
    'https://media.example/audio/sea-original.mp4',
    'https://media.example/audio/sea-preview.m4a',
    'a0000000-0000-4000-8000-00000000b005',
    now() - interval '1 hour'
  )
on conflict (id) do nothing;

-- منشوران وقصتان: كل منهما مرتبط بأحد الصوتين لإثبات بقاء الصفوف وتصفير
-- sound_id عند حذف صاحبه فقط.
insert into public.posts (id, user_id, content, media_url, type, destination, sound_id) values
  (
    '60000000-0000-4000-8000-000000000001',
    'a0000000-0000-4000-8000-00000000b005',
    'منشور بصوت المطر',
    'https://media.example/audio/rain-original.mp4',
    'reel',
    'reels',
    '50000000-0000-4000-8000-000000000001'
  ),
  (
    '60000000-0000-4000-8000-000000000002',
    'a0000000-0000-4000-8000-00000000b005',
    'منشور بصوت البحر',
    'https://media.example/audio/sea-original.mp4',
    'reel',
    'reels',
    '50000000-0000-4000-8000-000000000002'
  )
on conflict (id) do nothing;

insert into public.stories (id, user_id, media_url, media_type, caption, sound_id) values
  (
    '70000000-0000-4000-8000-000000000001',
    'a0000000-0000-4000-8000-00000000b005',
    'https://media.example/audio/rain-original.mp4',
    'video',
    'قصة بصوت المطر',
    '50000000-0000-4000-8000-000000000001'
  ),
  (
    '70000000-0000-4000-8000-000000000002',
    'a0000000-0000-4000-8000-00000000b005',
    'https://media.example/audio/sea-original.mp4',
    'video',
    'قصة بصوت البحر',
    '50000000-0000-4000-8000-000000000002'
  )
on conflict (id) do nothing;

-- ملفات الوسائط المشتركة لصوتَي الاختبار (فيديو المصدر والمعاينة).
insert into public.media_assets (id, user_id, original_path, storage_path, video_url, status, processing_status) values
  (
    '80000000-0000-4000-8000-000000000001',
    'a0000000-0000-4000-8000-00000000b005',
    'audio/rain-original.mp4',
    'audio/rain-original.mp4',
    'https://media.example/audio/rain-original.mp4',
    'ready',
    'ready'
  ),
  (
    '80000000-0000-4000-8000-000000000002',
    'a0000000-0000-4000-8000-00000000b005',
    'audio/rain-preview.m4a',
    'audio/rain-preview.m4a',
    'https://media.example/audio/rain-preview.m4a',
    'ready',
    'ready'
  ),
  (
    '80000000-0000-4000-8000-000000000003',
    'a0000000-0000-4000-8000-00000000b005',
    'audio/sea-original.mp4',
    'audio/sea-original.mp4',
    'https://media.example/audio/sea-original.mp4',
    'ready',
    'ready'
  )
on conflict (id) do nothing;
