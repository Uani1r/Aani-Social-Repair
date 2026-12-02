\set ON_ERROR_STOP on
\pset pager off

-- =====================================================================
-- متطلب حارس التعطيل (20271212500000) — PostgreSQL فقط.
-- يثبت: الدالة موجودة بالعقد المطلوب، وغير قابلة للاستدعاء من العميل،
-- ولا تمنع مهام النظام بلا هوية، وترفض الحساب المعطّل بـ42501، وتعود بعد
-- رفع التعطيل. CI يطبّق الترحيل مرتين قبل هذا الملف (إعادة التطبيق).
-- =====================================================================

truncate table public.aani_admin_suspensions;

-- 1) العقد: SECURITY DEFINER + STABLE + void + search_path مثبت
do $$
declare
  v_oid oid := to_regprocedure('public.aani_assert_not_suspended()');
  v_proc record;
begin
  if v_oid is null then
    raise exception 'ASSERT: public.aani_assert_not_suspended() is missing';
  end if;

  select proc.prosecdef, proc.provolatile, proc.prorettype, proc.proconfig
    into v_proc
  from pg_proc as proc
  where proc.oid = v_oid;

  if v_proc.prosecdef is not true then
    raise exception 'ASSERT: the guard must be SECURITY DEFINER';
  end if;
  if v_proc.provolatile <> 's' then
    raise exception 'ASSERT: the guard must be STABLE';
  end if;
  if v_proc.prorettype <> 'void'::regtype then
    raise exception 'ASSERT: the guard must return void';
  end if;
  if v_proc.proconfig is null
     or not (array_to_string(v_proc.proconfig, ',') ~ '^search_path=(""|)$') then
    raise exception 'ASSERT: the guard must pin search_path to an empty value';
  end if;

  -- 2) الصلاحيات: ليست مسار عميل
  if has_function_privilege('anon', 'public.aani_assert_not_suspended()', 'EXECUTE') then
    raise exception 'ASSERT: anon must not execute the guard';
  end if;
  if has_function_privilege('authenticated', 'public.aani_assert_not_suspended()', 'EXECUTE') then
    raise exception 'ASSERT: authenticated must not execute the guard';
  end if;
  if exists (
    select 1
    from pg_proc as proc,
         lateral aclexplode(coalesce(proc.proacl, acldefault('f', proc.proowner))) as acl
    where proc.oid = v_oid
      and acl.grantee = 0
      and acl.privilege_type = 'EXECUTE'
  ) then
    raise exception 'ASSERT: PUBLIC must not execute the guard';
  end if;
end
$$;

-- 3) بلا هوية: مهمة نظام، لا تُمنع
do $$
begin
  perform set_config('aani.test_uid', '', false);
  perform public.aani_assert_not_suspended();
end
$$;

-- 4) حساب طبيعي: لا يُمنع
do $$
begin
  perform set_config('aani.test_uid', '00000000-0000-4000-8000-000000000001', false);
  perform public.aani_assert_not_suspended();
end
$$;

-- 5) حساب معطّل: 42501
insert into public.aani_admin_suspensions (user_id, state, start_at)
values ('00000000-0000-4000-8000-000000000001', 'active', now());

do $$
declare
  v_refused boolean := false;
begin
  perform set_config('aani.test_uid', '00000000-0000-4000-8000-000000000001', false);
  begin
    perform public.aani_assert_not_suspended();
  exception when sqlstate '42501' then
    v_refused := true;
  end;
  if not v_refused then
    raise exception 'ASSERT: a suspended account was allowed through the guard';
  end if;
end
$$;

-- 6) تعطيل منتهٍ: لا يُمنع (الفحص زمني)
update public.aani_admin_suspensions
   set end_at = now() - interval '1 minute'
 where user_id = '00000000-0000-4000-8000-000000000001';

do $$
begin
  perform set_config('aani.test_uid', '00000000-0000-4000-8000-000000000001', false);
  perform public.aani_assert_not_suspended();
end
$$;

-- 7) حساب آخر معطّل لا يؤثر على غيره
insert into public.aani_admin_suspensions (user_id, state, start_at)
values ('00000000-0000-4000-8000-000000000002', 'active', now());

do $$
begin
  perform set_config('aani.test_uid', '00000000-0000-4000-8000-000000000001', false);
  perform public.aani_assert_not_suspended();
end
$$;

\echo 'suspension guard prerequisite: all assertions passed'
