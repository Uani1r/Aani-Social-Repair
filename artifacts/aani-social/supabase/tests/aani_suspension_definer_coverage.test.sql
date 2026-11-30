-- =====================================================================
-- اختبار تصنيف دوال SECURITY DEFINER القابلة للاستدعاء من العميل
-- =====================================================================
-- يُشغَّل بعد: 20271206000000، ثم fixture، ثم 20271207000000 مرتين،
-- ثم 20271208000000 مرتين. لا يستخدم Supabase الإنتاجي.
--
-- يثبت:
--   * كل SECURITY DEFINER قابلة للاستدعاء مصنَّفة مرة واحدة بسبب مغلق:
--     مغلَّفة، مستثناة بمبرر محدد، أو ممنوعة بسحب EXECUTE.
--   * المغلَّفة: النسخة الداخلية غير قابلة للاستدعاء، والحساب المعطّل يُرفض
--     على كل مسار مغلَّف موجود في هذه القاعدة، والمستخدم الطبيعي لا يُمنع.
--   * الممنوعة (IMMUTABLE، TABLE بقيمة افتراضية، record، إجراء): النداء
--     يُرفض بالصلاحية (permission denied) لا بحارس التعطيل.
--   * كل دالة aani_admin_* قابلة للاستدعاء تُرفض للمستخدم الطبيعي بنداء
--     فعلي (لا بحث نصي)، وتفويض verify/unverify يعمل فعلاً للمسؤول.
--   * المستثناة: هوية المستدعي وحده، أو شاشة تعطيله وطعنه وحده.
--
-- حدّ صريح (نقطة 6 في المراجعة):
--   * المُثبت هنا: الدوال الموجودة فعلاً في قاعدة هذا الاختبار (بيئة CI).
--   * غير المُثبت: دوال الإنتاج غير الموجودة هنا لا تُنادى ولا تُختبر؛
--     يبقى ضمانها في الترحيل نفسه (الفشل الآمن عند أي دالة غير مصنَّفة)
--     وفي CI عند أول قاعدة تحملها.
-- =====================================================================

\set ON_ERROR_STOP on

\set fin 'a0000000-0000-0000-0000-000000000001'
\set adm1 'a0000000-0000-0000-0000-000000000002'
\set usr 'a0000000-0000-0000-0000-000000000004'
\set tgt 'a0000000-0000-0000-0000-000000000005'

-- ---------------------------------------------------------------------
-- أدوات الاختبار (SECURITY INVOKER: تنفّذ بصلاحية المستدعي)
-- ---------------------------------------------------------------------
create or replace function public.aani_coverage_test_assert(p_condition boolean, p_message text)
returns void
language plpgsql
as $$
begin
  if p_condition is not true then
    raise exception 'ASSERT: %', p_message;
  end if;
end
$$;

-- نداء تحت الدور المطلوب: p_role = 'authenticated' تُبدّل الدور داخل مخطوطة
-- فرعية (الجدول والتصنيف غير مقروءين من العميل، فتُقرأ الحلقات بصلاحية
-- المالك وتُنفَّذ النداءات بصلاحية العميل). p_mode:
--   'suspended'  ⇒ يجب أن يرفض حارس التعطيل وحده،
--   'permission' ⇒ يجب أن يرفض بالصلاحية (ACL أو فحص صلاحية خادمي)،
--   'none'       ⇒ لا يُقبل أن يرفضه حارس التعطيل (مستخدم طبيعي).
create or replace function public.aani_coverage_test_probe(
  p_sql text,
  p_role text,
  p_mode text
)
returns void
language plpgsql
as $$
declare
  v_state text;
  v_message text;
begin
  begin
    if p_role is not null then
      execute format('set local role %I', p_role);
    end if;
    execute p_sql;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_message = message_text;
  end;

  -- العودة إلى دور المالك بعد كل نداء بدور العميل (نجاحاً أو فشلاً).
  if p_role is not null then
    execute 'reset role';
  end if;

  if p_mode = 'none' then
    if v_state = '42501' and v_message = 'account suspended' then
      raise exception 'ASSERT: the suspension guard blocked a normal account: %', p_sql;
    end if;
    return;
  end if;

  -- دالة مشغّل/نوع لا يُستدعى كدالة: PostgreSQL يرفض التحليل نفسه (42804 أو
  -- 42601) قبل فحص الصلاحية، فلا تُنفَّذ ولا تُقرأ. صلاحية EXECUTE تُثبت
  -- هيكلياً في حلقة هذا القسم عبر has_function_privilege.
  if p_mode = 'trigger' then
    if v_state = '42804'
       and position('unsupported return type' in lower(v_message)) > 0 then
      return;
    end if;
    if v_state = '42601'
       and position('column definition list' in lower(v_message)) > 0 then
      return;
    end if;
    raise exception 'ASSERT: expected PostgreSQL to refuse the trigger function, got % (%) for %',
      coalesce(v_state, 'allowed'), v_message, p_sql;
  end if;

  if v_state is null then
    raise exception 'ASSERT: the statement was allowed but a refusal was expected: %', p_sql;
  end if;
  if v_state <> '42501' then
    raise exception 'ASSERT: expected a 42501 refusal, got % (%) for %', v_state, v_message, p_sql;
  end if;
  if p_mode = 'suspended' then
    if v_message <> 'account suspended' then
      raise exception 'ASSERT: expected the suspension guard, got "%" for %', v_message, p_sql;
    end if;
  else
    if position('permission denied' in lower(v_message)) = 0
       and position('not authorized' in lower(v_message)) = 0 then
      raise exception 'ASSERT: expected a permission refusal, got "%" for %', v_message, p_sql;
    end if;
  end if;
end
$$;

-- النداء داخل جلسة العميل أصلاً: بلا تبديل دور.
create or replace function public.aani_coverage_test_denied(p_sql text, p_mode text)
returns void
language sql
as $$
  select public.aani_coverage_test_probe(p_sql, null, p_mode)
$$;

-- نداء مستخدم طبيعي: يقبل أي نتيجة أو أي خطأ إلا حارس التعطيل.
create or replace function public.aani_coverage_test_calls(p_sql text)
returns void
language sql
as $$
  select public.aani_coverage_test_probe(p_sql, null, 'none')
$$;

-- وسائط NULL بأنواعها الحقيقية لنداء دالة بتوقيعها (بلا أسماء).
-- تُعيد NULL إن كان أحد الأنواع زائفاً (pseudo-type) فلا نداء آمن.
create or replace function public.aani_coverage_test_nulls(p_oid oid)
returns text
language plpgsql
stable
as $$
declare
  v_proc pg_proc;
  v_types oidvector;
  v_kind "char";
  v_index integer;
  v_sql text := '';
begin
  select * into v_proc from pg_proc as proc where proc.oid = p_oid;
  if not found then
    raise exception 'ASSERT: function % does not exist', p_oid;
  end if;
  v_types := v_proc.proargtypes;
  for v_index in 0 .. v_proc.pronargs - 1 loop
    select typ.typtype into v_kind from pg_type as typ where typ.oid = v_types[v_index];
    if v_kind = 'p' then
      return null;
    end if;
    if v_index > 0 then
      v_sql := v_sql || ', ';
    end if;
    v_sql := v_sql || 'null::' || format_type(v_types[v_index], null);
  end loop;
  return v_sql;
end
$$;

-- =====================================================================
-- 1) البنية: تصنيف كامل، أسباب مغلقة، ولا مسار داخلي مكشوف
-- =====================================================================
do $$
declare
  v_unknown text;
  v_uncovered text;
  v_leak text;
  v_broken text;
  v_wrap_leak text;
  v_wrapped integer;
begin
  -- 1.1 كل صف بسبب من المجموعة المراجَعة (لا سبب حر).
  select string_agg(
    coverage.function_name || '(' || coverage.identity_args || '): ' || coverage.reason, ', '
  )
  into v_unknown
  from public.aani_suspension_function_coverage as coverage
  where coverage.classification not in ('wrapped', 'excluded', 'denied')
     or coverage.reason not in (
       'wrapped: the wrapper calls the suspension guard and the internal copy is not client-executable',
       'excluded: identity helper returns only the caller capability',
       'excluded: suspension screen and appeal for the caller',
       'excluded: server permission check',
       'excluded: public profile of a chosen account (public fields only, visibility flags enforced)',
       'excluded: public profile of a chosen account (public fields only, visibility flags, suspension-gated)',
       'excluded: reviewed caller-scoped path (preferences, onboarding, username, sign-out, devices)',
       'excluded: RLS policy helper returning a boolean predicate',
       'denied: immutable function revoked from clients',
       'denied: variadic function revoked from clients',
       'denied: stored procedure revoked from clients',
       'denied: record return without a column definition revoked from clients',
       'denied: table return with default arguments revoked from clients',
       'denied: event-trigger return type revoked from clients'
     );
  if v_unknown is not null then
    raise exception 'ASSERT: an unreviewed classification/reason is recorded: %', v_unknown;
  end if;

  -- 1.2 لا دالة SECURITY DEFINER قابلة للاستدعاء خارج التصنيف.
  select string_agg(
    proc.proname || '(' || pg_catalog.oidvectortypes(proc.proargtypes) || ')', ', '
  )
  into v_uncovered
  from pg_proc as proc
  join pg_namespace as namespace on namespace.oid = proc.pronamespace
  where namespace.nspname = 'public'
    and proc.prosecdef
    and public.aani_suspension_is_client_callable(proc.oid)
    and not exists (
      select 1
      from public.aani_suspension_function_coverage as coverage
      where coverage.function_name = proc.proname
        and coverage.identity_args = pg_catalog.oidvectortypes(proc.proargtypes)
    );
  if v_uncovered is not null then
    raise exception 'ASSERT: unclassified client-callable SECURITY DEFINER: %', v_uncovered;
  end if;

  -- 1.3 الممنوعة: EXECUTE مسحوبة فعلاً (التصنيف ليس ادّعاءً).
  select string_agg(
    coverage.function_name || '(' || coverage.identity_args || ')', ', '
  )
  into v_leak
  from public.aani_suspension_function_coverage as coverage
  where coverage.classification = 'denied'
    and exists (
      select 1
      from pg_proc as proc
      join pg_namespace as namespace on namespace.oid = proc.pronamespace
      where namespace.nspname = 'public'
        and proc.proname = coverage.function_name
        and pg_catalog.oidvectortypes(proc.proargtypes) = coverage.identity_args
        and public.aani_suspension_is_client_callable(proc.oid)
    );
  if v_leak is not null then
    raise exception 'ASSERT: a denied function is still client-callable: %', v_leak;
  end if;

  -- 1.4 المستثناة: ما زالت مسار عميل فعلياً (الاستثناء لم يكسر الواجهة).
  select string_agg(
    coverage.function_name || '(' || coverage.identity_args || ')', ', '
  )
  into v_broken
  from public.aani_suspension_function_coverage as coverage
  where coverage.classification = 'excluded'
    and coverage.reason <> 'excluded: RLS policy helper returning a boolean predicate'
    and to_regprocedure(format(
      'public.%I(%s)', coverage.function_name, coverage.identity_args
    )) is not null
    and not has_function_privilege(
      'authenticated',
      to_regprocedure(format(
        'public.%I(%s)', coverage.function_name, coverage.identity_args
      )),
      'EXECUTE'
    );
  if v_broken is not null then
    raise exception 'ASSERT: a reviewed exclusion lost its client grant: %', v_broken;
  end if;

  -- 1.5 المغلَّفة: نسخة داخلية واحدة ممنوعة، وغلاف واحد، بلا غلاف لغلاف.
  select string_agg(
    coverage.function_name || '(' || coverage.identity_args || ')', ', '
  )
  into v_wrap_leak
  from public.aani_suspension_function_coverage as coverage
  where coverage.classification = 'wrapped'
    and (
      to_regprocedure(format(
        'public.%I(%s)', coverage.function_name || '__suspended_impl', coverage.identity_args
      )) is null
      or public.aani_suspension_is_client_callable(to_regprocedure(format(
        'public.%I(%s)', coverage.function_name || '__suspended_impl', coverage.identity_args
      )))
      or to_regprocedure(format(
        'public.%I(%s)',
        coverage.function_name || '__suspended_impl__suspended_impl',
        coverage.identity_args
      )) is not null
      or not has_function_privilege(
        'authenticated',
        to_regprocedure(format(
          'public.%I(%s)', coverage.function_name, coverage.identity_args
        )),
        'EXECUTE'
      )
    );
  if v_wrap_leak is not null then
    raise exception 'ASSERT: a wrapped function is inconsistent: %', v_wrap_leak;
  end if;

  -- 1.6 الحارس نفسه ليس مسار عميل.
  if has_function_privilege('authenticated', 'public.aani_assert_not_suspended()', 'EXECUTE') then
    raise exception 'ASSERT: the suspension guard must NOT be client-callable';
  end if;

  -- 1.7 أغلفة كافية في هذه القاعدة (الدوال الاختبارية مغلَّفة فعلاً).
  select count(*) into v_wrapped
  from public.aani_suspension_function_coverage
  where classification = 'wrapped';
  if v_wrapped < 5 then
    raise exception 'ASSERT: expected several wrapped functions, got %', v_wrapped;
  end if;
end
$$;

-- =====================================================================
-- 2) لا مسار بيانات إداري مكشوف: أولوية التوصية
-- =====================================================================
do $$
declare
  v_definer boolean;
begin
  if to_regprocedure('public.aani_admin_recommendation_priority(uuid)') is null then
    raise exception 'ASSERT: aani_admin_recommendation_priority must exist here';
  end if;
  select proc.prosecdef into v_definer
  from pg_proc as proc
  where proc.proname = 'aani_admin_recommendation_priority'
    and proc.pronamespace = 'public'::regnamespace
    and proc.pronargs = 1;
  if v_definer is not false then
    raise exception 'ASSERT: the recommendation priority helper must not be SECURITY DEFINER';
  end if;
end
$$;

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'fin', false);

-- يُرفض بصلاحية الجدول (permission denied) لا بالحارس: لا بيانات إدارية للعميل.
select public.aani_coverage_test_denied(
  $sql$select public.aani_admin_recommendation_priority('b0000000-0000-0000-0000-000000000001')$sql$,
  'permission'
);

-- =====================================================================
-- 3) دوال aani_admin_*: نداء فعلي لكل دالة قابلة للاستدعاء
-- =====================================================================
-- تعطيل الحساب الاختباري (نحتاجه في القسمين 4 و5، ونعيد الحالة في القسم 7).
-- يُسجَّل أولاً هل كان معطّلاً قبل الاختبار: اختبار الغلاف يترك تعطيلاً
-- قائماً، فلا يجوز أن يدّعي هذا الاختبار إزالة تعطيل لم يُنشئه.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'usr', false);
select (public.aani_admin_my_suspension() ->> 'suspended') as coverage_start_suspended \gset

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);
select (public.aani_admin_suspend_user(
  :'usr'::uuid, 'تعطيل لاختبار التصنيف', null
) ->> 'suspension_id') as coverage_susp \gset

-- 3.1 مستخدم غير إداري: كل دالة إدارية قابلة للاستدعاء تُرفض بنداء حقيقي.
-- تُقرأ القائمة بصلاحية المالك (التصنيف ليس مقروءاً من العميل) ويُنفَّذ كل
-- نداء بدور authenticated فعلاً داخل probe.
reset role;
select set_config('request.jwt.claim.sub', :'fin', false);

do $$
declare
  fn record;
  v_nulls text;
  v_sql text;
  v_checked integer := 0;
begin
  for fn in
    select proc.oid, proc.proname
    from pg_proc as proc
    join pg_namespace as namespace on namespace.oid = proc.pronamespace
    where namespace.nspname = 'public'
      and proc.prokind = 'f'
      and proc.proname like 'aani\_admin\_%'
      and public.aani_suspension_is_client_callable(proc.oid)
      -- الهوية وشاشة التعطيل ليستا فحص صلاحية إدارية (تخرج في القسم 4).
      and proc.proname <> all (array[
        'aani_admin_actor',
        'aani_admin_has_permission',
        'aani_admin_is_admin',
        'aani_admin_is_financial',
        'aani_admin_is_official',
        'aani_admin_my_suspension',
        'aani_admin_submit_appeal'
      ])
    order by proc.proname
  loop
    v_nulls := public.aani_coverage_test_nulls(fn.oid);
    if v_nulls is null then
      raise exception 'ASSERT: admin function % has pseudo-type arguments', fn.proname;
    end if;
    v_sql := format('select * from public.%I(%s)', fn.proname, v_nulls);
    perform public.aani_coverage_test_probe(v_sql, 'authenticated', 'permission');
    v_checked := v_checked + 1;
  end loop;
  if v_checked < 5 then
    raise exception 'ASSERT: expected the admin actions to be probed, got %', v_checked;
  end if;
end
$$;

-- 3.2 الدوال الإدارية التي تقرأ بيانات الحسابات: رفض صلاحية صريح.
select public.aani_coverage_test_denied(
  $sql$select public.aani_admin_list_users(null, 10, 0, 'all', 'newest')$sql$,
  'permission'
);
select public.aani_coverage_test_denied(
  $sql$select public.aani_admin_user_details('a0000000-0000-0000-0000-000000000004')$sql$,
  'permission'
);
-- مسار التوثيق يفوّض إلى دالة داخلية تفحص الصلاحية: يُرفض للمستخدم العادي.
select public.aani_coverage_test_denied(
  $sql$select public.aani_admin_verify_user('a0000000-0000-0000-0000-000000000005', 'قرار إداري')$sql$,
  'permission'
);

-- 3.3 الدالة الداخلية المفاوَض إليها ليست مسار عميل (التفويض خادمي فعلاً).
do $$
begin
  if has_function_privilege(
    'authenticated', 'public._aani_admin_set_verification(uuid, boolean, text)', 'EXECUTE'
  ) then
    raise exception 'ASSERT: the delegated verification helper must NOT be client-callable';
  end if;
end
$$;

-- 3.4 مسؤول مخوّل: نفس المسارات تنجح (الفحص الخادمي يمرّ لا يحجب).
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);

select public.aani_coverage_test_assert(
  jsonb_typeof(public.aani_admin_list_users(null, 10, 0, 'all', 'newest') -> 'rows') = 'array',
  'an authorized admin must read the account list'
);
select public.aani_coverage_test_assert(
  (public.aani_admin_verify_user('a0000000-0000-0000-0000-000000000005', 'قرار إداري') ->> 'ok')::boolean,
  'the verification wrapper must delegate and succeed for an authorized admin'
);
select public.aani_coverage_test_assert(
  (public.aani_admin_unverify_user('a0000000-0000-0000-0000-000000000005', 'قرار إداري') ->> 'ok')::boolean,
  'the unverification wrapper must delegate and succeed for an authorized admin'
);

-- =====================================================================
-- 4) المستثناة: هوية المستدعي وحده، أو شاشة تعطيله وطعنه وحده
-- =====================================================================
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'fin', false);

do $$
declare
  v_key text;
begin
  for v_key in select jsonb_object_keys(public.aani_admin_actor()) loop
    if v_key not in ('userId', 'capability', 'permissions', 'authenticated') then
      raise exception 'ASSERT: the identity helper exposes an unreviewed key: %', v_key;
    end if;
  end loop;
  if (public.aani_admin_actor() ->> 'userId') <> auth.uid()::text then
    raise exception 'ASSERT: the identity helper must describe only the caller';
  end if;
  if public.aani_admin_has_permission('admin.users.manage') then
    raise exception 'ASSERT: a normal account must not hold an admin permission';
  end if;
  if public.aani_admin_is_admin() then
    raise exception 'ASSERT: a normal account must not read as admin';
  end if;
  if not public.aani_admin_is_financial() then
    raise exception 'ASSERT: the financial account must keep its own capability';
  end if;
  if public.aani_admin_is_official() then
    raise exception 'ASSERT: a financial account must not read as official';
  end if;
end
$$;

-- دالة سياسة RLS: boolean لهذا المستدعي وحده، لا صفوف مجتمع.
select public.aani_coverage_test_assert(
  public.aani_current_account_suspended() is false,
  'the policy helper must read this caller as not suspended'
);

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);
select public.aani_coverage_test_assert(
  public.aani_admin_is_admin() and public.aani_admin_has_permission('admin.users.manage'),
  'the admin account must keep its capability'
);
select public.aani_coverage_test_assert(
  not public.aani_admin_is_financial() and not public.aani_admin_is_official(),
  'the admin capability must not widen to financial or official'
);

-- الحساب المعطّل: شاشة التعطيل وطعنه فقط، ولا مفاتيح مجتمع.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'usr', false);

do $$
declare
  v_state jsonb;
  v_key text;
begin
  v_state := public.aani_admin_my_suspension();
  for v_key in select jsonb_object_keys(v_state) loop
    if v_key not in ('suspended', 'suspension', 'appeal', 'canAppeal') then
      raise exception 'ASSERT: the suspension screen exposes an unreviewed key: %', v_key;
    end if;
  end loop;
  if (v_state ->> 'suspended')::boolean is not true then
    raise exception 'ASSERT: the suspended account must still read its own state';
  end if;
  if (v_state -> 'suspension' ->> 'user_id') <> auth.uid()::text then
    raise exception 'ASSERT: the suspension screen must describe only the caller';
  end if;
end
$$;

-- دالة سياسة RLS للحساب المعطّل: boolean لهذا المستدعي وحده.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'usr', false);
select public.aani_coverage_test_assert(
  public.aani_current_account_suspended() is true,
  'the policy helper must read the suspended caller as suspended'
);

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'fin', false);
select public.aani_coverage_test_assert(
  (public.aani_admin_my_suspension() ->> 'suspended')::boolean is false,
  'a normal account must not read as suspended'
);

-- =====================================================================
-- 5) الحساب المعطّل: لا قراءة مجتمع على أي مسار مغلَّف في هذه القاعدة
-- =====================================================================
reset role;
select set_config('request.jwt.claim.sub', :'usr', false);

-- حتى الحساب المعطّل لا يقرأ أولوية توصية أي منشور: الرفض بالصلاحية
-- (لا حارس على هذه الدالة بعد إصلاحها إلى SECURITY INVOKER).
select public.aani_coverage_test_probe(
  $sql$select public.aani_admin_recommendation_priority('b0000000-0000-0000-0000-000000000001')$sql$,
  'authenticated',
  'permission'
);

do $$
declare
  fn record;
  v_nulls text;
  v_sql text;
  v_checked integer := 0;
begin
  for fn in
    select proc.oid, proc.proname
    from public.aani_suspension_function_coverage as coverage
    join pg_proc as proc on proc.proname = coverage.function_name
      and pg_catalog.oidvectortypes(proc.proargtypes) = coverage.identity_args
      and proc.pronamespace = 'public'::regnamespace
    where coverage.classification = 'wrapped'
    order by proc.proname
  loop
    v_nulls := public.aani_coverage_test_nulls(fn.oid);
    if v_nulls is null then
      continue;
    end if;
    v_sql := format('select * from public.%I(%s)', fn.proname, v_nulls);
    perform public.aani_coverage_test_probe(v_sql, 'authenticated', 'suspended');
    v_checked := v_checked + 1;
  end loop;
  if v_checked = 0 then
    raise exception 'ASSERT: no wrapped path was probed for the suspended account';
  end if;
end
$$;

-- المستخدم الطبيعي على المسارات نفسها: لا يمنعه حارس التعطيل (لا تأثر).
reset role;
select set_config('request.jwt.claim.sub', :'fin', false);

do $$
declare
  fn record;
  v_nulls text;
  v_sql text;
  v_checked integer := 0;
begin
  for fn in
    select proc.oid, proc.proname
    from public.aani_suspension_function_coverage as coverage
    join pg_proc as proc on proc.proname = coverage.function_name
      and pg_catalog.oidvectortypes(proc.proargtypes) = coverage.identity_args
      and proc.pronamespace = 'public'::regnamespace
    where coverage.classification = 'wrapped'
    order by proc.proname
  loop
    v_nulls := public.aani_coverage_test_nulls(fn.oid);
    if v_nulls is null then
      continue;
    end if;
    v_sql := format('select * from public.%I(%s)', fn.proname, v_nulls);
    perform public.aani_coverage_test_probe(v_sql, 'authenticated', 'none');
    v_checked := v_checked + 1;
  end loop;
  if v_checked = 0 then
    raise exception 'ASSERT: no wrapped path was probed for the normal account';
  end if;
end
$$;

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'fin', false);
select public.aani_coverage_test_assert(
  (select jsonb_array_length(public.aani_guard_test_feed())) = 2,
  'a normal account must keep reading the community feed through the wrapper'
);

-- =====================================================================
-- 6) الممنوعة: الرفض بالصلاحية لا بالحارس (تسجيل الاسم ليس دليلاً)
-- =====================================================================
reset role;
select set_config('request.jwt.claim.sub', :'fin', false);

do $$
declare
  fn record;
  v_nulls text;
  v_sql text;
  v_checked integer := 0;
begin
  for fn in
    select proc.oid, proc.proname, proc.prokind, proc.prorettype, proc.provariadic
    from public.aani_suspension_function_coverage as coverage
    join pg_proc as proc on proc.proname = coverage.function_name
      and pg_catalog.oidvectortypes(proc.proargtypes) = coverage.identity_args
      and proc.pronamespace = 'public'::regnamespace
    where coverage.classification = 'denied'
    order by proc.proname
  loop
    v_nulls := public.aani_coverage_test_nulls(fn.oid);
    if v_nulls is null then
      continue;
    end if;
    -- دالة variadic لا تُطابق توقيعها بلا الكلمة المفتاحية variadic.
    v_sql := case
      when fn.prokind = 'p' then format('call public.%I(%s)', fn.proname, v_nulls)
      when fn.provariadic <> 0 then format('select * from public.%I(variadic %s)', fn.proname, v_nulls)
      else format('select * from public.%I(%s)', fn.proname, v_nulls)
    end;
    if fn.prorettype in (
      'pg_catalog.trigger'::regtype,
      'pg_catalog.internal'::regtype,
      'pg_catalog.cstring'::regtype,
      'pg_catalog.record'::regtype
    ) then
      -- لا يمكن استدعاؤها كدالة أصلاً: يثبت الاختبار سحب EXECUTE هيكلياً
      -- وأن PostgreSQL يرفض استدعاءها (42804) قبل أي تنفيذ.
      perform public.aani_coverage_test_assert(
        not has_function_privilege('authenticated', fn.oid, 'EXECUTE'),
        'the event-trigger function must NOT be client-executable: ' || fn.proname
      );
      perform public.aani_coverage_test_probe(v_sql, 'authenticated', 'trigger');
    else
      perform public.aani_coverage_test_probe(v_sql, 'authenticated', 'permission');
    end if;
    v_checked := v_checked + 1;
  end loop;
  if v_checked = 0 then
    raise exception 'ASSERT: no denied function was probed';
  end if;
end
$$;

-- الدالتان الاختباريتان اللتان تعذّر تغليفهما: مسجّلتان *ومسحوبتان*.
select public.aani_coverage_test_assert(
  not has_function_privilege(
    'authenticated', 'public.aani_guard_test_table_default(integer)', 'EXECUTE'
  ),
  'the table function with default arguments must be revoked, not just recorded'
);
select public.aani_coverage_test_assert(
  not has_function_privilege(
    'authenticated', 'public.aani_guard_test_immutable(integer)', 'EXECUTE'
  ),
  'the immutable function must be revoked, not just recorded'
);
select public.aani_coverage_test_assert(
  exists (
    select 1 from public.aani_suspension_unguarded_functions
    where function_name = 'aani_guard_test_table_default'
  ),
  'the unguardable table function must stay recorded for review'
);

-- =====================================================================
-- 7) إعادة الحالة: لا حساب معطّلاً بعد الاختبار
-- =====================================================================
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);
select public.aani_coverage_test_assert(
  (public.aani_admin_reinstate_user(:'coverage_susp'::uuid, 'انتهاء اختبار التصنيف') ->> 'ok')::boolean,
  'the classification test must lift the suspension it created'
);

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'usr', false);
select public.aani_coverage_test_assert(
  (public.aani_admin_my_suspension() ->> 'suspended')::boolean
    = :'coverage_start_suspended'::boolean,
  'the classification test must leave the account suspension state as it found it'
);

reset role;
select set_config('request.jwt.claim.sub', '', false);

-- جرد التصنيف كما طُبِّق فعلاً في هذه القاعدة (يُقرأ من سجل CI للتدقيق).
select coverage.classification,
       coverage.reason,
       coverage.function_name || '(' || coverage.identity_args || ')' as function
from public.aani_suspension_function_coverage as coverage
order by coverage.classification, coverage.function_name, coverage.identity_args;

-- ما لم يُثبت في هذه القاعدة (بصراحة، لا ادّعاء تغطية إنتاجية):
\echo 'asserted: every client-callable SECURITY DEFINER object in this database is classified,'
\echo 'asserted: suspended accounts are refused on every wrapped path here, normal accounts are not,'
\echo 'asserted: unwrappable classes are revoked by permission and admin functions refuse a real call,'
\echo 'NOT asserted here: production functions absent from this test database.'
