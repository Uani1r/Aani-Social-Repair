-- اختبارات سلوكية لترحيل نظام محادثات الدعم (20280211000000).
-- يشغَّل على قاعدة معزولة بعد harness/aani_support_chat_schema.sql ثم الترحيل.
begin;

insert into auth.users (id, email) values
  ('a1000000-0000-4000-8000-0000000000a1', 'support_user_a@test.local'),
  ('b2000000-0000-4000-8000-0000000000b2', 'support_admin_b@test.local');
insert into public.profiles (id, username, full_name, avatar_url) values
  ('a1000000-0000-4000-8000-0000000000a1', 'support_user_a', 'مستخدم أ', null),
  ('b2000000-0000-4000-8000-0000000000b2', 'support_admin_b', 'إداري ب', null);

-- 1) الجداول مغلقة: RLS مفعّل ولا صلاحيات مباشرة لـanon/authenticated.
do $$
declare
  v_table text;
  v_acl text;
begin
  foreach v_table in array array[
    'support_guest_identities','support_threads','support_messages',
    'support_attachments','support_attachment_deletion_outbox','support_settings'
  ] loop
    if (select relrowsecurity from pg_class where oid = ('public.' || v_table)::regclass) is not true then
      raise exception 'ASSERT: RLS must be enabled on public.%', v_table;
    end if;
    for v_acl in select coalesce(array_to_string(relacl, ','), '') from pg_class where oid = ('public.' || v_table)::regclass loop
      if v_acl ~ '(^|,)(anon|authenticated)=' then
        raise exception 'ASSERT: public.% must not grant direct access to anon/authenticated (%)', v_table, v_acl;
      end if;
    end loop;
  end loop;
end $$;

-- 2) هوية زائر + محادثة + ترحيب واحد فقط (idempotent) + لا رد آلي.
do $$
declare
  v_identity uuid;
  v_thread jsonb;
  v_thread_id uuid;
  v_welcome_count integer;
  v_messages integer;
  v_first_id uuid;
begin
  insert into public.support_guest_identities (token_hash, platform)
  values (repeat('1', 64), 'web')
  returning id into v_identity;

  v_thread := public.aani_support_ensure_thread(null, v_identity, 'web');
  v_thread_id := (v_thread->>'id')::uuid;
  if v_thread_id is null then
    raise exception 'ASSERT: guest thread must be created';
  end if;
  if (v_thread->>'status') is distinct from 'open' then
    raise exception 'ASSERT: new thread must be open, got %', v_thread->>'status';
  end if;
  if not (v_thread->>'channelTopic') like ('support:' || v_thread_id::text || ':%') then
    raise exception 'ASSERT: channel topic must be private thread topic';
  end if;
  if (v_thread->>'expiresAt')::timestamptz <= now() + interval '6 days 23 hours' then
    raise exception 'ASSERT: expires_at must be ~7 days ahead, got %', v_thread->>'expiresAt';
  end if;

  -- إعادة الجلب لا تنشئ محادثة ثانية ولا ترحيباً ثانياً.
  v_thread := public.aani_support_ensure_thread(null, v_identity, 'web');
  if (v_thread->>'id')::uuid <> v_thread_id then
    raise exception 'ASSERT: reopening guest support must reuse the active thread';
  end if;
  select count(*) into v_welcome_count from public.support_messages
  where thread_id = v_thread_id and idempotency_key = 'welcome' and sender_type = 'system';
  if v_welcome_count <> 1 then
    raise exception 'ASSERT: exactly one welcome message required, got %', v_welcome_count;
  end if;
  if position('أهلاً بك في آني' in (select body from public.support_messages where thread_id = v_thread_id and idempotency_key = 'welcome')) = 0 then
    raise exception 'ASSERT: welcome title is missing';
  end if;
  if position('شكراً لتواصلك معنا' in (select body from public.support_messages where thread_id = v_thread_id and idempotency_key = 'welcome')) = 0 then
    raise exception 'ASSERT: welcome body is missing';
  end if;

  -- إرسال رسالة مستخدم: idempotent ولا رد آلي.
  v_first_id := (public.aani_support_post_user_message(v_thread_id, 'مرحباً، أحتاج مساعدة', 'client-key-1', null)->>'id')::uuid;
  if v_first_id is null then
    raise exception 'ASSERT: user message must be inserted';
  end if;
  if (public.aani_support_post_user_message(v_thread_id, 'مرحباً، أحتاج مساعدة', 'client-key-1', null)->>'duplicate')::boolean is not true then
    raise exception 'ASSERT: duplicate idempotency key must return duplicate';
  end if;
  select count(*) into v_messages from public.support_messages
  where thread_id = v_thread_id and sender_type = 'user';
  if v_messages <> 1 then
    raise exception 'ASSERT: duplicate send must not duplicate row (rows=%)', v_messages;
  end if;
  select count(*) into v_messages from public.support_messages
  where thread_id = v_thread_id and sender_type = 'support';
  if v_messages <> 0 then
    raise exception 'ASSERT: no automatic support reply allowed (rows=%)', v_messages;
  end if;
  if (select status from public.support_threads where id = v_thread_id) is distinct from 'pending' then
    raise exception 'ASSERT: user message must move thread to pending';
  end if;

  -- البث Realtime خاص بقناة المحادثة (وبقناة الإدارة) ولا يحمل هوية موظف.
  if not exists (
    select 1 from realtime.messages
    where topic = 'support:' || v_thread_id::text || ':' ||
        (select channel_secret from public.support_threads where id = v_thread_id)
      and event = 'support-message'
      and private is true
      and payload ->> 'messageId' is not null
  ) then
    raise exception 'ASSERT: user message must broadcast on the private thread channel';
  end if;
  if not exists (
    select 1 from realtime.messages
    where topic = 'support:admin' and event = 'support-thread-updated' and private is true
  ) then
    raise exception 'ASSERT: admin channel must receive a thread update broadcast';
  end if;
end $$;

-- 3) دمج محادثة الزائر بالحساب: ذرّي، idempotent، بلا تكرار، والمرفقات محفوظة.
do $$
declare
  v_guest_identity uuid;
  v_guest_thread uuid;
  v_user_thread jsonb;
  v_target uuid;
  v_source public.support_threads%rowtype;
  v_attachment public.support_attachments%rowtype;
  v_dup_message uuid;
  v_guest_secret_topic text;
  v_count integer;
begin
  insert into public.support_guest_identities (token_hash, platform)
  values (repeat('2', 64), 'android')
  returning id into v_guest_identity;

  v_guest_thread := (public.aani_support_ensure_thread(null, v_guest_identity, 'android')->>'id')::uuid;

  -- مرفق على رسالة زائر بمفتاح idempotency سيتعارض مع رسالة الحساب.
  insert into public.support_attachments (thread_id, storage_path, file_name, mime_type, file_size)
  values (v_guest_thread, v_guest_thread::text || '/guest/img.png', 'img.png', 'image/png', 1234)
  returning * into v_attachment;
  perform public.aani_support_post_user_message(v_guest_thread, 'رسالة الزائر مع صورة', 'shared-key', v_attachment.id);
  perform public.aani_support_post_user_message(v_guest_thread, 'رسالة زائر فريدة', 'guest-only-key', null);

  -- حساب له محادثة قائمة برسالة بالمفتاح نفسه.
  v_user_thread := public.aani_support_ensure_thread('a1000000-0000-4000-8000-0000000000a1', null, 'account');
  v_target := (v_user_thread->>'id')::uuid;
  perform public.aani_support_post_user_message(v_target, 'رسالة الحساب الأصلية', 'shared-key', null);
  select id into v_dup_message from public.support_messages
  where thread_id = v_target and idempotency_key = 'shared-key';

  select * into v_source from public.support_threads where id = v_guest_thread;
  v_guest_secret_topic := 'support:' || v_source.id::text || ':' || v_source.channel_secret;

  v_user_thread := public.aani_support_link_guest(repeat('2', 64), 'a1000000-0000-4000-8000-0000000000a1');
  if (v_user_thread->>'id')::uuid <> v_target then
    raise exception 'ASSERT: existing account thread must remain the primary thread';
  end if;
  if (v_user_thread->>'linked')::boolean is not true then
    raise exception 'ASSERT: link result must be marked linked';
  end if;

  -- لا تكرار: welcome واحد فقط، ورسالة shared-key واحدة (رسالة الحساب).
  select count(*) into v_count from public.support_messages where thread_id = v_target and idempotency_key = 'welcome';
  if v_count <> 1 then
    raise exception 'ASSERT: welcome must not be duplicated after merge (count=%)', v_count;
  end if;
  select count(*) into v_count from public.support_messages where thread_id = v_target and idempotency_key = 'shared-key';
  if v_count <> 1 then
    raise exception 'ASSERT: deduplicated message must appear once (count=%)', v_count;
  end if;
  select count(*) into v_count from public.support_messages where thread_id = v_target and idempotency_key = 'guest-only-key';
  if v_count <> 1 then
    raise exception 'ASSERT: unique guest message must be moved to account thread';
  end if;
  select count(*) into v_count from public.support_messages where thread_id = v_guest_thread;
  if v_count <> 0 then
    raise exception 'ASSERT: source thread must have no remaining messages after verified merge (left=%)', v_count;
  end if;

  -- المرفق انتقل إلى المحادثة الأساسية وربط برسالة الحساب المطابقة.
  select * into v_attachment from public.support_attachments where id = v_attachment.id;
  if v_attachment.thread_id <> v_target or v_attachment.message_id is distinct from v_dup_message then
    raise exception 'ASSERT: attachment must move to account thread and matching message';
  end if;

  -- المحادثة القديمة تشير إلى الأساسية، والهوية أبطلت وأُسندت للحساب.
  if (select merged_into from public.support_threads where id = v_guest_thread) is distinct from v_target then
    raise exception 'ASSERT: old thread must reference merged_into target';
  end if;
  if (select revoked_at is not null and linked_user_id = 'a1000000-0000-4000-8000-0000000000a1'
      from public.support_guest_identities where id = v_guest_identity) is not true then
    raise exception 'ASSERT: guest identity must be revoked and linked';
  end if;

  -- تكرار الربط idempotent: نفس المحادثة الأساسية ولا رسائل جديدة.
  select count(*) into v_count from public.support_messages where thread_id = v_target;
  perform public.aani_support_link_guest(repeat('2', 64), 'a1000000-0000-4000-8000-0000000000a1');
  if (select count(*) from public.support_messages where thread_id = v_target) <> v_count then
    raise exception 'ASSERT: repeated link must be idempotent';
  end if;

  -- قناة الحساب الخاصة: صاحب الحساب يقرأ، والزائر (auth.uid null) لا يقرأ بعد الربط.
  if public.aani_support_channel_allowed('support:' || v_target::text || ':' ||
      (select channel_secret from public.support_threads where id = v_target)) is not false then
    raise exception 'ASSERT: anonymous viewer must not read an account channel';
  end if;
  perform set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-0000000000a1', true);
  if public.aani_support_channel_allowed('support:' || v_target::text || ':' ||
      (select channel_secret from public.support_threads where id = v_target)) is not true then
    raise exception 'ASSERT: account owner must read own support channel';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  -- مستخدم آخر لا ينضم لقناة محادثة ليست له.
  perform set_config('request.jwt.claim.sub', 'b2000000-0000-4000-8000-0000000000b2', true);
  if public.aani_support_channel_allowed('support:' || v_target::text || ':' ||
      (select channel_secret from public.support_threads where id = v_target)) is not false then
    raise exception 'ASSERT: another signed-in user must not read the support channel';
  end if;
  perform set_config('request.jwt.claim.sub', '', true);
  -- قناة الزائر القديمة لم تعد مقبولة بعد ترقية المحادثة للحساب.
  if public.aani_support_channel_allowed(v_guest_secret_topic) is not false then
    raise exception 'ASSERT: old guest channel must not remain readable after link';
  end if;
end $$;

-- 4) الانتهاء بعد 7 أيام: محادثة جديدة + ترحيب جديد، والقديمة تُغلق.
do $$
declare
  v_identity uuid;
  v_first uuid;
  v_second uuid;
  v_count integer;
begin
  insert into public.support_guest_identities (token_hash, platform)
  values (repeat('3', 64), 'ios') returning id into v_identity;
  v_first := (public.aani_support_ensure_thread(null, v_identity, 'ios')->>'id')::uuid;
  update public.support_threads set expires_at = now() - interval '1 minute' where id = v_first;
  v_second := (public.aani_support_ensure_thread(null, v_identity, 'ios')->>'id')::uuid;
  if v_second = v_first then
    raise exception 'ASSERT: expired thread must be replaced by a new thread';
  end if;
  if (select status from public.support_threads where id = v_first) is distinct from 'closed' then
    raise exception 'ASSERT: expired thread must be closed';
  end if;
  select count(*) into v_count from public.support_messages
  where thread_id = v_second and idempotency_key = 'welcome';
  if v_count <> 1 then
    raise exception 'ASSERT: new thread must have its own single welcome';
  end if;
end $$;

-- 5) صلاحية الإدارة admin.support_chats.manage اختيارية وتُفرض خادمياً.
do $$
declare
  v_thread uuid;
  v_attachment uuid;
  v_attachment_view jsonb;
  v_page jsonb;
  v_details jsonb;
begin
  v_thread := (public.aani_support_ensure_thread(null, (select id from public.support_guest_identities where token_hash = repeat('1',64)), 'web')->>'id')::uuid;
  insert into public.support_attachments (thread_id, storage_path, file_name, mime_type, file_size)
  values (v_thread, v_thread::text || '/admin/secret.png', 'secret.png', 'image/png', 2048)
  returning id into v_attachment;

  -- الصلاحيات الاختيارية السابقة محفوظة مع الصلاحية الجديدة (لا فقدان عند إعادة التعريف).
  if not ('admin.problem_reports.read' = any (public._aani_admin_opt_in_permissions()))
     or not ('admin.gifts.grant' = any (public._aani_admin_opt_in_permissions()))
     or not ('profile.visitors.read' = any (public._aani_admin_opt_in_permissions()))
     or not ('admin.support_chats.manage' = any (public._aani_admin_opt_in_permissions())) then
    raise exception 'ASSERT: opt-in permissions list must preserve all existing permissions plus support';
  end if;

  -- إداري بلا منحة صريحة: الصلاحية اختيارية → مرفوض.
  perform set_config('request.jwt.claim.sub', 'b2000000-0000-4000-8000-0000000000b2', true);
  perform set_config('test.capability', 'admin', true);
  perform set_config('test.granted', '', true);
  if public.aani_admin_has_permission('admin.support_chats.manage') is not false then
    raise exception 'ASSERT: support permission must be opt-in (not granted by default)';
  end if;
  begin
    perform public.aani_admin_support_threads(null, 10, 0);
    raise exception 'ASSERT: admin without support permission must be refused';
  exception when sqlstate '42501' then
    null;
  end;
  begin
    perform public.aani_admin_support_thread(v_thread);
    raise exception 'ASSERT: admin thread details must require support permission';
  exception when sqlstate '42501' then
    null;
  end;
  begin
    perform public.aani_admin_support_reply(v_thread, 'رد ممنوع', 'denied-reply-key');
    raise exception 'ASSERT: admin reply must require support permission';
  exception when sqlstate '42501' then
    null;
  end;
  begin
    perform public.aani_admin_support_set_status(v_thread, 'closed');
    raise exception 'ASSERT: admin status change must require support permission';
  exception when sqlstate '42501' then
    null;
  end;
  begin
    perform public.aani_admin_support_attachment(v_attachment);
    raise exception 'ASSERT: admin attachment metadata must require support permission';
  exception when sqlstate '42501' then
    null;
  end;

  -- بعد المنح الصريح: يعمل، والرد يظهر كرسالة support، والحالة تتغير.
  perform set_config('test.granted', 'admin.support_chats.manage', true);
  if public.aani_admin_has_permission('admin.support_chats.manage') is not true then
    raise exception 'ASSERT: explicit grant must enable support permission';
  end if;
  if not ('admin.support_chats.manage' = any (public._aani_admin_opt_in_permissions())) then
    raise exception 'ASSERT: support permission must be in the opt-in list';
  end if;
  -- منح admin.support_chats.manage لا يمنح صلاحيات لوحة أخرى لحساب بلا capability.
  perform set_config('test.capability', 'none', true);
  if public.aani_admin_has_permission('admin.support_chats.manage') is not true then
    raise exception 'ASSERT: granted support permission must remain true without admin capability';
  end if;
  if public.aani_admin_has_permission('admin.users.manage') is not false
     or public.aani_admin_has_permission('admin.reports.review') is not false then
    raise exception 'ASSERT: support permission grant must not grant other admin permissions';
  end if;
  perform set_config('test.capability', 'admin', true);
  v_page := public.aani_admin_support_threads(null, 10, 0);
  if (v_page->>'total')::int < 1 then
    raise exception 'ASSERT: admin thread list must see active threads';
  end if;
  v_details := public.aani_admin_support_thread(v_thread);
  if v_details->'messages' is null then
    raise exception 'ASSERT: admin thread details must include messages';
  end if;
  if v_details ? 'admin_id' or v_details ? 'staff_name' then
    raise exception 'ASSERT: staff identity must not be part of thread payload';
  end if;
  v_attachment_view := public.aani_admin_support_attachment(v_attachment);
  if v_attachment_view->>'storagePath' is null or v_attachment_view->>'storagePath' <> v_thread::text || '/admin/secret.png' then
    raise exception 'ASSERT: admin attachment metadata must be returned only with permission';
  end if;
  perform public.aani_admin_support_reply(v_thread, 'رد الدعم', 'reply-key-1');
  if (select count(*) from public.support_messages where thread_id = v_thread and sender_type = 'support') <> 1 then
    raise exception 'ASSERT: admin reply must insert one support message';
  end if;
  if (select status from public.support_threads where id = v_thread) is distinct from 'open' then
    raise exception 'ASSERT: support reply must set thread open';
  end if;
  -- رد الإدارة يُبث على قناة المحادثة الخاصة ليصل إلى المستخدم فوراً، بلا هوية الموظف.
  if not exists (
    select 1 from realtime.messages
    where topic = 'support:' || v_thread::text || ':' ||
        (select channel_secret from public.support_threads where id = v_thread)
      and event = 'support-message'
      and private is true
      and payload ->> 'senderType' = 'support'
      and payload ->> 'body' = 'رد الدعم'
      and payload::text not like '%b2000000-0000-4000-8000-0000000000b2%'
      and not (payload ? 'adminId')
      and not (payload ? 'staffName')
  ) then
    raise exception 'ASSERT: admin reply must broadcast to the private user thread channel without staff identity';
  end if;
  perform public.aani_admin_support_set_status(v_thread, 'closed');
  if (select status from public.support_threads where id = v_thread) is distinct from 'closed' then
    raise exception 'ASSERT: status update must persist';
  end if;

  -- الزائر/المستخدم العادي لا يقدر على دوال الإدارة.
  perform set_config('request.jwt.claim.sub', 'a1000000-0000-4000-8000-0000000000a1', true);
  perform set_config('test.capability', 'none', true);
  perform set_config('test.granted', '', true);
  begin
    perform public.aani_admin_support_threads(null, 10, 0);
    raise exception 'ASSERT: non-admin must be refused';
  exception when sqlstate '42501' then
    null;
  end;
  perform set_config('request.jwt.claim.sub', '', true);
end $$;

-- 6) التنظيف: يحذف المحادثات المنتهية ورسائلها ومرفقاتها ويسجّل الملفات في outbox.
do $$
declare
  v_identity uuid;
  v_thread uuid;
  v_path text := 'cleanup-path/expired.pdf';
  v_cleanup jsonb;
begin
  perform set_config('test.capability', 'admin', true);
  perform set_config('test.granted', '', true);
  insert into public.support_guest_identities (token_hash, platform)
  values (repeat('4', 64), 'web') returning id into v_identity;
  v_thread := (public.aani_support_ensure_thread(null, v_identity, 'web')->>'id')::uuid;
  insert into public.support_attachments (thread_id, storage_path, file_name, mime_type, file_size)
  values (v_thread, v_path, 'expired.pdf', 'application/pdf', 2048);
  update public.support_threads set expires_at = now() - interval '1 minute' where id = v_thread;

  -- الاستعلام الخادمي يخفي المنتهية: ensure_thread ينشئ جديدة.
  v_cleanup := public.aani_support_cleanup_expired(500);
  if (v_cleanup->>'threads')::int < 1 then
    raise exception 'ASSERT: cleanup must delete expired threads';
  end if;
  if exists (select 1 from public.support_threads where id = v_thread) then
    raise exception 'ASSERT: expired thread must be deleted by cleanup';
  end if;
  if exists (select 1 from public.support_attachments where storage_path = v_path) then
    raise exception 'ASSERT: expired thread attachments must be deleted';
  end if;
  if not exists (select 1 from public.support_attachment_deletion_outbox where storage_path = v_path and processed_at is null) then
    raise exception 'ASSERT: deleted attachment path must be queued in deletion outbox';
  end if;
end $$;

-- 7) رد الدعم يعيد فتح المحادثة المغلقة فعلياً (status=open وclosed_at=NULL)
--    بلا محادثة نشطة مكررة، والرد الإداري idempotent ومقفل على صف المحادثة.
do $$
declare
  v_identity uuid;
  v_thread uuid;
  v_thread_again uuid;
  v_reply jsonb;
  v_def text;
  v_count integer;
begin
  perform set_config('request.jwt.claim.sub', 'b2000000-0000-4000-8000-0000000000b2', true);
  perform set_config('test.capability', 'admin', true);
  perform set_config('test.granted', 'admin.support_chats.manage', true);
  insert into public.support_guest_identities (token_hash, platform)
  values (repeat('5', 64), 'web') returning id into v_identity;

  v_thread := (public.aani_support_ensure_thread(null, v_identity, 'web')->>'id')::uuid;
  perform public.aani_support_post_user_message(v_thread, 'رسالة قبل الإغلاق', 'before-close', null);
  perform public.aani_admin_support_set_status(v_thread, 'closed');
  if (select status from public.support_threads where id = v_thread) is distinct from 'closed' then
    raise exception 'ASSERT: thread must be closed by admin';
  end if;
  if (select closed_at from public.support_threads where id = v_thread) is null then
    raise exception 'ASSERT: closed_at must be set when closing';
  end if;

  -- قفل صف المحادثة (FOR UPDATE) قبل فحص مفتاح idempotency في دالة الرد الإداري.
  v_def := lower(pg_get_functiondef('public.aani_admin_support_reply(uuid,text,text)'::regprocedure));
  if position('for update' in v_def) = 0 then
    raise exception 'ASSERT: admin reply must lock the thread row before checking idempotency';
  end if;
  if position('for update' in v_def) > position('idempotency_key = v_key' in v_def) then
    raise exception 'ASSERT: thread lock must precede the idempotency key check';
  end if;

  v_reply := public.aani_admin_support_reply(v_thread, 'رد يعيد فتح المحادثة', 'reopen-key');
  if (v_reply->>'duplicate')::boolean is not false then
    raise exception 'ASSERT: first admin reply must insert a message';
  end if;
  if (select status from public.support_threads where id = v_thread) is distinct from 'open' then
    raise exception 'ASSERT: support reply must set status back to open';
  end if;
  if (select closed_at from public.support_threads where id = v_thread) is not null then
    raise exception 'ASSERT: support reply must clear closed_at';
  end if;

  -- تكرار الطلب بالمفتاح نفسه لا ينشئ رسالة ثانية.
  v_reply := public.aani_admin_support_reply(v_thread, 'رد يعيد فتح المحادثة', 'reopen-key');
  if (v_reply->>'duplicate')::boolean is not true then
    raise exception 'ASSERT: repeated admin reply with same key must be duplicate';
  end if;
  select count(*) into v_count from public.support_messages
  where thread_id = v_thread and idempotency_key = 'reopen-key';
  if v_count <> 1 then
    raise exception 'ASSERT: duplicate admin reply must not insert a second message (count=%)', v_count;
  end if;

  -- صاحب المحادثة يستطيع الكتابة مجدداً ولا تُنشأ محادثة نشطة مكررة.
  perform public.aani_support_post_user_message(v_thread, 'رسالة بعد إعادة الفتح', 'after-reopen', null);
  v_thread_again := (public.aani_support_ensure_thread(null, v_identity, 'web')->>'id')::uuid;
  if v_thread_again <> v_thread then
    raise exception 'ASSERT: reopening must reuse the same active thread';
  end if;
  select count(*) into v_count from public.support_threads
  where guest_identity_id = v_identity
    and closed_at is null and merged_into is null and status <> 'closed';
  if v_count <> 1 then
    raise exception 'ASSERT: exactly one active thread per identity required (found %)', v_count;
  end if;
  perform set_config('request.jwt.claim.sub', '', true);

  -- صاحب المحادثة (الزائر) يستطيع الوصول إلى قناتها الخاصة بعد إعادة الفتح.
  if public.aani_support_channel_allowed(
    'support:' || v_thread::text || ':' ||
    (select channel_secret from public.support_threads where id = v_thread)
  ) is not true then
    raise exception 'ASSERT: owner must access the reopened thread channel';
  end if;
end $$;

-- 8) حجز Outbox حذف مرفقات Support ذرّي: عامل ثانٍ لا يحجز صفاً محجوزاً داخل
--    الإيجار، والصف يعود متاحاً بعد انتهاء الإيجار، والمعالج لا يُحجز ثانية.
do $$
declare
  v_first jsonb;
  v_second jsonb;
  v_later jsonb;
  v_id uuid;
  v_other uuid;
begin
  update public.support_attachment_deletion_outbox set processed_at = now() where processed_at is null;
  insert into public.support_attachment_deletion_outbox (storage_path)
  values ('claim/a.pdf'), ('claim/b.pdf');

  v_first := public.aani_support_claim_deletion_outbox(1, 30);
  if jsonb_array_length(v_first) <> 1 then
    raise exception 'ASSERT: first claim must lease exactly one row';
  end if;
  v_id := (v_first->0->>'id')::uuid;
  if (select claim_token is not null and claimed_at is not null from public.support_attachment_deletion_outbox where id = v_id) is not true then
    raise exception 'ASSERT: leased row must store claim token and timestamp';
  end if;

  v_second := public.aani_support_claim_deletion_outbox(5, 30);
  if jsonb_array_length(v_second) <> 1 then
    raise exception 'ASSERT: second worker must claim only the unleased row';
  end if;
  v_other := (v_second->0->>'id')::uuid;
  if v_other = v_id then
    raise exception 'ASSERT: two concurrent workers must not claim the same row';
  end if;

  -- بعد انتهاء الإيجار يعود الصف قابلاً للحجز.
  update public.support_attachment_deletion_outbox
  set claimed_at = now() - interval '60 minutes'
  where id = v_id;
  v_later := public.aani_support_claim_deletion_outbox(1, 30);
  if jsonb_array_length(v_later) <> 1 or (v_later->0->>'id')::uuid <> v_id then
    raise exception 'ASSERT: expired lease must be reclaimable';
  end if;

  -- الصف المعالج لا يُحجز مرة أخرى.
  update public.support_attachment_deletion_outbox
  set processed_at = now(), claim_token = null, claimed_at = null
  where id = v_id;
  v_first := public.aani_support_claim_deletion_outbox(5, 30);
  if jsonb_array_length(v_first) <> 0 then
    raise exception 'ASSERT: processed rows must never be claimed again';
  end if;
end $$;

rollback;
