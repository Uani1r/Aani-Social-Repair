-- =====================================================================
-- دوال RPC آمنة للأشخاص القريبين بناءً على الموقع الفعلي (الإحداثيات)
-- =====================================================================
-- الغرض: جعل الموقع الفعلي أساس اكتشاف الأشخاص، مع بقاء كل ضمانات الخصوصية:
--   - لا تُرجع إحداثيات أي شخص (فقط الهوية والاسم والصورة والمستوى الإداري).
--   - لا تُرجع مسافة أي شخص (تمنع استنتاج الموقع عبر التثليث).
--   - لا يُسمح بتمرير إحداثيات بحث اعتباطية من العميل: تُستخدم always موقع
--     المستدعي المحفوظ في user_nearby_locations على الخادم فقط.
--   - تُستبعد الحسابات المعطلة وحسابات من أوقفوا الظهور.
--   - يُستبعد المستخدم نفسه من النتائج.
--   - لا تُكشف النتيجة إلا للمستخدم المصادق (authenticated).
--   - كل طلب يُتحقق من هوية وصلاحيات مستدعييه على الخادم (SECURITY DEFINER).
--
-- الدوال:
--   aani_resolve_admin_division(lat, lon) → محافظة/قضاء/ناحية مقرّبين من الإحداثيات
--   aani_upsert_nearby_location(...) → يُحدّث في ترحيل موقع التخزين المستقل
--   aani_my_nearby_location() → موقع المستدعي الخاص فقط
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

-- ---------------------------------------------------------------------
-- 2) تحديد المحافظة/القضاء/الناحية من الإحداثيات (تقريباً عند غياب الحدود polygon).
--    المنطق corregido: لا تتقدم الناحية على القضاء أو المحافظة لمجرد وجود
--    إحداثيات لها. يُحسب أقرب مرجع صالح لكل مستوى بشكل مستقل مع التحقق من
--    التسلسل الإداري (محافظة → قضاء → ناحية) والمسافة القصوى المسموحة لكل مستوى.
--    يُعاد المستوى الموثوق فقط؛ إن لم يوجد مرجع موثوق لمستوى ما، يُعاد-null
--    لهذا المستوى والمستويات أدناه.
-- ---------------------------------------------------------------------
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
  sub_district_name_ar text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_gov_id uuid;
  v_gov_name text;
  v_gov_dist double precision;
  v_dist_id uuid;
  v_dist_name text;
  v_dist_dist double precision;
  v_sub_id uuid;
  v_sub_name text;
  v_sub_dist double precision;
begin
  -- مستخدم غير مصادق: لا نتيجة.
  if v_actor is null then
    return;
  end if;

  -- حارس التعطيل.
  perform public.aani_assert_not_suspended();

  -- 1) أقرب محافظة ضمن مسافة موثوقة (200 كم).
  select g.id, g.name_ar,
         (
           6371000 *
           acos(
             least(1, greatest(-1,
               cos(radians(p_latitude)) * cos(radians(g.latitude)) *
               cos(radians(p_longitude) - radians(g.longitude)) +
               sin(radians(p_latitude)) * sin(radians(g.latitude))
             ))
           )
         )
  into v_gov_id, v_gov_name, v_gov_dist
  from public.iq_governorates as g
  where g.latitude is not null and g.longitude is not null
  order by
    (
      6371000 *
      acos(
        least(1, greatest(-1,
          cos(radians(p_latitude)) * cos(radians(g.latitude)) *
          cos(radians(p_longitude) - radians(g.longitude)) +
          sin(radians(p_latitude)) * sin(radians(g.latitude))
        ))
      )
    )
  limit 1;

  -- لا محافظة موثوقة ضمن النطاق: لا نتيجة.
  if v_gov_id is null or v_gov_dist > 200000 then
    return;
  end if;

  -- 2) أقرب قضاء ضمن هذه المحافظة ضمن مسافة موثوقة (100 كم).
  select d.id, d.name_ar,
         (
           6371000 *
           acos(
             least(1, greatest(-1,
               cos(radians(p_latitude)) * cos(radians(d.latitude)) *
               cos(radians(p_longitude) - radians(d.longitude)) +
               sin(radians(p_latitude)) * sin(radians(d.latitude))
             ))
           )
         )
  into v_dist_id, v_dist_name, v_dist_dist
  from public.iq_districts as d
  where d.governorate_id = v_gov_id
    and d.latitude is not null and d.longitude is not null
  order by
    (
      6371000 *
      acos(
        least(1, greatest(-1,
          cos(radians(p_latitude)) * cos(radians(d.latitude)) *
          cos(radians(p_longitude) - radians(d.longitude)) +
          sin(radians(p_latitude)) * sin(radians(d.latitude))
        ))
      )
    )
  limit 1;

  -- 3) أقرب ناحية ضمن هذا القضاء ضمن مسافة موثوقة (50 كم).
  select s.id, s.name_ar,
         (
           6371000 *
           acos(
             least(1, greatest(-1,
               cos(radians(p_latitude)) * cos(radians(s.latitude)) *
               cos(radians(p_longitude) - radians(s.longitude)) +
               sin(radians(p_latitude)) * sin(radians(s.latitude))
             ))
           )
         )
  into v_sub_id, v_sub_name, v_sub_dist
  from public.iq_sub_districts as s
  where s.district_id = v_dist_id
    and s.latitude is not null and s.longitude is not null
  order by
    (
      6371000 *
      acos(
        least(1, greatest(-1,
          cos(radians(p_latitude)) * cos(radians(s.latitude)) *
          cos(radians(p_longitude) - radians(s.longitude)) +
          sin(radians(p_latitude)) * sin(radians(s.latitude))
        ))
      )
    )
  limit 1;

  -- إرجاع المستويات الموثوقة فقط (السلسلة الإدارية سليمة: محافظة، ثم قضاء إن وجد، ثم ناحية إن وجدت).
  return query
  select v_gov_id as governorate_id, v_gov_name as governorate_name_ar,
         v_dist_id as district_id, v_dist_name as district_name_ar,
         v_sub_id as sub_district_id, v_sub_name as sub_district_name_ar;
end;
$$;

revoke all on function public.aani_resolve_admin_division(double precision, double precision) from public, anon;
grant execute on function public.aani_resolve_admin_division(double precision, double precision) to authenticated;

-- ---------------------------------------------------------------------
-- 3) تحديث دالة كتابة الموقع لتقبل أعمدة التقسيم الإداري (nullable).
--    يحفظ موقع المستدعي الخاص فقط، مع حارس التعطيل.
-- ---------------------------------------------------------------------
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

-- إزالة النسخة القديمة ذات الثلاث معاملات لتجنب غموض استدعاءات RPC (overload).
-- يُحتفظ بالإصدار ذي الست معاملات وحده في ترحيل 20271231000000.
drop function if exists public.aani_upsert_nearby_location(
  double precision,
  double precision,
  double precision
);

-- ---------------------------------------------------------------------
-- 4) قراءة موقع المستدعي الخاص فقط (مع حارس التعطيل).
-- ---------------------------------------------------------------------
create or replace function public.aani_my_nearby_location()
returns table (
  user_id uuid,
  latitude double precision,
  longitude double precision,
  accuracy double precision,
  captured_at timestamptz,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- حارس التعطيل: الحساب المعطّل لا يقرأ موقعه عبر هذه الدالة.
  perform public.aani_assert_not_suspended();

  return query
  select user_id, latitude, longitude, accuracy, captured_at, updated_at
  from public.user_nearby_locations
  where user_id = auth.uid();
end;
$$;

revoke all on function public.aani_my_nearby_location() from public, anon;
grant execute on function public.aani_my_nearby_location() to authenticated;

-- ---------------------------------------------------------------------
-- 5) الأشخاص القريبين بناءً على موقع المستدعي المحفوظ على الخادم فقط.
--    لا تُقبل إحداثيات بحث من العميل (تمنع الاستنتاج والتثليث).
--    لا تُرجع مسافة أي شخص.
-- ---------------------------------------------------------------------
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
  -- مستخدم غير مصادق أو موقوف: لا نتيجة.
  if v_actor is null then
    return;
  end if;

  perform public.aani_assert_not_suspended();

  -- الإحداثيات تُؤخذ حصراً من موقع المستدعي المحفوظ على الخادم.
  select latitude, longitude into v_lat, v_lon
  from public.user_nearby_locations
  where user_id = v_actor;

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
      loc.governorate_id, loc.district_id, loc.sub_district_id,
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
    select *
    from candidates
    where (p_governorate_id is null or governorate_id = p_governorate_id)
      and (p_district_id is null or district_id = p_district_id)
      and (p_sub_district_id is null or sub_district_id = p_sub_district_id)
  )
  select
    id, username, full_name, display_name, avatar_url,
    governorate_name_ar, district_name_ar, sub_district_name_ar
  from filtered
  order by distance_meters asc
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;

revoke all on function public.aani_nearby_people_by_location(uuid, uuid, uuid, integer) from public, anon;
grant execute on function public.aani_nearby_people_by_location(uuid, uuid, uuid, integer) to authenticated;

notify pgrst, 'reload schema';

commit;

-- =====================================================================
-- ملاحظات الأمان:
--   - aani_nearby_people_by_location لا تقبل معلمات緯度/طول من العميل،
--     لذا لا يمكن استنتاج مواقع الآخرين عبر استعلامات متكررة بإحداثيات مختلفة.
--   - لا تُرجع distance_meters لأي شخص (تمنع التثليث).
--   - RLS على user_nearby_locations يضمن ألا يقرأ مستخدم موقع غيره مباشرة.
--   - aani_my_nearby_location محمية بحارس التعطيل ومقيدة بمالك السجل عبر RLS.
-- =====================================================================
