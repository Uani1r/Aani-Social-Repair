-- =====================================================================
-- اختبار فعلي لبوابة التفويض الخادمية وسباق Push عند إخفاء الحساب
-- (الترحيل 20280213000003)
-- =====================================================================
-- يُشغَّل على قاعدة PostgreSQL مؤقتة طُبِّقت عليها كل الترحيلات ثم أُعيد تطبيق
-- ترحيلات الإخفاء والحماية. لا Supabase إنتاجي ولا بيانات حقيقية. كل المعرّفات
-- اصطناعية، والاختبار كله داخل معاملة واحدة تُتراجع في النهاية.
--
-- يغطي:
--   1) الصلاحيات: anon وauthenticated لا ينفّذان بوابة التفويض ولا دوال العامل،
--      وservice_role ينفّذها.
--   2) رفض المهمة غير الموجودة، وغير processing، ومنتهية القفل، والعامل غير
--      المالك، والتسليم غير المرتبط بالمهمة، وغير pending، والجهاز الملغى،
--      والمستلم غير المطابق.
--   3) رفض مكالمة طرفها الأول مخفي، وطرفها الثاني مخفي، وجلسة منتهية.
--   4) قبول مكالمة صحيحة بين حسابين غير مخفيين، وقبول Push عادي صالح.
--   5) عدم إنشاء تسليمات لمهمة أُلغيت، ولا لمهمة مكالمة أُخفي أحد طرفيها.
--   6) عدم إعادة حالة failed إلى pending أو sent بعد استدعاءات complete القديمة.
--   7) إخفاء حساب لا يلغي إشعارات عادية لمستخدمين آخرين، وبقاء صفوف التسليم
--      المرتبطة بمهمة أُلغيت في حالتها النهائية الصحيحة، وبقاء الإلغاء بعد
--      إلغاء الإخفاء.
-- =====================================================================

\set ON_ERROR_STOP on
set client_min_messages = warning;

begin;

-- ---------------------------------------------------------------------
-- 0) الصلاحيات
-- ---------------------------------------------------------------------
do $$
declare
  v_fn text;
  v_grantee record;
begin
  foreach v_fn in array array[
    'public.aani_authorize_push_dispatch(uuid,uuid,text)',
    'public.aani_ensure_notification_deliveries(uuid)',
    'public.aani_complete_notification_delivery(uuid,text,text,text,boolean)',
    'public.aani_complete_notification_outbox(uuid,text,text,text,text,integer)'
  ] loop
    if to_regprocedure(v_fn) is null then
      raise exception 'ASSERT: % is missing', v_fn;
    end if;
    if has_function_privilege('authenticated', v_fn, 'EXECUTE') then
      raise exception 'ASSERT: authenticated must not execute %', v_fn;
    end if;
    if has_function_privilege('anon', v_fn, 'EXECUTE') then
      raise exception 'ASSERT: anon must not execute %', v_fn;
    end if;
    if not has_function_privilege('service_role', v_fn, 'EXECUTE') then
      raise exception 'ASSERT: service_role must execute %', v_fn;
    end if;
    for v_grantee in
      select acl.grantee
      from pg_proc as proc
      cross join lateral aclexplode(coalesce(proc.proacl, acldefault('f', proc.proowner))) as acl
      where proc.oid = v_fn::regprocedure
        and acl.privilege_type = 'EXECUTE'
        and acl.grantee = 0
    loop
      raise exception 'ASSERT: PUBLIC must not execute %', v_fn;
    end loop;
  end loop;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'notification_outbox_deliveries'
      and column_name = 'dispatch_authorized_at'
  ) then
    raise exception 'ASSERT: the dispatch authorization column is missing';
  end if;
  if has_function_privilege(
       'authenticated', 'aani_internal.aani_call_push_block_reason(text,text,text,uuid)', 'EXECUTE'
     ) then
    raise exception 'ASSERT: authenticated must not execute the internal call push helper';
  end if;
end $$;

set role authenticated;
do $$
declare
  v_denied boolean := false;
begin
  begin
    perform public.aani_authorize_push_dispatch(
      gen_random_uuid(), gen_random_uuid(), 'push-sec-worker'
    );
  exception when insufficient_privilege then v_denied := true;
  end;
  if not v_denied then
    raise exception 'ASSERT: authenticated must not call the dispatch gateway';
  end if;
end $$;
reset role;

set role anon;
do $$
declare
  v_denied boolean := false;
begin
  begin
    perform public.aani_authorize_push_dispatch(
      gen_random_uuid(), gen_random_uuid(), 'push-sec-worker'
    );
  exception when insufficient_privilege then v_denied := true;
  end;
  if not v_denied then
    raise exception 'ASSERT: anon must not call the dispatch gateway';
  end if;
end $$;
reset role;

-- ---------------------------------------------------------------------
-- 1) البيانات الاصطناعية
-- ---------------------------------------------------------------------
insert into auth.users (id, email) values
  ('61111111-1111-4111-8111-111111111111', 'push_caller@example.test'),
  ('62222222-2222-4222-8222-222222222222', 'push_receiver@example.test'),
  ('63333333-3333-4333-8333-333333333333', 'push_other@example.test'),
  ('64444444-4444-4444-8444-444444444444', 'push_admin@example.test')
on conflict (id) do nothing;

insert into public.profiles (id, username, full_name, notification_settings)
values
  ('61111111-1111-4111-8111-111111111111', 'push_caller', 'Push Caller', '{}'::jsonb),
  ('62222222-2222-4222-8222-222222222222', 'push_receiver', 'Push Receiver', '{}'::jsonb),
  ('63333333-3333-4333-8333-333333333333', 'push_other', 'Push Other', '{}'::jsonb),
  ('64444444-4444-4444-8444-444444444444', 'push_admin', 'Push Admin', '{}'::jsonb)
on conflict (id) do update
  set username = excluded.username,
      full_name = excluded.full_name,
      notification_settings = '{}'::jsonb;

insert into public.aani_admin_accounts (user_id, capability)
values ('64444444-4444-4444-8444-444444444444', 'admin')
on conflict (user_id) do update set capability = 'admin';

-- جهاز واحد نشط للمستلم.
insert into public.device_tokens (user_id, platform, provider, token, installation_id, device_name)
values (
  '62222222-2222-4222-8222-222222222222', 'web', 'fcm', 'push-sec-token-web', 'push-sec-inst-web', 'Chrome'
);

-- ---------------------------------------------------------------------
-- 2) مكالمة صحيحة بين حسابين غير مخفيين: تفويض ثم إرسال ثم إنهاء
-- ---------------------------------------------------------------------
do $$
declare
  v_task public.notification_outbox;
  v_delivery public.notification_outbox_deliveries;
  v_auth jsonb;
  v_count integer;
  v_status text;
begin
  insert into public.call_sessions (call_id, caller_id, recipient_id, mode, status, offer)
  values (
    'push-sec-call-ok',
    '61111111-1111-4111-8111-111111111111',
    '62222222-2222-4222-8222-222222222222',
    'audio', 'ringing', '{"type":"offer","sdp":"v=0 push sec"}'::jsonb
  );

  select * into v_task
  from public.aani_claim_notification_outbox('push-worker-ok', 100) as claimed
  where claimed.dedupe_key = 'call:push-sec-call-ok';
  if v_task.id is null or v_task.status <> 'processing' or v_task.locked_by <> 'push-worker-ok' then
    raise exception 'ASSERT: the call push task must be claimed by the worker';
  end if;

  select count(*) into v_count from public.aani_ensure_notification_deliveries(v_task.id);
  if v_count <> 1 then
    raise exception 'ASSERT: a valid call task must get one delivery per active device, found %', v_count;
  end if;
  select * into v_delivery from public.notification_outbox_deliveries where outbox_id = v_task.id;

  v_auth := public.aani_authorize_push_dispatch(v_task.id, v_delivery.id, 'push-worker-ok');
  if (v_auth ->> 'allowed')::boolean is not true then
    raise exception 'ASSERT: a valid call must be authorized, got %', v_auth;
  end if;

  -- تفويض الصف نفسه مرة ثانية داخل نافذة القفل مرفوض (منع الإرسال المزدوج).
  v_auth := public.aani_authorize_push_dispatch(v_task.id, v_delivery.id, 'push-worker-ok');
  if (v_auth ->> 'allowed')::boolean is true or v_auth ->> 'reason' <> 'already_dispatched' then
    raise exception 'ASSERT: a second authorization in the same window must be refused, got %', v_auth;
  end if;

  if not public.aani_complete_notification_delivery(v_delivery.id, 'sent', null, 'projects/x/messages/1', false) then
    raise exception 'ASSERT: the authorized delivery must complete as sent';
  end if;
  if not public.aani_complete_notification_outbox(v_task.id, 'sent', 'push-worker-ok', null, 'projects/x/messages/1', null) then
    raise exception 'ASSERT: the valid task must complete as sent';
  end if;

  select status into v_status from public.notification_outbox where id = v_task.id;
  if v_status <> 'sent' then
    raise exception 'ASSERT: the task must be sent after completion, got %', v_status;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 3) Push عادي (غير مكالمة) صالح: يمرّ بالبوابة ويُرسل كالمعتاد
-- ---------------------------------------------------------------------
do $$
declare
  v_task public.notification_outbox;
  v_delivery public.notification_outbox_deliveries;
  v_auth jsonb;
  v_count integer;
begin
  insert into public.notification_outbox (recipient_user_id, event_type, dedupe_key, payload)
  values (
    '62222222-2222-4222-8222-222222222222', 'notification', 'push-sec:notif-ok',
    jsonb_build_object('notification_id', 'notification-push-sec-1', 'type', 'follow',
                       'actor_id', '63333333-3333-4333-8333-333333333333')
  );

  select * into v_task
  from public.aani_claim_notification_outbox('push-worker-notif', 100) as claimed
  where claimed.dedupe_key = 'push-sec:notif-ok';
  if v_task.id is null then
    raise exception 'ASSERT: the notification task must be claimed';
  end if;

  select count(*) into v_count from public.aani_ensure_notification_deliveries(v_task.id);
  if v_count < 1 then
    raise exception 'ASSERT: a normal notification must get its deliveries';
  end if;
  select * into v_delivery from public.notification_outbox_deliveries where outbox_id = v_task.id limit 1;

  v_auth := public.aani_authorize_push_dispatch(v_task.id, v_delivery.id, 'push-worker-notif');
  if (v_auth ->> 'allowed')::boolean is not true then
    raise exception 'ASSERT: a valid normal notification must be authorized, got %', v_auth;
  end if;
  if not public.aani_complete_notification_delivery(v_delivery.id, 'sent', null, 'projects/x/messages/2', false) then
    raise exception 'ASSERT: the normal delivery must complete as sent';
  end if;
  if not public.aani_complete_notification_outbox(v_task.id, 'sent', 'push-worker-notif', null, null, null) then
    raise exception 'ASSERT: the normal task must complete as sent';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 4) حالات الرفض: مهمة غير موجودة، وغير processing، وعامل غير مالك، وقفل منتهٍ
-- ---------------------------------------------------------------------
do $$
declare
  v_task public.notification_outbox;
  v_delivery public.notification_outbox_deliveries;
  v_auth jsonb;
  v_count integer;
begin
  -- مهمة غير موجودة.
  v_auth := public.aani_authorize_push_dispatch(gen_random_uuid(), gen_random_uuid(), 'push-worker-x');
  if (v_auth ->> 'allowed')::boolean is true or v_auth ->> 'reason' <> 'task_not_found' then
    raise exception 'ASSERT: an unknown task must be refused, got %', v_auth;
  end if;

  -- مهمة لم تُحجز بعد (pending): لا تسليمات ولا تفويض.
  insert into public.notification_outbox (recipient_user_id, event_type, dedupe_key, payload)
  values (
    '62222222-2222-4222-8222-222222222222', 'notification', 'push-sec:notif-pending',
    jsonb_build_object('notification_id', 'notification-push-sec-pending', 'type', 'like')
  );
  select * into v_task from public.notification_outbox where dedupe_key = 'push-sec:notif-pending';
  select count(*) into v_count from public.aani_ensure_notification_deliveries(v_task.id);
  if v_count <> 0 then
    raise exception 'ASSERT: a pending task must not get new deliveries, found %', v_count;
  end if;
  v_auth := public.aani_authorize_push_dispatch(v_task.id, gen_random_uuid(), 'push-worker-pending');
  if (v_auth ->> 'allowed')::boolean is true or v_auth ->> 'reason' <> 'task_not_processing' then
    raise exception 'ASSERT: a pending task must be refused as not processing, got %', v_auth;
  end if;

  -- قفل منتهٍ: لا تسليمات ولا تفويض.
  insert into public.notification_outbox (recipient_user_id, event_type, dedupe_key, payload)
  values (
    '62222222-2222-4222-8222-222222222222', 'notification', 'push-sec:notif-expired',
    jsonb_build_object('notification_id', 'notification-push-sec-expired', 'type', 'like')
  );
  select * into v_task
  from public.aani_claim_notification_outbox('push-worker-expired', 100) as claimed
  where claimed.dedupe_key = 'push-sec:notif-expired';
  update public.notification_outbox
  set locked_at = now() - interval '10 minutes'
  where id = v_task.id;

  select count(*) into v_count from public.aani_ensure_notification_deliveries(v_task.id);
  if v_count <> 0 then
    raise exception 'ASSERT: an expired lock must not create deliveries, found %', v_count;
  end if;
  v_auth := public.aani_authorize_push_dispatch(v_task.id, gen_random_uuid(), 'push-worker-expired');
  if (v_auth ->> 'allowed')::boolean is true or v_auth ->> 'reason' <> 'lock_expired' then
    raise exception 'ASSERT: an expired lock must be refused, got %', v_auth;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 5) رفض التسليم: عامل غير مالك، تسليم غير مرتبط، غير pending، مستلم غير
--    مطابق، جهاز ملغى
-- ---------------------------------------------------------------------
do $$
declare
  v_task_a public.notification_outbox;
  v_task_b public.notification_outbox;
  v_delivery_a public.notification_outbox_deliveries;
  v_delivery_b public.notification_outbox_deliveries;
  v_auth jsonb;
  v_device uuid;
begin
  insert into public.call_sessions (call_id, caller_id, recipient_id, mode, status, offer)
  values (
    'push-sec-call-a', '61111111-1111-4111-8111-111111111111',
    '62222222-2222-4222-8222-222222222222', 'audio', 'ringing', '{"type":"offer","sdp":"v=0 a"}'::jsonb
  );
  select * into v_task_a
  from public.aani_claim_notification_outbox('push-worker-a', 100) as claimed
  where claimed.dedupe_key = 'call:push-sec-call-a';

  insert into public.call_sessions (call_id, caller_id, recipient_id, mode, status, offer)
  values (
    'push-sec-call-b', '61111111-1111-4111-8111-111111111111',
    '62222222-2222-4222-8222-222222222222', 'audio', 'ringing', '{"type":"offer","sdp":"v=0 b"}'::jsonb
  );
  select * into v_task_b
  from public.aani_claim_notification_outbox('push-worker-b', 100) as claimed
  where claimed.dedupe_key = 'call:push-sec-call-b';
  if v_task_a.id is null or v_task_b.id is null then
    raise exception 'ASSERT: both call tasks must be claimed';
  end if;

  perform public.aani_ensure_notification_deliveries(v_task_a.id);
  perform public.aani_ensure_notification_deliveries(v_task_b.id);
  select * into v_delivery_a from public.notification_outbox_deliveries where outbox_id = v_task_a.id;
  select * into v_delivery_b from public.notification_outbox_deliveries where outbox_id = v_task_b.id;

  -- العامل غير المالك للقفل.
  v_auth := public.aani_authorize_push_dispatch(v_task_a.id, v_delivery_a.id, 'push-worker-intruder');
  if (v_auth ->> 'allowed')::boolean is true or v_auth ->> 'reason' <> 'worker_mismatch' then
    raise exception 'ASSERT: another worker must be refused, got %', v_auth;
  end if;

  -- تسليم لا ينتمي إلى المهمة.
  v_auth := public.aani_authorize_push_dispatch(v_task_a.id, v_delivery_b.id, 'push-worker-a');
  if (v_auth ->> 'allowed')::boolean is true or v_auth ->> 'reason' <> 'delivery_not_for_task' then
    raise exception 'ASSERT: a delivery of another task must be refused, got %', v_auth;
  end if;

  -- تسليم غير موجود.
  v_auth := public.aani_authorize_push_dispatch(v_task_a.id, gen_random_uuid(), 'push-worker-a');
  if (v_auth ->> 'allowed')::boolean is true or v_auth ->> 'reason' <> 'delivery_not_found' then
    raise exception 'ASSERT: an unknown delivery must be refused, got %', v_auth;
  end if;

  -- مستلم غير مطابق لمستلم المهمة.
  update public.notification_outbox_deliveries
  set recipient_user_id = '63333333-3333-4333-8333-333333333333'
  where id = v_delivery_a.id;
  v_auth := public.aani_authorize_push_dispatch(v_task_a.id, v_delivery_a.id, 'push-worker-a');
  if (v_auth ->> 'allowed')::boolean is true or v_auth ->> 'reason' <> 'recipient_mismatch' then
    raise exception 'ASSERT: a mismatched recipient must be refused, got %', v_auth;
  end if;
  update public.notification_outbox_deliveries
  set recipient_user_id = '62222222-2222-4222-8222-222222222222'
  where id = v_delivery_a.id;

  -- جهاز ملغى: يُلغى بعد إنشاء التسليم.
  update public.device_tokens
  set revoked_at = now()
  where token = 'push-sec-token-web';
  v_auth := public.aani_authorize_push_dispatch(v_task_a.id, v_delivery_a.id, 'push-worker-a');
  if (v_auth ->> 'allowed')::boolean is true or v_auth ->> 'reason' <> 'device_revoked' then
    raise exception 'ASSERT: a revoked device must be refused, got %', v_auth;
  end if;
  update public.device_tokens set revoked_at = null where token = 'push-sec-token-web';

  -- تسليم غير pending: بعد أن أُرسل.
  if not public.aani_complete_notification_delivery(v_delivery_a.id, 'sent', null, null, false) then
    raise exception 'ASSERT: the granted delivery must complete';
  end if;
  v_auth := public.aani_authorize_push_dispatch(v_task_a.id, v_delivery_a.id, 'push-worker-a');
  if (v_auth ->> 'allowed')::boolean is true or v_auth ->> 'reason' <> 'delivery_not_pending' then
    raise exception 'ASSERT: a non-pending delivery must be refused, got %', v_auth;
  end if;

  -- الصف الآخر ما زال قابلاً للتفويض (رفض صف لا يمنع غيره).
  v_auth := public.aani_authorize_push_dispatch(v_task_b.id, v_delivery_b.id, 'push-worker-b');
  if (v_auth ->> 'allowed')::boolean is not true then
    raise exception 'ASSERT: the untouched delivery must stay authorizable, got %', v_auth;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 6) الإخفاء: طرف أول مخفي، طرف ثانٍ مخفي، جلسة منتهية
-- ---------------------------------------------------------------------
do $$
declare
  v_task public.notification_outbox;
  v_delivery public.notification_outbox_deliveries;
  v_auth jsonb;
  v_count integer;
begin
  -- 6أ) إخفاء المتصل (أثناء نافذة الإخفاء: الجلسة لم تُغلق بعد).
  insert into public.call_sessions (call_id, caller_id, recipient_id, mode, status, offer)
  values (
    'push-sec-call-hidden-caller', '61111111-1111-4111-8111-111111111111',
    '62222222-2222-4222-8222-222222222222', 'audio', 'ringing', '{"type":"offer","sdp":"v=0 hc"}'::jsonb
  );
  select * into v_task
  from public.aani_claim_notification_outbox('push-worker-hc', 100) as claimed
  where claimed.dedupe_key = 'call:push-sec-call-hidden-caller';
  select count(*) into v_count from public.aani_ensure_notification_deliveries(v_task.id);
  if v_count < 1 then
    raise exception 'ASSERT: the call task must have a delivery before hiding';
  end if;
  select * into v_delivery from public.notification_outbox_deliveries where outbox_id = v_task.id;

  insert into public.aani_hidden_accounts (user_id, state, hidden_at)
  values ('61111111-1111-4111-8111-111111111111', 'hidden', now())
  on conflict (user_id) do update set state = 'hidden', hidden_at = now();
  v_auth := public.aani_authorize_push_dispatch(v_task.id, v_delivery.id, 'push-worker-hc');
  if (v_auth ->> 'allowed')::boolean is true or v_auth ->> 'reason' <> 'party_hidden' then
    raise exception 'ASSERT: a hidden caller must be refused, got %', v_auth;
  end if;
  delete from public.aani_hidden_accounts where user_id = '61111111-1111-4111-8111-111111111111';

  -- 6ب) إخفاء المستلم.
  insert into public.call_sessions (call_id, caller_id, recipient_id, mode, status, offer)
  values (
    'push-sec-call-hidden-receiver', '61111111-1111-4111-8111-111111111111',
    '62222222-2222-4222-8222-222222222222', 'audio', 'ringing', '{"type":"offer","sdp":"v=0 hr"}'::jsonb
  );
  select * into v_task
  from public.aani_claim_notification_outbox('push-worker-hr', 100) as claimed
  where claimed.dedupe_key = 'call:push-sec-call-hidden-receiver';
  perform public.aani_ensure_notification_deliveries(v_task.id);
  select * into v_delivery from public.notification_outbox_deliveries where outbox_id = v_task.id;
  insert into public.aani_hidden_accounts (user_id, state, hidden_at)
  values ('62222222-2222-4222-8222-222222222222', 'hidden', now())
  on conflict (user_id) do update set state = 'hidden', hidden_at = now();
  v_auth := public.aani_authorize_push_dispatch(v_task.id, v_delivery.id, 'push-worker-hr');
  if (v_auth ->> 'allowed')::boolean is true or v_auth ->> 'reason' <> 'party_hidden' then
    raise exception 'ASSERT: a hidden recipient must be refused, got %', v_auth;
  end if;
  delete from public.aani_hidden_accounts where user_id = '62222222-2222-4222-8222-222222222222';

  -- 6ج) لا تسليمات جديدة لمهمة مكالمة أُخفي أحد طرفيها (ensure).
  insert into public.call_sessions (call_id, caller_id, recipient_id, mode, status, offer)
  values (
    'push-sec-call-hidden-ensure', '61111111-1111-4111-8111-111111111111',
    '62222222-2222-4222-8222-222222222222', 'audio', 'ringing', '{"type":"offer","sdp":"v=0 he"}'::jsonb
  );
  select * into v_task
  from public.aani_claim_notification_outbox('push-worker-he', 100) as claimed
  where claimed.dedupe_key = 'call:push-sec-call-hidden-ensure';
  insert into public.aani_hidden_accounts (user_id, state, hidden_at)
  values ('62222222-2222-4222-8222-222222222222', 'hidden', now())
  on conflict (user_id) do update set state = 'hidden', hidden_at = now();
  select count(*) into v_count from public.aani_ensure_notification_deliveries(v_task.id);
  if v_count <> 0 then
    raise exception 'ASSERT: a call with a hidden party must not get deliveries, found %', v_count;
  end if;
  delete from public.aani_hidden_accounts where user_id = '62222222-2222-4222-8222-222222222222';

  -- 6د) جلسة منتهية قبل التفويض.
  insert into public.call_sessions (call_id, caller_id, recipient_id, mode, status, offer)
  values (
    'push-sec-call-ended', '61111111-1111-4111-8111-111111111111',
    '62222222-2222-4222-8222-222222222222', 'audio', 'ringing', '{"type":"offer","sdp":"v=0 en"}'::jsonb
  );
  select * into v_task
  from public.aani_claim_notification_outbox('push-worker-en', 100) as claimed
  where claimed.dedupe_key = 'call:push-sec-call-ended';
  perform public.aani_ensure_notification_deliveries(v_task.id);
  select * into v_delivery from public.notification_outbox_deliveries where outbox_id = v_task.id;
  update public.call_sessions set status = 'ended', ended_at = now()
  where call_id = 'push-sec-call-ended';
  v_auth := public.aani_authorize_push_dispatch(v_task.id, v_delivery.id, 'push-worker-en');
  if (v_auth ->> 'allowed')::boolean is true or v_auth ->> 'reason' <> 'call_not_active' then
    raise exception 'ASSERT: an ended session must be refused, got %', v_auth;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 7) مهمة مكالمة أُلغيت بالإخفاء: لا تسليمات جديدة، ولا إنهاء قديم يغيّر الحالة
-- ---------------------------------------------------------------------
do $$
declare
  v_task public.notification_outbox;
  v_delivery public.notification_outbox_deliveries;
  v_auth jsonb;
  v_count integer;
  v_status text;
begin
  insert into public.call_sessions (call_id, caller_id, recipient_id, mode, status, offer)
  values (
    'push-sec-call-cancelled', '61111111-1111-4111-8111-111111111111',
    '62222222-2222-4222-8222-222222222222', 'audio', 'ringing', '{"type":"offer","sdp":"v=0 cc"}'::jsonb
  );
  select * into v_task
  from public.aani_claim_notification_outbox('push-worker-cc', 100) as claimed
  where claimed.dedupe_key = 'call:push-sec-call-cancelled';
  perform public.aani_ensure_notification_deliveries(v_task.id);
  select * into v_delivery from public.notification_outbox_deliveries where outbox_id = v_task.id;

  -- معاملة الإخفاء: إلغاء المهمة وتسليماتها وإزالة ملكية القفل.
  update public.notification_outbox
  set status = 'failed', last_error = 'hidden_account', locked_at = null, locked_by = null
  where id = v_task.id;
  update public.notification_outbox_deliveries
  set status = 'failed', last_error = 'hidden_account', dispatch_authorized_at = null, updated_at = now()
  where outbox_id = v_task.id and status = 'pending';

  -- جهاز جديد للمستلم بعد الإلغاء: لا صف تسليم جديد لمهمة ملغاة.
  insert into public.device_tokens (user_id, platform, provider, token, installation_id, device_name)
  values ('62222222-2222-4222-8222-222222222222', 'android', 'fcm', 'push-sec-token-android',
          'push-sec-inst-android', 'Pixel');
  select count(*) into v_count from public.aani_ensure_notification_deliveries(v_task.id);
  if v_count <> 1 then
    raise exception 'ASSERT: a cancelled task must not get new deliveries, found %', v_count;
  end if;
  select count(*) into v_count
  from public.notification_outbox_deliveries
  where outbox_id = v_task.id and status = 'pending';
  if v_count <> 0 then
    raise exception 'ASSERT: no delivery of a cancelled task may be pending, found %', v_count;
  end if;

  -- البوابة ترفض المهمة الملغاة.
  v_auth := public.aani_authorize_push_dispatch(v_task.id, v_delivery.id, 'push-worker-cc');
  if (v_auth ->> 'allowed')::boolean is true or v_auth ->> 'reason' <> 'task_not_processing' then
    raise exception 'ASSERT: a cancelled task must not be authorized, got %', v_auth;
  end if;

  -- استدعاءات الإنهاء القديمة لا تعيد الحالة.
  if public.aani_complete_notification_delivery(v_delivery.id, 'sent', null, null, false) then
    raise exception 'ASSERT: an old completion must not update a cancelled delivery';
  end if;
  if public.aani_complete_notification_outbox(v_task.id, 'sent', 'push-worker-cc', null, null, null) then
    raise exception 'ASSERT: an old completion must not revive a cancelled task';
  end if;

  select status || '/' || coalesce(last_error, '') into v_status
  from public.notification_outbox_deliveries where id = v_delivery.id;
  if v_status <> 'failed/hidden_account' then
    raise exception 'ASSERT: the cancelled delivery must keep its final state, got %', v_status;
  end if;
  select status || '/' || coalesce(last_error, '') into v_status
  from public.notification_outbox where id = v_task.id;
  if v_status <> 'failed/hidden_account' then
    raise exception 'ASSERT: the cancelled task must keep its final state, got %', v_status;
  end if;
  if exists (
    select 1 from public.notification_outbox_deliveries
    where id = v_delivery.id and dispatch_authorized_at is not null
  ) then
    raise exception 'ASSERT: a cancelled delivery must carry no dispatch authorization';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 8) الإخفاء الحقيقي: يلغي مكالمة الحساب المخفي وحده ويُبقي الإشعارات العادية
-- ---------------------------------------------------------------------
do $$
declare
  v_call public.notification_outbox;
  v_notif public.notification_outbox;
  v_delivery public.notification_outbox_deliveries;
  v_status text;
  v_count integer;
begin
  insert into public.call_sessions (call_id, caller_id, recipient_id, mode, status, offer)
  values (
    'push-sec-call-hide-real', '61111111-1111-4111-8111-111111111111',
    '62222222-2222-4222-8222-222222222222', 'audio', 'ringing', '{"type":"offer","sdp":"v=0 real"}'::jsonb
  );
  select * into v_call
  from public.aani_claim_notification_outbox('push-worker-real', 100) as claimed
  where claimed.dedupe_key = 'call:push-sec-call-hide-real';
  perform public.aani_ensure_notification_deliveries(v_call.id);
  v_delivery := null;
  select * into v_delivery from public.notification_outbox_deliveries where outbox_id = v_call.id limit 1;
  if v_delivery.id is not null then
    perform public.aani_authorize_push_dispatch(v_call.id, v_delivery.id, 'push-worker-real');
  end if;

  -- إشعار عادي لمستخدم آخر، يُنشأ بعد حجز مهمة المكالمة فلا يدخل في الحجز.
  insert into public.notification_outbox (recipient_user_id, event_type, dedupe_key, payload)
  values (
    '63333333-3333-4333-8333-333333333333', 'notification', 'push-sec:notif-other-user',
    jsonb_build_object('notification_id', 'notification-push-sec-other', 'type', 'follow',
                       'actor_id', '61111111-1111-4111-8111-111111111111')
  );

  select * into v_notif from public.notification_outbox where dedupe_key = 'push-sec:notif-other-user';
  if v_notif.status <> 'pending' then
    raise exception 'ASSERT: the other user notification must start pending, got %', v_notif.status;
  end if;

  -- الإخفاء الحقيقي للحساب المخفي (بصلاحيات الإداري).
  perform set_config('request.jwt.claim.sub', '64444444-4444-4444-8444-444444444444', true);
  set local role authenticated;
  perform public.aani_admin_hide_account('61111111-1111-4111-8111-111111111111');
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);

  select status || '/' || coalesce(last_error, '') into v_status
  from public.notification_outbox where id = v_call.id;
  if v_status <> 'failed/hidden_account' then
    raise exception 'ASSERT: the hidden account call push must be cancelled, got %', v_status;
  end if;
  if exists (
    select 1 from public.notification_outbox
    where id = v_call.id and (locked_by is not null or locked_at is not null)
  ) then
    raise exception 'ASSERT: the worker lock must be removed from the cancelled task';
  end if;
  if v_delivery.id is not null then
    select status || '/' || coalesce(last_error, '') into v_status
    from public.notification_outbox_deliveries where id = v_delivery.id;
    if v_status <> 'failed/hidden_account' then
      raise exception 'ASSERT: the pending delivery of the hidden call must be cancelled, got %', v_status;
    end if;
    if exists (
      select 1 from public.notification_outbox_deliveries
      where id = v_delivery.id and dispatch_authorized_at is not null
    ) then
      raise exception 'ASSERT: the cancelled delivery must lose its dispatch authorization';
    end if;
  end if;

  select status into v_status from public.notification_outbox where id = v_notif.id;
  if v_status <> 'pending' then
    raise exception 'ASSERT: hiding an account must not cancel another user notification, got %', v_status;
  end if;

  -- إلغاء الإخفاء لا يعيد إحياء المهمة الملغاة تلقائياً.
  perform set_config('request.jwt.claim.sub', '64444444-4444-4444-8444-444444444444', true);
  set local role authenticated;
  perform public.aani_admin_unhide_account('61111111-1111-4111-8111-111111111111');
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);

  select status into v_status from public.notification_outbox where id = v_call.id;
  if v_status <> 'failed' then
    raise exception 'ASSERT: unhiding must not revive a cancelled call push, got %', v_status;
  end if;
  select count(*) into v_count
  from public.aani_ensure_notification_deliveries(v_call.id)
  where status = 'pending';
  if v_count <> 0 then
    raise exception 'ASSERT: unhiding must not make a cancelled call push dispatchable again';
  end if;

  -- والإشعار العادي للمستخدم الآخر يكمل إرساله كالمعتاد.
  select * into v_notif
  from public.aani_claim_notification_outbox('push-worker-other', 100) as claimed
  where claimed.dedupe_key = 'push-sec:notif-other-user';
  if v_notif.id is null then
    raise exception 'ASSERT: the other user notification must stay claimable';
  end if;
  if not public.aani_complete_notification_outbox(v_notif.id, 'sent', 'push-worker-other', null, null, null) then
    raise exception 'ASSERT: the other user notification must complete after another account was hidden';
  end if;
end $$;

\echo 'hidden push dispatch security: all assertions passed'

rollback;
