-- =====================================================================
-- اختبار تكامل ربط توصية/ترويج المنشورات بترتيب الخلاصة — PostgreSQL اختباري.
--
-- يُطبّق الترحيلات الفعلية على مخطط اختباري معزول (ليس الإنتاج ولا Supabase):
--   20271201000000_aani_admin_panel_rbac.sql
--   20271201000001_aani_admin_panel_actions.sql
--   20271201000002_aani_admin_feed_recommendation.sql
--   20270210000000_get_personalized_feed.sql
--   20270224000000_get_personalized_feed_impression_rotation.sql
--
-- يثبت:
--   1) المستخدم العادي يقرأ الخلاصة بعد إضافة جدول التوصيات (لا RLS/permission).
--   2) التوصية الفعّالة المحدّدة المدة تظهر في الخلاصة (إشارة ترتيب).
--   3) التوصية المنتهية والملغاة لا تؤثر في الترتيب.
--   4) التوصية لا تضيف مشاهدات/إعجابات (لا post_impressions/likes جديدة).
--   5) المستخدم العادي لا يقرأ جدول التوصيات مباشرة ولا يعدّله.
-- =====================================================================
\set ON_ERROR_STOP on

-- 1) الأدوار
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
end $$;

-- 2) auth المصغّر + auth.users (يحتاجه ترحيل RBAC لربط البريد بالمعرّف)
create schema if not exists auth;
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

-- 3) المخطط المصغّر الذي يقرأه محرك Feed + صفوف التوصيات
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text,
  is_private boolean not null default false,
  is_deactivated boolean not null default false
);
alter table public.profiles enable row level security;
grant select on public.profiles to authenticated;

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

create table if not exists public.follows (follower_id uuid not null, following_id uuid not null);
create table if not exists public.reposts (post_id uuid not null, user_id uuid not null, created_at timestamptz not null default now());
create table if not exists public.likes (post_id uuid not null, user_id uuid not null, created_at timestamptz not null default now());
create table if not exists public.bookmarks (post_id uuid not null, user_id uuid not null, created_at timestamptz not null default now());
create table if not exists public.post_shares (post_id uuid not null, user_id uuid not null, created_at timestamptz not null default now());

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

grant select on public.posts, public.follows, public.reposts,
  public.likes, public.bookmarks, public.post_shares, public.post_feedback,
  public.post_impressions, public.post_view_events
  to authenticated;

alter table public.posts enable row level security;
drop policy if exists posts_test_select on public.posts;
create policy posts_test_select
  on public.posts for select to authenticated
  using (coalesce(visibility, 'public') <> 'private');

-- 4) تطبيق الترحيلات الفعلية بالترتيب الصحيح:
--    RBAC → actions → المحرك الأصلي → التدوير → ربط التوصيات (إعادة تعريف
--    get_personalized_feed بإشارة التوصية أخيراً حتى لا يُستبدل بها).
\ir ../migrations/20271201000000_aani_admin_panel_rbac.sql
\ir ../migrations/20271201000001_aani_admin_panel_actions.sql
\ir ../migrations/20270210000000_get_personalized_feed.sql
\ir ../migrations/20270224000000_get_personalized_feed_impression_rotation.sql
\ir ../migrations/20271201000002_aani_admin_feed_recommendation.sql

-- 5) بيانات الاختبار: مؤلّف + قارئ عادي + منشورات
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000aa', 'author@example.test'),
  ('00000000-0000-4000-8000-0000000000ff', 'reader@example.test')
on conflict (id) do nothing;

insert into public.profiles (id, username, is_private, is_deactivated) values
  ('00000000-0000-4000-8000-0000000000aa', 'author', false, false),
  ('00000000-0000-4000-8000-0000000000ff', 'reader', false, false);

insert into public.posts (id, user_id, created_at, type, destination, visibility, media_url)
select
  ('00000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid,
  '00000000-0000-4000-8000-0000000000aa',
  now() - (g * interval '1 hour'),
  'photo', 'feed', 'public', 'https://example.test/p-' || g || '.jpg'
from generate_series(1, 10) as g;

-- القارئ يتابع المؤلّف (مصدر المتابعات يملأ مرشحي الخلاصة).
insert into public.follows (follower_id, following_id)
values ('00000000-0000-4000-8000-0000000000ff', '00000000-0000-4000-8000-0000000000aa');

-- 6) المستخدم العادي يقرأ الخلاصة (لا خطأ RLS/permission بعد إضافة جدول التوصيات)
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000ff', false);
do $$
declare v_count int;
begin
  select count(*) into v_count from public.get_personalized_feed(20, 80);
  if v_count < 1 then
    raise exception 'ASSERT: normal user got empty feed after recommendations table added';
  end if;
end $$;

-- 7) المستخدم العادي لا يقرأ جدول التوصيات مباشرة ولا يعدّله
do $$
begin
  begin
    perform set_config('aani_probe', (select count(*)::text from public.aani_admin_post_recommendations), false);
    raise exception 'ASSERT: normal user read recommendations table directly';
  exception
    when insufficient_privilege then null;
  end;
  begin
    insert into public.aani_admin_post_recommendations (post_id, admin_id, reason, priority, promoted_until, state)
    values ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000aa', 'x', 50, now() + interval '24 hours', 'recommended');
    raise exception 'ASSERT: normal user inserted a recommendation';
  exception
    when insufficient_privilege then null;
  end;
end $$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 8) توصية فعّالة محدّدة المدة تظهر في الخلاصة (إشارة ترتيب) — عبر RPC إداري
--    (نستخدم adm1 = ani.mohammed2000@gmail.com من الترحيل).
insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-000000000002', 'ani.mohammed2000@gmail.com')
on conflict (id) do nothing;
-- إعادة تعبئة الحسابات المعتمدة بعد إدراج المستخدم الإداري.
insert into public.aani_admin_accounts (user_id, capability, source_email)
select u.id, v.capability, v.email
from (values
  ('anilaw2000@gmail.com', 'financial'),
  ('ani.mohammed2000@gmail.com', 'admin'),
  ('ilawyerm.a.a@gmail.com', 'admin')
) as v (email, capability)
join auth.users u on lower(u.email) = v.email
on conflict (user_id) do nothing;

set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', false);
do $$
declare v_ok boolean; v_until timestamptz;
begin
  v_ok := (public.aani_admin_recommend_post(
    '00000000-0000-4000-8000-000000000001', 'ترويج', 80, 24))->>'ok';
  if v_ok is not true then
    raise exception 'ASSERT: recommend_post failed';
  end if;
end $$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 9) التوصية الفعّالة: إشارة الأولوية = 80، ولا تضيف مشاهدات/إعجابات،
--    وتؤثر في الترتيب فعلياً (مقارنة حتمية مع/بدون توصية).
do $$
declare v_prio int; v_imp int; v_likes int;
begin
  -- الدالة المساعدة (نفسها التي تستخدمها الخلاصة) تُعيد الأولوية الفعّالة.
  select public.aani_admin_recommendation_priority('00000000-0000-4000-8000-000000000001') into v_prio;
  if v_prio <> 80 then
    raise exception 'ASSERT: active recommendation priority must be 80, got %', v_prio;
  end if;
  -- لا انطباعات/إعجابات وهمية للقارئ.
  select count(*) into v_imp from public.post_impressions where user_id = '00000000-0000-4000-8000-0000000000ff';
  select count(*) into v_likes from public.likes where user_id = '00000000-0000-4000-8000-0000000000ff';
  if v_imp <> 0 or v_likes <> 0 then
    raise exception 'ASSERT: recommendation added fake impressions/likes (imp=%, likes=%)', v_imp, v_likes;
  end if;
end $$;

-- ترتيب حتمي: المنشور الموصى به (priority 80) يسبق منشوراً غير موصى به
-- له نفس خصائص الظهور الطبيعي (نفس المؤلّف، لا انطباعات، ترتيب relevance متقارب).
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000ff', false);
do $$
declare v_rank_rec int; v_rank_plain int;
begin
  select rank_position into v_rank_rec from public.get_personalized_feed(40, 80)
    where post_id = '00000000-0000-4000-8000-000000000001';
  select rank_position into v_rank_plain from public.get_personalized_feed(40, 80)
    where post_id = '00000000-0000-4000-8000-000000000002';
  if v_rank_rec is null or v_rank_plain is null then
    raise exception 'ASSERT: both posts must be present in feed (rec=%, plain=%)', v_rank_rec, v_rank_plain;
  end if;
  -- التوصية (priority 80) ترفع المنشور فوق المنشور غير الموصى به.
  if v_rank_rec >= v_rank_plain then
    raise exception 'ASSERT: recommended post (%) must rank before plain post (%)', v_rank_rec, v_rank_plain;
  end if;
end $$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 10) التوصية المنتهية (promoted_until < now) لا تؤثر: نعدّلها كـ superuser
--     (لا نمنح المستخدم صلاحية تعديل الجدول). الأولوية تصبح 0.
update public.aani_admin_post_recommendations
  set promoted_until = now() - interval '1 hour'
  where post_id = '00000000-0000-4000-8000-000000000001';

do $$
declare v_prio int;
begin
  select public.aani_admin_recommendation_priority('00000000-0000-4000-8000-000000000001') into v_prio;
  if v_prio <> 0 then
    raise exception 'ASSERT: expired recommendation priority must be 0, got %', v_prio;
  end if;
end $$;

-- المنشور ما زال في الخلاصة (ترتيب طبيعي) رغم انتهاء التوصية.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000ff', false);
do $$
declare v_rank int;
begin
  select rank_position into v_rank from public.get_personalized_feed(40, 80)
    where post_id = '00000000-0000-4000-8000-000000000001';
  if v_rank is null then
    raise exception 'ASSERT: post disappeared from feed after recommendation expiry (should keep natural order)';
  end if;
end $$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 11) الإلغاء (state=removed) يزيل الأثر فوراً: الأولوية 0.
set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', false);
do $$
begin
  perform public.aani_admin_unrecommend_post('00000000-0000-4000-8000-000000000001', 'إلغاء');
end $$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

do $$
declare v_state text; v_prio int;
begin
  select state into v_state from public.aani_admin_post_recommendations
    where post_id = '00000000-0000-4000-8000-000000000001';
  if v_state is distinct from 'removed' then
    raise exception 'ASSERT: unrecommend did not set state=removed, got %', v_state;
  end if;
  select public.aani_admin_recommendation_priority('00000000-0000-4000-8000-000000000001') into v_prio;
  if v_prio <> 0 then
    raise exception 'ASSERT: removed recommendation priority must be 0, got %', v_prio;
  end if;
end $$;

-- 12) المستخدم العادي لا يقرأ جدول التوصيات مباشرة (RLS/GRANT) — تحقق نهائي.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000ff', false);
do $$
begin
  begin
    perform set_config('aani_probe2', (select count(*)::text from public.aani_admin_post_recommendations), false);
    raise exception 'ASSERT: normal user read recommendations table directly';
  exception
    when insufficient_privilege then null;
  end;
end $$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

\echo 'FEED RECOMMENDATION INTEGRATION TESTS PASSED'