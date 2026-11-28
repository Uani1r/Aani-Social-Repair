-- اختبارات الإرسال الفوري لمهام public.notification_outbox على قاعدة CI مؤقتة
-- فقط. يُشغَّل بعد:
--   harness/notifications_foundation_schema.sql
--   migrations/20270312000001_notification_outbox.sql
--   harness/push_outbox_net_http_stub.sql   (بديل pg_net يسجّل الطلبات)
--   harness/push_outbox_vault_stub.sql      (`project_url` و`push_worker_secret`)
--   migrations/20270315000000_push_outbox_immediate_dispatch.sql
--
-- يثبت: الـtrigger بعد الإدراج، وطلباً واحداً لكل مهمة، وحمولة الطلب
-- (`task_id` و`source`)، وبناء عنوان الدالة من `project_url`، والسرّ من
-- `push_worker_secret` في الترويسة، وحدّ المهلة، وأن منع التكرار لا يُنشئ طلباً
-- لمهمة لم تُحفظ، وأن من حجز المهمة أولاً يملكها وحدها — فلا معالجة مزدوجة بين
-- المسار الفوري وCron.
--
-- ويثبت تحقق العنوان: المقبول هو مشروع الإنتاج auqqqwfjxrxizlmeweka وحده —
-- عنوانه الأساسي أو عنوان دالته، وشرطة أخيرة مسموحة. ومرفوض كل ما عداه: مشروع
-- Supabase آخر ولو كان صحيح الصياغة (anotherproject.supabase.co)، وأي مضيف
-- (evil.example، supabase.co.evil.example)، وuserinfo، ومنفذ، وquery، وfragment،
-- ومسار آخر، والمسافات المحيطة (لا btrim). والرفض لا يُرسل شيئاً ولا يضع السرّ
-- في أي ترويسة، ولا يمنع حفظ المهمة (تبقى pending).
--
-- الاسمين هما أسماء الإنتاج الفعلية، وقيمهما هنا بدائل CI فقط. لا يُشغَّل على
-- أي مشروع Supabase، ولا يقرأ سرّاً حقيقياً.
--
-- ملاحظة صريحة: هذا البديل يُسجّل ويعود فوراً كـpg_net، لكن «عدم الانتظار» في
-- pg_net نفسه (طابور داخلي، بلا ردّ متزامن) لا يُقاس من هنا؛ المثبت منه أن
-- الدالة تنادي `net.http_post` وحده ولا تقرأ أي ردّ (الفحص أدناه على المصدر).

\set ON_ERROR_STOP on

delete from public.notification_outbox where dedupe_key like 'immediate-dispatch:%';
delete from net.http_calls;

-- 0) الشكل والصلاحيات -----------------------------------------------------------
do $$
declare
  v_function regprocedure := 'public.aani_dispatch_push_outbox_immediate()'::regprocedure;
  v_source text;
  v_secure boolean;
  v_config text[];
  v_count integer;
begin
  select proc.prosrc, proc.prosecdef, proc.proconfig
    into v_source, v_secure, v_config
  from pg_catalog.pg_proc as proc
  where proc.oid = v_function;

  if v_source is null then
    raise exception 'the immediate dispatch function must exist';
  end if;
  if not v_secure then
    raise exception 'the immediate dispatch function must be security definer';
  end if;

  -- search_path مثبّت بلا أي schema مستخدم: لا اختطاف دالة بـsearch_path.
  if not exists (
    select 1
    from unnest(coalesce(v_config, array[]::text[])) as entry(value)
    where value like 'search_path=%'
      and position('public' in value) = 0
      and position('pg_temp' in value) = 0
      and position('extensions' in value) = 0
  ) then
    raise exception 'the function must pin a search_path with no user schema';
  end if;

  -- الإرسال غير حاجب: نداء واحد، ولا قراءة لردّ ولا انتظار.
  if position('net.http_post' in v_source) = 0 then
    raise exception 'the function must dispatch through net.http_post';
  end if;
  if position('http_collect_response' in v_source) > 0
    or position('http_get' in v_source) > 0
    or position('http_delete' in v_source) > 0
    or position('pg_sleep' in v_source) > 0 then
    raise exception 'the function must not read a response or wait';
  end if;

  -- لا سرّ ولا عنوان في المصدر: كلاهما يُقرأ من Vault وقت التنفيذ.
  if position('ci-only-placeholder' in v_source) > 0
    or position('https://ci-only' in v_source) > 0 then
    raise exception 'the function must read its settings from Vault, not its source';
  end if;

  -- أسماء الإعدادات الفعلية في Vault وحدها، ولا أسماء بديلة.
  if position('project_url' in v_source) = 0 then
    raise exception 'the function must read project_url from Vault';
  end if;
  if position('push_worker_secret' in v_source) = 0 then
    raise exception 'the function must read push_worker_secret from Vault';
  end if;
  if position('push_outbox_worker_url' in v_source) > 0
    or position('push_outbox_worker_secret' in v_source) > 0 then
    raise exception 'the function must not read a renamed setting';
  end if;

  -- مشروع الإنتاج وحده مثبّت صريحاً في الدالة، ولا مشروع آخر.
  if position('/functions/v1/push-outbox' in v_source) = 0 then
    raise exception 'the function must target the worker function';
  end if;
  if position('auqqqwfjxrxizlmeweka.supabase.co' in v_source) = 0 then
    raise exception 'the function must pin the production project host';
  end if;
  if position('citestref' in v_source) > 0 or position('ci-only' in v_source) > 0 then
    raise exception 'no test host may be hardcoded in the function';
  end if;
  -- المسافات المحيطة تُرفض ولا تُقبل بصمت: لا btrim.
  if position('btrim' in v_source) > 0 then
    raise exception 'the function must not trim settings silently';
  end if;

  -- trigger واحد: AFTER INSERT FOR EACH ROW.
  select count(*) into v_count
  from pg_catalog.pg_trigger as trig
  where trig.tgrelid = 'public.notification_outbox'::regclass
    and trig.tgname = 'aani_dispatch_push_outbox_immediate'
    and not trig.tgisinternal
    and (trig.tgtype & 1) = 1   -- FOR EACH ROW
    and (trig.tgtype & 2) = 0    -- AFTER
    and (trig.tgtype & 4) = 4;   -- INSERT
  if v_count <> 1 then
    raise exception 'exactly one AFTER INSERT ROW trigger must exist, found %', v_count;
  end if;

  -- المستخدم العادي لا ينفّذ الدالة.
  if has_function_privilege('authenticated', v_function, 'execute')
    or has_function_privilege('anon', v_function, 'execute') then
    raise exception 'no user role may execute the dispatch function';
  end if;
end
$$;

-- 1) كل إدراج يُرسل طلباً واحداً بالمهمة نفسها ---------------------------------
do $$
declare
  v_task uuid;
  v_second uuid;
  v_count integer;
  v_url text;
  v_body jsonb;
  v_headers jsonb;
  v_timeout integer;
  v_task_id text;
begin
  insert into public.notification_outbox (recipient_user_id, event_type, dedupe_key, payload)
  values ('b0000000-0000-0000-0000-00000000000b', 'message', 'immediate-dispatch:first', '{}'::jsonb)
  returning id into v_task;

  select count(*) into v_count from net.http_calls;
  if v_count <> 1 then
    raise exception 'one inserted task must dispatch exactly one request, found %', v_count;
  end if;

  select call.url, call.body, call.headers, call.timeout_milliseconds
    into v_url, v_body, v_headers, v_timeout
  from net.http_calls as call
  order by call.id
  limit 1;

  if v_url is distinct from 'https://auqqqwfjxrxizlmeweka.supabase.co/functions/v1/push-outbox' then
    raise exception 'the request must go to the endpoint built from project_url, got %', coalesce(v_url, 'null');
  end if;
  if v_body ->> 'task_id' is distinct from v_task::text then
    raise exception 'the request must carry the inserted task id, got %', coalesce(v_body ->> 'task_id', 'null');
  end if;
  if v_body ->> 'source' is distinct from 'outbox_insert' then
    raise exception 'the request must name its source, got %', coalesce(v_body ->> 'source', 'null');
  end if;
  if v_headers ->> 'content-type' is distinct from 'application/json' then
    raise exception 'the request must be JSON, got %', coalesce(v_headers ->> 'content-type', 'null');
  end if;
  if v_headers ->> 'x-push-worker-secret' is distinct from 'ci-only-placeholder-not-a-secret' then
    raise exception 'the request must carry the Vault secret in its header';
  end if;
  if v_timeout is distinct from 5000 then
    raise exception 'the request must cap its timeout at 5000 ms, got %', coalesce(v_timeout::text, 'null');
  end if;

  -- صف جديد = طلب جديد، لا طلب واحد للدفعة.
  insert into public.notification_outbox (recipient_user_id, event_type, dedupe_key, payload)
  values ('b0000000-0000-0000-0000-00000000000b', 'message', 'immediate-dispatch:second', '{}'::jsonb)
  returning id into v_second;

  select count(*) into v_count from net.http_calls;
  if v_count <> 2 then
    raise exception 'each inserted task must dispatch its own request, found %', v_count;
  end if;

  select call.body ->> 'task_id' into v_task_id
  from net.http_calls as call
  order by call.id desc
  limit 1;
  if v_task_id is distinct from v_second::text then
    raise exception 'the second request must carry the second task id, got %', coalesce(v_task_id, 'null');
  end if;

  -- العنوان يُبنى من `project_url`: شرطة زائدة لا تُكرّر المسار.
  update vault.secrets set secret = 'https://auqqqwfjxrxizlmeweka.supabase.co/'
  where name = 'project_url';

  insert into public.notification_outbox (recipient_user_id, event_type, dedupe_key, payload)
  values ('b0000000-0000-0000-0000-00000000000b', 'message', 'immediate-dispatch:slash', '{}'::jsonb);

  select call.url into v_url
  from net.http_calls as call
  order by call.id desc
  limit 1;
  if v_url is distinct from 'https://auqqqwfjxrxizlmeweka.supabase.co/functions/v1/push-outbox' then
    raise exception 'a trailing slash must not change the endpoint, got %', coalesce(v_url, 'null');
  end if;

  -- وإذا كان `project_url` يحتوي المسار كاملاً لا يُضاف مرتين.
  update vault.secrets set secret = 'https://auqqqwfjxrxizlmeweka.supabase.co/functions/v1/push-outbox'
  where name = 'project_url';

  insert into public.notification_outbox (recipient_user_id, event_type, dedupe_key, payload)
  values ('b0000000-0000-0000-0000-00000000000b', 'message', 'immediate-dispatch:full-path', '{}'::jsonb);

  select call.url into v_url
  from net.http_calls as call
  order by call.id desc
  limit 1;
  if v_url is distinct from 'https://auqqqwfjxrxizlmeweka.supabase.co/functions/v1/push-outbox' then
    raise exception 'a full function path must not be duplicated, got %', coalesce(v_url, 'null');
  end if;

  -- وعنوان الدالة نفسه بشرطة أخيرة: نفس العنوان، ولا مسار ثانٍ.
  update vault.secrets set secret = 'https://auqqqwfjxrxizlmeweka.supabase.co/functions/v1/push-outbox/'
  where name = 'project_url';

  insert into public.notification_outbox (recipient_user_id, event_type, dedupe_key, payload)
  values ('b0000000-0000-0000-0000-00000000000b', 'message', 'immediate-dispatch:full-path-slash', '{}'::jsonb);

  select call.url into v_url
  from net.http_calls as call
  order by call.id desc
  limit 1;
  if v_url is distinct from 'https://auqqqwfjxrxizlmeweka.supabase.co/functions/v1/push-outbox' then
    raise exception 'a trailing slash on the function URL must not change the endpoint, got %', coalesce(v_url, 'null');
  end if;

  -- إعادة الإعداد إلى قيمة البديل الأصلية.
  update vault.secrets set secret = 'https://auqqqwfjxrxizlmeweka.supabase.co'
  where name = 'project_url';
end
$$;

-- 2) تحقق العنوان: كل عنوان غير مسموح يعود بلا إرسال ---------------------------
do $$
declare
  v_candidates text[] := array[
    'https://evil.example',
    'https://supabase.co.evil.example',
    'https://anotherproject.supabase.co',
    'https://anotherproject.supabase.co/',
    'https://anotherproject.supabase.co/functions/v1/push-outbox',
    'https://citestref0000000000.supabase.co',
    'https://auqqwfjxrxizlmeweka.supabase.co',
    'https://auqqqwfjxrxizlmeweka.supabase.co.evil.example',
    'https://user:secret@auqqqwfjxrxizlmeweka.supabase.co',
    'https://user@auqqqwfjxrxizlmeweka.supabase.co',
    'https://auqqqwfjxrxizlmeweka.supabase.co:8443',
    'https://auqqqwfjxrxizlmeweka.supabase.co:443/functions/v1/push-outbox',
    'https://auqqqwfjxrxizlmeweka.supabase.co?x=1',
    'https://auqqqwfjxrxizlmeweka.supabase.co/?x=1',
    'https://auqqqwfjxrxizlmeweka.supabase.co#frag',
    'https://auqqqwfjxrxizlmeweka.supabase.co/#frag',
    'https://auqqqwfjxrxizlmeweka.supabase.co/functions/v1/push-outbox?x=1',
    'https://auqqqwfjxrxizlmeweka.supabase.co/functions/v1/push-outbox#frag',
    'https://auqqqwfjxrxizlmeweka.supabase.co/rest/v1/rpc',
    'https://auqqqwfjxrxizlmeweka.supabase.co/functions/v1/other',
    'https://auqqqwfjxrxizlmeweka.supabase.co/functions/v1/push-outbox/extra',
    'https://auqqqwfjxrxizlmeweka.supabase.co/functions/v1/push-outbox%2f',
    'http://auqqqwfjxrxizlmeweka.supabase.co',
    'HTTPS://auqqqwfjxrxizlmeweka.supabase.co',
    'https://auqqqwfjxrxizlmeweka.supabase.co/../evil',
    'https:// .supabase.co',
    -- المسافات المحيطة ليست مقبولة بصمت: لا btrim، فالقيمة لا تطابق.
    ' https://auqqqwfjxrxizlmeweka.supabase.co',
    'https://auqqqwfjxrxizlmeweka.supabase.co ',
    '  https://auqqqwfjxrxizlmeweka.supabase.co/functions/v1/push-outbox  ',
    chr(9) || 'https://auqqqwfjxrxizlmeweka.supabase.co',
    'https://auqqqwfjxrxizlmeweka.supabase.co' || chr(10),
    'ci-only-not-a-url',
    ''
  ];
  v_candidate text;
  v_task uuid;
  v_calls_before integer;
  v_calls_after integer;
  v_case integer := 0;
begin
  foreach v_candidate in array v_candidates loop
    v_case := v_case + 1;
    select count(*) into v_calls_before from net.http_calls;

    update vault.secrets set secret = v_candidate where name = 'project_url';

    insert into public.notification_outbox (recipient_user_id, event_type, dedupe_key, payload)
    values (
      'b0000000-0000-0000-0000-00000000000b',
      'message',
      'immediate-dispatch:rejected-' || v_case,
      '{}'::jsonb
    )
    returning id into v_task;

    if v_task is null then
      raise exception 'a rejected project URL must not block the insert (case %)', v_case;
    end if;

    select count(*) into v_calls_after from net.http_calls;
    if v_calls_after <> v_calls_before then
      raise exception 'no request may be sent to a rejected project URL (case %)', v_case;
    end if;

    if not exists (
      select 1
      from public.notification_outbox as task
      where task.id = v_task
        and task.status = 'pending'
        and task.attempts = 0
    ) then
      raise exception 'a rejected project URL must leave the task pending (case %)', v_case;
    end if;
  end loop;

  -- لا قيمة مرفوضة بقيت في الترويسة: عدد الطلبات لم يتغير، والسرّ لم يُرسل.
  update vault.secrets set secret = 'https://auqqqwfjxrxizlmeweka.supabase.co'
  where name = 'project_url';

  delete from public.notification_outbox where dedupe_key like 'immediate-dispatch:rejected-%';
end
$$;

-- 3) منع التكرار: مهمة مرفوضة لا تُرسل -----------------------------------------
do $$
declare
  v_before integer;
  v_after integer;
  v_stored integer;
begin
  select count(*) into v_before from net.http_calls;

  begin
    insert into public.notification_outbox (recipient_user_id, event_type, dedupe_key, payload)
    values ('b0000000-0000-0000-0000-00000000000b', 'message', 'immediate-dispatch:first', '{}'::jsonb);
    raise exception 'the dedupe key must reject the same event twice';
  exception
    when unique_violation then null;
  end;

  select count(*) into v_after from net.http_calls;
  if v_after <> v_before then
    raise exception 'a rejected duplicate must dispatch nothing (% → %)', v_before, v_after;
  end if;

  select count(*) into v_stored
  from public.notification_outbox
  where dedupe_key = 'immediate-dispatch:first';
  if v_stored <> 1 then
    raise exception 'the rejected duplicate must not be stored, found %', v_stored;
  end if;
end
$$;

-- 4) المسار الفوري وCron: مهمة واحدة لعامل واحد ---------------------------------
set role service_role;

do $$
declare
  v_pending uuid;
  v_retry uuid;
  v_claimed uuid;
  v_count integer;
begin
  select task.id into v_pending
  from public.notification_outbox as task
  where task.dedupe_key = 'immediate-dispatch:second';

  select claimed.id into v_claimed
  from public.aani_claim_notification_outbox('immediate-worker-a', 100) as claimed
  where claimed.id = v_pending;
  if v_claimed is null then
    raise exception 'the worker must claim the dispatched task';
  end if;

  select count(*) into v_count
  from public.aani_claim_notification_outbox('immediate-worker-b', 10) as claimed
  where claimed.id = v_pending;
  if v_count <> 0 then
    raise exception 'a claimed task must not be claimed again, found %', v_count;
  end if;

  if public.aani_complete_notification_outbox(v_pending, 'sent', 'immediate-worker-b') then
    raise exception 'another worker must not complete a task it does not hold';
  end if;

  if not public.aani_complete_notification_outbox(v_pending, 'sent', 'immediate-worker-a') then
    raise exception 'the holding worker must complete the task';
  end if;

  select count(*) into v_count
  from public.aani_claim_notification_outbox('immediate-worker-c', 10) as claimed
  where claimed.id = v_pending;
  if v_count <> 0 then
    raise exception 'a completed task must not be claimed again, found %', v_count;
  end if;

  -- إعادة الجدولة بالـBackoff: تعود pending، ولا يلتقطها عامل قبل موعدها.
  insert into public.notification_outbox (recipient_user_id, event_type, dedupe_key, payload)
  values ('c0000000-0000-0000-0000-00000000000c', 'notification', 'immediate-dispatch:retry', '{}'::jsonb)
  returning id into v_retry;

  perform public.aani_claim_notification_outbox('immediate-worker-a', 100);
  if not public.aani_complete_notification_outbox(v_retry, 'pending', 'immediate-worker-a', 'transient', null, 60) then
    raise exception 'a transient failure must reschedule the task';
  end if;

  select count(*) into v_count
  from public.aani_claim_notification_outbox('immediate-worker-d', 10) as claimed
  where claimed.id = v_retry;
  if v_count <> 0 then
    raise exception 'a rescheduled task must not be claimed before its time, found %', v_count;
  end if;
end
$$;

reset role;

\echo 'push outbox immediate dispatch: all assertions passed'
