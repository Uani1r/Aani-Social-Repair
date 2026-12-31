-- =====================================================================
-- اختبار فعلي لمسارات إخفاء الحسابات الآمنة (الترحيل 20280213000002)
-- =====================================================================
-- يُشغَّل على قاعدة PostgreSQL مؤقتة طُبِّقت عليها كل الترحيلات ثم أُعيد تطبيق
-- ترحيلات الإخفاء. لا Supabase إنتاجي ولا بيانات حقيقية. كل المعرّفات اصطناعية،
-- والاختبار كله داخل معاملة واحدة تُتراجع في النهاية.
--
-- يغطي:
--   1) سحب EXECUTE المباشرة من بوابتي الوسائط القديمتين (authenticated/anon/PUBLIC)
--      وبقاء البوابة النهائية متاحة لـauthenticated، وسياسات storage على النهائية.
--   2) قرار الوسائط لحساب مخفي ولحساب غير مخفي، والرفض المغلق لمسار مجهول.
--   3) منع إنشاء مكالمة من حساب مخفي أو مع حساب مخفي (42501).
--   4) منع قبول مكالمة وإغلاق الجلسة النشطة إذا أصبح أحد الطرفين مخفياً.
--   5) منع إضافة وقراءة ICE بعد الإخفاء.
--   6) قراءة call_sessions وcall_ice_candidates مباشرة عبر RLS.
--   7) عدم استعادة جلسة نشطة بعد الإخفاء، وإمكان إنهاء/رفض الجلسة القديمة.
--   8) عدم إنشاء Push لمكالمة تخص حساباً مخفياً، وإلغاء أحداث Push المعلّقة.
--   9) aani_list_blocked_users وaani_get_blocked_user_ids.
--  10) aani_get_allowed_commenters.
--  11) بقاء سلوك الحساب غير المخفي، واستعادة السلوك بعد إلغاء الإخفاء.
-- =====================================================================

\set ON_ERROR_STOP on
set client_min_messages = warning;

begin;

-- ---------------------------------------------------------------------
-- 0) الصلاحيات والسياسات
-- ---------------------------------------------------------------------
do $$
declare
  v_grantee record;
  v_fn text;
begin
  foreach v_fn in array array[
    'public.aani_can_read_media_object(text)',
    'public.aani_can_read_media_object_gated(text)'
  ] loop
    if has_function_privilege('authenticated', v_fn, 'EXECUTE') then
      raise exception 'ASSERT: authenticated must not execute % directly', v_fn;
    end if;
    if has_function_privilege('anon', v_fn, 'EXECUTE') then
      raise exception 'ASSERT: anon must not execute % directly', v_fn;
    end if;
    for v_grantee in
      select acl.grantee
      from pg_proc as proc
      cross join lateral aclexplode(coalesce(proc.proacl, acldefault('f', proc.proowner))) as acl
      where proc.oid = v_fn::regprocedure
        and acl.privilege_type = 'EXECUTE'
        and acl.grantee = 0
    loop
      raise exception 'ASSERT: PUBLIC must not execute % directly', v_fn;
    end loop;
  end loop;

  if not has_function_privilege('authenticated', 'public.aani_can_read_media_object_visible(text)', 'EXECUTE') then
    raise exception 'ASSERT: authenticated must execute the final media gate';
  end if;
  if not (select prosecdef from pg_proc where oid = 'public.aani_can_read_media_object_visible(text)'::regprocedure) then
    raise exception 'ASSERT: the final media gate must be SECURITY DEFINER';
  end if;

  if to_regclass('storage.objects') is not null then
    if exists (
      select 1 from pg_policies
      where schemaname = 'storage' and tablename = 'objects'
        and coalesce(qual, '') ~ 'aani_can_read_media_object(_gated)?\s*\('
    ) then
      raise exception 'ASSERT: a storage policy still calls a legacy media gate';
    end if;
    if not exists (
      select 1 from pg_policies
      where schemaname = 'storage' and tablename = 'objects'
        and policyname = 'Aani media is readable by signed-in users'
        and coalesce(qual, '') like '%aani_can_read_media_object_visible%'
    ) then
      raise exception 'ASSERT: the storage read policy must use the final gate';
    end if;
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'call_sessions'
      and policyname = 'aani_hidden_call_session_guard' and permissive = 'RESTRICTIVE'
  ) then
    raise exception 'ASSERT: the call sessions read guard is missing';
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'call_ice_candidates'
      and policyname = 'aani_hidden_call_ice_guard' and permissive = 'RESTRICTIVE'
  ) then
    raise exception 'ASSERT: the call ICE read guard is missing';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1) البيانات الاصطناعية
-- ---------------------------------------------------------------------
-- H = صاحب الحساب الذي سيُخفى، O = حساب آخر، V = المشاهد، A = الإداري
insert into auth.users (id, email) values
  ('51111111-1111-4111-8111-111111111111', 'sec_owner@example.test'),
  ('52222222-2222-4222-8222-222222222222', 'sec_other@example.test'),
  ('53333333-3333-4333-8333-333333333333', 'sec_viewer@example.test'),
  ('54444444-4444-4444-8444-444444444444', 'sec_admin@example.test')
on conflict (id) do nothing;

insert into public.profiles (id, username, full_name)
values
  ('51111111-1111-4111-8111-111111111111', 'sec_owner', 'Security Owner'),
  ('52222222-2222-4222-8222-222222222222', 'sec_other', 'Security Other'),
  ('53333333-3333-4333-8333-333333333333', 'sec_viewer', 'Security Viewer'),
  ('54444444-4444-4444-8444-444444444444', 'sec_admin', 'Security Admin')
on conflict (id) do update
  set username = excluded.username,
      full_name = excluded.full_name;
insert into public.aani_admin_accounts (user_id, capability)
values ('54444444-4444-4444-8444-444444444444', 'admin')
on conflict (user_id) do update set capability = 'admin';

-- منشورات وتعليقات لاختبار قائمة المسموح لهم بالتعليق.
insert into public.posts (id, user_id, content, type, destination, visibility, allowed_commenters)
values (
  'dddddddd-0000-4000-8000-000000000001',
  '53333333-3333-4333-8333-333333333333',
  'منشور المشاهد', 'text', 'feed', 'public',
  array[
    '51111111-1111-4111-8111-111111111111'::uuid,
    '52222222-2222-4222-8222-222222222222'::uuid
  ]
);

-- مرجع قرار الوسائط لحساب غير مخفي قبل الإخفاء (يُحسب بصفة مالك الدالة).
select set_config('request.jwt.claim.sub', '53333333-3333-4333-8333-333333333333', false);
select set_config(
  'test.sec_media_visible',
  public.aani_can_read_media_object('51111111-1111-4111-8111-111111111111/aani/cover.jpg')::text,
  false
);

-- ---------------------------------------------------------------------
-- 2) الاستدعاء المباشر للبوابتين القديمتين مرفوض بالصلاحية
-- ---------------------------------------------------------------------
set role authenticated;
do $$
declare
  v_denied boolean;
begin
  v_denied := false;
  begin
    perform public.aani_can_read_media_object('52222222-2222-4222-8222-222222222222/aani/cover.jpg');
  exception when insufficient_privilege then v_denied := true;
  end;
  if not v_denied then
    raise exception 'ASSERT: authenticated must not call aani_can_read_media_object';
  end if;

  v_denied := false;
  begin
    perform public.aani_can_read_media_object_gated('52222222-2222-4222-8222-222222222222/aani/cover.jpg');
  exception when insufficient_privilege then v_denied := true;
  end;
  if not v_denied then
    raise exception 'ASSERT: authenticated must not call aani_can_read_media_object_gated';
  end if;

  -- البوابة النهائية متاحة وتعيد boolean.
  if public.aani_can_read_media_object_visible('51111111-1111-4111-8111-111111111111/aani/cover.jpg')
     is distinct from current_setting('test.sec_media_visible')::boolean then
    raise exception 'ASSERT: the final media gate must keep the non-hidden decision';
  end if;
end $$;
reset role;

set role anon;
do $$
declare
  v_denied boolean;
begin
  v_denied := false;
  begin
    perform public.aani_can_read_media_object('52222222-2222-4222-8222-222222222222/aani/cover.jpg');
  exception when insufficient_privilege then v_denied := true;
  end;
  if not v_denied then
    raise exception 'ASSERT: anon must not call aani_can_read_media_object';
  end if;

  v_denied := false;
  begin
    perform public.aani_can_read_media_object_gated('52222222-2222-4222-8222-222222222222/aani/cover.jpg');
  exception when insufficient_privilege then v_denied := true;
  end;
  if not v_denied then
    raise exception 'ASSERT: anon must not call aani_can_read_media_object_gated';
  end if;
end $$;
reset role;

-- ---------------------------------------------------------------------
-- 3) قبل الإخفاء: المكالمة بين حسابين غير مخفيين تعمل كالمعتاد
-- ---------------------------------------------------------------------
select set_config('request.jwt.claim.sub', '53333333-3333-4333-8333-333333333333', false);
set role authenticated;

do $$
declare
  v_row public.call_sessions;
  v_state text;
begin
  v_row := public.aani_create_call_session(
    'sec-call-normal-1',
    '52222222-2222-4222-8222-222222222222',
    'audio',
    '{"type":"offer","sdp":"v=0 sec offer"}'::jsonb,
    'المشاهد',
    'sec_viewer',
    null
  );
  if v_row.call_id <> 'sec-call-normal-1' or v_row.status <> 'ringing' then
    raise exception 'ASSERT: a normal call must be created as ringing';
  end if;

  v_state := public.aani_add_call_ice_candidate(
    'sec-call-normal-1', '{"candidate":"candidate:sec-1"}'::jsonb, false
  );
  if v_state <> 'inserted' then
    raise exception 'ASSERT: a visible account must add ICE candidates, got %', v_state;
  end if;
  if (select count(*) from public.aani_list_call_ice_candidates('sec-call-normal-1')) <> 1 then
    raise exception 'ASSERT: a participant must read ICE candidates of a visible call';
  end if;
  -- القراءة المباشرة عبر RLS تعمل للطرفين قبل الإخفاء.
  if (select count(*) from public.call_sessions where call_id = 'sec-call-normal-1') <> 1 then
    raise exception 'ASSERT: participants must read the call session via RLS';
  end if;
  if (select count(*) from public.call_ice_candidates where call_id = 'sec-call-normal-1') <> 1 then
    raise exception 'ASSERT: participants must read the ICE rows via RLS';
  end if;
end $$;
reset role;

-- حدث Push للمكالمة العادية أُنشئ معلّقاً.
do $$
begin
  if not exists (
    select 1 from public.notification_outbox
    where dedupe_key = 'call:sec-call-normal-1' and status = 'pending'
  ) then
    raise exception 'ASSERT: a visible call must enqueue a pending push event';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 4) الإخفاء: إنهاء الجلسة النشطة وإلغاء Push المعلّق
-- ---------------------------------------------------------------------
select set_config('request.jwt.claim.sub', '54444444-4444-4444-8444-444444444444', false);
set role authenticated;
do $$
begin
  perform public.aani_admin_hide_account('52222222-2222-4222-8222-222222222222');
end $$;
reset role;

do $$
declare
  v_row public.call_sessions;
  v_task public.notification_outbox;
begin
  select * into v_row from public.call_sessions where call_id = 'sec-call-normal-1';
  if v_row.status <> 'ended' or v_row.ended_reason <> 'hidden' or v_row.ended_at is null then
    raise exception 'ASSERT: hiding must end active call sessions (%, %)', v_row.status, v_row.ended_reason;
  end if;

  select * into v_task from public.notification_outbox where dedupe_key = 'call:sec-call-normal-1';
  if v_task.status <> 'failed' or v_task.last_error is distinct from 'hidden_account' then
    raise exception 'ASSERT: hiding must cancel pending call pushes (%, %)', v_task.status, v_task.last_error;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 5) الوسائط: وسائط المخفي مرفوضة لغير صاحبه، وقرار غيره لم يتغير
-- ---------------------------------------------------------------------
select set_config('request.jwt.claim.sub', '53333333-3333-4333-8333-333333333333', false);
set role authenticated;
do $$
begin
  if public.aani_can_read_media_object_visible('52222222-2222-4222-8222-222222222222/aani/cover.jpg') then
    raise exception 'ASSERT: media of a hidden account must be refused to others';
  end if;
  if public.aani_can_read_media_object_visible('51111111-1111-4111-8111-111111111111/aani/cover.jpg')
     is distinct from current_setting('test.sec_media_visible')::boolean then
    raise exception 'ASSERT: the final gate must keep the non-hidden media decision';
  end if;
  if public.aani_can_read_media_object_visible(
       'processed/52222222-2222-4222-8222-222222222222/99999999-9999-4999-8999-999999999999.mp4'
     ) then
    raise exception 'ASSERT: an unresolvable media path must fail closed';
  end if;
end $$;
reset role;

-- ---------------------------------------------------------------------
-- 6) المكالمات بعد الإخفاء: لا إنشاء ولا قبول ولا ICE، ولا جلسة نشطة
-- ---------------------------------------------------------------------
select set_config('request.jwt.claim.sub', '52222222-2222-4222-8222-222222222222', false);
set role authenticated;
do $$
declare
  v_code text;
begin
  v_code := '';
  begin
    perform public.aani_create_call_session(
      'sec-call-hidden-1',
      '53333333-3333-4333-8333-333333333333',
      'audio',
      '{"type":"offer","sdp":"v=0 hidden caller"}'::jsonb
    );
    raise exception 'ASSERT: a hidden caller must not create a call';
  exception when insufficient_privilege then
    v_code := SQLSTATE;
  end;
  if v_code <> '42501' then
    raise exception 'ASSERT: a hidden caller must be refused with 42501, got %', v_code;
  end if;
end $$;
reset role;

select set_config('request.jwt.claim.sub', '53333333-3333-4333-8333-333333333333', false);
set role authenticated;
do $$
declare
  v_code text;
  v_state text;
  v_rows integer;
begin
  v_code := '';
  begin
    perform public.aani_create_call_session(
      'sec-call-hidden-2',
      '52222222-2222-4222-8222-222222222222',
      'audio',
      '{"type":"offer","sdp":"v=0 hidden recipient"}'::jsonb
    );
    raise exception 'ASSERT: a call to a hidden recipient must be refused';
  exception when insufficient_privilege then
    v_code := SQLSTATE;
  end;
  if v_code <> '42501' then
    raise exception 'ASSERT: a hidden recipient must be refused with 42501, got %', v_code;
  end if;

  -- ICE على الجلسة المنتهية: inactive.
  v_state := public.aani_add_call_ice_candidate(
    'sec-call-normal-1', '{"candidate":"candidate:sec-after-hide"}'::jsonb, false
  );
  if v_state <> 'inactive' then
    raise exception 'ASSERT: a call with a hidden party must not accept ICE, got %', v_state;
  end if;

  -- قراءة ICE بعد الإخفاء مرفوضة.
  v_code := '';
  begin
    perform 1 from public.aani_list_call_ice_candidates('sec-call-normal-1');
    raise exception 'ASSERT: ICE of a call with a hidden party must not be listed';
  exception when insufficient_privilege then
    v_code := SQLSTATE;
  end;
  if v_code <> '42501' then
    raise exception 'ASSERT: ICE listing with a hidden party must be 42501, got %', v_code;
  end if;

  -- RLS المباشر: الجلسة التي طرفها الآخر مخفي لا تُقرأ.
  select count(*) into v_rows from public.call_sessions where call_id = 'sec-call-normal-1';
  if v_rows <> 0 then
    raise exception 'ASSERT: a visible user must not read a call session with a hidden party via RLS';
  end if;
  select count(*) into v_rows from public.call_ice_candidates where call_id = 'sec-call-normal-1';
  if v_rows <> 0 then
    raise exception 'ASSERT: a visible user must not read ICE of a hidden party via RLS';
  end if;

  -- لا استعادة لجلسة نشطة بين طرفين أحدهما مخفي.
  if exists (select 1 from public.aani_get_active_call_session()) then
    raise exception 'ASSERT: a call with a hidden party must not be restored as active';
  end if;

  -- الإشارات اللحظية لا تمرّ بين طرفين أحدهما مخفي.
  v_code := '';
  begin
    perform public.aani_send_call_signal('52222222-2222-4222-8222-222222222222', '{"type":"hangup"}'::jsonb);
    raise exception 'ASSERT: call signal to a hidden account must be refused';
  exception when insufficient_privilege then
    v_code := SQLSTATE;
  end;
  if v_code <> '42501' then
    raise exception 'ASSERT: call signal to a hidden account must be 42501, got %', v_code;
  end if;
end $$;
reset role;

-- القبول بعد الإخفاء: لا يُقبل، وتُغلق الجلسة النشطة.
select set_config('request.jwt.claim.sub', '54444444-4444-4444-8444-444444444444', false);
reset role;
insert into public.call_sessions (call_id, caller_id, recipient_id, mode, status, offer)
values (
  'sec-call-accept-race',
  '53333333-3333-4333-8333-333333333333',
  '52222222-2222-4222-8222-222222222222',
  'audio',
  'ringing',
  '{"type":"offer","sdp":"v=0 pending"}'::jsonb
);
-- إخفاء الطرف حدث بعد إنشاء الجلسة (الجلسة أُدخلت مباشرة هنا لاختبار القبول).
select set_config('request.jwt.claim.sub', '52222222-2222-4222-8222-222222222222', false);
set role authenticated;
do $$
declare
  v_row public.call_sessions;
begin
  v_row := public.aani_accept_call_session(
    'sec-call-accept-race', '{"type":"answer","sdp":"v=0 late answer"}'::jsonb
  );
  if v_row.status <> 'ended' then
    raise exception 'ASSERT: accepting with a hidden party must end the session, got %', v_row.status;
  end if;
  if v_row.answer is not null and v_row.answer ->> 'sdp' = 'v=0 late answer' then
    raise exception 'ASSERT: a refused accept must not store the answer';
  end if;
end $$;
reset role;

do $$
declare
  v_row public.call_sessions;
begin
  select * into v_row from public.call_sessions where call_id = 'sec-call-accept-race';
  if v_row.status <> 'ended' or v_row.ended_reason <> 'hidden' then
    raise exception 'ASSERT: the ringing session must be closed by the hidden rule';
  end if;
end $$;

-- إنهاء/رفض جلسة قديمة يبقى متاحاً للمشارك ولو كان الطرف مخفياً.
insert into public.call_sessions (call_id, caller_id, recipient_id, mode, status, offer)
values
  (
    'sec-call-old-end',
    '53333333-3333-4333-8333-333333333333',
    '52222222-2222-4222-8222-222222222222',
    'audio', 'accepted', '{"type":"offer","sdp":"v=0 old"}'::jsonb
  ),
  (
    'sec-call-old-decline',
    '53333333-3333-4333-8333-333333333333',
    '52222222-2222-4222-8222-222222222222',
    'audio', 'ringing', '{"type":"offer","sdp":"v=0 old 2"}'::jsonb
  );

select set_config('request.jwt.claim.sub', '53333333-3333-4333-8333-333333333333', false);
set role authenticated;
do $$
declare
  v_row public.call_sessions;
begin
  v_row := public.aani_end_call_session('sec-call-old-end', 'ended');
  if v_row.status <> 'ended' then
    raise exception 'ASSERT: a participant must still end an old call with a hidden party';
  end if;
end $$;
reset role;

select set_config('request.jwt.claim.sub', '52222222-2222-4222-8222-222222222222', false);
set role authenticated;
do $$
declare
  v_row public.call_sessions;
begin
  v_row := public.aani_decline_call_session('sec-call-old-decline');
  if v_row.status <> 'declined' then
    raise exception 'ASSERT: the hidden recipient must still decline an old call';
  end if;
end $$;
reset role;

-- ---------------------------------------------------------------------
-- 7) Push: لا حدث لمكالمة تخص طرفاً مخفياً (المشغّل نفسه)
-- ---------------------------------------------------------------------
insert into public.call_sessions (call_id, caller_id, recipient_id, mode, status, offer)
values (
  'sec-call-trigger-hidden',
  '53333333-3333-4333-8333-333333333333',
  '52222222-2222-4222-8222-222222222222',
  'audio', 'ringing', '{"type":"offer","sdp":"v=0 trigger"}'::jsonb
);
do $$
begin
  if exists (
    select 1 from public.notification_outbox where dedupe_key = 'call:sec-call-trigger-hidden'
  ) then
    raise exception 'ASSERT: a call with a hidden party must not enqueue a push event';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 8) قائمة المحظورين: الحساب المخفي لا يظهر ولا يظهر معرّفه
-- ---------------------------------------------------------------------
reset role;
insert into public.user_blocks (blocker_id, blocked_id) values
  ('53333333-3333-4333-8333-333333333333', '52222222-2222-4222-8222-222222222222'),
  ('53333333-3333-4333-8333-333333333333', '51111111-1111-4111-8111-111111111111')
on conflict do nothing;

select set_config('request.jwt.claim.sub', '53333333-3333-4333-8333-333333333333', false);
set role authenticated;
do $$
declare
  v_ids uuid[];
  v_list uuid[];
begin
  v_ids := public.aani_get_blocked_user_ids();
  if '52222222-2222-4222-8222-222222222222'::uuid = any(v_ids) then
    raise exception 'ASSERT: the blocked ids must exclude the hidden account (%)', v_ids;
  end if;
  if not ('51111111-1111-4111-8111-111111111111'::uuid = any(v_ids)) then
    raise exception 'ASSERT: the blocked ids must keep visible accounts (%)', v_ids;
  end if;

  select coalesce(array_agg(id), array[]::uuid[]) into v_list
  from public.aani_list_blocked_users();
  if '52222222-2222-4222-8222-222222222222'::uuid = any(v_list) then
    raise exception 'ASSERT: the blocked users list must exclude the hidden account (%)', v_list;
  end if;
  if not ('51111111-1111-4111-8111-111111111111'::uuid = any(v_list)) then
    raise exception 'ASSERT: the blocked users list must keep visible accounts (%)', v_list;
  end if;
end $$;
reset role;

-- ---------------------------------------------------------------------
-- 9) قائمة المسموح لهم بالتعليق: UUid المخفي مستبعد، وصاحب المنشور وحده يراها
-- ---------------------------------------------------------------------
select set_config('request.jwt.claim.sub', '53333333-3333-4333-8333-333333333333', false);
set role authenticated;
do $$
declare
  v_allowed uuid[];
begin
  v_allowed := public.aani_get_allowed_commenters('dddddddd-0000-4000-8000-000000000001');
  if '52222222-2222-4222-8222-222222222222'::uuid = any(v_allowed) then
    raise exception 'ASSERT: the allowed commenters must exclude the hidden account (%)', v_allowed;
  end if;
  if not ('51111111-1111-4111-8111-111111111111'::uuid = any(v_allowed)) then
    raise exception 'ASSERT: the allowed commenters must keep visible accounts (%)', v_allowed;
  end if;
end $$;
reset role;

select set_config('request.jwt.claim.sub', '52222222-2222-4222-8222-222222222222', false);
set role authenticated;
do $$
declare
  v_allowed uuid[];
begin
  -- ليس صاحب المنشور: مصفوفة فارغة كما كان العقد.
  v_allowed := public.aani_get_allowed_commenters('dddddddd-0000-4000-8000-000000000001');
  if coalesce(array_length(v_allowed, 1), 0) <> 0 then
    raise exception 'ASSERT: only the post owner may read the allowed commenters (%)', v_allowed;
  end if;
end $$;
reset role;

-- ---------------------------------------------------------------------
-- 10) مسارات مكمّلة: القصة المخفية والزيارات والشعبية
-- ---------------------------------------------------------------------
insert into public.stories (id, user_id, media_url, media_type, created_at, expires_at)
values (
  'eeeeeeee-0000-4000-8000-000000000001',
  '52222222-2222-4222-8222-222222222222',
  'https://example.test/sec-story.jpg', 'image', now(), now() + interval '12 hours'
)
on conflict (id) do nothing;

-- سياسة قراءة زوار الملف تستبعد الزائر المخفي.
do $$
declare
  v_policy record;
begin
  if to_regclass('public.profile_visits') is null then
    return;
  end if;
  select * into v_policy
  from pg_policies
  where schemaname = 'public' and tablename = 'profile_visits'
    and policyname = 'aani_profile_visits_owner_select';
  if not found then
    raise exception 'ASSERT: the profile visits owner policy is missing';
  end if;
  if position('aani_account_hidden_by_admin' in coalesce(v_policy.qual, '')) = 0 then
    raise exception 'ASSERT: the profile visits policy must exclude hidden visitors';
  end if;
end $$;

select set_config('request.jwt.claim.sub', '53333333-3333-4333-8333-333333333333', false);
set role authenticated;
do $$
begin
  -- قصة الحساب المخفي لا تُرى لغيره (نفس دالة قرار سياسة القصص).
  if public.aani_can_view_story('eeeeeeee-0000-4000-8000-000000000001', auth.uid()) then
    raise exception 'ASSERT: a hidden account story must not be viewable by others';
  end if;
end $$;
reset role;

select set_config('request.jwt.claim.sub', '52222222-2222-4222-8222-222222222222', false);
set role authenticated;
do $$
declare
  v_visit jsonb;
begin
  -- زيارة الحساب المخفي لا تُسجَّل (فلا يُكشف إخفاؤه بقائمة الزوار).
  v_visit := public.aani_record_profile_visit('53333333-3333-4333-8333-333333333333');
  if (v_visit ->> 'ok')::boolean then
    raise exception 'ASSERT: a hidden account visit must not be recorded (%)', v_visit;
  end if;
  -- صاحب القصة المخفي يراها.
  if not public.aani_can_view_story('eeeeeeee-0000-4000-8000-000000000001', auth.uid()) then
    raise exception 'ASSERT: the hidden owner must keep viewing their own story';
  end if;
end $$;
reset role;

-- ---------------------------------------------------------------------
-- 11) إلغاء الإخفاء يعيد السلوك الطبيعي
-- ---------------------------------------------------------------------
select set_config('request.jwt.claim.sub', '54444444-4444-4444-8444-444444444444', false);
set role authenticated;
do $$
begin
  perform public.aani_admin_unhide_account('52222222-2222-4222-8222-222222222222');
end $$;
reset role;

select set_config('request.jwt.claim.sub', '53333333-3333-4333-8333-333333333333', false);
set role authenticated;
do $$
declare
  v_row public.call_sessions;
  v_ids uuid[];
  v_allowed uuid[];
begin
  -- المكالمة تعمل من جديد.
  v_row := public.aani_create_call_session(
    'sec-call-restored-1',
    '52222222-2222-4222-8222-222222222222',
    'audio',
    '{"type":"offer","sdp":"v=0 restored"}'::jsonb
  );
  if v_row.call_id <> 'sec-call-restored-1' or v_row.status <> 'ringing' then
    raise exception 'ASSERT: a call must work again after unhide';
  end if;

  -- قائمة المحظورين تعود كما كانت.
  v_ids := public.aani_get_blocked_user_ids();
  if not ('52222222-2222-4222-8222-222222222222'::uuid = any(v_ids)) then
    raise exception 'ASSERT: the blocked ids must include the account after unhide (%)', v_ids;
  end if;

  v_allowed := public.aani_get_allowed_commenters('dddddddd-0000-4000-8000-000000000001');
  if not ('52222222-2222-4222-8222-222222222222'::uuid = any(v_allowed)) then
    raise exception 'ASSERT: the allowed commenters must include the account after unhide (%)', v_allowed;
  end if;
end $$;
reset role;

-- جلسة تعود للظهور عبر RLS بعد إلغاء الإخفاء.
select set_config('request.jwt.claim.sub', '52222222-2222-4222-8222-222222222222', false);
set role authenticated;
do $$
begin
  if (select count(*) from public.call_sessions where call_id = 'sec-call-normal-1') <> 1 then
    raise exception 'ASSERT: the participant must read the session again after unhide';
  end if;
  if (select count(*) from public.call_ice_candidates where call_id = 'sec-call-normal-1') <> 1 then
    raise exception 'ASSERT: the participant must read the ICE rows again after unhide';
  end if;
end $$;
reset role;

rollback;
