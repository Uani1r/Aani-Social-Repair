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
-- 4) حماية الأعمدة: revoke select phone/website/founder_number، revoke update founder_number
-- ---------------------------------------------------------------------
do $$
declare
  v_column text;
begin
  foreach v_column in array array['phone_number','website','founder_number'] loop
    begin
      execute format('revoke select (%I) on table public.profiles from anon', v_column);
    exception when others then null;
    end;
    begin
      execute format('revoke select (%I) on table public.profiles from authenticated', v_column);
    exception when others then null;
    end;
    begin
      execute format('revoke select (%I) on table public.profiles from public', v_column);
    exception when others then null;
    end;
  end loop;

  -- founder_number غير قابل للتعديل من المستخدم.
  begin
    execute 'revoke update (founder_number) on table public.profiles from anon, authenticated, public';
  exception when others then null;
  end;
end
$$;

-- ---------------------------------------------------------------------
-- 4ب) منح صريح: UPDATE على phone_number + flags، SELECT على flags
-- ---------------------------------------------------------------------
grant update (phone_number, show_phone, show_website, show_founder_number)
  on table public.profiles to authenticated;

grant select (show_phone, show_website, show_founder_number)
  on table public.profiles to authenticated;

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
    )
    and public.aani_account_profile_visible(profile.id);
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
  v_result jsonb;
begin
  if auth.uid() is null then
    raise exception 'AANI_ADMIN_AUTH_REQUIRED' using errcode = '42501';
  end if;
  if not public.aani_admin_has_permission('admin.system.diagnostics') then
    raise exception 'AANI_ADMIN_FORBIDDEN' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'ok', true,
    'enabled', coalesce((select s.founder_numbers_enabled from public.aani_founder_number_settings s where s.id = 1), false),
    'last_founder_number', coalesce((select s.last_founder_number from public.aani_founder_number_settings s where s.id = 1), 0),
    'updated_at', (select s.updated_at from public.aani_founder_number_settings s where s.id = 1)
  ) into v_result;

  return v_result;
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
begin
  if v_actor is null then
    raise exception 'AANI_ADMIN_AUTH_REQUIRED' using errcode = '42501';
  end if;
  if not public.aani_admin_has_permission('admin.system.diagnostics') then
    raise exception 'AANI_ADMIN_FORBIDDEN' using errcode = '42501';
  end if;

  update public.aani_founder_number_settings
  set founder_numbers_enabled = coalesce(p_enabled, false),
      updated_at = now(),
      updated_by = v_actor
  where id = 1;

  insert into public.aani_admin_audit_log (
    actor_user_id, action, target_type, target_id, reason, result, sensitive
  ) values (
    v_actor, 'founder_numbers.toggle', 'founder_number_settings', null, '', 'ok', false
  );

  return public.aani_admin_founder_numbers_state();
end;
$$;

revoke all on function public.aani_admin_founder_numbers_set_enabled(boolean)
  from public, anon, authenticated;
grant execute on function public.aani_admin_founder_numbers_set_enabled(boolean) to authenticated;
