\set ON_ERROR_STOP on
\pset pager off

-- =====================================================================
-- اختبار قصص الحسابين وسياسات RLS — PostgreSQL فقط.
--
-- يُشغَّل بعد harness/aani_stories_visibility_schema.sql، ثم تُطبَّق الدوال
-- والسياسات الفعلية المولَّدة من ترحيلات المشروع الحالية عبر
-- scripts/sql/extract-stories-rls.mjs، ثم ترحيل Realtime (مرتين لإثبات
-- idempotency). يثبت سلوكاً فعلياً على جداول وحسابات منفصلة:
--   1. A يتابع B، وB ينشر قصة عامة نشطة → A يراها.
--   2. القصة المنتهية لا تظهر.
--   3. الحساب الخاص: المتابع المعتمد يرى، وغير المتابع لا يرى.
--   4. Close Friends: العضو المدرج في close_friends يرى، وغير المدرج لا يرى.
--   5. إخفاء القصص (story_hides) يمنع الظهور عبر السياسة الفعلية.
--   6. الحظر في أي اتجاه يمنع الظهور.
--   7. جدول stories مشمول بمنشور supabase_realtime وreplica identity full.
--   8. الدوال والسياسات المحمّلة هي النسخ الفعلية الأحدث من الترحيلات.
--
-- يعمل داخل معاملة ويُتراجع؛ لا يغيّر بيانات دائمة.
-- =====================================================================

begin;

-- الحسابات: A متابع، B ناشر عام، C غريب، D ناشر خاص، E متابع معتمد لـD.
insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-0000000000a1', 'story_a@test.local'),
  ('b0000000-0000-4000-8000-0000000000b1', 'story_b@test.local'),
  ('c0000000-0000-4000-8000-0000000000c1', 'story_c@test.local'),
  ('d0000000-0000-4000-8000-0000000000d1', 'story_d@test.local'),
  ('e0000000-0000-4000-8000-0000000000e1', 'story_e@test.local');

insert into public.profiles (id, username, is_private) values
  ('a0000000-0000-4000-8000-0000000000a1', 'story_a', false),
  ('b0000000-0000-4000-8000-0000000000b1', 'story_b', false),
  ('c0000000-0000-4000-8000-0000000000c1', 'story_c', false),
  ('d0000000-0000-4000-8000-0000000000d1', 'story_d', true),
  ('e0000000-0000-4000-8000-0000000000e1', 'story_e', false);

-- A يتابع B، B يتابع A (متبادل)؛ C يتابع B لكن B لا يتابع C؛ E يتابع D.
insert into public.follows (follower_id, following_id) values
  ('a0000000-0000-4000-8000-0000000000a1', 'b0000000-0000-4000-8000-0000000000b1'),
  ('b0000000-0000-4000-8000-0000000000b1', 'a0000000-0000-4000-8000-0000000000a1'),
  ('c0000000-0000-4000-8000-0000000000c1', 'b0000000-0000-4000-8000-0000000000b1'),
  ('e0000000-0000-4000-8000-0000000000e1', 'd0000000-0000-4000-8000-0000000000d1');

-- B يضع A في المقربين فقط؛ C ليس في القائمة.
insert into public.close_friends (user_id, friend_id) values
  ('b0000000-0000-4000-8000-0000000000b1', 'a0000000-0000-4000-8000-0000000000a1');

insert into public.stories (
  id, user_id, media_url, media_type, is_close_friends, created_at, expires_at
) values
  ('51000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-0000000000b1',
   '/icons/icon-192.png', 'photo', false, now() - interval '1 minute', now() + interval '23 hours 59 minutes'),
  ('51000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-0000000000b1',
   '/icons/icon-192.png', 'photo', true, now() - interval '1 minute', now() + interval '23 hours 59 minutes'),
  ('51000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-0000000000b1',
   '/icons/icon-192.png', 'photo', false, now() - interval '25 hours', now() - interval '1 hour'),
  ('51000000-0000-4000-8000-000000000004', 'd0000000-0000-4000-8000-0000000000d1',
   '/icons/icon-192.png', 'photo', false, now() - interval '1 minute', now() + interval '23 hours 59 minutes');

-- ---------------------------------------------------------------------
-- 1) الترحيل الفعلي: العضوية والـreplica identity + الدوال والسياسات
-- ---------------------------------------------------------------------
reset role;
do $$
declare
  v_definition text;
  v_policy_count integer;
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'stories'
  ) then
    raise exception 'ASSERT: public.stories must be in publication supabase_realtime';
  end if;
  if (select relreplident from pg_class where oid = 'public.stories'::regclass) <> 'f' then
    raise exception 'ASSERT: public.stories must use replica identity full';
  end if;

  select pg_get_functiondef('public.aani_can_view_story(uuid, uuid)'::regprocedure)
    into v_definition;
  if position('aani-guard:viewer-identity' in v_definition) = 0 then
    raise exception 'ASSERT: latest aani_can_view_story identity guard is not loaded';
  end if;

  select count(*) into v_policy_count
  from pg_policies
  where schemaname = 'public'
    and tablename = 'stories'
    and policyname in (
      'aani_stories_select_visible',
      'aani_stories_followers_guard',
      'aani_stories_insert_own',
      'aani_stories_story_hides_guard',
      'aani_suspended_author_read_guard'
    );
  if v_policy_count <> 5 then
    raise exception 'ASSERT: expected 5 active stories policies from migrations, got %', v_policy_count;
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'stories'
      and policyname = 'aani_stories_followers_guard' and permissive = 'RESTRICTIVE'
  ) then
    raise exception 'ASSERT: aani_stories_followers_guard must be restrictive';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 2) A (متابع B): يرى قصص B النشطة العامة والمقربين فقط
--    ولا يرى المنتهية ولا قصة D الخاصة (لا يتابعها).
-- ---------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-0000000000a1', true);

do $$
declare
  v_ids uuid[];
begin
  select array_agg(id order by id) into v_ids
  from public.stories
  where user_id = 'b0000000-0000-4000-8000-0000000000b1';

  if v_ids is distinct from array[
    '51000000-0000-4000-8000-000000000001'::uuid,
    '51000000-0000-4000-8000-000000000002'::uuid
  ] then
    raise exception 'ASSERT: follower A must see B active public/close-friends stories only, got %', v_ids;
  end if;

  if exists (
    select 1 from public.stories
    where id = '51000000-0000-4000-8000-000000000003'
  ) then
    raise exception 'ASSERT: the expired story must not be visible';
  end if;

  if exists (
    select 1 from public.stories
    where id = '51000000-0000-4000-8000-000000000004'
  ) then
    raise exception 'ASSERT: A must not see private D story without accepted follow';
  end if;

  -- حارس الهوية الفعلي: لا تُقيَّم الرؤية بهوية غير المستدعي.
  begin
    perform public.aani_can_view_story(
      '51000000-0000-4000-8000-000000000001'::uuid,
      'e0000000-0000-4000-8000-0000000000e1'::uuid
    );
    raise exception 'ASSERT: aani_can_view_story accepted a different viewer id';
  exception
    when insufficient_privilege then null;
  end;
end
$$;
reset role;

-- ---------------------------------------------------------------------
-- 3) E (متابع D المعتمد): يرى قصة D الخاصة النشطة.
-- ---------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claim.sub', 'e0000000-0000-4000-8000-0000000000e1', true);
do $$
begin
  if not exists (
    select 1 from public.stories
    where id = '51000000-0000-4000-8000-000000000004'
  ) then
    raise exception 'ASSERT: accepted follower E must see private D story';
  end if;
end
$$;
reset role;

-- ---------------------------------------------------------------------
-- 4) C (غريب يتابع B): لا يرى قصة Close Friends ولا قصة D الخاصة.
-- ---------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claim.sub', 'c0000000-0000-4000-8000-0000000000c1', true);
do $$
declare
  v_ids uuid[];
begin
  select array_agg(id order by id) into v_ids
  from public.stories
  where user_id = 'b0000000-0000-4000-8000-0000000000b1';

  if v_ids is distinct from array[
    '51000000-0000-4000-8000-000000000001'::uuid
  ] then
    raise exception 'ASSERT: non-member C must see B public story only, got %', v_ids;
  end if;

  if exists (
    select 1 from public.stories
    where id = '51000000-0000-4000-8000-000000000004'
  ) then
    raise exception 'ASSERT: non-follower C must not see private D story';
  end if;
end
$$;
reset role;

-- ---------------------------------------------------------------------
-- 5) إخفاء القصص عبر السياسة الفعلية aani_stories_story_hides_guard:
--    B يخفي قصصه عن A → لا تظهر لـA، ثم يعود ظهورها بعد الإزالة.
-- ---------------------------------------------------------------------
insert into public.story_hides (hider_id, hidden_user_id) values
  ('b0000000-0000-4000-8000-0000000000b1', 'a0000000-0000-4000-8000-0000000000a1');

set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-0000000000a1', true);
do $$
begin
  if exists (
    select 1 from public.stories
    where user_id = 'b0000000-0000-4000-8000-0000000000b1'
  ) then
    raise exception 'ASSERT: hidden stories must not be visible to A';
  end if;
end
$$;
reset role;

delete from public.story_hides
where hider_id = 'b0000000-0000-4000-8000-0000000000b1'
  and hidden_user_id = 'a0000000-0000-4000-8000-0000000000a1';

set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-0000000000a1', true);
do $$
begin
  if not exists (
    select 1 from public.stories
    where id = '51000000-0000-4000-8000-000000000001'
  ) then
    raise exception 'ASSERT: unstaged story hide must restore visibility to A';
  end if;
end
$$;
reset role;

-- ---------------------------------------------------------------------
-- 6) الحظر في أي اتجاه: B يحظر C → لا تظهر أي قصة لـB لـC.
-- ---------------------------------------------------------------------
insert into public.user_blocks (blocker_id, blocked_id) values
  ('b0000000-0000-4000-8000-0000000000b1', 'c0000000-0000-4000-8000-0000000000c1');

set local role authenticated;
select set_config('request.jwt.claim.sub', 'c0000000-0000-4000-8000-0000000000c1', true);
do $$
begin
  if exists (
    select 1 from public.stories
    where user_id = 'b0000000-0000-4000-8000-0000000000b1'
  ) then
    raise exception 'ASSERT: a blocked viewer must not see any story of the blocker';
  end if;
end
$$;
reset role;

-- الحظر في الاتجاه الآخر أيضاً: C يحظر B → لا تظهر قصة B لـC.
delete from public.user_blocks
where blocker_id = 'b0000000-0000-4000-8000-0000000000b1'
  and blocked_id = 'c0000000-0000-4000-8000-0000000000c1';
insert into public.user_blocks (blocker_id, blocked_id) values
  ('c0000000-0000-4000-8000-0000000000c1', 'b0000000-0000-4000-8000-0000000000b1');

set local role authenticated;
select set_config('request.jwt.claim.sub', 'c0000000-0000-4000-8000-0000000000c1', true);
do $$
begin
  if exists (
    select 1 from public.stories
    where user_id = 'b0000000-0000-4000-8000-0000000000b1'
  ) then
    raise exception 'ASSERT: blocking the author must also hide the author stories';
  end if;
end
$$;
reset role;

-- ---------------------------------------------------------------------
-- 7) A ما زال يرى قصة B العامة بعد حظر C (الحظر خاص بطرفيه).
-- ---------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-0000000000a1', true);
do $$
begin
  if not exists (
    select 1 from public.stories
    where id = '51000000-0000-4000-8000-000000000001'
  ) then
    raise exception 'ASSERT: blocking C must not hide B story from A';
  end if;
end
$$;
reset role;

\echo 'stories visibility: all assertions passed'
rollback;
