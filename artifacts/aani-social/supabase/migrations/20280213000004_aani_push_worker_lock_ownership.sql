-- =====================================================================
-- Aani Social — ملكية قفل العامل في إنهاء صف Push
-- الإصدار: 20280213000004
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على الإنتاج من هذه المهمة.
--
-- ترحيل تصحيحي جديد فوق 20280213000003. لا يغيّر أي ترحيل تاريخي، ولا
-- aani_enqueue_push_outbox ولا مشغّل إنشاء الإشعارات، ولا منطق الإشعارات
-- العادية أو إشعارات الإدارة العامة أو الرسائل، ولا منطق منح الأسماء المحجوزة.
--
-- المشكلة: aani_complete_notification_delivery كانت تتحقق فقط من أن المهمة الأم
-- ما زالت processing، ولا تتحقق من أن العامل المستدعي ما زال مالك القفل الحالي.
-- فإذا انتهى قفل عامل (أو أُعيد حجز المهمة لعامل آخر) بقي العامل القديم قادراً
-- على إنهاء الصفوف، ثم إنهاء المهمة. وكان اسم العامل في عامل Edge اسماً ثابتاً
-- واحداً (`push-outbox-edge`)، فلا يميّز تشغيلين متزامنين.
--
-- الحل:
--   1) إزالة التوقيع القديم aani_complete_notification_delivery(uuid,text,text,
--      text,boolean) كي لا يبقى مسار استدعاء لا يثبت ملكية القفل.
--   2) توقيع جديد يستقبل p_worker، ويقفل المهمة الأم ثم التسليم (ترتيب الأقفال
--      الثابت: notification_outbox ثم notification_outbox_deliveries)، ويشترط:
--      المهمة processing، وlocked_by = p_worker حرفياً، وlocked_at داخل نافذة
--      القفل الفعلية (دقيقتان)، والتسليم تابع للمهمة وما زال pending، ووجود
--      تفويض خادمي سابق (dispatch_authorized_at) لكل إنهاء ناتج عن إرسال فعلي
--      (يُستثنى فقط skipped بسبب device_missing لأنه لا يرسل).
--   3) الصلاحيات كما هي: SECURITY DEFINER، search_path مغلق، EXECUTE لـ
--      service_role وحده، مسحوب من public وanon وauthenticated.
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
    raise exception 'apply the notification outbox migrations before 20280213000004';
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'notification_outbox_deliveries'
      and column_name = 'dispatch_authorized_at'
  ) then
    raise exception 'apply 20280213000003 (dispatch authorization) before 20280213000004';
  end if;
  if to_regprocedure('public.aani_ensure_notification_deliveries(uuid)') is null
     or to_regprocedure('public.aani_authorize_push_dispatch(uuid,uuid,text)') is null
     or to_regprocedure('public.aani_complete_notification_outbox(uuid,text,text,text,text,integer)') is null
     or to_regprocedure('public.aani_admin_hide_account(uuid)') is null then
    raise exception 'the push dispatch gateway and hidden account functions must exist before 20280213000004';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 1) إزالة التوقيع القديم بلا CASCADE: لا يبقى overload قديم قابل للاستدعاء
--    من دون إثبات ملكية القفل.
-- ---------------------------------------------------------------------
drop function if exists public.aani_complete_notification_delivery(uuid, text, text, text, boolean);

-- ---------------------------------------------------------------------
-- 2) aani_complete_notification_delivery(p_delivery_id, p_worker, p_status, ...)
--    لا يُنهى صف إلا والمهمة الأم ما زالت processing بقفل صالح يملكه هذا العامل
--    حرفياً، ولا يُنهى إرسال فعلي بلا تفويض خادمي سابق.
-- ---------------------------------------------------------------------
create or replace function public.aani_complete_notification_delivery(
  p_delivery_id uuid,
  p_worker text,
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
  v_worker text := nullif(btrim(coalesce(p_worker, '')), '');
  v_outbox uuid;
  v_task_status text;
  v_task_locked_by text;
  v_task_locked_at timestamptz;
  v_delivery_outbox uuid;
  v_delivery_status text;
  v_delivery_authorized timestamptz;
  v_device uuid;
  v_count integer := 0;
begin
  -- 1) رفض معرّف التسليم الفارغ.
  if p_delivery_id is null then
    raise exception 'aani_complete_notification_delivery: delivery id required' using errcode = '22023';
  end if;
  -- 2) رفض اسم العامل الفارغ.
  if v_worker is null then
    raise exception 'aani_complete_notification_delivery: worker name required' using errcode = '22023';
  end if;
  -- 3) الحالة ضمن الحالات المعتمدة.
  if v_status not in ('pending', 'sent', 'skipped', 'failed') then
    raise exception 'aani_complete_notification_delivery: unknown status %', v_status using errcode = '22023';
  end if;

  -- 4-5) قراءة معرّف المهمة الأم من صف التسليم؛ لا صف = false.
  select delivery.outbox_id into v_outbox
  from public.notification_outbox_deliveries as delivery
  where delivery.id = p_delivery_id;
  if v_outbox is null then
    return false;
  end if;

  -- 6) قفل المهمة الأم أولاً (ترتيب الأقفال الثابت: المهمة ثم التسليم).
  select task.status, task.locked_by, task.locked_at
    into v_task_status, v_task_locked_by, v_task_locked_at
  from public.notification_outbox as task
  where task.id = v_outbox
  for update;

  -- 7-10) المهمة ما زالت processing، والقفل مملوك لهذا العامل حرفياً وما زال
  -- داخل نافذة القفل الفعلية (دقيقتان كما في aani_claim_notification_outbox).
  -- أي إخفاق يعيد false بلا أي تعديل على التسليم.
  if v_task_status is distinct from 'processing' then
    return false;
  end if;
  if v_task_locked_by is distinct from v_worker then
    return false;
  end if;
  if v_task_locked_at is null or v_task_locked_at < now() - interval '2 minutes' then
    return false;
  end if;

  -- 11) قفل صف التسليم نفسه بعد المهمة.
  select delivery.outbox_id, delivery.status, delivery.dispatch_authorized_at
    into v_delivery_outbox, v_delivery_status, v_delivery_authorized
  from public.notification_outbox_deliveries as delivery
  where delivery.id = p_delivery_id
  for update;

  -- 12) التسليم ما زال تابعاً للمهمة نفسها وما زال pending.
  if v_delivery_outbox is distinct from v_outbox
     or v_delivery_status is distinct from 'pending' then
    return false;
  end if;

  -- 13-14) لا إنهاء لإرسال فعلي بلا تفويض خادمي سابق؛ يُستثنى فقط skipped بسبب
  -- device_missing لأنه لا ينفّذ إرسالاً، لكنه يظل مشروطاً بملكية القفل أعلاه.
  if not (v_status = 'skipped' and lower(btrim(coalesce(p_error, ''))) = 'device_missing') then
    if v_delivery_authorized is null then
      return false;
    end if;
  end if;

  -- 15-17) تحديث الحالة والعدادات والحقول وفق السلوك الأصلي: العودة إلى pending
  -- تُصفّر علامة التفويض، والنجاح يسجّل sent_at.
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
      sent_at = case when v_status = 'sent' then now() else null end,
      dispatch_authorized_at = case
        when v_status = 'pending' then null
        else delivery.dispatch_authorized_at
      end,
      updated_at = now()
  where delivery.id = p_delivery_id
    and delivery.outbox_id = v_outbox
    and delivery.status = 'pending'
  returning delivery.device_token_id into v_device;
  get diagnostics v_count = row_count;

  if v_count = 0 then
    return false;
  end if;

  -- 18) إلغاء الرمز غير الصالح كما كان (بلا حذف سجل الجهاز).
  if coalesce(p_revoke_token, false) then
    update public.device_tokens as device
    set revoked_at = now(), updated_at = now()
    where device.id = v_device
      and device.revoked_at is null;
  end if;

  -- 19) true فقط إذا تم تحديث صف واحد فعلاً.
  return true;
end
$$;

comment on function public.aani_complete_notification_delivery(uuid, text, text, text, text, boolean) is
  'إنهاء صف تسليم Push من العامل: يشترط أن المهمة الأم ما زالت processing بقفل صالح يملكه p_worker حرفياً، وأن الصف ما زال pending، ووجود تفويض خادمي سابق (عدا skipped بسبب device_missing). true فقط عند تحديث صف واحد.';

revoke all on function public.aani_complete_notification_delivery(uuid, text, text, text, text, boolean)
  from public, anon, authenticated;
grant execute on function public.aani_complete_notification_delivery(uuid, text, text, text, text, boolean)
  to service_role;

-- ---------------------------------------------------------------------
-- 3) تحقق داخلي: التوقيع القديم اختفى، والجديد موجود بصلاحياته وحماياته
-- ---------------------------------------------------------------------
do $$
declare
  v_proc record;
  v_src text;
  v_grantee record;
  v_overloads integer;
begin
  -- التوقيع القديم لم يبق له وجود.
  if to_regprocedure('public.aani_complete_notification_delivery(uuid,text,text,text,boolean)') is not null then
    raise exception 'ASSERT: the old aani_complete_notification_delivery signature must be dropped';
  end if;

  -- التوقيع الجديد موجود، وهو الوحيد بهذا الاسم (لا overload قديم).
  select proc.prosecdef, proc.proconfig, proc.prosrc into v_proc
  from pg_proc as proc
  where proc.oid = 'public.aani_complete_notification_delivery(uuid,text,text,text,text,boolean)'::regprocedure;
  if v_proc.prosecdef is not true then
    raise exception 'ASSERT: aani_complete_notification_delivery must be SECURITY DEFINER';
  end if;
  if not exists (
    select 1 from unnest(coalesce(v_proc.proconfig, array[]::text[])) as cfg
    where cfg like 'search_path=%'
  ) then
    raise exception 'ASSERT: aani_complete_notification_delivery must set search_path';
  end if;
  select count(*) into v_overloads
  from pg_proc as proc
  join pg_namespace as namespace on namespace.oid = proc.pronamespace
  where namespace.nspname = 'public'
    and proc.proname = 'aani_complete_notification_delivery';
  if v_overloads <> 1 then
    raise exception 'ASSERT: exactly one aani_complete_notification_delivery overload must remain, found %', v_overloads;
  end if;

  -- الصلاحيات: service_role وحده، ولا PUBLIC ولا anon ولا authenticated.
  if not has_function_privilege(
    'service_role',
    'public.aani_complete_notification_delivery(uuid,text,text,text,text,boolean)',
    'EXECUTE'
  ) then
    raise exception 'ASSERT: service_role must execute aani_complete_notification_delivery';
  end if;
  if has_function_privilege(
    'authenticated',
    'public.aani_complete_notification_delivery(uuid,text,text,text,text,boolean)',
    'EXECUTE'
  ) then
    raise exception 'ASSERT: authenticated must not execute aani_complete_notification_delivery';
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon')
     and has_function_privilege(
       'anon',
       'public.aani_complete_notification_delivery(uuid,text,text,text,text,boolean)',
       'EXECUTE'
     ) then
    raise exception 'ASSERT: anon must not execute aani_complete_notification_delivery';
  end if;
  for v_grantee in
    select acl.grantee
    from pg_proc as proc
    cross join lateral aclexplode(coalesce(proc.proacl, acldefault('f', proc.proowner))) as acl
    where proc.oid = 'public.aani_complete_notification_delivery(uuid,text,text,text,text,boolean)'::regprocedure
      and acl.privilege_type = 'EXECUTE'
      and acl.grantee = 0
  loop
    raise exception 'ASSERT: PUBLIC must not execute aani_complete_notification_delivery';
  end loop;

  -- الحمايات الفعلية موجودة في جسم الدالة.
  v_src := coalesce(v_proc.prosrc, '');
  if position('for update' in lower(v_src)) = 0
     or position('processing' in lower(v_src)) = 0
     or position('locked_by' in lower(v_src)) = 0
     or position('locked_at' in lower(v_src)) = 0
     or position('dispatch_authorized_at' in lower(v_src)) = 0 then
    raise exception 'ASSERT: completing a delivery must verify the lock owner, expiry and dispatch authorization';
  end if;
end
$$;

notify pgrst, 'reload schema';

commit;
