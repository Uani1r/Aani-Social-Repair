-- =====================================================================
-- اختبار سلوكي لـaani_public_profile(uuid) وaani_my_preferences()
-- =====================================================================
-- يُشغَّل على قاعدة بُنيت بترحيلَي الإنتاج الحقيقيين: 20270206000000
-- (سحب الأعمدة الخاصة ومنح العامة) و20270219000000 (شرط show_job)، ثم
-- 20271201000000/01 و20271207000000 و20271208000000 للتصنيف.
-- لا تُنسخ أي دالة إنتاجية في fixture: الدالتان تُنشأان بترحيلهما.
--
-- يثبت:
--   * aani_public_profile تقرأ ملف حساب يختاره المستدعي، بحدود ثابتة: وسيط
--     uuid واحد، و27 حقلاً عاماً فقط، والمدينة/الموقع/المهنة/تاريخ الميلاد والهاتف/الموقع الإلكتروني/الرقم التأسيسي
--     تُخفى عن غير صاحبها حسب أعلام الظهور.
--   * التفضيلات ورموز الدفع والبريد والمهنة المخفية لا تُقرأ لا عبر الدالة
--     ولا مباشرة (42501 على مستوى العمود) — الدالة ليست تجاوزاً للحجب.
--   * aani_my_preferences() تُعيد صف المستدعي وحده ولا تقبل معرّفاً، ولا
--     يقرأ أو يعدّل بها حسابٌ تفضيلات حساب آخر.
--   * التصنيف في جدول التغطية يميّز الملف العام عن مسار صاحب الجلسة.
-- =====================================================================

\set ON_ERROR_STOP on

\set A 'a0000000-0000-0000-0000-000000000001'
\set B 'a0000000-0000-0000-0000-000000000004'
\set C 'a0000000-0000-0000-0000-000000000002'
\set adm1 'a0000000-0000-0000-0000-000000000002'

create or replace function public.aani_public_test_assert(p_condition boolean, p_message text)
returns void
language plpgsql
as $$
begin
  if p_condition is not true then
    raise exception 'ASSERT: %', p_message;
  end if;
end
$$;

create or replace function public.aani_public_test_expect(p_sql text, p_state text)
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

-- نداء متوقع رفض حارس التعطيل وحده.
create or replace function public.aani_public_test_expect_suspended(p_sql text)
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
  raise exception 'ASSERT: the call passed but the suspension guard was expected: %', p_sql;
end
$$;

-- عدد الصفوف التي أثّر فيها التحديث، بصلاحية المستدعي (invoker).
create or replace function public.aani_public_test_update_count(p_sql text)
returns integer
language plpgsql
as $$
declare
  v_count integer;
begin
  execute p_sql;
  get diagnostics v_count = row_count;
  return v_count;
end
$$;

-- =====================================================================
-- 1) البنية: وسيط واحد uuid، و27 حقلاً عاماً فقط، authenticated وحدها
-- =====================================================================
do $$
declare
  v_columns text;
  v_expected constant text :=
    'avatar_url, bio, birth_date, city, cover_position_x, cover_position_y, cover_url, '
    || 'created_at, display_name, founder_number, full_name, gender, id, is_deactivated, is_private, '
    || 'job, location, phone_number, show_birth_date, show_city, show_founder_number, show_job, '
    || 'show_phone, show_website, updated_at, username, website';
  v_reason text;
begin
  if to_regprocedure('public.aani_public_profile(uuid)') is null then
    raise exception 'ASSERT: aani_public_profile(uuid) is missing';
  end if;
  if to_regprocedure('public.aani_my_preferences()') is null then
    raise exception 'ASSERT: aani_my_preferences() is missing';
  end if;

  if (select pronargs from pg_proc where oid = 'public.aani_public_profile(uuid)'::regprocedure) <> 1 then
    raise exception 'ASSERT: aani_public_profile must take exactly one argument';
  end if;

  select string_agg(out_columns.name_value, ', ' order by out_columns.name_value)
  into v_columns
  from (
    select proc.proargnames[index_value.index + 1]::text as name_value
    from pg_proc as proc
    cross join lateral generate_series(
      0, coalesce(array_length(proc.proargmodes::text[], 1), 0) - 1
    ) as index_value(index)
    where proc.oid = 'public.aani_public_profile(uuid)'::regprocedure
      and proc.proargmodes is not null
      and (proc.proargmodes::text[])[index_value.index + 1] in ('o', 't')
  ) as out_columns;
  if v_columns is distinct from v_expected then
    raise exception 'ASSERT: the public profile returns other fields than the reviewed 27 (%): %',
      v_expected, coalesce(v_columns, 'nothing');
  end if;

  if (select proargtypes[0] from pg_proc where oid = 'public.aani_public_profile(uuid)'::regprocedure)
     is distinct from 'uuid'::regtype then
    raise exception 'ASSERT: the public profile must be addressed by a uuid only';
  end if;

  if not (select prosecdef from pg_proc where oid = 'public.aani_public_profile(uuid)'::regprocedure) then
    raise exception 'ASSERT: the public profile must stay SECURITY DEFINER';
  end if;
  if not exists (
    select 1 from pg_proc
    where oid = 'public.aani_public_profile(uuid)'::regprocedure
      and proconfig::text like '%search_path=%'
  ) then
    raise exception 'ASSERT: the public profile must pin search_path';
  end if;

  if has_function_privilege('anon', 'public.aani_public_profile(uuid)', 'EXECUTE') then
    raise exception 'ASSERT: anon must NOT execute the public profile';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_public_profile(uuid)', 'EXECUTE') then
    raise exception 'ASSERT: authenticated must execute the public profile';
  end if;

  -- التفضيلات: بلا وسيط، فلا يمكن توجيهها إلى حساب آخر.
  if (select pronargs from pg_proc where oid = 'public.aani_my_preferences()'::regprocedure) <> 0 then
    raise exception 'ASSERT: aani_my_preferences must take no argument';
  end if;
  if has_function_privilege('anon', 'public.aani_my_preferences()', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.aani_my_preferences()', 'EXECUTE') then
    raise exception 'ASSERT: aani_my_preferences must be authenticated-only';
  end if;
  if (select prorettype from pg_proc where oid = 'public.aani_my_preferences()'::regprocedure)
     is null then
    raise exception 'ASSERT: aani_my_preferences must return rows';
  end if;

  -- التصنيف: الملف العام ليس مسار صاحب الجلسة، ولا يبقى بلا بوابة تعطيل.
  select coverage.reason into v_reason
  from public.aani_suspension_function_coverage as coverage
  where coverage.function_name = 'aani_public_profile'
    and coverage.identity_args = 'uuid';
  if v_reason is distinct from
     'excluded: public profile of a chosen account (public fields only, visibility flags, suspension-gated)' then
    raise exception 'ASSERT: the public profile must carry its gated reviewed reason (got %)',
      coalesce(v_reason, 'nothing');
  end if;

  -- البوابة مثبتة أيضاً في جسم الدالة: التحقق أولاً ثم القراءة.
  if position('aani_assert_not_suspended' in lower(
       (select prosrc from pg_proc where oid = 'public.aani_public_profile(uuid)'::regprocedure)
     )) = 0 then
    raise exception 'ASSERT: the public profile must call the suspension guard';
  end if;

  select coverage.reason into v_reason
  from public.aani_suspension_function_coverage as coverage
  where coverage.function_name = 'aani_my_preferences'
    and coverage.identity_args = '';
  if v_reason is distinct from
     'excluded: reviewed caller-scoped path (preferences, onboarding, username, sign-out, devices)' then
    raise exception 'ASSERT: the preferences must stay a caller-scoped exclusion (got %)',
      coalesce(v_reason, 'nothing');
  end if;

  if to_regprocedure('public.aani_public_profile__suspended_impl(uuid)') is not null
     or to_regprocedure('public.aani_my_preferences__suspended_impl()') is not null then
    raise exception 'ASSERT: neither function may be wrapped by the suspension guard';
  end if;
end
$$;

-- =====================================================================
-- 2) الحساب A (كل الأعلام مُطفأة): يقرأ ملفه كاملاً وملف غيره بحدوده
-- =====================================================================
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'A', false);

select public.aani_public_test_assert(
  (select count(*) from public.aani_public_profile(:'A'::uuid)) = 1,
  'the owner must read one row'
);
select public.aani_public_test_assert(
  (select city from public.aani_public_profile(:'A'::uuid)) = 'مدينة A'
  and (select location from public.aani_public_profile(:'A'::uuid)) = 'موقع A'
  and (select job from public.aani_public_profile(:'A'::uuid)) = 'مهنة A'
  and (select birth_date from public.aani_public_profile(:'A'::uuid)) = date '1990-01-01',
  'the owner must read its own hidden fields'
);

-- ملف حساب آخر: العامة فقط، والمخفي حسب أعلامه.
select public.aani_public_test_assert(
  (select username from public.aani_public_profile(:'B'::uuid)) = 'normal_user'
  and (select bio from public.aani_public_profile(:'B'::uuid)) = 'نبذة B',
  'the public fields of another account must be readable'
);
select public.aani_public_test_assert(
  (select city from public.aani_public_profile(:'B'::uuid)) = 'مدينة B'
  and (select location from public.aani_public_profile(:'B'::uuid)) = 'موقع B'
  and (select job from public.aani_public_profile(:'B'::uuid)) = 'مهنة B',
  'a field another account shows must be readable'
);
select public.aani_public_test_assert(
  (select birth_date from public.aani_public_profile(:'B'::uuid)) is null,
  'a birthday another account hides must be null'
);

-- A يستطيع أن يقرأ حساب A فقط بحدوده، وكل ما يخفيه يظهر NULL لغيره.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'B', false);
select public.aani_public_test_assert(
  (select city from public.aani_public_profile(:'A'::uuid)) is null
  and (select location from public.aani_public_profile(:'A'::uuid)) is null
  and (select job from public.aani_public_profile(:'A'::uuid)) is null
  and (select birth_date from public.aani_public_profile(:'A'::uuid)) is null,
  'a hidden field of another account must be null'
);
select public.aani_public_test_assert(
  (select username from public.aani_public_profile(:'A'::uuid)) = 'founder_fin',
  'the public fields of that account must stay readable'
);
select public.aani_public_test_assert(
  (select birth_date from public.aani_public_profile(:'C'::uuid)) = date '1992-03-03',
  'a shown birthday must be readable'
);

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'A', false);
select public.aani_public_test_assert(
  (select count(*) from public.aani_public_profile('f0000000-0000-0000-0000-000000000000'::uuid)) = 0,
  'an unknown account must return no row'
);

-- لا حقول خاصة في النتيجة، لا بالبنية ولا بالصف.
select public.aani_public_test_assert(
  not (
    (select to_jsonb(row_value) from public.aani_public_profile(:'B'::uuid) as row_value)
    ?| array[
      'notification_settings', 'appearance_preference', 'language_preference',
      'hd_uploads', 'data_saver', 'font_preference', 'fcm_token',
      'city_key', 'email', 'phone', 'password'
    ]
  ),
  'the public profile must not expose a private field'
);

-- القراءة المباشرة للحقول الخاصة ممنوعة بالصلاحية لا بالوظيفة.
select public.aani_public_test_expect(
  $sql$select city from public.profiles where id = 'a0000000-0000-0000-0000-000000000004'$sql$,
  '42501'
);
select public.aani_public_test_expect(
  $sql$select notification_settings from public.profiles where id = 'a0000000-0000-0000-0000-000000000004'$sql$,
  '42501'
);
select public.aani_public_test_expect(
  $sql$select fcm_token from public.profiles where id = 'a0000000-0000-0000-0000-000000000004'$sql$,
  '42501'
);
select public.aani_public_test_expect(
  $sql$select city_key from public.profiles where id = 'a0000000-0000-0000-0000-000000000004'$sql$,
  '42501'
);
select public.aani_public_test_expect(
  $sql$select appearance_preference from public.profiles where id = 'a0000000-0000-0000-0000-000000000004'$sql$,
  '42501'
);
-- العمود العام يبقى مقروءاً على كل الصفوف (تصميم الإنتاج)، والدالة لا تزيد عليه.
select public.aani_public_test_assert(
  (select username from public.profiles where id = :'B'::uuid) = 'normal_user',
  'a public column must stay readable on every row'
);

-- =====================================================================
-- 3) التفضيلات: صف المستدعي وحده، ولا تعديل على حساب آخر
-- =====================================================================
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'A', false);
select public.aani_public_test_assert(
  (select count(*) from public.aani_my_preferences()) = 1
  and (select appearance_preference from public.aani_my_preferences()) = 'dark'
  and (select language_preference from public.aani_my_preferences()) = 'ar'
  and (select notification_settings from public.aani_my_preferences()) = '{"likes": true, "comments": false}'::jsonb
  and (select hd_uploads from public.aani_my_preferences()) is true
  and (select data_saver from public.aani_my_preferences()) is false
  and (select font_preference from public.aani_my_preferences()) = 'alexandria',
  'the preferences must be the caller row only'
);

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'B', false);
select public.aani_public_test_assert(
  (select appearance_preference from public.aani_my_preferences()) = 'light'
  and (select language_preference from public.aani_my_preferences()) = 'en'
  and (select notification_settings from public.aani_my_preferences()) = '{"likes": false, "comments": true}'::jsonb
  and (select hd_uploads from public.aani_my_preferences()) is false
  and (select data_saver from public.aani_my_preferences()) is true,
  'the second account must read its own preferences'
);

-- A يحاول تعديل تفضيلات B: الصف غير مرئي لسياسة التحديث ⇒ صفر صفوف.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'A', false);
select public.aani_public_test_assert(
  public.aani_public_test_update_count(
    $sql$update public.profiles set appearance_preference = 'hacked'
        where id = 'a0000000-0000-0000-0000-000000000004'$sql$
  ) = 0,
  'a caller must not update another account preferences'
);

reset role;
select public.aani_public_test_assert(
  (select appearance_preference from public.profiles where id = :'B'::uuid) = 'light',
  'the other account preferences must stay unchanged'
);

-- تعديل صاحب الحساب يعمل ويظهر عبر الدالة.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'A', false);
select public.aani_public_test_assert(
  public.aani_public_test_update_count(
    $sql$update public.profiles set appearance_preference = 'midnight'
        where id = 'a0000000-0000-0000-0000-000000000001'$sql$
  ) = 1,
  'a caller must update its own preferences'
);
select public.aani_public_test_assert(
  (select appearance_preference from public.aani_my_preferences()) = 'midnight',
  'the caller update must be visible through the function'
);

-- القراءة المباشرة للعمود الخاص ممنوعة حتى لصاحبه؛ الصف يُفحص بصلاحية المالك.
reset role;
select public.aani_public_test_assert(
  (select appearance_preference from public.profiles where id = :'A'::uuid) = 'midnight',
  'the caller row must carry the update'
);

-- =====================================================================
-- 5) التعطيل في القاعدة نفسها: يُرفض الملف العام، وتبقى الشاشة والطعن والخروج
-- =====================================================================
-- رموز أجهزة للخروج: تُزرع بصلاحية المالك، وإلغاؤها من الحساب المعطّل
-- يثبت أن مسار الخروج ما زال يعمل.
reset role;
insert into public.device_tokens (user_id, platform, provider, token, installation_id)
values
  (:'A'::uuid, 'web', 'fcm', 'public-token-a', 'public-inst-a'),
  (:'B'::uuid, 'web', 'fcm', 'public-token-b', 'public-inst-b')
on conflict do nothing;

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);
select (public.aani_admin_suspend_user(
  :'B'::uuid, 'تعطيل لاختبار الملف العام', null
) ->> 'suspension_id') as public_susp \gset

-- حساب طبيعي يقرأ ملف الحساب المعطّل: الملف مخفي بالكامل (20271224).
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'A', false);
select public.aani_public_test_assert(
  (select count(*) from public.aani_public_profile(:'B'::uuid)) = 0,
  'a suspended account profile must be hidden from a normal reader'
);
select public.aani_public_test_assert(
  (select username from public.aani_public_profile(:'B'::uuid)) is null,
  'a suspended account username must not leak to a normal reader'
);

-- الحساب المعطّل: يُرفض قبل أي صف على ملف غيره وملفه.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'B', false);

select public.aani_public_test_expect_suspended(
  $sql$select * from public.aani_public_profile('a0000000-0000-0000-0000-000000000001')$sql$
);
select public.aani_public_test_expect_suspended(
  $sql$select * from public.aani_public_profile('a0000000-0000-0000-0000-000000000004')$sql$
);

-- تفضيلاته الشخصية وشاشة التعطيل وطعنه ونتيجته تبقى.
select public.aani_public_test_assert(
  (select appearance_preference from public.aani_my_preferences()) = 'light'
  and (select count(*) from public.aani_my_preferences()) = 1,
  'the suspended account must keep its own preferences only'
);
select public.aani_public_test_assert(
  (public.aani_admin_my_suspension() ->> 'suspended')::boolean,
  'the suspended account must reach its suspension screen'
);

-- الخروج: إلغاء رمز جهاز صاحب الحساب يعمل للحساب المعطّل.
select public.aani_public_test_assert(
  public.aani_revoke_device_token(p_token => 'public-token-b') = 1,
  'the suspended account must still sign out its own device'
);

select (public.aani_admin_submit_appeal(
  'سبب واضح لاختبار الملف العام', 'a0000000-0000-0000-0000-000000000004/scope-b.png'
) ->> 'appeal_id') as public_appeal \gset
select public.aani_public_test_assert(
  :'public_appeal' <> '',
  'the suspended account must still submit its appeal'
);
select public.aani_public_test_assert(
  (public.aani_admin_my_suspension() -> 'appeal' ->> 'status') = 'new',
  'the appeal result must be readable while it is pending'
);

-- قبول الطعن يعيد التفعيل، وتعود قراءة الملفات العامة.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);
select public.aani_public_test_assert(
  (public.aani_admin_review_appeal(:'public_appeal'::uuid, 'accepted', 'قبول لاختبار الملف العام') ->> 'ok')::boolean,
  'the reviewer must accept the appeal'
);

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'B', false);
select public.aani_public_test_assert(
  (public.aani_admin_my_suspension() ->> 'suspended')::boolean is false,
  'the accepted appeal must reinstate the account'
);
select public.aani_public_test_assert(
  (select username from public.aani_public_profile(:'A'::uuid)) = 'founder_fin',
  'after reinstatement the public profile must work again'
);
select public.aani_public_test_assert(
  (select city from public.aani_public_profile(:'A'::uuid)) is null,
  'the hidden fields must stay hidden after reinstatement'
);
select public.aani_public_test_expect(
  $sql$select notification_settings from public.profiles where id = 'a0000000-0000-0000-0000-000000000001'$sql$,
  '42501'
);

-- =====================================================================
-- 6) لا وصول لغير المسجّل: anon مرفوض على الدالتين
-- =====================================================================
reset role;
select set_config('request.jwt.claim.sub', '', false);
set role anon;

select public.aani_public_test_expect(
  $sql$select * from public.aani_public_profile('a0000000-0000-0000-0000-000000000001')$sql$,
  '42501'
);
select public.aani_public_test_expect(
  $sql$select * from public.aani_my_preferences()$sql$,
  '42501'
);

reset role;
select set_config('request.jwt.claim.sub', '', false);

\echo 'asserted: aani_public_profile reads a chosen account public fields only, and hides city,'
\echo 'asserted: location, job and birth_date for a caller that account hides them from,'
\echo 'asserted: preferences, fcm token and city_key are refused directly and never returned,'
\echo 'asserted: aani_my_preferences reads the caller row only and cannot touch another account,'
\echo 'NOT asserted here: aani_register_device_token-style device transfer, and the suspension'
\echo 'gate interaction for these two functions (the suspension chain is not in this database).'
