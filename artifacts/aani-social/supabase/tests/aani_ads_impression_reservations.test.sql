-- =====================================================================
-- اختبار حجوزات الظهور (20280110000000): حجز ← عرض ← تثبيت (أو تحرير).
--
-- التشغيل (وظيفة aani-ads-impressions-sql في CI، على PostgreSQL مؤقت):
--   gifts_test_harness.sql                  (الأدوار وauth.uid() وprofiles)
--   -> harness/aani_ads_schema.sql          (فحص الإدارة وسجل التدقيق)
--   -> 20280109000000_aani_ads_settings.sql (الجداول والدوال الحقيقية)
--   -> 20280110000000_aani_ads_impression_reservations.sql (موضع الاختبار)
--   -> إعادة تطبيق ترحيل الحجوزات نفسه (idempotency)
--   -> هذا الملف
--
-- يثبت: السقف اليومي لا يُتجاوز، والمهلة دقيقتان، والحجز المنتهي لا يُحتسب،
-- ورفض حجز/تثبيت/تحرير مستخدم آخر، وتكرار التثبيت والتحرير بأمان، وعدم لمس
-- صفوف `shown`، وعدم تصادم `seq` بعد حذف أو فجوة، وبقاء احتساب العميل
-- القديم كما هو. التزامن الحقيقي بجلستين في aani_ads_reservations_concurrency.sh.
--
-- يعمل داخل معاملة ويُعيد التراجع؛ لا يغيّر بيانات دائمة.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- الحسابات: A وB مستخدمان عاديان (لا صفوف سابقة، والسقف يُضبط لكل مقطع).
-- ---------------------------------------------------------------------
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ads_a@test.local', '', now(), now(), now()),
  ('bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ads_b@test.local', '', now(), now(), now())
on conflict (id) do nothing;

insert into public.profiles (id, username, is_private) values
  ('aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', 'ads_a', false),
  ('bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb', 'ads_b', false)
on conflict (id) do nothing;

update public.aani_ads_settings set global_enabled = true where id = 1;
update public.aani_ads_placements
set enabled = true,
    max_ads_per_user_per_day = 3,
    insert_after_items = 3,
    min_interval_items = 2;
delete from public.aani_ads_impressions
where user_id in ('aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb');

-- ---------------------------------------------------------------------
-- 1) العقد والصلاحيات: الملكية من auth.uid() وحدها، وبلا وصول مباشر للجدول
-- ---------------------------------------------------------------------
do $$
declare
  v_oid regprocedure;
begin
  if to_regprocedure('public.aani_ads_reserve_impression(text,text)') is null
     or to_regprocedure('public.aani_ads_confirm_impression(uuid)') is null
     or to_regprocedure('public.aani_ads_cancel_impression(uuid)') is null then
    raise exception 'FAIL: the reservation functions are missing after the migration';
  end if;

  -- لا معامل مستخدم في أي دالة: العميل لا يمرّر هوية ولا يوثق بها.
  foreach v_oid in array array[
    'public.aani_ads_reserve_impression(text,text)'::regprocedure,
    'public.aani_ads_confirm_impression(uuid)'::regprocedure,
    'public.aani_ads_cancel_impression(uuid)'::regprocedure
  ] loop
    if pg_get_function_arguments(v_oid) like '%user%' then
      raise exception 'FAIL: % accepts a client-supplied user id', v_oid;
    end if;
    if not (select p.prosecdef from pg_proc p where p.oid = v_oid) then
      raise exception 'FAIL: % must be security definer', v_oid;
    end if;
    if coalesce((select p.proconfig::text from pg_proc p where p.oid = v_oid), '') not like '%search_path=%' then
      raise exception 'FAIL: % must pin an empty search_path', v_oid;
    end if;
    if not has_function_privilege('authenticated', v_oid, 'EXECUTE') then
      raise exception 'FAIL: authenticated must execute %', v_oid;
    end if;
    if has_function_privilege('anon', v_oid, 'EXECUTE') then
      raise exception 'FAIL: anon must not execute %', v_oid;
    end if;
  end loop;

  -- لا قراءة ولا كتابة مباشرة لجدول الظهور: كل شيء عبر الدوال.
  if has_table_privilege('authenticated', 'public.aani_ads_impressions', 'SELECT')
     or has_table_privilege('authenticated', 'public.aani_ads_impressions', 'INSERT')
     or has_table_privilege('authenticated', 'public.aani_ads_impressions', 'UPDATE')
     or has_table_privilege('authenticated', 'public.aani_ads_impressions', 'DELETE')
     or has_table_privilege('anon', 'public.aani_ads_impressions', 'SELECT') then
    raise exception 'FAIL: the impressions table must stay RPC-only';
  end if;

  -- العميل القديم ما زال يملك دالته، وتسلسلها لم يبقَ `عدد اليوم + 1`.
  if to_regprocedure('public.aani_ads_record_impression(text,text)') is null then
    raise exception 'FAIL: the legacy record function disappeared for old clients';
  end if;
  if pg_get_functiondef('public.aani_ads_record_impression(text,text)'::regprocedure) not like '%max(i.seq)%' then
    raise exception 'FAIL: the legacy record must use max(seq) + 1';
  end if;

  raise notice 'PASS: contract, grants, no client-supplied user id and the legacy sequence fix';
end $$;

-- ---------------------------------------------------------------------
-- 2) السقف اليومي: الحجز يُحتسب، والحجز التالي عند السقف يُرفض
-- ---------------------------------------------------------------------
do $$
declare
  v_first jsonb;
  v_second jsonb;
  v_count integer;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa"}', true);
  delete from public.aani_ads_impressions where user_id = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
  update public.aani_ads_placements set max_ads_per_user_per_day = 1 where placement = 'home_feed';

  v_first := public.aani_ads_reserve_impression('home_feed', 'gam');
  if (v_first ->> 'allowed')::boolean is not true then
    raise exception 'FAIL: the first reservation must be allowed: %', v_first;
  end if;
  if (v_first ->> 'used_today')::integer <> 1 or (v_first ->> 'remaining')::integer <> 0 then
    raise exception 'FAIL: used/remaining must be 1/0 at cap 1: %', v_first;
  end if;
  if (v_first ->> 'impression_id') is null then
    raise exception 'FAIL: an allowed reservation must return impression_id: %', v_first;
  end if;

  v_second := public.aani_ads_reserve_impression('home_feed', 'gam');
  if (v_second ->> 'allowed')::boolean is not false then
    raise exception 'FAIL: a second reservation at cap 1 must be denied: %', v_second;
  end if;
  if v_second ->> 'reason' <> 'daily_cap' then
    raise exception 'FAIL: the denial reason must be daily_cap: %', v_second;
  end if;

  select count(*) into v_count
  from public.aani_ads_impressions where user_id = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
  if v_count <> 1 then
    raise exception 'FAIL: the denied reservation must not create a row (rows=%)', v_count;
  end if;

  -- المفتاح العام والموضع يغلقان الحجز قبل أي صف.
  update public.aani_ads_settings set global_enabled = false where id = 1;
  v_second := public.aani_ads_reserve_impression('home_feed', 'gam');
  if v_second ->> 'reason' <> 'global_disabled' then
    raise exception 'FAIL: the global switch must deny the reservation: %', v_second;
  end if;
  update public.aani_ads_settings set global_enabled = true where id = 1;

  update public.aani_ads_placements set enabled = false where placement = 'reels';
  v_second := public.aani_ads_reserve_impression('reels', 'gam');
  if v_second ->> 'reason' <> 'placement_disabled' then
    raise exception 'FAIL: a disabled placement must deny the reservation: %', v_second;
  end if;
  update public.aani_ads_placements set enabled = true where placement = 'reels';

  raise notice 'PASS: the daily cap is enforced and a denied reservation creates no row';
end $$;

-- ---------------------------------------------------------------------
-- 3) المهلة: دقيقتان، والحجز المنتهي لا يُحتسب ويُحذف قبل العدّ
-- ---------------------------------------------------------------------
do $$
declare
  v_id uuid;
  v_reserved_at timestamptz;
  v_expires_at timestamptz;
  v_lifetime interval;
  v_result jsonb;
  v_count integer;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa"}', true);
  delete from public.aani_ads_impressions where user_id = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
  update public.aani_ads_placements set max_ads_per_user_per_day = 1 where placement = 'home_feed';

  v_result := public.aani_ads_reserve_impression('home_feed', 'gam');
  v_id := (v_result ->> 'impression_id')::uuid;

  select i.reserved_at, i.expires_at into v_reserved_at, v_expires_at
  from public.aani_ads_impressions i where i.id = v_id;
  v_lifetime := v_expires_at - v_reserved_at;
  if v_lifetime <> interval '2 minutes' then
    raise exception 'FAIL: the reservation lifetime must be 2 minutes, got %', v_lifetime;
  end if;
  if (select i.status from public.aani_ads_impressions i where i.id = v_id) <> 'reserved' then
    raise exception 'FAIL: a fresh reservation must start as reserved';
  end if;

  -- الحجز الساري يُحتسب: الثاني عند السقف 1 يُرفض.
  v_result := public.aani_ads_reserve_impression('home_feed', 'gam');
  if v_result ->> 'reason' <> 'daily_cap' then
    raise exception 'FAIL: an active reservation must count towards the cap: %', v_result;
  end if;

  -- انتهت المهلة: لا يُحتسب، ويُحذف قبل العدّ فلا يحجز مكاناً.
  update public.aani_ads_impressions
  set reserved_at = now() - interval '3 minutes',
      expires_at = now() - interval '1 minute'
  where id = v_id;

  v_result := public.aani_ads_reserve_impression('home_feed', 'gam');
  if (v_result ->> 'allowed')::boolean is not true then
    raise exception 'FAIL: an expired reservation must not block a new one: %', v_result;
  end if;
  if (v_result ->> 'used_today')::integer <> 1 then
    raise exception 'FAIL: an expired reservation must not be counted: %', v_result;
  end if;
  select count(*) into v_count
  from public.aani_ads_impressions
  where user_id = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa' and status = 'reserved';
  if v_count <> 1 then
    raise exception 'FAIL: the expired reservation must be deleted before counting (reserved=%)', v_count;
  end if;

  raise notice 'PASS: two-minute lifetime, expired reservations are excluded from the cap and deleted';
end $$;

-- ---------------------------------------------------------------------
-- 4) حجز مستخدم آخر: لا تثبيت ولا تحرير ولا استهلاك لحصته
-- ---------------------------------------------------------------------
do $$
declare
  v_id uuid;
  v_result jsonb;
  v_status text;
  v_owner uuid;
  v_count integer;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa"}', true);
  delete from public.aani_ads_impressions
  where user_id in ('aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb');
  update public.aani_ads_placements set max_ads_per_user_per_day = 3 where placement = 'home_feed';

  v_result := public.aani_ads_reserve_impression('home_feed', 'gam');
  v_id := (v_result ->> 'impression_id')::uuid;

  -- B يحاول تثبيت حجز A: مرفوض بلا تعديل.
  perform set_config('request.jwt.claims', '{"sub":"bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb"}', true);
  v_result := public.aani_ads_confirm_impression(v_id);
  if (v_result ->> 'confirmed')::boolean is not false then
    raise exception 'FAIL: another user must not confirm this reservation: %', v_result;
  end if;

  -- B يحاول تحرير حجز A: مرفوض بلا حذف.
  v_result := public.aani_ads_cancel_impression(v_id);
  if (v_result ->> 'cancelled')::boolean is not false then
    raise exception 'FAIL: another user must not cancel this reservation: %', v_result;
  end if;

  select i.status, i.user_id into v_status, v_owner
  from public.aani_ads_impressions i where i.id = v_id;
  if v_status is null then
    raise exception 'FAIL: the other user deleted the reservation';
  end if;
  if v_status <> 'reserved' or v_owner <> 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa' then
    raise exception 'FAIL: the reservation must stay reserved for its owner (status=% owner=%)', v_status, v_owner;
  end if;

  -- B لا يتأثر بحصة A: له احتساب مستقل.
  v_result := public.aani_ads_reserve_impression('home_feed', 'gam');
  if (v_result ->> 'allowed')::boolean is not true then
    raise exception 'FAIL: another user must keep its own allowance: %', v_result;
  end if;
  if (v_result ->> 'used_today')::integer <> 1 then
    raise exception 'FAIL: another user used_today must be 1: %', v_result;
  end if;
  select count(*) into v_count
  from public.aani_ads_impressions where user_id = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
  if v_count <> 1 then
    raise exception 'FAIL: another user must own exactly one reservation (rows=%)', v_count;
  end if;

  raise notice 'PASS: another user cannot confirm or cancel, and keeps a separate allowance';
end $$;

-- ---------------------------------------------------------------------
-- 5) تكرار التثبيت والتحرير: فعل متكرر آمن، والمنتهي و`shown` لا يُلمسان
-- ---------------------------------------------------------------------
do $$
declare
  v_id uuid;
  v_result jsonb;
  v_first_confirmed_at timestamptz;
  v_second_confirmed_at timestamptz;
  v_status text;
  v_count integer;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa"}', true);
  delete from public.aani_ads_impressions where user_id = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
  update public.aani_ads_placements set max_ads_per_user_per_day = 3 where placement = 'home_feed';

  -- تثبيت ثم تثبيت مرة أخرى: الثاني لا يُغيّر صفاً ظهر فعلاً.
  v_id := (public.aani_ads_reserve_impression('home_feed', 'gam') ->> 'impression_id')::uuid;
  v_result := public.aani_ads_confirm_impression(v_id);
  if (v_result ->> 'confirmed')::boolean is not true or (v_result ->> 'already')::boolean is not false then
    raise exception 'FAIL: the first confirm must be confirmed and not already: %', v_result;
  end if;
  select i.confirmed_at into v_first_confirmed_at
  from public.aani_ads_impressions i where i.id = v_id;

  v_result := public.aani_ads_confirm_impression(v_id);
  if (v_result ->> 'confirmed')::boolean is not true or (v_result ->> 'already')::boolean is not true then
    raise exception 'FAIL: a repeated confirm must be safe and report already: %', v_result;
  end if;
  select i.confirmed_at into v_second_confirmed_at
  from public.aani_ads_impressions i where i.id = v_id;
  if v_second_confirmed_at <> v_first_confirmed_at then
    raise exception 'FAIL: a repeated confirm must not rewrite the shown row';
  end if;
  select count(*) into v_count from public.aani_ads_impressions where id = v_id and status = 'shown';
  if v_count <> 1 then
    raise exception 'FAIL: a repeated confirm must not duplicate the shown row';
  end if;

  -- تحرير صف ظهر فعلاً: مرفوض ولا يحذفه.
  v_result := public.aani_ads_cancel_impression(v_id);
  if (v_result ->> 'cancelled')::boolean is not false then
    raise exception 'FAIL: a shown impression must not be cancelled: %', v_result;
  end if;
  select count(*) into v_count from public.aani_ads_impressions where id = v_id and status = 'shown';
  if v_count <> 1 then
    raise exception 'FAIL: the cancel deleted a shown impression';
  end if;

  -- تحرير مرتين لحجز لم يظهر: الأول يحرّر، والثاني لا يجد شيئاً.
  v_id := (public.aani_ads_reserve_impression('home_feed', 'gam') ->> 'impression_id')::uuid;
  v_result := public.aani_ads_cancel_impression(v_id);
  if (v_result ->> 'cancelled')::boolean is not true then
    raise exception 'FAIL: the first cancel of an active reservation must succeed: %', v_result;
  end if;
  v_result := public.aani_ads_cancel_impression(v_id);
  if (v_result ->> 'cancelled')::boolean is not false then
    raise exception 'FAIL: a repeated cancel must be safe and report false: %', v_result;
  end if;

  -- الحجز المنتهي: لا يُثبَّت ولا يُحرَّر، ولا يُحتسب على المستخدم.
  v_id := (public.aani_ads_reserve_impression('home_feed', 'gam') ->> 'impression_id')::uuid;
  update public.aani_ads_impressions
  set reserved_at = now() - interval '3 minutes',
      expires_at = now() - interval '1 minute'
  where id = v_id;

  v_result := public.aani_ads_confirm_impression(v_id);
  if (v_result ->> 'confirmed')::boolean is not false then
    raise exception 'FAIL: an expired reservation must not be confirmed: %', v_result;
  end if;
  select i.status into v_status from public.aani_ads_impressions i where i.id = v_id;
  if v_status <> 'reserved' then
    raise exception 'FAIL: a refused confirm must leave the expired row untouched (status=%)', v_status;
  end if;

  v_result := public.aani_ads_cancel_impression(v_id);
  if (v_result ->> 'cancelled')::boolean is not false then
    raise exception 'FAIL: an expired reservation must not be cancelled: %', v_result;
  end if;

  v_result := public.aani_ads_reserve_impression('home_feed', 'gam');
  if (v_result ->> 'allowed')::boolean is not true
     or (v_result ->> 'used_today')::integer <> 2 then
    raise exception 'FAIL: the expired row must not count (used_today must be 2): %', v_result;
  end if;

  raise notice 'PASS: repeat confirm/cancel are safe, shown and expired rows are never cancelled';
end $$;

-- ---------------------------------------------------------------------
-- 6) صفوف `shown` لا تُحذف ولا تُعدّل بأي مسار من الترحيل
-- ---------------------------------------------------------------------
do $$
declare
  v_ids uuid[];
  v_before integer;
  v_after integer;
  v_result jsonb;
  v_id uuid;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa"}', true);
  update public.aani_ads_placements set max_ads_per_user_per_day = 10 where placement = 'home_feed';

  select array_agg(i.id), count(*) into v_ids, v_before
  from public.aani_ads_impressions i
  where i.user_id = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa' and i.status = 'shown';
  if v_before = 0 then
    raise exception 'FAIL: the fixture needs at least one shown row';
  end if;

  -- صف ظهر فعلاً وله تاريخ انتهاء قديم (صف تاريخي): لا يُحذف مع الحجوزات المنتهية.
  update public.aani_ads_impressions
  set expires_at = now() - interval '1 hour'
  where id = any(v_ids);

  -- دورة كاملة: حجز، تحرير، وتسجيل ظهور من العميل القديم.
  v_id := (public.aani_ads_reserve_impression('home_feed', 'gam') ->> 'impression_id')::uuid;
  perform public.aani_ads_cancel_impression(v_id);
  v_result := public.aani_ads_record_impression('home_feed', 'gam');
  if (v_result ->> 'allowed')::boolean is not true then
    raise exception 'FAIL: the legacy record was denied after the cycles: %', v_result;
  end if;

  if exists (
    select 1 from unnest(v_ids) as kept(id)
    where not exists (
      select 1 from public.aani_ads_impressions i
      where i.id = kept.id and i.status = 'shown'
    )
  ) then
    raise exception 'FAIL: a shown row was deleted or its status changed';
  end if;

  select count(*) into v_after
  from public.aani_ads_impressions
  where id = any(v_ids) and status = 'shown';
  if v_after <> v_before then
    raise exception 'FAIL: shown rows must stay (before=% after=%)', v_before, v_after;
  end if;

  raise notice 'PASS: no code path deletes or modifies a shown impression';
end $$;

-- ---------------------------------------------------------------------
-- 7) تسلسل `seq`: لا تصادم بعد حذف صف أو فجوة، والقيد الفريد باقٍ
-- ---------------------------------------------------------------------
do $$
declare
  v_seqs integer[];
  v_unique integer;
  v_total integer;
  v_result jsonb;
  v_id uuid;
  v_rejected boolean;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa"}', true);
  delete from public.aani_ads_impressions
  where user_id = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa' and placement = 'home_feed';
  update public.aani_ads_placements set max_ads_per_user_per_day = 10 where placement = 'home_feed';

  -- ثلاثة ظهورات بالعميل القديم: seq = 1,2,3.
  perform public.aani_ads_record_impression('home_feed', 'gam');
  perform public.aani_ads_record_impression('home_feed', 'gam');
  perform public.aani_ads_record_impression('home_feed', 'gam');

  -- فجوة: حذف الصف الأوسط (صف قديم محذوف/حجز محرَّر سابقاً).
  -- النسخة القديمة كانت ستُدرج seq = عدد اليوم + 1 = 3 → تصادم مع الصف 3.
  delete from public.aani_ads_impressions
  where user_id = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa'
    and placement = 'home_feed'
    and seq = 2;

  v_result := public.aani_ads_record_impression('home_feed', 'gam');
  if (v_result ->> 'allowed')::boolean is not true then
    raise exception 'FAIL: the legacy record must not conflict after a gap: %', v_result;
  end if;

  select array_agg(i.seq order by i.seq), count(*), count(distinct i.seq)
  into v_seqs, v_total, v_unique
  from public.aani_ads_impressions i
  where i.user_id = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa' and i.placement = 'home_feed';
  if v_seqs <> array[1, 3, 4] then
    raise exception 'FAIL: expected seq {1,3,4} after the gap, got %', v_seqs;
  end if;
  if v_unique <> v_total then
    raise exception 'FAIL: seq values must be unique (total=% unique=%)', v_total, v_unique;
  end if;

  -- بعد تحرير حجز: لا تصادم. مهلة الحجز تُحذف فتنقص max، فالحجز التالي يأخذ
  -- الرقم التالي لـmax بلا تكرار للصفوف الموجودة (لا يُعاد استخدام صف قائم).
  v_id := (public.aani_ads_reserve_impression('home_feed', 'gam') ->> 'impression_id')::uuid;
  if (select i.seq from public.aani_ads_impressions i where i.id = v_id) <> 5 then
    raise exception 'FAIL: the reservation must take seq 5 after max(seq) = 4';
  end if;
  perform public.aani_ads_cancel_impression(v_id);

  v_id := (public.aani_ads_reserve_impression('home_feed', 'gam') ->> 'impression_id')::uuid;
  if (select count(*) from public.aani_ads_impressions i where i.id = v_id) <> 1 then
    raise exception 'FAIL: the reservation after a release must be inserted once';
  end if;
  if (select i.seq from public.aani_ads_impressions i where i.id = v_id) <> 5 then
    raise exception 'FAIL: a released reservation must not leave a seq conflict (expected 5)';
  end if;
  perform public.aani_ads_confirm_impression(v_id);

  v_result := public.aani_ads_record_impression('home_feed', 'gam');
  if (v_result ->> 'allowed')::boolean is not true then
    raise exception 'FAIL: the legacy record was denied after the release cycles: %', v_result;
  end if;
  select array_agg(i.seq order by i.seq) into v_seqs
  from public.aani_ads_impressions i
  where i.user_id = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa' and i.placement = 'home_feed';
  if v_seqs <> array[1, 3, 4, 5, 6] then
    raise exception 'FAIL: expected seq {1,3,4,5,6}, got %', v_seqs;
  end if;

  -- القيد الفريد ما زال قائماً: إدراج seq مكرر يُرفض.
  v_rejected := false;
  begin
    insert into public.aani_ads_impressions (user_id, placement, impression_day, seq, provider)
    values ('aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', 'home_feed', public.aani_ads_day(), 6, 'gam');
    raise exception 'FAIL: a duplicate seq was accepted';
  exception when unique_violation then
    v_rejected := true;
  end;
  if not v_rejected then
    raise exception 'FAIL: the unique (user, placement, day, seq) key is missing';
  end if;

  raise notice 'PASS: seq follows max(seq) + 1 after gaps and releases, and stays unique';
end $$;

-- ---------------------------------------------------------------------
-- 8) العميل القديم: نفس الاحتساب ونفس السقف ونفس المفاتيح
-- ---------------------------------------------------------------------
do $$
declare
  v_result jsonb;
  v_seqs integer[];
begin
  perform set_config('request.jwt.claims', '{"sub":"bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb"}', true);
  delete from public.aani_ads_impressions
  where user_id = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb' and placement = 'reels';
  update public.aani_ads_placements set max_ads_per_user_per_day = 3 where placement = 'reels';

  v_result := public.aani_ads_record_impression('reels', 'gam');
  if (v_result ->> 'allowed')::boolean is not true
     or (v_result ->> 'shown_today')::integer <> 1
     or (v_result ->> 'remaining')::integer <> 2 then
    raise exception 'FAIL: the legacy first record must report 1/2: %', v_result;
  end if;

  perform public.aani_ads_record_impression('reels', 'gam');
  v_result := public.aani_ads_record_impression('reels', 'gam');
  if (v_result ->> 'shown_today')::integer <> 3 or (v_result ->> 'remaining')::integer <> 0 then
    raise exception 'FAIL: the legacy third record must report 3/0: %', v_result;
  end if;

  v_result := public.aani_ads_record_impression('reels', 'gam');
  if (v_result ->> 'allowed')::boolean is not false
     or v_result ->> 'reason' <> 'daily_cap'
     or (v_result ->> 'remaining')::integer <> 0 then
    raise exception 'FAIL: the legacy cap must still deny at 3: %', v_result;
  end if;

  select array_agg(i.seq order by i.seq) into v_seqs
  from public.aani_ads_impressions i
  where i.user_id = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb' and i.placement = 'reels';
  if v_seqs <> array[1, 2, 3] then
    raise exception 'FAIL: the legacy client must keep seq 1,2,3 without the fix failing: %', v_seqs;
  end if;

  raise notice 'PASS: the legacy client keeps the same counting, cap and response keys';
end $$;

-- ---------------------------------------------------------------------
-- 9) `aani_ads_client_config`: used_today = المثبّت + الحجوزات السارية فقط
-- ---------------------------------------------------------------------
do $$
declare
  v_used integer;
  v_server jsonb;
  v_id uuid;
  v_due uuid;
begin
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa"}', true);
  delete from public.aani_ads_impressions
  where user_id = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa' and placement = 'home_feed';
  update public.aani_ads_placements set max_ads_per_user_per_day = 3 where placement = 'home_feed';

  -- بلا صفوف: صفر.
  v_used := (public.aani_ads_client_config() #>> '{placements,home_feed,used_today}')::integer;
  if v_used <> 0 then
    raise exception 'FAIL: used_today must start at 0, got %', v_used;
  end if;

  -- حجز سارٍ: يُحتسب لأنه يحتل مكاناً في السقف.
  v_id := (public.aani_ads_reserve_impression('home_feed', 'gam') ->> 'impression_id')::uuid;
  v_used := (public.aani_ads_client_config() #>> '{placements,home_feed,used_today}')::integer;
  if v_used <> 1 then
    raise exception 'FAIL: an active reservation must be counted once, got %', v_used;
  end if;

  -- ظهور مثبّت: يبقى 1 (لا يُحتسب مرتين).
  perform public.aani_ads_confirm_impression(v_id);
  v_used := (public.aani_ads_client_config() #>> '{placements,home_feed,used_today}')::integer;
  if v_used <> 1 then
    raise exception 'FAIL: the shown impression must be counted once, got %', v_used;
  end if;

  -- ظهور مثبّت + حجز سارٍ: 2.
  v_id := (public.aani_ads_reserve_impression('home_feed', 'gam') ->> 'impression_id')::uuid;
  v_used := (public.aani_ads_client_config() #>> '{placements,home_feed,used_today}')::integer;
  if v_used <> 2 then
    raise exception 'FAIL: shown + active reservation must be 2, got %', v_used;
  end if;

  -- الحجز المنتهي لا يُحتسب: 1.
  update public.aani_ads_impressions
  set reserved_at = now() - interval '3 minutes',
      expires_at = now() - interval '1 minute'
  where id = v_id;
  v_used := (public.aani_ads_client_config() #>> '{placements,home_feed,used_today}')::integer;
  if v_used <> 1 then
    raise exception 'FAIL: an expired reservation must not be counted, got %', v_used;
  end if;

  -- المحرَّر لا يُحتسب: يُحجز (فتُحذف المنتهية) ثم يُحرَّر فيعود 1.
  v_due := (public.aani_ads_reserve_impression('home_feed', 'gam') ->> 'impression_id')::uuid;
  v_used := (public.aani_ads_client_config() #>> '{placements,home_feed,used_today}')::integer;
  if v_used <> 2 then
    raise exception 'FAIL: the replacement reservation must be counted, got %', v_used;
  end if;
  perform public.aani_ads_cancel_impression(v_due);
  v_used := (public.aani_ads_client_config() #>> '{placements,home_feed,used_today}')::integer;
  if v_used <> 1 then
    raise exception 'FAIL: a released reservation must not be counted, got %', v_used;
  end if;

  -- التوافق مع عدّ السقف: العميل والخادم يتفقان (المثبّت + الساري).
  v_id := (public.aani_ads_reserve_impression('home_feed', 'gam') ->> 'impression_id')::uuid;
  v_server := public.aani_ads_reserve_impression('home_feed', 'gam');
  if (v_server ->> 'allowed')::boolean is not true then
    raise exception 'FAIL: the cap 3 must still allow the third slot: %', v_server;
  end if;
  v_used := (public.aani_ads_client_config() #>> '{placements,home_feed,used_today}')::integer;
  if v_used <> (v_server ->> 'used_today')::integer then
    raise exception 'FAIL: the client used_today (%) must match the server cap (%)',
      v_used, v_server ->> 'used_today';
  end if;

  -- السقف لا يُتجاوز: صف واحد مثبّت وسقف 1.
  perform public.aani_ads_cancel_impression((v_server ->> 'impression_id')::uuid);
  perform public.aani_ads_cancel_impression(v_id);
  update public.aani_ads_placements set max_ads_per_user_per_day = 1 where placement = 'home_feed';
  v_used := (public.aani_ads_client_config() #>> '{placements,home_feed,used_today}')::integer;
  if v_used <> 1 then
    raise exception 'FAIL: used_today must be exactly the shown impression, got %', v_used;
  end if;
  v_server := public.aani_ads_reserve_impression('home_feed', 'gam');
  if (v_server ->> 'allowed')::boolean is not false or v_server ->> 'reason' <> 'daily_cap' then
    raise exception 'FAIL: the daily cap must still deny the extra slot: %', v_server;
  end if;

  raise notice 'PASS: used_today counts shown and active reservations only, never exceeds the cap';
end $$;

rollback;
