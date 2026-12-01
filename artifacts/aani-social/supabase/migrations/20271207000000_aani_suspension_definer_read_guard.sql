-- =====================================================================
-- Aani Social — إغلاق تجاوز RLS عبر دوال SECURITY DEFINER
-- الإصدار: 20271207000000
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على الإنتاج من هذه المهمة.
--
-- المشكلة: عشرات دوال القراءة في `public` عرّفت SECURITY DEFINER وتملك EXECUTE
-- لـauthenticated. فهي تعمل بصلاحية مالكها (postgres) ولا تمرّ بسياسات RLS،
-- وبالتالي يستطيع حساب معطّل استدعاءها مباشرة عبر PostgREST ويقرأ التغذية
-- والريلز والبحث والرسائل والقصص والتعليقات والإعجابات والمتابعات — حتى مع
-- وجود سياسات RLS التقييدية في 20271206000000.
--
-- الحل: تحقق خادمي موحّد + غلاف لكل دالة قابلة للاستدعاء من العميل:
--   1) aani_assert_not_suspended(): يقرأ auth.uid() وحالة التعطيل الفعلية من
--      قاعدة البيانات (aani_admin_is_suspended: active و end_at > now())، ويرفع
--      42501 إن كان الحساب معطّلاً. لا يعتمد على أي بيانات من العميل.
--   2) يُعاد تسمية كل دالة SECURITY DEFINER قابلة للاستدعاء من authenticated
--      إلى `<name>__suspended_impl`، وتُنشأ دالة بالاسم الأصلي بنفس التوقيع
--      والصلاحية (VOLATILE/STABLE) و`search_path = ''` تتحقق أولاً ثم تُمرّر
--      الاستدعاء إلى النسخة الداخلية. السلوك للمستخدم الطبيعي لا يتغيّر.
--   3) استثناءات ضرورية فقط (لا تجاوزها): شاشة التعطيل وطعنها ونتيجته،
--      الهوية والصلاحيات، تسجيل الخروج والأجهزة، وإكمال التسجيل.
--   4) الدوال في سياسات RLS وحدها لا تُغلَّف (وإلا صار كل فحص سياسة يرفع
--      استثناءً) — وهي حُرّاس منطقيون فقط ولا تُعيد بيانات مجتمع.
--   5) الدوال التي لا يمكن تغليفها بشكل آمن (IMMUTABLE، VARIADIC، OUT/TABLE
--      مع قيم افتراضية، record) تُسجَّل في aani_suspension_unguarded_functions
--      لتُعرَض صراحةً بدل ادّعاء تغطية كاملة.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1) سجل الدوال التي لم تُغلَّف (شفافية بدل ادّعاء التغطية)
-- ---------------------------------------------------------------------
create table if not exists public.aani_suspension_unguarded_functions (
  function_name text not null,
  identity_args text not null default '',
  reason text not null,
  recorded_at timestamptz not null default now(),
  primary key (function_name, identity_args)
);

alter table public.aani_suspension_unguarded_functions enable row level security;
revoke all on table public.aani_suspension_unguarded_functions from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2) التحقق الخادمي الموحّد
-- ---------------------------------------------------------------------
create or replace function public.aani_assert_not_suspended()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- بلا هوية (خدمة/مهمة نظامية) لا فحص: لا يوجد مستخدم معطّل.
  if auth.uid() is null then
    return;
  end if;
  if public.aani_admin_is_suspended(auth.uid()) then
    raise exception 'account suspended' using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.aani_assert_not_suspended() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 3) سحب EXECUTE عن النسخة الداخلية بعد إعادة تسميتها
-- ---------------------------------------------------------------------
-- إعادة التسمية تحفظ الصلاحيات القديمة، فتظل `<name>__suspended_impl` قابلة
-- للاستدعاء المباشر من العميل فتُتجاوز الحماية. تُسحب الصلاحيات من كل توقيع
-- بدقة: PUBLIC وanon وauthenticated (وservice_role/authenticator إن وُجدا)،
-- ويبقى المالك postgres وحده قادراً عليها ليستدعيها الغلاف بصلاحية مالكها.
create or replace function public.aani_suspension_revoke_impl(
  p_function text,
  p_arguments text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  execute format(
    'revoke all on function public.%I(%s) from public, anon, authenticated',
    p_function, p_arguments
  );
  if to_regrole('service_role') is not null then
    execute format(
      'revoke all on function public.%I(%s) from service_role',
      p_function, p_arguments
    );
  end if;
  if to_regrole('authenticator') is not null then
    execute format(
      'revoke all on function public.%I(%s) from authenticator',
      p_function, p_arguments
    );
  end if;
end;
$$;

revoke all on function public.aani_suspension_revoke_impl(text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 3) تغليف كل دالة SECURITY DEFINER قابلة للاستدعاء من العميل
-- ---------------------------------------------------------------------
do $migration$
declare
  fn record;
  v_impl text;
  v_args text;
  v_result text;
  v_volatility text;
  v_body text;
  v_forward text;
  v_inputs integer;
  v_out_count integer;
  v_has_out boolean;
  v_returns_void boolean;
  v_policy_functions text[];
  v_allowlisted text[];
begin
  -- دوال تُستدعى داخل سياسات RLS: لا تُغلَّف (حُرّاس منطقيون بلا بيانات مجتمع).
  select coalesce(array_agg(distinct match_parts[1]), '{}'::text[])
  into v_policy_functions
  from pg_policy policy
  cross join lateral regexp_matches(
    coalesce(pg_get_expr(policy.polqual, policy.polrelid), '') || ' ' ||
    coalesce(pg_get_expr(policy.polwithcheck, policy.polrelid), ''),
    '([a-zA-Z_][a-zA-Z0-9_]*)\s*\(',
    'g'
  ) as match_parts;

  -- الاستثناءات الضرورية: التعطيل والطعن ونتيجته، الهوية والصلاحيات،
  -- تسجيل الخروج والأجهزة، إكمال التسجيل، وملف صاحب الجلسة وتفضيلاته.
  v_allowlisted := array[
    'aani_admin_my_suspension',
    'aani_admin_submit_appeal',
    'aani_admin_appeal_attachments',
    'aani_public_profile',
    'aani_my_preferences',
    'aani_my_onboarding_state',
    'aani_complete_onboarding',
    'aani_username_status',
    'aani_claim_username',
    'aani_normalize_username',
    'aani_current_account_role',
    'aani_has_permission',
    'aani_is_admin',
    'aani_is_official',
    'aani_admin_actor',
    'aani_admin_has_permission',
    'aani_admin_is_admin',
    'aani_admin_is_financial',
    'aani_account_sessions',
    'aani_deactivate_account',
    'aani_reactivate_account',
    'aani_register_device_token',
    'aani_revoke_device_token',
    'aani_current_account_suspended'
  ];

  for fn in
    select
      proc.oid,
      proc.proname,
      proc.pronargs,
      proc.pronargdefaults,
      proc.provolatile,
      proc.proretset,
      proc.proargmodes,
      proc.prorettype,
      proc.proisstrict,
      pg_get_function_arguments(proc.oid) as full_args,
      pg_get_function_identity_arguments(proc.oid) as identity_args,
      -- توقيع بالأنواع وحدها (بلا أسماء) لـto_regprocedure وALTER/GRANT.
      pg_catalog.oidvectortypes(proc.proargtypes) as type_args,
      pg_get_function_result(proc.oid) as result_type
    from pg_proc as proc
    join pg_namespace as namespace on namespace.oid = proc.pronamespace
    where namespace.nspname = 'public'
      and proc.prokind = 'f'
      and proc.prosecdef
      and proc.provariadic = 0
      and proc.prorettype <> 'pg_catalog.trigger'::regtype
      and proc.prorettype <> 'pg_catalog.internal'::regtype
      and proc.prorettype <> 'pg_catalog.cstring'::regtype
      and proc.proname !~ '__suspended_(impl|guard)$'
      and proc.proname !~ '^aani_assert_'
      and proc.proname !~ '^aani_admin_'
      and proc.proname !~ '^aani_current_account_'
      and proc.proname !~ '^aani_has_permission$'
      and proc.proname !~ '^aani_is_(admin|official)$'
      and proc.proname <> all (v_allowlisted)
      and proc.proname <> all (v_policy_functions)
      and has_function_privilege('authenticated', proc.oid, 'EXECUTE')
  loop
    v_impl := fn.proname || '__suspended_impl';
    v_has_out := fn.proargmodes is not null;
    v_out_count := coalesce((
      select count(*) from unnest(fn.proargmodes) as mode where mode = 'o'
    ), 0);
    v_inputs := fn.pronargs - v_out_count;
    v_returns_void := (fn.prorettype = 'pg_catalog.void'::regtype) and not v_has_out;

    -- إعادة التطبيق: الغلاف موجود والنسخة الداخلية موجودة ⇒ تُعاد سحب
    -- صلاحيات النسخة الداخلية دفاعياً ثم لا شيء.
    if to_regprocedure(
      format('public.%I(%s)', v_impl, fn.type_args)
    ) is not null then
      perform public.aani_suspension_revoke_impl(v_impl, fn.type_args);
      continue;
    end if;

    -- ما لا يُغلَّف بأمان يُسجَّل صراحةً.
    if fn.provolatile = 'i' then
      insert into public.aani_suspension_unguarded_functions (function_name, identity_args, reason)
      values (fn.proname, fn.identity_args, 'immutable')
      on conflict do nothing;
      continue;
    end if;

    if fn.prorettype = 'pg_catalog.record'::regtype and not v_has_out then
      insert into public.aani_suspension_unguarded_functions (function_name, identity_args, reason)
      values (fn.proname, fn.identity_args, 'record return needs a column definition')
      on conflict do nothing;
      continue;
    end if;

    if v_has_out and fn.pronargdefaults > 0 then
      insert into public.aani_suspension_unguarded_functions (function_name, identity_args, reason)
      values (fn.proname, fn.identity_args, 'table return with default arguments')
      on conflict do nothing;
      continue;
    end if;

    v_args := case when v_has_out then fn.identity_args else fn.full_args end;
    v_result := fn.result_type;
    v_volatility := case fn.provolatile when 's' then 'stable' else 'volatile' end;

    v_forward := '';
    for index_value in 1..greatest(v_inputs, 0) loop
      v_forward := v_forward
        || case when index_value = 1 then '' else ', ' end
        || '$' || index_value;
    end loop;

    if v_returns_void then
      v_body := format(
        'begin perform public.aani_assert_not_suspended(); perform public.%I(%s); return; end',
        v_impl, v_forward
      );
    elsif v_has_out or fn.proretset then
      v_body := format(
        'begin perform public.aani_assert_not_suspended(); return query select * from public.%I(%s); end',
        v_impl, v_forward
      );
    else
      v_body := format(
        'begin perform public.aani_assert_not_suspended(); return public.%I(%s); end',
        v_impl, v_forward
      );
    end if;

    begin
      execute format('alter function public.%I(%s) rename to %I', fn.proname, fn.type_args, v_impl);
      execute format(
        'create function public.%I(%s) returns %s language plpgsql %s %s security definer set search_path = %L as %L',
        fn.proname,
        v_args,
        v_result,
        v_volatility,
        case when fn.proisstrict then 'strict' else '' end,
        '',
        v_body
      );
      -- سحب الصلاحيات عن النسخة الداخلية بعد إنشاء الغلاف: الغلاف وحده
      -- يُستدعى من العميل، وهو يستدعيها بصلاحية مالكها (postgres).
      perform public.aani_suspension_revoke_impl(v_impl, fn.type_args);
      execute format('revoke all on function public.%I(%s) from public, anon', fn.proname, fn.type_args);
      execute format('grant execute on function public.%I(%s) to authenticated', fn.proname, fn.type_args);
    exception
      when others then
        -- فشل التغليف: تُعاد النسخة الداخلية إلى اسمها الأصلي وتُعاد صلاحية
        -- العميل إليها فلا تختفي الدالة، ويُسجَّل السبب بدل ادّعاء التغطية.
        begin
          execute format(
            'alter function public.%I(%s) rename to %I',
            v_impl, fn.type_args, fn.proname
          );
          execute format(
            'grant execute on function public.%I(%s) to authenticated',
            fn.proname, fn.type_args
          );
        exception
          when others then null;
        end;
        insert into public.aani_suspension_unguarded_functions (function_name, identity_args, reason)
        values (fn.proname, fn.type_args, 'wrap failed: ' || sqlerrm)
        on conflict do nothing;
    end;
  end loop;

  -- شفافية بدل ادّعاء تغطية كاملة: كل دالة SECURITY DEFINER قابلة للاستدعاء
  -- من العميل واستثناها حارس RLS تُسجَّل بسببها، فتُراجَع بعد التطبيق.
  insert into public.aani_suspension_unguarded_functions (function_name, identity_args, reason)
  select
    proc.proname,
    pg_catalog.oidvectortypes(proc.proargtypes),
    'used by RLS policy'
  from pg_proc as proc
  join pg_namespace as namespace on namespace.oid = proc.pronamespace
  where namespace.nspname = 'public'
    and proc.prokind = 'f'
    and proc.prosecdef
    and proc.proname = any (v_policy_functions)
    and has_function_privilege('authenticated', proc.oid, 'EXECUTE')
  on conflict do nothing;
end
$migration$;

commit;
