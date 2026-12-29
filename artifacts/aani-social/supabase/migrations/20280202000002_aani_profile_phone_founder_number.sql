-- =====================================================================
-- رقم الهاتف وخصوصيته + نظام الرقم التأسيسي (Founder Number)
-- =====================================================================
-- يضيف:
--   * phone_number, show_phone, show_website في profiles
--   * founder_number, show_founder_number في profiles
--   * جدول إعدادات أحادي aani_founder_number_settings
--   * تحديث create_profile_for_new_user لتعيين founder_number ذرياً
--   * إعادة تعريف aani_public_profile لإرجاع phone/website/founder conditionally
--   * RPC إدارية aani_admin_founder_numbers_state / ..._set_enabled
--   * حماية الأعمدة: revoke select phone/website/founder_number من anon/authenticated
--     revoke update founder_number من anon/authenticated
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) أعمدة profiles
-- ---------------------------------------------------------------------
alter table public.profiles
  add column if not exists phone_number text,
  add column if not exists show_phone boolean not null default false,
  add column if not exists show_website boolean not null default true,
  add column if not exists founder_number integer not null default 0,
  add column if not exists show_founder_number boolean not null default true;

-- ---------------------------------------------------------------------
-- 2) جدول إعدادات أحادي
-- ---------------------------------------------------------------------
create table if not exists public.aani_founder_number_settings (
  id integer primary key check (id = 1),
  founder_numbers_enabled boolean not null default false,
  last_founder_number integer not null default 0,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

insert into public.aani_founder_number_settings (id)
values (1)
on conflict (id) do nothing;

-- قيود سلامة الأرقام: لا قيم سالبة، وفهرس فريد جزئي يمنع تكرار أي رقم موجب
-- حتى لو جاء من مسار خارج دالة التسجيل. الصفر يبقى مسموحاً ومتكرراً للحسابات القديمة.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.profiles'::regclass
      and conname = 'profiles_founder_number_nonnegative'
  ) then
    alter table public.profiles
      add constraint profiles_founder_number_nonnegative check (founder_number >= 0);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.aani_founder_number_settings'::regclass
      and conname = 'aani_founder_number_settings_last_nonnegative'
  ) then
    alter table public.aani_founder_number_settings
      add constraint aani_founder_number_settings_last_nonnegative check (last_founder_number >= 0);
  end if;
end
$$;

create unique index if not exists profiles_founder_number_positive_unique
  on public.profiles (founder_number)
  where founder_number > 0;

alter table public.aani_founder_number_settings enable row level security;

revoke all on table public.aani_founder_number_settings from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant select, insert, update, delete on table public.aani_founder_number_settings to service_role';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 3) تحديث create_profile_for_new_user لتعيين founder_number ذرياً
-- ---------------------------------------------------------------------
create or replace function public.create_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  requested_username text;
  requested_full_name text;
  requested_gender text;
  requested_city text;
  v_enabled boolean := false;
  v_next integer := 0;
  v_last integer := 0;
begin
  requested_username := lower(regexp_replace(
    coalesce(new.raw_user_meta_data ->> 'username', ''),
    '[^a-z0-9_.]',
    '',
    'g'
  ));
  if requested_username = '' then
    requested_username := replace(new.id::text, '-', '');
  end if;

  requested_full_name := coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'Member'
  );

  requested_gender := coalesce(new.raw_user_meta_data ->> 'gender', 'male');
  if requested_gender not in ('male', 'female') then
    requested_gender := 'male';
  end if;

  requested_city := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'city', '')), '');

  -- تخصيص ذري: قفل صف الإعدادات (FOR UPDATE) لمنع السباق.
  select founder_numbers_enabled, last_founder_number
    into v_enabled, v_last
  from public.aani_founder_number_settings
  where id = 1
  for update;

  -- غياب صف الإعدادات خطأ خادمي صريح، لا حالة «مطفأ/صفر» افتراضية.
  if not found then
    raise exception 'AANI_FOUNDER_SETTINGS_MISSING' using errcode = 'P0002';
  end if;

  if coalesce(v_enabled, false) then
    v_next := coalesce(v_last, 0) + 1;
    update public.aani_founder_number_settings
      set last_founder_number = v_next,
          updated_at = now()
    where id = 1;
  else
    v_next := 0;
  end if;

  insert into public.profiles (id, username, full_name, gender, city, location, founder_number)
  values (
    new.id,
    left(requested_username, 32),
    left(requested_full_name, 120),
    requested_gender,
    requested_city,
    requested_city,
    v_next
  )
  on conflict (id) do update set
    gender = excluded.gender,
    city = coalesce(excluded.city, public.profiles.city),
    location = coalesce(excluded.location, public.profiles.location);

  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- 4) حماية الأعمدة: سحب صارم بلا ابتلاع أخطاء
-- ---------------------------------------------------------------------
-- صلاحيات PostgreSQL تراكمية: سحب صلاحية عمود لا يلغي منحاً على مستوى الجدول.
-- منح الجدول لـSELECT/UPDATE مسحوبان أصلاً في 20270206000000 و20271232000100،
-- ويُتحقق من ذلك أدناه بفشل صريح. لا يُسحب منح الجدول هنا لأنه في PostgreSQL
-- يُسقط معه منح الأعمدة المسموحة (bio وcity وغيرها) التي يجب أن تبقى.
revoke select (phone_number, website, founder_number)
  on table public.profiles from public, anon, authenticated;
revoke update (founder_number) on table public.profiles from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 4ب) منح صريح: UPDATE على phone/website + flags، SELECT على flags
-- ---------------------------------------------------------------------
-- website كان ممنوحاً أصلاً ضمن قائمة 20271201000005، ويُعاد تثبيته هنا صراحةً
-- حتى لا يتأثر بسحب UPDATE على مستوى الجدول.
grant update (phone_number, website, show_phone, show_website, show_founder_number)
  on table public.profiles to authenticated;

grant select (show_phone, show_website, show_founder_number)
  on table public.profiles to authenticated;

-- ---------------------------------------------------------------------
-- 4ج) تحقق فعلي بعد التنفيذ: يفشل الترحيل إن لم تتحقق الحماية
-- ---------------------------------------------------------------------
do $$
declare
  v_sensitive text;
  v_flag text;
  v_update_column text;
  v_table_update boolean;
begin
  -- لا قراءة مباشرة على الحقول الحساسة لأي من الدورين.
  foreach v_sensitive in array array['phone_number', 'website', 'founder_number'] loop
    if has_column_privilege('anon', 'public.profiles', v_sensitive, 'SELECT') then
      raise exception 'ASSERT: anon still has SELECT on public.profiles.%', v_sensitive;
    end if;
    if has_column_privilege('authenticated', 'public.profiles', v_sensitive, 'SELECT') then
      raise exception 'ASSERT: authenticated still has SELECT on public.profiles.%', v_sensitive;
    end if;
  end loop;

  -- لا قراءة على مستوى الجدول تتجاوز حجب الأعمدة.
  if has_table_privilege('anon', 'public.profiles', 'SELECT') then
    raise exception 'ASSERT: anon still has table-level SELECT on public.profiles';
  end if;
  if has_table_privilege('authenticated', 'public.profiles', 'SELECT') then
    raise exception 'ASSERT: authenticated still has table-level SELECT on public.profiles';
  end if;

  -- أعلام الظهور اللازمة للواجهة مقروءة لصاحب الجلسة.
  foreach v_flag in array array['show_phone', 'show_website', 'show_founder_number'] loop
    if not has_column_privilege('authenticated', 'public.profiles', v_flag, 'SELECT') then
      raise exception 'ASSERT: authenticated must read public.profiles.%', v_flag;
    end if;
  end loop;

  -- صاحب الحساب يحدّث phone/website والأعلام، ولا يحدّث founder_number.
  foreach v_update_column in array array['phone_number', 'website', 'show_phone', 'show_website', 'show_founder_number'] loop
    if not has_column_privilege('authenticated', 'public.profiles', v_update_column, 'UPDATE') then
      raise exception 'ASSERT: authenticated must update public.profiles.%', v_update_column;
    end if;
  end loop;
  if has_column_privilege('authenticated', 'public.profiles', 'founder_number', 'UPDATE') then
    raise exception 'ASSERT: authenticated must NOT update public.profiles.founder_number';
  end if;
  if has_column_privilege('anon', 'public.profiles', 'founder_number', 'UPDATE') then
    raise exception 'ASSERT: anon must NOT update public.profiles.founder_number';
  end if;

  -- لا صلاحية UPDATE على مستوى جدول profiles لأي دور عميل.
  select exists (
    select 1
    from pg_class c
    cross join lateral aclexplode(coalesce(c.relacl, '{}'::aclitem[])) a
    left join pg_roles r on r.oid = a.grantee
    where c.oid = 'public.profiles'::regclass
      and a.privilege_type = 'UPDATE'
      and coalesce(r.rolname, 'PUBLIC') in ('PUBLIC', 'anon', 'authenticated')
  ) into v_table_update;
  if v_table_update then
    raise exception 'ASSERT: public.profiles still has table-level UPDATE for a client role';
  end if;

  -- بقية أعمدة الملف المسموحة لم تتأثر.
  if not has_column_privilege('authenticated', 'public.profiles', 'bio', 'UPDATE')
     or not has_column_privilege('authenticated', 'public.profiles', 'city', 'UPDATE')
     or not has_column_privilege('authenticated', 'public.profiles', 'show_city', 'UPDATE') then
    raise exception 'ASSERT: existing allowed profile UPDATE grants must stay intact';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 5) إعادة تعريف aani_public_profile (conditional phone/website/founder)
-- ---------------------------------------------------------------------
-- تغيير بنية الإرجاع (22 -> 27 عموداً) يتطلب حذف الدالة ثم إنشاءها:
-- CREATE OR REPLACE لا يسمح بتغيير نوع الإرجاع. لا CASCADE.
drop function if exists public.aani_public_profile(uuid);

create function public.aani_public_profile(p_user_id uuid)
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
  phone_number text,
  gender text,
  is_private boolean,
  is_deactivated boolean,
  show_city boolean,
  show_job boolean,
  show_birth_date boolean,
  show_phone boolean,
  show_website boolean,
  show_founder_number boolean,
  city text,
  location text,
  birth_date date,
  founder_number integer,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- الحفاظ على بوابة التعطيل إن وُجدت في هذه القاعدة.
  if to_regprocedure('public.aani_assert_not_suspended()') is not null then
    perform public.aani_assert_not_suspended();
  end if;
  if to_regprocedure('public.aani_account_profile_visible(uuid)') is not null then
    if not public.aani_account_profile_visible(p_user_id) then
      return;
    end if;
  end if;
  -- الحفاظ على حجب الحظر المضاف في 20280202000000: المحظور لا يُرى إلا لنفسه.
  if to_regprocedure('public.aani_profile_blocked_for_viewer(uuid)') is not null then
    if p_user_id is distinct from auth.uid()
       and public.aani_profile_blocked_for_viewer(p_user_id) then
      return;
    end if;
  end if;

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
    case
      when profile.id = auth.uid() or coalesce(profile.show_job, false) then profile.job
      else null
    end as job,
    case
      when profile.id = auth.uid() or coalesce(profile.show_website, true) then profile.website
      else null
    end as website,
    case
      when profile.id = auth.uid() or coalesce(profile.show_phone, false) then profile.phone_number
      else null
    end as phone_number,
    profile.gender,
    profile.is_private,
    profile.is_deactivated,
    profile.show_city,
    profile.show_job,
    profile.show_birth_date,
    profile.show_phone,
    profile.show_website,
    profile.show_founder_number,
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
    case
      when profile.id = auth.uid() or coalesce(profile.show_founder_number, true) then
        case when profile.founder_number > 0 then profile.founder_number else null end
      else null
    end as founder_number,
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

notify pgrst, 'reload schema';

-- ---------------------------------------------------------------------
-- 6) RPC إدارية: قراءة/تغيير enabled
-- ---------------------------------------------------------------------
create or replace function public.aani_admin_founder_numbers_state()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_enabled boolean;
  v_last integer;
  v_updated_at timestamptz;
begin
  if auth.uid() is null then
    raise exception 'AANI_ADMIN_AUTH_REQUIRED' using errcode = '42501';
  end if;
  if not public.aani_admin_has_permission('admin.system.diagnostics') then
    raise exception 'AANI_ADMIN_FORBIDDEN' using errcode = '42501';
  end if;

  select s.founder_numbers_enabled, s.last_founder_number, s.updated_at
    into v_enabled, v_last, v_updated_at
  from public.aani_founder_number_settings s
  where s.id = 1;
  -- غياب صف الإعدادات الوحيد خطأ خادمي واضح، لا حالة «مطفأ/صفر» مخترعة.
  if not found then
    raise exception 'AANI_FOUNDER_SETTINGS_MISSING' using errcode = 'P0002';
  end if;

  return jsonb_build_object(
    'ok', true,
    'enabled', v_enabled,
    'last_founder_number', v_last,
    'updated_at', v_updated_at
  );
end;
$$;

revoke all on function public.aani_admin_founder_numbers_state() from public, anon, authenticated;
grant execute on function public.aani_admin_founder_numbers_state() to authenticated;

create or replace function public.aani_admin_founder_numbers_set_enabled(p_enabled boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_rows integer;
  v_state jsonb;
begin
  if v_actor is null then
    raise exception 'AANI_ADMIN_AUTH_REQUIRED' using errcode = '42501';
  end if;
  if not public.aani_admin_has_permission('admin.system.diagnostics') then
    raise exception 'AANI_ADMIN_FORBIDDEN' using errcode = '42501';
  end if;
  -- رفض القيمة الفارغة صراحةً بدل تحويلها تلقائياً إلى false.
  if p_enabled is null then
    raise exception 'AANI_FOUNDER_ENABLED_REQUIRED' using errcode = '22004';
  end if;

  update public.aani_founder_number_settings
  set founder_numbers_enabled = p_enabled,
      updated_at = now(),
      updated_by = v_actor
  where id = 1;
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then
    raise exception 'AANI_FOUNDER_SETTINGS_NOT_UPDATED' using errcode = 'P0002';
  end if;

  -- الحالة المحفوظة فعلياً بعد التحديث، والتحقق من مطابقتها للقيمة المطلوبة،
  -- قبل تسجيل أي نجاح في التدقيق.
  v_state := public.aani_admin_founder_numbers_state();
  if (v_state ->> 'enabled')::boolean is distinct from p_enabled then
    raise exception 'AANI_FOUNDER_STATE_MISMATCH' using errcode = 'P0001';
  end if;

  insert into public.aani_admin_audit_log (
    actor_user_id, action, target_type, target_id, reason, result, sensitive
  ) values (
    v_actor, 'founder_numbers.toggle', 'founder_number_settings', null, '', 'ok', false
  );

  return v_state;
end;
$$;

revoke all on function public.aani_admin_founder_numbers_set_enabled(boolean)
  from public, anon, authenticated;
grant execute on function public.aani_admin_founder_numbers_set_enabled(boolean) to authenticated;
