-- بيئة اختبار لوحة الإدارة: auth مبسّط + profiles + الأدوار + الحسابات الثلاثة.
-- تُبنى فقط الأجزاء التي يلمسها الترحيل والاختبار (لا مشروع Supabase حقيقي).
-- تُطبَّق قبل الترحيل، ثم يُطبَّق الترحيل، ثم يُشغَّل الاختبار.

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
  email text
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
  -- أعمدة يستخدمها إخفاء الهوية في الحذف الإداري (20271201000005).
  full_name text,
  display_name text,
  avatar_url text,
  cover_url text,
  bio text,
  city text,
  location text,
  fcm_token text,
  is_private boolean not null default false,
  is_nearby_visible boolean not null default true,
  is_deactivated boolean not null default false,
  -- عمودا الزمن في المخطط الحقيقي: يقرأهما aani_admin_list_users (created_at)
  -- ويختمهما الحذف الإداري (updated_at).
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- صلاحيات إنتاجية واسعة قبل الترحيل: يثبت الاختبار أن الترحيل يسحب UPDATE
-- على مستوى الجدول من anon وauthenticated، ثم يمنح أعمدة محددة لـauthenticated.
grant select, insert, update, delete on public.profiles to anon, authenticated;

-- الإنتاج يمنح UPDATE على **أعمدة منفردة** أيضاً، لا على الجدول وحده. تُحاكى هنا
-- حتى يثبت الاختبار أن الترحيل يسحب منح الأعمدة المنفردة فعلاً.
do $$
declare
  v_all_columns text;
begin
  select string_agg(format('%I', a.attname), ', ')
    into v_all_columns
  from pg_attribute a
  where a.attrelid = 'public.profiles'::regclass
    and a.attnum > 0
    and not a.attisdropped;

  if v_all_columns is not null then
    execute format(
      'grant update (%s) on public.profiles to anon, authenticated',
      v_all_columns);
  end if;
end
$$;

drop policy if exists profiles_panel_read on public.profiles;
create policy profiles_panel_read on public.profiles
  for select to authenticated using (true);

drop policy if exists profiles_panel_insert on public.profiles;
create policy profiles_panel_insert on public.profiles
  for insert to authenticated with check (id = (select auth.uid()));

drop policy if exists profiles_panel_update on public.profiles;
create policy profiles_panel_update on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

alter table public.profiles enable row level security;

-- الحسابات المعتمدة (مالي/إداري مجتمعي/رسمي) + مستخدم عادي + حساب هدف للاختبارات.
-- النطاقات تُفرض من الترحيل عبر البريد: المالي والرسمي والإداري، وأي بريد آخر
-- يبقى none (الحساب العادي والحساب الخامس هدف فقط).
insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-000000000001', 'anilaw2000@gmail.com'),
  ('a0000000-0000-0000-0000-000000000002', 'ani.mohammed2000@gmail.com'),
  ('a0000000-0000-0000-0000-000000000003', 'ilawyerm.a.a@gmail.com'),
  ('a0000000-0000-0000-0000-000000000004', 'normal@example.com'),
  ('a0000000-0000-0000-0000-000000000005', 'second.admin@example.com')
on conflict (id) do nothing;

insert into public.profiles (id, username) values
  ('a0000000-0000-0000-0000-000000000001', 'founder_fin'),
  ('a0000000-0000-0000-0000-000000000002', 'admin_one'),
  ('a0000000-0000-0000-0000-000000000003', 'official_account'),
  ('a0000000-0000-0000-0000-000000000004', 'normal_user'),
  ('a0000000-0000-0000-0000-000000000005', 'target_user')
on conflict (id) do nothing;

-- جدول رسائل مبسّط لاختبار جلب الرسائل داخل منحة المراجعة.
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null,
  recipient_id uuid not null,
  content text not null,
  created_at timestamptz not null default now()
);
insert into public.messages (id, sender_id, recipient_id, content, created_at) values
  ('b0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000004', 'a0000000-0000-0000-0000-000000000005', 'رسالة تجريبية 1', now() - interval '2 hours'),
  ('b0000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000005', 'a0000000-0000-0000-0000-000000000004', 'رسالة تجريبية 2', now() - interval '1 hours')
on conflict (id) do nothing;

-- جداول الاختبار الحساسة (لإثبات منع الحساب المعطّل خادمياً على INSERT وUPDATE).
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  content text not null default '',
  display_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid,
  user_id uuid not null,
  content text not null,
  created_at timestamptz not null default now()
);

-- UPDATE وDELETE ممنوحتان لهذه الجداول: المنع يأتي من الحارس (trigger) لا من غياب الصلاحية.
grant select, insert, update, delete on public.posts to authenticated;
grant select, insert, update, delete on public.messages to authenticated;
grant select, insert, update, delete on public.comments to authenticated;

-- جداول النشاط الاجتماعي المحمي: شكل مبسّط موحّد يكفي لاختبار الحارس
-- (user_id يمثّل صاحب النشاط؛ الأعمدة الإنتاجية أوسع ولا يحتاجها الحارس).
do $$
declare guard_table text;
begin
  foreach guard_table in array array[
    'stories', 'story_views', 'story_likes', 'story_mentions',
    'likes', 'comment_likes', 'comment_dislikes',
    'reposts', 'post_shares', 'follows', 'follow_requests',
    'bookmarks', 'profile_highlights', 'profile_highlight_likes'
  ] loop
    execute format(
      'create table if not exists public.%I ('
      || ' id uuid primary key default gen_random_uuid(),'
      || ' user_id uuid not null,'
      || ' created_at timestamptz not null default now())',
      guard_table
    );
    -- كل الأحداث ممنوحة: المنع من الحارس لا من غياب الصلاحية.
    execute format('grant select, insert, update, delete on public.%I to authenticated', guard_table);
    -- مسار الخادم/المهام: يمرّ لأن auth.uid() فارغ.
    execute format('grant select, insert, update, delete on public.%I to service_role', guard_table);
  end loop;
end
$$;

-- مجموعات المبرزات: لها display_order لأن RPC إعادة الترتيب يعدّله.
create table if not exists public.profile_highlight_collections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  display_order integer not null default 0,
  created_at timestamptz not null default now()
);
grant select, insert, update, delete on public.profile_highlight_collections to authenticated;
grant select, insert, update, delete on public.profile_highlight_collections to service_role;
