-- =====================================================================
-- اختبار غلاف التعطيل على دوال SECURITY DEFINER (PostgreSQL 17، معزول)
-- =====================================================================
-- يُشغَّل بعد: 20271206000000، ثم fixture، ثم 20271207000000 مرتين
-- (التطبيق وإعادة التطبيق). لا يستخدم Supabase الإنتاجي.
--
-- يثبت:
--   * كل دالة قراءة SECURITY DEFINER قابلة للاستدعاء من العميل صارت غلافاً
--     يرفع 42501 للحساب المعطّل قبل الوصول إلى البيانات (تغذية/رسائل/كتابة).
--   * الاستثناءات (الطعن، شاشة التعطيل، الصلاحيات) تعمل للحساب المعطّل.
--   * دوال سياسات RLS وIMMUTABLE لم تُغلَّف، وTABLE بقيمة افتراضية سُجّلت.
--   * المستخدم الطبيعي يعمل كما قبل (نجاح كامل).
--   * بعد انتهاء مدة التعطيل أو قبول الطعن يعود الوصول.
-- =====================================================================

\set ON_ERROR_STOP on

\set fin 'a0000000-0000-0000-0000-000000000001'
\set adm1 'a0000000-0000-0000-0000-000000000002'
\set usr 'a0000000-0000-0000-0000-000000000004'

-- أدوات الاختبار (SECURITY INVOKER: تنفّذ بصلاحية المستدعي).
create or replace function public.aani_guard_test_assert(p_condition boolean, p_message text)
returns void
language plpgsql
as $$
begin
  if p_condition is not true then
    raise exception 'ASSERT: %', p_message;
  end if;
end
$$;

create or replace function public.aani_guard_test_expect(p_sql text, p_state text)
returns void
language plpgsql
as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlstate <> p_state then
      raise exception 'ASSERT: expected %, got % (%) for %', p_state, sqlstate, sqlerrm, p_sql;
    end if;
    return;
  end;
  raise exception 'ASSERT: statement passed but % was expected: %', p_state, p_sql;
end
$$;

-- ---------------------------------------------------------------------
-- 1) البنية: أغلقة موجودة، والدوال المحفوظة لم تُغلَّف
-- ---------------------------------------------------------------------
do $$
declare
  v_wrapped integer;
  v_volatility "char";
  v_definer boolean;
begin
  -- التحقق الخادمي نفسه غير قابل للاستدعاء من العميل.
  if has_function_privilege('authenticated', 'public.aani_assert_not_suspended()', 'execute') then
    raise exception 'ASSERT: the suspension guard must NOT be client-callable';
  end if;

  -- نسخة داخلية لكل دالة اختبارية قابلة للاستدعاء (إثبات التغليف).
  if to_regprocedure('public.aani_guard_test_feed__suspended_impl()') is null then
    raise exception 'ASSERT: the feed definer function was not wrapped';
  end if;
  if to_regprocedure('public.aani_guard_test_messages__suspended_impl()') is null then
    raise exception 'ASSERT: the messages definer function was not wrapped';
  end if;
  if to_regprocedure('public.aani_guard_test_rows__suspended_impl()') is null then
    raise exception 'ASSERT: the setof definer function was not wrapped';
  end if;
  if to_regprocedure('public.aani_guard_test_touch__suspended_impl(text)') is null then
    raise exception 'ASSERT: the write definer function was not wrapped';
  end if;
  if to_regprocedure('public.aani_guard_test_table__suspended_impl(integer)') is null then
    raise exception 'ASSERT: the table definer function was not wrapped';
  end if;

  -- الغلاف نفسه SECURITY DEFINER ويحفظ التقلّب (STABLE) ويقيّد search_path.
  select prosecdef, provolatile into v_definer, v_volatility
  from pg_proc
  where proname = 'aani_guard_test_feed'
    and pronamespace = 'public'::regnamespace
    and pronargs = 0;
  if v_definer is not true then
    raise exception 'ASSERT: the wrapper must stay SECURITY DEFINER';
  end if;
  if v_volatility <> 's' then
    raise exception 'ASSERT: the wrapper must keep STABLE volatility (got %)', v_volatility;
  end if;
  if not exists (
    select 1 from pg_proc
    where proname = 'aani_guard_test_feed'
      and pronamespace = 'public'::regnamespace
      and proconfig::text like '%search_path=%'
  ) then
    raise exception 'ASSERT: the wrapper must pin search_path';
  end if;

  -- الصلاحيات: authenticated وحدها.
  if has_function_privilege('anon', 'public.aani_guard_test_feed()', 'execute') then
    raise exception 'ASSERT: anon must NOT execute the wrapped read';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_guard_test_feed()', 'execute') then
    raise exception 'ASSERT: authenticated must execute the wrapped read';
  end if;

  -- ما لا يُغلَّف بأمان يُسجَّل صراحةً.
  if not exists (
    select 1 from public.aani_suspension_unguarded_functions
    where function_name = 'aani_guard_test_table_default'
  ) then
    raise exception 'ASSERT: the unguardable table function must be recorded';
  end if;
  if not exists (
    select 1 from public.aani_suspension_unguarded_functions
    where function_name = 'aani_guard_test_immutable'
  ) then
    raise exception 'ASSERT: the immutable function must be recorded';
  end if;

  -- دالة سياسة RLS لم تُغلَّف (وإلا رفع كل فحص سياسة استثناءً).
  if to_regprocedure('public.aani_guard_test_policy_helper__suspended_impl(uuid)') is not null then
    raise exception 'ASSERT: a policy helper must NOT be wrapped';
  end if;
  if to_regprocedure('public.aani_guard_test_immutable__suspended_impl(integer)') is not null then
    raise exception 'ASSERT: an immutable function must NOT be wrapped';
  end if;

  -- عدد الأغلفة في هذه القاعدة أكبر من ثلاثة (كل الدوال القابلة للاستدعاء).
  select count(*) into v_wrapped
  from pg_proc
  where pronamespace = 'public'::regnamespace
    and proname like '%\_\_suspended\_impl' escape '\';
  if v_wrapped < 5 then
    raise exception 'ASSERT: expected several wrapped functions, got %', v_wrapped;
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 2) حساب معطّل: كل قراءة مجتمع عبر RPC مرفوضة 42501
-- ---------------------------------------------------------------------
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);

select public.aani_test_assert(
  (public.aani_admin_suspend_user('a0000000-0000-0000-0000-000000000004', 'إساءة متكررة في النشر', null) ->> 'ok')::boolean,
  'suspending the account must succeed'
);

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'usr', false);

select public.aani_guard_test_expect('select public.aani_guard_test_feed()', '42501');
select public.aani_guard_test_expect('select public.aani_guard_test_messages()', '42501');
select public.aani_guard_test_expect('select * from public.aani_guard_test_rows()', '42501');
select public.aani_guard_test_expect('select public.aani_guard_test_table(1)', '42501');
select public.aani_guard_test_expect($sql$select public.aani_guard_test_touch('منشور مرفوض')$sql$, '42501');

-- الاستثناءات تعمل للحساب المعطّل: شاشة التعطيل وطعنه.
select public.aani_guard_test_assert(
  (public.aani_admin_my_suspension() ->> 'suspended')::boolean,
  'the suspension screen must still read its own state'
);
select public.aani_guard_test_assert(
  (public.aani_admin_my_suspension() ->> 'canAppeal')::boolean,
  'the suspended account must be able to submit an appeal'
);

-- حارس سياسة RLS لا يرفع استثناءً للحساب المعطّل (يعود بمنطقه).
select public.aani_guard_test_assert(
  public.aani_guard_test_policy_helper(auth.uid()) is not null,
  'the policy helper must stay callable under restrictive policies'
);

-- ---------------------------------------------------------------------
-- 3) انتهاء مدة التعطيل يعيد الوصول بلا تدخل إداري
-- ---------------------------------------------------------------------
reset role;

update public.aani_admin_suspensions
  set end_at = now() - interval '1 minute'
  where user_id = 'a0000000-0000-0000-0000-000000000004'
    and state = 'active';

set role authenticated;
select set_config('request.jwt.claim.sub', :'usr', false);

select public.aani_guard_test_assert(
  (public.aani_admin_my_suspension() ->> 'suspended')::boolean is false,
  'an expired suspension must not block the account'
);
select public.aani_guard_test_assert(
  (select jsonb_array_length(public.aani_guard_test_feed())) = 2,
  'the expired suspension must restore the feed read'
);

-- ---------------------------------------------------------------------
-- 4) قبول الطعن يعيد الوصول، والرفض يبقيه محجوباً
-- ---------------------------------------------------------------------
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);

select (public.aani_admin_suspend_user(
  'a0000000-0000-0000-0000-000000000004', 'تعطيل ثانٍ للاختبار', null
) ->> 'suspension_id') as guard_susp \gset

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'usr', false);

select public.aani_guard_test_expect('select public.aani_guard_test_feed()', '42501');

select (public.aani_admin_submit_appeal(
  'سبب اعتراض واضح', 'a0000000-0000-0000-0000-000000000004/guard.png'
) ->> 'appeal_id') as guard_appeal \gset

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);

-- الرفض يبقي التعطيل، فتبقى القراءة محجوبة.
select public.aani_guard_test_assert(
  (public.aani_admin_review_appeal(:'guard_appeal'::uuid, 'rejected', 'مخالفة سياسة النشر') ->> 'still_suspended')::boolean,
  'a rejection must keep the suspension'
);

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'usr', false);
select public.aani_guard_test_expect('select public.aani_guard_test_feed()', '42501');

-- طعن جديد ثم قبول ⇒ يعود الوصول.
select (public.aani_admin_submit_appeal(
  'طعن ثانٍ بعد الرفض', 'a0000000-0000-0000-0000-000000000004/guard2.png'
) ->> 'appeal_id') as guard_appeal2 \gset

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);
select public.aani_guard_test_assert(
  (public.aani_admin_review_appeal(:'guard_appeal2'::uuid, 'accepted', 'قبول الطعن') ->> 'still_suspended')::boolean is false,
  'accepting the appeal must reinstate the account'
);

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'usr', false);
select public.aani_guard_test_assert(
  (select jsonb_array_length(public.aani_guard_test_feed())) = 2,
  'the accepted appeal must restore the feed read'
);

-- ---------------------------------------------------------------------
-- 5) المستخدم الطبيعي: كل المسارات تعمل كما قبل الحماية
-- ---------------------------------------------------------------------
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'fin', false);

select public.aani_guard_test_assert(
  (select jsonb_array_length(public.aani_guard_test_feed())) = 2,
  'a normal account must read the feed'
);
select public.aani_guard_test_assert(
  (select jsonb_array_length(public.aani_guard_test_messages())) >= 0,
  'a normal account must read messages'
);
select public.aani_guard_test_assert(
  (select count(*) from public.aani_guard_test_rows()) = 2,
  'a normal account must read the setof function'
);
select public.aani_guard_test_assert(
  (select count(*) from public.aani_guard_test_table(1)) = 1,
  'a normal account must read the table function'
);

reset role;
select set_config('request.jwt.claim.sub', '', false);
