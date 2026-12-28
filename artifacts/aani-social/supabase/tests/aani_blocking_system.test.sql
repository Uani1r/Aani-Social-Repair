\set ON_ERROR_STOP on
\pset pager off

-- =====================================================================
-- اختبار نظام الحظر الشامل — SQL/RLS بحسابين A وB (PostgreSQL فقط).
-- يُشغَّل بعد harness/aani_blocking_system_schema.sql ثم ترحيل
-- 20280202000000_aani_blocking_system.sql. يعمل داخل معاملة ويتراجع.
-- =====================================================================

begin;

-- حسابات الاختبار
select set_config('test.a', 'a0000000-0000-4000-8000-0000000000a1', true);
select set_config('test.b', 'b0000000-0000-4000-8000-0000000000b1', true);
select set_config('test.c', 'c0000000-0000-4000-8000-0000000000c1', true);

insert into auth.users (id, email) values
  (current_setting('test.a')::uuid, 'block_a@test.local'),
  (current_setting('test.b')::uuid, 'block_b@test.local'),
  (current_setting('test.c')::uuid, 'block_c@test.local');

insert into public.profiles (id, username, full_name, display_name, bio) values
  (current_setting('test.a')::uuid, 'block_a', 'Account A', 'Account A', 'A bio'),
  (current_setting('test.b')::uuid, 'block_b', 'Account B', 'Account B', 'B bio'),
  (current_setting('test.c')::uuid, 'block_c', 'Account C', 'Account C', 'C bio');

insert into public.follows (follower_id, following_id) values
  (current_setting('test.a')::uuid, current_setting('test.b')::uuid),
  (current_setting('test.b')::uuid, current_setting('test.a')::uuid),
  (current_setting('test.c')::uuid, current_setting('test.a')::uuid);

insert into public.follow_requests (requester_id, recipient_id) values
  (current_setting('test.a')::uuid, current_setting('test.b')::uuid),
  (current_setting('test.b')::uuid, current_setting('test.a')::uuid),
  (current_setting('test.c')::uuid, current_setting('test.b')::uuid);

insert into public.close_friends (user_id, friend_id) values
  (current_setting('test.a')::uuid, current_setting('test.b')::uuid),
  (current_setting('test.b')::uuid, current_setting('test.a')::uuid);

insert into public.posts (id, user_id, content) values
  ('10000000-0000-4000-8000-00000000000a', current_setting('test.a')::uuid, 'post A'),
  ('10000000-0000-4000-8000-00000000000b', current_setting('test.b')::uuid, 'post B');

insert into public.comments (id, post_id, user_id, content) values
  ('20000000-0000-4000-8000-00000000000b', '10000000-0000-4000-8000-00000000000a', current_setting('test.b')::uuid, 'B comment on A'),
  ('20000000-0000-4000-8000-00000000000c', '10000000-0000-4000-8000-00000000000a', current_setting('test.c')::uuid, 'C comment on A'),
  ('20000000-0000-4000-8000-00000000000a', '10000000-0000-4000-8000-00000000000b', current_setting('test.a')::uuid, 'A comment on B');

insert into public.likes (post_id, user_id) values
  ('10000000-0000-4000-8000-00000000000a', current_setting('test.b')::uuid),
  ('10000000-0000-4000-8000-00000000000a', current_setting('test.c')::uuid);

insert into public.messages (id, sender_id, recipient_id, content) values
  ('30000000-0000-4000-8000-00000000000a', current_setting('test.a')::uuid, current_setting('test.b')::uuid, 'old message A to B');

insert into public.notifications (id, user_id, actor_id, type, content) values
  ('40000000-0000-4000-8000-00000000000a', current_setting('test.b')::uuid, current_setting('test.a')::uuid, 'like', 'A liked your post'),
  ('40000000-0000-4000-8000-00000000000c', current_setting('test.b')::uuid, current_setting('test.c')::uuid, 'like', 'C liked your post');

insert into public.stories (id, user_id, media_url, media_type, audience) values
  ('50000000-0000-4000-8000-00000000000a', current_setting('test.a')::uuid, 'a.jpg', 'image', 'all'),
  ('50000000-0000-4000-8000-00000000000b', current_setting('test.b')::uuid, 'b.jpg', 'image', 'all');

insert into public.profile_highlights (id, user_id) values
  ('60000000-0000-4000-8000-00000000000a', current_setting('test.a')::uuid),
  ('60000000-0000-4000-8000-00000000000b', current_setting('test.b')::uuid);

-- العقد والصلاحيات الأساسية
do $$
begin
  if has_function_privilege('anon', 'public.aani_block_user(uuid)', 'EXECUTE') then
    raise exception 'ASSERT: anon must not execute aani_block_user';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_block_user(uuid)', 'EXECUTE') then
    raise exception 'ASSERT: authenticated must execute aani_block_user';
  end if;
  if has_function_privilege('anon', 'public.aani_unblock_user(uuid)', 'EXECUTE') then
    raise exception 'ASSERT: anon must not execute aani_unblock_user';
  end if;
  if has_function_privilege('authenticated', 'public.aani_blocks_exist(uuid,uuid)', 'EXECUTE') then
    raise exception 'ASSERT: aani_blocks_exist must stay internal';
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'profiles'
      and policyname = 'aani_profiles_block_guard' and permissive = 'RESTRICTIVE'
  ) then
    raise exception 'ASSERT: profiles restrictive block guard missing';
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'posts'
      and policyname = 'aani_posts_block_guard' and permissive = 'RESTRICTIVE'
  ) then
    raise exception 'ASSERT: posts restrictive block guard missing';
  end if;
end
$$;

-- =====================================================================
-- 1) A يحظر B: الذرية، منع التكرار، منع النفس، وإلغاء المتابعة
-- =====================================================================
set local role authenticated;
select set_config('request.jwt.claim.sub', current_setting('test.a'), true);

do $$
declare
  v_code text;
begin
  begin
    perform public.aani_block_user(current_setting('test.a')::uuid);
    raise exception 'ASSERT: self block must fail';
  exception when others then
    get stacked diagnostics v_code = returned_sqlstate;
    if v_code <> '22023' then
      raise exception 'ASSERT: self block expected 22023, got %', v_code;
    end if;
  end;

  perform public.aani_block_user(current_setting('test.b')::uuid);
  perform public.aani_block_user(current_setting('test.b')::uuid);

  if public.aani_get_block_state(current_setting('test.b')::uuid) <> 'blocked' then
    raise exception 'ASSERT: A must see B as blocked';
  end if;
  if not (current_setting('test.b')::uuid = any(public.aani_get_blocked_user_ids())) then
    raise exception 'ASSERT: blocked ids must include B for A';
  end if;
  if exists (
    select 1 from public.aani_list_blocked_users() as blocked
    where blocked.id <> current_setting('test.b')::uuid
  ) then
    raise exception 'ASSERT: blocked list must contain only B';
  end if;
  if not exists (
    select 1 from public.aani_list_blocked_users() as blocked
    where blocked.id = current_setting('test.b')::uuid
      and blocked.username = 'block_b'
  ) then
    raise exception 'ASSERT: blocked list must expose B profile fields';
  end if;
end
$$;
reset role;

do $$
declare
  v_count bigint;
begin
  select count(*) into v_count from public.user_blocks
  where blocker_id = current_setting('test.a')::uuid
    and blocked_id = current_setting('test.b')::uuid
    and blocked_user_id = current_setting('test.b')::uuid;
  if v_count <> 1 then
    raise exception 'ASSERT: one block row with both columns expected, got %', v_count;
  end if;

  select count(*) into v_count from public.follows
  where (follower_id = current_setting('test.a')::uuid and following_id = current_setting('test.b')::uuid)
     or (follower_id = current_setting('test.b')::uuid and following_id = current_setting('test.a')::uuid);
  if v_count <> 0 then raise exception 'ASSERT: follows between A and B must be removed, got %', v_count; end if;

  select count(*) into v_count from public.follow_requests
  where (requester_id = current_setting('test.a')::uuid and recipient_id = current_setting('test.b')::uuid)
     or (requester_id = current_setting('test.b')::uuid and recipient_id = current_setting('test.a')::uuid);
  if v_count <> 0 then raise exception 'ASSERT: follow requests between A and B must be removed, got %', v_count; end if;

  select count(*) into v_count from public.close_friends
  where (user_id = current_setting('test.a')::uuid and friend_id = current_setting('test.b')::uuid)
     or (user_id = current_setting('test.b')::uuid and friend_id = current_setting('test.a')::uuid);
  if v_count <> 0 then raise exception 'ASSERT: close friends between A and B must be removed, got %', v_count; end if;

  -- متابعة C لـ A وطلب C لـ B تبقى كما هي (لا مساس بأطراف أخرى).
  select count(*) into v_count from public.follows
  where follower_id = current_setting('test.c')::uuid and following_id = current_setting('test.a')::uuid;
  if v_count <> 1 then raise exception 'ASSERT: unrelated follow must remain'; end if;
end
$$;

-- =====================================================================
-- 2) الإخفاء المتبادل على الخادم: الملفات والمنشورات والقصص والأبرز
-- =====================================================================
set local role authenticated;
select set_config('request.jwt.claim.sub', current_setting('test.b'), true);

do $$
declare
  v_count bigint;
begin
  if public.aani_get_block_state(current_setting('test.a')::uuid) <> 'blocked_by' then
    raise exception 'ASSERT: B must see A as blocked_by';
  end if;

  -- B لا يقرأ ملف A ولا دالة الملف العام.
  select count(*) into v_count from public.profiles where id = current_setting('test.a')::uuid;
  if v_count <> 0 then raise exception 'ASSERT: B must not read A profile row (rows=%)', v_count; end if;
  select count(*) into v_count from public.aani_public_profile(current_setting('test.a')::uuid);
  if v_count <> 0 then raise exception 'ASSERT: B must not read A via aani_public_profile'; end if;

  -- B لا يقرأ منشورات A ولا قصصها ولا أبرز قصصها.
  select count(*) into v_count from public.posts where user_id = current_setting('test.a')::uuid;
  if v_count <> 0 then raise exception 'ASSERT: B must not read A posts (rows=%)', v_count; end if;
  select count(*) into v_count from public.stories where user_id = current_setting('test.a')::uuid;
  if v_count <> 0 then raise exception 'ASSERT: B must not read A stories (rows=%)', v_count; end if;
  select count(*) into v_count from public.profile_highlights where user_id = current_setting('test.a')::uuid;
  if v_count <> 0 then raise exception 'ASSERT: B must not read A highlights (rows=%)', v_count; end if;

  if public.aani_can_read_post('10000000-0000-4000-8000-00000000000a'::uuid, current_setting('test.b')::uuid) then
    raise exception 'ASSERT: direct post link from B to A must be denied';
  end if;
  if public.aani_can_view_story('50000000-0000-4000-8000-00000000000a'::uuid, current_setting('test.b')::uuid) then
    raise exception 'ASSERT: direct story link from B to A must be denied';
  end if;
  if public.aani_can_view_profile_highlight(current_setting('test.a')::uuid, false) then
    raise exception 'ASSERT: blocked viewer must not view A highlights';
  end if;

  -- B ما زال يقرأ رسالته القديمة وملفه (سجل المحادثة محفوظ).
  select count(*) into v_count from public.messages
  where sender_id = current_setting('test.a')::uuid and recipient_id = current_setting('test.b')::uuid;
  if v_count <> 1 then raise exception 'ASSERT: old message history must remain readable for B (rows=%)', v_count; end if;

  -- الإشعار القديم من A مخفي عن B، وإشعار C يبقى ظاهراً.
  select count(*) into v_count from public.notifications
  where user_id = current_setting('test.b')::uuid and actor_id = current_setting('test.a')::uuid;
  if v_count <> 0 then raise exception 'ASSERT: old notification from blocked A must be hidden (rows=%)', v_count; end if;
  select count(*) into v_count from public.notifications
  where user_id = current_setting('test.b')::uuid and actor_id = current_setting('test.c')::uuid;
  if v_count <> 1 then raise exception 'ASSERT: unrelated notification must remain visible'; end if;
end
$$;

-- إرسال رسالة/تعليق/إعجاب/متابعة/إشعار من B إلى A مرفوض خادمياً (42501)
do $$
declare
  v_code text;
  v_check text;
begin
  for v_check in select unnest(array['message', 'comment', 'like', 'follow', 'notification']) loop
    begin
      if v_check = 'message' then
        insert into public.messages (sender_id, recipient_id, content)
        values (current_setting('test.b')::uuid, current_setting('test.a')::uuid, 'blocked send');
      elsif v_check = 'comment' then
        insert into public.comments (post_id, user_id, content)
        values ('10000000-0000-4000-8000-00000000000a', current_setting('test.b')::uuid, 'blocked comment');
      elsif v_check = 'like' then
        insert into public.likes (post_id, user_id)
        values ('10000000-0000-4000-8000-00000000000a', current_setting('test.b')::uuid);
      elsif v_check = 'follow' then
        insert into public.follows (follower_id, following_id)
        values (current_setting('test.b')::uuid, current_setting('test.a')::uuid);
      else
        insert into public.notifications (user_id, actor_id, type, content)
        values (current_setting('test.a')::uuid, current_setting('test.b')::uuid, 'like', 'blocked notification');
      end if;
      raise exception 'ASSERT: % between blocked accounts must fail', v_check;
    exception when others then
      get stacked diagnostics v_code = returned_sqlstate;
      if v_code = 'P0001' and sqlerrm like 'ASSERT:%' then
        raise;
      end if;
      if v_code <> '42501' then
        raise exception 'ASSERT: % expected 42501, got % (%)', v_check, v_code, sqlerrm;
      end if;
    end;
  end loop;
end
$$;

-- =====================================================================
-- 3) استثناء الملف الشخصي: A (الحاظر) يقرأ B ويعرض قائمة إلغاء الحظر
-- =====================================================================
select set_config('request.jwt.claim.sub', current_setting('test.a'), true);
do $$
declare
  v_count bigint;
begin
  select count(*) into v_count from public.profiles where id = current_setting('test.b')::uuid;
  if v_count <> 1 then raise exception 'ASSERT: blocker A must still read B profile'; end if;
  select count(*) into v_count from public.aani_public_profile(current_setting('test.b')::uuid);
  if v_count <> 1 then raise exception 'ASSERT: blocker A must read B via aani_public_profile'; end if;

  -- A لا يرى منشورات B ولا إعجاب B القديم على منشور A، ويرى إعجاب C.
  select count(*) into v_count from public.posts where user_id = current_setting('test.b')::uuid;
  if v_count <> 0 then raise exception 'ASSERT: A must not see B posts'; end if;
  select count(*) into v_count from public.likes
  where post_id = '10000000-0000-4000-8000-00000000000a'::uuid
    and user_id = current_setting('test.b')::uuid;
  if v_count <> 0 then raise exception 'ASSERT: A must not see B old like'; end if;
  select count(*) into v_count from public.likes
  where post_id = '10000000-0000-4000-8000-00000000000a'::uuid
    and user_id = current_setting('test.c')::uuid;
  if v_count <> 1 then raise exception 'ASSERT: A must still see C like'; end if;
  select count(*) into v_count from public.comments
  where post_id = '10000000-0000-4000-8000-00000000000a'::uuid
    and user_id = current_setting('test.b')::uuid;
  if v_count <> 0 then raise exception 'ASSERT: A must not see B old comment'; end if;

  if public.aani_can_comment_on_post('10000000-0000-4000-8000-00000000000a'::uuid, current_setting('test.b')::uuid) then
    raise exception 'ASSERT: blocked B must not be allowed to comment on A post';
  end if;
end
$$;

do $$
declare
  v_code text;
begin
  begin
    insert into public.messages (sender_id, recipient_id, content)
    values (current_setting('test.a')::uuid, current_setting('test.b')::uuid, 'blocked send A');
    raise exception 'ASSERT: A must not send message to B';
  exception when others then
    get stacked diagnostics v_code = returned_sqlstate;
    if v_code = 'P0001' and sqlerrm like 'ASSERT:%' then raise; end if;
    if v_code <> '42501' then raise exception 'ASSERT: A send expected 42501, got %', v_code; end if;
  end;
end
$$;

-- =====================================================================
-- 4) outbox: لا Push بين الطرفين المحظورين
-- =====================================================================
reset role;
do $$
declare
  v_count bigint;
begin
  insert into public.notification_outbox (recipient_user_id, event_type, aggregate_type, dedupe_key, payload)
  values (current_setting('test.a')::uuid, 'message', 'message', 'block-test-blocked',
          jsonb_build_object('sender_id', current_setting('test.b')::uuid));
  select count(*) into v_count from public.notification_outbox where dedupe_key = 'block-test-blocked';
  if v_count <> 0 then raise exception 'ASSERT: outbox row between blocked pair must be skipped'; end if;

  insert into public.notification_outbox (recipient_user_id, event_type, aggregate_type, dedupe_key, payload)
  values (current_setting('test.c')::uuid, 'message', 'message', 'block-test-allowed',
          jsonb_build_object('sender_id', current_setting('test.b')::uuid));
  select count(*) into v_count from public.notification_outbox where dedupe_key = 'block-test-allowed';
  if v_count <> 1 then raise exception 'ASSERT: outbox row for unblocked pair must insert'; end if;
end
$$;

-- =====================================================================
-- 5) رفع الحظر: لا استعادة للمتابعة/الطلبات، وعودة الرؤية وفق الخصوصية
-- =====================================================================
set local role authenticated;
select set_config('request.jwt.claim.sub', current_setting('test.b'), true);
do $$
begin
  -- B ليس الحاظر: لا يحذف حظر A.
  perform public.aani_unblock_user(current_setting('test.a')::uuid);
end
$$;
reset role;
do $$
begin
  if not exists (
    select 1 from public.user_blocks
    where blocker_id = current_setting('test.a')::uuid
      and blocked_id = current_setting('test.b')::uuid
  ) then
    raise exception 'ASSERT: blocked user cannot remove blocker A relation';
  end if;
end
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub', current_setting('test.a'), true);
do $$
begin
  perform public.aani_unblock_user(current_setting('test.b')::uuid);
  if public.aani_get_block_state(current_setting('test.b')::uuid) <> 'none' then
    raise exception 'ASSERT: block state must be none after unblock';
  end if;
end
$$;

select set_config('request.jwt.claim.sub', current_setting('test.b'), true);
do $$
declare
  v_count bigint;
begin
  -- تعود قراءة ملف A ومنشوراته وقصصه (الخصوصية الأساسية: الحسابات عامة).
  select count(*) into v_count from public.profiles where id = current_setting('test.a')::uuid;
  if v_count <> 1 then raise exception 'ASSERT: B must read A profile after unblock'; end if;
  select count(*) into v_count from public.posts where user_id = current_setting('test.a')::uuid;
  if v_count <> 1 then raise exception 'ASSERT: B must read A posts after unblock'; end if;
  select count(*) into v_count from public.stories where user_id = current_setting('test.a')::uuid;
  if v_count <> 1 then raise exception 'ASSERT: B must read A stories after unblock'; end if;
  if not public.aani_can_view_story('50000000-0000-4000-8000-00000000000a'::uuid, current_setting('test.b')::uuid) then
    raise exception 'ASSERT: direct story link must work after unblock';
  end if;
end
$$;
reset role;

do $$
declare
  v_count bigint;
begin
  select count(*) into v_count from public.follows
  where (follower_id = current_setting('test.a')::uuid and following_id = current_setting('test.b')::uuid)
     or (follower_id = current_setting('test.b')::uuid and following_id = current_setting('test.a')::uuid);
  if v_count <> 0 then raise exception 'ASSERT: follows must NOT be restored on unblock'; end if;

  select count(*) into v_count from public.follow_requests
  where (requester_id = current_setting('test.a')::uuid and recipient_id = current_setting('test.b')::uuid)
     or (requester_id = current_setting('test.b')::uuid and recipient_id = current_setting('test.a')::uuid);
  if v_count <> 0 then raise exception 'ASSERT: follow requests must NOT be restored on unblock'; end if;
end
$$;

-- =====================================================================
-- 6) توافق العمود القديم blocked_id مع blocked_user_id = NULL
-- =====================================================================
insert into public.user_blocks (blocker_id, blocked_id, blocked_user_id)
values (current_setting('test.c')::uuid, current_setting('test.a')::uuid, null);

set local role authenticated;
select set_config('request.jwt.claim.sub', current_setting('test.c'), true);
do $$
begin
  if public.aani_get_block_state(current_setting('test.a')::uuid) <> 'blocked' then
    raise exception 'ASSERT: legacy blocked_id row must count as a block';
  end if;
  perform public.aani_unblock_user(current_setting('test.a')::uuid);
end
$$;
reset role;

do $$
declare
  v_count bigint;
begin
  select count(*) into v_count from public.user_blocks
  where blocker_id = current_setting('test.c')::uuid
    and (blocked_id = current_setting('test.a')::uuid or blocked_user_id = current_setting('test.a')::uuid);
  if v_count <> 0 then raise exception 'ASSERT: legacy row must be deleted by unblock'; end if;
end
$$;

-- =====================================================================
-- 7) self / duplicate / isolation sanity
-- =====================================================================
select set_config('request.jwt.claim.sub', current_setting('test.a'), true);
set local role authenticated;
do $$
declare
  v_code text;
begin
  if public.aani_get_block_state(current_setting('test.a')::uuid) <> 'none' then
    raise exception 'ASSERT: self state must be none';
  end if;
  begin
    perform public.aani_unblock_user(null);
    raise exception 'ASSERT: null unblock must fail';
  exception when others then
    get stacked diagnostics v_code = returned_sqlstate;
    if v_code <> '22023' then raise exception 'ASSERT: null unblock expected 22023, got %', v_code; end if;
  end;
end
$$;

reset role;
\echo 'blocking system SQL/RLS: all assertions passed'
rollback;
