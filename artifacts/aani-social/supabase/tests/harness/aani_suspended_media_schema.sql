-- مخطط اختباري مصغّر لوسائط وتعليقات وشريك الحساب المعطّل
-- (20271221000000، 20271222000000، 20271223000000).
-- يُبنى قبل الترحيلات الأربعة: 20271219000000 (مساعد التعطيل)،
-- 20271215000000 (بوابة الوسائط)، 20271220000000 (حارس المحتوى)، ثم
-- ترحيلات هذه المرحلة. لا Supabase ولا شبكة.
--
-- الركائز: RLS مفعّلة، وسياسة قراءة **permissive** على الجداول الثلاثة
-- (لتُثبت أن الحارس التقييدي وحده يُسقط المحتوى)، وقرار وسائط ثابت يسجّل
-- كل نداء، ومساعد صاحب الملف يقرأ معرّف المستدعي من مسار التخزين الفعلي.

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
  id uuid primary key,
  username text
);

create table public.aani_admin_suspensions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  state text not null default 'active' check (state in ('active', 'reinstated', 'revoked')),
  start_at timestamptz not null default now(),
  end_at timestamptz,
  reason text not null default 'test',
  created_at timestamptz not null default now()
);

create index aani_admin_suspensions_user_idx
  on public.aani_admin_suspensions (user_id, state, start_at desc);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null,
  recipient_id uuid,
  content text not null default '',
  created_at timestamptz not null default now()
);

create table public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  content text not null default '',
  type text not null default 'photo',
  destination text default 'feed',
  created_at timestamptz not null default now()
);

create table public.stories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  media_url text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours'
);

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid,
  user_id uuid not null,
  content text not null default '',
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.aani_admin_suspensions enable row level security;
alter table public.messages enable row level security;
alter table public.posts enable row level security;
alter table public.stories enable row level security;
alter table public.comments enable row level security;

revoke all on table public.profiles from public, anon, authenticated;
revoke all on table public.aani_admin_suspensions from public, anon, authenticated;
revoke all on table public.messages from public, anon, authenticated;
revoke all on table public.posts from public, anon, authenticated;
revoke all on table public.stories from public, anon, authenticated;
revoke all on table public.comments from public, anon, authenticated;

create policy aani_test_profiles_select on public.profiles
  for select to authenticated using (true);

-- سياستان متساهلتان: كل الصفوف لكل قارئ مصادق. الحارس التقييدي وحده يفرق.
create policy aani_test_posts_select on public.posts
  for select to authenticated using (true);

create policy aani_test_stories_select on public.stories
  for select to authenticated using (true);

create policy aani_test_comments_select on public.comments
  for select to authenticated using (true);

grant usage on schema public to anon, authenticated, service_role;
grant select on table public.profiles to authenticated;
grant select on table public.posts to anon, authenticated;
grant select on table public.stories to anon, authenticated;
grant select on table public.comments to anon, authenticated;

-- الوسائط: قرار ثابت + سجل نداءات + حالة تعطيل القارئ من إعداد.
create table public.aani_test_media_objects (
  object_name text primary key,
  readable boolean not null
);

create table public.aani_test_media_calls (
  object_name text not null,
  viewer uuid
);

create or replace function public.aani_current_account_suspended()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(nullif(current_setting('aani.test_suspended', true), '')::boolean, false)
$$;

-- مساعد صاحب الملف: نفس بنية الرفع الفعلية (<endpoint>/aani/<userId>/… أو
-- /aani/<userId>/… أو <userId>/<file>)، ويُعيد المعرّف إن كان UUID فقط.
create or replace function public.aani_media_owner_id(p_value text)
returns text
language sql
immutable
set search_path = ''
as $$
  with parts as (
    select string_to_array(btrim(coalesce(p_value, ''), '/'), '/') as segments
  ),
  candidate as (
    select case
      when cardinality(segments) >= 3 and segments[2] = 'aani' then segments[3]
      when cardinality(segments) >= 2 and segments[1] = 'aani' then segments[2]
      when cardinality(segments) >= 1 then segments[1]
      else null
    end as owner_id
    from parts
  )
  select case
    when owner_id ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      then lower(owner_id)
    else null
  end
  from candidate
$$;

create or replace function public.aani_can_read_media_object(p_object_name text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_viewer uuid := auth.uid();
begin
  if v_viewer is null then
    return false;
  end if;

  insert into public.aani_test_media_calls (object_name, viewer)
  values (p_object_name, v_viewer);

  return coalesce((
    select media.readable
    from public.aani_test_media_objects as media
    where media.object_name = p_object_name
  ), false);
end;
$$;

revoke all on function public.aani_can_read_media_object(text) from public, anon;
grant execute on function public.aani_can_read_media_object(text) to authenticated;
grant execute on function public.aani_media_owner_id(text) to authenticated;
-- سياسة التخزين تستدعي هذا المساعد بصلاحيات القارئ، فالتطبيق يمنحه
-- لـauthenticated وحدها (كما في 20271214000000)، ويسحبه من anon وPUBLIC.
revoke all on function public.aani_current_account_suspended() from public, anon;
grant execute on function public.aani_current_account_suspended() to authenticated;


-- ---------------------------------------------------------------------
-- 5) مخرجات المعالجة: media_assets وposts.media_asset_id (20270115000000)
-- ---------------------------------------------------------------------
create table public.media_assets (
  id uuid primary key,
  user_id uuid not null,
  original_path text,
  created_at timestamptz not null default now()
);

alter table public.posts add column media_asset_id uuid;

alter table public.media_assets enable row level security;
revoke all on table public.media_assets from public, anon, authenticated;
grant select on table public.media_assets to authenticated;

-- ---------------------------------------------------------------------
-- 6) التخزين: buckets/objects + RLS + foldername (لا Supabase هنا)
--    البقّة تبدأ **عامة** لتُثبت أن الترحيل يجعلها خاصة.
-- ---------------------------------------------------------------------
create schema if not exists storage;

grant usage on schema storage to authenticated;

create table storage.buckets (
  id text primary key,
  name text not null,
  public boolean not null default false
);

create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text not null,
  name text not null,
  owner_id text,
  created_at timestamptz not null default now()
);

create or replace function storage.foldername(name text)
returns text[]
language sql
immutable
as $$
  select string_to_array(coalesce(name, ''), '/')
$$;

alter table storage.objects enable row level security;
revoke all on table storage.objects from public, anon, authenticated;
grant select, insert, update, delete on storage.objects to authenticated;

insert into storage.buckets (id, name, public) values ('aani-media', 'aani-media', true);

-- ---------------------------------------------------------------------
-- 7) الملف الشخصي: أعمدة aani_public_profile الـ22 + التحقق + العنصر النائب
-- ---------------------------------------------------------------------
alter table public.profiles
  add column full_name text,
  add column display_name text,
  add column avatar_url text,
  add column cover_url text,
  add column cover_position_x real,
  add column cover_position_y real,
  add column bio text,
  add column job text,
  add column website text,
  add column gender text,
  add column is_private boolean default false,
  add column is_deactivated boolean default false,
  add column show_city boolean default true,
  add column show_job boolean default true,
  add column show_birth_date boolean default false,
  add column city text,
  add column location text,
  add column birth_date date,
  add column created_at timestamptz not null default now(),
  add column updated_at timestamptz not null default now();

-- تحقق المستدعي (نظير 20271207000000 المبسّط: بلا جلسة لا فحص).
create or replace function public.aani_assert_not_suspended()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and public.aani_current_account_suspended() then
    raise exception 'account suspended' using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.aani_assert_not_suspended() from public, anon, authenticated;

-- عنصر نائب بنفس التوقيع والأعمدة الـ22: الترحيل 20271224000000 يعيد بناءه.
create or replace function public.aani_public_profile(p_user_id uuid)
returns table (
  id uuid,
  username text,
  full_name text,
  display_name text,
  avatar_url text,
  cover_url text,
  cover_position_x real,
  cover_position_y real,
  bio text,
  job text,
  website text,
  gender text,
  is_private boolean,
  is_deactivated boolean,
  show_city boolean,
  show_job boolean,
  show_birth_date boolean,
  city text,
  location text,
  birth_date date,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.aani_assert_not_suspended();
  return;
end;
$$;

revoke all on function public.aani_public_profile(uuid) from public, anon;
grant execute on function public.aani_public_profile(uuid) to authenticated;
