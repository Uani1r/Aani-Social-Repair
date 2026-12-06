-- اختبار دالة التحديد الإداري بالحدود بعد تطبيق 20280106000000.
--
-- يُشغَّل بعد:
--   harness/iraq_admin_boundaries_import_schema.sql
--   تطبيق import.sql (المُولَّد من fixtures) مرتين
--   iraq_admin_boundaries_import.test.sql
--   migrations/20280106000000_aani_nearby_admin_divisions_complete.sql
--
-- يثبت: الدالة موجودة وتعمل بالاحتواء لا بالمركز، وأنها تعيد المحافظة والقضاء
-- الصحيحين لنقاط داخل الحدود المستوردة، ولا تعيد شيئاً خارجها، وأن الدالة
-- العامة تحترم الهوية وحارس التعطيل.

\set ON_ERROR_STOP on
\pset pager off

-- ---------------------------------------------------------------------
-- 1) الدالتان موجودتان، والنواة تعمل بـST_Contains لا بمسافة مركز
-- ---------------------------------------------------------------------
do $$
declare
  v_impl regprocedure := to_regprocedure('public._aani_resolve_division_impl(double precision, double precision)');
  v_proc regprocedure := to_regprocedure('public.aani_resolve_admin_division(double precision, double precision)');
  v_src text;
begin
  if v_impl is null then
    raise exception 'ASSERT: _aani_resolve_division_impl is missing (apply 20280106000000)';
  end if;
  if v_proc is null then
    raise exception 'ASSERT: aani_resolve_admin_division is missing (apply 20280106000000)';
  end if;

  select prosrc into v_src from pg_proc where oid = v_impl;
  if position('st_contains' in coalesce(v_src, '')) = 0 then
    raise exception 'ASSERT: the resolver must prove a division by boundary containment';
  end if;
  if position('6371000' in coalesce(v_src, '')) > 0
     or position('150000' in coalesce(v_src, '')) > 0
     or position('20000' in coalesce(v_src, '')) > 0
     or position('10000' in coalesce(v_src, '')) > 0 then
    raise exception 'ASSERT: the resolver must not prove a division by distance to a centre';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 2) كل قضاء مستورد: النقطة الداخلية تعيد محافظته الأم وقضاءه نفسه
-- ---------------------------------------------------------------------
do $$
declare
  v_row record;
  v_gov uuid;
  v_dist uuid;
  v_sub uuid;
  v_checked integer := 0;
  v_bad integer := 0;
begin
  for v_row in
    select d.id as district_id,
           d.governorate_id,
           st_y(st_pointonsurface(d.boundary)) as lat,
           st_x(st_pointonsurface(d.boundary)) as lon
    from public.iq_districts d
    where d.boundary is not null
    order by d.id
  loop
    select r.governorate_id, r.district_id, r.sub_district_id
      into v_gov, v_dist, v_sub
    from public._aani_resolve_division_impl(v_row.lat, v_row.lon) as r;

    v_checked := v_checked + 1;
    if v_gov is distinct from v_row.governorate_id or v_dist is distinct from v_row.district_id then
      v_bad := v_bad + 1;
      raise warning 'mismatch at %,%: % / % (expected % / %)',
        v_row.lat, v_row.lon, v_gov, v_dist, v_row.governorate_id, v_row.district_id;
    end if;
  end loop;

  if v_checked <> 6 then
    raise exception 'ASSERT: 6 imported district boundaries expected, got %', v_checked;
  end if;
  if v_bad <> 0 then
    raise exception 'ASSERT: % imported districts resolved to different ids', v_bad;
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 3) المحافظات: نقطة داخل الحدود تعيد محافظتها، ولا تعيد قضاءً بلا حدود
-- ---------------------------------------------------------------------
do $$
declare
  v_row record;
  v_gov uuid;
  v_dist uuid;
  v_sub uuid;
  v_bad integer := 0;
  v_checked integer := 0;
begin
  for v_row in
    select g.id as governorate_id,
           st_y(st_pointonsurface(g.boundary)) as lat,
           st_x(st_pointonsurface(g.boundary)) as lon
    from public.iq_governorates g
    where g.boundary is not null
    order by g.id
  loop
    select r.governorate_id, r.district_id, r.sub_district_id
      into v_gov, v_dist, v_sub
    from public._aani_resolve_division_impl(v_row.lat, v_row.lon) as r;

    v_checked := v_checked + 1;
    if v_gov is distinct from v_row.governorate_id then
      v_bad := v_bad + 1;
      raise warning 'governorate mismatch at %,%: % (expected %)',
        v_row.lat, v_row.lon, v_gov, v_row.governorate_id;
    end if;
  end loop;

  if v_checked <> 18 then
    raise exception 'ASSERT: 18 imported governorate boundaries expected, got %', v_checked;
  end if;
  if v_bad <> 0 then
    raise exception 'ASSERT: % governorates resolved to different ids', v_bad;
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 4) داخل المحافظة وخارج كل الأقضية: محافظة بلا قضاء (لا تخمين)
-- ---------------------------------------------------------------------
do $$
declare
  v_gov uuid;
  v_dist uuid;
  v_sub uuid;
begin
  select r.governorate_id, r.district_id, r.sub_district_id
    into v_gov, v_dist, v_sub
  from public._aani_resolve_division_impl(33.45, 44.5) as r;

  if v_gov is distinct from '10000000-0000-4000-8000-000000000001'::uuid then
    raise exception 'ASSERT: the point inside Baghdad box must resolve Baghdad, got %', v_gov;
  end if;
  if v_dist is not null or v_sub is not null then
    raise exception 'ASSERT: a point outside every district boundary must not resolve a district';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 5) خارج كل الحدود: لا محافظة ولا قضاء ولا ناحية
-- ---------------------------------------------------------------------
do $$
declare
  v_gov uuid;
  v_dist uuid;
  v_sub uuid;
begin
  select r.governorate_id, r.district_id, r.sub_district_id
    into v_gov, v_dist, v_sub
  from public._aani_resolve_division_impl(29.0, 40.0) as r;

  if v_gov is not null or v_dist is not null or v_sub is not null then
    raise exception 'ASSERT: an outside point must not resolve any division';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 6) الدالة العامة: بالهوية تعيد مثل النواة، وبلا هوية لا شيء
-- ---------------------------------------------------------------------
do $$
declare
  v_gov uuid;
  v_dist uuid;
  v_sub uuid;
  v_rows integer;
begin
  perform set_config('aani.test_uid', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
  set role authenticated;
  select r.governorate_id, r.district_id
    into v_gov, v_dist
  from public.aani_resolve_admin_division(33.15, 44.15) as r;
  reset role;

  if v_gov is distinct from '10000000-0000-4000-8000-000000000001'::uuid then
    raise exception 'ASSERT: the public resolver must return Baghdad for the Karkh point, got %', v_gov;
  end if;
  if v_dist is distinct from '20000000-0000-4000-8000-000000000001'::uuid then
    raise exception 'ASSERT: the public resolver must return الكرخ for its own point, got %', v_dist;
  end if;

  perform set_config('aani.test_uid', '', false);
  set role authenticated;
  select count(*) into v_rows from public.aani_resolve_admin_division(33.15, 44.15);
  reset role;
  if v_rows <> 0 then
    raise exception 'ASSERT: the public resolver must return nothing without an auth identity';
  end if;
end
$$;

\echo 'iraq_admin_boundaries_resolver: all assertions passed'
