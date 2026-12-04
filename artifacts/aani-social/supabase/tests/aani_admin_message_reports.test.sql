-- مراجعة الرسائل بنطاق البلاغ (20271227000000) — PostgreSQL 17 فقط.
--
-- يُشغَّل بعد: harness/aani_admin_message_reports_schema.sql، ثم 20271201000000،
-- 20271201000001، 20261129155915، 20261205000000، ثم 20271227000000 (مرتين).
--
-- يثبت: لا فتح بلا بلاغ رسالة حقيقي، ولا قائمة محادثات ولا بحث يفتح رسائل،
-- ولا فتح ببلاغ محسوم أو غير مطابق أو مفقود أو من طعن، ولا تجاوز صلاحية،
-- وسياق 25 رسالة كحد أقصى من المحادثة نفسها وبالترتيب الزمني، وتسجيل كل فتح
-- ورفض قبل المحتوى وبلا نص رسائل، وحذف نسخة message_content بعد ساعة من
-- الحسم فقط دون البلاغ أو التدقيق أو الرسالة الأصلية.

\set ON_ERROR_STOP on
\pset pager off

\set adm 'a0000000-0000-4000-8000-000000000002'
\set fin 'a0000000-0000-4000-8000-000000000001'
\set off 'a0000000-0000-4000-8000-000000000003'
\set usr 'a0000000-0000-4000-8000-000000000004'
\set tgt 'a0000000-0000-4000-8000-000000000005'
\set second 'a0000000-0000-4000-8000-000000000009'

-- ---------------------------------------------------------------------
-- 1) العقد: الدوال موجودة، والقراءة الداخلية محجوبة، والسجل للإضافة فقط
-- ---------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.aani_admin_message_review_queue(text, integer, integer)') is null
     or to_regprocedure('public.aani_admin_message_report_open(uuid, text, integer)') is null
     or to_regprocedure('public.aani_admin_message_review_fetch(uuid)') is null
     or to_regprocedure('public.aani_admin_message_review_close(uuid)') is null
     or to_regprocedure('public.aani_admin_message_report_purge(integer)') is null then
    raise exception 'ASSERT: the message review RPCs are missing';
  end if;
  if to_regclass('public.admin_message_access_logs') is not null then
    raise exception 'ASSERT: no duplicate admin_message_access_logs table may exist';
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'aani_admin_message_review_log'
      and column_name in ('report_id', 'message_id', 'user_a', 'user_b', 'reason', 'accessed_at')
    group by table_schema having count(*) = 6
  ) then
    raise exception 'ASSERT: the existing review log must carry the report columns';
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'aani_admin_message_review_grants'
      and column_name in ('report_id', 'message_id')
    group by table_schema having count(*) = 2
  ) then
    raise exception 'ASSERT: grants must carry the report and message ids';
  end if;
  if exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'aani_admin_message%'
      and pg_get_function_arguments(p.oid) ilike '%appeal%'
  ) then
    raise exception 'ASSERT: no message review function may take an appeal id';
  end if;
  if has_table_privilege('authenticated', 'public.message_reports', 'SELECT')
     or has_table_privilege('authenticated', 'public.messages', 'SELECT')
     or has_table_privilege('authenticated', 'public.aani_admin_message_review_log', 'SELECT')
     or has_table_privilege('authenticated', 'public.aani_admin_message_review_grants', 'SELECT') then
    raise exception 'ASSERT: messages, reports, grants and the review log must stay unreadable by clients';
  end if;
  if has_function_privilege('authenticated', 'public.aani_admin_message_report_purge(integer)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public._aani_admin_message_report_deny(uuid, uuid, uuid, uuid, text, text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public._aani_admin_message_report_context(uuid, uuid, uuid)', 'EXECUTE') then
    raise exception 'ASSERT: internal review helpers and the purge must stay server-only';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 2) بيانات حقيقية: حسابان إداريان، 30 رسالة بين طرفين، وبلاغات رسائل
-- ---------------------------------------------------------------------
truncate table
  public.message_reports,
  public.messages,
  public.aani_admin_message_review_log,
  public.aani_admin_message_review_grants,
  public.aani_admin_audit_log;

-- الحسابات الخمسة: تُضمن صراحةً (on conflict) حتى لا يعتمد الاختبار على ترتيب
-- تعبئة المخطط.
insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-000000000001', 'anilaw2000@gmail.com'),
  ('a0000000-0000-4000-8000-000000000002', 'ani.mohammed2000@gmail.com'),
  ('a0000000-0000-4000-8000-000000000003', 'ilawyerm.a.a@gmail.com'),
  ('a0000000-0000-4000-8000-000000000004', 'normal@example.com'),
  ('a0000000-0000-4000-8000-000000000005', 'target@example.com')
on conflict (id) do nothing;

insert into public.profiles (id, username, full_name) values
  ('a0000000-0000-4000-8000-000000000001', 'founder_fin', 'الحساب المالي'),
  ('a0000000-0000-4000-8000-000000000002', 'admin_one', 'المشرف الإداري'),
  ('a0000000-0000-4000-8000-000000000003', 'official_account', 'الحساب الرسمي'),
  ('a0000000-0000-4000-8000-000000000004', 'normal_user', 'مستخدم عادي'),
  ('a0000000-0000-4000-8000-000000000005', 'target_user', 'حساب هدف للاختبار')
on conflict (id) do nothing;

insert into public.aani_admin_accounts (user_id, capability, source_email) values
  ('a0000000-0000-4000-8000-000000000001', 'financial', 'anilaw2000@gmail.com'),
  ('a0000000-0000-4000-8000-000000000002', 'admin', 'ani.mohammed2000@gmail.com'),
  ('a0000000-0000-4000-8000-000000000003', 'official', 'ilawyerm.a.a@gmail.com')
on conflict (user_id) do update set capability = excluded.capability;

-- 30 رسالة بين الحساب المبلّغ عليه (المرسل) والمبلّغ (المستلم)، والرسالة 15
-- هي المرجع. الرسائل 31–32 طرف ثالث: لا تُفتح ولا تدخل السياق أبداً.
insert into public.messages (id, sender_id, recipient_id, content, created_at)
select
  ('b0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid,
  case when n <= 30 then 'a0000000-0000-4000-8000-000000000004'::uuid
       else 'a0000000-0000-4000-8000-000000000003'::uuid end,
  'a0000000-0000-4000-8000-000000000005',
  'رسالة تجريبية رقم ' || n,
  now() - interval '30 days' + make_interval(mins => n)
from generate_series(1, 32) as n;

insert into public.message_reports
  (id, message_id, message_content, reporter_id, reported_user_id, category, details, status, created_at) values
  ('93000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000015',
   'رسالة تجريبية رقم 15', 'a0000000-0000-4000-8000-000000000005',
   'a0000000-0000-4000-8000-000000000004', 'harassment', 'إساءة في الرسالة', 'pending', now() - interval '3 hours'),
  ('93000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000016',
   'رسالة تجريبية رقم 16', 'a0000000-0000-4000-8000-000000000005',
   'a0000000-0000-4000-8000-000000000004', 'spam', 'بلاغ محسوم', 'resolved', now() - interval '2 days'),
  ('93000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000031',
   'رسالة تجريبية رقم 31', 'a0000000-0000-4000-8000-000000000005',
   'a0000000-0000-4000-8000-000000000004', 'other', 'طرف غير مطابق', 'pending', now() - interval '2 hours'),
  ('93000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000099',
   'رسالة محذوفة', 'a0000000-0000-4000-8000-000000000005',
   'a0000000-0000-4000-8000-000000000004', 'other', 'مرجع مفقود', 'pending', now() - interval '1 hours'),
  ('93000000-0000-4000-8000-000000000005', 'b0000000-0000-4000-8000-000000000020',
   'رسالة تجريبية رقم 20', 'a0000000-0000-4000-8000-000000000005',
   'a0000000-0000-4000-8000-000000000004', 'hate', 'بلاغ للجلب والإغلاق', 'pending', now() - interval '4 hours'),
  ('93000000-0000-4000-8000-000000000006', 'b0000000-0000-4000-8000-000000000017',
   'رسالة تجريبية رقم 17', 'a0000000-0000-4000-8000-000000000005',
   'a0000000-0000-4000-8000-000000000004', 'spam', 'بلاغ قريب من الحسم', 'rejected', now() - interval '2 days');

update public.message_reports set resolved_at = now() - interval '2 hours'
  where id = '93000000-0000-4000-8000-000000000002';
update public.message_reports set resolved_at = now() - interval '30 minutes'
  where id = '93000000-0000-4000-8000-000000000006';

select set_config('request.jwt.claim.sub', :'adm', false);

-- ---------------------------------------------------------------------
-- 3) القائمة: بلاغات الرسائل فقط، ومعرّف البلاغ وطرفاه
-- ---------------------------------------------------------------------
do $$
declare
  v jsonb;
  v_row jsonb;
begin
  v := public.aani_admin_message_review_queue(null, 20, 0);
  if (v ->> 'enabled')::boolean is not true then
    raise exception 'ASSERT: the message report queue must be enabled';
  end if;
  if (v ->> 'total')::int <> 4 then
    raise exception 'ASSERT: four pending message reports expected, got %', v ->> 'total';
  end if;
  -- لا صفّ من public.reports (بلاغات المنشورات) في قائمة الرسائل.
  if exists (
    select 1 from jsonb_array_elements(v -> 'rows')
    where value ->> 'id' = 'e0000000-0000-0000-0000-000000000001'
  ) then
    raise exception 'ASSERT: post reports must never appear in the message report queue';
  end if;

  select value into v_row from jsonb_array_elements(v -> 'rows')
   where value ->> 'id' = '93000000-0000-4000-8000-000000000001';
  if (v_row ->> 'message_id') is distinct from 'b0000000-0000-4000-8000-000000000015'
     or (v_row -> 'reporter' ->> 'id') is distinct from 'a0000000-0000-4000-8000-000000000005'
     or (v_row -> 'reported' ->> 'id') is distinct from 'a0000000-0000-4000-8000-000000000004'
     or (v_row ->> 'category') is distinct from 'harassment'
     or (v_row ->> 'status') is distinct from 'pending' then
    raise exception 'ASSERT: the queue row must carry the report, its message and both parties';
  end if;

  v := public.aani_admin_message_review_queue('target_user', 20, 0);
  if (v ->> 'total')::int <> 4 then
    raise exception 'ASSERT: searching by the reported user must match every report';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 4) الفتح: بلا بلاغ، ومحسوم، ومفقود، وغير مطابق، وبلا صلاحية، وبلا سبب
-- ---------------------------------------------------------------------
do $$
declare
  v jsonb;
begin
  -- بلا بلاغ رسالة: مرفوض ومنظّم (لا محتوى)، ويسجَّل الرفض.
  v := public.aani_admin_message_report_open(null, 'سبب', 2);
  if (v ->> 'ok')::boolean or (v ->> 'result') is distinct from 'denied' then
    raise exception 'ASSERT: opening without a report id must be denied';
  end if;

  -- بلاغ غير موجود.
  v := public.aani_admin_message_report_open('93000000-0000-4000-8000-00000000ffff', 'سبب', 2);
  if (v ->> 'ok')::boolean then
    raise exception 'ASSERT: a missing report must not open any content';
  end if;

  -- بلاغ محسوم.
  v := public.aani_admin_message_report_open('93000000-0000-4000-8000-000000000002', 'سبب', 2);
  if (v ->> 'ok')::boolean then
    raise exception 'ASSERT: a resolved report must not be reopened for review';
  end if;

  -- طرف غير مطابق: الرسالة من حساب ثالث فتُرفض.
  v := public.aani_admin_message_report_open('93000000-0000-4000-8000-000000000003', 'سبب', 2);
  if (v ->> 'ok')::boolean then
    raise exception 'ASSERT: a mismatched participant must not open any content';
  end if;

  -- الرسالة المرجعية غير موجودة.
  v := public.aani_admin_message_report_open('93000000-0000-4000-8000-000000000004', 'سبب', 2);
  if (v ->> 'ok')::boolean then
    raise exception 'ASSERT: a missing message must not open any content';
  end if;

  -- السبب إلزامي قبل أي محتوى.
  begin
    perform public.aani_admin_message_report_open('93000000-0000-4000-8000-000000000001', '   ', 2);
    raise exception 'ASSERT: opening without a reason must fail';
  exception
    when sqlstate '22023' then null;
  end;

  -- المدة مضبوطة.
  begin
    perform public.aani_admin_message_report_open('93000000-0000-4000-8000-000000000001', 'سبب', 0);
    raise exception 'ASSERT: a zero duration must fail';
  exception
    when sqlstate '22023' then null;
  end;

  if (select count(*) from public.aani_admin_message_review_grants) <> 0 then
    raise exception 'ASSERT: no grant may exist after the denied openings';
  end if;
end
$$;

-- الحساب المالي والحساب الرسمي: لا صلاحية مراجعة رسائل، والرفض يُسجَّل.
select set_config('request.jwt.claim.sub', :'fin', false);
do $$
declare
  v jsonb;
begin
  v := public.aani_admin_message_report_open('93000000-0000-4000-8000-000000000001', 'محاولة مالية', 2);
  if (v ->> 'ok')::boolean then
    raise exception 'ASSERT: the financial account must not open message review';
  end if;
  if not exists (
    select 1 from public.aani_admin_message_review_log
    where admin_id = 'a0000000-0000-4000-8000-000000000001'
      and access_result = 'denied'
      and report_id = '93000000-0000-4000-8000-000000000001'
  ) then
    raise exception 'ASSERT: the financial denial must be logged';
  end if;
end
$$;

select set_config('request.jwt.claim.sub', :'off', false);
do $$
declare
  v jsonb;
begin
  v := public.aani_admin_message_report_open('93000000-0000-4000-8000-000000000001', 'محاولة رسمية', 2);
  if (v ->> 'ok')::boolean then
    raise exception 'ASSERT: the official account must not open message review';
  end if;
  if not exists (
    select 1 from public.aani_admin_message_review_log
    where admin_id = 'a0000000-0000-4000-8000-000000000003'
      and access_result = 'denied'
  ) then
    raise exception 'ASSERT: the official denial must be logged';
  end if;
end
$$;

-- القائمة نفسها محجوبة عن غير المشرف.
select set_config('request.jwt.claim.sub', :'usr', false);
do $$
begin
  begin
    perform public.aani_admin_message_review_queue(null, 20, 0);
    raise exception 'ASSERT: a normal user must not list message reports';
  exception
    when insufficient_privilege then null;
  end;
end
$$;

select set_config('request.jwt.claim.sub', :'adm', false);

-- تدقيق الرفض محفوظ رغم رفض الاستدعاء (لا rollback يمحو السجل).
do $$
begin
  if not exists (
    select 1 from public.aani_admin_message_review_log
    where access_result = 'denied'
      and report_id is null
      and admin_id = 'a0000000-0000-4000-8000-000000000002'
  ) then
    raise exception 'ASSERT: an opening without a report must leave a durable denial';
  end if;
  if (select count(*) from public.aani_admin_message_review_grants) <> 0 then
    raise exception 'ASSERT: denied openings must not create grants';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 5) الفتح المؤهل: تسجيل قبل المحتوى، ثم سياق 25 رسالة من المحادثة نفسها
-- ---------------------------------------------------------------------
do $$
declare
  v jsonb;
  v_ctx jsonb;
  v_grant uuid;
  v_total int;
begin
  v := public.aani_admin_message_report_open(
    '93000000-0000-4000-8000-000000000001', 'مراجعة بلاغ رسالة', 2);
  if (v ->> 'ok')::boolean is not true or (v ->> 'result') is distinct from 'granted' then
    raise exception 'ASSERT: an eligible message report must open the review';
  end if;
  v_grant := (v ->> 'grant_id')::uuid;

  if not exists (
    select 1 from public.aani_admin_message_review_grants g
    where g.id = v_grant
      and g.admin_id = 'a0000000-0000-4000-8000-000000000002'
      and g.report_id = '93000000-0000-4000-8000-000000000001'
      and g.message_id = 'b0000000-0000-4000-8000-000000000015'
      and g.user_a = 'a0000000-0000-4000-8000-000000000005'
      and g.user_b = 'a0000000-0000-4000-8000-000000000004'
      and g.expires_at > now()
  ) then
    raise exception 'ASSERT: the grant must be tied to the report, its message and both parties';
  end if;

  -- سجل الوصول (granted) موجود قبل/مع المحتوى، بلا نص رسائل.
  if not exists (
    select 1 from public.aani_admin_message_review_log l
    where l.grant_id = v_grant
      and l.admin_id = 'a0000000-0000-4000-8000-000000000002'
      and l.report_id = '93000000-0000-4000-8000-000000000001'
      and l.message_id = 'b0000000-0000-4000-8000-000000000015'
      and l.user_a = 'a0000000-0000-4000-8000-000000000005'
      and l.user_b = 'a0000000-0000-4000-8000-000000000004'
      and l.reason = 'مراجعة بلاغ رسالة'
      and l.access_result = 'granted'
      and l.accessed_at is not null
  ) then
    raise exception 'ASSERT: every granted open must be logged with the report and reason';
  end if;

  if not exists (
    select 1 from public.aani_admin_audit_log a
    where a.action = 'message_review_open' and a.result = 'ok'
      and a.target_id = 'b0000000-0000-4000-8000-000000000015'
      and a.ref_id = '93000000-0000-4000-8000-000000000001'
  ) then
    raise exception 'ASSERT: the open must be audited with the report reference';
  end if;

  v_ctx := v -> 'context';
  if (v_ctx ->> 'message_id') is distinct from 'b0000000-0000-4000-8000-000000000015' then
    raise exception 'ASSERT: the context must name the reported message';
  end if;
  if (v_ctx ->> 'count')::int <> 25 then
    raise exception 'ASSERT: 12 before + the reported message + 12 after expected, got %', v_ctx ->> 'count';
  end if;
  if jsonb_array_length(v_ctx -> 'messages') <> 25 then
    raise exception 'ASSERT: the context must return at most 25 messages';
  end if;

  select count(*) into v_total from jsonb_array_elements(v_ctx -> 'messages') m
   where (m ->> 'sender_id') not in ('a0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000005')
      or (m ->> 'recipient_id') not in ('a0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000005');
  if v_total <> 0 then
    raise exception 'ASSERT: the context must stay inside the two report parties';
  end if;

  if exists (
    select 1 from jsonb_array_elements(v_ctx -> 'messages') m
    where (m ->> 'id') in ('b0000000-0000-4000-8000-000000000031', 'b0000000-0000-4000-8000-000000000032')
  ) then
    raise exception 'ASSERT: another conversation must never enter the context';
  end if;

  if exists (
    select 1 from (
      select (m ->> 'created_at')::timestamptz as at,
             lag((m ->> 'created_at')::timestamptz) over (order by ordinality) as prev
      from jsonb_array_elements(v_ctx -> 'messages') with ordinality as t(m, ordinality)
    ) ordered
    where prev is not null and at < prev
  ) then
    raise exception 'ASSERT: the context must stay in chronological order';
  end if;

  if (select count(*) from jsonb_array_elements(v_ctx -> 'messages') m
      where (m ->> 'reported')::boolean) <> 1 then
    raise exception 'ASSERT: exactly one message in the context is the reported one';
  end if;
  if not exists (
    select 1 from jsonb_array_elements(v_ctx -> 'messages') m
    where (m ->> 'id') = 'b0000000-0000-4000-8000-000000000015'
      and (m ->> 'reported')::boolean
      and (m ->> 'content') = 'رسالة تجريبية رقم 15'
  ) then
    raise exception 'ASSERT: the reported message must be marked and shown';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 6) الجلب: المالك وحده، والمنحة لا تُعمَّر، والإغلاق يمنع الجلب
-- ---------------------------------------------------------------------
do $$
declare
  v_grant uuid;
  v jsonb;
begin
  select id into v_grant from public.aani_admin_message_review_grants
   where report_id = '93000000-0000-4000-8000-000000000001';

  v := public.aani_admin_message_review_fetch(v_grant);
  if (v ->> 'ok')::boolean is not true or (v -> 'context' ->> 'count')::int <> 25 then
    raise exception 'ASSERT: the owner must fetch the bounded context';
  end if;
  if (select count(*) from public.aani_admin_message_review_log
      where grant_id = v_grant and access_result = 'granted') <> 2 then
    raise exception 'ASSERT: every fetch must be logged';
  end if;
  if (select count(*) from public.aani_admin_audit_log
      where action = 'message_review_fetch' and result = 'ok'
        and ref_id = '93000000-0000-4000-8000-000000000001') <> 1 then
    raise exception 'ASSERT: every fetch must be audited';
  end if;
end
$$;

-- منحة قديمة بلا بلاغ (لا report_id): لا تُفتح، ويُسجَّل الرفض.
insert into public.aani_admin_message_review_grants
  (id, admin_id, conversation_id, user_a, user_b, message_ref, legal_ref, reason, expires_at)
values
  ('d0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002',
   null, 'a0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000004',
   'b0000000-0000-4000-8000-000000000020', 'CASE-LEGACY', 'منحة قديمة', now() + interval '1 hour');

do $$
declare
  v jsonb;
begin
  v := public.aani_admin_message_review_fetch('d0000000-0000-4000-8000-000000000001');
  if (v ->> 'ok')::boolean or (v ->> 'result') is distinct from 'denied' then
    raise exception 'ASSERT: a legacy grant without a report must never open content';
  end if;
  if v ? 'context' then
    raise exception 'ASSERT: a denied fetch must not return any context';
  end if;
  if not exists (
    select 1 from public.aani_admin_message_review_log
    where access_result = 'denied' and report_id is null
      and user_a = 'a0000000-0000-4000-8000-000000000005'
      and user_b = 'a0000000-0000-4000-8000-000000000004'
  ) then
    raise exception 'ASSERT: the denied legacy fetch must persist';
  end if;
end
$$;

-- مسؤول ثانٍ (بيانات اختبار): لا يملك منحة غيره.
insert into auth.users (id, email) values
  ('a0000000-0000-4000-8000-000000000009', 'admin_second@example.com')
on conflict (id) do nothing;
insert into public.profiles (id, username, full_name) values
  ('a0000000-0000-4000-8000-000000000009', 'admin_two', 'مشرف ثانٍ')
on conflict (id) do nothing;
insert into public.aani_admin_accounts (user_id, capability, source_email) values
  ('a0000000-0000-4000-8000-000000000009', 'admin', 'admin_second@example.com')
on conflict (user_id) do update set capability = excluded.capability;

select set_config('request.jwt.claim.sub', :'second', false);
do $$
declare
  v_grant uuid;
  v jsonb;
begin
  select id into v_grant from public.aani_admin_message_review_grants
   where report_id = '93000000-0000-4000-8000-000000000001';

  v := public.aani_admin_message_review_fetch(v_grant);
  if (v ->> 'ok')::boolean then
    raise exception 'ASSERT: another admin must never fetch someone else''s review';
  end if;
  if not exists (
    select 1 from public.aani_admin_message_review_log
    where access_result = 'denied'
      and admin_id = 'a0000000-0000-4000-8000-000000000009'
      and user_a = 'a0000000-0000-4000-8000-000000000005'
  ) then
    raise exception 'ASSERT: the non-owner denial must be logged';
  end if;
  if exists (
    select 1 from public.aani_admin_message_review_grants
    where id = v_grant and revoked_at is not null
  ) then
    raise exception 'ASSERT: a denied fetch must not revoke the grant';
  end if;
end
$$;

-- دالة الجلب محجوبة عن غير المشرف.
select set_config('request.jwt.claim.sub', :'usr', false);
do $$
declare
  v_grant uuid;
begin
  select id into v_grant from public.aani_admin_message_review_grants
   where report_id = '93000000-0000-4000-8000-000000000001';
  begin
    perform public.aani_admin_message_review_fetch(v_grant);
    raise exception 'ASSERT: a normal user must not fetch any review';
  exception
    when insufficient_privilege then null;
  end;
end
$$;

-- الانتهاء: منحة منتهية لا تُجلب، والإغلاق يمنع الجلب اللاحق.
select set_config('request.jwt.claim.sub', :'adm', false);
do $$
declare
  v_grant uuid;
  v jsonb;
begin
  select id into v_grant from public.aani_admin_message_review_grants
   where report_id = '93000000-0000-4000-8000-000000000001';

  update public.aani_admin_message_review_grants
    set expires_at = now() - interval '1 minute' where id = v_grant;
  v := public.aani_admin_message_review_fetch(v_grant);
  if (v ->> 'ok')::boolean then
    raise exception 'ASSERT: an expired grant must not fetch any content';
  end if;

  update public.aani_admin_message_review_grants
    set expires_at = now() + interval '1 hour' where id = v_grant;

  v := public.aani_admin_message_review_close(v_grant);
  if (v ->> 'ok')::boolean is not true then
    raise exception 'ASSERT: the owner must close the review';
  end if;
  if not exists (select 1 from public.aani_admin_message_review_grants
                 where id = v_grant and revoked_at is not null) then
    raise exception 'ASSERT: closing must revoke the grant';
  end if;

  v := public.aani_admin_message_review_fetch(v_grant);
  if (v ->> 'ok')::boolean then
    raise exception 'ASSERT: a closed review must not fetch any more content';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 7) السجل: لا نص رسائل، ولا تعديل ولا حذف، ولا قراءة عامة
-- ---------------------------------------------------------------------
do $$
declare
  v_id uuid;
begin
  if exists (
    select 1 from public.aani_admin_message_review_log
    where coalesce(message_ref, '') like '%رسالة تجريبية%'
       or coalesce(reason, '') like '%رسالة تجريبية%'
       or coalesce(legal_ref, '') like '%رسالة تجريبية%'
  ) then
    raise exception 'ASSERT: message text leaked into the review log';
  end if;
  if exists (
    select 1 from public.aani_admin_audit_log
    where coalesce(reason, '') like '%رسالة تجريبية%'
       or coalesce(ref_id, '') like '%رسالة تجريبية%'
  ) then
    raise exception 'ASSERT: message text leaked into the audit log';
  end if;

  select id into v_id from public.aani_admin_message_review_log
   order by accessed_at limit 1;

  begin
    update public.aani_admin_message_review_log set access_result = 'granted' where id = v_id;
    raise exception 'ASSERT: the review log must refuse updates';
  exception
    when insufficient_privilege then null;
  end;
  begin
    delete from public.aani_admin_message_review_log where id = v_id;
    raise exception 'ASSERT: the review log must refuse deletes';
  exception
    when insufficient_privilege then null;
  end;
  -- لا إدراج من أي عميل: لا امتياز إدراج/تعديل/حذف، وRLS مفعّل بلا سياسة.
  if has_table_privilege('authenticated', 'public.aani_admin_message_review_log', 'INSERT')
     or has_table_privilege('authenticated', 'public.aani_admin_message_review_log', 'UPDATE')
     or has_table_privilege('authenticated', 'public.aani_admin_message_review_log', 'DELETE')
     or has_table_privilege('anon', 'public.aani_admin_message_review_log', 'SELECT') then
    raise exception 'ASSERT: the review log must stay server-written only';
  end if;
  if not exists (
    select 1 from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'aani_admin_message_review_log'
      and c.relrowsecurity
  ) then
    raise exception 'ASSERT: the review log must keep RLS enabled';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 8) الحذف: نسخة message_content بعد ساعة من الحسم فقط
-- ---------------------------------------------------------------------
do $$
declare
  v jsonb;
begin
  v := public.aani_admin_message_report_purge(500);
  if (v ->> 'purged')::int <> 1 then
    raise exception 'ASSERT: only the report resolved more than an hour ago may be purged, got %', v ->> 'purged';
  end if;

  -- البلاغ يبقى كاملاً: الطرفان والتصنيف والقرار ووقته ومعرّف الرسالة.
  if not exists (
    select 1 from public.message_reports
    where id = '93000000-0000-4000-8000-000000000002'
      and message_content = ''
      and content_purged_at is not null
      and reporter_id = 'a0000000-0000-4000-8000-000000000005'
      and reported_user_id = 'a0000000-0000-4000-8000-000000000004'
      and category = 'spam'
      and status = 'resolved'
      and resolved_at is not null
      and message_id = 'b0000000-0000-4000-8000-000000000016'
  ) then
    raise exception 'ASSERT: purging must keep the report and its decision fields';
  end if;

  -- الرسالة الأصلية باقية بنصها.
  if not exists (
    select 1 from public.messages
    where id = 'b0000000-0000-4000-8000-000000000016'
      and content = 'رسالة تجريبية رقم 16'
  ) then
    raise exception 'ASSERT: the original message must never be deleted';
  end if;

  -- بلاغ ما زال قيد المراجعة: لا حذف.
  if not exists (
    select 1 from public.message_reports
    where id = '93000000-0000-4000-8000-000000000001' and message_content <> ''
  ) then
    raise exception 'ASSERT: a pending report must keep its review copy';
  end if;

  -- بلاغ حُسم قبل أقل من ساعة: لا حذف.
  if not exists (
    select 1 from public.message_reports
    where id = '93000000-0000-4000-8000-000000000006'
      and message_content <> '' and content_purged_at is null
  ) then
    raise exception 'ASSERT: a fresh resolution must keep its review copy for an hour';
  end if;

  -- سجلات المراجعة والتدقيق باقية بعد الحذف.
  if (select count(*) from public.aani_admin_message_review_log) = 0
     or (select count(*) from public.aani_admin_audit_log) = 0 then
    raise exception 'ASSERT: purging must never delete review or audit rows';
  end if;

  -- آمن وقابل لإعادة التنفيذ.
  v := public.aani_admin_message_report_purge(500);
  if (v ->> 'purged')::int <> 0 then
    raise exception 'ASSERT: a second purge must delete nothing';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 9) مسار الطعن: لا فتح برسائل الطعن/الدعم، والمسار القديم يبقى مرفوضاً
-- ---------------------------------------------------------------------
do $$
declare
  v jsonb;
begin
  v := public.aani_admin_message_review_open(
    'a0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000004',
    'b0000000-0000-4000-8000-000000000015', 'appeal-1', 'سبب', 24);
  if (v ->> 'ok')::boolean then
    raise exception 'ASSERT: the legacy open path must never open private messages';
  end if;
  if exists (
    select 1 from public.aani_admin_message_review_grants
    where legal_ref like 'appeal%'
  ) then
    raise exception 'ASSERT: an appeal must never create a message review grant';
  end if;
end
$$;

-- الجدولة إن كان pg_cron متاحاً: وظيفة واحدة فقط، وكل 10 دقائق، والشرط
-- الزمني (ساعة كاملة بعد الحسم) داخل الدالة نفسها لا في الجدولة.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if (select count(*) from cron.job where jobname = 'aani-message-report-content-purge') <> 1 then
      raise exception 'ASSERT: exactly one message report purge job may exist';
    end if;
    if not exists (
      select 1 from cron.job
      where jobname = 'aani-message-report-content-purge'
        and schedule = '*/10 * * * *'
    ) then
      raise exception 'ASSERT: the purge must run every 10 minutes';
    end if;
  end if;
end
$$;

\echo 'aani_admin_message_reports: all assertions passed'
