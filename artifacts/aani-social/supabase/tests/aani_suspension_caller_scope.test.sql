-- =====================================================================
-- اختبار سلوكي لدوال النطاق الشخصي المستثناة من غلاف التعطيل
-- =====================================================================
-- يُشغَّل على قاعدة بُنيت بترحيلاتها الحقيقية: 20270308000000 (جلسات
-- وتعطيل)، 20270312000000 (أجهزة)، 20270314000000 (تسجيل وأسماء)، ثم
-- 20271201000000/01/06 (تعطيل وطعون)، ثم 20271207000000 (الغلاف)، ثم
-- 20271208000000 (التصنيف). لا يستخدم Supabase الإنتاجي.
--
-- يثبت:
--   * كل دالة مستثناة ذات نطاق شخصي تُعيد/تكتب صف المستدعي وحده (مستخدمان).
--   * لا تقبل معرّف حساب آخر: لا وسيط uuid إلا p_id في إلغاء الجهاز،
--     ويُثبت سلوكياً أنه لا يلغي جهاز غيره.
--   * الحساب المعطّل يستخدمها لبياناته وحدها، وقراءة المجتمع عبر الغلاف
--     تبقى مرفوضة (لا تجاوز لشاشة التعطيل).
--   * الدالتان اللتان لا تُنشأهما ترحيلات قابلة للتطبيق هنا
--     (aani_public_profile، aani_my_preferences من 20270206000000) تُعلَن
--     غير مُثبتة هنا صراحةً، لا تُدّعى.
-- =====================================================================

\set ON_ERROR_STOP on

\set fin 'a0000000-0000-0000-0000-000000000001'
\set adm1 'a0000000-0000-0000-0000-000000000002'
\set usr 'a0000000-0000-0000-0000-000000000004'

-- ---------------------------------------------------------------------
-- أدوات الاختبار
-- ---------------------------------------------------------------------
create or replace function public.aani_scope_test_assert(p_condition boolean, p_message text)
returns void
language plpgsql
as $$
begin
  if p_condition is not true then
    raise exception 'ASSERT: %', p_message;
  end if;
end
$$;

-- نداء متوقع الرفض بحالة محددة (42501، 23505، 28000 …).
create or replace function public.aani_scope_test_expect(p_sql text, p_state text)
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

-- نداء مجتمع متوقع رفض حارس التعطيل وحده.
create or replace function public.aani_scope_test_expect_suspended(p_sql text)
returns void
language plpgsql
as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlstate <> '42501' or sqlerrm <> 'account suspended' then
      raise exception 'ASSERT: expected the suspension guard, got % (%) for %', sqlstate, sqlerrm, p_sql;
    end if;
    return;
  end;
  raise exception 'ASSERT: community read passed for a suspended account: %', p_sql;
end
$$;

-- =====================================================================
-- 0) البنية: الدوال موجودة، مصنَّفة استثناءً مراجَعاً، وغير مغلَّفة
-- =====================================================================
do $$
declare
  fn record;
  v_wrapped text;
  v_uuid_args text;
begin
  for fn in
    select name, signature
    from (values
      ('aani_username_status', 'public.aani_username_status(text)'),
      ('aani_claim_username', 'public.aani_claim_username(text)'),
      ('aani_complete_onboarding', 'public.aani_complete_onboarding(text, text, date, text, text)'),
      ('aani_my_onboarding_state', 'public.aani_my_onboarding_state()'),
      ('aani_account_sessions', 'public.aani_account_sessions()'),
      ('aani_deactivate_account', 'public.aani_deactivate_account()'),
      ('aani_reactivate_account', 'public.aani_reactivate_account()'),
      ('aani_register_device_token',
        'public.aani_register_device_token(text, text, text, text, text, jsonb)'),
      ('aani_revoke_device_token', 'public.aani_revoke_device_token(text, text, uuid)')
    ) as expected (name, signature)
  loop
    if to_regprocedure(fn.signature) is null then
      raise exception 'ASSERT: the caller-scoped function is missing in this database: %', fn.signature;
    end if;
  end loop;

  -- كل واحدة مصنَّفة «مسار عميل مُقَرّ» في جدول التصنيف، لا مغلَّفة.
  select string_agg(coverage.function_name, ', ')
  into v_wrapped
  from public.aani_suspension_function_coverage as coverage
  where coverage.function_name in (
      'aani_username_status',
      'aani_claim_username',
      'aani_complete_onboarding',
      'aani_my_onboarding_state',
      'aani_account_sessions',
      'aani_deactivate_account',
      'aani_reactivate_account',
      'aani_register_device_token',
      'aani_revoke_device_token'
    )
    and coverage.classification <> 'excluded';
  if v_wrapped is not null then
    raise exception 'ASSERT: a caller-scoped function is not classified as an exclusion: %', v_wrapped;
  end if;

  select string_agg(coverage.function_name, ', ')
  into v_wrapped
  from public.aani_suspension_function_coverage as coverage
  where coverage.function_name in (
      'aani_username_status',
      'aani_claim_username',
      'aani_complete_onboarding',
      'aani_my_onboarding_state',
      'aani_account_sessions',
      'aani_deactivate_account',
      'aani_reactivate_account',
      'aani_register_device_token',
      'aani_revoke_device_token'
    )
    and coverage.reason <> 'excluded: reviewed caller-scoped path (preferences, onboarding, username, sign-out, devices)';
  if v_wrapped is not null then
    raise exception 'ASSERT: a caller-scoped function carries another reviewed reason: %', v_wrapped;
  end if;

  if to_regprocedure('public.aani_my_onboarding_state__suspended_impl()') is not null
     or to_regprocedure('public.aani_account_sessions__suspended_impl()') is not null
     or to_regprocedure('public.aani_register_device_token__suspended_impl(text, text, text, text, text, jsonb)') is not null then
    raise exception 'ASSERT: a caller-scoped function must not be wrapped by the suspension guard';
  end if;

  -- لا وسيط uuid يمكن توجيهه إلى حساب آخر: الاستثناء الوحيد p_id في إلغاء
  -- الجهاز (يُفلتر بـuser_id = auth.uid()، ويُثبت سلوكياً أدناه).
  select string_agg(signature, ', ')
  into v_uuid_args
  from (
    select proc.proname || '(' || pg_catalog.oidvectortypes(proc.proargtypes) || ')' as signature
    from pg_proc as proc
    join pg_namespace as namespace on namespace.oid = proc.pronamespace
    where namespace.nspname = 'public'
      and proc.proname in (
        'aani_username_status',
        'aani_claim_username',
        'aani_complete_onboarding',
        'aani_my_onboarding_state',
        'aani_account_sessions',
        'aani_deactivate_account',
        'aani_reactivate_account',
        'aani_register_device_token',
        'aani_revoke_device_token'
      )
      and proc.proname <> 'aani_revoke_device_token'
      and exists (
        select 1
        from generate_series(0, proc.pronargs - 1) as index_value(index)
        join pg_type as typ on typ.oid = proc.proargtypes[index_value.index]
        where typ.oid = 'uuid'::regtype
      )
  ) as offenders;
  if v_uuid_args is not null then
    raise exception 'ASSERT: a caller-scoped function accepts a uuid that can name another account: %', v_uuid_args;
  end if;

  -- التي لا تُنشأ في هذه القاعدة تُعلَن صراحةً، فلا تُدّعى تغطيتها.
  if to_regprocedure('public.aani_public_profile(uuid)') is null then
    raise notice 'NOT TESTED HERE: aani_public_profile(uuid) is created only by 20270206000000, which needs the full production column grants';
  end if;
  if to_regprocedure('public.aani_my_preferences()') is null then
    raise notice 'NOT TESTED HERE: aani_my_preferences() is created only by 20270206000000 (same reason)';
  end if;
end
$$;

-- =====================================================================
-- 1) المستدعي المالي: كل دالة تُعيد/تكتب صفّه وحده
-- =====================================================================
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'fin', false);
select set_config('request.jwt.claim.session_id', 'c0000000-0000-0000-0000-000000000001', false);

-- 20270314000000 يهيّئ الحسابات القائمة مرة واحدة، فتُسجَّل حالة الحساب
-- الثاني قبل الاختبار ويُقارَن بها بعده بدل افتراض أنها فارغة.
select coalesce(
  (select profile.onboarding_completed_at::text from public.profiles as profile
   where profile.id = :'usr'::uuid),
  ''
) as scope_usr_onboarding_before \gset

select public.aani_scope_test_assert(
  (select count(*) from public.aani_account_sessions()) = 2,
  'the session list must hold exactly the caller sessions'
);
select public.aani_scope_test_assert(
  not exists (
    select 1 from public.aani_account_sessions()
    where id = 'c0000000-0000-0000-0000-000000000003'
  ),
  'the session list must not include another account session'
);
select public.aani_scope_test_assert(
  (select is_current from public.aani_account_sessions()
   where id = 'c0000000-0000-0000-0000-000000000001') is true,
  'the current session must be marked for the caller only'
);
select public.aani_scope_test_assert(
  (select count(*) from public.aani_my_onboarding_state()) = 1
  and (select username from public.aani_my_onboarding_state()) = 'founder_fin',
  'the onboarding state must be the caller row only'
);

-- حالة الاسم: لا تكشف هوية المالك، وتميّز اسم المستدعي وحده.
select public.aani_scope_test_assert(
  public.aani_username_status('normal_user') = 'claimed',
  'another account name must read as claimed without its owner'
);
select public.aani_scope_test_assert(
  public.aani_username_status('scope_free_name') = 'available',
  'a free name must read as available'
);
select public.aani_scope_test_assert(
  public.aani_claim_username('scope_fin_name') = 'scope_fin_name',
  'the caller must claim a name for their own profile'
);
select public.aani_scope_test_assert(
  (select username from public.profiles where id = auth.uid()) = 'scope_fin_name',
  'the claim must write the caller profile only'
);
select public.aani_scope_test_assert(
  (select username from public.profiles where id = :'usr'::uuid) = 'normal_user',
  'the claim must not touch another profile'
);
select public.aani_scope_test_expect(
  $sql$select public.aani_claim_username('normal_user')$sql$,
  '23505'
);
select public.aani_scope_test_assert(
  public.aani_username_status('scope_fin_name') = 'self',
  'the caller own name must read as self'
);

-- إكمال التسجيل: يكتب صف المستدعي وحده.
select public.aani_scope_test_assert(
  public.aani_complete_onboarding('scope_fin_final', 'Fin Name', date '1990-01-01', 'male', 'v1')
    = 'scope_fin_final',
  'onboarding must complete for the caller'
);
select public.aani_scope_test_assert(
  (select onboarding_completed_at is not null from public.profiles where id = auth.uid()),
  'onboarding must stamp the caller row'
);
select public.aani_scope_test_assert(
  coalesce(
    (select profile.onboarding_completed_at::text from public.profiles as profile
     where profile.id = :'usr'::uuid),
    ''
  ) = :'scope_usr_onboarding_before',
  'onboarding must not stamp another account'
);

-- الأجهزة: التسجيل والإلغاء يخصّان صاحب الجلسة.
select public.aani_scope_test_assert(
  (public.aani_register_device_token('web', 'scope-token-fin', 'fcm', 'scope-inst-fin', 'Fin device')).user_id
    = auth.uid(),
  'device registration must bind the caller'
);

-- معرّف جهاز الحساب الأول يُقرأ بصلاحية المالك، لأن العميل لا يرى إلا صفوفه.
reset role;
select (select id from public.device_tokens where token = 'scope-token-fin') as scope_fin_device \gset

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'usr', false);
select set_config('request.jwt.claim.session_id', 'c0000000-0000-0000-0000-000000000003', false);

select public.aani_scope_test_assert(
  (public.aani_register_device_token('web', 'scope-token-usr', 'fcm', 'scope-inst-usr', 'Usr device')).user_id
    = auth.uid(),
  'device registration must bind the second caller too'
);
select public.aani_scope_test_assert(
  public.aani_revoke_device_token(p_id => :'scope_fin_device'::uuid) = 0,
  'a caller must not revoke another account device by id'
);

reset role;
select public.aani_scope_test_assert(
  (select revoked_at is null from public.device_tokens where token = 'scope-token-fin'),
  'the other account device must stay active'
);

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'usr', false);
select public.aani_scope_test_assert(
  public.aani_revoke_device_token(p_token => 'scope-token-usr') = 1,
  'the caller must revoke their own device'
);

-- التعطيل وإعادة التفعيل: صف المستدعي وحده، والجلسة الحالية تبقى.
select public.aani_scope_test_assert(
  public.aani_deactivate_account() is true,
  'deactivation must succeed for the caller'
);
select public.aani_scope_test_assert(
  (select is_deactivated from public.profiles where id = auth.uid()),
  'deactivation must stamp the caller only'
);
select public.aani_scope_test_assert(
  (select is_deactivated from public.profiles where id = :'fin'::uuid) is false,
  'deactivation must not touch another account'
);
select public.aani_scope_test_assert(
  public.aani_reactivate_account() is true,
  'reactivation must succeed for the caller'
);
select public.aani_scope_test_assert(
  (select is_deactivated from public.profiles where id = auth.uid()) is false,
  'reactivation must clear the caller flag'
);

-- =====================================================================
-- 2) الحساب الأول: الجلسات والتعطيل تخصّه، ولا يقرأ صف الحساب الثاني
-- =====================================================================
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'fin', false);
select set_config('request.jwt.claim.session_id', 'c0000000-0000-0000-0000-000000000001', false);

select public.aani_scope_test_assert(
  public.aani_deactivate_account() is true,
  'the first account must deactivate itself'
);
select public.aani_scope_test_assert(
  (select count(*) from public.aani_account_sessions()
   where id = 'c0000000-0000-0000-0000-000000000001') = 1,
  'the current session must survive the deactivation'
);
select public.aani_scope_test_assert(
  not exists (select 1 from public.aani_account_sessions()
              where id = 'c0000000-0000-0000-0000-000000000002'),
  'the other caller session must be ended'
);

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'fin', false);
select public.aani_scope_test_assert(
  public.aani_reactivate_account() is true,
  'the first account must reactivate itself'
);

-- =====================================================================
-- 3) الحساب المعطّل: بياناته وحدها، وقراءة المجتمع تبقى مرفوضة
-- =====================================================================
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);
select (public.aani_admin_suspend_user(
  :'usr'::uuid, 'تعطيل لاختبار النطاق الشخصي', null
) ->> 'suspension_id') as scope_susp \gset

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'usr', false);

-- قراءة المجتمع عبر الغلاف: مرفوضة بالحارس.
select public.aani_scope_test_expect_suspended('select public.aani_scope_test_feed()');

-- دوال النطاق الشخصي تبقى تعمل، وتُعيد صف المستدعي وحده.
select public.aani_scope_test_assert(
  (select count(*) from public.aani_my_onboarding_state()) = 1
  and (select username from public.aani_my_onboarding_state()) = 'normal_user',
  'the suspended account must read only its own onboarding state'
);
select public.aani_scope_test_assert(
  (select count(*) from public.aani_account_sessions()) = 1
  and not exists (
    select 1 from public.aani_account_sessions()
    where id in (
      'c0000000-0000-0000-0000-000000000001',
      'c0000000-0000-0000-0000-000000000002'
    )
  ),
  'the suspended account must read only its own sessions'
);select public.aani_scope_test_assert(
  public.aani_username_status('scope_fin_final') = 'claimed',
  'the suspended account must only learn that a name is taken'
);
select public.aani_scope_test_assert(
  (public.aani_register_device_token('web', 'scope-token-susp', 'fcm', 'scope-inst-susp', 'Susp device')).user_id
    = auth.uid(),
  'the suspended account must register only its own device'
);
select public.aani_scope_test_assert(
  public.aani_revoke_device_token(p_id => :'scope_fin_device'::uuid) = 0,
  'the suspended account must not revoke another account device'
);
-- النداء والقراءة في عبارتين منفصلتين: لا يُعتمد على ترتيب تقييم AND
-- عندما يكون أحد الطرفين نداءً ذا أثر.
select public.aani_scope_test_assert(
  public.aani_deactivate_account() is true,
  'the suspended account must deactivate itself'
);
select public.aani_scope_test_assert(
  (select is_deactivated from public.profiles where id = auth.uid()),
  'the suspended account must deactivate only itself'
);
select public.aani_scope_test_assert(
  (select is_deactivated from public.profiles where id = :'fin'::uuid) is false,
  'the suspended account must not deactivate another account'
);
select public.aani_scope_test_assert(
  public.aani_reactivate_account() is true,
  'the suspended account must reactivate itself'
);
select public.aani_scope_test_assert(
  (select is_deactivated from public.profiles where id = auth.uid()) is false,
  'the suspended account must reactivate only itself'
);

-- شاشة التعطيل وطعنه: تبقى متاحة، فلا تُقفل شاشة المعطّل بالاستثناء.
select public.aani_scope_test_assert(
  (public.aani_admin_my_suspension() ->> 'suspended')::boolean,
  'the suspended account must still reach its suspension screen'
);
select (public.aani_admin_submit_appeal(
  'سبب واضح لاختبار النطاق', 'a0000000-0000-0000-0000-000000000004/scope.png'
) ->> 'appeal_id') as scope_appeal \gset
select public.aani_scope_test_assert(
  :'scope_appeal' <> '',
  'the suspended account must still submit its appeal'
);

-- =====================================================================
-- 4) إعادة الحالة: قبول الطعن يعيد الحساب، فلا يبقى معطّلاً بسبب الاختبار
-- =====================================================================
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);
select public.aani_scope_test_assert(
  (public.aani_admin_review_appeal(
    :'scope_appeal'::uuid, 'accepted', 'قبول لاختبار النطاق'
  ) ->> 'ok')::boolean,
  'the reviewer must accept the appeal'
);

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'usr', false);
select public.aani_scope_test_assert(
  (public.aani_admin_my_suspension() ->> 'suspended')::boolean is false,
  'the accepted appeal must lift the suspension'
);

reset role;
select set_config('request.jwt.claim.sub', '', false);

select public.aani_scope_test_assert(
  (select count(*) from public.aani_suspension_function_coverage
   where function_name in (
     'aani_username_status',
     'aani_claim_username',
     'aani_complete_onboarding',
     'aani_my_onboarding_state',
     'aani_account_sessions',
     'aani_deactivate_account',
     'aani_reactivate_account',
     'aani_register_device_token',
     'aani_revoke_device_token'
   )) = 9,
  'the classification must keep exactly the nine caller-scoped functions in this database'
);

\echo 'asserted: caller-scoped functions act on the caller row only, for two accounts,'
\echo 'asserted: no uuid argument can name another account, and revoking another device is refused,'
\echo 'asserted: a suspended account keeps these paths for itself while the community wrapper refuses it,'
\echo 'NOT asserted here: aani_public_profile and aani_my_preferences (20270206000000 needs the full production grants).'
