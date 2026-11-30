-- =====================================================================
-- Aani Social — بوابة التعطيل على قراءة الملف العام
-- الإصدار: 20271209000000
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على الإنتاج من هذه المهمة.
--
-- المشكلة: aani_public_profile(uuid) تُقرأ بها ملفات الحسابات، لكنها كانت
-- مستثناة من غلاف التعطيل ولا تتحقق من حالة المستدعي، فيستطيع حساب معطّل
-- استدعاءها من PostgREST ويقرأ ملفات الآخرين — تجاوز لمنع قراءة المجتمع.
--
-- الإصلاح: نفس التوقيع ونفس الأعمدة الـ22 ونفس شروط show_city/show_job/
-- show_birth_date، مع تحقق خادمي أولاً عبر aani_assert_not_suspended()
-- (نفس آلية 20271207000000) قبل إرجاع أي صف. لا يعتمد على إخفاء الواجهة.
--
-- ملف الحساب للغير يبقى مقروءاً للمستخدم الطبيعي كما هو، والحساب المعطّل
-- يبقى قادراً على شاشة التعطيل وطعنه ونتيجته وتسجيل الخروج (دوال أخرى).
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0) شروط مسبقة صريحة
-- ---------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.aani_public_profile(uuid)') is null then
    raise exception 'apply 20270206000000 and 20270219000000 before 20271209000000';
  end if;
  if to_regprocedure('public.aani_assert_not_suspended()') is null then
    raise exception 'apply 20271207000000 before 20271209000000';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 1) نفس الدالة، بتحقق تعطيل أولاً ثم الصف
-- ---------------------------------------------------------------------
create or replace function public.aani_public_profile(p_user_id uuid)
returns table (
  id uuid,
  username text,
  full_name text,
  display_name text,
  avatar_url text,
  cover_url text,
  cover_position_x real,
  cover_position_y real,
  bio text,
  job text,
  website text,
  gender text,
  is_private boolean,
  is_deactivated boolean,
  show_city boolean,
  show_job boolean,
  show_birth_date boolean,
  city text,
  location text,
  birth_date date,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- الحساب المعطّل لا يقرأ ملف أي حساب — ولا ملفه — قبل أي بيانات.
  perform public.aani_assert_not_suspended();

  return query
  select
    profile.id,
    profile.username,
    profile.full_name,
    profile.display_name,
    profile.avatar_url,
    profile.cover_url,
    profile.cover_position_x,
    profile.cover_position_y,
    profile.bio,
    -- المهنة: لصاحب الحساب دائماً، ولغيره فقط عندما show_job = true.
    case
      when profile.id = auth.uid() or coalesce(profile.show_job, false) then profile.job
      else null
    end as job,
    profile.website,
    profile.gender,
    profile.is_private,
    profile.is_deactivated,
    profile.show_city,
    profile.show_job,
    profile.show_birth_date,
    -- المدينة/الموقع وتاريخ الميلاد: لصاحب الحساب دائماً، ولغيره حسب الإظهار.
    case
      when profile.id = auth.uid() or coalesce(profile.show_city, true) then profile.city
      else null
    end as city,
    case
      when profile.id = auth.uid() or coalesce(profile.show_city, true) then profile.location
      else null
    end as location,
    case
      when profile.id = auth.uid() or coalesce(profile.show_birth_date, false) then profile.birth_date
      else null
    end as birth_date,
    profile.created_at,
    profile.updated_at
  from public.profiles as profile
  where profile.id = p_user_id
    and (
      profile.id = auth.uid()
      or auth.uid() is not null
    );
end;
$$;

revoke all on function public.aani_public_profile(uuid) from public, anon;
grant execute on function public.aani_public_profile(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 2) تحقق: الأعمدة والتوقيع والصلاحية لم تتغيّر، والتحقق أولاً في الجسم
-- ---------------------------------------------------------------------
do $$
declare
  v_body text;
  v_columns text;
  v_expected constant text :=
    'avatar_url, bio, birth_date, city, cover_position_x, cover_position_y, cover_url, '
    || 'created_at, display_name, full_name, gender, id, is_deactivated, is_private, '
    || 'job, location, show_birth_date, show_city, show_job, updated_at, username, website';
begin
  if not exists (
    select 1 from pg_proc
    where oid = 'public.aani_public_profile(uuid)'::regprocedure
      and prosecdef
      and provolatile = 's'
      and pronargs = 1
      and proargtypes[0] = 'uuid'::regtype
  ) then
    raise exception 'ASSERT: the public profile must stay a definer stable uuid function';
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
    raise exception 'ASSERT: the public fields changed (got %)', coalesce(v_columns, 'nothing');
  end if;

  select proc.prosrc into v_body
  from pg_proc as proc
  where proc.oid = 'public.aani_public_profile(uuid)'::regprocedure;

  if position('aani_assert_not_suspended' in lower(v_body)) = 0 then
    raise exception 'ASSERT: the public profile must check the suspension first';
  end if;
  if position('aani_assert_not_suspended' in lower(v_body))
     > coalesce(nullif(position('from public.profiles' in lower(v_body)), 0), 2147483647) then
    raise exception 'ASSERT: the suspension check must run before the profile read';
  end if;

  if has_function_privilege('anon', 'public.aani_public_profile(uuid)', 'EXECUTE') then
    raise exception 'ASSERT: anon must NOT execute the public profile';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_public_profile(uuid)', 'EXECUTE') then
    raise exception 'ASSERT: authenticated must execute the public profile';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 3) سبب التصنيف: مسار عام محكوم بالتعطيل لا مسار خاص بصاحب الجلسة
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('public.aani_suspension_function_coverage') is not null then
    update public.aani_suspension_function_coverage
       set reason = 'excluded: public profile of a chosen account (public fields only, visibility flags, suspension-gated)',
           evidence = coalesce(evidence, '{}'::jsonb)
             || jsonb_build_object('suspensionGate', true, 'guardedBy', 'f'),
           recorded_at = now()
     where function_name = 'aani_public_profile';
  end if;
end
$$;

notify pgrst, 'reload schema';

commit;
