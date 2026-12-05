-- اختبار إصلاح SQLSTATE 42702 في aani_nearby_people_by_location — PostgreSQL 17.
--
-- يُشغَّل بعد: harness/aani_nearby_people_ambiguous_id_schema.sql، ثم
-- 20271231000000_aani_nearby_rpc_location.sql، ثم
-- 20280101000000_aani_nearby_people_ambiguous_id_fix.sql (مرتين).
--
-- يثبت: لا 42702 مع موقع محفوظ، ولا نتيجة بلا موقع محفوظ، واستبعاد المستخدم
-- نفسه وإخفاء الظهور والحسابات المعطلة، وتصفية المحافظة/القضاء/الناحية، وعدم
-- إرجاع latitude/longitude/distance_meters، ومنع anon وسماح authenticated.

\set ON_ERROR_STOP on
\pset pager off

\set actor 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
\set visible 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
\set hidden 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
\set disabled 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
\set othergov 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'

-- ---------------------------------------------------------------------
-- 1) العقد: التوقيع والمخرجات والامتيازات
-- ---------------------------------------------------------------------
do $$
declare
  v_args text;
  v_expected text[] := array[
    'id:uuid',
    'username:text',
    'full_name:text',
    'display_name:text',
    'avatar_url:text',
    'governorate_name_ar:text',
    'district_name_ar:text',
    'sub_district_name_ar:text'
  ];
  v_actual text[];
begin
  if to_regprocedure('public.aani_nearby_people_by_location(uuid, uuid, uuid, integer)') is null then
    raise exception 'ASSERT: the nearby people function is missing';
  end if;

  select pg_get_function_identity_arguments(
           'public.aani_nearby_people_by_location(uuid, uuid, uuid, integer)'::regprocedure)
    into v_args;
  if position('p_latitude' in v_args) > 0 or position('p_longitude' in v_args) > 0 then
    raise exception 'ASSERT: the function must not accept client coordinates';
  end if;

  -- العقد الكامل: ثمانية مخرجات بأسمائها وأنواعها بالترتيب نفسه.
  -- من pg_proc مباشرة (proargnames/proallargtypes/proargmodes) لا من
  -- information_schema.parameters الذي قد يعيد NULL لهذه الدالة.
  select array_agg(a.name || ':' || format_type(a.type, null) order by a.ord)
    into v_actual
  from pg_proc p
  cross join lateral unnest(p.proargnames, p.proallargtypes, p.proargmodes)
    with ordinality as a(name, type, mode, ord)
  where p.oid = 'public.aani_nearby_people_by_location(uuid, uuid, uuid, integer)'::regprocedure
    and a.mode = 't';

  if v_actual is null
     or array_length(v_actual, 1) is distinct from 8
     or v_actual is distinct from v_expected then
    raise exception 'ASSERT: the RPC outputs must match the eight-column contract (got %)',
      coalesce(v_actual::text, 'NULL');
  end if;

  if has_function_privilege('anon', 'public.aani_nearby_people_by_location(uuid, uuid, uuid, integer)', 'EXECUTE') then
    raise exception 'ASSERT: anon must not execute the nearby people function';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_nearby_people_by_location(uuid, uuid, uuid, integer)', 'EXECUTE') then
    raise exception 'ASSERT: authenticated must execute the nearby people function';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 2) بيانات مغلقة: أربعة مستخدمين مختلفي الحالات
-- ---------------------------------------------------------------------
truncate table public.user_nearby_locations;

insert into public.iq_governorates (id, name_ar, code, latitude, longitude) values
  ('11111111-1111-4111-8111-111111111111', 'بغداد', 'BGW', 33.3152, 44.3661),
  ('11111111-1111-4111-8111-222222222222', 'الأنبار', 'ANB', 33.4200, 43.3000)
on conflict (id) do nothing;

insert into public.iq_districts (id, governorate_id, name_ar, latitude, longitude) values
  ('22222222-2222-4222-8222-111111111111', '11111111-1111-4111-8111-111111111111',
   'الكرخ', 33.3200, 44.3600),
  ('22222222-2222-4222-8222-222222222222', '11111111-1111-4111-8111-222222222222',
   'الرمادي', 33.4200, 43.3000)
on conflict (id) do nothing;

insert into public.iq_sub_districts (id, district_id, name_ar, latitude, longitude) values
  ('33333333-3333-4333-8333-111111111111', '22222222-2222-4222-8222-111111111111',
   'المنصور', 33.3150, 44.3400)
on conflict (id) do nothing;

insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'actor@example.com'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'visible@example.com'),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'hidden@example.com'),
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'disabled@example.com'),
  ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'othergov@example.com'),
  ('ffffffff-ffff-4fff-8fff-ffffffffffff', 'nosaved@example.com')
on conflict (id) do nothing;

insert into public.profiles
  (id, username, full_name, display_name, avatar_url, is_nearby_visible, is_deactivated) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'actor_user', 'المستخدم الحالي', 'المستخدم الحالي', null, true, false),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'visible_user', 'ظاهر قريب', 'ظاهر قريب', null, true, false),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'hidden_user', 'مخفي الظهور', 'مخفي الظهور', null, false, false),
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'disabled_user', 'حساب معطّل', 'حساب معطّل', null, true, true),
  ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'othergov_user', 'قريب في محافظة أخرى', 'قريب في محافظة أخرى', null, true, false),
  ('ffffffff-ffff-4fff-8fff-ffffffffffff', 'nosaved_user', 'مستخدم نشط بلا موقع', 'مستخدم نشط بلا موقع', null, true, false)
on conflict (id) do update set
  username = excluded.username,
  display_name = excluded.display_name,
  is_nearby_visible = excluded.is_nearby_visible,
  is_deactivated = excluded.is_deactivated;

insert into public.user_nearby_locations
  (user_id, latitude, longitude, accuracy, governorate_id, district_id, sub_district_id) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 33.3150, 44.3500, 10, '11111111-1111-4111-8111-111111111111',
   '22222222-2222-4222-8222-111111111111', '33333333-3333-4333-8333-111111111111'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 33.3160, 44.3510, 12, '11111111-1111-4111-8111-111111111111',
   '22222222-2222-4222-8222-111111111111', '33333333-3333-4333-8333-111111111111'),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 33.3170, 44.3520, 12, '11111111-1111-4111-8111-111111111111',
   '22222222-2222-4222-8222-111111111111', '33333333-3333-4333-8333-111111111111'),
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 33.3180, 44.3530, 12, '11111111-1111-4111-8111-111111111111',
   '22222222-2222-4222-8222-111111111111', '33333333-3333-4333-8333-111111111111'),
  ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 33.4200, 43.3000, 12, '11111111-1111-4111-8111-222222222222',
   '22222222-2222-4222-8222-222222222222', null);

-- ---------------------------------------------------------------------
-- 3) مؤكد: مستخدم مصادق لديه موقع محفوظ — بلا 42702
-- ---------------------------------------------------------------------
do $$
declare
  v_count bigint;
begin
  perform set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
  set role authenticated;

  -- لا 42702 هنا: الاستعلام يستخدم filtered.id المؤهّلة بالكامل.
  select count(*) into v_count
  from public.aani_nearby_people_by_location(null, null, null, 200);
  reset role;

  if v_count <> 2 then
    raise exception 'ASSERT: the actor must see the visible user and the other governorate (got %)', v_count;
  end if;
  if exists (
    select 1 from public.aani_nearby_people_by_location(null, null, null, 200)
    where id in ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd')
  ) then
    raise exception 'ASSERT: self, hidden and deactivated users must be excluded';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 4) تصفية المحافظة/القضاء/الناحية
-- ---------------------------------------------------------------------
do $$
declare
  v_count bigint;
begin
  perform set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
  set role authenticated;

  select count(*) into v_count
  from public.aani_nearby_people_by_location('11111111-1111-4111-8111-111111111111', null, null, 200);
  reset role;
  if v_count <> 1 then
    raise exception 'ASSERT: the Baghdad filter must return only the visible user (got %)', v_count;
  end if;

  set role authenticated;
  select count(*) into v_count
  from public.aani_nearby_people_by_location(
    '11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-111111111111', null, 200);
  reset role;
  if v_count <> 1 then
    raise exception 'ASSERT: the Karkh district filter must return only the visible user (got %)', v_count;
  end if;

  set role authenticated;
  select count(*) into v_count
  from public.aani_nearby_people_by_location(
    '11111111-1111-4111-8111-111111111111',
    '22222222-2222-4222-8222-111111111111',
    '33333333-3333-4333-8333-111111111111', 200);
  reset role;
  if v_count <> 1 then
    raise exception 'ASSERT: the Al-Mansour sub-district filter must return only the visible user (got %)', v_count;
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 5) بلا موقع محفوظ: مستخدم مصادق نشط (لا حساب معطّل) → نتيجة فارغة
-- ---------------------------------------------------------------------
do $$
declare
  v_count bigint;
begin
  -- المستخدم نشط ومصادق ولا صف موقع له في user_nearby_locations.
  perform set_config('request.jwt.claim.sub', 'ffffffff-ffff-4fff-8fff-ffffffffffff', false);
  set role authenticated;
  select count(*) into v_count
  from public.aani_nearby_people_by_location(null, null, null, 200);
  reset role;

  if v_count <> 0 then
    raise exception 'ASSERT: an active actor without a saved location must get no rows (got %)', v_count;
  end if;
  if exists (
    select 1 from public.user_nearby_locations
    where user_id = 'ffffffff-ffff-4fff-8fff-ffffffffffff'
  ) then
    raise exception 'ASSERT: the no-saved-location actor must not have a location row';
  end if;
  if not exists (
    select 1 from public.profiles
    where id = 'ffffffff-ffff-4fff-8fff-ffffffffffff'
      and not coalesce(is_deactivated, false)
  ) then
    raise exception 'ASSERT: the no-saved-location actor must be an active account';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 6) بلا هوية مصادقة: نتيجة فارغة دون خطأ (والامتياز ممنوع عن anon أعلاه)
-- ---------------------------------------------------------------------
do $$
declare
  v_count bigint;
begin
  perform set_config('request.jwt.claim.sub', '', false);
  set role authenticated;
  select count(*) into v_count
  from public.aani_nearby_people_by_location(null, null, null, 200);
  reset role;

  if v_count <> 0 then
    raise exception 'ASSERT: a caller without an authenticated identity must get no rows (got %)', v_count;
  end if;
end
$$;

\echo 'aani_nearby_people_ambiguous_id: all assertions passed'
