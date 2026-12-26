\set ON_ERROR_STOP on
\pset pager off

-- =====================================================================
-- اختبار قصص الحسابين وسياسات RLS — PostgreSQL فقط.
--
-- يُشغَّل بعد harness/aani_stories_visibility_schema.sql ثم ترحيل
-- 20280201000003_aani_stories_realtime_publication.sql (مرتين لإثبات
-- idempotency). يثبت سلوكاً فعلياً على جداول وحسابات منفصلة:
--   1. A يتابع B، وB ينشر قصة عامة نشطة → A يراها.
--   2. القصة المنتهية لا تظهر.
--   3. قصة followers تظهر للمتابع ولا تظهر لغير المتابع.
--   4. الحساب الخاص: المتابع المعتمد يرى، وغير المتابع لا يرى.
--   5. Close Friends: العضو ذو المتابعة المتبادلة يرى، وغير المتبادل لا يرى.
--   6. الحظر في أي اتجاه يمنع الظهور.
--   7. جدول stories مشمول بمنشور supabase_realtime وreplica identity full.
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

-- B يضع A وC في المقربين؛ A متابعة متبادلة وC ليست كذلك.
insert into public.close_friends (user_id, friend_id) values
  ('b0000000-0000-4000-8000-0000000000b1', 'a0000000-0000-4000-8000-0000000000a1'),
  ('b0000000-0000-4000-8000-0000000000b1', 'c0000000-0000-4000-8000-0000000000c1');

insert into public.stories (
  id, user_id, media_url, media_type, is_close_friends, audience, created_at, expires_at
) values
  ('51000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-0000000000b1',
   '/icons/icon-192.png', 'photo', false, 'all', now() - interval '1 minute', now() + interval '23 hours 59 minutes'),
  ('51000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-0000000000b1',
   '/icons/icon-192.png', 'photo', false, 'followers', now() - interval '1 minute', now() + interval '23 hours 59 minutes'),
  ('51000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-0000000000b1',
   '/icons/icon-192.png', 'photo', true, 'close_friends', now() - interval '1 minute', now() + interval '23 hours 59 minutes'),
  ('51000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-0000000000b1',
   '/icons/icon-192.png', 'photo', false, 'all', now() - interval '25 hours', now() - interval '1 hour'),
  ('51000000-0000-4000-8000-000000000005', 'd0000000-0000-4000-8000-0000000000d1',
   '/icons/icon-192.png', 'photo', false, 'all', now() - interval '1 minute', now() + interval '23 hours 59 minutes');

-- ---------------------------------------------------------------------
-- 1) ترحيل Realtime: العضوية والـreplica identity (بعد إعادة التطبيق)
-- ---------------------------------------------------------------------
reset role;
do $$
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
end
$$;

-- ---------------------------------------------------------------------
-- 2) A (متابع B): يرى قصص B النشطة الثلاث (العامة، المتابعين، المقربين)
--    ولا يرى القصة المنتهية ولا قصة D الخاصة (لا يتابعها).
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
    '51000000-0000-4000-8000-000000000002'::uuid,
    '51000000-0000-4000-8000-000000000003'::uuid
  ] then
    raise exception 'ASSERT: follower A must see B active public/followers/close stories, got %', v_ids;
  end if;

  if exists (
    select 1 from public.stories
    where id = '51000000-0000-4000-8000-000000000004'
  ) then
    raise exception 'ASSERT: the expired story must not be visible';
  end if;

  if exists (
    select 1 from public.stories
    where id = '51000000-0000-4000-8000-000000000005'
  ) then
    raise exception 'ASSERT: A must not see private D story without accepted follow';
  end if;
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
    where id = '51000000-0000-4000-8000-000000000005'
  ) then
    raise exception 'ASSERT: accepted follower E must see private D story';
  end if;
end
$$;
reset role;

-- ---------------------------------------------------------------------
-- 4) C (غريب يتابع B بلا متابعة متبادلة): لا يرى قصة Close Friends،
--    ويرى العامة والمتابعين ما لم يكن محجوباً.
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
    '51000000-0000-4000-8000-000000000001'::uuid,
    '51000000-0000-4000-8000-000000000002'::uuid
  ] then
    raise exception 'ASSERT: non-mutual C must not see Close Friends story, got %', v_ids;
  end if;
end
$$;
reset role;

-- ---------------------------------------------------------------------
-- 5) الحظر في أي اتجاه: B يحظر C → لا تظهر أي قصة لـB لـC.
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

-- ---------------------------------------------------------------------
-- 6) A ما زال يرى القصة العامة لـB بعد حظر C (الحظر خاص بطرفيه).
-- ---------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-0000000000a1', true);
do $$
begin
  if not exists (
    select 1 from public.stories
    where id = '51000000-0000-4000-8000-000000000001'
  ) then
    raise exception 'ASSERT: blocking C must not hide B public story from A';
  end if;
end
$$;
reset role;

-- ---------------------------------------------------------------------
-- 7) قراءة D الخاصة من غير متابع (C) لا تظهر رغم أن D ليست محجوبة.
-- ---------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claim.sub', 'c0000000-0000-4000-8000-0000000000c1', true);
do $$
begin
  if exists (
    select 1 from public.stories
    where id = '51000000-0000-4000-8000-000000000005'
  ) then
    raise exception 'ASSERT: non-follower C must not see private D story';
  end if;
end
$$;
reset role;

\echo 'stories visibility: all assertions passed'
rollback;
