-- أثباتات ترحيل 20280210000000: قائمة «اليوزرات» تعرض الأسماء المميزة الـ36
-- أولاً ثم الحجوزات الإدارية اليدوية من username_registry (ومنها mhmd إذا
-- كان مسجلاً)، مع عدّادات مستقلة ورفض غير المخوّل وبلا بيانات حساسة.
--
-- يُشغَّل على قاعدة CI مؤقتة بعد الترحيلات 20270314 و20271202 و20280203
-- و20280205 و20280210 (مرتين)، وبعد اختبار 20280203 السابق في الوظيفة نفسها.
-- لا يُشغَّل على الإنتاج.

set client_min_messages = warning;

-- =====================================================================
-- 0) تحضير حجوزات يدوية للاختبار (بلا مساس بأي صف قائم)
-- =====================================================================
do $$
declare
  v_registry public.username_registry%rowtype;
begin
  -- mhmd حجز إداري يدوي قائم (reserved، actor_kind=admin، سبب الحجز اليدوي).
  insert into public.username_registry
    (username, state, user_id, actor_kind, reason, reserved_until, created_at, updated_at)
  values
    ('mhmd', 'reserved', null, 'admin', 'حجز يدوي من الإدارة', null,
     now() - interval '2 hours', now() - interval '2 hours')
  on conflict (username) do nothing;

  select * into v_registry from public.username_registry where username = 'mhmd';
  if not found
     or v_registry.state <> 'reserved'
     or v_registry.user_id is not null
     or v_registry.actor_kind <> 'admin'
     or v_registry.reason <> 'حجز يدوي من الإدارة' then
    raise exception 'ASSERT: mhmd must be an admin manual reservation in the test registry (%)', v_registry;
  end if;

  -- حجز لاحق لاختبار ترتيب created_at ASC (الأحدث في النهاية).
  insert into public.username_registry
    (username, state, user_id, actor_kind, reason, reserved_until, created_at, updated_at)
  values
    ('mhmd_after', 'reserved', null, 'admin', 'حجز يدوي من الإدارة', null,
     now() - interval '1 hour', now() - interval '1 hour')
  on conflict (username) do nothing;

  -- صفوف يجب ألا تظهر كحجوزات يدوية: سبب مختلف، واسم محمي، وحجز غير إداري.
  insert into public.username_registry
    (username, state, user_id, actor_kind, reason, reserved_until, created_at, updated_at)
  values
    ('mhmd_other_reason', 'reserved', null, 'admin', 'سبب آخر لا يظهر', null,
     now() - interval '30 minutes', now() - interval '30 minutes'),
    ('mhmd_system', 'reserved', null, 'system', 'حجز يدوي من الإدارة', null,
     now() - interval '20 minutes', now() - interval '20 minutes')
  on conflict (username) do nothing;

  -- اسم محمي (google) حتى لو حمل شكل الحجز اليدوي لا يظهر في القائمة.
  insert into public.username_registry
    (username, state, user_id, actor_kind, reason, reserved_until, created_at, updated_at)
  values
    ('google', 'reserved', null, 'admin', 'حجز يدوي من الإدارة', null,
     now() - interval '10 minutes', now() - interval '10 minutes')
  on conflict (username) do nothing;
end $$;

-- القائمة المتوقعة للحجوزات اليدوية من السجل (يحسبها المالك قبل تبديل الدور).
drop table if exists public.aani_test_expected_manual;
create table public.aani_test_expected_manual (
  ordinality bigint not null,
  username text not null
);
grant select on public.aani_test_expected_manual to authenticated;

insert into public.aani_test_expected_manual (ordinality, username)
select
  row_number() over (order by registry.created_at asc, registry.username asc) as ordinality,
  registry.username
from public.username_registry as registry
where registry.state = 'reserved'
  and registry.actor_kind = 'admin'
  and registry.reason = 'حجز يدوي من الإدارة'
  and registry.user_id is null
  and registry.username <> all (public._aani_username_premium_names())
  and not public._aani_username_is_protected(registry.username);

-- قائمة الأسماء المميزة المتوقعة (دالة القوائم المخفية غير متاحة للعميل).
drop table if exists public.aani_test_expected_premium;
create table public.aani_test_expected_premium (
  ordinality integer not null,
  username text not null
);
grant select on public.aani_test_expected_premium to authenticated;
insert into public.aani_test_expected_premium (ordinality, username)
select ordinality::integer, name
from unnest(public._aani_username_premium_names()) with ordinality as p(name, ordinality);

do $$
begin
  if not exists (select 1 from public.aani_test_expected_manual where username = 'mhmd') then
    raise exception 'ASSERT: mhmd must be in the expected manual reservations list';
  end if;
  if exists (select 1 from public.aani_test_expected_manual where username in ('mhmd_other_reason', 'mhmd_system', 'google')) then
    raise exception 'ASSERT: non-manual or protected rows must not be in the expected manual list';
  end if;
end $$;

-- =====================================================================
-- 1) تعريف الدالة والصلاحيات: security definer + search_path فارغ + RBAC
-- =====================================================================
do $$
begin
  if not exists (
    select 1 from pg_proc p
    where p.oid = 'public.aani_admin_premium_usernames()'::regprocedure
      and p.prosecdef
      and exists (
        select 1 from unnest(coalesce(p.proconfig, array[]::text[])) as cfg(value)
        where cfg.value ~ '^search_path=(\"\"|''''|)$'
      )
  ) then
    raise exception 'ASSERT: the list RPC must be security definer with an empty search_path';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_admin_premium_usernames()', 'EXECUTE')
     or has_function_privilege('anon', 'public.aani_admin_premium_usernames()', 'EXECUTE') then
    raise exception 'ASSERT: only authenticated may execute the admin list RPC';
  end if;
end $$;

-- =====================================================================
-- 2) رفض غير المخوّل: لا صلاحية admin.users.manage
-- =====================================================================
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
set role authenticated;

do $$
declare
  v_rejected boolean := false;
begin
  begin
    perform public.aani_admin_premium_usernames();
  exception when insufficient_privilege then v_rejected := true;
  end;
  if not v_rejected then
    raise exception 'ASSERT: a user without admin.users.manage must not call the list RPC';
  end if;
end $$;

reset role;

-- =====================================================================
-- 3) المسؤول: premium أولاً ثم manual_reserved، والعدّادات، وmhmd ظاهر
-- =====================================================================
select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
set role authenticated;

do $$
declare
  v_result jsonb;
  v_rows jsonb;
  v_row jsonb;
  v_manual_row jsonb;
  v_expected_premium public.aani_test_expected_premium%rowtype;
  v_expected_manual_count integer;
  v_manual_index integer;
  v_granted integer := 0;
  v_total integer;
  v_available integer;
  v_expected public.aani_test_expected_manual%rowtype;
  v_seen_mhmd boolean := false;
  v_seen_mhmd_after boolean := false;
  v_index integer;
begin
  v_result := public.aani_admin_premium_usernames();
  if (v_result ->> 'ok') is distinct from 'true' then
    raise exception 'ASSERT: the admin list must succeed for an admin (%)', v_result;
  end if;

  v_rows := v_result -> 'rows';
  if not jsonb_typeof(v_rows) = 'array' then
    raise exception 'ASSERT: rows must be a JSON array';
  end if;

  -- الأسماء المميزة الـ36 أولاً بالترتيب الأصلي a-z ثم 0-9 وبالحقول الأربعة.
  if jsonb_array_length(v_rows) < 36 then
    raise exception 'ASSERT: the list must include the 36 premium names first (got %)', jsonb_array_length(v_rows);
  end if;
  for v_index in 0..35 loop
    v_row := v_rows -> v_index;
    select * into v_expected_premium from public.aani_test_expected_premium where ordinality = v_index + 1;
    if not found then
      raise exception 'ASSERT: missing expected premium row %', v_index + 1;
    end if;
    if (v_row ->> 'kind') is distinct from 'premium' then
      raise exception 'ASSERT: row % must be a premium row (%)', v_index, v_row;
    end if;
    if (v_row ->> 'username') is distinct from v_expected_premium.username then
      raise exception 'ASSERT: premium order changed at row % (expected %, got %)',
        v_index, v_expected_premium.username, v_row ->> 'username';
    end if;
    if (v_row - 'kind' - 'username' - 'granted' - 'ownerUsername') <> '{}'::jsonb then
      raise exception 'ASSERT: a premium row must expose only kind/username/granted/ownerUsername (%)', v_row;
    end if;
    if jsonb_typeof(v_row -> 'granted') <> 'boolean' then
      raise exception 'ASSERT: granted must be boolean (%)', v_row;
    end if;
    if (v_row ->> 'granted')::boolean then
      v_granted := v_granted + 1;
      if v_row -> 'ownerUsername' is null
         or jsonb_typeof(v_row -> 'ownerUsername') <> 'string'
         or (v_row ->> 'ownerUsername') = '' then
        raise exception 'ASSERT: a granted premium row must expose its owner username (%)', v_row;
      end if;
    else
      if (v_row -> 'ownerUsername') <> 'null'::jsonb then
        raise exception 'ASSERT: an ungranted premium row must expose ownerUsername null (%)', v_row;
      end if;
    end if;
  end loop;

  -- الحجوزات اليدوية بعدها مباشرة، بترتيب created_at ASC من السجل.
  select count(*) into v_expected_manual_count from public.aani_test_expected_manual;
  if jsonb_array_length(v_rows) <> 36 + v_expected_manual_count then
    raise exception 'ASSERT: rows must be 36 premium + % manual (got %)',
      v_expected_manual_count, jsonb_array_length(v_rows);
  end if;

  v_manual_index := 0;
  for v_manual_row in select e.row from jsonb_array_elements(v_rows) with ordinality as e(row, ord)
                      where ord > 36
  loop
    v_row := v_manual_row;
    v_manual_index := v_manual_index + 1;
    select * into v_expected from public.aani_test_expected_manual where ordinality = v_manual_index;
    if not found then
      raise exception 'ASSERT: missing expected manual row %', v_manual_index;
    end if;
    if (v_row ->> 'kind') is distinct from 'manual_reserved' then
      raise exception 'ASSERT: row after the 36 must be manual_reserved (%)', v_row;
    end if;
    if (v_row ->> 'username') is distinct from v_expected.username then
      raise exception 'ASSERT: manual rows must follow created_at ASC (expected %, got %)',
        v_expected.username, v_row ->> 'username';
    end if;
    if (v_row ->> 'granted')::boolean is not false
       or (v_row -> 'ownerUsername') <> 'null'::jsonb then
      raise exception 'ASSERT: a manual reservation must be ungranted without an owner (%)', v_row;
    end if;
    if (v_row - 'kind' - 'username' - 'granted' - 'ownerUsername') <> '{}'::jsonb then
      raise exception 'ASSERT: a manual row must expose only kind/username/granted/ownerUsername (%)', v_row;
    end if;
    if (v_row ->> 'username') = 'mhmd' then v_seen_mhmd := true; end if;
    if (v_row ->> 'username') = 'mhmd_after' then v_seen_mhmd_after := true; end if;
  end loop;

  if not v_seen_mhmd then
    raise exception 'ASSERT: mhmd manual reservation must appear in the admin list';
  end if;
  if not v_seen_mhmd_after then
    raise exception 'ASSERT: the newer manual reservation must appear after mhmd';
  end if;

  -- العدّادات: total = 36 + manual، granted = الممنوح من الأسماء المميزة فقط،
  -- available = 36 - granted. الحجز اليدوي لا يزيد الممنوحة.
  v_total := (v_result ->> 'total')::integer;
  v_available := (v_result ->> 'available')::integer;
  if v_total <> 36 + v_expected_manual_count then
    raise exception 'ASSERT: total must be 36 + manual count (got %)', v_total;
  end if;
  if (v_result ->> 'granted')::integer <> v_granted then
    raise exception 'ASSERT: granted must count premium granted rows only (expected %, got %)',
      v_granted, v_result ->> 'granted';
  end if;
  if v_available <> 36 - v_granted then
    raise exception 'ASSERT: available must be 36 - premium granted (expected %, got %)',
      36 - v_granted, v_available;
  end if;

  -- لا UUID ولا بريد ولا بيانات حساسة في الاستجابة.
  if v_result::text ~ '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' then
    raise exception 'ASSERT: the admin list must not expose any UUID';
  end if;
  if v_result::text like '%@%' then
    raise exception 'ASSERT: the admin list must not expose any email';
  end if;
end $$;

-- =====================================================================
-- 4) الحجز اليدوي لا يُمنح، والحجز المكرر يبقى مرفوضاً، والحجز الجديد
--    يظهر في آخر القائمة ويزيد الإجمالي بلا زيادة الممنوحة
-- =====================================================================
do $$
declare
  v_before jsonb;
  v_after jsonb;
  v_reserve jsonb;
  v_grant jsonb;
  v_last_row jsonb;
  v_manual_index integer;
begin
  v_before := public.aani_admin_premium_usernames();

  -- منح الاسم المحجوز يدوياً مرفوض (ليس من الأسماء المميزة).
  v_grant := public.aani_admin_grant_premium_username('mhmd', 'target_two');
  if (v_grant ->> 'ok') is distinct from 'false'
     or (v_grant ->> 'error') <> 'هذا الاسم ليس من الأسماء المميزة.' then
    raise exception 'ASSERT: a manual reservation must not be granted as premium (%)', v_grant;
  end if;

  -- الحجز المكرر لـmhmd يبقى مرفوضاً ولا يغيّر الصف.
  v_reserve := public.aani_admin_reserve_username('mhmd');
  if (v_reserve ->> 'ok') is distinct from 'false' then
    raise exception 'ASSERT: reserving mhmd again must be refused (%)', v_reserve;
  end if;

  -- حجز يدوي جديد عبر RPC: يظهر في آخر القائمة (أحدث created_at).
  v_reserve := public.aani_admin_reserve_username('mhmd_newest');
  if (v_reserve ->> 'ok') is distinct from 'true' then
    raise exception 'ASSERT: reserving a new manual username must succeed (%)', v_reserve;
  end if;

  v_after := public.aani_admin_premium_usernames();
  if (v_after ->> 'total')::integer <> (v_before ->> 'total')::integer + 1 then
    raise exception 'ASSERT: a new manual reservation must increase total by exactly one (% -> %)',
      v_before ->> 'total', v_after ->> 'total';
  end if;
  if (v_after ->> 'granted')::integer <> (v_before ->> 'granted')::integer
     or (v_after ->> 'available')::integer <> (v_before ->> 'available')::integer then
    raise exception 'ASSERT: a manual reservation must not change premium granted/available counters';
  end if;

  v_manual_index := jsonb_array_length(v_after -> 'rows');
  v_last_row := v_after -> 'rows' -> (v_manual_index - 1);
  if (v_last_row ->> 'kind') is distinct from 'manual_reserved'
     or (v_last_row ->> 'username') is distinct from 'mhmd_newest' then
    raise exception 'ASSERT: the newest manual reservation must be the last row (%)', v_last_row;
  end if;
end $$;

reset role;

-- =====================================================================
-- 5) السجل لم يُمسّ: mhmd بقي صفاً واحداً بحالته وسببه، والاسم الجديد صف واحد
-- =====================================================================
do $$
begin
  if (select count(*) from public.username_registry where username = 'mhmd') <> 1 then
    raise exception 'ASSERT: mhmd must keep exactly one registry row';
  end if;
  if (select state || ':' || actor_kind || ':' || reason || ':' || coalesce(user_id::text, '')
      from public.username_registry where username = 'mhmd')
     is distinct from 'reserved:admin:حجز يدوي من الإدارة:' then
    raise exception 'ASSERT: the mhmd manual reservation must not be changed by listing or duplicate refusal';
  end if;
  if (select count(*) from public.username_registry where username = 'mhmd_newest') <> 1
     or (select state from public.username_registry where username = 'mhmd_newest') <> 'reserved'
     or (select user_id from public.username_registry where username = 'mhmd_newest') is not null then
    raise exception 'ASSERT: the new manual reservation must persist as one reserved row without an owner';
  end if;
  if exists (select 1 from public.username_registry where username = 'mhmd' and state = 'claimed') then
    raise exception 'ASSERT: mhmd must not become claimed';
  end if;
end $$;
