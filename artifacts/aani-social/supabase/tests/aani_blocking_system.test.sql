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

-- سجل قديم قبل الحظر: تفاعلات الرسالة، طلب المحادثة، وعضوية القناة.
insert into public.message_reactions (message_id, user_id, emoji) values
  ('30000000-0000-4000-8000-00000000000a', current_setting('test.a')::uuid, '❤️'),
  ('30000000-0000-4000-8000-00000000000a', current_setting('test.b')::uuid, '😂');

insert into public.message_conversation_requests (
  participant_one_id, participant_two_id, requester_id, recipient_id, status
) values (
  least(current_setting('test.a')::uuid, current_setting('test.b')::uuid),
  greatest(current_setting('test.a')::uuid, current_setting('test.b')::uuid),
  current_setting('test.a')::uuid,
  current_setting('test.b')::uuid,
  'pending'
);

insert into public.aani_message_conversation_members (user_a, user_b) values (
  least(current_setting('test.a')::uuid, current_setting('test.b')::uuid),
  greatest(current_setting('test.a')::uuid, current_setting('test.b')::uuid)
);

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
-- 2b) تفاعلات الرسائل وطلبات المحادثة وعضوية القناة بين المحظورين
-- =====================================================================
-- الحاظر A: لا يرى تفاعل B القديم، ويرى تفاعله هو.
select set_config('request.jwt.claim.sub', current_setting('test.a'), true);
do $$
declare
  v_count bigint;
  v_code text;
begin
  select count(*) into v_count from public.message_reactions
  where message_id = '30000000-0000-4000-8000-00000000000a'::uuid;
  if v_count <> 1 then
    raise exception 'ASSERT: blocker A must see only own old message reaction (rows=%)', v_count;
  end if;
  select count(*) into v_count from public.message_reactions
  where message_id = '30000000-0000-4000-8000-00000000000a'::uuid
    and user_id = current_setting('test.b')::uuid;
  if v_count <> 0 then
    raise exception 'ASSERT: blocker A must not see blocked B old reaction (rows=%)', v_count;
  end if;

  -- لا تفاعل جديد من A على الرسالة القديمة أثناء الحظر.
  begin
    insert into public.message_reactions (message_id, user_id, emoji)
    values ('30000000-0000-4000-8000-00000000000a'::uuid, current_setting('test.a')::uuid, '👍');
    raise exception 'ASSERT: blocked reaction by blocker A must fail';
  exception when others then
    get stacked diagnostics v_code = returned_sqlstate;
    if v_code = 'P0001' and sqlerrm like 'ASSERT:%' then raise; end if;
    if v_code <> '42501' then
      raise exception 'ASSERT: reaction insert expected 42501, got %', v_code;
    end if;
  end;

  -- الطلبات القديمة مخفية عن الحاظر.
  select count(*) into v_count from public.message_conversation_requests
  where participant_one_id = least(current_setting('test.a')::uuid, current_setting('test.b')::uuid)
    and participant_two_id = greatest(current_setting('test.a')::uuid, current_setting('test.b')::uuid);
  if v_count <> 0 then
    raise exception 'ASSERT: blocker A must not see old message request while blocked';
  end if;

  -- العضوية القديمة تبقى مقروءة لطرفيها (سجل المحادثة محفوظ).
  select count(*) into v_count from public.aani_message_conversation_members
  where user_a = least(current_setting('test.a')::uuid, current_setting('test.b')::uuid)
    and user_b = greatest(current_setting('test.a')::uuid, current_setting('test.b')::uuid);
  if v_count <> 1 then
    raise exception 'ASSERT: old conversation membership must remain readable for A';
  end if;
end
$$;

-- المحظور B: يرى تفاعله هو، ولا يرى تفاعل A؛ الحذف المشروع يعمل، والتعديل/الإضافة ممنوعان.
select set_config('request.jwt.claim.sub', current_setting('test.b'), true);
do $$
declare
  v_count bigint;
  v_rows bigint;
  v_code text;
begin
  select count(*) into v_count from public.message_reactions
  where message_id = '30000000-0000-4000-8000-00000000000a'::uuid;
  if v_count <> 1 then
    raise exception 'ASSERT: blocked B must see only own message reaction (rows=%)', v_count;
  end if;
  select count(*) into v_count from public.message_reactions
  where message_id = '30000000-0000-4000-8000-00000000000a'::uuid
    and user_id = current_setting('test.a')::uuid;
  if v_count <> 0 then
    raise exception 'ASSERT: blocked B must not see A old reaction (rows=%)', v_count;
  end if;

  update public.message_reactions
     set emoji = '😮'
   where message_id = '30000000-0000-4000-8000-00000000000a'::uuid
     and user_id = current_setting('test.b')::uuid;
  get diagnostics v_rows = row_count;
  if v_rows <> 0 then
    raise exception 'ASSERT: blocked update of own reaction must change 0 rows (rows=%)', v_rows;
  end if;

  delete from public.message_reactions
   where message_id = '30000000-0000-4000-8000-00000000000a'::uuid
     and user_id = current_setting('test.b')::uuid;
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then
    raise exception 'ASSERT: legitimate delete of own reaction must remove 1 row (rows=%)', v_rows;
  end if;

  select count(*) into v_count from public.message_reactions
  where message_id = '30000000-0000-4000-8000-00000000000a'::uuid;
  if v_count <> 0 then
    raise exception 'ASSERT: blocked B must still not see A reaction after own delete';
  end if;

  begin
    insert into public.message_reactions (message_id, user_id, emoji)
    values ('30000000-0000-4000-8000-00000000000a'::uuid, current_setting('test.b')::uuid, '😂');
    raise exception 'ASSERT: blocked reaction by blocked B must fail';
  exception when others then
    get stacked diagnostics v_code = returned_sqlstate;
    if v_code = 'P0001' and sqlerrm like 'ASSERT:%' then raise; end if;
    if v_code <> '42501' then
      raise exception 'ASSERT: blocked reaction insert expected 42501, got %', v_code;
    end if;
  end;

  select count(*) into v_count from public.message_conversation_requests
  where participant_one_id = least(current_setting('test.a')::uuid, current_setting('test.b')::uuid)
    and participant_two_id = greatest(current_setting('test.a')::uuid, current_setting('test.b')::uuid);
  if v_count <> 0 then
    raise exception 'ASSERT: blocked B must not see old message request while blocked';
  end if;

  select count(*) into v_count from public.aani_message_conversation_members
  where user_a = least(current_setting('test.a')::uuid, current_setting('test.b')::uuid)
    and user_b = greatest(current_setting('test.a')::uuid, current_setting('test.b')::uuid);
  if v_count <> 1 then
    raise exception 'ASSERT: old conversation membership must remain readable for B';
  end if;
end
$$;

-- الكتابات المباشرة عبر REST/المالك: الطلبات والعضوية تُرفض بين المحظورين
-- (المشغّل يعمل لكل الكاتبين وليس للمستخدم وحده).
reset role;
do $$
declare
  v_code text;
  v_count bigint;
begin
  -- تفاعل A القديم ما زال محفوظاً (لم يمسّه حذف B).
  select count(*) into v_count from public.message_reactions
  where message_id = '30000000-0000-4000-8000-00000000000a'::uuid
    and user_id = current_setting('test.a')::uuid;
  if v_count <> 1 then
    raise exception 'ASSERT: A old reaction must be preserved';
  end if;

  -- إنشاء طلب محادثة بين محظورين مرفوض.
  begin
    insert into public.message_conversation_requests (
      participant_one_id, participant_two_id, requester_id, recipient_id, status
    ) values (
      least(current_setting('test.a')::uuid, current_setting('test.b')::uuid),
      greatest(current_setting('test.a')::uuid, current_setting('test.b')::uuid),
      current_setting('test.a')::uuid, current_setting('test.b')::uuid, 'pending'
    ) on conflict do nothing;
    raise exception 'ASSERT: blocked message request insert must fail';
  exception when others then
    get stacked diagnostics v_code = returned_sqlstate;
    if v_code = 'P0001' and sqlerrm like 'ASSERT:%' then raise; end if;
    if v_code <> '42501' then
      raise exception 'ASSERT: request insert expected 42501, got %', v_code;
    end if;
  end;

  -- قبول/تعديل الطلب القديم بين محظورين مرفوض.
  begin
    update public.message_conversation_requests
       set status = 'accepted', updated_at = now()
     where participant_one_id = least(current_setting('test.a')::uuid, current_setting('test.b')::uuid)
       and participant_two_id = greatest(current_setting('test.a')::uuid, current_setting('test.b')::uuid);
    raise exception 'ASSERT: blocked message request update must fail';
  exception when others then
    get stacked diagnostics v_code = returned_sqlstate;
    if v_code = 'P0001' and sqlerrm like 'ASSERT:%' then raise; end if;
    if v_code <> '42501' then
      raise exception 'ASSERT: request update expected 42501, got %', v_code;
    end if;
  end;

  select count(*) into v_count from public.message_conversation_requests
  where participant_one_id = least(current_setting('test.a')::uuid, current_setting('test.b')::uuid)
    and participant_two_id = greatest(current_setting('test.a')::uuid, current_setting('test.b')::uuid)
    and status = 'pending';
  if v_count <> 1 then
    raise exception 'ASSERT: old pending message request must remain unchanged';
  end if;

  -- عضوية جديدة بين محظورين مرفوضة، وتحديث العضوية القديمة مرفوض.
  begin
    insert into public.aani_message_conversation_members (user_a, user_b) values (
      least(current_setting('test.a')::uuid, current_setting('test.b')::uuid),
      greatest(current_setting('test.a')::uuid, current_setting('test.b')::uuid)
    ) on conflict do nothing;
    raise exception 'ASSERT: blocked conversation membership insert must fail';
  exception when others then
    get stacked diagnostics v_code = returned_sqlstate;
    if v_code = 'P0001' and sqlerrm like 'ASSERT:%' then raise; end if;
    if v_code <> '42501' then
      raise exception 'ASSERT: membership insert expected 42501, got %', v_code;
    end if;
  end;

  begin
    update public.aani_message_conversation_members
       set created_at = now()
     where user_a = least(current_setting('test.a')::uuid, current_setting('test.b')::uuid)
       and user_b = greatest(current_setting('test.a')::uuid, current_setting('test.b')::uuid);
    raise exception 'ASSERT: blocked conversation membership update must fail';
  exception when others then
    get stacked diagnostics v_code = returned_sqlstate;
    if v_code = 'P0001' and sqlerrm like 'ASSERT:%' then raise; end if;
    if v_code <> '42501' then
      raise exception 'ASSERT: membership update expected 42501, got %', v_code;
    end if;
  end;

  -- عضوية بين غير محظورين (A وC) مسموحة.
  insert into public.aani_message_conversation_members (user_a, user_b) values (
    least(current_setting('test.a')::uuid, current_setting('test.c')::uuid),
    greatest(current_setting('test.a')::uuid, current_setting('test.c')::uuid)
  );
  select count(*) into v_count from public.aani_message_conversation_members
  where user_a = least(current_setting('test.a')::uuid, current_setting('test.c')::uuid)
    and user_b = greatest(current_setting('test.a')::uuid, current_setting('test.c')::uuid);
  if v_count <> 1 then
    raise exception 'ASSERT: unblocked conversation membership must insert';
  end if;
  delete from public.aani_message_conversation_members
  where user_a = least(current_setting('test.a')::uuid, current_setting('test.c')::uuid)
    and user_b = greatest(current_setting('test.a')::uuid, current_setting('test.c')::uuid);
end
$$;

-- =====================================================================
-- 2c) صندوق المكالمات (aani-call-user-<id>): القراءة لصاحبه فقط، والإرسال
--     بهوية المرسل واتجاهه وبلا حظر في الاتجاهين (A وB محظوران، C حر).
-- =====================================================================
reset role;
do $$
declare
  v_topic_a text := 'aani-call-user-' || current_setting('test.a');
  v_topic_b text := 'aani-call-user-' || current_setting('test.b');
begin
  -- إشارتان قديمتان كُتبتا قبل الحظر (تحملان SDP).
  insert into realtime.messages (topic, extension, payload, event, private) values
    (v_topic_b, 'broadcast',
     jsonb_build_object('type', 'offer', 'from', current_setting('test.a'), 'to', current_setting('test.b'),
                        'description', jsonb_build_object('type', 'offer', 'sdp', 'sdp-old-A')),
     'signal', true),
    (v_topic_a, 'broadcast',
     jsonb_build_object('type', 'ice-candidate', 'from', current_setting('test.b'), 'to', current_setting('test.a'),
                        'candidate', jsonb_build_object('candidate', 'old-ice-B')),
     'signal', true);
end
$$;

set local role authenticated;

-- A يقرأ صندوقه هو فقط حتى وهو محظور مع B.
select set_config('request.jwt.claim.sub', current_setting('test.a'), true);
do $$
declare
  v_count bigint;
  v_code text;
  v_topic_a text := 'aani-call-user-' || current_setting('test.a');
  v_topic_b text := 'aani-call-user-' || current_setting('test.b');
  v_conversation_topic text := 'aani-conversation:'
    || least(current_setting('test.a')::uuid, current_setting('test.b')::uuid)::text
    || ':' || greatest(current_setting('test.a')::uuid, current_setting('test.b')::uuid)::text;
begin
  perform set_config('realtime.topic', v_topic_a, true);
  select count(*) into v_count from realtime.messages where topic = v_topic_a;
  if v_count <> 1 then
    raise exception 'ASSERT: owner A must read own call inbox (rows=%)', v_count;
  end if;

  -- A المحظور لا يقرأ صندوق B (لا SDP ولا ICE).
  select count(*) into v_count from realtime.messages where topic = v_topic_b;
  if v_count <> 0 then
    raise exception 'ASSERT: blocked A must not read B call inbox (rows=%)', v_count;
  end if;

  -- A المحظور لا يرسل إشارة إلى B عبر RPC.
  begin
    perform public.aani_send_call_signal(current_setting('test.b')::uuid, jsonb_build_object('type', 'hangup'));
    raise exception 'ASSERT: blocked A call signal RPC must fail';
  exception when others then
    get stacked diagnostics v_code = returned_sqlstate;
    if v_code = 'P0001' and sqlerrm like 'ASSERT:%' then raise; end if;
    if v_code <> '42501' then raise exception 'ASSERT: blocked A call RPC expected 42501, got % (%)', v_code, sqlerrm; end if;
  end;

  -- والنشر المباشر في صندوق B مرفوض أيضاً.
  perform set_config('realtime.topic', v_topic_b, true);
  begin
    insert into realtime.messages (topic, extension, payload, event, private)
    values (v_topic_b, 'broadcast',
            jsonb_build_object('type', 'hangup', 'from', current_setting('test.a'), 'to', current_setting('test.b')),
            'signal', true);
    raise exception 'ASSERT: blocked A call signal publish must fail';
  exception when others then
    get stacked diagnostics v_code = returned_sqlstate;
    if v_code = 'P0001' and sqlerrm like 'ASSERT:%' then raise; end if;
    if v_code <> '42501' then raise exception 'ASSERT: blocked A call publish expected 42501, got %', v_code; end if;
  end;

  -- قناة المحادثة: لا نشر من A أثناء الحظر.
  perform set_config('realtime.topic', v_conversation_topic, true);
  begin
    insert into realtime.messages (topic, extension)
    values (v_conversation_topic, 'broadcast');
    raise exception 'ASSERT: blocked conversation broadcast publish must fail';
  exception when others then
    get stacked diagnostics v_code = returned_sqlstate;
    if v_code = 'P0001' and sqlerrm like 'ASSERT:%' then raise; end if;
    if v_code <> '42501' then
      raise exception 'ASSERT: conversation broadcast expected 42501, got % (%)', v_code, sqlerrm;
    end if;
  end;
end
$$;

-- B: يقرأ صندوقه كاملاً ولا يرسل إلى A المحظور.
select set_config('request.jwt.claim.sub', current_setting('test.b'), true);
do $$
declare
  v_count bigint;
  v_code text;
begin
  select count(*) into v_count from realtime.messages
  where topic = 'aani-call-user-' || current_setting('test.b')::text;
  if v_count <> 1 then
    raise exception 'ASSERT: B must read own call inbox (rows=%)', v_count;
  end if;

  begin
    perform public.aani_send_call_signal(current_setting('test.a')::uuid, jsonb_build_object('type', 'answer'));
    raise exception 'ASSERT: blocked B call signal RPC to A must fail';
  exception when others then
    get stacked diagnostics v_code = returned_sqlstate;
    if v_code = 'P0001' and sqlerrm like 'ASSERT:%' then raise; end if;
    if v_code <> '42501' then raise exception 'ASSERT: blocked B call RPC expected 42501, got %', v_code; end if;
  end;
end
$$;

-- C (لا حظر معه): يرسل إلى B عبر RPC لكنه لا يقرأ صندوق B ولا صندوق A.
select set_config('request.jwt.claim.sub', current_setting('test.c'), true);
do $$
declare
  v_count bigint;
  v_code text;
  v_topic_a text := 'aani-call-user-' || current_setting('test.a');
  v_topic_b text := 'aani-call-user-' || current_setting('test.b');
begin
  perform set_config('realtime.topic', v_topic_b, true);
  select count(*) into v_count from realtime.messages where topic = v_topic_b;
  if v_count <> 0 then
    raise exception 'ASSERT: C must not read B call inbox (rows=%)', v_count;
  end if;

  perform public.aani_send_call_signal(
    current_setting('test.b')::uuid,
    jsonb_build_object('type', 'offer', 'callId', 'call-c-to-b', 'mode', 'audio',
                       'description', jsonb_build_object('type', 'offer', 'sdp', 'sdp-C'))
  );
  -- ما أرسله C إلى B لا يعود إليه: القراءة لصاحب الصندوق وحده.
  select count(*) into v_count from realtime.messages where topic = v_topic_b;
  if v_count <> 0 then
    raise exception 'ASSERT: sender C must not read B call inbox (rows=%)', v_count;
  end if;

  -- C لا يقرأ صندوق A أيضاً رغم عدم وجود حظر بينهما.
  perform set_config('realtime.topic', v_topic_a, true);
  select count(*) into v_count from realtime.messages where topic = v_topic_a;
  if v_count <> 0 then
    raise exception 'ASSERT: C must not read A call inbox (rows=%)', v_count;
  end if;

  -- انتحال هوية A (المحظور) في النشر المباشر مرفوض.
  perform set_config('realtime.topic', v_topic_b, true);
  begin
    insert into realtime.messages (topic, extension, payload, event, private)
    values (v_topic_b, 'broadcast',
            jsonb_build_object('type', 'offer', 'from', current_setting('test.a'), 'to', current_setting('test.b')),
            'signal', true);
    raise exception 'ASSERT: spoofed call signal sender must fail';
  exception when others then
    get stacked diagnostics v_code = returned_sqlstate;
    if v_code = 'P0001' and sqlerrm like 'ASSERT:%' then raise; end if;
    if v_code <> '42501' then raise exception 'ASSERT: spoofed call signal expected 42501, got %', v_code; end if;
  end;

  -- C (غير محظور) ينشر باسمه إلى B مسموح، والوجهة يجب أن تطابق صاحب الصندوق.
  insert into realtime.messages (topic, extension, payload, event, private)
  values (v_topic_b, 'broadcast',
          jsonb_build_object('type', 'ice-candidate', 'from', current_setting('test.c'), 'to', current_setting('test.b')),
          'signal', true);
  begin
    insert into realtime.messages (topic, extension, payload, event, private)
    values (v_topic_b, 'broadcast',
            jsonb_build_object('type', 'ice-candidate', 'from', current_setting('test.c'), 'to', current_setting('test.a')),
            'signal', true);
    raise exception 'ASSERT: call signal to another inbox must fail';
  exception when others then
    get stacked diagnostics v_code = returned_sqlstate;
    if v_code = 'P0001' and sqlerrm like 'ASSERT:%' then raise; end if;
    if v_code <> '42501' then raise exception 'ASSERT: wrong inbox target expected 42501, got %', v_code; end if;
  end;

  -- مرسل/مستلم غير صالح في RPC.
  begin
    perform public.aani_send_call_signal(null, '{}'::jsonb);
    raise exception 'ASSERT: null call recipient must fail';
  exception when others then
    get stacked diagnostics v_code = returned_sqlstate;
    if v_code = 'P0001' and sqlerrm like 'ASSERT:%' then raise; end if;
    if v_code <> '22023' then raise exception 'ASSERT: null recipient expected 22023, got %', v_code; end if;
  end;
  begin
    perform public.aani_send_call_signal(current_setting('test.c')::uuid, '{}'::jsonb);
    raise exception 'ASSERT: self call recipient must fail';
  exception when others then
    get stacked diagnostics v_code = returned_sqlstate;
    if v_code = 'P0001' and sqlerrm like 'ASSERT:%' then raise; end if;
    if v_code <> '22023' then raise exception 'ASSERT: self recipient expected 22023, got %', v_code; end if;
  end;
end
$$;

-- B يرى إشارتي C (RPC + النشر المباشر) وإشارة A القديمة ولا يرى غيرها.
select set_config('request.jwt.claim.sub', current_setting('test.b'), true);
do $$
declare
  v_count bigint;
  v_sdp text;
begin
  select count(*) into v_count from realtime.messages
  where topic = 'aani-call-user-' || current_setting('test.b')::text;
  if v_count <> 3 then
    raise exception 'ASSERT: B must read all own inbox signals (rows=%)', v_count;
  end if;
  select payload -> 'description' ->> 'sdp' into v_sdp from realtime.messages
  where topic = 'aani-call-user-' || current_setting('test.b')::text
    and payload ->> 'from' = current_setting('test.c')
    and payload ->> 'type' = 'offer';
  if v_sdp is distinct from 'sdp-C' then
    raise exception 'ASSERT: B must receive the C signal payload (sdp=%)', coalesce(v_sdp, 'null');
  end if;
end
$$;

select set_config('request.jwt.claim.sub', current_setting('test.a'), true);

-- =====================================================================
-- 3) استثناء الملف الشخصي: A (الحاظر) يقرأ B ويعرض قائمة إلغاء الحظر
-- =====================================================================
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

  -- تفاعل A القديم يعود مرئياً، والتفاعل الجديد مسموح، والطلب والعضوية القديمان يظهران.
  select count(*) into v_count from public.message_reactions
  where message_id = '30000000-0000-4000-8000-00000000000a'::uuid
    and user_id = current_setting('test.a')::uuid;
  if v_count <> 1 then
    raise exception 'ASSERT: old reaction must be visible after unblock (rows=%)', v_count;
  end if;
  insert into public.message_reactions (message_id, user_id, emoji)
  values ('30000000-0000-4000-8000-00000000000a'::uuid, current_setting('test.b')::uuid, '😂');
  select count(*) into v_count from public.message_reactions
  where message_id = '30000000-0000-4000-8000-00000000000a'::uuid
    and user_id = current_setting('test.b')::uuid;
  if v_count <> 1 then
    raise exception 'ASSERT: new reaction must insert after unblock';
  end if;
  select count(*) into v_count from public.message_conversation_requests
  where participant_one_id = least(current_setting('test.a')::uuid, current_setting('test.b')::uuid)
    and participant_two_id = greatest(current_setting('test.a')::uuid, current_setting('test.b')::uuid);
  if v_count <> 1 then
    raise exception 'ASSERT: old message request must be visible after unblock';
  end if;
  select count(*) into v_count from public.aani_message_conversation_members
  where user_a = least(current_setting('test.a')::uuid, current_setting('test.b')::uuid)
    and user_b = greatest(current_setting('test.a')::uuid, current_setting('test.b')::uuid);
  if v_count <> 1 then
    raise exception 'ASSERT: old conversation membership must remain after unblock';
  end if;
end
$$;

-- المكالمات بعد رفع الحظر: A يرسل إلى B من جديد، والقراءة تبقى لصاحب الصندوق.
select set_config('request.jwt.claim.sub', current_setting('test.a'), true);
do $$
declare
  v_count bigint;
  v_topic_b text := 'aani-call-user-' || current_setting('test.b');
begin
  select count(*) into v_count from realtime.messages where topic = v_topic_b;
  if v_count <> 0 then
    raise exception 'ASSERT: A must not read B call inbox after unblock (rows=%)', v_count;
  end if;
  perform public.aani_send_call_signal(
    current_setting('test.b')::uuid,
    jsonb_build_object('type', 'hangup', 'callId', 'call-a-after-unblock')
  );
  select count(*) into v_count from realtime.messages where topic = v_topic_b;
  if v_count <> 0 then
    raise exception 'ASSERT: A must still not read B call inbox after sending (rows=%)', v_count;
  end if;
end
$$;
select set_config('request.jwt.claim.sub', current_setting('test.b'), true);
do $$
declare v_count bigint;
begin
  select count(*) into v_count from realtime.messages
  where topic = 'aani-call-user-' || current_setting('test.b')::text;
  if v_count <> 4 then
    raise exception 'ASSERT: B must receive the A signal after unblock (rows=%)', v_count;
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
