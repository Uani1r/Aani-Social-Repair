-- =====================================================================
-- Aani Social — مسارات إخفاء الحسابات الآمنة: الوسائط والمكالمات والحظر والتعليقات
-- الإصدار: 20280213000002
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على الإنتاج من هذه المهمة.
--
-- ترحيل تصحيحي جديد فوق 20280213000001 (إخفاء الحسابات). لا يغيّر أي ترحيل
-- تاريخي، ولا منطق منح الأسماء اليدوي، ولا aani_enqueue_push_outbox، ولا نظام
-- الحظر أو المكالمات من أصله. يعالج الثغرات المتبقية التي تتجاوز البوابة:
--
--   1) بوابات الوسائط: العميل كان ينفّذ aani_can_read_media_object و
--      aani_can_read_media_object_gated مباشرة فيتجاوز فحص الإخفاء. تصبح
--      aani_can_read_media_object_visible هي البوابة الوحيدة المتاحة للعميل:
--        * تُسحب صلاحية EXECUTE المباشرة من public وanon وauthenticated على
--          الدالتين القديمتين (تبقىان SECURITY DEFINER فيستدعيهما الغلاف الآمن
--          بصفة مالكه).
--        * تُثبَّت سياسات storage.objects على البوابة النهائية وحدها، ويتحقق
--          الترحيل أنه لا توجد أي سياسة نشطة تستدعي دالة قديمة.
--   2) مسارات المكالمات: الرفض الخادمي للمكالمات التي أحد طرفيها مخفي، مع
--      إبقاء الإنهاء/الرفض متاحاً للمشارك. إخفاء الحساب يُنهي جلساته النشطة
--      ringing/accepted في المعاملة نفسها، ويلغي أحداث Push المعلّقة للمكالمات.
--   3) RLS تقييدية على call_sessions وcall_ice_candidates تمنع الطرف المرئي من
--      قراءة جلسة الطرف الآخر المخفي، ومثلها مسار إشارات المكالمات (Realtime).
--   4) aani_list_blocked_users وaani_get_blocked_user_ids و
--      aani_get_allowed_commenters تستبعد الحسابات المخفية.
--   5) مسارات SECURITY DEFINER مكمّلة: تعليقات المنشور وقصصه، والملف المرفوع
--      بوسام، وزيارات الملف الشخصي، والشعبية.
--
-- لا يُستخدَم service_role في أي مسار عميل، ولا تُطبَّق أي إزالة صلاحية على
-- البوابة النهائية أو على ما تحتاجه سياسة أو دالة بشكل صحيح.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0) شروط مسبقة صريحة
-- ---------------------------------------------------------------------
do $$
begin
  if to_regprocedure('aani_internal.aani_account_hidden_by_admin(uuid)') is null then
    raise exception 'apply 20280213000001 (hidden accounts) before 20280213000002';
  end if;
  if to_regprocedure('public.aani_can_read_media_object(text)') is null
     or to_regprocedure('public.aani_can_read_media_object_gated(text)') is null
     or to_regprocedure('public.aani_can_read_media_object_visible(text)') is null then
    raise exception 'the media gates must exist before 20280213000002';
  end if;
  if to_regclass('public.call_sessions') is null
     or to_regclass('public.call_ice_candidates') is null then
    raise exception 'apply 20280202000001 (call sessions) before 20280213000002';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 1) بوابات الوسائط: البوابة النهائية وحدها متاحة للعميل
-- ---------------------------------------------------------------------
-- 1أ) سياسات storage.objects النشطة على البوابة النهائية (إعادة تثبيت مطابقة
--     لسياسات الترحيل 20280213000001، فلا يبقى أي مسار قديم).
do $$
begin
  if to_regclass('storage.objects') is null then
    raise notice 'storage.objects غائب — ImageKit وحده مُغطّى في هذه القاعدة';
    return;
  end if;

  execute 'drop policy if exists "Aani media is readable by signed-in users" on storage.objects';
  execute $policy$
    create policy "Aani media is readable by signed-in users" on storage.objects
      for select to authenticated
      using (
        bucket_id = 'aani-media'
        and public.aani_can_read_media_object_visible(name)
      )
  $policy$;

  execute 'drop policy if exists aani_media_objects_read_guard on storage.objects';
  execute $policy$
    create policy aani_media_objects_read_guard on storage.objects
      as restrictive for select to authenticated
      using (
        bucket_id <> 'aani-media'
        or public.aani_can_read_media_object_visible(name)
      )
  $policy$;
end
$$;

-- 1ب) بعد تثبيت السياسات: لا سياسة نشطة تستدعي إحدى الدالتين القديمتين مباشرة.
do $$
declare
  v_policy record;
begin
  for v_policy in
    select schemaname, tablename, policyname, coalesce(qual, '') as qual, coalesce(with_check, '') as with_check
    from pg_policies
    where coalesce(qual, '') ~ 'aani_can_read_media_object(_gated)?\s*\('
       or coalesce(with_check, '') ~ 'aani_can_read_media_object(_gated)?\s*\('
  loop
    raise exception 'ASSERT: policy %.% on %.% still calls a legacy media gate',
      v_policy.schemaname, v_policy.tablename, v_policy.policyname, v_policy.policyname
      using hint = 'the policy must call public.aani_can_read_media_object_visible(name)';
  end loop;
end
$$;

-- 1ج) سحب EXECUTE المباشرة من الدالتين القديمتين. البوابة النهائية
--     SECURITY DEFINER (مالكها postgres) فتستدعيهما بصلاحية المالك.
revoke all on function public.aani_can_read_media_object(text)
  from public, anon, authenticated;
revoke all on function public.aani_can_read_media_object_gated(text)
  from public, anon, authenticated;

do $$
declare
  v_fn text;
  v_grantee record;
begin
  foreach v_fn in array array[
    'public.aani_can_read_media_object(text)',
    'public.aani_can_read_media_object_gated(text)'
  ] loop
    if has_function_privilege('authenticated', v_fn, 'EXECUTE') then
      raise exception 'ASSERT: authenticated must not execute % directly', v_fn;
    end if;
    if exists (select 1 from pg_roles where rolname = 'anon') then
      if has_function_privilege('anon', v_fn, 'EXECUTE') then
        raise exception 'ASSERT: anon must not execute % directly', v_fn;
      end if;
    end if;
    for v_grantee in
      select distinct acl.grantee
      from pg_proc as proc
      cross join lateral aclexplode(coalesce(proc.proacl, acldefault('f', proc.proowner))) as acl
      where proc.oid = v_fn::regprocedure
        and acl.privilege_type = 'EXECUTE'
        and acl.grantee = 0
    loop
      raise exception 'ASSERT: PUBLIC must not execute % directly', v_fn;
    end loop;
  end loop;

  -- البوابة النهائية تبقى متاحة لـauthenticated وحدها، وSECURITY DEFINER ثابتة.
  if not has_function_privilege('authenticated', 'public.aani_can_read_media_object_visible(text)', 'EXECUTE') then
    raise exception 'ASSERT: authenticated must execute aani_can_read_media_object_visible';
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon')
     and has_function_privilege('anon', 'public.aani_can_read_media_object_visible(text)', 'EXECUTE') then
    raise exception 'ASSERT: anon must not execute aani_can_read_media_object_visible directly';
  end if;
  if not (select prosecdef from pg_proc where oid = 'public.aani_can_read_media_object_visible(text)'::regprocedure) then
    raise exception 'ASSERT: the final media gate must be SECURITY DEFINER';
  end if;
  if position(
    'public.aani_can_read_media_object_gated'
    in coalesce((
      select proc.prosrc from pg_proc as proc
      where proc.oid = 'public.aani_can_read_media_object_visible(text)'::regprocedure
    ), '')
  ) = 0 then
    raise exception 'ASSERT: the final gate must keep delegating to the gated gate';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 2) المكالمات: حارس قراءة في aani_internal + حُرّاس RLS تقييدية
-- ---------------------------------------------------------------------
create or replace function aani_internal.aani_call_session_readable(
  p_call_id text,
  p_viewer uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_viewer is not null
    and exists (
      select 1
      from public.call_sessions as session
      where session.call_id = p_call_id
        and (
          (
            session.caller_id = p_viewer
            and not aani_internal.aani_account_hidden_by_admin(session.recipient_id)
          )
          or (
            session.recipient_id = p_viewer
            and not aani_internal.aani_account_hidden_by_admin(session.caller_id)
          )
        )
    );
$$;

comment on function aani_internal.aani_call_session_readable(text, uuid) is
  'هل يقرأ هذا المستدعي جلسة المكالمة؟ مشارك فقط، والطرف الآخر غير مخفي إدارياً. حارس RLS لجدولي المكالمات؛ لا يُكشف عبر PostgREST.';

revoke all on function aani_internal.aani_call_session_readable(text, uuid) from public;
grant execute on function aani_internal.aani_call_session_readable(text, uuid)
  to authenticated;

drop policy if exists aani_hidden_call_session_guard on public.call_sessions;
create policy aani_hidden_call_session_guard on public.call_sessions
  as restrictive for select to authenticated
  using (
    (
      caller_id = (select auth.uid())
      and not aani_internal.aani_account_hidden_by_admin(recipient_id)
    )
    or (
      recipient_id = (select auth.uid())
      and not aani_internal.aani_account_hidden_by_admin(caller_id)
    )
  );

drop policy if exists aani_hidden_call_ice_guard on public.call_ice_candidates;
create policy aani_hidden_call_ice_guard on public.call_ice_candidates
  as restrictive for select to authenticated
  using (aani_internal.aani_call_session_readable(call_id, (select auth.uid())));

-- ---------------------------------------------------------------------
-- 2أ) إنشاء المكالمة: رفض المتصل المخفي والمستلم المخفي بخطأ 42501.
--     جميع التحققات ومعرّف المكالمة ومنع التكرار والتحقق من SDP كما هي.
--     يُقفَل صفا الطرفين (بترتيب ثابت) قبل الفحص كي يتسلسل مع إخفاء الحساب
--     الذي يقفل صف الحساب المخفي ثم يُنهي الجلسات: لا سباق ينشئ جلسة بعد الإخفاء.
-- ---------------------------------------------------------------------
create or replace function public.aani_create_call_session(
  p_call_id text,
  p_recipient_id uuid,
  p_mode text,
  p_offer jsonb,
  p_caller_name text default null,
  p_caller_username text default null,
  p_caller_avatar_url text default null
) returns public.call_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_call text := btrim(coalesce(p_call_id, ''));
  v_mode text := lower(btrim(coalesce(p_mode, '')));
  v_row public.call_sessions;
begin
  if v_actor is null then
    raise exception 'aani_create_call_session: authentication required' using errcode = '42501';
  end if;
  if length(v_call) < 8 or length(v_call) > 160 then
    raise exception 'aani_create_call_session: invalid call id' using errcode = '22023';
  end if;
  if p_recipient_id is null or p_recipient_id = v_actor then
    raise exception 'aani_create_call_session: invalid recipient' using errcode = '22023';
  end if;
  if v_mode not in ('audio', 'video') then
    raise exception 'aani_create_call_session: invalid mode' using errcode = '22023';
  end if;
  if not public.aani_call_description_valid(p_offer) then
    raise exception 'aani_create_call_session: invalid offer' using errcode = '22023';
  end if;

  -- قفل صفّي الطرفين بترتيب ثابت: يتسلسل مع aani_admin_hide_account.
  perform 1
  from public.profiles as profile
  where profile.id in (v_actor, p_recipient_id)
  order by profile.id
  for update;

  if aani_internal.aani_account_hidden_by_admin(v_actor) then
    raise exception 'aani_create_call_session: the caller account is hidden' using errcode = '42501';
  end if;
  if aani_internal.aani_account_hidden_by_admin(p_recipient_id) then
    raise exception 'aani_create_call_session: the recipient account is hidden' using errcode = '42501';
  end if;

  insert into public.call_sessions (
    call_id, caller_id, recipient_id, mode, status, offer,
    caller_name, caller_username, caller_avatar_url
  ) values (
    v_call, v_actor, p_recipient_id, v_mode, 'ringing', p_offer,
    nullif(left(btrim(coalesce(p_caller_name, '')), 80), ''),
    nullif(left(btrim(coalesce(p_caller_username, '')), 40), ''),
    case when coalesce(p_caller_avatar_url, '') ~* '^https?://' then left(btrim(p_caller_avatar_url), 2048) end
  )
  on conflict (call_id) do nothing;

  select session.* into v_row
  from public.call_sessions as session
  where session.call_id = v_call
    and session.caller_id = v_actor;

  return v_row;
end
$$;

revoke all on function public.aani_create_call_session(text, uuid, text, jsonb, text, text, text)
  from public, anon;
grant execute on function public.aani_create_call_session(text, uuid, text, jsonb, text, text, text)
  to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 2ب) قبول المكالمة: قواعد الرنين والصلاحية كما هي، ويُرفض القبول إذا أصبح
--     أحد الطرفين مخفياً: تُغلق الجلسة النشطة (ringing/accepted) نهائياً
--     وتُعاد بحالة ended بدل accepted.
-- ---------------------------------------------------------------------
create or replace function public.aani_accept_call_session(
  p_call_id text,
  p_answer jsonb default null
) returns public.call_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_row public.call_sessions;
begin
  if v_actor is null then
    raise exception 'aani_accept_call_session: authentication required' using errcode = '42501';
  end if;

  -- قراءة أولية بلا قفل لمعرفة الطرفين، ثم قفل الصفين بترتيب ثابت قبل قفل
  -- الجلسة (ترتيب متطابق مع الإخفاء فلا تبادل أقفال).
  select session.* into v_row
  from public.call_sessions as session
  where session.call_id = btrim(coalesce(p_call_id, ''));

  if not found then
    raise exception 'aani_accept_call_session: call not found' using errcode = 'P0002';
  end if;

  perform 1
  from public.profiles as profile
  where profile.id in (v_row.caller_id, v_row.recipient_id)
  order by profile.id
  for update;

  select session.* into v_row
  from public.call_sessions as session
  where session.call_id = btrim(coalesce(p_call_id, ''))
  for update;

  if not found then
    raise exception 'aani_accept_call_session: call not found' using errcode = 'P0002';
  end if;

  -- مستخدم غير مشارك لا يقبل مكالمة غيره.
  if v_row.recipient_id <> v_actor then
    raise exception 'aani_accept_call_session: not the recipient' using errcode = '42501';
  end if;

  -- أحد الطرفين مخفي إدارياً: لا قبول، ولا تبقى جلسة نشطة بينهما.
  if aani_internal.aani_account_hidden_by_admin(v_row.caller_id)
     or aani_internal.aani_account_hidden_by_admin(v_row.recipient_id) then
    if v_row.status in ('ringing', 'accepted') then
      update public.call_sessions as session
      set status = 'ended', ended_at = now(), ended_reason = 'hidden'
      where session.call_id = v_row.call_id
      returning session.* into v_row;
    end if;
    return v_row;
  end if;

  if v_row.status = 'ringing' and v_row.ringing_expires_at <= now() then
    update public.call_sessions as session
    set status = 'missed', ended_at = now(), ended_reason = 'expired'
    where session.call_id = v_row.call_id
    returning session.* into v_row;
    return v_row;
  end if;

  if v_row.status = 'ringing' then
    if p_answer is not null and not public.aani_call_description_valid(p_answer) then
      raise exception 'aani_accept_call_session: invalid answer' using errcode = '22023';
    end if;
    update public.call_sessions as session
    set status = 'accepted',
        accepted_at = coalesce(session.accepted_at, now()),
        answer = coalesce(p_answer, session.answer)
    where session.call_id = v_row.call_id
    returning session.* into v_row;
  end if;

  return v_row;
end
$$;

revoke all on function public.aani_accept_call_session(text, jsonb) from public, anon;
grant execute on function public.aani_accept_call_session(text, jsonb) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 2ج) مرشحات ICE: لا إضافة ولا قراءة إذا كان أحد الطرفين مخفياً.
--     عقد النتائج كما هو: inserted / duplicate / inactive / unauthorized.
-- ---------------------------------------------------------------------
create or replace function public.aani_add_call_ice_candidate(
  p_call_id text,
  p_candidate jsonb,
  p_renegotiate boolean default false
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_call text := btrim(coalesce(p_call_id, ''));
  v_session public.call_sessions;
  v_count integer := 0;
begin
  if v_actor is null then
    raise exception 'aani_add_call_ice_candidate: authentication required' using errcode = '42501';
  end if;
  if not public.aani_call_candidate_valid(p_candidate) then
    raise exception 'aani_add_call_ice_candidate: invalid candidate' using errcode = '22023';
  end if;

  select session.* into v_session
  from public.call_sessions as session
  where session.call_id = v_call;

  if not found then
    raise exception 'aani_add_call_ice_candidate: call not found' using errcode = 'P0002';
  end if;
  if v_session.caller_id <> v_actor and v_session.recipient_id <> v_actor then
    return 'unauthorized';
  end if;
  if v_session.status not in ('ringing', 'accepted') then
    return 'inactive';
  end if;
  -- أحد الطرفين مخفي: لا مرشحات جديدة.
  if aani_internal.aani_account_hidden_by_admin(v_session.caller_id)
     or aani_internal.aani_account_hidden_by_admin(v_session.recipient_id) then
    return 'inactive';
  end if;

  insert into public.call_ice_candidates (call_id, sender_id, candidate, renegotiate)
  values (v_call, v_actor, p_candidate, coalesce(p_renegotiate, false))
  on conflict do nothing;
  get diagnostics v_count = row_count;

  return case when v_count > 0 then 'inserted' else 'duplicate' end;
end
$$;

revoke all on function public.aani_add_call_ice_candidate(text, jsonb, boolean) from public, anon;
grant execute on function public.aani_add_call_ice_candidate(text, jsonb, boolean)
  to authenticated, service_role;

create or replace function public.aani_list_call_ice_candidates(
  p_call_id text
) returns setof public.call_ice_candidates
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_call text := btrim(coalesce(p_call_id, ''));
  v_session public.call_sessions;
begin
  if v_actor is null then
    raise exception 'aani_list_call_ice_candidates: authentication required' using errcode = '42501';
  end if;

  select session.* into v_session
  from public.call_sessions as session
  where session.call_id = v_call;

  if not found then
    raise exception 'aani_list_call_ice_candidates: call not found' using errcode = 'P0002';
  end if;
  if v_session.caller_id <> v_actor and v_session.recipient_id <> v_actor then
    raise exception 'aani_list_call_ice_candidates: not a participant' using errcode = '42501';
  end if;
  -- أحد الطرفين مخفي: لا قراءة لمرشحات الجلسة.
  if aani_internal.aani_account_hidden_by_admin(v_session.caller_id)
     or aani_internal.aani_account_hidden_by_admin(v_session.recipient_id) then
    raise exception 'aani_list_call_ice_candidates: an account is hidden' using errcode = '42501';
  end if;

  return query
  select candidate.*
  from public.call_ice_candidates as candidate
  where candidate.call_id = v_call
  order by candidate.seq asc
  limit 500;
end
$$;

revoke all on function public.aani_list_call_ice_candidates(text) from public, anon;
grant execute on function public.aani_list_call_ice_candidates(text)
  to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 2د) دليل وصول الرنين: لا يُسجَّل بين طرفين أحدهما مخفي.
--     (aani_decline_call_session وaani_end_call_session يبقيان كما هما:
--      مشارك فقط، ومتاحان دائماً لإنهاء جلسة قديمة أو رفضها ولو أُخفي الطرف.)
-- ---------------------------------------------------------------------
create or replace function public.aani_ringing_ack_call_session(
  p_call_id text
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_count integer := 0;
begin
  if v_actor is null then
    raise exception 'aani_ringing_ack_call_session: authentication required' using errcode = '42501';
  end if;

  update public.call_sessions as session
  set ringing_ack_at = coalesce(session.ringing_ack_at, now())
  where session.call_id = btrim(coalesce(p_call_id, ''))
    and session.recipient_id = v_actor
    and session.status = 'ringing'
    and not aani_internal.aani_account_hidden_by_admin(session.caller_id)
    and not aani_internal.aani_account_hidden_by_admin(session.recipient_id);
  get diagnostics v_count = row_count;

  return v_count > 0;
end
$$;

revoke all on function public.aani_ringing_ack_call_session(text) from public, anon;
grant execute on function public.aani_ringing_ack_call_session(text) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 2هـ) الجلسات النشطة للاستعادة: لا تُعاد جلسة أحد طرفيها مخفي، فلا تُستعاد
--      مكالمة أُغلقت بسبب الإخفاء عند رجوع التطبيق.
-- ---------------------------------------------------------------------
create or replace function public.aani_get_active_call_session()
returns setof public.call_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null then
    raise exception 'aani_get_active_call_session: authentication required' using errcode = '42501';
  end if;

  update public.call_sessions as session
  set status = 'missed', ended_at = now(), ended_reason = 'expired'
  where session.status = 'ringing'
    and session.ringing_expires_at <= now()
    and (session.caller_id = v_actor or session.recipient_id = v_actor);

  return query
  select session.*
  from public.call_sessions as session
  where (session.caller_id = v_actor or session.recipient_id = v_actor)
    and (
      session.status = 'accepted'
      or (session.status = 'ringing' and session.ringing_expires_at > now())
    )
    and not aani_internal.aani_account_hidden_by_admin(session.caller_id)
    and not aani_internal.aani_account_hidden_by_admin(session.recipient_id)
  order by session.created_at desc
  limit 3;
end
$$;

revoke all on function public.aani_get_active_call_session() from public, anon;
grant execute on function public.aani_get_active_call_session() to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 2و) حدث Push للمكالمة: لا يُنشأ إذا كان المتصل أو المستلم مخفياً.
--     بقية القواعد (الحظر، إعداد إشعارات الرسائل، dedupe، الحمولة) كما هي.
-- ---------------------------------------------------------------------
create or replace function public.aani_enqueue_call_session_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_name text;
  v_disabled boolean := false;
begin
  if new.caller_id is null or new.recipient_id is null or new.caller_id = new.recipient_id then
    return new;
  end if;

  -- الحساب المخفي إدارياً: لا حدث مكالمة لطرفه.
  if aani_internal.aani_account_hidden_by_admin(new.caller_id)
     or aani_internal.aani_account_hidden_by_admin(new.recipient_id) then
    return new;
  end if;

  -- الحظر في أي اتجاه يمنع الحدث (يدعم blocked_id وblocked_user_id).
  if exists (
    select 1
    from public.user_blocks as blocked
    where (
      blocked.blocker_id = new.recipient_id
      and coalesce(
        to_jsonb(blocked) ->> 'blocked_user_id',
        to_jsonb(blocked) ->> 'blocked_id'
      ) = new.caller_id::text
    )
    or (
      blocked.blocker_id = new.caller_id
      and coalesce(
        to_jsonb(blocked) ->> 'blocked_user_id',
        to_jsonb(blocked) ->> 'blocked_id'
      ) = new.recipient_id::text
    )
  ) then
    return new;
  end if;

  select coalesce(profile.notification_settings -> 'messages' = 'false'::jsonb, false)
    into v_disabled
  from public.profiles as profile
  where profile.id = new.recipient_id;

  if coalesce(v_disabled, false) then
    return new;
  end if;

  select coalesce(
    nullif(btrim(coalesce(new.caller_name, '')), ''),
    nullif(btrim(coalesce(to_jsonb(profile) ->> 'display_name', '')), ''),
    nullif(btrim(coalesce(to_jsonb(profile) ->> 'full_name', '')), ''),
    nullif(btrim(coalesce(to_jsonb(profile) ->> 'username', '')), ''),
    ''
  )
    into v_actor_name
  from public.profiles as profile
  where profile.id = new.caller_id;

  v_actor_name := coalesce(
    nullif(btrim(coalesce(v_actor_name, '')), ''),
    nullif(btrim(coalesce(new.caller_name, '')), ''),
    ''
  );

  insert into public.notification_outbox (
    recipient_user_id, event_type, aggregate_type, aggregate_id, reference_id, dedupe_key, payload
  ) values (
    new.recipient_id,
    'call',
    'call',
    null,
    null,
    'call:' || new.call_id,
    jsonb_build_object(
      'call_id', new.call_id,
      'mode', new.mode,
      'sender_id', new.caller_id,
      'actor_name', v_actor_name,
      'recipient_id', new.recipient_id,
      'caller_name', coalesce(new.caller_name, '')
    )
  )
  on conflict (dedupe_key) do nothing;

  return new;
end
$$;

revoke all on function public.aani_enqueue_call_session_push() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2ز) مسار إشارات المكالمات (Broadcast) لا يمرّ بين طرفين أحدهما مخفي.
-- ---------------------------------------------------------------------
create or replace function public.aani_call_topic_write_allowed(p_target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and p_target is not null
    and not aani_internal.aani_account_hidden_by_admin((select auth.uid()))
    and not aani_internal.aani_account_hidden_by_admin(p_target)
    and (
      p_target = (select auth.uid())
      or (
        not public.aani_blocks_exist((select auth.uid()), p_target)
        and not public.aani_blocks_exist(p_target, (select auth.uid()))
      )
    );
$$;
revoke all on function public.aani_call_topic_write_allowed(uuid) from public, anon;
grant execute on function public.aani_call_topic_write_allowed(uuid) to authenticated;
alter function public.aani_call_topic_write_allowed(uuid) owner to postgres;

create or replace function public.aani_send_call_signal(p_recipient uuid, p_payload jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sender uuid := auth.uid();
  v_topic text;
  v_payload jsonb;
begin
  if v_sender is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;
  if p_recipient is null or p_recipient = v_sender then
    raise exception 'Invalid call recipient' using errcode = '22023';
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'Invalid call signal payload' using errcode = '22023';
  end if;
  if octet_length(p_payload::text) > 262144 then
    raise exception 'Call signal payload is too large' using errcode = '22023';
  end if;
  if aani_internal.aani_account_hidden_by_admin(v_sender)
     or aani_internal.aani_account_hidden_by_admin(p_recipient) then
    raise exception 'Call signal is not allowed with a hidden account' using errcode = '42501';
  end if;
  if public.aani_blocks_exist(v_sender, p_recipient)
     or public.aani_blocks_exist(p_recipient, v_sender) then
    raise exception 'Call signal is not allowed between blocked accounts' using errcode = '42501';
  end if;

  v_payload := p_payload || jsonb_build_object('from', v_sender::text, 'to', p_recipient::text);
  v_topic := 'aani-call-user-' || p_recipient::text;
  perform set_config('realtime.topic', v_topic, true);

  if to_regprocedure('realtime.send(jsonb,text,text,boolean)') is not null then
    perform realtime.send(v_payload, 'signal', v_topic, true);
  elsif to_regclass('realtime.messages') is not null then
    insert into realtime.messages (topic, extension, payload, event, private)
    values (v_topic, 'broadcast', v_payload, 'signal', true);
  else
    raise exception 'Realtime is unavailable' using errcode = '55000';
  end if;
end;
$$;
revoke all on function public.aani_send_call_signal(uuid, jsonb) from public, anon;
grant execute on function public.aani_send_call_signal(uuid, jsonb) to authenticated;
alter function public.aani_send_call_signal(uuid, jsonb) owner to postgres;

-- ---------------------------------------------------------------------
-- 2ح) الإخفاء يُنهي الجلسات النشطة ringing/accepted للمستخدم في المعاملة
--     نفسها، ويلغي أحداث Push المعلّقة لمكالماته، بعد قفل صف الحساب (ترتيب
--     الأقفال نفسه المستخدم في إنشاء المكالمة وقبولها).
-- ---------------------------------------------------------------------
create or replace function public.aani_admin_hide_account(p_user_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
begin
  perform public._aani_admin_require('admin.users.manage');
  if p_user_id is null then
    raise exception 'user id required' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then
    return jsonb_build_object('ok', false, 'error', 'لا يوجد حساب بهذا المعرّف.');
  end if;

  -- قفل صف الحساب: يتسلسل مع إنشاء المكالمة وقبولها فلا تُنشأ جلسة بعد الإخفاء.
  perform 1 from public.profiles as profile where profile.id = p_user_id for update;

  insert into public.aani_hidden_accounts
    (user_id, state, hidden_at, hidden_by, unhidden_at, unhidden_by, updated_at)
  values
    (p_user_id, 'hidden', now(), v_actor, null, null, now())
  on conflict (user_id) do update
    set state = 'hidden',
        hidden_at = now(),
        hidden_by = v_actor,
        unhidden_at = null,
        unhidden_by = null,
        updated_at = now();

  -- إنهاء الجلسات النشطة (ringing/accepted) التي يكون الحساب طرفاً فيها.
  if to_regclass('public.call_sessions') is not null then
    update public.call_sessions as session
    set status = 'ended',
        ended_at = now(),
        ended_reason = 'hidden'
    where (session.caller_id = p_user_id or session.recipient_id = p_user_id)
      and session.status in ('ringing', 'accepted');
  end if;

  -- إلغاء أحداث Push المعلّقة للمكالمات التي أصبحت غير صالحة (توافقاً مع
  -- حالات notification_outbox وnotification_outbox_deliveries القائمة: failed).
  if to_regclass('public.notification_outbox') is not null then
    if to_regclass('public.notification_outbox_deliveries') is not null then
      with cancelled as (
        update public.notification_outbox as task
        set status = 'failed',
            last_error = 'hidden_account',
            locked_at = null,
            locked_by = null
        where task.event_type = 'call'
          and task.status in ('pending', 'processing')
          and (
            task.recipient_user_id = p_user_id
            or task.payload ->> 'sender_id' = p_user_id::text
            or task.payload ->> 'recipient_id' = p_user_id::text
          )
        returning task.id
      )
      update public.notification_outbox_deliveries as delivery
      set status = 'failed',
          last_error = 'hidden_account',
          updated_at = now()
      from cancelled
      where delivery.outbox_id = cancelled.id
        and delivery.status = 'pending';
    else
      update public.notification_outbox as task
      set status = 'failed',
          last_error = 'hidden_account',
          locked_at = null,
          locked_by = null
      where task.event_type = 'call'
        and task.status in ('pending', 'processing')
        and (
          task.recipient_user_id = p_user_id
          or task.payload ->> 'sender_id' = p_user_id::text
          or task.payload ->> 'recipient_id' = p_user_id::text
        );
    end if;
  end if;

  perform public._aani_admin_write_audit(
    'hide_account', 'user', p_user_id, 'قرار إداري', 'ok', 'user', p_user_id::text, false
  );
  return jsonb_build_object('ok', true, 'user_id', p_user_id, 'hidden', true);
end $$;

-- ---------------------------------------------------------------------
-- 3) قائمة المحظورين: استبعاد الحسابات المخفية من الدالتين (لا UUID ولا بيانات)
--    يُعاد بناء النسختين بنفس العقد والصلاحيات وكشف عمود الحظر الفعلي.
-- ---------------------------------------------------------------------
do $$
declare
  has_blocked_user boolean;
  has_blocked_legacy boolean;
  v_target text;
begin
  select coalesce(bool_or(column_name = 'blocked_user_id'), false),
         coalesce(bool_or(column_name = 'blocked_id'), false)
    into has_blocked_user, has_blocked_legacy
  from information_schema.columns
  where table_schema = 'public' and table_name = 'user_blocks';

  if has_blocked_user and has_blocked_legacy then
    v_target := 'coalesce(b.blocked_user_id, b.blocked_id)';
  elsif has_blocked_user then
    v_target := 'b.blocked_user_id';
  else
    v_target := 'b.blocked_id';
  end if;

  execute format($fn$
  create or replace function public.aani_get_blocked_user_ids()
  returns uuid[]
  language plpgsql
  stable
  security definer
  set search_path = ''
  as $body$
  declare
    actor_id uuid := auth.uid();
    v_result uuid[];
  begin
    if actor_id is null then
      raise exception 'Authentication is required' using errcode = '42501';
    end if;
    execute 'select coalesce(array_agg(distinct %s), array[]::uuid[])
             from public.user_blocks as b
             where b.blocker_id = $1
               and not aani_internal.aani_account_hidden_by_admin(%s)' into v_result using actor_id;
    return coalesce(v_result, array[]::uuid[]);
  end;
  $body$;
  $fn$, v_target, v_target);

  execute format($fn$
  create or replace function public.aani_list_blocked_users()
  returns table (
    id uuid,
    username text,
    full_name text,
    display_name text,
    avatar_url text,
    gender text,
    is_verified boolean,
    bio text,
    is_private boolean
  )
  language plpgsql
  stable
  security definer
  set search_path = ''
  as $body$
  declare
    actor_id uuid := auth.uid();
  begin
    if actor_id is null then
      raise exception 'Authentication is required' using errcode = '42501';
    end if;
    return query execute 'select distinct p.id, p.username, p.full_name, p.display_name, p.avatar_url,
        p.gender, p.is_verified, p.bio, p.is_private
      from public.user_blocks as b
      join public.profiles as p on p.id = %s
      where b.blocker_id = $1
        and not aani_internal.aani_account_hidden_by_admin(p.id)
      order by p.username nulls last, p.id' using actor_id;
  end;
  $body$;
  $fn$, v_target);
end $$;

revoke all on function public.aani_get_blocked_user_ids() from public, anon;
grant execute on function public.aani_get_blocked_user_ids() to authenticated;
revoke all on function public.aani_list_blocked_users() from public, anon;
grant execute on function public.aani_list_blocked_users() to authenticated;

-- ---------------------------------------------------------------------
-- 4) قائمة المسموح لهم بالتعليق: نفس الشرط (صاحب المنشور وحده) مع استبعاد
--    الحسابات المخفية من المصفوفة. نوع الإرجاع uuid[] وإعدادات الخصوصية كما هي.
--    القاعدة تُغلِّف دوال SECURITY DEFINER القديمة بغلاف فحص التعطيل
--    (aani_<name>__suspended_impl): يُعاد تعريف النسخة الداخلية وحدها حين
--    يكون الغلاف موجوداً، فلا يُفقد فحص التعطيل ولا يُستبدل الغلاف.
-- ---------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.aani_get_allowed_commenters__suspended_impl(uuid)') is not null then
    execute $q$
      create or replace function public.aani_get_allowed_commenters__suspended_impl(p_post_id uuid)
      returns uuid[]
      language sql
      stable
      security definer
      set search_path = public, pg_temp
      as $fn$
        select coalesce(
          array_agg(filtered.member_id order by filtered.ordinality),
          '{}'::uuid[]
        )
        from (
          select entry.member as member_id, entry.ordinality
          from public.posts as post
          cross join lateral unnest(coalesce(post.allowed_commenters, '{}'::uuid[]))
            with ordinality as entry(member, ordinality)
          where post.id = p_post_id
            and post.user_id = auth.uid()
        ) as filtered
        where not aani_internal.aani_account_hidden_by_admin(filtered.member_id)
      $fn$;
    $q$;
    execute 'revoke all on function public.aani_get_allowed_commenters__suspended_impl(uuid)
      from public, anon, authenticated';
  else
    execute $q$
      create or replace function public.aani_get_allowed_commenters(p_post_id uuid)
      returns uuid[]
      language sql
      stable
      security definer
      set search_path = public, pg_temp
      as $fn$
        select coalesce(
          array_agg(filtered.member_id order by filtered.ordinality),
          '{}'::uuid[]
        )
        from (
          select entry.member as member_id, entry.ordinality
          from public.posts as post
          cross join lateral unnest(coalesce(post.allowed_commenters, '{}'::uuid[]))
            with ordinality as entry(member, ordinality)
          where post.id = p_post_id
            and post.user_id = auth.uid()
        ) as filtered
        where not aani_internal.aani_account_hidden_by_admin(filtered.member_id)
      $fn$;
    $q$;
    execute 'revoke all on function public.aani_get_allowed_commenters(uuid)
      from public, anon, authenticated';
    execute 'grant execute on function public.aani_get_allowed_commenters(uuid) to authenticated';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 5) مسارات SECURITY DEFINER المكمّلة: المنشور المخفي لا يُسأل عنه غيره
--    (تعليقاته وتفاعلاته وقصته)، ولا يظهر الحساب المخفي في قوائم أخرى.
-- ---------------------------------------------------------------------
create or replace function public.aani_can_view_post_comments(p_post_id uuid, p_viewer_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.posts as post
    join public.profiles as owner on owner.id = post.user_id
    where post.id = p_post_id
      and p_viewer_id = auth.uid()
      and (
        post.user_id = p_viewer_id
        or (
          not post.hide_comments
          and coalesce(post.visibility, 'public') <> 'private'
          and not aani_internal.aani_account_hidden_by_admin(post.user_id)
          and (
            not owner.is_private
            or exists (
              select 1
              from public.follows as accepted
              where accepted.follower_id = p_viewer_id
                and accepted.following_id = post.user_id
            )
          )
          and not public.aani_blocks_exist(p_viewer_id, post.user_id)
          and not public.aani_blocks_exist(post.user_id, p_viewer_id)
        )
      )
  );
$$;
revoke all on function public.aani_can_view_post_comments(uuid, uuid) from public, anon;
grant execute on function public.aani_can_view_post_comments(uuid, uuid) to authenticated;

create or replace function public.aani_can_comment_on_post(p_post_id uuid, p_commenter_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.posts as post
    join public.profiles as owner on owner.id = post.user_id
    where post.id = p_post_id
      and coalesce(post.comments_disabled, false) = false
      and (p_commenter_id = auth.uid() or auth.uid() is null)
      and (
        post.user_id = p_commenter_id
        or (
          coalesce(post.visibility, 'public') <> 'private'
          and not post.hide_comments
          and not aani_internal.aani_account_hidden_by_admin(post.user_id)
          and (
            not owner.is_private
            or exists (
              select 1
              from public.follows as accepted
              where accepted.follower_id = p_commenter_id
                and accepted.following_id = post.user_id
            )
          )
          and not public.aani_blocks_exist(p_commenter_id, post.user_id)
          and not public.aani_blocks_exist(post.user_id, p_commenter_id)
          and (
            coalesce(post.comment_privacy, 'public') = 'public'
            or (
              post.comment_privacy = 'followers'
              and exists (
                select 1
                from public.follows as follower
                where follower.follower_id = p_commenter_id
                  and follower.following_id = post.user_id
              )
            )
          )
        )
      )
  );
$$;
revoke all on function public.aani_can_comment_on_post(uuid, uuid) from public, anon;
grant execute on function public.aani_can_comment_on_post(uuid, uuid) to authenticated;

create or replace function public.aani_can_view_profile_highlight(
  p_owner_id uuid,
  p_is_close_friends boolean
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and (
      p_owner_id = (select auth.uid())
      or (
        not aani_internal.aani_account_hidden_by_admin(p_owner_id)
        and not public.aani_blocks_exist(p_owner_id, (select auth.uid()))
        and not public.aani_blocks_exist((select auth.uid()), p_owner_id)
        and exists (
          select 1
          from public.profiles as owner
          where owner.id = p_owner_id
            and (
              not owner.is_private
              or exists (
                select 1
                from public.follows as accepted
                where accepted.follower_id = (select auth.uid())
                  and accepted.following_id = p_owner_id
              )
            )
        )
        and (
          not coalesce(p_is_close_friends, false)
          or (
            public.aani_is_mutual_follow(p_owner_id, (select auth.uid()))
            and exists (
              select 1
              from public.close_friends as listed
              where listed.user_id = p_owner_id
                and listed.friend_id = (select auth.uid())
            )
          )
        )
      )
    );
$$;
revoke all on function public.aani_can_view_profile_highlight(uuid, boolean) from public, anon;
grant execute on function public.aani_can_view_profile_highlight(uuid, boolean) to authenticated;

-- قصة الحساب المخفي لا تُرى لغيره (نفس الفروع وسلوك الجميع كما هو).
create or replace function public.aani_can_view_story(p_story_id uuid, p_viewer_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_result boolean;
begin
  -- aani-guard:viewer-identity — لا يُسمح بفحص الصلاحية إلا لهوية المستدعي نفسه
  if p_viewer_id is not null and p_viewer_id is distinct from v_actor then
    raise exception 'Story visibility can only be evaluated for the authenticated viewer'
      using errcode = '42501';
  end if;

  with recursive story_chain (
    id,
    user_id,
    is_close_friends,
    original_story_id,
    media_url,
    media_type,
    created_at,
    expires_at,
    share_type,
    parent_link_valid,
    audience
  ) as (
    select
      story.id,
      story.user_id,
      story.is_close_friends,
      story.original_story_id,
      story.media_url,
      story.media_type,
      story.created_at,
      story.expires_at,
      story.share_type,
      true,
      coalesce(
        nullif(to_jsonb(story) ->> 'audience', ''),
        case when story.is_close_friends then 'close_friends' else 'all' end
      )
    from public.stories as story
    where story.id = p_story_id

    union all

    select
      original.id,
      original.user_id,
      original.is_close_friends,
      original.original_story_id,
      original.media_url,
      original.media_type,
      original.created_at,
      original.expires_at,
      original.share_type,
      (
        child.share_type = 'reshare'
        and child.media_url is not distinct from original.media_url
        and child.media_type = original.media_type
      ),
      coalesce(
        nullif(to_jsonb(original) ->> 'audience', ''),
        case when original.is_close_friends then 'close_friends' else 'all' end
      )
    from public.stories as original
    join story_chain as child on child.original_story_id = original.id
  )
  select
    p_viewer_id is not null
    and exists (select 1 from story_chain where id = p_story_id)
    and not exists (
      select 1
      from story_chain as story
      join public.profiles as owner on owner.id = story.user_id
      where story.created_at < now() - interval '24 hours'
        or story.created_at > now() + interval '5 minutes'
        or story.expires_at <= now()
        or story.expires_at > story.created_at + interval '24 hours'
        or not story.parent_link_valid
        or (
          story.user_id <> p_viewer_id
          and (
            aani_internal.aani_account_hidden_by_admin(story.user_id)
            or exists (
              select 1 from public.user_blocks as blocked
              where (
                blocked.blocker_id = story.user_id
                and coalesce(
                  to_jsonb(blocked) ->> 'blocked_user_id',
                  to_jsonb(blocked) ->> 'blocked_id'
                ) = p_viewer_id::text
              )
              or (
                blocked.blocker_id = p_viewer_id
                and coalesce(
                  to_jsonb(blocked) ->> 'blocked_user_id',
                  to_jsonb(blocked) ->> 'blocked_id'
                ) = story.user_id::text
              )
            )
            or (owner.is_private and not exists (
              select 1
              from public.follows as accepted
              where accepted.follower_id = p_viewer_id
                and accepted.following_id = story.user_id
            ))
            or (
              story.is_close_friends
              and not exists (
                select 1
                from public.close_friends as listed
                where listed.user_id = story.user_id
                  and listed.friend_id = p_viewer_id
                  and public.aani_is_mutual_follow(p_viewer_id, story.user_id)
              )
            )
            or (
              not story.is_close_friends
              and case lower(coalesce(story.audience, 'all'))
                when 'all' then false
                when 'public' then false
                when 'close_friends' then not exists (
                  select 1
                  from public.close_friends as listed
                  where listed.user_id = story.user_id
                    and listed.friend_id = p_viewer_id
                    and public.aani_is_mutual_follow(p_viewer_id, story.user_id)
                )
                when 'followers' then not exists (
                  select 1
                  from public.follows as accepted
                  where accepted.follower_id = p_viewer_id
                    and accepted.following_id = story.user_id
                )
                else true
              end
            )
          )
        )
    )
  into v_result;

  return coalesce(v_result, false);
end;
$$;
revoke all on function public.aani_can_view_story(uuid, uuid) from public, anon;
grant execute on function public.aani_can_view_story(uuid, uuid) to authenticated;
grant execute on function public.aani_can_view_story(uuid, uuid) to service_role;

-- ---------------------------------------------------------------------
-- 6) زيارات الملف الشخصي: الحساب المخفي لا يظهر زائراً ولا تُسجَّل زيارته.
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('public.profile_visits') is null then
    return;
  end if;

  execute 'drop policy if exists aani_profile_visits_owner_select on public.profile_visits';
  execute $policy$
    create policy aani_profile_visits_owner_select on public.profile_visits
      for select to authenticated
      using (
        profile_owner_id = auth.uid()
        and public._aani_profile_visitors_allowed()
        and not public.aani_profile_blocked_for_viewer(visitor_id)
        and public.aani_account_profile_visible(visitor_id)
        and not aani_internal.aani_account_hidden_by_admin(visitor_id)
      )
  $policy$;
end
$$;

create or replace function public.aani_record_profile_visit(p_profile_owner_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_visitor uuid := auth.uid();
  v_last timestamptz;
begin
  if v_visitor is null then
    return jsonb_build_object('ok', false, 'error', 'الجلسة غير موثقة: لا تُسجَّل زيارة.');
  end if;
  if p_profile_owner_id is null then
    return jsonb_build_object('ok', false, 'error', 'صاحب الملف غير محدد.');
  end if;
  if p_profile_owner_id = v_visitor then
    -- لا تُسجَّل زيارة المستخدم لملفه الشخصي.
    return jsonb_build_object('ok', false, 'error', 'لا تُسجَّل زيارة الملف الشخصي لصاحبه.');
  end if;
  if not exists (select 1 from public.profiles p where p.id = p_profile_owner_id) then
    return jsonb_build_object('ok', false, 'error', 'الملف الشخصي غير موجود.');
  end if;
  -- الحساب المخفي إدارياً لا يُسجَّل زائراً (فلا يُكشف إخفاؤه بقائمة الزوار).
  if aani_internal.aani_account_hidden_by_admin(v_visitor) then
    return jsonb_build_object('ok', false, 'error', 'الملف غير مرئي لهذا الزائر.');
  end if;
  -- احترام الحظر: صاحب الملف الذي حظر الزائر لا يُسجَّل فتحه (ملفه غير مرئي أصلاً).
  if public.aani_blocks_exist(p_profile_owner_id, v_visitor) then
    return jsonb_build_object('ok', false, 'error', 'الملف غير مرئي لهذا الزائر.');
  end if;
  -- احترام قيود ظهور الملفات الشخصية القائمة (حساب معطّل/غير مرئي).
  if not public.aani_account_profile_visible(p_profile_owner_id) then
    return jsonb_build_object('ok', false, 'error', 'الملف غير مرئي لهذا الزائر.');
  end if;

  insert into public.profile_visits
    (profile_owner_id, visitor_id, last_visited_at, visit_count, created_at)
  values
    (p_profile_owner_id, v_visitor, now(), 1, now())
  on conflict (profile_owner_id, visitor_id) do update
    set last_visited_at = now(),
        visit_count = public.profile_visits.visit_count + 1
  returning last_visited_at into v_last;

  return jsonb_build_object('ok', true, 'lastVisitedAt', v_last);
end;
$$;
revoke all on function public.aani_record_profile_visit(uuid) from public, anon;
grant execute on function public.aani_record_profile_visit(uuid) to authenticated;

create or replace function public.aani_profile_visitors(
  p_limit integer,
  p_offset integer
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_limit integer := least(greatest(coalesce(p_limit, 30), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_total bigint := 0;
  v_rows jsonb := '[]'::jsonb;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'الجلسة غير موثقة.');
  end if;
  if not public._aani_profile_visitors_allowed() then
    return jsonb_build_object('ok', false, 'error', 'لا تملك صلاحية عرض زوار الملف.');
  end if;

  with eligible as (
    select
      v.visitor_id,
      v.last_visited_at,
      v.visit_count,
      p.username,
      p.full_name,
      p.display_name,
      p.avatar_url,
      coalesce(p.is_private, false) as is_private,
      coalesce(p.is_verified, false) as is_verified
    from public.profile_visits v
    join public.profiles p on p.id = v.visitor_id
    where v.profile_owner_id = v_uid
      and v.visitor_id <> v_uid
      -- لا كشف لحساب حظر صاحب الملف (وفق اتجاه سياسة الحظر)، ولا لملف غير مرئي،
      -- ولا لحساب مخفي إدارياً.
      and not public.aani_profile_blocked_for_viewer(v.visitor_id)
      and public.aani_account_profile_visible(v.visitor_id)
      and not aani_internal.aani_account_hidden_by_admin(v.visitor_id)
  ),
  ordered as (
    select
      e.*,
      row_number() over (order by e.last_visited_at desc, e.visitor_id asc) as rn,
      count(*) over () as total
    from eligible e
  )
  select
    coalesce(max(o.total), 0),
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'userId', o.visitor_id,
          'username', o.username,
          'fullName', o.full_name,
          'displayName', o.display_name,
          'avatarUrl', o.avatar_url,
          'isPrivate', o.is_private,
          'isVerified', o.is_verified,
          'lastVisitedAt', o.last_visited_at,
          'visitCount', o.visit_count,
          'isFollowing', exists (
            select 1 from public.follows f
            where f.follower_id = v_uid and f.following_id = o.visitor_id
          ),
          'followsMe', exists (
            select 1 from public.follows f
            where f.follower_id = o.visitor_id and f.following_id = v_uid
          ),
          'requestPending', exists (
            select 1 from public.follow_requests r
            where r.requester_id = v_uid and r.recipient_id = o.visitor_id
          )
        ) order by o.rn
      ) filter (where o.rn > v_offset and o.rn <= v_offset + v_limit),
      '[]'::jsonb
    )
    into v_total, v_rows
  from ordered o;

  return jsonb_build_object(
    'ok', true,
    'total', v_total,
    'limit', v_limit,
    'offset', v_offset,
    'rows', v_rows
  );
end;
$$;
revoke all on function public.aani_profile_visitors(integer, integer) from public, anon;
grant execute on function public.aani_profile_visitors(integer, integer) to authenticated;

-- ---------------------------------------------------------------------
-- 7) الشعبية: عدد شعبية الحساب المخفي لا يُكشف لغير صاحبه (نفس عقد الدالة،
--    ونفس سلوك غلاف فحص التعطيل: تُعاد تعريف النسخة الداخلية حين يوجد الغلاف).
-- ---------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.aani_user_popularity__suspended_impl(uuid)') is not null then
    execute $q$
      create or replace function public.aani_user_popularity__suspended_impl(p_user_id uuid)
      returns integer
      language sql
      stable
      security definer
      set search_path = ''
      as $fn$
        select case
          when auth.uid() is not null
            and auth.uid() is distinct from p_user_id
            and aani_internal.aani_account_hidden_by_admin(p_user_id)
            then 0
          else (
            select coalesce(sum(gt.popularity_points), 0)::integer
            from public.gift_transactions gt
            where gt.recipient_id = p_user_id
          )
        end;
      $fn$;
    $q$;
    execute 'revoke all on function public.aani_user_popularity__suspended_impl(uuid)
      from public, anon, authenticated';
  else
    execute $q$
      create or replace function public.aani_user_popularity(p_user_id uuid)
      returns integer
      language sql
      stable
      security definer
      set search_path = ''
      as $fn$
        select case
          when auth.uid() is not null
            and auth.uid() is distinct from p_user_id
            and aani_internal.aani_account_hidden_by_admin(p_user_id)
            then 0
          else (
            select coalesce(sum(gt.popularity_points), 0)::integer
            from public.gift_transactions gt
            where gt.recipient_id = p_user_id
          )
        end;
      $fn$;
    $q$;
    execute 'revoke all on function public.aani_user_popularity(uuid) from public, anon';
    execute 'grant execute on function public.aani_user_popularity(uuid) to authenticated';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 8) تحقق داخلي: الصلاحيات والسياسات والدوال المحدّثة
-- ---------------------------------------------------------------------
do $$
declare
  v_spec record;
  v_proc record;
  v_policy record;
  v_source text;
begin
  -- بوابات الوسائط
  if has_function_privilege('authenticated', 'public.aani_can_read_media_object(text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.aani_can_read_media_object_gated(text)', 'EXECUTE') then
    raise exception 'ASSERT: the legacy media gates must not be executable by authenticated';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_can_read_media_object_visible(text)', 'EXECUTE') then
    raise exception 'ASSERT: authenticated must keep executing the final media gate';
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    if has_function_privilege('anon', 'public.aani_can_read_media_object(text)', 'EXECUTE')
       or has_function_privilege('anon', 'public.aani_can_read_media_object_gated(text)', 'EXECUTE') then
      raise exception 'ASSERT: anon must not execute the legacy media gates';
    end if;
  end if;
  if to_regclass('storage.objects') is not null then
    for v_policy in
      select schemaname, tablename, policyname
      from pg_policies
      where schemaname = 'storage'
        and tablename = 'objects'
        and (
          coalesce(qual, '') ~ 'aani_can_read_media_object(_gated)?\s*\('
          or coalesce(with_check, '') ~ 'aani_can_read_media_object(_gated)?\s*\('
        )
    loop
      raise exception 'ASSERT: storage policy % still calls a legacy media gate', v_policy.policyname;
    end loop;
    if not exists (
      select 1 from pg_policies
      where schemaname = 'storage' and tablename = 'objects'
        and policyname = 'Aani media is readable by signed-in users'
        and coalesce(qual, '') like '%aani_can_read_media_object_visible%'
    ) then
      raise exception 'ASSERT: the storage read policy must use the final media gate';
    end if;
    if not exists (
      select 1 from pg_policies
      where schemaname = 'storage' and tablename = 'objects'
        and policyname = 'aani_media_objects_read_guard'
        and permissive = 'RESTRICTIVE'
        and coalesce(qual, '') like '%aani_can_read_media_object_visible%'
    ) then
      raise exception 'ASSERT: the storage restrictive read guard must use the final media gate';
    end if;
  end if;

  -- حارس المكالمات الداخلي وصلاحياته
  if not has_function_privilege(
       'authenticated', 'aani_internal.aani_call_session_readable(text,uuid)', 'EXECUTE'
     ) then
    raise exception 'ASSERT: authenticated must execute the internal call session helper';
  end if;
  if has_function_privilege(
       'service_role', 'aani_internal.aani_call_session_readable(text,uuid)', 'EXECUTE'
     ) and not has_schema_privilege('service_role', 'aani_internal', 'USAGE') then
    raise exception 'ASSERT: the internal call session helper must not be exposed to service_role';
  end if;
  for v_spec in
    select * from (values
      ('public.call_sessions', 'aani_hidden_call_session_guard'),
      ('public.call_ice_candidates', 'aani_hidden_call_ice_guard')
    ) as spec(tbl, policy_name)
  loop
    select * into v_policy
    from pg_policies
    where schemaname = 'public'
      and tablename = split_part(v_spec.tbl, '.', 2)
      and policyname = v_spec.policy_name;
    if not found then
      raise exception 'ASSERT: % is missing on %', v_spec.policy_name, v_spec.tbl;
    end if;
    if v_policy.permissive is distinct from 'RESTRICTIVE' or v_policy.cmd is distinct from 'SELECT' then
      raise exception 'ASSERT: % on % must be a restrictive select policy', v_spec.policy_name, v_spec.tbl;
    end if;
    if position('aani_account_hidden_by_admin' in coalesce(v_policy.qual, '')) = 0
       and position('aani_call_session_readable' in coalesce(v_policy.qual, '')) = 0 then
      raise exception 'ASSERT: % on % must apply the hidden account rule', v_spec.policy_name, v_spec.tbl;
    end if;
  end loop;

  -- الدوال المحدّثة تحمل شرط الإخفاء وتبقى SECURITY DEFINER بلا search_path مفتوح.
  -- الدالتان المغلَّفتان بغلاف فحص التعطيل تُفحص نسختهما الداخلية (المنفِّذة فعلياً)
  -- حين يوجد الغلاف، وإلا فالدالة نفسها.
  for v_spec in
    select * from (values
      ('public.aani_create_call_session(text,uuid,text,jsonb,text,text,text)', null),
      ('public.aani_accept_call_session(text,jsonb)', null),
      ('public.aani_add_call_ice_candidate(text,jsonb,boolean)', null),
      ('public.aani_list_call_ice_candidates(text)', null),
      ('public.aani_ringing_ack_call_session(text)', null),
      ('public.aani_get_active_call_session()', null),
      ('public.aani_enqueue_call_session_push()', null),
      ('public.aani_send_call_signal(uuid,jsonb)', null),
      ('public.aani_get_blocked_user_ids()', null),
      ('public.aani_list_blocked_users()', null),
      ('public.aani_get_allowed_commenters(uuid)', 'public.aani_get_allowed_commenters__suspended_impl(uuid)'),
      ('public.aani_can_view_post_comments(uuid,uuid)', null),
      ('public.aani_can_comment_on_post(uuid,uuid)', null),
      ('public.aani_can_view_profile_highlight(uuid,boolean)', null),
      ('public.aani_can_view_story(uuid,uuid)', null),
      ('public.aani_record_profile_visit(uuid)', null),
      ('public.aani_profile_visitors(integer,integer)', null),
      ('public.aani_user_popularity(uuid)', 'public.aani_user_popularity__suspended_impl(uuid)')
    ) as spec(fn, impl_fn)
  loop
    if to_regprocedure(v_spec.fn) is null then
      raise exception 'ASSERT: % is missing', v_spec.fn;
    end if;
    select proc.prosecdef, proc.proconfig, proc.prosrc into v_proc
    from pg_proc as proc
    where proc.oid = to_regprocedure(v_spec.fn);
    if v_proc.prosecdef is not true then
      raise exception 'ASSERT: % must be SECURITY DEFINER', v_spec.fn;
    end if;
    v_source := coalesce(v_proc.prosrc, '');
    if v_spec.impl_fn is not null and to_regprocedure(v_spec.impl_fn) is not null then
      select proc.prosrc into v_source
      from pg_proc as proc
      where proc.oid = to_regprocedure(v_spec.impl_fn);
    end if;
    if position('aani_account_hidden_by_admin' in coalesce(v_source, '')) = 0
       and position('aani_call_session_readable' in coalesce(v_source, '')) = 0 then
      raise exception 'ASSERT: % must apply the hidden account rule', v_spec.fn;
    end if;
  end loop;

  -- الإخفاء يُنهي الجلسات النشطة ويلغي أحداث Push المعلّقة (في المعاملة نفسها).
  select proc.prosrc into v_source
  from pg_proc as proc
  where proc.oid = 'public.aani_admin_hide_account(uuid)'::regprocedure;
  if position('public.call_sessions' in coalesce(v_source, '')) = 0
     or position('ended_reason' in coalesce(v_source, '')) = 0 then
    raise exception 'ASSERT: hiding an account must end its active call sessions';
  end if;
  if position('public.notification_outbox' in coalesce(v_source, '')) = 0 then
    raise exception 'ASSERT: hiding an account must cancel its pending call pushes';
  end if;

  -- المشغّل ما زال موجوداً ولا مشغّل تعطيل جديد.
  if not exists (
    select 1 from pg_trigger
    where tgrelid = 'public.call_sessions'::regclass
      and tgname = 'aani_enqueue_call_session_push'
      and not tgisinternal
  ) then
    raise exception 'ASSERT: the call push trigger is missing';
  end if;

  -- aani_enqueue_call_session_push ما زالت تحفظ الحظر وإعداد الإشعارات.
  if position(
    'notification_settings'
    in coalesce((
      select proc.prosrc from pg_proc as proc
      where proc.oid = 'public.aani_enqueue_call_session_push()'::regprocedure
    ), '')
  ) = 0 then
    raise exception 'ASSERT: the call push trigger must keep the notification setting rule';
  end if;
end
$$;

notify pgrst, 'reload schema';

commit;
