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
revoke all on function public.aani_current_account_suspended() from public, anon, authenticated;
