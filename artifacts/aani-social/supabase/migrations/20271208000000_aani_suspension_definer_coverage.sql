-- =====================================================================
-- Aani Social — تصنيف كل دالة SECURITY DEFINER قابلة للاستدعاء من العميل
-- الإصدار: 20271208000000
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على الإنتاج من هذه المهمة.
--
-- يُكمل 20271207000000 بالضمانات التي طلبتها المراجعة:
--   1) لا اعتماد على البحث النصي عن أسماء دوال الصلاحيات: كل دالة إدارية
--      قابلة للاستدعاء تُصنَّف «مستثناة بسبب مراجَع»، وإثبات فحصها الخادمي
--      سلوكي في aani_suspension_definer_coverage.test.sql (نداء حقيقي).
--   2) تصنيف آلي لكل SECURITY DEFINER يستدعيها العميل إلى واحد من ثلاثة:
--        wrapped  — غلاف + نسخة داخلية غير قابلة للاستدعاء من أي دور عميل.
--        excluded — استثناء بسبب مراجَع محدد (هوية المستدعي، شاشة التعطيل
--                   والطعن، فحص صلاحية خادمي، مسار عميل مُقَرّ، حارس سياسة).
--        denied   — لا يمكن تغليفها بأمان، فسُحب EXECUTE منها فلا مسار بيانات.
--   3) فشل آمن: أي دالة قابلة للاستدعاء لا تدخل في الثلاثة تُلغي الترحيل
--      كاملاً (rollback)، فلا تُطبَّق قاعدة فيها قراءة مجتمع غير محمية.
--   4) الدوال التي لا تُغلَّف (IMMUTABLE، VARIADIC، TABLE بقيمة افتراضية،
--      record بلا تعريف أعمدة، إجراء مخزّن) لا تُكتفى بتسجيل اسمها: يُسحب
--      EXECUTE عنها من public/anon/authenticated، ويثبت الاختبار الرفض
--      بالصلاحية (42501 permission denied) لا بالحارس.
--   5) دوال سياسات RLS تُكتشف بتبعية حقيقية في pg_depend (لا بمطابقة نصية)،
--      ويُشترط أن تكون boolean بلا صفوف ولا OUT؛ وإن غُلّفت إحداها يفشل الترحيل.
--
-- حدّ صريح: هذا التصنيف يفحص قاعدة التطبيق التي يُنفَّذ فيها. الدوال الإنتاجية
-- غير الموجودة في بيئة الاختبار لا تُصنَّف ولا تُختبر هناك، والاختبار يذكر ذلك.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0) شروط مسبقة صريحة بدل فشل غامض
-- ---------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.aani_assert_not_suspended()') is null then
    raise exception 'apply 20271207000000 before 20271208000000';
  end if;
  if to_regclass('public.aani_admin_post_recommendations') is null then
    raise exception 'apply 20271201000001 before 20271208000000';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 1) إصلاح مسار بيانات إداري مكشوف للعميل
-- ---------------------------------------------------------------------
-- aani_admin_recommendation_priority كانت SECURITY DEFINER وتملك EXECUTE
-- لـauthenticated: أي حساب يقرأ أولوية توصية أي منشور عبر PostgREST (بيانات
-- إدارية مجتمعية) وتتجاوز صلاحيات الجدول. لا تحتاج DEFINER أصلاً:
-- get_personalized_feed (SECURITY DEFINER) يناديها بصلاحية مالكه، والعميل
-- يُرفض بصلاحية الجدول لأن جدول التوصيات مسحوب من كل أدوار العميل.
create or replace function public.aani_admin_recommendation_priority(p_post_id uuid)
returns integer
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce((
    select recommendation.priority
    from public.aani_admin_post_recommendations as recommendation
    where recommendation.post_id = p_post_id
      and recommendation.state = 'recommended'
      and (recommendation.promoted_until is null or recommendation.promoted_until > now())
  ), 0);
$$;

revoke all on function public.aani_admin_recommendation_priority(uuid) from public, anon;
grant execute on function public.aani_admin_recommendation_priority(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 2) جدول التصنيف (شفافية قابلة للتدقيق بدل ادّعاء التغطية)
-- ---------------------------------------------------------------------
create table if not exists public.aani_suspension_function_coverage (
  function_name text not null,
  identity_args text not null,
  object_kind text not null default 'f',
  classification text not null,
  reason text not null,
  evidence jsonb not null default '{}'::jsonb,
  recorded_at timestamptz not null default now(),
  primary key (function_name, identity_args),
  constraint aani_suspension_function_coverage_classification_check
    check (classification in ('wrapped', 'excluded', 'denied')),
  constraint aani_suspension_function_coverage_kind_check
    check (object_kind in ('f', 'p'))
);

alter table public.aani_suspension_function_coverage enable row level security;
revoke all on table public.aani_suspension_function_coverage from public, anon, authenticated;

comment on table public.aani_suspension_function_coverage is
  'تصنيف كل SECURITY DEFINER قابلة للاستدعاء: مغلَّفة، مستثناة بسبب مراجَع، أو ممنوعة بسحب EXECUTE. أي دالة غير مصنَّفة تُلغي الترحيل.';

-- ---------------------------------------------------------------------
-- 3) أدوات التصنيف والسحب
-- ---------------------------------------------------------------------
-- هل يستطيع أي دور عميل تنفيذ هذا الكائن؟ (يشمل منح PUBLIC ضمنياً)
create or replace function public.aani_suspension_is_client_callable(p_oid oid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select (to_regrole('anon') is not null
          and has_function_privilege('anon', p_oid, 'EXECUTE'))
      or (to_regrole('authenticated') is not null
          and has_function_privilege('authenticated', p_oid, 'EXECUTE'));
$$;

revoke all on function public.aani_suspension_is_client_callable(oid) from public, anon, authenticated;

-- سحب EXECUTE عن كائن لا يمكن تغليفه (دالة أو إجراء) من كل دور عميل.
create or replace function public.aani_suspension_revoke_client(
  p_kind text,
  p_name text,
  p_arguments text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_target text := case when p_kind = 'p' then 'procedure' else 'function' end;
  v_role text;
begin
  execute format(
    'revoke all on %s public.%I(%s) from public, anon, authenticated',
    v_target, p_name, p_arguments
  );
  foreach v_role in array array['service_role', 'authenticator'] loop
    if to_regrole(v_role) is not null then
      execute format(
        'revoke all on %s public.%I(%s) from %I',
        v_target, p_name, p_arguments, v_role
      );
    end if;
  end loop;
end;
$$;

revoke all on function public.aani_suspension_revoke_client(text, text, text)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 4) التصنيف نفسه
-- ---------------------------------------------------------------------
-- لا يُحذف التصنيف: الدوال الممنوعة تصبح غير قابلة للاستدعاء، فلا يعود
-- التصنيف يراها في التطبيق الثاني. تُحدَّث الصفوف القائمة (upsert) بدل حذفها،
-- فيبقى السجل والاختبار قائمين بعد إعادة التطبيق.

do $classify$
declare
  fn record;
  v_kind text;
  v_impl text;
  v_impl_oid oid;
  v_wrapped boolean;
  v_policy boolean;
  v_reason text;
  v_public_columns text;
  -- الحقول العامة الوحيدة المسموح لـaani_public_profile أن تعيدها (22 حقلاً).
  v_public_expected constant text :=
    'avatar_url, bio, birth_date, city, cover_position_x, cover_position_y, cover_url, '
    || 'created_at, display_name, full_name, gender, id, is_deactivated, is_private, '
    || 'job, location, show_birth_date, show_city, show_job, updated_at, username, website';
  v_client_scoped constant text[] := array[
    -- مسار صاحب الجلسة وحده: ملفه وتفضيلاته وتسجيله واسمه وجلساته وأجهزته.
    'aani_public_profile',
    'aani_my_preferences',
    'aani_my_onboarding_state',
    'aani_complete_onboarding',
    'aani_username_status',
    'aani_claim_username',
    'aani_account_sessions',
    'aani_deactivate_account',
    'aani_reactivate_account',
    'aani_register_device_token',
    'aani_revoke_device_token'
  ];
  v_identity constant text[] := array[
    -- تعيد هوية المستدعي وصلاحياته فقط: لا صفوف مجتمع إطلاقاً.
    'aani_admin_actor',
    'aani_admin_has_permission',
    'aani_admin_is_admin',
    'aani_admin_is_financial',
    'aani_admin_is_official',
    'aani_has_permission',
    'aani_is_admin',
    'aani_is_official',
    'aani_current_account_role',
    'aani_current_account_suspended'
  ];
  v_appeal constant text[] := array[
    -- شاشة التعطيل وطعن صاحب الحساب المعطّل وحده.
    'aani_admin_my_suspension',
    'aani_admin_submit_appeal'
  ];
begin
  for fn in
    select
      proc.oid,
      proc.proname,
      proc.prokind,
      proc.provolatile,
      proc.pronargs,
      proc.pronargdefaults,
      proc.proargmodes,
      proc.provariadic,
      proc.prorettype,
      proc.proretset,
      pg_catalog.oidvectortypes(proc.proargtypes) as identity_args,
      pg_get_function_result(proc.oid) as result_type,
      public.aani_suspension_is_client_callable(proc.oid) as client_callable
    from pg_proc as proc
    join pg_namespace as namespace on namespace.oid = proc.pronamespace
    where namespace.nspname = 'public'
      and proc.prosecdef
    order by proc.proname, proc.oid
  loop
    -- غير القابلة للاستدعاء من العميل خارج النطاق (يحرسها سحب EXECUTE).
    if not fn.client_callable then
      continue;
    end if;

    v_kind := case when fn.prokind = 'p' then 'p' else 'f' end;

    -- الحارس نفسه والنسخ الداخلية يجب ألا تكون مسارات عميل أبداً.
    if fn.proname = 'aani_assert_not_suspended'
       or fn.proname ~ '__suspended_(impl|guard)$' then
      raise exception '%', format(
        'ASSERT: the suspension guard or an internal copy is client-callable: public.%I(%s)',
        fn.proname, fn.identity_args
      );
    end if;

    -- تبعية حقيقية على سياسة RLS (pg_depend، لا مطابقة نصية).
    v_policy := exists (
      select 1
      from pg_depend as dependency
      join pg_policy as policy on policy.oid = dependency.objid
      where dependency.classid = 'pg_policy'::regclass
        and dependency.refclassid = 'pg_proc'::regclass
        and dependency.refobjid = fn.oid
        and dependency.refobjsubid = 0
    );

    -- احتياط: إن لم يُسجّل pg_depend التبعية في هذا الإصدار، يُقبل إقرار حارس
    -- 20271207000000 نفسه (سجّل الدالة «used by RLS policy» بعد فحص السياسات).
    -- لا يُعتمد على اسم الدالة في أي من الحالتين، ويبقى شرط boolean قائماً.
    if not v_policy then
      v_policy := exists (
        select 1
        from public.aani_suspension_unguarded_functions as logged
        where logged.function_name = fn.proname
          and logged.reason = 'used by RLS policy'
      );
    end if;

    -- غلاف موجود + نسخة داخلية غير قابلة للاستدعاء = مغلَّفة.
    v_wrapped := false;
    v_impl_oid := null;
    if v_kind = 'f' then
      v_impl := fn.proname || '__suspended_impl';
      v_impl_oid := to_regprocedure(format('public.%I(%s)', v_impl, fn.identity_args));
      if v_impl_oid is not null
         and not public.aani_suspension_is_client_callable(v_impl_oid) then
        v_wrapped := true;
      end if;
    end if;

    -- سبب الاستثناء المراجَع (مجموعة مغلقة، مذكورة نصاً لا تُقبل كدليل سلامة
    -- بل تُثبتها اختبارات سلوكية في aani_suspension_definer_coverage.test.sql).
    v_reason := null;
    if fn.proname = any (v_identity) then
      v_reason := 'excluded: identity helper returns only the caller capability';
    elsif fn.proname = any (v_appeal) then
      v_reason := 'excluded: suspension screen and appeal for the caller';
    -- ملف عام لحساب *يختاره* المستدعي، لا مسار صاحب الجلسة: يُصنَّف بسبب
    -- مستقل حتى لا يُقرأ تصنيفه كأنه بيانات المستدعي وحده.
    elsif fn.proname = 'aani_public_profile' then
      v_reason := 'excluded: public profile of a chosen account (public fields only, visibility flags enforced)';
    elsif fn.proname like 'aani\_admin\_%' then
      v_reason := 'excluded: server permission check';
    elsif fn.proname = any (v_client_scoped) then
      v_reason := 'excluded: reviewed caller-scoped path (preferences, onboarding, username, sign-out, devices)';
    end if;

    if v_reason is not null and v_wrapped then
      raise exception '%', format(
        'ASSERT: a reviewed exclusion must not be wrapped: public.%I(%s)',
        fn.proname, fn.identity_args
      );
    end if;

    -- aani_public_profile يقرأ حساباً يختاره المستدعي، فحدوده تُثبت بالبنية لا
    -- بالاسم: وسيط واحد uuid، والأعمدة المعادة هي القائمة العامة المراجَعة وحدها.
    -- أي توسيع (تفضيلات، توكن، بريد، city_key) يُلغي الترحيل.
    if fn.proname = 'aani_public_profile' then
      if fn.identity_args <> 'uuid' then
        raise exception 'ASSERT: the public profile function must take exactly one uuid (got %)',
          fn.identity_args;
      end if;

      select string_agg(out_columns.name_value, ', ' order by out_columns.name_value)
      into v_public_columns
      from (
        select proc.proargnames[index_value.index + 1]::text as name_value
        from pg_proc as proc
        cross join lateral generate_series(
          0, coalesce(array_length(proc.proargmodes::text[], 1), 0) - 1
        ) as index_value(index)
        where proc.oid = fn.oid
          and proc.proargmodes is not null
          and (proc.proargmodes::text[])[index_value.index + 1] in ('o', 't')
      ) as out_columns;

      if v_public_columns is distinct from v_public_expected then
        raise exception 'ASSERT: the public profile function must return exactly the reviewed public fields (got %)',
          coalesce(v_public_columns, 'nothing');
      end if;
    end if;

    if v_reason is not null then
      insert into public.aani_suspension_function_coverage
        (function_name, identity_args, object_kind, classification, reason, evidence)
      values (
        fn.proname,
        fn.identity_args,
        v_kind,
        'excluded',
        v_reason,
        jsonb_build_object(
          'resultType', fn.result_type,
          'volatility', fn.provolatile,
          'arguments', fn.pronargs,
          'authenticatedCanExecute',
            to_regrole('authenticated') is not null
            and has_function_privilege('authenticated', fn.oid, 'EXECUTE'),
          'reviewedBy', 'aani_suspension_definer_coverage.test.sql'
        )
      )
      on conflict (function_name, identity_args) do update
        set object_kind = excluded.object_kind,
            classification = excluded.classification,
            reason = excluded.reason,
            evidence = excluded.evidence,
            recorded_at = now();
      continue;
    end if;

    if v_policy then
      -- حارس سياسة: لا يُغلَّف (وإلا رفع كل فحص سياسة استثناءً)، ويجب أن يكون
      -- منطقياً فقط: boolean بلا صفوف، فلا يعيد بيانات مجتمع.
      if fn.prorettype <> 'pg_catalog.bool'::regtype
         or fn.proargmodes is not null
         or fn.proretset then
        raise exception '%', format(
          'ASSERT: an RLS policy helper must return a scalar boolean: public.%I(%s) returns %',
          fn.proname, fn.identity_args, fn.result_type
        );
      end if;
      insert into public.aani_suspension_function_coverage
        (function_name, identity_args, object_kind, classification, reason, evidence)
      values (
        fn.proname,
        fn.identity_args,
        v_kind,
        'excluded',
        'excluded: RLS policy helper returning a boolean predicate',
        jsonb_build_object('pgDependPolicy', true, 'resultType', fn.result_type)
      )
      on conflict (function_name, identity_args) do update
        set object_kind = excluded.object_kind,
            classification = excluded.classification,
            reason = excluded.reason,
            evidence = excluded.evidence,
            recorded_at = now();
      continue;
    end if;

    if v_wrapped then
      insert into public.aani_suspension_function_coverage
        (function_name, identity_args, object_kind, classification, reason, evidence)
      values (
        fn.proname,
        fn.identity_args,
        v_kind,
        'wrapped',
        'wrapped: the wrapper calls the suspension guard and the internal copy is not client-executable',
        jsonb_build_object(
          'wrapper', format('public.%I(%s)', fn.proname, fn.identity_args),
          'internal', format('public.%I(%s)', fn.proname || '__suspended_impl', fn.identity_args),
          'internalClientExecutable', false
        )
      )
      on conflict (function_name, identity_args) do update
        set object_kind = excluded.object_kind,
            classification = excluded.classification,
            reason = excluded.reason,
            evidence = excluded.evidence,
            recorded_at = now();
      continue;
    end if;

    -- ما لا يمكن تغليفه بأمان: لا يُكتفى بتسجيله، بل يُسحب EXECUTE عنه.
    if v_kind = 'p' then
      v_reason := 'denied: stored procedure revoked from clients';
    elsif fn.provariadic <> 0 then
      v_reason := 'denied: variadic function revoked from clients';
    elsif fn.provolatile = 'i' then
      v_reason := 'denied: immutable function revoked from clients';
    elsif fn.proargmodes is not null and fn.pronargdefaults > 0 then
      v_reason := 'denied: table return with default arguments revoked from clients';
    elsif fn.prorettype = 'pg_catalog.record'::regtype and fn.proargmodes is null then
      v_reason := 'denied: record return without a column definition revoked from clients';
    elsif fn.prorettype in (
      'pg_catalog.trigger'::regtype,
      'pg_catalog.internal'::regtype,
      'pg_catalog.cstring'::regtype
    ) then
      v_reason := 'denied: event-trigger return type revoked from clients';
    else
      -- لا تصنيف آمن: تُلغى الترحيل كله بدل ترك مسار قراءة مفتوح.
      raise exception '%', format(
        'unguarded client-callable SECURITY DEFINER function: public.%I(%s) — wrap it, review an exclusion, or revoke EXECUTE',
        fn.proname, fn.identity_args
      );
    end if;

    perform public.aani_suspension_revoke_client(v_kind, fn.proname, fn.identity_args);

    insert into public.aani_suspension_function_coverage
      (function_name, identity_args, object_kind, classification, reason, evidence)
    values (
      fn.proname,
      fn.identity_args,
      v_kind,
      'denied',
      v_reason,
      jsonb_build_object(
        'revokedFrom', jsonb_build_array('public', 'anon', 'authenticated'),
        'resultType', fn.result_type,
        'volatility', fn.provolatile
      )
    )
    on conflict (function_name, identity_args) do update
      set object_kind = excluded.object_kind,
          classification = excluded.classification,
          reason = excluded.reason,
          evidence = excluded.evidence,
          recorded_at = now();
  end loop;
end
$classify$;

-- ---------------------------------------------------------------------
-- 5) تحقق نهائي: لا مسار مفتوح، ولا منح عاد، ولا غلاف مزدوج
-- ---------------------------------------------------------------------
do $verify$
declare
  v_missing text;
  v_leak text;
  v_broken text;
  v_wrap_leak text;
  v_uncovered text;
begin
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

  -- الممنوعة: EXECUTE مسحوبة فعلاً (وإلا فالتصنيف ادّعاء).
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

  -- المستثناة: مسار عميل باقٍ فعلاً (الاستثناء لا يكسر الواجهة).
  select string_agg(
    coverage.function_name || '(' || coverage.identity_args || ')', ', '
  )
  into v_broken
  from public.aani_suspension_function_coverage as coverage
  where coverage.classification = 'excluded'
    and to_regrole('authenticated') is not null
    and not exists (
      select 1
      from pg_proc as proc
      join pg_namespace as namespace on namespace.oid = proc.pronamespace
      where namespace.nspname = 'public'
        and proc.proname = coverage.function_name
        and pg_catalog.oidvectortypes(proc.proargtypes) = coverage.identity_args
        and has_function_privilege('authenticated', proc.oid, 'EXECUTE')
    );
  if v_broken is not null then
    raise exception 'ASSERT: a reviewed exclusion lost its client grant: %', v_broken;
  end if;

  -- المغلَّفة: الغلاف وحده يُستدعى، والنسخة الداخلية ممنوعة، ولا غلاف لغلاف.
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
        'public.%I(%s)', coverage.function_name || '__suspended_impl__suspended_impl',
        coverage.identity_args
      )) is not null
    );
  if v_wrap_leak is not null then
    raise exception 'ASSERT: a wrapped function exposes its internal copy: %', v_wrap_leak;
  end if;

  select string_agg(
    coverage.function_name || '(' || coverage.identity_args || ')', ', '
  )
  into v_missing
  from public.aani_suspension_function_coverage as coverage
  where coverage.classification = 'wrapped'
    and to_regrole('authenticated') is not null
    and not exists (
      select 1
      from pg_proc as proc
      join pg_namespace as namespace on namespace.oid = proc.pronamespace
      where namespace.nspname = 'public'
        and proc.proname = coverage.function_name
        and pg_catalog.oidvectortypes(proc.proargtypes) = coverage.identity_args
        and has_function_privilege('authenticated', proc.oid, 'EXECUTE')
    );
  if v_missing is not null then
    raise exception 'ASSERT: a wrapped function lost its client grant: %', v_missing;
  end if;

  -- الحارس نفسه ليس مسار عميل.
  if to_regrole('authenticated') is not null
     and has_function_privilege('authenticated', 'public.aani_assert_not_suspended()', 'EXECUTE') then
    raise exception 'ASSERT: the suspension guard must NOT be client-callable';
  end if;
end
$verify$;

notify pgrst, 'reload schema';

commit;
