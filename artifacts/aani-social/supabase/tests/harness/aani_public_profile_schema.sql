-- =====================================================================
-- بيئة اختبار aani_public_profile(uuid) وaani_my_preferences()
-- =====================================================================
-- تُبنى ليطبَّق عليها ترحيلا الإنتاج الحقيقيان: 20270206000000 ثم
-- 20270219000000. لا تُنسخ أي دالة إنتاجية هنا: الدالتان تُنشأان بترحيلهما.
-- المخطط يحاكي الأعمدة والصلاحيات والجداول التي يشترطها الترحيل فقط.
-- =====================================================================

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

-- service_role في الإنتاج ليس دوراً فائقاً، والترحيل يرفض التطبيق لو كان.
do $$
begin
  if (select rolsuper from pg_roles where rolname = 'service_role') then
    alter role service_role nosuperuser;
  end if;
end
$$;

create table if not exists auth.users (
  id uuid primary key,
  email text,
  raw_user_meta_data jsonb not null default '{}'::jsonb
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

-- الملف الشخصي بكل الأعمدة التي تسمّيها الترحيلات، وبصلاحيات إنتاجية واسعة
-- تُسحب داخل الترحيل نفسه (منح جدول ثم سحب ثم منح أعمدة).
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text,
  full_name text,
  display_name text not null default 'New member',
  avatar_url text,
  cover_url text,
  cover_position_x real,
  cover_position_y real,
  bio text,
  job text,
  website text,
  phone_number text,
  gender text,
  is_private boolean not null default false,
  is_nearby_visible boolean not null default true,
  is_deactivated boolean not null default false,
  notification_settings jsonb not null default '{}'::jsonb,
  appearance_preference text,
  language_preference text,
  hd_uploads boolean not null default false,
  data_saver boolean not null default false,
  font_preference text,
  fcm_token text,
  birth_date date,
  city text,
  city_key text,
  location text,
  show_city boolean not null default true,
  show_job boolean not null default false,
  show_birth_date boolean not null default false,
  show_phone boolean not null default false,
  show_website boolean not null default true,
  founder_number integer not null default 0,
  show_founder_number boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists aani_public_profile_select on public.profiles;
create policy aani_public_profile_select on public.profiles
  for select to authenticated using (true);

drop policy if exists aani_public_profile_update on public.profiles;
create policy aani_public_profile_update on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- كما في الإنتاج بعد 20271201000005 و20271232000100: SELECT وINSERT منح
-- جدول واسع (يُسحب SELECT في الترحيل ويُستبدل بمنح أعمدة)، أما UPDATE فلا يُمنح
-- على مستوى الجدول لـanon/authenticated؛ يُمنح على الأعمدة فقط.
grant select, insert on public.profiles to anon, authenticated;
grant select, insert, update on public.profiles to service_role;

-- كما في الإنتاج بعد 20271201000005 و20271232000100: UPDATE على مستوى الجدول
-- مسحوب، وUPDATE على أعمدة الملف المسموحة ممنوح لـauthenticated فقط (باستثناء
-- is_verified وis_deactivated والمعرّف وأعمدة الوقت). الحقول الحساسة الجديدة
-- (phone_number وfounder_number) لا تُمنح هنا؛ ترحيل الميزة هو من يسحب ويضبط منحها.
grant update (
  username, full_name, display_name, avatar_url, cover_url,
  cover_position_x, cover_position_y, bio, job, website, gender,
  is_private, is_nearby_visible, notification_settings,
  appearance_preference, language_preference, hd_uploads, data_saver,
  font_preference, fcm_token, birth_date, city, city_key, location,
  show_city, show_job, show_birth_date
) on public.profiles to authenticated;

-- الجداول التي يلمسها الترحيل: follows (شرط مسبق) و posts (سياسة الحجب).
create table if not exists public.follows (
  follower_id uuid not null,
  following_id uuid not null,
  primary key (follower_id, following_id)
);

-- وسائط التخزين: مرفق الطعن في 20271206000000 يحتاج bucket وجدول objects.
create schema if not exists storage;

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

alter table storage.objects enable row level security;

-- كما في Supabase: العميل يملك USAGE على المخطط وSELECT على الجدول، وRLS هي
-- الفيصل لا غياب المنح. بلا هذه المنح يرفض PostgreSQL الاستعلام قبل RLS.
grant usage on schema storage to anon, authenticated, service_role;
grant select on storage.objects to anon, authenticated;
grant select on storage.buckets to authenticated;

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

-- مرفق لكل حساب من الحسابين، لأن الطعن يتحقق من ملكية المسار.
insert into storage.objects (bucket_id, name, owner, owner_id, metadata) values
  (
    'appeal-attachments',
    'a0000000-0000-0000-0000-000000000004/scope-b.png',
    'a0000000-0000-0000-0000-000000000004',
    'a0000000-0000-0000-0000-000000000004',
    '{"mimetype": "image/png", "size": "1024"}'::jsonb
  ),
  (
    'appeal-attachments',
    'a0000000-0000-0000-0000-000000000001/scope-a.png',
    'a0000000-0000-0000-0000-000000000001',
    'a0000000-0000-0000-0000-000000000001',
    '{"mimetype": "image/png", "size": "1024"}'::jsonb
  )
on conflict do nothing;

create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  content text not null default '',
  media_url text,
  media_urls text[],
  audio_url text,
  created_at timestamptz not null default now()
);

-- جدول messages: شرط مسبق لترحيلات 20271219000000 و20271224000000.
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null,
  recipient_id uuid,
  content text not null default '',
  created_at timestamptz not null default now()
);

alter table public.posts enable row level security;
grant select on public.posts to authenticated;

-- bucket الوسائط + كائناته: يُزرع عاماً كما في الإنتاج (20270119000000)
-- ليُثبت ترحيل البوابة أنه يصبح خاصاً، وأن قراءة صفوفه محكومة.
insert into storage.buckets (id, name, public) values ('aani-media', 'aani-media', true)
on conflict (id) do update set public = excluded.public;

insert into storage.objects (bucket_id, name, owner, owner_id, metadata) values
  (
    'aani-media',
    'a0000000-0000-0000-0000-000000000001/posts/a.jpg',
    'a0000000-0000-0000-0000-000000000001',
    'a0000000-0000-0000-0000-000000000001',
    '{"mimetype": "image/jpeg", "size": "2048"}'::jsonb
  ),
  (
    'aani-media',
    'a0000000-0000-0000-0000-000000000004/posts/b.jpg',
    'a0000000-0000-0000-0000-000000000004',
    'a0000000-0000-0000-0000-000000000004',
    '{"mimetype": "image/jpeg", "size": "2048"}'::jsonb
  )
on conflict do nothing;

-- سجلات الوسائط: جدول يقرأه العميل، فيحتاج حارس التعطيل أيضاً.
create table if not exists public.media_assets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  media_url text,
  created_at timestamptz not null default now()
);

alter table public.media_assets enable row level security;

drop policy if exists aani_media_assets_select on public.media_assets;
create policy aani_media_assets_select on public.media_assets
  for select to authenticated using (true);

grant select on public.media_assets to authenticated;

insert into public.media_assets (owner_id, media_url) values
  ('a0000000-0000-0000-0000-000000000001',
   'a0000000-0000-0000-0000-000000000001/posts/a.jpg'),
  ('a0000000-0000-0000-0000-000000000004',
   'a0000000-0000-0000-0000-000000000004/posts/b.jpg');

-- مساعدان يطلبهما الترحيل كشرط مسبق لسياسة posts. دالتا اختبار صريحتان:
-- ليستا نسخة من دالة إنتاج، ولا تُختبران هنا.
create or replace function public.aani_can_read_post(p_viewer uuid, p_owner uuid)
returns boolean
language sql
stable
as $$
  select p_viewer is not null;
$$;

create or replace function public.aani_is_user_blocked(p_viewer uuid, p_owner uuid)
returns boolean
language sql
stable
as $$
  select false;
$$;

-- الحسابان اللذان يختبرهما الاختبار + حساب ثالث للملف العام.
insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-000000000001', 'anilaw2000@gmail.com'),
  ('a0000000-0000-0000-0000-000000000002', 'ani.mohammed2000@gmail.com'),
  ('a0000000-0000-0000-0000-000000000004', 'normal@example.com')
on conflict (id) do nothing;

-- A: كل أعلام الظهور مُطفأة. B: show_city وshow_job مُفعّلان وتاريخ الميلاد مُطفأ.
insert into public.profiles (
  id, username, full_name, display_name, bio, job, website, gender,
  city, city_key, location, birth_date, show_city, show_job, show_birth_date,
  notification_settings, appearance_preference, language_preference,
  hd_uploads, data_saver, font_preference, fcm_token, is_deactivated
) values
  (
    'a0000000-0000-0000-0000-000000000001', 'founder_fin', 'Founder Fin', 'Fin',
    'نبذة A', 'مهنة A', 'https://a.example', 'male',
    'مدينة A', 'مدينة-a', 'موقع A', date '1990-01-01', false, false, false,
    '{"likes": true, "comments": false}'::jsonb, 'dark', 'ar',
    true, false, 'alexandria', 'token-a', false
  ),
  (
    'a0000000-0000-0000-0000-000000000004', 'normal_user', 'Normal User', 'User',
    'نبذة B', 'مهنة B', 'https://b.example', 'female',
    'مدينة B', 'مدينة-b', 'موقع B', date '1991-02-02', true, true, false,
    '{"likes": false, "comments": true}'::jsonb, 'light', 'en',
    false, true, 'system', 'token-b', false
  ),
  (
    'a0000000-0000-0000-0000-000000000002', 'admin_one', 'Admin One', 'Admin',
    'نبذة C', 'مهنة C', null, 'male',
    'مدينة C', 'مدينة-c', 'موقع C', date '1992-03-03', true, true, true,
    '{}'::jsonb, 'light', 'ar', false, false, 'system', 'token-c', false
  )
on conflict (id) do nothing;

-- مسار الرفع يحمل معرّف صاحب الملف أولاً (aani_media_owner_id)، ولذلك
-- تحمل قيم media_url المعرّف قبل المجلد: الوسائط تُنسب إلى صاحبها فعلاً.
insert into public.posts (user_id, content, media_url) values
  ('a0000000-0000-0000-0000-000000000001', 'منشور A',
   'a0000000-0000-0000-0000-000000000001/posts/a.jpg'),
  ('a0000000-0000-0000-0000-000000000004', 'منشور B',
   'a0000000-0000-0000-0000-000000000004/posts/b.jpg');


-- ---------------------------------------------------------------------
-- الرفع في الاختبار: كما في Supabase، العميل يملك INSERT على الجدولين، وسياسة
-- permissive تسمح برفع صاحب المجلد وحده. الغرض إثبات أن حارس التعطيل
-- (restrictive) هو الفرق الوحيد بين حساب معطّل وحساب طبيعي.
-- ---------------------------------------------------------------------
grant insert on storage.objects to authenticated;
grant insert on public.media_assets to authenticated;

drop policy if exists aani_media_objects_insert on storage.objects;
create policy aani_media_objects_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id <> 'aani-media'
    or name like (auth.uid()::text || '/%')
  );

drop policy if exists aani_media_assets_insert on public.media_assets;
create policy aani_media_assets_insert on public.media_assets
  for insert to authenticated
  with check (owner_id = auth.uid());
