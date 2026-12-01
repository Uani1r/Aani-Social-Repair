-- اختبار: دوال الإدارة المستثناة من التغليف — إثبات بالصلاحيات والسلوك، لا بالبادئة.
--
-- المشكلة التي يمنعها: تصنيف 20271208000000 يستثني كل دالة يبدأ اسمها بـ
-- `aani_admin_` بسبب «فحص صلاحية خادمي» اعتماداً على **البادئة** وحدها. البادئة
-- ليست إثباتاً: دالة إدارية بلا فحص صلاحية، أو دالة منحوحة لـanon، تمرّ من
-- التصنيف بصمت. هذا الاختبار يقيس الحقيقة:
--   1) anon لا ينفّذ أي دالة إدارة مستثناة، وauthenticated ينفّذها (اللوحة تعمل).
--   2) نداء الدالة بحساب مسجّل **بلا صلاحية** يرفع 42501 — سلوكاً لا نصّاً.
--   3) لا صف في جدول التصنيف منحوح لـanon (المغلَّفة والممنوعة والمستثناة).
--   4) النسخة الداخلية `__suspended_impl` والحارس ليسا مسار عميل.
--
-- يُشغَّل بعد (نفس ترتيب مهمة admin-console-sql): aani_admin_panel_schema.sql،
-- ثم 20271201000000، 20271201000001، 20271201000004، 20271206000000،
-- 20271207000000، 20271208000000. لا يستخدم Supabase الإنتاجي ولا شبكة.

\set ON_ERROR_STOP on

create or replace function public.aani_test_assert(p_condition boolean, p_message text)
returns void
language plpgsql
as $$
begin
  if p_condition is not true then
    raise exception 'ASSERT: %', p_message;
  end if;
end
$$;

-- قيمة نصية صالحة لنوع الوسيط، فيفشل النداء على فحص الصلاحية لا على النوع.
-- تعيد نصاً فقط (لا تُقيَّم now() هنا)، فتبقى الدالة ثابتة.
create or replace function public.aani_test_literal_for(p_type oid)
returns text
language sql
immutable
as $$
  select case p_type
    when 'uuid'::regtype then '''a0000000-0000-0000-0000-000000000004''::uuid'
    when 'text'::regtype then '''x''::text'
    when 'character varying'::regtype then '''x''::text'
    when 'boolean'::regtype then 'true'
    when 'smallint'::regtype then '1::smallint'
    when 'integer'::regtype then '1'
    when 'bigint'::regtype then '1::bigint'
    when 'timestamptz'::regtype then 'now()'
    when 'timestamp without time zone'::regtype then 'now()::timestamp'
    when 'jsonb'::regtype then '''{}''::jsonb'
    when 'json'::regtype then '''{}''::json'
    when 'text[]'::regtype then 'array[''x'']::text[]'
    when 'integer[]'::regtype then 'array[1]::integer[]'
    when 'bigint[]'::regtype then 'array[1]::bigint[]'
    when 'uuid[]'::regtype then 'array[''a0000000-0000-0000-0000-000000000004''::uuid]::uuid[]'
    else 'null'
  end
$$;

-- 1) كل دالة استُثنيت بحجة «فحص صلاحية خادمي»: تُثبت بالصلاحية وبالسلوك.
do $$
declare
  fn record;
  v_oid oid;
  v_args text;
  v_sql text;
  v_state text;
  v_checked integer := 0;
begin
  for fn in
    select coverage.function_name, coverage.identity_args
    from public.aani_suspension_function_coverage as coverage
    where coverage.reason = 'excluded: server permission check'
      -- دالة فقط: الإجراء لا يُنادى بـSELECT، وتصنيفه «denied» عند سحب EXECUTE.
      and coverage.object_kind = 'f'
    order by coverage.function_name, coverage.identity_args
  loop
    v_oid := to_regprocedure(format('public.%I(%s)', fn.function_name, fn.identity_args));
    if v_oid is null then
      raise exception 'ASSERT: classified admin function is missing: public.%I(%s)',
        fn.function_name, fn.identity_args;
    end if;

    -- anon لا ينفّذ أي مسار إدارة، وauthenticated ينفّذه (وإلا تعطّلت اللوحة).
    -- (anon قد لا يكون موجوداً في مخطط اختباري مصغّر، فالحجب حينها بالغياب.)
    if to_regrole('anon') is not null and has_function_privilege('anon', v_oid, 'EXECUTE') then
      raise exception 'ASSERT: anon must not execute public.%I(%s)',
        fn.function_name, fn.identity_args;
    end if;
    if not has_function_privilege('authenticated', v_oid, 'EXECUTE') then
      raise exception 'ASSERT: authenticated must execute public.%I(%s)',
        fn.function_name, fn.identity_args;
    end if;

    -- وسائط من أنواع التوقيع نفسه (من pg_proc، لا من اسم الدالة).
    -- الاسم `argument` هو alias الصفوف، ولا يوجد أي متغيّر PL/pgSQL بالاسم نفسه،
    -- فلا يقع الاسم على record غير مهيأ (كان ذلك يرمي
    -- «record "args" is not assigned yet»).
    select coalesce(
      string_agg(public.aani_test_literal_for(argument.type_oid), ', ' order by argument.ordinal),
      ''
    )
    into v_args
    from (
      select input.type_oid, input.ordinal
      from pg_proc as proc,
           lateral unnest(proc.proargtypes) with ordinality as input(type_oid, ordinal)
      where proc.oid = v_oid
    ) as argument;

    v_sql := format('select public.%I(%s)', fn.function_name, v_args);

    -- نداء واحد بحساب مسجّل بلا صلاحية إدارية: يجب أن يرفع 42501.
    v_state := null;
    execute 'set role authenticated';
    perform set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000004', false);
    begin
      execute v_sql;
    exception when others then
      v_state := sqlstate;
    end;
    execute 'reset role';

    if v_state is distinct from '42501' then
      raise exception
        'ASSERT: public.%I(%s) must refuse a signed-in account without permission (42501), got %',
        fn.function_name, fn.identity_args, coalesce(v_state, 'success');
    end if;

    v_checked := v_checked + 1;
  end loop;

  if v_checked = 0 then
    raise exception 'ASSERT: no admin function is classified as a server permission check';
  end if;
end
$$;

-- 2) لا صف تصنيف منحوح لـanon: المغلَّفة والممنوعة والمستثناة كلها مغلقة عن
--    الزائر غير المسجّل (يشمل قراءة جدول التصنيف بصلاحية المالك).
do $$
declare
  fn record;
  v_oid oid;
begin
  for fn in
    select coverage.function_name, coverage.identity_args, coverage.classification
    from public.aani_suspension_function_coverage as coverage
    order by coverage.classification, coverage.function_name, coverage.identity_args
  loop
    v_oid := to_regprocedure(format('public.%I(%s)', fn.function_name, fn.identity_args));
    if v_oid is null then
      -- الممنوعة قد تكون سُحبت كل صلاحياتها؛ لا كائن حيّ يعني لا مسار.
      continue;
    end if;
    if to_regrole('anon') is not null and has_function_privilege('anon', v_oid, 'EXECUTE') then
      raise exception 'ASSERT: anon executes the % function public.%I(%s)',
        fn.classification, fn.function_name, fn.identity_args;
    end if;
  end loop;
end
$$;

-- 3) النسخة الداخلية والحارس ليسا مسار عميل (تكرار صريح، لا اعتماداً على
--    التصنيف وحده لأن التصنيف هو المدقَّق).
do $$
declare
  fn record;
begin
  for fn in
    select proc.oid, proc.proname
    from pg_proc as proc
    join pg_namespace as namespace on namespace.oid = proc.pronamespace
    where namespace.nspname = 'public'
      and proc.proname ~ '__suspended_(impl|guard)$'
  loop
    if has_function_privilege('authenticated', fn.oid, 'EXECUTE')
       or (to_regrole('anon') is not null and has_function_privilege('anon', fn.oid, 'EXECUTE')) then
      raise exception 'ASSERT: the internal copy public.%I is client-executable', fn.proname;
    end if;
  end loop;

  if to_regprocedure('public.aani_assert_not_suspended()') is not null then
    if has_function_privilege('authenticated', 'public.aani_assert_not_suspended()', 'EXECUTE')
       or (to_regrole('anon') is not null
           and has_function_privilege('anon', 'public.aani_assert_not_suspended()', 'EXECUTE')) then
      raise exception 'ASSERT: the suspension guard must not be client-executable';
    end if;
  end if;
end
$$;

reset role;
-- تصفير الهوية المحقونة: لا تبقى جلسة هذا الاختبار معلَّقة على حساب.
select set_config('request.jwt.claim.sub', '', false);
