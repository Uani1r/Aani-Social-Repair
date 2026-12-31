-- =====================================================================
-- الرقم التأسيسي خاص افتراضياً (20280209000000)
-- =====================================================================
-- إخفاء الرقم التأسيسي للحسابات القديمة والجديدة حتى يفعّل صاحبه خيار
-- show_founder_number. لا يُغيّر founder_number ولا نظام تخصيص الأرقام.
-- =====================================================================

alter table public.profiles
  alter column show_founder_number set default false;

update public.profiles
set show_founder_number = false
where show_founder_number is distinct from false;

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
  -- الحفاظ على حجب الحظر: المحظور لا يُرى إلا لنفسه.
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
      when profile.id = auth.uid() or coalesce(profile.show_job, false)
        then profile.job
      else null
    end as job,
    case
      when profile.id = auth.uid() or coalesce(profile.show_website, true)
        then profile.website
      else null
    end as website,
    case
      when profile.id = auth.uid() or coalesce(profile.show_phone, false)
        then profile.phone_number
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
      when profile.id = auth.uid() or coalesce(profile.show_city, true)
        then profile.city
      else null
    end as city,
    case
      when profile.id = auth.uid() or coalesce(profile.show_city, true)
        then profile.location
      else null
    end as location,
    case
      when profile.id = auth.uid() or coalesce(profile.show_birth_date, false)
        then profile.birth_date
      else null
    end as birth_date,
    case
      when profile.id = auth.uid() or coalesce(profile.show_founder_number, false)
        then profile.founder_number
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
