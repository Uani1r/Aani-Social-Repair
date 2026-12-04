\set ON_ERROR_STOP on
\pset pager off

-- =====================================================================
-- إخفاء الملف الشخصي للحساب المعطّل (20271224000000) — PostgreSQL 17.
--
-- 1) العقد: مساعد الرؤية، والحارس التقييدي على public.profiles، ودالة
--    aani_public_profile بنفس الأعمدة الـ22 — ولا سبب تعطيل ولا مدته.
-- 2) زائر نشط: لا يرى الملف المعطّل — لا بالمعرّف (رابط مباشر)، ولا بالبحث،
--    ولا عبر aani_public_profile؛ ويرى الحسابات النشطة كما هي حرفياً.
-- 3) شريك محادثة قائمة: يبقى يرى الهوية (لاستمرار المحادثات السابقة).
-- 4) صاحب الحساب: يقرأ ملفه (شاشة التعطيل/الطعن)، ويكتب/يعيد التفعيل كما كان.
-- 5) إعادة التفعيل تعيد الملف للزائر، وعودة التعطيل تحجبه.
-- 6) anon مُغلق، وauthenticated يحتفظ بالقراءة (الحسابات النشطة لا تتأثر).
-- =====================================================================

-- المحادثة القائمة تُزرع **قبل** التعطيل: حارس المراسلة يرفض أي رسالة
-- جديدة إلى حساب معطّل (وهذا مطلوب لا يُتجاوز في الاختبار).
insert into public.messages (sender_id, recipient_id, content) values
  ('94949494-9494-4494-8494-949494949494',
   '91919191-9191-4191-8191-919191919191', 'محادثة قائمة قبل التعطيل');

insert into public.aani_admin_suspensions (user_id, state, start_at, end_at, reason)
values ('91919191-9191-4191-8191-919191919191', 'active', now(), null, 'إساءة متكررة');

insert into public.profiles
  (id, username, full_name, display_name, city, location, birth_date,
   show_city, show_job, show_birth_date, job)
values
  ('91919191-9191-4191-8191-919191919191', 'suspended_profile', 'اسم المعطّل',
   'المعطّل', 'القاهرة', 'مصر', '1990-01-01', true, true, false, 'مهنة المعطّل'),
  ('92929292-9292-4292-8292-929292929292', 'viewer_profile', 'اسم الزائر',
   'الزائر', 'القاهرة', 'مصر', '1991-01-01', true, true, false, 'مهنة الزائر'),
  ('93939393-9393-4393-8393-939393939393', 'active_profile', 'اسم النشط',
   'النشط', 'القاهرة', 'مصر', '1992-01-01', true, true, false, 'مهنة النشط'),
  ('94949494-9494-4494-8494-949494949494', 'partner_profile', 'اسم الشريك',
   'الشريك', 'القاهرة', 'مصر', '1993-01-01', true, true, false, 'مهنة الشريك');

-- ---------------------------------------------------------------------
-- 1) العقد والحارس والدالة
-- ---------------------------------------------------------------------
do $$
declare
  v_oid oid := to_regprocedure('public.aani_account_profile_visible(uuid)');
  v_proc record;
  v_policy record;
  v_columns text;
  v_body text;
  v_expected constant text :=
    'avatar_url, bio, birth_date, city, cover_position_x, cover_position_y, cover_url, '
    || 'created_at, display_name, full_name, gender, id, is_deactivated, is_private, '
    || 'job, location, show_birth_date, show_city, show_job, updated_at, username, website';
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
  if position('aani_account_profile_visible' in lower(v_body)) = 0 then
    raise exception 'ASSERT: the public profile must check the target visibility';
  end if;
  if position('reason' in lower(v_body)) > 0 or position('end_at' in lower(v_body)) > 0 then
    raise exception 'ASSERT: the public profile must not expose the suspension reason or duration';
  end if;

  if has_table_privilege('anon', 'public.profiles', 'SELECT') then
    raise exception 'ASSERT: anon must not read public.profiles';
  end if;
  if has_any_column_privilege('anon', 'public.profiles', 'SELECT') then
    raise exception 'ASSERT: anon must not read columns of public.profiles';
  end if;
  if not has_table_privilege('authenticated', 'public.profiles', 'SELECT') then
    raise exception 'ASSERT: authenticated lost SELECT on public.profiles';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 2) زائر نشط: لا ملف معطّل — رابط مباشر، بحث، ودالة الملف
-- ---------------------------------------------------------------------
begin;
select set_config('aani.test_uid', '92929292-9292-4292-8292-929292929292', true);
select set_config('aani.test_suspended', 'false', true);
set local role authenticated;
do $$
declare
  v_usernames text[];
  v_public integer;
  v_active integer;
begin
  -- الرابط المباشر (بالمعرّف): لا صف.
  if exists (
    select 1 from public.profiles
    where id = '91919191-9191-4191-8191-919191919191'
  ) then
    raise exception 'ASSERT: a suspended profile is readable by its direct id';
  end if;

  -- البحث: لا اسم للمعطّل، وأسماء النشطين كما هي.
  if exists (select 1 from public.profiles where username ilike '%suspended%') then
    raise exception 'ASSERT: searching found the suspended profile';
  end if;
  if not exists (select 1 from public.profiles where username = 'active_profile') then
    raise exception 'ASSERT: searching lost the active profile';
  end if;

  -- القائمة الكاملة: صاحب الجلسة + الحسابان النشطان فقط.
  select array_agg(profile.username order by profile.username)
    into v_usernames
  from public.profiles as profile;
  if v_usernames is distinct from array['active_profile', 'partner_profile', 'viewer_profile']::text[] then
    raise exception 'ASSERT: the viewer must see exactly the active profiles, got %', coalesce(v_usernames::text, 'nothing');
  end if;

  -- دالة الملف: لا صف للمعطّل، وصف للنشط بنفس شروط الإظهار.
  select count(*) into v_public
  from public.aani_public_profile('91919191-9191-4191-8191-919191919191');
  if v_public <> 0 then
    raise exception 'ASSERT: aani_public_profile returned the suspended profile';
  end if;

  select count(*) into v_active
  from public.aani_public_profile('93939393-9393-4393-8393-939393939393');
  if v_active <> 1 then
    raise exception 'ASSERT: aani_public_profile lost the active profile';
  end if;

  if not exists (
    select 1 from public.aani_public_profile('93939393-9393-4393-8393-939393939393') as profile
    where profile.username = 'active_profile' and profile.birth_date is null
  ) then
    raise exception 'ASSERT: the active profile fields changed (username or hidden birth_date)';
  end if;
end
$$;
reset role;
commit;

-- ---------------------------------------------------------------------
-- 3) شريك محادثة قائمة: يبقى يرى الهوية (المحادثات السابقة)
-- ---------------------------------------------------------------------
begin;
select set_config('aani.test_uid', '94949494-9494-4494-8494-949494949494', true);
select set_config('aani.test_suspended', 'false', true);
set local role authenticated;
do $$
begin
  if not exists (
    select 1 from public.profiles
    where id = '91919191-9191-4191-8191-919191919191'
  ) then
    raise exception 'ASSERT: a conversation partner lost the suspended profile identity';
  end if;

  if (select count(*) from public.aani_public_profile('91919191-9191-4191-8191-919191919191')) <> 1 then
    raise exception 'ASSERT: a conversation partner lost the public profile of a suspended account';
  end if;
end
$$;
reset role;
commit;

-- ---------------------------------------------------------------------
-- 4) صاحب الحساب المعطّل: يقرأ ملفه (شاشة التعطيل) ولا يقرأ غيره
-- ---------------------------------------------------------------------
begin;
select set_config('aani.test_uid', '91919191-9191-4191-8191-919191919191', true);
select set_config('aani.test_suspended', 'true', true);
set local role authenticated;
do $$
begin
  if not exists (
    select 1 from public.profiles
    where id = '91919191-9191-4191-8191-919191919191'
  ) then
    raise exception 'ASSERT: the suspended account cannot read its own profile';
  end if;

  -- حساب نشط في هذا المخطط المصغّر يبقى مقروءاً: حجب القارئ المعطّل عن
  -- كل محتوى المجتمع هو 20271206000000، وليس هذا الترحيل.
  if not exists (
    select 1 from public.profiles
    where id = '93939393-9393-4393-8393-939393939393'
  ) then
    raise exception 'ASSERT: this stage must not hide an active profile from a suspended reader';
  end if;
end
$$;
reset role;
commit;

-- ---------------------------------------------------------------------
-- 5) إعادة التفعيل تعيد الملف للزائر، وعودة التعطيل تحجبه
-- ---------------------------------------------------------------------
update public.aani_admin_suspensions
   set state = 'reinstated', end_at = null
 where user_id = '91919191-9191-4191-8191-919191919191';

begin;
select set_config('aani.test_uid', '92929292-9292-4292-8292-929292929292', true);
select set_config('aani.test_suspended', 'false', true);
set local role authenticated;
do $$
begin
  if not exists (
    select 1 from public.profiles
    where id = '91919191-9191-4191-8191-919191919191'
  ) then
    raise exception 'ASSERT: reinstatement must restore the profile to others';
  end if;
  if (select count(*) from public.aani_public_profile('91919191-9191-4191-8191-919191919191')) <> 1 then
    raise exception 'ASSERT: reinstatement must restore the public profile';
  end if;
end
$$;
reset role;
commit;

update public.aani_admin_suspensions
   set state = 'active', start_at = now(), end_at = null
 where user_id = '91919191-9191-4191-8191-919191919191';

begin;
select set_config('aani.test_uid', '92929292-9292-4292-8292-929292929292', true);
select set_config('aani.test_suspended', 'false', true);
set local role authenticated;
do $$
begin
  if exists (
    select 1 from public.profiles
    where id = '91919191-9191-4191-8191-919191919191'
  ) then
    raise exception 'ASSERT: a new suspension must hide the profile again';
  end if;
  if (select count(*) from public.aani_public_profile('91919191-9191-4191-8191-919191919191')) <> 0 then
    raise exception 'ASSERT: a new suspension must hide the public profile again';
  end if;
end
$$;
reset role;
commit;

\echo 'suspended profile visibility: all assertions passed'
