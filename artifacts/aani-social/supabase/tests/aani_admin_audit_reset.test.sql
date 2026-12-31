-- اختبار إعادة تعيين سجلات التدقيق الإداري (الترحيل 20280212000000)
-- على PostgreSQL مؤقت: harness/aani_admin_console_schema.sql ثم ترحيلات لوحة
-- الإدارة ثم الترحيل الجديد. لا يلمس أي مشروع Supabase حقيقي.

\set ON_ERROR_STOP on

-- 1) وجود الدالة وخصائصها وصلاحياتها.
do $$
declare
  v_proc record;
begin
  if to_regprocedure('public.aani_admin_reset_audit_log()') is null then
    raise exception 'ASSERT: public.aani_admin_reset_audit_log() is missing';
  end if;

  select p.prosecdef, p.provolatile, p.prorettype, p.proconfig
    into v_proc
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = 'aani_admin_reset_audit_log'
    and p.pronargs = 0;

  if not v_proc.prosecdef then
    raise exception 'ASSERT: reset function must be SECURITY DEFINER';
  end if;
  if v_proc.provolatile <> 'v' then
    raise exception 'ASSERT: reset function must be VOLATILE';
  end if;
  if v_proc.prorettype <> 'jsonb'::regtype then
    raise exception 'ASSERT: reset function must return jsonb';
  end if;
  if v_proc.proconfig is null
     or not (array_to_string(v_proc.proconfig, ',') ~ '^search_path=(""|)$') then
    raise exception 'ASSERT: reset function must set search_path = ''''';
  end if;

  if not has_function_privilege('authenticated', 'public.aani_admin_reset_audit_log()', 'execute') then
    raise exception 'ASSERT: authenticated must execute the reset function';
  end if;
  if has_function_privilege('anon', 'public.aani_admin_reset_audit_log()', 'execute') then
    raise exception 'ASSERT: anon must NOT execute the reset function';
  end if;
end
$$;

-- 2) جدول اختبار مستقل (TEMP) وصفوف تدقيق معروفة.
create temp table audit_reset_bystander (
  id integer primary key,
  note text not null
);
insert into audit_reset_bystander (id, note) values (1, 'keep-a'), (2, 'keep-b');

insert into public.aani_admin_audit_log (
  actor_user_id, action, target_type, target_id, reason, result, ref_type, ref_id, sensitive
) values
  ('a0000000-0000-0000-0000-000000000002', 'suspend_user', 'user',
   'a0000000-0000-0000-0000-000000000004', 'اختبار إعادة التعيين', 'ok',
   'user', 'a0000000-0000-0000-0000-000000000004', false),
  ('a0000000-0000-0000-0000-000000000002', 'verify_user', 'user',
   'a0000000-0000-0000-0000-000000000004', 'اختبار إعادة التعيين', 'ok',
   null, null, false),
  ('a0000000-0000-0000-0000-000000000002', 'grant_permission', 'user',
   'a0000000-0000-0000-0000-000000000004', 'اختبار إعادة التعيين', 'ok',
   null, null, false);

select set_config(
  'test.audit_expected_rows',
  (select count(*)::text from public.aani_admin_audit_log),
  false
);

-- 3) الحساب العادي لا يستطيع التنفيذ، والرفض لا يحذف أي سجل.
set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000004', false);
do $$
declare
  v_rejected boolean := false;
begin
  begin
    perform public.aani_admin_reset_audit_log();
  exception
    when insufficient_privilege then v_rejected := true;
  end;
  if not v_rejected then
    raise exception 'ASSERT: normal account must not reset the audit log';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

do $$
declare
  v_count integer;
begin
  select count(*) into v_count from public.aani_admin_audit_log;
  if v_count <> current_setting('test.audit_expected_rows')::integer then
    raise exception 'ASSERT: rejected reset deleted rows (% <> %)',
      v_count, current_setting('test.audit_expected_rows');
  end if;
end
$$;

-- 4) الحساب الإداري (admin.audit.read) ينفّذ: يحذف كل الصفوف ويعيد العدد الفعلي.
set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', false);
do $$
declare
  v_result jsonb;
  v_expected integer := current_setting('test.audit_expected_rows')::integer;
begin
  if not public.aani_admin_has_permission('admin.audit.read') then
    raise exception 'ASSERT: admin account must have admin.audit.read';
  end if;
  v_result := public.aani_admin_reset_audit_log();
  if (v_result->>'ok')::boolean is distinct from true then
    raise exception 'ASSERT: reset must return ok=true, got %', v_result;
  end if;
  if (v_result->>'deleted_count')::integer is distinct from v_expected then
    raise exception 'ASSERT: deleted_count % does not match actual %',
      v_result->>'deleted_count', v_expected;
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);

-- 5) السجل فارغ، والجدول المستقل سليم، ولا سجلات تدقيق جديدة بعد الحذف.
do $$
declare
  v_audit_count integer;
  v_bystander integer;
begin
  select count(*) into v_audit_count from public.aani_admin_audit_log;
  if v_audit_count <> 0 then
    raise exception 'ASSERT: audit log must be empty after reset, got % row(s)', v_audit_count;
  end if;
  select count(*) into v_bystander from audit_reset_bystander;
  if v_bystander <> 2 then
    raise exception 'ASSERT: independent test table must not be affected, got % row(s)', v_bystander;
  end if;
end
$$;

-- 6) إعادة التعيين على سجل فارغ تعيد صفراً بلا أثر.
set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', false);
do $$
declare
  v_result jsonb;
begin
  v_result := public.aani_admin_reset_audit_log();
  if (v_result->>'ok')::boolean is distinct from true
     or (v_result->>'deleted_count')::integer is distinct from 0 then
    raise exception 'ASSERT: empty reset must return ok=true and deleted_count=0, got %', v_result;
  end if;
end
$$;
reset role;
select set_config('request.jwt.claim.sub', '', false);
