-- Aani Notification Diagnostics — موارد اختيارية خاصة بالأداة فقط
--
-- هذا الملف لا يُطبَّق تلقائياً، ولا يُنفَّذ في الإنتاج من داخل التطبيق.
-- الأداة تعمل بدونه: تقرأ device_tokens بصلاحية المستخدم، وتحفظ التقارير محلياً،
-- وتُعلن UNSUPPORTED لقراءة notification_outbox.
--
-- كل الكائنات هنا مسبوقة بـnotification_diagnostic_ ولا تستبدل شيئاً قائماً.
-- الحذف الكامل: راجع REMOVAL.md (قسم 3.7).
--
-- التطبيق يدوياً بعد المراجعة:
--   psql "$DATABASE_URL" -f notification_diagnostics.sql

begin;

-- =====================================================================
-- 1. قائمة سماح المسؤولين (إدراج من جهة الخادم فقط)
-- =====================================================================
create table if not exists public.notification_diagnostic_admins (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  note text
);

alter table public.notification_diagnostic_admins enable row level security;
-- لا سياسة للمستخدم: القراءة والكتابة عبر service_role أو SQL فقط.
revoke all on table public.notification_diagnostic_admins from public, anon, authenticated;
grant select, insert, update, delete on table public.notification_diagnostic_admins to service_role;

-- =====================================================================
-- 2. تشغيلات الفحص
-- =====================================================================
create table if not exists public.notification_diagnostic_runs (
  id text primary key,
  diagnostic_id text,
  user_id uuid references public.profiles (id) on delete cascade,
  verdict text not null check (verdict in ('PASS', 'FAIL', 'INCONCLUSIVE')),
  duration_ms integer not null default 0 check (duration_ms >= 0),
  platform text not null default 'web',
  report jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists notification_diagnostic_runs_created_idx
  on public.notification_diagnostic_runs (created_at desc);

create index if not exists notification_diagnostic_runs_user_idx
  on public.notification_diagnostic_runs (user_id, created_at desc);

-- =====================================================================
-- 3. أحداث المراحل (سجل مختصر لكل تشغيل)
-- =====================================================================
create table if not exists public.notification_diagnostic_events (
  id uuid primary key default gen_random_uuid(),
  run_id text not null references public.notification_diagnostic_runs (id) on delete cascade,
  stage text not null,
  status text not null,
  at timestamptz,
  detail text,
  created_at timestamptz not null default now()
);

create index if not exists notification_diagnostic_events_run_idx
  on public.notification_diagnostic_events (run_id);

alter table public.notification_diagnostic_events enable row level security;
revoke all on table public.notification_diagnostic_events from public, anon;

-- =====================================================================
-- 4. دالة صلاحية المسؤول — تُنشأ قبل أي سياسة تستدعيها
-- =====================================================================
create or replace function public.aani_notification_diagnostics_is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.notification_diagnostic_admins as admin
    where admin.user_id = (select auth.uid())
  );
$$;

revoke all on function public.aani_notification_diagnostics_is_admin() from public, anon;
grant execute on function public.aani_notification_diagnostics_is_admin() to authenticated, service_role;

-- =====================================================================
-- 5. RLS: المسؤول يقرأ ويكتب تشغيلاته، وغيره لا يرى شيئاً
-- =====================================================================
alter table public.notification_diagnostic_runs enable row level security;
revoke all on table public.notification_diagnostic_runs from public, anon;
grant select, insert on table public.notification_diagnostic_runs to authenticated;
grant select, insert, update, delete on table public.notification_diagnostic_runs to service_role;

drop policy if exists "diagnostics read own runs" on public.notification_diagnostic_runs;
create policy "diagnostics read own runs"
  on public.notification_diagnostic_runs for select to authenticated
  using ((select auth.uid()) = user_id or public.aani_notification_diagnostics_is_admin());

drop policy if exists "diagnostics admin writes runs" on public.notification_diagnostic_runs;
create policy "diagnostics admin writes runs"
  on public.notification_diagnostic_runs for insert to authenticated
  with check ((select auth.uid()) = user_id and public.aani_notification_diagnostics_is_admin());

drop policy if exists "diagnostics read run events" on public.notification_diagnostic_events;
create policy "diagnostics read run events"
  on public.notification_diagnostic_events for select to authenticated
  using (
    exists (
      select 1 from public.notification_diagnostic_runs as run
      where run.id = notification_diagnostic_events.run_id
        and (run.user_id = (select auth.uid()) or public.aani_notification_diagnostics_is_admin())
    )
  );

-- لا كتابة مباشرة على الأحداث من الواجهة: تُكتب عبر دالة الأداة وحدها.
grant select, insert on table public.notification_diagnostic_events to service_role;

-- =====================================================================
-- 6. ملخّص أجهزة المستخدم — قراءة فقط، بلا أي رمز
-- =====================================================================
create or replace function public.aani_notification_diagnostics_device_summary(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_active integer := 0;
  v_revoked integer := 0;
  v_duplicates integer := 0;
  v_latest timestamptz;
begin
  if auth.uid() is null then
    raise exception 'auth required' using errcode = '42501';
  end if;
  if auth.uid() <> p_user_id and not public.aani_notification_diagnostics_is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select
    count(*) filter (where device.revoked_at is null),
    count(*) filter (where device.revoked_at is not null),
    max(device.last_seen_at) filter (where device.revoked_at is null)
  into v_active, v_revoked, v_latest
  from public.device_tokens as device
  where device.user_id = p_user_id;

  select coalesce(sum(duplicate_count - 1), 0)
  into v_duplicates
  from (
    select count(*) as duplicate_count
    from public.device_tokens as device
    where device.user_id = p_user_id
      and device.revoked_at is null
      and device.installation_id is not null
    group by device.provider, device.installation_id
    having count(*) > 1
  ) as duplicated;

  return jsonb_build_object(
    'active', v_active,
    'revoked', v_revoked,
    'duplicates', v_duplicates,
    'latest_seen_at', v_latest
  );
end
$$;

revoke all on function public.aani_notification_diagnostics_device_summary(uuid) from public, anon;
grant execute on function public.aani_notification_diagnostics_device_summary(uuid) to authenticated, service_role;

-- =====================================================================
-- 7. ملخّص مهام الإرسال — قراءة فقط، مع عدد صفوف التسليم
-- =====================================================================
create or replace function public.aani_notification_diagnostics_outbox_summary(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_counts jsonb;
  v_recent jsonb;
begin
  if auth.uid() is null then
    raise exception 'auth required' using errcode = '42501';
  end if;
  if auth.uid() <> p_user_id and not public.aani_notification_diagnostics_is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select coalesce(jsonb_object_agg(status_counts.status, status_counts.total), '{}'::jsonb)
  into v_counts
  from (
    select task.status, count(*)::integer as total
    from public.notification_outbox as task
    where task.recipient_user_id = p_user_id
    group by task.status
  ) as status_counts;

  select coalesce(jsonb_agg(recent_task order by recent_task->>'created_at' desc), '[]'::jsonb)
  into v_recent
  from (
    select jsonb_build_object(
      'id', task.id,
      'event_type', task.event_type,
      'status', task.status,
      'attempts', task.attempts,
      'created_at', task.created_at,
      'available_at', task.available_at,
      'sent_at', task.sent_at,
      'last_error', left(coalesce(task.last_error, ''), 200),
      'delivery_count', coalesce(deliveries.total, 0),
      'sent_deliveries', coalesce(deliveries.sent, 0)
    ) as recent_task
    from public.notification_outbox as task
    left join (
      select
        delivery.outbox_id,
        count(*)::integer as total,
        count(*) filter (where delivery.status = 'sent')::integer as sent
      from public.notification_outbox_deliveries as delivery
      group by delivery.outbox_id
    ) as deliveries on deliveries.outbox_id = task.id
    where task.recipient_user_id = p_user_id
    order by task.created_at desc
    limit 10
  ) as recent;

  return jsonb_build_object('counts', v_counts, 'recent', v_recent);
end
$$;

revoke all on function public.aani_notification_diagnostics_outbox_summary(uuid) from public, anon;
grant execute on function public.aani_notification_diagnostics_outbox_summary(uuid) to authenticated, service_role;

-- =====================================================================
-- 8. حالة الجدولة — تعمل مع أو بدون pg_cron
-- =====================================================================
create or replace function public.aani_notification_diagnostics_cron_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_jobs integer := 0;
  v_last_run timestamptz;
  v_detail text;
begin
  if auth.uid() is null then
    raise exception 'auth required' using errcode = '42501';
  end if;
  if not public.aani_notification_diagnostics_is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if to_regclass('cron.job') is null then
    return jsonb_build_object(
      'available', false,
      'detail', 'pg_cron غير مثبّت على هذه القاعدة: لا جدولة داخلية.',
      'last_run', null
    );
  end if;

  execute 'select count(*)::integer from cron.job where jobname ilike ''%push%'''
  into v_jobs;

  if to_regclass('cron.job_run_details') is not null then
    execute 'select max(start_time) from cron.job_run_details where status = ''succeeded'''
    into v_last_run;
  end if;

  v_detail := case
    when v_jobs = 0 then 'لا مهمة جدولة لإرسال Push في cron.job.'
    else format('%s مهمة جدولة معرّفة.', v_jobs)
  end;

  return jsonb_build_object(
    'available', v_jobs > 0,
    'detail', v_detail,
    'last_run', v_last_run
  );
end
$$;

revoke all on function public.aani_notification_diagnostics_cron_status() from public, anon;
grant execute on function public.aani_notification_diagnostics_cron_status() to authenticated, service_role;

-- =====================================================================
-- 9. سياسة الاحتفاظ: حذف تشغيلات الأداة الأقدم من مدة محددة
-- =====================================================================
create or replace function public.aani_notification_diagnostics_prune(p_days integer default 7)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_days integer := greatest(1, least(coalesce(p_days, 7), 90));
  v_deleted integer := 0;
begin
  if auth.uid() is null then
    raise exception 'auth required' using errcode = '42501';
  end if;
  if not public.aani_notification_diagnostics_is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  delete from public.notification_diagnostic_runs as run
  where run.created_at < now() - make_interval(days => v_days);
  get diagnostics v_deleted = row_count;
  return v_deleted;
end
$$;

revoke all on function public.aani_notification_diagnostics_prune(integer) from public, anon;
grant execute on function public.aani_notification_diagnostics_prune(integer) to authenticated, service_role;

-- =====================================================================
-- 10. زرع أولي: كل مؤسس Sandbox مسؤولاً عن الأداة (إن وُجد الجدول)
--     بلا هذا يبقى الجدول فارغاً ولا يفتح أحد الصفحة بعد تطبيق الملف.
-- =====================================================================
do $$
begin
  if to_regclass('sandbox.founders') is not null then
    insert into public.notification_diagnostic_admins (user_id, note)
    select founder.user_id, 'منقول من sandbox.founders عند تطبيق موارد الأداة'
    from sandbox.founders as founder
    on conflict (user_id) do nothing;
  end if;
end
$$;

notify pgrst, 'reload schema';

commit;
