-- اختبار استيراد حدود OCHA/HDX (ADM1 + ADM2) إلى آني.
--
-- الترتيب: harness/iraq_admin_boundaries_import_schema.sql، ثم توليد
-- import.sql من الأدوات على ملفات fixtures، ثم تطبيقه مرتين (إعادة التطبيق
-- آمنة)، ثم هذا الملف.
--
-- يثبت: عمودَي الحدود بنوع MultiPolygon/SRID 4326، و18 محافظة و6 أقضية
-- فقط أخذت حدوداً، وأن حلبجة (محافظة وقضاءً وناحية) لم تتغير، وأن كل قضاء
-- داخل محافظته الأم، وأن ST_Contains يحدد المحافظة والقضاء الصحيحين، وأن
-- نقطة خارج الحدود لا تُنسب إلى شيء، وأن دالة التحديد تعيد المعرفات نفسها
-- عند تمرير نقاط من داخل الحدود — إن كانت دالة التحديد بالحدود موجودة.

\set ON_ERROR_STOP on
\pset pager off

-- ---------------------------------------------------------------------
-- 1) الشروط: العمودان موجودان بنوع MultiPolygon وSRID 4326
-- ---------------------------------------------------------------------
do $$
declare
  v_gov_type text;
  v_dist_type text;
begin
  select format_type(a.atttypid, a.atttypmod) into v_gov_type
  from pg_attribute a
  where a.attrelid = 'public.iq_governorates'::regclass and a.attname = 'boundary' and not a.attisdropped;
  if v_gov_type is null then
    raise exception 'ASSERT: iq_governorates.boundary is missing';
  end if;
  if v_gov_type <> 'geometry(MultiPolygon,4326)' then
    raise exception 'ASSERT: iq_governorates.boundary must be geometry(MultiPolygon,4326), got %', v_gov_type;
  end if;

  select format_type(a.atttypid, a.atttypmod) into v_dist_type
  from pg_attribute a
  where a.attrelid = 'public.iq_districts'::regclass and a.attname = 'boundary' and not a.attisdropped;
  if v_dist_type is null then
    raise exception 'ASSERT: iq_districts.boundary is missing';
  end if;
  if v_dist_type <> 'geometry(MultiPolygon,4326)' then
    raise exception 'ASSERT: iq_districts.boundary must be geometry(MultiPolygon,4326), got %', v_dist_type;
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 2) الاستيراد لم يُدخل ولم يحذف صفاً: الأعداد كما هي
-- ---------------------------------------------------------------------
do $$
declare
  v_gov integer;
  v_dist integer;
  v_sub integer;
begin
  select count(*) into v_gov from public.iq_governorates;
  select count(*) into v_dist from public.iq_districts;
  select count(*) into v_sub from public.iq_sub_districts;
  if v_gov <> 19 then raise exception 'ASSERT: 19 governorates expected after import, got %', v_gov; end if;
  if v_dist <> 9 then raise exception 'ASSERT: 9 districts expected after import, got %', v_dist; end if;
  if v_sub <> 2 then raise exception 'ASSERT: 2 sub-districts expected after import, got %', v_sub; end if;
end
$$;

-- ---------------------------------------------------------------------
-- 3) 18 محافظة و6 أقضية فقط أخذت حدوداً، وكلها صالحة
-- ---------------------------------------------------------------------
do $$
declare
  v_gov integer;
  v_dist integer;
  v_bad integer;
begin
  select count(*) into v_gov from public.iq_governorates where boundary is not null;
  select count(*) into v_dist from public.iq_districts where boundary is not null;
  if v_gov <> 18 then
    raise exception 'ASSERT: 18 governorate boundaries expected (ADM1 matched), got %', v_gov;
  end if;
  if v_dist <> 6 then
    raise exception 'ASSERT: 6 district boundaries expected (ADM2 matched), got %', v_dist;
  end if;

  select count(*) into v_bad from public.iq_governorates
  where boundary is not null
    and (st_srid(boundary) <> 4326 or geometrytype(boundary) <> 'MULTIPOLYGON'
         or st_isempty(boundary) or not st_isvalid(boundary));
  if v_bad <> 0 then
    raise exception 'ASSERT: % governorate boundaries are not a valid MultiPolygon 4326', v_bad;
  end if;

  select count(*) into v_bad from public.iq_districts
  where boundary is not null
    and (st_srid(boundary) <> 4326 or geometrytype(boundary) <> 'MULTIPOLYGON'
         or st_isempty(boundary) or not st_isvalid(boundary));
  if v_bad <> 0 then
    raise exception 'ASSERT: % district boundaries are not a valid MultiPolygon 4326', v_bad;
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 4) استثناء حلبجة: المحافظة والقضاء والناحية لم تتغير
-- ---------------------------------------------------------------------
do $$
declare
  v_gov public.iq_governorates;
  v_dist public.iq_districts;
  v_sub public.iq_sub_districts;
begin
  select * into v_gov from public.iq_governorates where id = '10000000-0000-4000-8000-000000000007';
  if v_gov.id is null then raise exception 'ASSERT: the Halabja governorate row is missing'; end if;
  if v_gov.name_ar <> 'حلبجة' or v_gov.code <> 'HA' then
    raise exception 'ASSERT: the Halabja governorate row changed (%, %)', v_gov.name_ar, v_gov.code;
  end if;
  if v_gov.boundary is not null then
    raise exception 'ASSERT: the Halabja governorate must not receive a boundary';
  end if;

  select * into v_dist from public.iq_districts where id = '20000000-0000-4000-8000-000000000005';
  if v_dist.id is null then raise exception 'ASSERT: the Halabja district row is missing'; end if;
  if v_dist.name_ar <> 'حلبجة' or v_dist.governorate_id <> v_gov.id then
    raise exception 'ASSERT: the Halabja district row or its parent changed';
  end if;
  if v_dist.boundary is not null then
    raise exception 'ASSERT: the Halabja district must not receive a boundary';
  end if;

  select * into v_sub from public.iq_sub_districts where id = '30000000-0000-4000-8000-000000000002';
  if v_sub.id is null then raise exception 'ASSERT: the Halabja sub-district row is missing'; end if;
  if v_sub.name_ar <> 'حلبجة' or v_sub.district_id <> v_dist.id then
    raise exception 'ASSERT: the Halabja sub-district row or its parent changed';
  end if;

  -- ولا قضاء آخر أُسند إلى محافظة حلبجة.
  if exists (select 1 from public.iq_districts where governorate_id = v_gov.id and boundary is not null) then
    raise exception 'ASSERT: no district of the Halabja governorate may receive a boundary';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 5) كل قضاء داخل محافظته الأم الصحيحة (بالاحتواء لا بالاسم)
-- ---------------------------------------------------------------------
do $$
declare
  v_bad integer;
begin
  select count(*) into v_bad
  from public.iq_districts d
  join public.iq_governorates g on g.id = d.governorate_id
  where d.boundary is not null and not st_contains(g.boundary, d.boundary);
  if v_bad <> 0 then
    raise exception 'ASSERT: % district boundaries are outside their parent governorate', v_bad;
  end if;

  select count(*) into v_bad
  from public.iq_districts d
  where d.boundary is not null
    and (select count(*) from public.iq_governorates g
          where g.boundary is not null and st_contains(g.boundary, st_pointonsurface(d.boundary))) <> 1;
  if v_bad <> 0 then
    raise exception 'ASSERT: % district boundaries are not inside exactly one governorate boundary', v_bad;
  end if;

  select count(*) into v_bad
  from public.iq_governorates g
  where g.boundary is not null
    and (select count(*) from public.iq_governorates g2
          where g2.boundary is not null and st_contains(g2.boundary, st_pointonsurface(g.boundary))) <> 1;
  if v_bad <> 0 then
    raise exception 'ASSERT: % governorate boundaries overlap another governorate', v_bad;
  end if;

  select count(*) into v_bad
  from public.iq_districts d
  where d.boundary is not null
    and (select count(*) from public.iq_districts d2
          where d2.boundary is not null and st_contains(d2.boundary, st_pointonsurface(d.boundary))) <> 1;
  if v_bad <> 0 then
    raise exception 'ASSERT: % district boundaries overlap another district', v_bad;
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 6) ST_Contains يحدد المحافظة والقضاء الصحيحين، والنقطة الخارجية لا شيء
-- ---------------------------------------------------------------------
do $$
declare
  v_bad integer;
  v_gov_count integer;
  v_dist_count integer;
begin
  -- لكل قضاء مستورد: محافظة واحدة تحتوي نقطته، وهي محافظته الأم.
  select count(*) into v_bad
  from public.iq_districts d
  where d.boundary is not null
    and d.governorate_id not in (
      select g.id from public.iq_governorates g
      where g.boundary is not null and st_contains(g.boundary, st_pointonsurface(d.boundary))
    );
  if v_bad <> 0 then
    raise exception 'ASSERT: % districts resolve to a different governorate by containment', v_bad;
  end if;

  -- نقطة داخل حدود قضاء: المحافظة والقضاء الصحيحان من الجدولين مباشرة.
  select count(*) into v_gov_count
  from public.iq_governorates g
  where st_contains(g.boundary, st_pointonsurface(
    (select d.boundary from public.iq_districts d where d.id = '20000000-0000-4000-8000-000000000001')));

  select count(*) into v_dist_count
  from public.iq_districts d
  where st_contains(d.boundary, st_pointonsurface(
    (select d2.boundary from public.iq_districts d2 where d2.id = '20000000-0000-4000-8000-000000000001')));

  if v_gov_count <> 1 then
    raise exception 'ASSERT: الكرخ must sit inside exactly one governorate (got %)', v_gov_count;
  end if;
  if v_dist_count <> 1 then
    raise exception 'ASSERT: الكرخ must contain itself as the only district (got %)', v_dist_count;
  end if;

  -- نقطة خارج كل الحدود: لا محافظة ولا قضاء (لا تخمين، ولا مركز بديل).
  select count(*) into v_gov_count
  from public.iq_governorates g where g.boundary is not null and st_contains(g.boundary, st_setsrid(st_makepoint(40.0, 29.0), 4326));
  select count(*) into v_dist_count
  from public.iq_districts d where d.boundary is not null and st_contains(d.boundary, st_setsrid(st_makepoint(40.0, 29.0), 4326));
  if v_gov_count <> 0 or v_dist_count <> 0 then
    raise exception 'ASSERT: a point outside every boundary must resolve nothing';
  end if;

  -- نقطة ناحية حلبجة في المصدر: لا قضاء مستورد لها (استُثنيت)، والمحافظة
  -- الأم السليمانية هي المحتوية — بلا ربط بمحافظة حلبجة المستقلة.
  select count(*) into v_dist_count
  from public.iq_districts d
  where d.boundary is not null and st_contains(d.boundary, st_setsrid(st_makepoint(45.55, 35.15), 4326));
  if v_dist_count <> 0 then
    raise exception 'ASSERT: the source Halabja district must not be imported under any governorate';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 7) دالة التحديد الإداري: تُختبر فقط إن كانت نسخة الاحتواء موجودة
-- ---------------------------------------------------------------------
do $$
declare
  v_impl regprocedure := to_regprocedure('public._aani_resolve_division_impl(double precision, double precision)');
  v_proc regprocedure := to_regprocedure('public.aani_resolve_admin_division(double precision, double precision)');
  v_src text;
  v_aware boolean := false;
  v_ok integer;
  v_row record;
  v_gov uuid;
  v_dist uuid;
  v_sub uuid;
  v_bad integer := 0;
begin
  if v_impl is null or v_proc is null then
    raise notice 'SKIP: aani_resolve_admin_division is absent here (the boundary resolver lives in 20280106000000, still unmerged on main). Data-level containment is asserted above; the function assertion was NOT run.';
    return;
  end if;

  select prosrc into v_src from pg_proc where oid = v_impl;
  v_aware := position('st_contains' in coalesce(v_src, '')) > 0;
  if not v_aware then
    raise notice 'SKIP: the resolver on this branch proves a division by nearest centre, not by boundaries (20280106000000 not merged). The function assertion was NOT run.';
    return;
  end if;

  select count(*) into v_ok
  from public.iq_districts d
  where d.boundary is not null and (select count(*) from public.iq_governorates g where g.boundary is not null) > 0;
  if v_ok = 0 then
    raise exception 'ASSERT: no imported district to test the resolver';
  end if;

  for v_row in
    select d.id as district_id, d.governorate_id, st_y(st_pointonsurface(d.boundary)) as lat, st_x(st_pointonsurface(d.boundary)) as lon
    from public.iq_districts d
    where d.boundary is not null
    order by d.id
  loop
    select r.governorate_id, r.district_id, r.sub_district_id
      into v_gov, v_dist, v_sub
    from public._aani_resolve_division_impl(v_row.lat, v_row.lon) as r;
    if v_gov is distinct from v_row.governorate_id or v_dist is distinct from v_row.district_id then
      v_bad := v_bad + 1;
      raise warning 'resolver mismatch for district %: % / % (expected % / %)',
        v_row.district_id, v_gov, v_dist, v_row.governorate_id, v_row.district_id;
    end if;
  end loop;

  if v_bad <> 0 then
    raise exception 'ASSERT: % districts resolved to different ids than their imported boundary', v_bad;
  end if;

  -- نقطة خارج الحدود: لا تقسيم من الدالة أيضاً.
  select r.governorate_id, r.district_id, r.sub_district_id
    into v_gov, v_dist, v_sub
  from public._aani_resolve_division_impl(29.0, 40.0) as r;
  if v_gov is not null or v_dist is not null or v_sub is not null then
    raise exception 'ASSERT: an outside point must not resolve a division in the resolver';
  end if;

  raise notice 'resolver: containment assertions passed (% districts)', v_ok;
end
$$;

\echo 'iraq_admin_boundaries_import: all assertions passed'
