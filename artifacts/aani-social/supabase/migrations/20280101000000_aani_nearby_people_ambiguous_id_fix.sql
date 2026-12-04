-- =====================================================================
-- 20280101000000 — إصلاح SQLSTATE 42702 في aani_nearby_people_by_location
-- =====================================================================
-- السبب الجذري المؤكد (سجل Supabase الإنتاجي 2026-12-04، HTTP 400):
--   column reference "id" is ambiguous
--   PL/pgSQL function public.aani_nearby_people_by_location(...) line 23 at RETURN QUERY
-- كان الاستعلام النهائي في 20271231000000 يكتب أسماء أعمدة غير مؤهلة
-- (id, username, full_name, display_name, avatar_url, ...) بينما RETURNS TABLE
-- ينشئ متغيرات إخراج بالأسماء نفسها، فصارت الإشارة غامضة.
--
-- الإصلاح: CREATE OR REPLACE بالتصريح والتوقيع ونوع المخرجات نفسها، وإعادة
-- كتابة الاستعلامات الداخلية بأسماء مؤهلة بالكامل (filtered.*)، بلا SELECT *.
-- لا تغيير في ترتيب distance_meters ولا في حد النتائج ولا في أي شرط خصوصية
-- (استبعاد المستخدم نفسه، is_nearby_visible، الحسابات المعطلة، بلا إحداثيات
-- أو مسافة)، ولا في SECURITY DEFINER وSET search_path = '' والصلاحيات.
-- لم تُعدّل أي Migration سبق تطبيقها: هذا ترحيل جديد مستقل.
-- =====================================================================

begin;

do $$
begin
  if to_regprocedure('public.aani_nearby_people_by_location(uuid, uuid, uuid, integer)') is null then
    raise exception 'apply 20271231000000 (nearby RPC location) before 20280101000000';
  end if;
  if to_regprocedure('public.aani_assert_not_suspended()') is null then
    raise exception 'apply the suspension guard prerequisite before 20280101000000';
  end if;
  if to_regclass('public.user_nearby_locations') is null
     or to_regclass('public.profiles') is null
     or to_regclass('public.iq_governorates') is null
     or to_regclass('public.iq_districts') is null
     or to_regclass('public.iq_sub_districts') is null then
    raise exception 'apply 20271229000000 and the admin divisions before 20280101000000';
  end if;
  if to_regproc('auth.uid') is null then
    raise exception 'auth.uid() is missing: this migration runs inside Supabase, not a bare PostgreSQL';
  end if;
end
$$;

create or replace function public.aani_nearby_people_by_location(
  p_governorate_id uuid default null,
  p_district_id uuid default null,
  p_sub_district_id uuid default null,
  p_limit integer default 50
)
returns table (
  id uuid,
  username text,
  full_name text,
  display_name text,
  avatar_url text,
  governorate_name_ar text,
  district_name_ar text,
  sub_district_name_ar text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_lat double precision;
  v_lon double precision;
begin
  -- مستخدم غير مصادق: لا نتيجة.
  if v_actor is null then
    return;
  end if;

  perform public.aani_assert_not_suspended();

  -- الإحداثيات تُؤخذ حصراً من موقع المستدعي المحفوظ على الخادم.
  select loc.latitude, loc.longitude
    into v_lat, v_lon
  from public.user_nearby_locations as loc
  where loc.user_id = v_actor;

  if v_lat is null or v_lon is null then
    return;
  end if;

  return query
  with actor_loc as (
    select v_lat as latitude, v_lon as longitude
  ),
  candidates as (
    select
      p.id as id,
      p.username as username,
      p.full_name as full_name,
      p.display_name as display_name,
      p.avatar_url as avatar_url,
      loc.governorate_id as governorate_id,
      loc.district_id as district_id,
      loc.sub_district_id as sub_district_id,
      g.name_ar as governorate_name_ar,
      d.name_ar as district_name_ar,
      s.name_ar as sub_district_name_ar,
      (
        6371000 *
        acos(
          least(1, greatest(-1,
            cos(radians(actor_loc.latitude)) * cos(radians(loc.latitude)) *
            cos(radians(actor_loc.longitude) - radians(loc.longitude)) +
            sin(radians(actor_loc.latitude)) * sin(radians(loc.latitude))
          ))
        )
      ) as distance_meters  -- تُستخدم للترتيب فقط، لا تُرجَع في المخرجات
    from public.user_nearby_locations as loc
    join public.profiles as p on p.id = loc.user_id
    left join public.iq_governorates as g on g.id = loc.governorate_id
    left join public.iq_districts as d on d.id = loc.district_id
    left join public.iq_sub_districts as s on s.id = loc.sub_district_id
    cross join actor_loc
    where p.id <> v_actor
      and coalesce(p.is_nearby_visible, true)
      and not coalesce(p.is_deactivated, false)
      and loc.latitude is not null
      and loc.longitude is not null
  ),
  filtered as (
    select
      candidates.id as id,
      candidates.username as username,
      candidates.full_name as full_name,
      candidates.display_name as display_name,
      candidates.avatar_url as avatar_url,
      candidates.governorate_name_ar as governorate_name_ar,
      candidates.district_name_ar as district_name_ar,
      candidates.sub_district_name_ar as sub_district_name_ar,
      candidates.distance_meters as distance_meters
    from candidates
    where (p_governorate_id is null or candidates.governorate_id = p_governorate_id)
      and (p_district_id is null or candidates.district_id = p_district_id)
      and (p_sub_district_id is null or candidates.sub_district_id = p_sub_district_id)
  )
  select
    filtered.id as id,
    filtered.username as username,
    filtered.full_name as full_name,
    filtered.display_name as display_name,
    filtered.avatar_url as avatar_url,
    filtered.governorate_name_ar as governorate_name_ar,
    filtered.district_name_ar as district_name_ar,
    filtered.sub_district_name_ar as sub_district_name_ar
  from filtered
  order by filtered.distance_meters asc
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;

revoke all on function public.aani_nearby_people_by_location(uuid, uuid, uuid, integer) from public, anon;
grant execute on function public.aani_nearby_people_by_location(uuid, uuid, uuid, integer) to authenticated;

do $$
begin
  if has_function_privilege('anon', 'public.aani_nearby_people_by_location(uuid, uuid, uuid, integer)', 'EXECUTE') then
    raise exception 'ASSERT: anon must not execute nearby people by location';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_nearby_people_by_location(uuid, uuid, uuid, integer)', 'EXECUTE') then
    raise exception 'ASSERT: authenticated must execute nearby people by location';
  end if;
end
$$;

notify pgrst, 'reload schema';

commit;
