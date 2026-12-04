-- =====================================================================
-- دوال RPC آمنة للأشخاص القريبين بناءً على الموقع الفعلي (الإحداثيات)
-- =====================================================================
-- الغرض: جعل الموقع الفعلي أساس اكتشاف الأشخاص، مع بقاء كل ضمانات الخصوصية:
--   - لا تُرجع إحداثيات أي شخص (فقط الهوية والاسم والصورة والمستوى الإداري).
--   - تُستبعد الحسابات المعطلة وحسابات من أوقفوا الظهور.
--   - يُستبعد المستخدم نفسه من النتائج.
--   - لا تُكشف النتيجة إلا للمستخدم المصادق (authenticated).
--   - كل طلب يُتحقق من هوية وصلاحيات مستدعييه على الخادم (SECURITY DEFINER).
--
-- الدوال:
--   aani_resolve_admin_division(lat, lon) → محافظة/قضاء/ناحية مقرّبين من الإحداثيات
--   aani_upsert_nearby_location(...) → يُحدّث في ترحيل موقع التخزين المستقل
--   aani_nearby_people_by_location(...) → الأشخاص القريبين مع تصفية إدارية
--
-- آمنة لإعادة التشغيل (create or replace / add column if not exists).
-- لا تُغيّر دالة aani_nearby_people القائمة المبنية على profiles.city
-- (تُحفظ للتوافق ولمنع PR مكرّر).
-- =====================================================================

begin;

-- 1) أعمدة التقسيم الإداري على جدول المواقع (إن لم تكن موجودة بعد).
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='user_nearby_locations' and column_name='governorate_id'
  ) then
    alter table public.user_nearby_locations
      add column governorate_id uuid references public.iq_governorates (id);
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='user_nearby_locations' and column_name='district_id'
  ) then
    alter table public.user_nearby_locations
      add column district_id uuid references public.iq_districts (id);
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='user_nearby_locations' and column_name='sub_district_id'
  ) then
    alter table public.user_nearby_locations
      add column sub_district_id uuid references public.iq_sub_districts (id);
  end if;
end
$$;

-- 2) تحديد المحافظة/القضاء/الناحية من الإحداثيات (تقريباً عند غياب الحدود polygon).
--    يستخدم أقرب نقطة مرجعية معروفة ضمن تردّد 50 كم. إذا لم يوجد مرجع موثوق
--    تُرجع حقول فارغة ويُ laissَ التحديد اليدوي للخيار.
create or replace function public.aani_resolve_admin_division(
  p_latitude double precision,
  p_longitude double precision
)
returns table (
  governorate_id uuid,
  governorate_name_ar text,
  district_id uuid,
  district_name_ar text,
  sub_district_id uuid,
  sub_district_name_ar text,
  distance_meters double precision
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
begin
  -- مستخدم غير مصادق: لا نتيجة.
  if v_actor is null then
    return;
  end if;

  -- حارس التعطيل.
  perform public.aani_assert_not_suspended();

  -- cerc nearer reference within 50 km; most specific available wins.
  return query
  with refs as (
    select
      g.id as governorate_id, g.name_ar as governorate_name_ar,
      d.id as district_id, d.name_ar as district_name_ar,
      s.id as sub_district_id, s.name_ar as sub_district_name_ar,
      (
        6371000 *
        acos(
          least(1, greatest(-1,
            cos(radians(p_latitude)) * cos(radians(coalesce(s.latitude, d.latitude, g.latitude))) *
            cos(radians(p_longitude) - radians(coalesce(s.longitude, d.longitude, g.longitude))) +
            sin(radians(p_latitude)) * sin(radians(coalesce(s.latitude, d.latitude, g.latitude)))
          ))
        )
      ) as distance_meters,
      row_number() over (
        order by
          (s.latitude is not null) desc,
          (d.latitude is not null) desc,
          (
            6371000 *
            acos(
              least(1, greatest(-1,
                cos(radians(p_latitude)) * cos(radians(coalesce(s.latitude, d.latitude, g.latitude))) *
                cos(radians(p_longitude) - radians(coalesce(s.longitude, d.longitude, g.longitude))) +
                sin(radians(p_latitude)) * sin(radians(coalesce(s.latitude, d.latitude, g.latitude)))
              ))
            )
          )
      ) as rn
    from public.iq_governorates as g
    left join public.iq_districts as d on d.governorate_id = g.id
    left join public.iq_sub_districts as s on s.district_id = d.id
    where coalesce(s.latitude, d.latitude, g.latitude) is not null
      and coalesce(s.longitude, d.longitude, g.longitude) is not null
  )
  select governorate_id, governorate_name_ar, district_id, district_name_ar,
         sub_district_id, sub_district_name_ar, distance_meters
  from refs
  where rn = 1
    and distance_meters <= 50000;  -- 50 كم ردّاً لنتائج موثوقة فقط
end;
$$;

revoke all on function public.aani_resolve_admin_division(double precision, double precision) from public, anon;
grant execute on function public.aani_resolve_admin_division(double precision, double precision) to authenticated;

-- 3) تحديث دالة كتابة الموقع لتقبل أعمدة التقسيم الإداري (nullable).
create or replace function public.aani_upsert_nearby_location(
  p_latitude double precision,
  p_longitude double precision,
  p_accuracy double precision default null,
  p_governorate_id uuid default null,
  p_district_id uuid default null,
  p_sub_district_id uuid default null
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  -- حارس التعطيل: الحساب المعطّل لا يُحدّث موقعه.
  perform public.aani_assert_not_suspended();

  insert into public.user_nearby_locations (
    user_id, latitude, longitude, accuracy, captured_at, updated_at,
    governorate_id, district_id, sub_district_id
  ) values (
    auth.uid(), p_latitude, p_longitude, p_accuracy, now(), now(),
    p_governorate_id, p_district_id, p_sub_district_id
  )
  on conflict (user_id) do update set
    latitude = excluded.latitude,
    longitude = excluded.longitude,
    accuracy = excluded.accuracy,
    captured_at = now(),
    updated_at = now(),
    governorate_id = coalesce(excluded.governorate_id, user_nearby_locations.governorate_id),
    district_id = coalesce(excluded.district_id, user_nearby_locations.district_id),
    sub_district_id = coalesce(excluded.sub_district_id, user_nearby_locations.sub_district_id);
end;
$$;

revoke all on function public.aani_upsert_nearby_location(double precision, double precision, double precision, uuid, uuid, uuid) from public, anon;
grant execute on function public.aani_upsert_nearby_location(double precision, double precision, double precision, uuid, uuid, uuid) to authenticated;

-- 4) الأشخاص القريبين بناءً على الموقع الفعلي مع تصفية إدارية ومسافة.
create or replace function public.aani_nearby_people_by_location(
  p_latitude double precision default null,
  p_longitude double precision default null,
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
  sub_district_name_ar text,
  distance_meters double precision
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
  -- مستخدم غير مصادق أو موقوف: لا نتيجة.
  if v_actor is null then
    return;
  end if;

  perform public.aani_assert_not_suspended();

  -- الإحداثيات: المحدّدة صراحةً، وإلا موقع المستخدم المحفوظ، وإلا لا نتيجة.
  if p_latitude is not null and p_longitude is not null then
    v_lat := p_latitude;
    v_lon := p_longitude;
  else
    select latitude, longitude into v_lat, v_lon
    from public.user_nearby_locations
    where user_id = v_actor;
  end if;

  if v_lat is null or v_lon is null then
    return;
  end if;

  return query
  with actor_loc as (
    select v_lat as latitude, v_lon as longitude
  ),
  candidates as (
    select
      p.id, p.username, p.full_name, p.display_name, p.avatar_url,
      loc.latitude, loc.longitude,
      (
        6371000 *
        acos(
          least(1, greatest(-1,
            cos(radians(actor_loc.latitude)) * cos(radians(loc.latitude)) *
            cos(radians(actor_loc.longitude) - radians(loc.longitude)) +
            sin(radians(actor_loc.latitude)) * sin(radians(loc.latitude))
          ))
        )
      ) as distance_meters,
      loc.governorate_id, loc.district_id, loc.sub_district_id,
      g.name_ar as governorate_name_ar,
      d.name_ar as district_name_ar,
      s.name_ar as sub_district_name_ar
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
    select *
    from candidates
    where (p_governorate_id is null or governorate_id = p_governorate_id)
      and (p_district_id is null or district_id = p_district_id)
      and (p_sub_district_id is null or sub_district_id = p_sub_district_id)
  )
  select
    id, username, full_name, display_name, avatar_url,
    governorate_name_ar, district_name_ar, sub_district_name_ar, distance_meters
  from filtered
  order by distance_meters asc
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;

revoke all on function public.aani_nearby_people_by_location(
  double precision, double precision, uuid, uuid, uuid, integer
) from public, anon;
grant execute on function public.aani_nearby_people_by_location(
  double precision, double precision, uuid, uuid, uuid, integer
) to authenticated;

notify pgrst, 'reload schema';

commit;

-- =====================================================================
-- ملاحظات:
--   - الدالة لا تعرّض latitude/longitude لأي مستخدم آخر.
--   - RLS على user_nearby_locations يضمن ألا يقرأ مستخدم موقع غيره مباشرة.
--   - إذا lacked site admin columns (site-null) يُستبعد الشخص من تصفية مستوى إداري
--     específico؛ لا تُخترع نتائج.
-- =====================================================================
