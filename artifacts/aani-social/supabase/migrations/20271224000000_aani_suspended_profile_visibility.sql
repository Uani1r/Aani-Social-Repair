-- =====================================================================
-- Aani Social — إخفاء الملف الشخصي للحساب المعطّل عن الآخرين
-- الإصدار: 20271224000000
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على الإنتاج من هذه المهمة.
-- يعتمد على 20271219000000 (aani_account_is_hidden) و20271209000000
-- (aani_public_profile) و20271206000000 (تعطيل المستدعي) وmessages.
--
-- الفجوة: منشورات الحساب المعطّل وقصصه وتعليقاته مخفية (20271220000000،
-- 20271222000000)، لكن ملفه الشخصي ومعلوماته العامة (الاسم والصورة
-- والسيرة والمدينة…) كانت تُقرأ من أي مستخدم نشط: من صفحة الملف مباشرة
-- وبالروابط المباشرة وبالبحث. وكان تعريف `aani_public_profile` يعيد
-- صفوفه لغيره بلا فحص تعطيل صاحبه.
--
-- الإصلاح (خادمي، بلا أي توسيع للقراءة):
--   1. aani_account_profile_visible(uuid): صاحب الملف أو حساب نشط أو **شريك
--      محادثة قائمة** (لتبقى المحادثات السابقة تعمل: الاسم والصورة فقط).
--   2. سياسة restrictive على public.profiles للقراءة (authenticated) بهذا
--      الشرط، فتسقط الملفات من الصفحة والبحث والروابط المباشرة.
--   3. aani_public_profile: نفس الأعمدة الـ22 ونفس شروط show_city/show_job/
--      show_birth_date، مع شرط الرؤية نفسه — ولا سبب تعطيل ولا مدته.
--   4. anon: سحب SELECT من public.profiles (جدولاً وأعمدةً) فلا مسار عام.
--   5. شاشة التعطيل والطعن وإعادة التفعيل لصاحب الحساب تبقى كما هي
--      (تقرأ ملفه بحكم «صاحب الملف» في الشرط نفسه، لا من دالة عامة).
--
-- لا سبب ولا تاريخ تعطيل في أي مخرج، ولا تغيير لترتيب Feed/Reels ولا
-- للبلاغات ولا للإشعارات ولا للنظام المالي. إعادة التطبيق آمنة.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 0) شروط مسبقة
-- ---------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.aani_account_is_hidden(uuid)') is null then
    raise exception 'apply 20271219000000 (suspension helper) before 20271224000000';
  end if;
  if to_regprocedure('public.aani_public_profile(uuid)') is null then
    raise exception 'apply 20271209000000 (public profile function) before 20271224000000';
  end if;
  if to_regclass('public.profiles') is null or to_regclass('public.messages') is null then
    raise exception 'apply the social features migrations (profiles, messages) before 20271224000000';
  end if;
  if to_regproc('auth.uid') is null then
    raise exception 'auth.uid() is missing: this migration runs inside Supabase, not a bare PostgreSQL';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 1) مساعد رؤية الملف: صاحبه، أو نشط، أو شريك محادثة قائمة
--    (لا يكشف تعطيل حساب آخر لأحد، وقيمته Boolean فقط)
-- ---------------------------------------------------------------------
create or replace function public.aani_account_profile_visible(p_profile_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_viewer uuid := auth.uid();
begin
  if v_viewer is null or p_profile_id is null then
    return false;
  end if;

  -- صاحب الملف: يرى ملفه دائماً (شاشة التعطيل والطعن وإعادة التفعيل).
  if p_profile_id = v_viewer then
    return true;
  end if;

  -- حساب نشط: ملفه العام كما كان، بلا أي تغيير.
  if not public.aani_account_is_hidden(p_profile_id) then
    return true;
  end if;

  -- شريك محادثة قائمة: يبقى الاسم والصورة لتبقى المحادثات السابقة تعمل.
  return exists (
    select 1
    from public.messages as message
    where (message.sender_id = v_viewer and message.recipient_id = p_profile_id)
       or (message.sender_id = p_profile_id and message.recipient_id = v_viewer)
  );
end;
$$;

comment on function public.aani_account_profile_visible(uuid) is
  'هل يُعرض هذا الملف للمستدعي؟ صاحبه أو حساب نشط أو شريك محادثة قائمة؛ وإلا false. Boolean فقط، بلا سبب تعطيل ولا مدة.';

revoke all on function public.aani_account_profile_visible(uuid)
  from public, anon, authenticated;
grant execute on function public.aani_account_profile_visible(uuid)
  to authenticated;

-- ---------------------------------------------------------------------
-- 2) حارس restrictive على public.profiles (authenticated)
-- ---------------------------------------------------------------------
drop policy if exists aani_suspended_profile_read_guard on public.profiles;
create policy aani_suspended_profile_read_guard on public.profiles
  as restrictive for select to authenticated
  using (public.aani_account_profile_visible(id));

-- ---------------------------------------------------------------------
-- 3) anon: لا قراءة للملفات (جدولاً وأعمدةً)
-- ---------------------------------------------------------------------
do $$
declare
  v_column text;
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    raise warning 'دور anon غير موجود — لا مسار مجهول لإغلاقه';
    return;
  end if;

  execute 'revoke select on table public.profiles from anon';

  for v_column in
    select attribute.attname
    from pg_attribute as attribute
    where attribute.attrelid = 'public.profiles'::regclass
      and attribute.attnum > 0
      and not attribute.attisdropped
  loop
    execute format('revoke select (%I) on table public.profiles from anon', v_column);
  end loop;

  raise notice 'anon لا يقرأ public.profiles: الجدول والأعمدة';
end
$$;

-- ---------------------------------------------------------------------
-- 4) الدالة العامة: نفس الأعمدة الـ22 ونفس الشروط + شرط الرؤية
--    (SECURITY DEFINER و search_path = '' كما هي)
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
    )
    -- الملف المعطّل: لا يُعرض لغيره (ولا شريك محادثة قائمة) — والسبب والمدة
    -- لا يظهران في أي عمود.
    and public.aani_account_profile_visible(profile.id);
end;
$$;

revoke all on function public.aani_public_profile(uuid) from public, anon;
grant execute on function public.aani_public_profile(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 5) تحقق (1): المساعد والحارس
-- ---------------------------------------------------------------------
do $$
declare
  v_oid oid := to_regprocedure('public.aani_account_profile_visible(uuid)');
  v_proc record;
  v_policy record;
begin
  if v_oid is null then
    raise exception 'ASSERT: the profile visibility helper is missing';
  end if;

  select proc.prosecdef, proc.provolatile, proc.prorettype, proc.proconfig
    into v_proc
  from pg_proc as proc
  where proc.oid = v_oid;

  if v_proc.prosecdef is not true or v_proc.provolatile <> 's' then
    raise exception 'ASSERT: the profile visibility helper must be definer and stable';
  end if;
  if v_proc.prorettype <> 'boolean'::regtype then
    raise exception 'ASSERT: the profile visibility helper must return boolean';
  end if;
  if v_proc.proconfig is null
     or not (array_to_string(v_proc.proconfig, ',') ~ '^search_path=(""|)$') then
    raise exception 'ASSERT: the profile visibility helper must pin search_path';
  end if;

  if not has_function_privilege('authenticated', 'public.aani_account_profile_visible(uuid)', 'EXECUTE') then
    raise exception 'ASSERT: authenticated must execute the profile visibility helper (RLS needs it)';
  end if;
  if has_function_privilege('anon', 'public.aani_account_profile_visible(uuid)', 'EXECUTE') then
    raise exception 'ASSERT: anon must not execute the profile visibility helper';
  end if;

  select permissive, cmd, roles, coalesce(qual, '') as qual
    into v_policy
  from pg_policies
  where schemaname = 'public'
    and tablename = 'profiles'
    and policyname = 'aani_suspended_profile_read_guard';

  if v_policy.permissive is distinct from 'RESTRICTIVE'
     or v_policy.cmd is distinct from 'SELECT' then
    raise exception 'ASSERT: the profile guard must be a restrictive select policy';
  end if;
  if coalesce(v_policy.qual, '') not ilike '%aani_account_profile_visible%' then
    raise exception 'ASSERT: the profile guard must call the visibility helper';
  end if;
  if not ('authenticated' = any(v_policy.roles))
     or 'anon' = any(v_policy.roles) or 'public' = any(v_policy.roles) then
    raise exception 'ASSERT: the profile guard must target authenticated only';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 6) تحقق (2): الأعمدة الـ22 نفسها، والتحقق أولاً، وبلا سبب/مدة التعطيل
-- ---------------------------------------------------------------------
do $$
declare
  v_columns text;
  v_expected constant text :=
    'avatar_url, bio, birth_date, city, cover_position_x, cover_position_y, cover_url, '
    || 'created_at, display_name, full_name, gender, id, is_deactivated, is_private, '
    || 'job, location, show_birth_date, show_city, show_job, updated_at, username, website';
  v_body text;
begin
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
    raise exception 'ASSERT: the public profile must check the caller suspension first';
  end if;
  if position('aani_assert_not_suspended' in lower(v_body))
     > coalesce(nullif(position('from public.profiles' in lower(v_body)), 0), 2147483647) then
    raise exception 'ASSERT: the caller check must run before the profile read';
  end if;
  if position('aani_account_profile_visible' in lower(v_body)) = 0 then
    raise exception 'ASSERT: the public profile must check the target visibility';
  end if;
  if position('aani_admin_suspensions' in lower(v_body)) > 0
     or position('end_at' in lower(v_body)) > 0
     or position('reason' in lower(v_body)) > 0 then
    raise exception 'ASSERT: the public profile must not expose the suspension reason or duration';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 7) تحقق (3): anon مُغلق، وauthenticated يحتفظ بالقراءة
-- ---------------------------------------------------------------------
do $$
begin
  if has_table_privilege('anon', 'public.profiles', 'SELECT') then
    raise exception 'ASSERT: anon can still read public.profiles';
  end if;
  if has_any_column_privilege('anon', 'public.profiles', 'SELECT') then
    raise exception 'ASSERT: anon can still read columns of public.profiles';
  end if;
  -- 20270206000000 يسحب SELECT على مستوى الجدول ويتركه على مستوى الأعمدة
  -- العامة فقط، لذلك الفحص على الأعمدة فعلاً لا على الجدول.
  if not has_column_privilege('authenticated', 'public.profiles', 'username', 'SELECT') then
    raise exception 'ASSERT: authenticated lost SELECT on public.profiles';
  end if;
end
$$;

notify pgrst, 'reload schema';

commit;

-- =====================================================================
-- تحقق يدوي اختياري بعد التطبيق (قراءة فقط، لا يُنفَّذ هنا):
--
-- 1) صفحة/رابط ملف حساب معطّل: select * from public.aani_public_profile(
--    '<suspended_user_id>');              -- 0 صف لقارئ نشط
-- 2) البحث: select username from public.profiles
--    where username ilike '%<name>%';       -- لا صف للمعطّل
-- 3) صاحب الحساب: select * from public.profiles where id = auth.uid(); -- صف
-- 4) بعد إعادة التفعيل: الملف يعود ظاهراً بلا نسخ ولا حذف.
-- =====================================================================
