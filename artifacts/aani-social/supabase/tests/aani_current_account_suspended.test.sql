\set ON_ERROR_STOP on
\pset pager off

-- =====================================================================
-- دالة صاحب الجلسة (20271214000000) — PostgreSQL فقط.
--
-- يثبت: الدالة موجودة بالعقد المطلوب (Boolean، definer، stable،
-- search_path مثبت)، ولا تُمنح لـPUBLIC ولا anon، وتُمنح لـauthenticated،
-- وتُرجع false للحساب غير الموقوف وtrue للموقوف عبر auth.uid() وحده،
-- ولا تُستدعى مجهولة الهوية (42501 لـanon)، والتعطيل المنتهي لا يُعدّ فعّالاً.
-- CI يبني المخطط المصغّر ثم يطبّق الترحيل مرتين قبل هذا الملف (إعادة التطبيق).
-- لا Supabase ولا شبكة: كل ما هنا مخطط مصغّر في PostgreSQL المحلي.
-- =====================================================================

truncate table public.aani_admin_suspensions;

-- ---------------------------------------------------------------------
-- 1) العقد: Boolean + SECURITY DEFINER + STABLE + search_path مثبت
-- ---------------------------------------------------------------------
do $$
declare
  v_oid oid := to_regprocedure('public.aani_current_account_suspended()');
  v_proc record;
  v_source text;
begin
  if v_oid is null then
    raise exception 'ASSERT: public.aani_current_account_suspended() is missing';
  end if;

  select proc.prosecdef, proc.provolatile, proc.prorettype, proc.proconfig, proc.prosrc
    into v_proc
  from pg_proc as proc
  where proc.oid = v_oid;

  if v_proc.prosecdef is not true then
    raise exception 'ASSERT: the function must be SECURITY DEFINER';
  end if;
  if v_proc.provolatile <> 's' then
    raise exception 'ASSERT: the function must be STABLE';
  end if;
  if v_proc.prorettype <> 'boolean'::regtype then
    raise exception 'ASSERT: the function must return boolean';
  end if;
  if v_proc.proconfig is null
     or not (array_to_string(v_proc.proconfig, ',') ~ '^search_path=(""|)$') then
    raise exception 'ASSERT: the function must pin search_path to an empty value';
  end if;

  v_source := coalesce(v_proc.prosrc, '');
  if v_source not like '%aani_admin_is_suspended%' then
    raise exception 'ASSERT: the function must forward to the existing aani_admin_is_suspended';
  end if;
  if v_source not like '%auth.uid()%' then
    raise exception 'ASSERT: the function must read the session user with auth.uid()';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 2) الصلاحيات: authenticated وحده، ولا anon ولا PUBLIC
-- ---------------------------------------------------------------------
do $$
begin
  if has_function_privilege('anon', 'public.aani_current_account_suspended()', 'EXECUTE') then
    raise exception 'ASSERT: anon must not execute the function';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_current_account_suspended()', 'EXECUTE') then
    raise exception 'ASSERT: authenticated must execute the function';
  end if;
  if exists (
    select 1
    from pg_proc as proc,
         lateral aclexplode(coalesce(proc.proacl, acldefault('f', proc.proowner))) as acl
    where proc.oid = 'public.aani_current_account_suspended()'::regprocedure
      and acl.grantee = 0
      and acl.privilege_type = 'EXECUTE'
  ) then
    raise exception 'ASSERT: PUBLIC must not execute the function';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 3) السلوك بجلسة المستخدم: Boolean صريح لحساب صاحب الجلسة وحده
--    (الكتابة في جدول التعطيل هنا بصلاحيات المخطط الاختباري، والقراءة
--     عبر الدالة بجلسة authenticated — كما يفعل عميل التطبيق.)
-- ---------------------------------------------------------------------
-- حساب غير موقوف: false
set role authenticated;
select set_config('aani.test_uid', '00000000-0000-4000-8000-000000000001', false);
do $$
begin
  if public.aani_current_account_suspended() is not false then
    raise exception 'ASSERT: an ordinary account must read as false';
  end if;
end
$$;
reset role;

-- حساب موقوف: true
insert into public.aani_admin_suspensions (user_id, state, start_at)
values ('00000000-0000-4000-8000-000000000001', 'active', now());

set role authenticated;
select set_config('aani.test_uid', '00000000-0000-4000-8000-000000000001', false);
do $$
begin
  if public.aani_current_account_suspended() is not true then
    raise exception 'ASSERT: a suspended account must read as true';
  end if;
end
$$;
reset role;

-- تعطيل منتهٍ: false
update public.aani_admin_suspensions
   set end_at = now() - interval '1 minute'
 where user_id = '00000000-0000-4000-8000-000000000001';

set role authenticated;
select set_config('aani.test_uid', '00000000-0000-4000-8000-000000000001', false);
do $$
begin
  if public.aani_current_account_suspended() is not false then
    raise exception 'ASSERT: an ended suspension must read as false';
  end if;
end
$$;
reset role;

-- حساب آخر موقوف لا يُغيّر نتيجة صاحب الجلسة
insert into public.aani_admin_suspensions (user_id, state, start_at)
values ('00000000-0000-4000-8000-000000000002', 'active', now());

set role authenticated;
select set_config('aani.test_uid', '00000000-0000-4000-8000-000000000001', false);
do $$
begin
  if public.aani_current_account_suspended() is not false then
    raise exception 'ASSERT: another suspended account must not affect the session user';
  end if;
end
$$;
reset role;

-- ---------------------------------------------------------------------
-- 4) مجهول الهوية: لا استدعاء (42501)، ولا false تُفهم كسماح
-- ---------------------------------------------------------------------
set role anon;

do $$
declare
  v_refused boolean := false;
begin
  begin
    perform public.aani_current_account_suspended();
  exception when insufficient_privilege then
    v_refused := true;
  end;
  if not v_refused then
    raise exception 'ASSERT: an anonymous caller must be refused';
  end if;
end
$$;

reset role;

\echo 'aani_current_account_suspended: all assertions passed'
