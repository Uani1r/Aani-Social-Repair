begin;

-- =====================================================================
-- 20271214000000 — استعادة public.aani_current_account_suspended() وحدها
--
-- السبب الجذري لفشل رفع المنشورات والصور والفيديوهات في الإنتاج (HTTP 503):
-- مسار توقيع الرفع `/api/media/imagekit-auth` يفحص التعطيل عبر
-- `POST /rest/v1/rpc/aani_current_account_suspended`، فإذا غابت الدالة من
-- مخطط PostgREST رجع الفحص غير ناجح (404/جسم ليس Boolean) فرفض الخادم إصدار
-- التوقيع بـ503 ولم يظهر أي منشور أو صورة أو فيديو أو ريل.
--
-- هذا الترحيل يُنشئ الدالة بترحيل جديد مستقل، بلا اعتماد على 20271206000000،
-- ولا يعدّل 20271207/20271208 ولا `aani_assert_not_suspended` ولا صلاحياته ولا
-- أي ميزة أخرى. إعادة تطبيقه آمنة (create or replace + revoke متكرر).
--
-- العقد:
--   * تُرجع Boolean: true إذا كان صاحب الجلسة (auth.uid()) موقوفاً فعّالاً،
--     وfalse إذا لم يكن موقوفاً أو لم توجد جلسة (auth.uid() = null).
--   * تُفوَّض الحالة إلى public.aani_admin_is_suspended(uuid) الموجودة فعلاً
--     (20271201000001) — لا تعريف ثانٍ لقاعدة التعطيل هنا.
--   * SECURITY DEFINER + STABLE + search_path = '' — قراءة بصلاحيات المالك
--     وبلا مسار بحث يعتمد على المستدعي.
--   * لا تُمنح لـPUBLIC ولا anon (لا استدعاء مجهول الهوية)، وتُمنح
--     لـauthenticated وحده: جلسة المستخدم هي مدخلها الوحيد.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) تحقق المتطلبات: لا يُعاد تعريف أي دالة أمنية مشتركة
-- ---------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.aani_admin_is_suspended(uuid)') is null then
    raise exception 'apply 20271201000001 (aani_admin_is_suspended) before 20271214000000';
  end if;
  if to_regproc('auth.uid') is null then
    raise exception 'auth.uid() is missing: this migration needs the Supabase auth schema';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 2) الدالة: Boolean صريح لصاحب الجلسة وحده
-- ---------------------------------------------------------------------
create or replace function public.aani_current_account_suspended()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.aani_admin_is_suspended(auth.uid()), false);
$$;

comment on function public.aani_current_account_suspended() is
  'هل صاحب الجلسة (auth.uid) موقوف فعّالاً الآن؟ Boolean لسياسات RLS ومسار توقيع الرفع، ولا يكشف حالة حساب آخر.';

-- ---------------------------------------------------------------------
-- 3) الصلاحيات: authenticated وحده، ولا استدعاء مجهول الهوية
-- ---------------------------------------------------------------------
revoke all on function public.aani_current_account_suspended() from public, anon, authenticated;
grant execute on function public.aani_current_account_suspended() to authenticated;

-- ---------------------------------------------------------------------
-- 4) تحقق داخلي: الوجود والعقد والصلاحيات والتفويض (آمن عند التكرار)
-- ---------------------------------------------------------------------
do $$
declare
  v_oid oid := to_regprocedure('public.aani_current_account_suspended()');
  v_proc record;
  v_source text;
  v_public_execute boolean := false;
begin
  if v_oid is null then
    raise exception 'ASSERT: public.aani_current_account_suspended() was not created';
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
    raise exception 'ASSERT: the function must forward to aani_admin_is_suspended';
  end if;
  if v_source not like '%auth.uid()%' then
    raise exception 'ASSERT: the function must check the session user with auth.uid()';
  end if;

  if has_function_privilege('anon', 'public.aani_current_account_suspended()', 'EXECUTE') then
    raise exception 'ASSERT: anon must not execute the function';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_current_account_suspended()', 'EXECUTE') then
    raise exception 'ASSERT: authenticated must execute the function';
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
    raise exception 'ASSERT: PUBLIC must not execute the function';
  end if;
end
$$;

notify pgrst, 'reload schema';

commit;
