-- =====================================================================
-- اختبار تكامل فجوة أهلية الريلز — قاعدة PostgreSQL اختبارية فقط.
--
-- يُشغّل الترحيلات الفعلية على مخطط اختباري مصغّر ثم يستدعي الدوال الحقيقية:
--   20270213000000_get_personalized_reels_v2b.sql
--   20270223000000_get_personalized_reels_impression_rotation.sql
--   20270222000000_get_personalized_feed_impression_rotation.sql غير مطلوب
--   20280201000004_get_personalized_reels_eligibility_gap.sql
--
-- التشغيل (قاعدة اختبارية فارغة، ليس الإنتاج ولا Supabase):
--   psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 \
--     -f artifacts/aani-social/supabase/tests/reels_eligibility_gap.test.sql
--
-- يثبت أن منشور الحساب المتابَع عمره 45 يوماً يدخل قائمة المرشحين، وأن منشور
-- الحساب غير المتابَع عمره 45 يوماً يدخل الاكتشاف، وأن كليهما يصل إلى النتيجة
-- بلا تكرار، وأن ريلز الصور والفيديو تظهران، وأن الحدود لا تتجاوزها النتيجة.
-- =====================================================================
\set ON_ERROR_STOP on

-- 1) الأدوار التي يتوقعها الترحيلان
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role;
  end if;
end $$;

-- 2) مخطط auth المصغّر: auth.uid() يقرأ claim من إعداد الجلسة
create schema if not exists auth;
create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

grant usage on schema auth to anon, authenticated;

-- 3) المخطط المصغّر الذي يقرأه المحرك
create table if not exists public.profiles (
  id uuid primary key,
  is_private boolean not null default false,
  is_deactivated boolean not null default false
);

create table if not exists public.posts (
  id uuid primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  type text,
  destination text,
  visibility text,
  media_url text,
  media_urls text[],
  sound_id uuid,
  likes_count integer,
  comments_count integer,
  reposts_count integer,
  shares_count integer
);

create table if not exists public.follows (
  follower_id uuid not null,
  following_id uuid not null
);

create table if not exists public.reposts (
  post_id uuid not null,
  user_id uuid not null,
  created_at timestamptz not null default now()
);

create table if not exists public.likes (
  post_id uuid not null,
  user_id uuid not null,
  created_at timestamptz not null default now()
);

create table if not exists public.bookmarks (
  post_id uuid not null,
  user_id uuid not null,
  created_at timestamptz not null default now()
);

create table if not exists public.post_shares (
  post_id uuid not null,
  user_id uuid not null,
  created_at timestamptz not null default now()
);

create table if not exists public.post_feedback (
  post_id uuid not null,
  user_id uuid not null,
  feedback text,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);

create table if not exists public.post_impressions (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null,
  user_id uuid not null,
  post_id uuid not null,
  surface text not null check (surface in ('feed', 'reels')),
  content_type text not null check (content_type in ('text', 'image', 'video')),
  session_id uuid not null,
  impression_at timestamptz not null default now()
);

create table if not exists public.post_view_events (
  event_id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  post_id uuid not null,
  surface text not null,
  content_type text not null,
  session_id uuid,
  visible_duration_ms integer default 0,
  played_duration_ms integer default 0,
  media_duration_ms integer,
  completion_ratio numeric(6,5),
  replay_count integer default 0,
  early_skip boolean default false,
  event_at timestamptz not null default now()
);

-- 4) صلاحيات القراءة كما في الإنتاج (authenticated فقط للجداول المشاركة)
grant select on public.profiles, public.posts, public.follows, public.reposts,
  public.likes, public.bookmarks, public.post_shares, public.post_feedback,
  public.post_impressions, public.post_view_events
  to authenticated;

-- 5) RLS مبسّطة: المنشورات الخاصة لا تُقرأ (تحاكي حارس الإنتاج)
alter table public.posts enable row level security;
drop policy if exists posts_test_select on public.posts;
create policy posts_test_select
  on public.posts for select to authenticated
  using (coalesce(visibility, 'public') <> 'private');

-- 6) تطبيق الترحيلات الفعلية
\ir ../migrations/20270213000000_get_personalized_reels_v2b.sql
\ir ../migrations/20270223000000_get_personalized_reels_impression_rotation.sql
\ir ../migrations/20280201000004_get_personalized_reels_eligibility_gap.sql

-- 7) بيانات الاختبار
--    author A متابَع، author B غير متابَع. كل المنشورات المؤهلة بين 30 و180
--    يوماً تدخل نافذة الاكتشاف/المتابعات الموسّعة (180 يوماً).
insert into public.profiles (id, is_private, is_deactivated) values
  ('00000000-0000-4000-8000-0000000000aa', false, false),  -- author A (متابَع)
  ('00000000-0000-4000-8000-0000000000bb', false, false);  -- author B (اكتشاف)

insert into public.follows (follower_id, following_id) values
  ('00000000-0000-4000-8000-0000000000ff', '00000000-0000-4000-8000-0000000000aa');

-- A01: منشور متابَع عمره 45 يوماً، صورة (type=photo, destination=reels)
-- A02: منشور متابَع عمره 120 يوماً، فيديو (type=reel)
-- A03: منشور متابَع عمره 170 يوماً، صورة (type=photo, destination=reels)
-- B01: منشور غير متابَع عمره 45 يوماً، فيديو (type=reel)
-- B02: منشور غير متابَع عمره 120 يوماً، صورة (type=photo, destination=reels)
-- B03: منشور غير متابَع عمره 150 يوماً، فيديو (type=reel)
-- A99/B99: أقدم من 180 يوماً وغير معاد نشرهما: خارج النافذة.
insert into public.posts (id, user_id, created_at, type, destination, visibility, media_url) values
  ('00000000-0000-4000-8000-000000000a01', '00000000-0000-4000-8000-0000000000aa',
   now() - interval '45 days', 'photo', 'reels', 'public', 'https://example.test/a01.jpg'),
  ('00000000-0000-4000-8000-000000000a02', '00000000-0000-4000-8000-0000000000aa',
   now() - interval '120 days', 'reel', 'reels', 'public', 'https://example.test/a02.mp4'),
  ('00000000-0000-4000-8000-000000000a03', '00000000-0000-4000-8000-0000000000aa',
   now() - interval '170 days', 'photo', 'reels', 'public', 'https://example.test/a03.jpg'),
  ('00000000-0000-4000-8000-000000000b01', '00000000-0000-4000-8000-0000000000bb',
   now() - interval '45 days', 'reel', 'reels', 'public', 'https://example.test/b01.mp4'),
  ('00000000-0000-4000-8000-000000000b02', '00000000-0000-4000-8000-0000000000bb',
   now() - interval '120 days', 'photo', 'reels', 'public', 'https://example.test/b02.jpg'),
  ('00000000-0000-4000-8000-000000000b03', '00000000-0000-4000-8000-0000000000bb',
   now() - interval '150 days', 'reel', 'reels', 'public', 'https://example.test/b03.mp4'),
  ('00000000-0000-4000-8000-000000000a99', '00000000-0000-4000-8000-0000000000aa',
   now() - interval '190 days', 'reel', 'reels', 'public', 'https://example.test/a99.mp4'),
  ('00000000-0000-4000-8000-000000000b99', '00000000-0000-4000-8000-0000000000bb',
   now() - interval '190 days', 'reel', 'reels', 'public', 'https://example.test/b99.mp4');

-- إعادة نشر المستخدم الحالي لمنشورَي 45 يوماً: يجب ألا يظهرا مرتين بين المصادر.
insert into public.reposts (post_id, user_id, created_at) values
  ('00000000-0000-4000-8000-000000000a01', '00000000-0000-4000-8000-0000000000ff', now() - interval '1 hour'),
  ('00000000-0000-4000-8000-000000000b01', '00000000-0000-4000-8000-0000000000ff', now() - interval '2 hours');

-- 8) الاستدعاء الفعلي بصفة authenticated
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000ff', false);

create temp table t_engine as
  select * from public.aani_get_personalized_reels_relevance(40, 200);

create temp table t_final as
  select * from public.get_personalized_reels(40, 200);

create temp table t_bounded_engine as
  select * from public.aani_get_personalized_reels_relevance(2, 3);

create temp table t_bounded_final as
  select * from public.get_personalized_reels(2, 200);

reset role;

-- 9) التأكيدات
do $$
declare
  v_expected uuid[] := array[
    '00000000-0000-4000-8000-000000000a01',
    '00000000-0000-4000-8000-000000000a02',
    '00000000-0000-4000-8000-000000000a03',
    '00000000-0000-4000-8000-000000000b01',
    '00000000-0000-4000-8000-000000000b02',
    '00000000-0000-4000-8000-000000000b03'
  ]::uuid[];
  v_excluded uuid[] := array[
    '00000000-0000-4000-8000-000000000a99',
    '00000000-0000-4000-8000-000000000b99'
  ]::uuid[];
  v_id uuid;
  v_engine_count integer;
  v_final_count integer;
  v_bounded_engine_count integer;
  v_bounded_final_count integer;
  v_duplicates integer;
  v_photo_type text;
  v_video_type text;
begin
  select count(*) into v_engine_count from t_engine;
  select count(*) into v_final_count from t_final;
  select count(*) into v_bounded_engine_count from t_bounded_engine;
  select count(*) into v_bounded_final_count from t_bounded_final;

  -- كل منشور مؤهل (متابَع أو غير متابَع) عمره بين 30 و180 يوماً يصل إلى المحرك.
  foreach v_id in array v_expected
  loop
    if not exists (select 1 from t_engine where post_id = v_id) then
      raise exception 'assert: المنشور المؤهل % لم يصل إلى قائمة المرشحين.', v_id;
    end if;
    if not exists (select 1 from t_final where post_id = v_id) then
      raise exception 'assert: المنشور المؤهل % لم يصل إلى النتيجة النهائية.', v_id;
    end if;
  end loop;

  -- لا يظهر أي منشور أكثر من مرة في أي نتيجة.
  select count(*) into v_duplicates
  from (select post_id from t_engine group by post_id having count(*) > 1) as duplicated;
  if v_duplicates <> 0 then
    raise exception 'assert: المحرك أعاد % معرفًا مكررًا.', v_duplicates;
  end if;
  select count(*) into v_duplicates
  from (select post_id from t_final group by post_id having count(*) > 1) as duplicated;
  if v_duplicates <> 0 then
    raise exception 'assert: النتيجة النهائية أعادت % معرفًا مكررًا.', v_duplicates;
  end if;

  -- ريلز الصور والفيديو كلاهما موجود.
  select type into v_photo_type
  from public.posts where id = '00000000-0000-4000-8000-000000000a01';
  select type into v_video_type
  from public.posts where id = '00000000-0000-4000-8000-000000000b01';
  if v_photo_type <> 'photo' or v_video_type <> 'reel' then
    raise exception 'assert: بيانات الاختبار يجب أن تحوي صورة وفيديو (%, %).', v_photo_type, v_video_type;
  end if;
  if not exists (select 1 from t_final where post_id = '00000000-0000-4000-8000-000000000a01')
     or not exists (select 1 from t_final where post_id = '00000000-0000-4000-8000-000000000b01') then
    raise exception 'assert: ريل الصورة وريل الفيديو يجب أن يظهرا معًا.';
  end if;

  -- المنشورات الأقدم من 180 يوماً تبقى خارج النافذة (لا توسيع بلا حد).
  foreach v_id in array v_excluded
  loop
    if exists (select 1 from t_engine where post_id = v_id)
       or exists (select 1 from t_final where post_id = v_id) then
      raise exception 'assert: المنشور الأقدم من 180 يوماً % ظهر خارج النافذة.', v_id;
    end if;
  end loop;

  -- حدود العرض والمرشحين محفوظة.
  if v_engine_count > 200 then
    raise exception 'assert: المحرك تجاوز سقف المرشحين 200 (%).', v_engine_count;
  end if;
  if v_final_count > 40 then
    raise exception 'assert: النتيجة النهائية تجاوزت حد العرض 40 (%).', v_final_count;
  end if;
  if v_bounded_engine_count > 3 then
    raise exception 'assert: المحرك تجاوز p_candidate_limit=3 (%).', v_bounded_engine_count;
  end if;
  if v_bounded_final_count > 2 then
    raise exception 'assert: النتيجة النهائية تجاوزت p_limit=2 (%).', v_bounded_final_count;
  end if;

  -- جميع المؤهلين الستة وصلوا فعلاً (لا حذف صامت لمصدر المتابعات أو الاكتشاف).
  if v_engine_count < 6 or v_final_count < 6 then
    raise exception 'assert: عدد النتائج أقل من المؤهلين الستة (المحرك %, النهائي %).',
      v_engine_count, v_final_count;
  end if;
end $$;

do $$
begin
  raise notice 'reels eligibility gap test: OK';
end $$;
