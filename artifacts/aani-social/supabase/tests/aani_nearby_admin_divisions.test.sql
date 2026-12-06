-- اختبار ترحيل 20280106000000 على PostgreSQL مؤقتة (لا Supabase ولا شبكة).
--
-- الترتيب: harness/aani_nearby_admin_divisions_schema.sql، ثم الترحيل مرتين
-- (إعادة التطبيق آمنة)، ثم هذا الملف.
--
-- يثبت: 19 محافظة، تسلسل محافظة→قضاء→ناحية، لا سجل مكرر بعد إعادة التطبيق،
-- تحديد المحافظة/القضاء الصحيحين، عدم تجاوز حدود القرب (لا تقسيم مخمّن)،
-- التقسيم يُحسب خادمياً لا من العميل، الظهور الصريح فقط، استبعاد الموقوف
-- والمعطّل والمستخدم نفسه، والفلترة بالمعرّفات، وعدم إرجاع إحداثيات.

\set ON_ERROR_STOP on
\pset pager off

\set actor 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
\set visible 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
\set hidden 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
\set disabled 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
\set suspended 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'

-- ---------------------------------------------------------------------
-- 1) العقد: التوقيعات والامتيازات
-- ---------------------------------------------------------------------
do $$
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

  -- النواة تعمل بلا هوية (كما في الملء)، والدالة العامة لا تعمل بلا هوية.
  if (select count(*) from public._aani_resolve_division_impl(33.3152, 44.3661)) <> 1 then
    raise exception 'ASSERT: the internal resolver must work without an auth identity (backfill path)';
  end if;
  if (select count(*) from public.aani_resolve_admin_division(33.3152, 44.3661)) <> 0 then
    raise exception 'ASSERT: the public resolver must return nothing without an auth identity';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 2) البيانات المرجعية: 19 محافظة، لا تكرار، تسلسل سليم
-- ---------------------------------------------------------------------
do $$
declare
  v_govs integer;
  v_dups integer;
  v_orphan_dist integer;
  v_orphan_sub integer;
  v_bad_name integer;
begin
  select count(*) into v_govs from public.iq_governorates;
  if v_govs <> 19 then
    raise exception 'ASSERT: 19 governorates expected, got %', v_govs;
  end if;

  select count(*) into v_dups from (
    select name_ar from public.iq_governorates group by 1 having count(*) > 1
  ) as d;
  if v_dups > 0 then raise exception 'ASSERT: duplicate governorate names: %', v_dups; end if;

  select count(*) into v_dups from (
    select governorate_id, name_ar from public.iq_districts group by 1, 2 having count(*) > 1
  ) as d;
  if v_dups > 0 then raise exception 'ASSERT: duplicate districts: %', v_dups; end if;

  select count(*) into v_dups from (
    select district_id, name_ar from public.iq_sub_districts group by 1, 2 having count(*) > 1
  ) as d;
  if v_dups > 0 then raise exception 'ASSERT: duplicate sub-districts: %', v_dups; end if;

  select count(*) into v_orphan_dist
  from public.iq_districts d
  left join public.iq_governorates g on g.id = d.governorate_id
  where g.id is null;
  if v_orphan_dist > 0 then raise exception 'ASSERT: % districts without governorate', v_orphan_dist; end if;

  select count(*) into v_orphan_sub
  from public.iq_sub_districts s
  left join public.iq_districts d on d.id = s.district_id
  where d.id is null;
  if v_orphan_sub > 0 then raise exception 'ASSERT: % sub-districts without district', v_orphan_sub; end if;

  -- الاسم التالف من الترحيل الأولي أُصلح.
  select count(*) into v_bad_name from public.iq_districts where name_ar = 'السمawa';
  if v_bad_name > 0 then raise exception 'ASSERT: the corrupted district name still exists'; end if;

  -- كل محافظة لها قضاء واحد على الأقل.
  if exists (
    select 1 from public.iq_governorates g
    where not exists (select 1 from public.iq_districts d where d.governorate_id = g.id)
  ) then
    raise exception 'ASSERT: a governorate without districts';
  end if;

  if (select count(*) from public.iq_districts) < 140 then
    raise exception 'ASSERT: districts too few (%)', (select count(*) from public.iq_districts);
  end if;
  if (select count(*) from public.iq_sub_districts) < 200 then
    raise exception 'ASSERT: sub-districts too few (%)', (select count(*) from public.iq_sub_districts);
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 3) تحديد المحافظة والقضاء الصحيحين (مركز بغداد)
-- ---------------------------------------------------------------------
do $$
declare
  v_gov text;
  v_dist text;
begin
  perform set_config('aani.test_uid', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
  set role authenticated;

  select governorate_name_ar, district_name_ar
    into v_gov, v_dist
  from public.aani_resolve_admin_division(33.3152, 44.3661);
  reset role;

  if v_gov is distinct from 'بغداد' then
    raise exception 'ASSERT: Baghdad expected, got %', coalesce(v_gov, 'NULL');
  end if;
  if v_dist is distinct from 'الكرخ' then
    raise exception 'ASSERT: the nearest Baghdad district (الكرخ) expected, got %', coalesce(v_dist, 'NULL');
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 4) نقطة بعيدة عن كل مركز: المستوى الموثوق فقط، ولا تقسيم مخمّن
-- ---------------------------------------------------------------------
do $$
declare
  v_gov text;
  v_dist text;
  v_sub text;
begin
  perform set_config('aani.test_uid', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
  set role authenticated;

  -- صحراء بعيدة (>150 كم من كل مركز محافظة): لا محافظة.
  select governorate_name_ar, district_name_ar, sub_district_name_ar
    into v_gov, v_dist, v_sub
  from public.aani_resolve_admin_division(29.0000, 40.0000);
  reset role;

  if v_gov is not null or v_dist is not null or v_sub is not null then
    raise exception 'ASSERT: a far point must not resolve any division (got %)', coalesce(v_gov, 'NULL');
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

  select governorate_id into v_stored
  from public.user_nearby_locations
  where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  if v_stored is distinct from v_gov then
    raise exception 'ASSERT: the stored governorate must be the computed one, not the client value';
  end if;

  -- انتقال إلى محافظة أخرى: القسم القديم لا يبقى.
  perform set_config('aani.test_uid', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
  set role authenticated;
  perform public.aani_upsert_nearby_location(30.5084, 47.7587, 12);
  reset role;

  select governorate_id into v_stored
  from public.user_nearby_locations
  where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  if v_stored = v_gov then
    raise exception 'ASSERT: moving to another governorate must replace the stored division';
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

-- المواقع: الجميع في بغداد/الكرخ/المنصور، والمستخدم نفسه في نفس الناحية.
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
    ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 33.3152, 44.3661, 10, v_gov, v_dist, null),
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
