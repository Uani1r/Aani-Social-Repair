-- اختبار ترحيل 20280106000000 على PostgreSQL مؤقتة (لا Supabase ولا شبكة).
--
-- الترتيب: harness/aani_nearby_admin_divisions_schema.sql، ثم الترحيل مرتين
-- (إعادة التطبيق آمنة)، ثم هذا الملف.
--
-- يثبت أولاً البيانات بأعدادها الفعلية (لا حد أدنى تقريبي): 19 محافظة،
-- 148 قضاءً، 251 ناحية، والأعداد الفعلية لكل محافظة، و36 قضاءً بلا ناحية
-- في المصدر (نقص موثّق، لا ادّعاء تغطية)، ولا تكرار ولا سجل تيتيم ولا اسم
-- تالف.
--
-- ويثبت التحديد: احتواء الحدود وحده — بلا حدود محمّلة يُعاد كل مستوى NULL
-- (لا تقريب مراكز ولا تخمين)، وكل مستوى يُفحص بحدوده وحدها (حدود محافظة
-- واحدة لا تعطّل غيرها)، والتقسيم يُحسب خادمياً لا من العميل، والظهور
-- الصريح فقط، واستبعاد الموقوف والمعطّل والمستخدم نفسه، والفلترة بالمعرّفات،
-- ولا إحداثيات ولا مسافات في المخرجات.

\set ON_ERROR_STOP on
\pset pager off

\set actor 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
\set visible 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
\set hidden 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
\set disabled 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
\set suspended 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'

-- ---------------------------------------------------------------------
-- 1) العقد: التوقيعات، الامتيازات، وبلا دليل مسافة في النواة
-- ---------------------------------------------------------------------
do $$
declare
  v_src text;
begin
  if to_regprocedure('public.aani_resolve_admin_division(double precision, double precision)') is null then
    raise exception 'ASSERT: resolve function missing';
  end if;
  if to_regprocedure('public.aani_upsert_nearby_location(double precision, double precision, double precision, uuid, uuid, uuid)') is null then
    raise exception 'ASSERT: upsert function missing';
  end if;
  if to_regprocedure('public.aani_nearby_people_by_location(uuid, uuid, uuid, integer)') is null then
    raise exception 'ASSERT: nearby people function missing';
  end if;

  -- الدالة الجديدة تُرجع التقسيم المحسوب (لا void).
  if (select prorettype from pg_proc
      where oid = 'public.aani_upsert_nearby_location(double precision, double precision, double precision, uuid, uuid, uuid)'::regprocedure) = 'void'::regtype then
    raise exception 'ASSERT: upsert must return the computed division, not void';
  end if;

  if has_function_privilege('anon', 'public.aani_upsert_nearby_location(double precision, double precision, double precision, uuid, uuid, uuid)', 'EXECUTE') then
    raise exception 'ASSERT: anon must not save a location';
  end if;
  if has_function_privilege('anon', 'public.aani_resolve_admin_division(double precision, double precision)', 'EXECUTE') then
    raise exception 'ASSERT: anon must not resolve a division';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_resolve_admin_division(double precision, double precision)', 'EXECUTE') then
    raise exception 'ASSERT: authenticated must resolve a division';
  end if;
  if has_function_privilege('anon', 'public.aani_nearby_people_by_location(uuid, uuid, uuid, integer)', 'EXECUTE') then
    raise exception 'ASSERT: anon must not list nearby people';
  end if;

  -- نواة التحديد داخلية: لا مسار عميل لها (تُستخدم لملء البيانات فقط).
  if to_regprocedure('public._aani_resolve_division_impl(double precision, double precision)') is null then
    raise exception 'ASSERT: the internal resolver used by the backfill is missing';
  end if;
  if has_function_privilege('authenticated', 'public._aani_resolve_division_impl(double precision, double precision)', 'EXECUTE')
     or has_function_privilege('anon', 'public._aani_resolve_division_impl(double precision, double precision)', 'EXECUTE') then
    raise exception 'ASSERT: the internal resolver must not be callable by clients';
  end if;

  -- النواة بلا هوية تُعيد صفاً واحداً (مستوى غير مُثبت = NULL)، والعامة بلا هوية لا تُعيد شيئاً.
  if (select count(*) from public._aani_resolve_division_impl(33.3152, 44.3661)) <> 1 then
    raise exception 'ASSERT: the internal resolver must work without an auth identity (backfill path)';
  end if;
  if (select count(*) from public.aani_resolve_admin_division(33.3152, 44.3661)) <> 0 then
    raise exception 'ASSERT: the public resolver must return nothing without an auth identity';
  end if;

  -- لا تقريب مراكز: لا مسافات ولا حدود كيلومترية في النواة، وكل مستوى بفحصه.
  select p.prosrc into v_src
  from pg_proc p
  where p.oid = 'public._aani_resolve_division_impl(double precision, double precision)'::regprocedure;
  if v_src is null then
    raise exception 'ASSERT: the resolver body is unreadable';
  end if;
  if position('6371000' in v_src) > 0
     or position('150000' in v_src) > 0
     or position('20000' in v_src) > 0
     or position('10000' in v_src) > 0 then
    raise exception 'ASSERT: the resolver must not prove a division by distance to a centre';
  end if;
  if position('v_gov_has_boundary' in v_src) = 0
     or position('v_dist_has_boundary' in v_src) = 0
     or position('v_sub_has_boundary' in v_src) = 0 then
    raise exception 'ASSERT: every level must check its own boundaries';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 2) البيانات المرجعية: الأعداد الفعلية لكل محافظة، لا حد أدنى
-- ---------------------------------------------------------------------
drop table if exists aani_expected_counts;
create temporary table aani_expected_counts (
  code text primary key,
  districts integer not null,
  sub_districts integer not null
);

insert into aani_expected_counts (code, districts, sub_districts) values
  ('BG', 14, 23),
  ('BA', 10, 9),
  ('NI', 10, 22),
  ('ER', 9, 24),
  ('SU', 13, 27),
  ('DA', 6, 9),
  ('HA', 1, 3),
  ('KI', 4, 12),
  ('SD', 8, 14),
  ('DI', 9, 20),
  ('AN', 12, 12),
  ('BB', 8, 14),
  ('KA', 3, 4),
  ('NA', 4, 8),
  ('QA', 4, 11),
  ('MU', 5, 7),
  ('DQ', 13, 14),
  ('MA', 6, 9),
  ('WA', 9, 9);

do $$
declare
  v_row record;
  v_govs integer;
  v_districts integer;
  v_subs integer;
  v_total_districts integer;
  v_total_subs integer;
  v_without_sub integer;
  v_with_sub integer;
  v_duplicates integer;
  v_bad_name integer;
begin
  select count(*) into v_govs from public.iq_governorates;
  if v_govs <> 19 then
    raise exception 'ASSERT: 19 governorates expected, got %', v_govs;
  end if;

  -- جدول الأعداد يغطي المحافظات نفسها: لا محافظة تُهمل ولا كود مخترع.
  if exists (
    select 1 from public.iq_governorates g
    where not exists (select 1 from aani_expected_counts e where e.code = g.code)
  ) then
    raise exception 'ASSERT: a governorate is missing from the documented counts';
  end if;
  if exists (
    select 1 from aani_expected_counts e
    where not exists (select 1 from public.iq_governorates g where g.code = e.code)
  ) then
    raise exception 'ASSERT: a documented governorate code does not exist';
  end if;

  -- الأعداد الفعلية لكل محافظة (كما في جدول صدر الترحيل).
  for v_row in select * from aani_expected_counts order by code loop
    select count(*) into v_districts
    from public.iq_districts d
    join public.iq_governorates g on g.id = d.governorate_id
    where g.code = v_row.code;
    if v_districts <> v_row.districts then
      raise exception 'ASSERT: % districts documented %, got %', v_row.code, v_row.districts, v_districts;
    end if;

    select count(*) into v_subs
    from public.iq_sub_districts s
    join public.iq_districts d on d.id = s.district_id
    join public.iq_governorates g on g.id = d.governorate_id
    where g.code = v_row.code;
    if v_subs <> v_row.sub_districts then
      raise exception 'ASSERT: % sub-districts documented %, got %', v_row.code, v_row.sub_districts, v_subs;
    end if;
  end loop;

  select sum(districts), sum(sub_districts)
    into v_total_districts, v_total_subs
  from aani_expected_counts;
  if v_total_districts <> 148 then
    raise exception 'ASSERT: 148 districts documented, got %', v_total_districts;
  end if;
  if v_total_subs <> 251 then
    raise exception 'ASSERT: 251 sub-districts documented, got %', v_total_subs;
  end if;

  select count(*) into v_districts from public.iq_districts;
  if v_districts <> v_total_districts then
    raise exception 'ASSERT: % district rows, but % documented', v_districts, v_total_districts;
  end if;
  select count(*) into v_subs from public.iq_sub_districts;
  if v_subs <> v_total_subs then
    raise exception 'ASSERT: % sub-district rows, but % documented', v_subs, v_total_subs;
  end if;

  -- 251 ليست تغطية كاملة: 36 قضاءً بلا ناحية في المصدر، و112 لها ناحية.
  select count(*) into v_without_sub
  from public.iq_districts d
  where not exists (select 1 from public.iq_sub_districts s where s.district_id = d.id);
  select count(*) into v_with_sub
  from public.iq_districts d
  where exists (select 1 from public.iq_sub_districts s where s.district_id = d.id);
  if v_without_sub <> 36 then
    raise exception 'ASSERT: 36 districts without sub-districts documented, got %', v_without_sub;
  end if;
  if v_with_sub <> 112 then
    raise exception 'ASSERT: 112 districts with sub-districts documented, got %', v_with_sub;
  end if;
  if v_without_sub + v_with_sub <> v_total_districts then
    raise exception 'ASSERT: districts must split into 36 without and 112 with sub-districts';
  end if;

  -- لا تكرار، ولا سجل بلا أب، ولا اسم تالف، ولكل محافظة قضاء واحد على الأقل.
  select count(*) into v_duplicates from (
    select name_ar from public.iq_governorates group by 1 having count(*) > 1
  ) as d;
  if v_duplicates > 0 then raise exception 'ASSERT: duplicate governorate names: %', v_duplicates; end if;

  select count(*) into v_duplicates from (
    select governorate_id, name_ar from public.iq_districts group by 1, 2 having count(*) > 1
  ) as d;
  if v_duplicates > 0 then raise exception 'ASSERT: duplicate districts: %', v_duplicates; end if;

  select count(*) into v_duplicates from (
    select district_id, name_ar from public.iq_sub_districts group by 1, 2 having count(*) > 1
  ) as d;
  if v_duplicates > 0 then raise exception 'ASSERT: duplicate sub-districts: %', v_duplicates; end if;

  if exists (
    select 1 from public.iq_districts d
    left join public.iq_governorates g on g.id = d.governorate_id
    where g.id is null
  ) then
    raise exception 'ASSERT: a district without a governorate';
  end if;
  if exists (
    select 1 from public.iq_sub_districts s
    left join public.iq_districts d on d.id = s.district_id
    where d.id is null
  ) then
    raise exception 'ASSERT: a sub-district without a district';
  end if;
  if exists (
    select 1 from public.iq_governorates g
    where not exists (select 1 from public.iq_districts d where d.governorate_id = g.id)
  ) then
    raise exception 'ASSERT: a governorate without districts';
  end if;

  select count(*) into v_bad_name from public.iq_districts where name_ar = 'السمawa';
  if v_bad_name > 0 then raise exception 'ASSERT: the corrupted district name still exists'; end if;
end
$$;

-- ---------------------------------------------------------------------
-- 3) بلا حدود محمّلة: كل مستوى NULL — لا تقسيم مخمّن ولا تقريب مراكز
-- ---------------------------------------------------------------------
create or replace function aani_test_resolve(p_lat double precision, p_lon double precision)
returns table (gov text, dist text, sub text)
language sql
stable
as $$
  select r.governorate_name_ar, r.district_name_ar, r.sub_district_name_ar
  from public._aani_resolve_division_impl(p_lat, p_lon) as r;
$$;

do $$
declare
  v_gov text;
  v_dist text;
  v_sub text;
  v_rows integer;
  v_point record;
begin
  perform set_config('aani.test_uid', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
  set role authenticated;
  select count(*) into v_rows from public.aani_resolve_admin_division(33.3152, 44.3661);
  reset role;
  if v_rows <> 1 then
    raise exception 'ASSERT: the resolver must return one unconfirmed row, got %', v_rows;
  end if;

  -- بغداد، البصرة، والأنبار: بلا حدود لا يُثبت أي مستوى للنقاط الثلاث.
  for v_point in
    select * from (values
      (33.3152, 44.3661),
      (30.5084, 47.7587),
      (33.4000, 42.0000),
      (29.0000, 40.0000)
    ) as p(lat, lon)
  loop
    select gov, dist, sub into v_gov, v_dist, v_sub
    from aani_test_resolve(v_point.lat, v_point.lon);
    if v_gov is not null or v_dist is not null or v_sub is not null then
      raise exception 'ASSERT: without boundaries every level must be NULL at %,% (got %)',
        v_point.lat, v_point.lon, coalesce(v_gov, 'NULL');
    end if;
  end loop;
end
$$;

-- ---------------------------------------------------------------------
-- 4) حدود اختبارية مصطنعة (لا حدود العراق الحقيقية): الاحتواء وحده يُثبت
--    الحدود الحقيقية تُحمّل يدوياً في المشروع، وهذه مربّعات للاختبار فقط.
-- ---------------------------------------------------------------------
update public.iq_governorates
   set boundary = st_multi(st_geomfromtext(
     'POLYGON((44.0 32.9, 45.0 32.9, 45.0 33.7, 44.0 33.7, 44.0 32.9))', 4326))
 where code = 'BG';

update public.iq_governorates
   set boundary = st_multi(st_geomfromtext(
     'POLYGON((47.0 29.9, 48.0 29.9, 48.0 31.0, 47.0 31.0, 47.0 29.9))', 4326))
 where code = 'BA';

-- 4أ) حدود محافظة بغداد وحدها: المحافظة تُثبت، والقضاء يبقى NULL (لا تخمين).
do $$
declare
  v_gov text;
  v_dist text;
  v_sub text;
begin
  select gov, dist, sub into v_gov, v_dist, v_sub from aani_test_resolve(33.3152, 44.3661);
  if v_gov is distinct from 'بغداد' then
    raise exception 'ASSERT: Baghdad governorate expected by containment, got %', coalesce(v_gov, 'NULL');
  end if;
  if v_dist is not null or v_sub is not null then
    raise exception 'ASSERT: a district without boundaries must stay NULL (got %)', coalesce(v_dist, 'NULL');
  end if;

  -- البصرة لها حدود محمّلة أيضاً: تحميل محافظة لا يعطّل أخرى.
  select gov, dist, sub into v_gov, v_dist, v_sub from aani_test_resolve(30.5084, 47.7587);
  if v_gov is distinct from 'البصرة' then
    raise exception 'ASSERT: Basra governorate expected by containment, got %', coalesce(v_gov, 'NULL');
  end if;
  if v_dist is not null or v_sub is not null then
    raise exception 'ASSERT: Basra districts have no boundaries, so they must stay NULL';
  end if;

  -- الأنبار بلا حدود محمّلة: لا تُنسب إليه نقطة ولو كان مركزه أقرب نقطة.
  select gov, dist, sub into v_gov, v_dist, v_sub from aani_test_resolve(33.4000, 42.0000);
  if v_gov is not null or v_dist is not null or v_sub is not null then
    raise exception 'ASSERT: Anbar has no boundaries, so no level may be asserted';
  end if;
end
$$;

-- 4ب) حدود قضاء الكرخ فقط: القضاء يُثبت، والناحية تبقى NULL.
update public.iq_districts
   set boundary = st_multi(st_geomfromtext(
     'POLYGON((44.20 33.25, 44.45 33.25, 44.45 33.45, 44.20 33.45, 44.20 33.25))', 4326))
 where name_ar = 'الكرخ'
   and governorate_id = (select id from public.iq_governorates where code = 'BG');

do $$
declare
  v_gov text;
  v_dist text;
  v_sub text;
begin
  select gov, dist, sub into v_gov, v_dist, v_sub from aani_test_resolve(33.3152, 44.3661);
  if v_gov is distinct from 'بغداد' or v_dist is distinct from 'الكرخ' then
    raise exception 'ASSERT: بغداد/الكرخ expected by containment, got %/%',
      coalesce(v_gov, 'NULL'), coalesce(v_dist, 'NULL');
  end if;
  if v_sub is not null then
    raise exception 'ASSERT: a sub-district without boundaries must stay NULL (got %)', v_sub;
  end if;

  -- داخل المحافظة وخارج القضاء المحمّل: المحافظة وحدها، ولا أقرب مركز.
  select gov, dist, sub into v_gov, v_dist, v_sub from aani_test_resolve(33.6000, 44.9000);
  if v_gov is distinct from 'بغداد' then
    raise exception 'ASSERT: the point is still inside Baghdad governorate (got %)', coalesce(v_gov, 'NULL');
  end if;
  if v_dist is not null or v_sub is not null then
    raise exception 'ASSERT: a point outside every loaded district must not resolve a district';
  end if;
end
$$;

-- 4ج) حدود ناحية المنصور: التسلسل كامل، وما خرج عنها يبقى NULL.
update public.iq_sub_districts
   set boundary = st_multi(st_geomfromtext(
     'POLYGON((44.30 33.30, 44.42 33.30, 44.42 33.40, 44.30 33.40, 44.30 33.30))', 4326))
 where name_ar = 'المنصور'
   and district_id = (
     select d.id
     from public.iq_districts d
     join public.iq_governorates g on g.id = d.governorate_id
     where g.code = 'BG' and d.name_ar = 'الكرخ'
   );

do $$
declare
  v_gov text;
  v_dist text;
  v_sub text;
begin
  select gov, dist, sub into v_gov, v_dist, v_sub from aani_test_resolve(33.3152, 44.3661);
  if v_gov is distinct from 'بغداد' or v_dist is distinct from 'الكرخ' or v_sub is distinct from 'المنصور' then
    raise exception 'ASSERT: بغداد/الكرخ/المنصور expected by containment, got %/%/%',
      coalesce(v_gov, 'NULL'), coalesce(v_dist, 'NULL'), coalesce(v_sub, 'NULL');
  end if;

  -- داخل الكرخ وخارج المنصور: الناحية NULL (لا تُنسب ناحية بلا احتواء).
  select gov, dist, sub into v_gov, v_dist, v_sub from aani_test_resolve(33.3000, 44.2200);
  if v_gov is distinct from 'بغداد' or v_dist is distinct from 'الكرخ' then
    raise exception 'ASSERT: بغداد/الكرخ expected outside المنصور, got %/%',
      coalesce(v_gov, 'NULL'), coalesce(v_dist, 'NULL');
  end if;
  if v_sub is not null then
    raise exception 'ASSERT: a point outside every loaded sub-district must not resolve one';
  end if;

  -- نقطة بعيدة خارج كل الحدود المحمّلة: لا شيء يُثبت.
  select gov, dist, sub into v_gov, v_dist, v_sub from aani_test_resolve(29.0000, 40.0000);
  if v_gov is not null or v_dist is not null or v_sub is not null then
    raise exception 'ASSERT: a far point must not resolve any division';
  end if;

  -- الدالة العامة بالهوية تعطي النتيجة نفسها (الحدود لا تُحسب في العميل).
  perform set_config('aani.test_uid', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
  set role authenticated;
  select governorate_name_ar, district_name_ar, sub_district_name_ar
    into v_gov, v_dist, v_sub
  from public.aani_resolve_admin_division(33.3152, 44.3661);
  reset role;
  if v_gov is distinct from 'بغداد' or v_dist is distinct from 'الكرخ' or v_sub is distinct from 'المنصور' then
    raise exception 'ASSERT: the public resolver must agree with the internal one';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 5) حفظ الموقع: التقسيم يُحسب خادمياً ويُستبدل عند الانتقال
-- ---------------------------------------------------------------------
do $$
declare
  v_gov uuid;
  v_dist uuid;
  v_sub uuid;
  v_stored uuid;
  v_computed uuid;
begin
  -- الحساب والملف الشخصي أولاً (مفتاح خارجي على profiles).
  insert into auth.users (id, email) values
    ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'actor@example.com')
  on conflict (id) do nothing;
  insert into public.profiles (id, username, full_name, display_name) values
    ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'actor', 'المستخدم الحالي', 'المستخدم الحالي')
  on conflict (id) do nothing;

  perform set_config('aani.test_uid', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
  set role authenticated;

  -- معاملات إدارية مزوّرة من العميل تُهمَل تماماً.
  select d.governorate_id, d.district_id, d.sub_district_id
    into v_gov, v_dist, v_sub
  from public.aani_upsert_nearby_location(
    33.3152, 44.3661, 12,
    '00000000-0000-4000-8000-000000000001'::uuid,
    '00000000-0000-4000-8000-000000000002'::uuid,
    '00000000-0000-4000-8000-000000000003'::uuid
  ) as d;
  reset role;

  if v_gov is null then
    raise exception 'ASSERT: saving a Baghdad location must resolve a governorate';
  end if;
  if v_dist is null then
    raise exception 'ASSERT: saving a Baghdad location must resolve the loaded district';
  end if;

  select governorate_id into v_stored
  from public.user_nearby_locations
  where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  if v_stored is distinct from v_gov then
    raise exception 'ASSERT: the stored governorate must be the computed one, not the client value';
  end if;

  -- انتقال إلى محافظة أخرى: القسم القديم لا يبقى.
  select governorate_id into v_computed
  from public._aani_resolve_division_impl(30.5084, 47.7587) as d;

  perform set_config('aani.test_uid', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
  set role authenticated;
  perform public.aani_upsert_nearby_location(30.5084, 47.7587, 12);
  reset role;

  select governorate_id into v_stored
  from public.user_nearby_locations
  where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  if v_stored is distinct from v_computed then
    raise exception 'ASSERT: moving must store the newly computed governorate';
  end if;
  if v_stored = v_gov then
    raise exception 'ASSERT: moving to another governorate must replace the stored division';
  end if;

  -- رجوع إلى بغداد: يُستبدل القسم مرة أخرى (لا coalesce).
  perform set_config('aani.test_uid', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
  set role authenticated;
  perform public.aani_upsert_nearby_location(33.3152, 44.3661, 12);
  reset role;

  select governorate_id into v_stored
  from public.user_nearby_locations
  where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  if v_stored is distinct from v_gov then
    raise exception 'ASSERT: returning to Baghdad must replace the stored division again';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 6) القائمة: الظهور الصريح، بلا موقوف/معطّل/نفس المستخدم
-- ---------------------------------------------------------------------
truncate table public.user_nearby_locations;
delete from public.aani_test_suspensions;

insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'actor@example.com'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'visible@example.com'),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'hidden@example.com'),
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'disabled@example.com'),
  ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'suspended@example.com')
on conflict (id) do nothing;

insert into public.profiles (id, username, full_name, display_name, is_nearby_visible, is_deactivated) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'actor', 'المستخدم الحالي', 'المستخدم الحالي', true, false),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'visible', 'ظاهر', 'ظاهر', true, false),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'hidden', 'مخفي', 'مخفي', false, false),
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'disabled', 'معطّل', 'معطّل', true, true),
  ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'suspended', 'موقوف', 'موقوف', true, false)
on conflict (id) do update set
  is_nearby_visible = excluded.is_nearby_visible,
  is_deactivated = excluded.is_deactivated;

insert into public.aani_test_suspensions (user_id)
values ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee')
on conflict do nothing;

-- المواقع: الجميع في بغداد/الكرخ، والمستخدم نفسه في نفس الناحية.
do $$
declare
  v_gov uuid;
  v_dist uuid;
  v_sub uuid;
begin
  select d.governorate_id, d.district_id, d.sub_district_id
    into v_gov, v_dist, v_sub
  from public._aani_resolve_division_impl(33.3152, 44.3661) as d;

  insert into public.user_nearby_locations
    (user_id, latitude, longitude, accuracy, governorate_id, district_id, sub_district_id) values
    ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 33.3152, 44.3661, 10, v_gov, v_dist, v_sub),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 33.3160, 44.3670, 10, v_gov, v_dist, null),
    ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 33.3170, 44.3680, 10, v_gov, v_dist, null),
    ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 33.3180, 44.3690, 10, v_gov, v_dist, null),
    ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 33.3190, 44.3700, 10, v_gov, v_dist, null);
end
$$;

do $$
declare
  v_count integer;
begin
  perform set_config('aani.test_uid', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
  set role authenticated;

  select count(*) into v_count
  from public.aani_nearby_people_by_location(null, null, null, 200);
  reset role;

  if v_count <> 1 then
    raise exception 'ASSERT: only the explicitly visible, active, unsuspended user is listed (got %)', v_count;
  end if;
end
$$;

do $$
declare
  v_bad integer;
begin
  perform set_config('aani.test_uid', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
  set role authenticated;

  select count(*) into v_bad
  from public.aani_nearby_people_by_location(null, null, null, 200) as p
  where p.id in (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
  );
  reset role;

  if v_bad <> 0 then
    raise exception 'ASSERT: self/hidden/disabled/suspended must be excluded (got %)', v_bad;
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 7) الفلترة بالمعرّفات الإدارية (لا بالأسماء)
-- ---------------------------------------------------------------------
do $$
declare
  v_gov uuid;
  v_dist uuid;
  v_count integer;
begin
  select d.governorate_id, d.district_id
    into v_gov, v_dist
  from public._aani_resolve_division_impl(33.3152, 44.3661) as d;

  perform set_config('aani.test_uid', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
  set role authenticated;

  select count(*) into v_count
  from public.aani_nearby_people_by_location(v_gov, null, null, 200);
  reset role;
  if v_count <> 1 then
    raise exception 'ASSERT: governorate filter must return the visible user (got %)', v_count;
  end if;

  set role authenticated;
  select count(*) into v_count
  from public.aani_nearby_people_by_location(v_gov, v_dist, null, 200);
  reset role;
  if v_count <> 1 then
    raise exception 'ASSERT: district filter must return the visible user (got %)', v_count;
  end if;

  -- معرّف محافظة غير موجود: لا نتائج (لا خلط).
  set role authenticated;
  select count(*) into v_count
  from public.aani_nearby_people_by_location('00000000-0000-4000-8000-0000000000ff', null, null, 200);
  reset role;
  if v_count <> 0 then
    raise exception 'ASSERT: an unknown governorate id must return nothing (got %)', v_count;
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 8) لا إحداثيات ولا مسافات في مخرجات القائمة
-- ---------------------------------------------------------------------
do $$
declare
  v_columns text[];
begin
  select array_agg(a.name order by a.ord) into v_columns
  from pg_proc p
  cross join lateral unnest(p.proargnames, p.proargmodes) with ordinality as a(name, mode, ord)
  where p.oid = 'public.aani_nearby_people_by_location(uuid, uuid, uuid, integer)'::regprocedure
    and a.mode = 't';

  if v_columns is null then raise exception 'ASSERT: outputs unreadable'; end if;
  if 'latitude' = any (v_columns) or 'longitude' = any (v_columns) or 'distance_meters' = any (v_columns) then
    raise exception 'ASSERT: the list must not expose coordinates or distance (got %)', v_columns::text;
  end if;
  if array_length(v_columns, 1) <> 8 then
    raise exception 'ASSERT: eight outputs expected, got %', v_columns::text;
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 9) بلا هوية مصادقة: لا نتائج ولا خطأ
-- ---------------------------------------------------------------------
do $$
declare
  v_count integer;
begin
  perform set_config('aani.test_uid', '', false);
  set role authenticated;
  select count(*) into v_count
  from public.aani_nearby_people_by_location(null, null, null, 200);
  reset role;

  if v_count <> 0 then
    raise exception 'ASSERT: an unauthenticated caller must get no rows (got %)', v_count;
  end if;
end
$$;

\echo 'aani_nearby_admin_divisions: all assertions passed'
