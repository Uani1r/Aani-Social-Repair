-- اختبارات أن الإرسال الفوري اختياري: غياب pg_net، أو غياب الإعدادين، أو نقص
-- أحدهما، أو عنوان مشروع غير صالح، أو فشل إنشاء الطلب — لا شيء منها يُفشل
-- إدراج المهمة ولا يفقدها. تُطبَّق في CI بهذا الترتيب، ويُعاد تشغيل هذا الملف
-- بعد كل سيناريو:
--   harness/push_outbox_net_http_absent_scenario.sql
--   harness/push_outbox_vault_incomplete_scenario.sql
--   harness/push_outbox_vault_url_only_scenario.sql
--   harness/push_outbox_vault_secret_only_scenario.sql
--   harness/push_outbox_vault_invalid_url_scenario.sql
--   harness/push_outbox_vault_absent_scenario.sql
--   harness/push_outbox_net_http_failing_stub.sql
--
-- الإعدادان هما `project_url` و`push_worker_secret` (اسمان إنتاجيان)، وقيمهما
-- هنا بدائل CI فقط. المهمة تبقى pending كما هي، فيلتقطها مسار الاسترداد
-- (`push-outbox-every-minute`) لاحقاً. لا يُشغَّل على أي مشروع Supabase.

\set ON_ERROR_STOP on

delete from public.notification_outbox where dedupe_key like 'immediate-dispatch-skipped:%';

do $$
declare
  v_task uuid;
  v_calls_before integer;
  v_calls_after integer;
  v_stored integer;
begin
  select count(*) into v_calls_before from net.http_calls;

  insert into public.notification_outbox (recipient_user_id, event_type, dedupe_key, payload)
  values ('b0000000-0000-0000-0000-00000000000b', 'message', 'immediate-dispatch-skipped:insert', '{}'::jsonb)
  returning id into v_task;

  if v_task is null then
    raise exception 'the insert must return the stored task';
  end if;

  select count(*) into v_stored from public.notification_outbox where id = v_task;
  if v_stored <> 1 then
    raise exception 'the task must persist when dispatch is skipped, found %', v_stored;
  end if;

  select count(*) into v_calls_after from net.http_calls;
  if v_calls_after <> v_calls_before then
    raise exception 'no request may be created when dispatch is skipped (% → %)', v_calls_before, v_calls_after;
  end if;

  -- كما يلتقطها مسار الاسترداد: pending، بلا محاولة، وموعدها الآن.
  if not exists (
    select 1
    from public.notification_outbox as task
    where task.id = v_task
      and task.status = 'pending'
      and task.attempts = 0
      and task.locked_at is null
      and task.locked_by is null
      and task.available_at is not null
  ) then
    raise exception 'a skipped dispatch must leave the task pending for the recovery path';
  end if;

  -- الحارس يبقى مثبتاً: الإعداد الغائب يعطّل الإرسال، لا يُسقط الـtrigger.
  if not exists (
    select 1
    from pg_catalog.pg_trigger as trig
    where trig.tgrelid = 'public.notification_outbox'::regclass
      and trig.tgname = 'aani_dispatch_push_outbox_immediate'
      and not trig.tgisinternal
  ) then
    raise exception 'the dispatch trigger must stay installed when dispatch is skipped';
  end if;

  -- الدالة لم تُحذف: الإعداد يعود لاحقاً فيعمل الإرسال من جديد.
  if not exists (
    select 1
    from pg_catalog.pg_proc as proc
    where proc.oid = 'public.aani_dispatch_push_outbox_immediate()'::regprocedure
  ) then
    raise exception 'the dispatch function must stay installed when dispatch is skipped';
  end if;
end
$$;

\echo 'push outbox dispatch skipped: all assertions passed'
