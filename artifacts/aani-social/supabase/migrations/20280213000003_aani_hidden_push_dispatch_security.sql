-- =====================================================================
-- Aani Social — إغلاق سباق Push عند إخفاء الحساب: بوابة تفويض خادمية
-- الإصدار: 20280213000003
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على الإنتاج من هذه المهمة.
--
-- ترحيل تصحيحي جديد فوق 20280213000002. لا يغيّر أي ترحيل تاريخي، ولا
-- aani_enqueue_push_outbox ولا مشغّل إنشاء الإشعارات، ولا منطق الإشعارات
-- العادية أو إشعارات الإدارة العامة أو الرسائل.
--
-- المشكلة: كان عامل Push يحجز المهمة ثم يجهّز صفوف التسليم ويقرؤها ثم يرسل
-- إلى FCM بلا تحقق خادمي أخير. فإذا أخفى المدير أحد طرفي المكالمة في أي لحظة
-- بين الحجز والإرسال، وصل إشعار مكالمة حساب مخفي إلى الجهاز. والمسار الثاني:
-- aani_ensure_notification_deliveries كانت تنشئ صفوف تسليم لمهمة أُلغيت للتوّ.
--
-- الحل:
--   1) aani_ensure_notification_deliveries تقفل صف المهمة FOR UPDATE ولا تنشئ
--      أي صف إلا إذا كانت المهمة ما زالت processing بقفل عامل صالح (نافذة
--      aani_claim_notification_outbox نفسها: دقيقتان)، وإن كانت مهمة مكالمة
--      فتتحقق من جلسة المكالمة وطرفيها من الجداول الفعلية ومن عدم إخفاء أي
--      طرف. لذلك تتسلسل مع معاملة الإخفاء: إن بدأ التجهيز قبل الإخفاء انتظرت
--      معاملة الإخفاء قفل الصف، أو العكس، فتُلغى التسليمات الناتجة في المعاملة
--      نفسها.
--   2) بوابة تفويض خادمية aani_authorize_push_dispatch(outbox, delivery, worker)
--      يستدعيها العامل قبل كل إرسال إلى جهاز. تتحقق ذرّياً (وأقفالاً) من صحة
--      المهمة والتسليم والجهاز والمستلم ومن جلسة المكالمة وطرفيها ومن الإخفاء،
--      وتُمنع إعادة التفويض لنفس الصف أثناء نافذة القفل. نجاح البوابة هو نقطة
--      بدء الإرسال: أي إخفاء يسبقه يمنع الإرسال. (طلب FCM بدأ فعلاً قبل الإخفاء
--      لا يمكن استرجاعه من مزوّد الإشعارات — حدود المعاملة بين PostgreSQL وFCM.)
--   3) aani_complete_notification_delivery وaani_complete_notification_outbox
--      لا يعدّلان صفاً ولا مهمة لم تعد processing، ولا مهمة فقدت قفلها، فلا يعيد
--      عامل قديم حالة failed (إلغاء الإخفاء) إلى pending أو sent، ولا يُنشئ
--      الإلغاء حالة قابلة للإرسال.
--   4) aani_admin_hide_account يُبقي كل ما يفعله اليوم ويضيف تصفير
--      dispatch_authorized_at على التسليمات الملغاة (توافقاً مع عمود التفويض).
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0) شروط مسبقة صريحة
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('public.notification_outbox') is null
     or to_regclass('public.notification_outbox_deliveries') is null
     or to_regclass('public.device_tokens') is null then
    raise exception 'apply the notification outbox migrations before 20280213000003';
  end if;
  if to_regclass('public.call_sessions') is null then
    raise exception 'apply 20280202000001 (call sessions) before 20280213000003';
  end if;
  if to_regprocedure('aani_internal.aani_account_hidden_by_admin(uuid)') is null then
    raise exception 'apply 20280213000001 (hidden accounts) before 20280213000003';
  end if;
  if to_regprocedure('public.aani_ensure_notification_deliveries(uuid)') is null
     -- يكفي وجود أحد توقيعي complete_notification_delivery: التوقيع القديم قبل
     -- الترحيل التصحيحي 20280213000004، أو الجديد بعده عند إعادة تطبيق هذا الترحيل.
     or (
       to_regprocedure('public.aani_complete_notification_delivery(uuid,text,text,text,boolean)') is null
       and to_regprocedure('public.aani_complete_notification_delivery(uuid,text,text,text,text,boolean)') is null
     )
     or to_regprocedure('public.aani_complete_notification_outbox(uuid,text,text,text,text,integer)') is null
     or to_regprocedure('public.aani_admin_hide_account(uuid)') is null then
    raise exception 'the push outbox and hidden account functions must exist before 20280213000003';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 1) أثر التفويض لكل صف تسليم: يمنع تفويض الصف نفسه مرتين في النافذة نفسها
--    (بلا تغيير حالة status ولا قيودها). يُصفَّر عند إعادة الصف إلى pending
--    وعند إلغاء الإخفاء للمهمة.
-- ---------------------------------------------------------------------
alter table public.notification_outbox_deliveries
  add column if not exists dispatch_authorized_at timestamptz;

comment on column public.notification_outbox_deliveries.dispatch_authorized_at is
  'وقت نجاح بوابة التفويض الخادمية لهذا الصف؛ يمنع تفويض الصف نفسه مرتين خلال نافذة قفل العامل (دقيقتان).';

-- ---------------------------------------------------------------------
-- 2) قاعدة المكالمة للتفويض: سبب منع إرسال Push مكالمة، من سجلات القاعدة وحدها.
--    يعيد '' إذا كانت المهمة صالحة للإرسال، وإلا سبباً آمناً بلا أي بيانات حساب.
-- ---------------------------------------------------------------------
create or replace function aani_internal.aani_call_push_block_reason(
  p_call_id text,
  p_sender_id text,
  p_payload_recipient_id text,
  p_recipient_user_id uuid
)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_session public.call_sessions;
begin
  if p_call_id is null or btrim(p_call_id) = '' then
    return 'call_missing';
  end if;
  if p_recipient_user_id is null then
    return 'recipient_mismatch';
  end if;

  select * into v_session
  from public.call_sessions as session
  where session.call_id = p_call_id;
  if not found then
    return 'call_missing';
  end if;

  -- المستلم في المهمة هو مستقبل المكالمة الفعلي، والمتصل هو مرسلها الفعلي.
  if v_session.recipient_id <> p_recipient_user_id then
    return 'recipient_mismatch';
  end if;
  if p_sender_id is null or btrim(p_sender_id) = ''
     or lower(btrim(p_sender_id)) <> v_session.caller_id::text then
    return 'party_mismatch';
  end if;
  -- مستلم الحمولة (إن وُجد) يجب أن يطابق مستقبل الجلسة أيضاً؛ غيابه لا يمنع
  -- الإرسال لأن مستلم المهمة نفسه تحقق أعلاه من سجل الجلسة.
  if p_payload_recipient_id is not null and btrim(p_payload_recipient_id) <> ''
     and lower(btrim(p_payload_recipient_id)) <> v_session.recipient_id::text then
    return 'party_mismatch';
  end if;

  -- أحد الطرفين مخفي إدارياً: لا إرسال لمكالمته.
  if aani_internal.aani_account_hidden_by_admin(v_session.caller_id)
     or aani_internal.aani_account_hidden_by_admin(v_session.recipient_id) then
    return 'party_hidden';
  end if;

  -- جلسة انتهت أو أُلغيت أو لم تعد نشطة.
  if v_session.status not in ('ringing', 'accepted') then
    return 'call_not_active';
  end if;

  return '';
end
$$;

comment on function aani_internal.aani_call_push_block_reason(text, text, text, uuid) is
  'سبب منع إرسال Push مكالمة (call_missing/recipient_mismatch/party_mismatch/party_hidden/call_not_active)، أو نص فارغ إذا كانت المهمة صالحة. يقرأ الجداول الفعلية ولا يثق بمدخلات العامل؛ لا يُكشف عبر PostgREST.';

revoke all on function aani_internal.aani_call_push_block_reason(text, text, text, uuid)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 3) aani_ensure_notification_deliveries: قفل صف المهمة، وعدم إنشاء أي تسليم
--    لمهمة ليست processing بقفل عامل صالح، ولا لمكالمة طرفها مخفي أو جلستها
--    غير نشطة. التوقيع ونوع الإرجاع وعقد العامل كما هي.
-- ---------------------------------------------------------------------
create or replace function public.aani_ensure_notification_deliveries(
  p_outbox_id uuid
) returns setof public.notification_outbox_deliveries
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_recipient uuid;
  v_status text;
  v_event_type text;
  v_locked_at timestamptz;
  v_locked_by text;
  v_payload jsonb;
  v_block text := '';
begin
  if p_outbox_id is null then
    raise exception 'aani_ensure_notification_deliveries: outbox id required' using errcode = '22023';
  end if;

  -- قفل صف المهمة أولاً (ترتيب الأقفال الثابت: المهمة ثم التسليم): يتسلسل مع
  -- معاملة الإخفاء التي تقفل صف الحساب ثم تُحدّث المهمة، فلا تُنشأ تسليمات
  -- لمهمة أُلغيت للتوّ.
  select task.recipient_user_id,
         task.status,
         task.event_type,
         task.locked_at,
         task.locked_by,
         task.payload
    into v_recipient, v_status, v_event_type, v_locked_at, v_locked_by, v_payload
  from public.notification_outbox as task
  where task.id = p_outbox_id
  for update;

  -- مهمة غير موجودة: لا شيء لتسليمه.
  if v_recipient is null then
    return;
  end if;

  -- لا إنشاء إلا لمهمة ما زالت قيد المعالجة بقفل عامل صالح (نافذة الحجز نفسها:
  -- دقيقتان كما في aani_claim_notification_outbox). المهمة التي أُلغيت (failed)
  -- أو أُرسلت (sent) أو انتهى قفلها لا تحصل على صفوف جديدة.
  if v_status = 'processing'
     and nullif(btrim(coalesce(v_locked_by, '')), '') is not null
     and v_locked_at is not null
     and v_locked_at >= now() - interval '2 minutes' then
    -- مهمة مكالمة: يجب أن تكون الجلسة صالحة وطرفاها غير مخفيين (من الجداول).
    if v_event_type = 'call' then
      v_block := aani_internal.aani_call_push_block_reason(
        coalesce(v_payload ->> 'call_id', ''),
        coalesce(v_payload ->> 'sender_id', ''),
        coalesce(v_payload ->> 'recipient_id', ''),
        v_recipient
      );
    end if;

    if v_block = '' then
      insert into public.notification_outbox_deliveries (
        outbox_id, device_token_id, recipient_user_id
      )
      select p_outbox_id, device.id, v_recipient
      from public.device_tokens as device
      where device.user_id = v_recipient
        and device.provider in ('fcm', 'apns', 'pushkit')
        and device.revoked_at is null
      on conflict on constraint notification_outbox_deliveries_pair_key do nothing;
    end if;
  end if;

  -- الصفوف القائمة تُعاد كما هي (لا صف جديد ولا إحياء صف منتهٍ).
  return query
  select delivery.*
  from public.notification_outbox_deliveries as delivery
  where delivery.outbox_id = p_outbox_id
  order by delivery.created_at asc, delivery.id asc;
end
$$;

revoke all on function public.aani_ensure_notification_deliveries(uuid) from public, anon, authenticated;
grant execute on function public.aani_ensure_notification_deliveries(uuid) to service_role;

-- ---------------------------------------------------------------------
-- 4) بوابة التفويض الخادمية: تُستدعى لكل صف تسليم قبل الإرسال إلى FCM.
--    service_role وحدها. لا تقبل أي دليل من العامل سوى المعرّفات واسم العامل،
--    وتقرأ المستلم والمتصل والمكالمة من السجلات الفعلية. لا تُعيد أي بيانات
--    حساب أو تفاصيل داخلية، بل allowed/reason فقط.
-- ---------------------------------------------------------------------
create or replace function public.aani_authorize_push_dispatch(
  p_outbox_id uuid,
  p_delivery_id uuid,
  p_worker text
) returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_worker text := nullif(btrim(coalesce(p_worker, '')), '');
  v_task public.notification_outbox;
  v_delivery public.notification_outbox_deliveries;
  v_device public.device_tokens;
  v_reason text := '';
begin
  if p_outbox_id is null or p_delivery_id is null then
    return jsonb_build_object('allowed', false, 'reason', 'invalid_request');
  end if;
  if v_worker is null then
    return jsonb_build_object('allowed', false, 'reason', 'worker_required');
  end if;

  -- ترتيب الأقفال الثابت: المهمة ثم التسليم (مثل ensure والإخفاء) فلا deadlock.
  select * into v_task
  from public.notification_outbox as task
  where task.id = p_outbox_id
  for update;
  if not found then
    return jsonb_build_object('allowed', false, 'reason', 'task_not_found');
  end if;

  -- المهمة ما زالت قيد المعالجة بقفل هذا العامل وما زال القفل صالحاً.
  if v_task.status <> 'processing' then
    return jsonb_build_object('allowed', false, 'reason', 'task_not_processing');
  end if;
  if v_task.locked_by is distinct from v_worker then
    return jsonb_build_object('allowed', false, 'reason', 'worker_mismatch');
  end if;
  if v_task.locked_at is null or v_task.locked_at < now() - interval '2 minutes' then
    return jsonb_build_object('allowed', false, 'reason', 'lock_expired');
  end if;

  select * into v_delivery
  from public.notification_outbox_deliveries as delivery
  where delivery.id = p_delivery_id
  for update;
  if not found then
    return jsonb_build_object('allowed', false, 'reason', 'delivery_not_found');
  end if;
  if v_delivery.outbox_id <> v_task.id then
    return jsonb_build_object('allowed', false, 'reason', 'delivery_not_for_task');
  end if;
  if v_delivery.status <> 'pending' then
    return jsonb_build_object('allowed', false, 'reason', 'delivery_not_pending');
  end if;
  if v_delivery.recipient_user_id <> v_task.recipient_user_id then
    return jsonb_build_object('allowed', false, 'reason', 'recipient_mismatch');
  end if;

  -- الجهاز ما زال صالحاً ويملكه المستلم نفسه.
  select * into v_device
  from public.device_tokens as device
  where device.id = v_delivery.device_token_id;
  if not found then
    return jsonb_build_object('allowed', false, 'reason', 'device_missing');
  end if;
  if v_device.revoked_at is not null then
    return jsonb_build_object('allowed', false, 'reason', 'device_revoked');
  end if;
  if v_device.user_id <> v_task.recipient_user_id then
    return jsonb_build_object('allowed', false, 'reason', 'device_recipient_mismatch');
  end if;

  -- مهمة مكالمة: الجلسة صالحة وطرفاها غير مخفيين (من الجداول الفعلية).
  if v_task.event_type = 'call' then
    v_reason := aani_internal.aani_call_push_block_reason(
      coalesce(v_task.payload ->> 'call_id', ''),
      coalesce(v_task.payload ->> 'sender_id', ''),
      coalesce(v_task.payload ->> 'recipient_id', ''),
      v_task.recipient_user_id
    );
    if v_reason <> '' then
      return jsonb_build_object('allowed', false, 'reason', v_reason);
    end if;
  end if;

  -- تفويض واحد لكل صف داخل نافذة القفل: يمنع إرسال الصف نفسه مرتين (عامل
  -- مكرر أو إعادة محاولة متزامنة). بعد انتهاء النافذة يُسمح من جديد.
  if v_delivery.dispatch_authorized_at is not null
     and v_delivery.dispatch_authorized_at > now() - interval '2 minutes' then
    return jsonb_build_object('allowed', false, 'reason', 'already_dispatched');
  end if;

  update public.notification_outbox_deliveries as delivery
  set dispatch_authorized_at = now(),
      updated_at = now()
  where delivery.id = p_delivery_id;

  return jsonb_build_object('allowed', true, 'reason', '');
end
$$;

comment on function public.aani_authorize_push_dispatch(uuid, uuid, text) is
  'بوابة تفويض خادمية لعامل Push: تتحقق ذرّياً من المهمة والتسليم والجهاز والمستلم وجلسة المكالمة ومن عدم إخفاء أي طرف، وتُعيد allowed/reason فقط. نجاحها نقطة بدء الإرسال. للعامل وحده (service_role).';

revoke all on function public.aani_authorize_push_dispatch(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.aani_authorize_push_dispatch(uuid, uuid, text) to service_role;

-- ---------------------------------------------------------------------
-- 5) aani_complete_notification_delivery: لا يُنهى صف إلا والمهمة الأم ما زالت
--    processing (فلا يعيد عامل قديم صفاً ألغاه الإخفاء إلى pending/sent/skipped)،
--    وتُصفَّر علامة التفويض عند إعادة الصف إلى pending. التوقيع كما هو.
-- ---------------------------------------------------------------------
create or replace function public.aani_complete_notification_delivery(
  p_delivery_id uuid,
  p_status text,
  p_error text default null,
  p_provider_message_id text default null,
  p_revoke_token boolean default false
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text := lower(btrim(coalesce(p_status, '')));
  v_outbox uuid;
  v_task_status text;
  v_device uuid;
  v_count integer := 0;
begin
  if p_delivery_id is null then
    raise exception 'aani_complete_notification_delivery: delivery id required' using errcode = '22023';
  end if;
  if v_status not in ('pending', 'sent', 'skipped', 'failed') then
    raise exception 'aani_complete_notification_delivery: unknown status %', v_status using errcode = '22023';
  end if;

  -- قفل المهمة الأم أولاً (ترتيب الأقفال الثابت: المهمة ثم التسليم).
  select delivery.outbox_id into v_outbox
  from public.notification_outbox_deliveries as delivery
  where delivery.id = p_delivery_id;
  if v_outbox is null then
    return false;
  end if;

  select task.status into v_task_status
  from public.notification_outbox as task
  where task.id = v_outbox
  for update;

  -- مهمة أُلغيت (failed) أو أُرسلت (sent) أو لم تعد قيد المعالجة: لا إنهاء.
  if v_task_status is distinct from 'processing' then
    return false;
  end if;

  update public.notification_outbox_deliveries as delivery
  set status = v_status,
      attempts = delivery.attempts + 1,
      last_error = case
        when v_status = 'sent' then null
        else nullif(left(coalesce(p_error, ''), 1000), '')
      end,
      provider_message_id = coalesce(
        nullif(btrim(coalesce(p_provider_message_id, '')), ''),
        delivery.provider_message_id
      ),
      -- العودة إلى pending تمسح sent_at: الصف لم ينجح بعد، وتُصفَّر علامة
      -- التفويض فيُسمح بمحاولة جديدة عبر البوابة.
      sent_at = case when v_status = 'sent' then now() else null end,
      dispatch_authorized_at = case when v_status = 'pending' then null else delivery.dispatch_authorized_at end,
      updated_at = now()
  where delivery.id = p_delivery_id
    and delivery.status = 'pending'
  returning delivery.device_token_id into v_device;
  get diagnostics v_count = row_count;

  if v_count = 0 then
    return false;
  end if;

  if coalesce(p_revoke_token, false) then
    update public.device_tokens as device
    set revoked_at = now(), updated_at = now()
    where device.id = v_device
      and device.revoked_at is null;
  end if;

  return true;
end
$$;

revoke all on function public.aani_complete_notification_delivery(uuid, text, text, text, boolean)
  from public, anon, authenticated;
grant execute on function public.aani_complete_notification_delivery(uuid, text, text, text, boolean)
  to service_role;

-- ---------------------------------------------------------------------
-- 6) aani_complete_notification_outbox: لا يُنهى إلا ما زال processing ومقفولاً
--    بهذا العامل بقفل صالح، فلا يُنهي عامل قديم مهمة أُلغيت أو أُعيد حجزها.
-- ---------------------------------------------------------------------
create or replace function public.aani_complete_notification_outbox(
  p_id uuid,
  p_status text,
  p_worker text,
  p_error text default null,
  p_provider_message_id text default null,
  p_retry_delay_seconds integer default null
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text := lower(btrim(coalesce(p_status, '')));
  v_worker text := nullif(btrim(coalesce(p_worker, '')), '');
  v_delay integer := coalesce(p_retry_delay_seconds, 0);
  v_count integer := 0;
begin
  if v_worker is null then
    raise exception 'aani_complete_notification_outbox: worker name required' using errcode = '42501';
  end if;
  if v_status not in ('sent', 'failed', 'pending') then
    raise exception 'aani_complete_notification_outbox: unknown status %', v_status using errcode = '22023';
  end if;
  if v_delay < 0 then
    v_delay := 0;
  elsif v_delay > 86400 then
    v_delay := 86400;
  end if;

  update public.notification_outbox as task
  set status = case
        when v_status = 'sent' then 'sent'
        when v_status = 'pending' then 'pending'
        when v_delay > 0 then 'pending'
        else 'failed'
      end,
      sent_at = case when v_status = 'sent' then now() else task.sent_at end,
      available_at = case
        when v_status = 'sent' then task.available_at
        when v_delay > 0 then now() + make_interval(secs => v_delay)
        else task.available_at
      end,
      locked_at = null,
      locked_by = null,
      last_error = case
        when v_status = 'sent' then null
        else left(coalesce(p_error, ''), 1000)
      end,
      provider_message_id = coalesce(nullif(btrim(coalesce(p_provider_message_id, '')), ''), task.provider_message_id)
  where task.id = p_id
    -- لا إنهاء لمهمة غير محجوزة، ولا لمهمة يحمل قفلها عامل آخر، ولا لقفل انتهى.
    and task.status = 'processing'
    and task.locked_by = v_worker
    and task.locked_at is not null
    and task.locked_at >= now() - interval '2 minutes';
  get diagnostics v_count = row_count;
  return v_count > 0;
end
$$;

revoke all on function public.aani_complete_notification_outbox(uuid, text, text, text, text, integer)
  from public, anon, authenticated;
grant execute on function public.aani_complete_notification_outbox(uuid, text, text, text, text, integer)
  to service_role;

-- ---------------------------------------------------------------------
-- 7) aani_admin_hide_account: كما في 20280213000002 مع تصفير علامة التفويض على
--    تسليمات المهام الملغاة (لا تُرسل بعد الإخفاء ولا تُفاوَض من جديد).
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
          dispatch_authorized_at = null,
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
-- 8) تحقق داخلي: الصلاحيات والأعمدة والدوال المحدّثة
-- ---------------------------------------------------------------------
do $$
declare
  v_proc record;
  v_fn text;
  v_src text;
  v_grantee record;
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'notification_outbox_deliveries'
      and column_name = 'dispatch_authorized_at'
  ) then
    raise exception 'ASSERT: notification_outbox_deliveries.dispatch_authorized_at is missing';
  end if;

  -- بوابة التفويض: SECURITY DEFINER بـsearch_path مغلق، وللعامل وحده.
  select proc.prosecdef, proc.proconfig, proc.prosrc into v_proc
  from pg_proc as proc
  where proc.oid = 'public.aani_authorize_push_dispatch(uuid,uuid,text)'::regprocedure;
  if v_proc.prosecdef is not true then
    raise exception 'ASSERT: aani_authorize_push_dispatch must be SECURITY DEFINER';
  end if;
  v_src := coalesce(v_proc.prosrc, '');
  if position('for update' in lower(v_src)) = 0 then
    raise exception 'ASSERT: the dispatch gateway must lock the task and the delivery';
  end if;
  if not exists (select 1 from unnest(coalesce(v_proc.proconfig, array[]::text[])) as cfg where cfg like 'search_path=%') then
    raise exception 'ASSERT: aani_authorize_push_dispatch must set search_path';
  end if;
  if not has_function_privilege('service_role', 'public.aani_authorize_push_dispatch(uuid,uuid,text)', 'EXECUTE') then
    raise exception 'ASSERT: service_role must execute aani_authorize_push_dispatch';
  end if;
  if has_function_privilege('authenticated', 'public.aani_authorize_push_dispatch(uuid,uuid,text)', 'EXECUTE') then
    raise exception 'ASSERT: authenticated must not execute aani_authorize_push_dispatch';
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon')
     and has_function_privilege('anon', 'public.aani_authorize_push_dispatch(uuid,uuid,text)', 'EXECUTE') then
    raise exception 'ASSERT: anon must not execute aani_authorize_push_dispatch';
  end if;
  for v_grantee in
    select acl.grantee
    from pg_proc as proc
    cross join lateral aclexplode(coalesce(proc.proacl, acldefault('f', proc.proowner))) as acl
    where proc.oid = 'public.aani_authorize_push_dispatch(uuid,uuid,text)'::regprocedure
      and acl.privilege_type = 'EXECUTE'
      and acl.grantee = 0
  loop
    raise exception 'ASSERT: PUBLIC must not execute aani_authorize_push_dispatch';
  end loop;

  -- بقية الدوال: SECURITY DEFINER، search_path مغلق، ولا تنفيذ لمستخدم عادي.
  foreach v_fn in array array[
    'public.aani_ensure_notification_deliveries(uuid)',
    'public.aani_complete_notification_delivery(uuid,text,text,text,boolean)',
    'public.aani_complete_notification_outbox(uuid,text,text,text,text,integer)',
    'public.aani_admin_hide_account(uuid)'
  ] loop
    select proc.prosecdef, proc.proconfig into v_proc
    from pg_proc as proc
    where proc.oid = v_fn::regprocedure;
    if v_proc.prosecdef is not true then
      raise exception 'ASSERT: % must be SECURITY DEFINER', v_fn;
    end if;
    if not exists (select 1 from unnest(coalesce(v_proc.proconfig, array[]::text[])) as cfg where cfg like 'search_path=%') then
      raise exception 'ASSERT: % must set search_path', v_fn;
    end if;
  end loop;
  foreach v_fn in array array[
    'public.aani_ensure_notification_deliveries(uuid)',
    'public.aani_complete_notification_delivery(uuid,text,text,text,boolean)',
    'public.aani_complete_notification_outbox(uuid,text,text,text,text,integer)'
  ] loop
    if has_function_privilege('authenticated', v_fn, 'EXECUTE')
       or (exists (select 1 from pg_roles where rolname = 'anon')
           and has_function_privilege('anon', v_fn, 'EXECUTE')) then
      raise exception 'ASSERT: % must not be executable by a client role', v_fn;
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

  -- الدالة الداخلية لسبب منع المكالمة غير مكشوفة لأي دور عميل.
  if has_function_privilege('authenticated', 'aani_internal.aani_call_push_block_reason(text,text,text,uuid)', 'EXECUTE') then
    raise exception 'ASSERT: authenticated must not execute the internal call push helper';
  end if;

  -- الحمايات الفعلية موجودة في أجسام الدوال.
  select proc.prosrc into v_src
  from pg_proc as proc
  where proc.oid = 'public.aani_ensure_notification_deliveries(uuid)'::regprocedure;
  if position('for update' in lower(coalesce(v_src, ''))) = 0
     or position('aani_call_push_block_reason' in coalesce(v_src, '')) = 0
     or position('processing' in coalesce(v_src, '')) = 0 then
    raise exception 'ASSERT: ensure deliveries must lock the task and respect processing/hidden rules';
  end if;

  select proc.prosrc into v_src
  from pg_proc as proc
  where proc.oid = 'public.aani_complete_notification_delivery(uuid,text,text,text,boolean)'::regprocedure;
  if position('public.notification_outbox' in coalesce(v_src, '')) = 0
     or position('processing' in coalesce(v_src, '')) = 0 then
    raise exception 'ASSERT: completing a delivery must verify the parent task is still processing';
  end if;

  select proc.prosrc into v_src
  from pg_proc as proc
  where proc.oid = 'public.aani_complete_notification_outbox(uuid,text,text,text,text,integer)'::regprocedure;
  if position('locked_at' in coalesce(v_src, '')) = 0
     or position('locked_by' in coalesce(v_src, '')) = 0 then
    raise exception 'ASSERT: completing the outbox must verify the worker lock';
  end if;

  select proc.prosrc into v_src
  from pg_proc as proc
  where proc.oid = 'public.aani_admin_hide_account(uuid)'::regprocedure;
  if position('public.notification_outbox' in coalesce(v_src, '')) = 0
     or position('locked_by' in coalesce(v_src, '')) = 0
     or position('dispatch_authorized_at' in coalesce(v_src, '')) = 0 then
    raise exception 'ASSERT: hiding an account must cancel its pending call pushes with their dispatch mark';
  end if;

  -- aani_enqueue_push_outbox لم تُمسّ: ما زالت موجودة وقابلة للتنفيذ كالسابق.
  if to_regprocedure('public.aani_enqueue_push_outbox()') is null then
    raise exception 'ASSERT: aani_enqueue_push_outbox() must stay in place';
  end if;
end
$$;

notify pgrst, 'reload schema';

commit;
