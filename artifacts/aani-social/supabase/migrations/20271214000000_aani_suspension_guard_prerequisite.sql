begin;

-- =====================================================================
-- 20271214000000 — متطلب أمني: حارس التعطيل الخادمي وحده
--
-- الغرض: توفير public.aani_assert_not_suspended() كمتطلب مسبق لأي دالة تقرأ
-- بيانات المستخدم، بلا اعتماد على ترحيل سابق: هذا الملف لا يطبّق 20271207000000
-- ولا 20271208000000 ولا يعدّل أي ترحيل مسجّل، ويكتفي بالدالة وحدها.
--
-- العقد:
--   * SECURITY DEFINER + STABLE + search_path = '' — لا قراءة بصلاحيات المستدعي.
--   * بلا هوية (auth.uid() = null): لا يمنع شيئاً. مهام النظام (service_role،
--     cron، الهجرات، المهام الخلفية) لا تُحجب لغياب جلسة مستخدم.
--   * حساب معطّل فعّالاً (public.aani_admin_is_suspended): يرفع 42501.
--   * لا تُمنح لـPUBLIC ولا anon ولا authenticated: ليست مسار عميل، بل فحص
--     داخلي تستدعيه دوال SECURITY DEFINER أخرى.
--
-- إعادة التطبيق آمنة (create or replace + revoke متكرر).
-- =====================================================================

create or replace function public.aani_assert_not_suspended()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
begin
  -- لا هوية: مهمة نظام، لا مستخدم. لا نمنع.
  if actor_id is null then
    return;
  end if;

  -- الحساب المعطّل: رفض خادمي صريح، قبل أي قراءة أو كتابة في المستدعي.
  if public.aani_admin_is_suspended(actor_id) then
    raise exception 'account suspended' using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.aani_assert_not_suspended() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- تحقق داخلي: الدالة موجودة، وبالعقد المطلوب، وغير قابلة للاستدعاء من العميل
-- ---------------------------------------------------------------------
do $$
declare
  v_oid oid := to_regprocedure('public.aani_assert_not_suspended()');
  v_proc record;
  v_public_execute boolean := false;
begin
  if v_oid is null then
    raise exception 'ASSERT: public.aani_assert_not_suspended() was not created';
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

  if to_regrole('anon') is not null
     and has_function_privilege('anon', 'public.aani_assert_not_suspended()', 'EXECUTE') then
    raise exception 'ASSERT: anon must not execute the guard';
  end if;

  if to_regrole('authenticated') is not null
     and has_function_privilege('authenticated', 'public.aani_assert_not_suspended()', 'EXECUTE') then
    raise exception 'ASSERT: authenticated must not execute the guard';
  end if;

  select exists (
    select 1
    from pg_proc as proc,
         lateral aclexplode(coalesce(proc.proacl, acldefault('f', proc.proowner))) as acl
    where proc.oid = v_oid
      and acl.grantee = 0
      and acl.privilege_type = 'EXECUTE'
  ) into v_public_execute;

  if v_public_execute then
    raise exception 'ASSERT: PUBLIC must not execute the guard';
  end if;
end
$$;

notify pgrst, 'reload schema';

commit;
