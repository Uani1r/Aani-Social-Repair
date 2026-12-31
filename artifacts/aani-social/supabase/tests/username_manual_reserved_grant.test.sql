-- أثباتات ترحيل 20280212000000: منح الحجز الإداري اليدوي الموثّق من قسم اليوزرات.
-- يُشغَّل على قاعدة CI مؤقتة بعد ترحيلات 20270314 و20271202 و20280203 و20280205
-- و20280210 ثم 20280212000000 (مرتين). لا يُشغَّل على الإنتاج.

set client_min_messages = warning;

-- =====================================================================
-- 0) تحضير: حجز يدوي حقيقي موثّق، وحجز مزعوم بلا تاريخ، واسم محمي بتاريخ
-- =====================================================================
-- حسابات مستهدفة خاصة بهذا الاختبار (لا تعتمد على حالة تركتها اختبارات
-- سابقة في المهمة نفسها: أسماء المستهدفين هناك قد تكون مُنحت اسماً مميزاً).
insert into auth.users (id, email) values
  ('f0000000-0001-4000-8000-000000000001', 'mg_target_one@example.com'),
  ('f0000000-0001-4000-8000-000000000002', 'mg_target_two@example.com'),
  ('f0000000-0001-4000-8000-000000000003', 'mg_target_three@example.com'),
  ('f0000000-0001-4000-8000-000000000004', 'mg_target_four@example.com')
on conflict (id) do nothing;
insert into public.profiles (id, username, full_name, created_at) values
  ('f0000000-0001-4000-8000-000000000001', 'mg_target_one', 'Manual Target One', now() - interval '4 days'),
  ('f0000000-0001-4000-8000-000000000002', 'mg_target_two', 'Manual Target Two', now() - interval '3 days'),
  ('f0000000-0001-4000-8000-000000000003', 'mg_target_three', 'Manual Target Three', now() - interval '2 days'),
  ('f0000000-0001-4000-8000-000000000004', 'mg_target_four', 'Manual Target Four', now() - interval '1 day')
on conflict (id) do update set username = excluded.username;

insert into public.username_registry
  (username, state, user_id, actor_id, actor_kind, reason, reserved_until, created_at, updated_at)
values
  ('manualgrant', 'reserved', null, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'admin',
   'حجز يدوي من الإدارة', null, now() - interval '30 minutes', now() - interval '30 minutes'),
  ('fakegrant', 'reserved', null, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'admin',
   'حجز يدوي من الإدارة', null, now() - interval '20 minutes', now() - interval '20 minutes'),
  ('google', 'reserved', null, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'admin',
   'حجز يدوي من الإدارة', null, now() - interval '10 minutes', now() - interval '10 minutes')
on conflict (username) do update
  set state = excluded.state,
      user_id = null,
      actor_id = excluded.actor_id,
      actor_kind = excluded.actor_kind,
      reason = excluded.reason,
      reserved_until = null;

delete from public.username_registry_audit
where username in ('manualgrant', 'fakegrant', 'google');

-- الحجز الحقيقي والتسمية المحمية: آخر حدث = الانتقال إلى reserved بواسطة admin
-- بالسبب نفسه وبنفس الجهة الإدارية.
insert into public.username_registry_audit
  (username, previous_state, new_state, actor_id, actor_kind, reason)
values
  ('manualgrant', 'available', 'reserved', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'admin',
   'حجز يدوي من الإدارة'),
  ('google', 'available', 'reserved', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'admin',
   'حجز يدوي من الإدارة');

-- fakegrant: سجل بلا حدث تاريخي يطابق الحجز ⇒ ليس حجزاً يدوياً مثبتاً.
insert into public.username_registry_audit
  (username, previous_state, new_state, actor_id, actor_kind, reason)
values
  ('fakegrant', 'available', 'reserved', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'admin',
   'سبب آخر');

do $$
begin
  if not public._aani_username_manual_reservation_grantable('manualgrant') then
    raise exception 'ASSERT: the proven manual reservation must be grantable';
  end if;
  if public._aani_username_manual_reservation_grantable('fakegrant') then
    raise exception 'ASSERT: a reservation without the matching audit history must not be grantable';
  end if;
  if public._aani_username_manual_reservation_grantable('google') then
    raise exception 'ASSERT: a protected name must not be a manual reservation';
  end if;
  if public._aani_username_manual_reservation_grantable('a') then
    raise exception 'ASSERT: a premium name must not be a manual reservation';
  end if;
  if public._aani_username_manual_reservation_grantable('neverreserved') then
    raise exception 'ASSERT: an unreserved name must not be grantable';
  end if;
end $$;

-- =====================================================================
-- 1) القائمة قبل المنح: الحجز المثبت ظاهر (غير ممنوح)، والمزعوم والمحمي غائبان
-- =====================================================================
select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
set role authenticated;

do $$
declare
  v_before jsonb := public.aani_admin_premium_usernames();
  v_rows jsonb := v_before -> 'rows';
  v_row jsonb;
  v_seen boolean := false;
begin
  for v_row in select e.row from jsonb_array_elements(v_rows) with ordinality as e(row, ord) where ord > 36
  loop
    if (v_row ->> 'username') = 'manualgrant' then
      v_seen := true;
      if (v_row ->> 'kind') is distinct from 'manual_reserved'
         or (v_row ->> 'granted')::boolean is not false
         or (v_row -> 'ownerUsername') <> 'null'::jsonb then
        raise exception 'ASSERT: the ungranted manual reservation row is malformed (%)', v_row;
      end if;
    end if;
    if (v_row ->> 'username') in ('fakegrant', 'google') then
      raise exception 'ASSERT: unproven or protected reservation must not be listed (%)', v_row;
    end if;
  end loop;
  if not v_seen then
    raise exception 'ASSERT: the proven manual reservation must be listed';
  end if;
end $$;

-- =====================================================================
-- 2) الرفض: غير المخوّل، والمزعوم، والمحمي، والاسم العادي غير المحجوز
-- =====================================================================
reset role;
select set_config('request.jwt.claim.sub', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', false);
set role authenticated;

do $$
declare
  v_rejected boolean := false;
begin
  begin
    perform public.aani_admin_grant_premium_username('manualgrant', 'mg_target_two');
  exception when insufficient_privilege then v_rejected := true;
  end;
  if not v_rejected then
    raise exception 'ASSERT: a user without admin.users.manage must not grant';
  end if;
end $$;

reset role;
select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
set role authenticated;

do $$
declare
  v_result jsonb;
begin
  -- حجز مزعوم بلا تاريخ مطابق.
  v_result := public.aani_admin_grant_premium_username('fakegrant', 'mg_target_two');
  if (v_result ->> 'ok') is distinct from 'false' then
    raise exception 'ASSERT: granting an unproven reservation must be refused (%)', v_result;
  end if;

  -- اسم محمي (google) محجوز إدارياً بتاريخ: يبقى مرفوضاً.
  v_result := public.aani_admin_grant_premium_username('google', 'mg_target_two');
  if (v_result ->> 'ok') is distinct from 'false' then
    raise exception 'ASSERT: a protected name must stay refused (%)', v_result;
  end if;

  -- اسم عادي غير محجوز إدارياً.
  v_result := public.aani_admin_grant_premium_username('plainname', 'mg_target_two');
  if (v_result ->> 'ok') is distinct from 'false' then
    raise exception 'ASSERT: a plain name must not be granted by the manual path (%)', v_result;
  end if;
end $$;

-- السجل والتدقيق لا يتغيران بالرفض (يُقرآن بصلاحية المالك: لا وصول مباشر للعميل).
reset role;

do $$
declare
  v_google_audit bigint;
begin
  if (select state from public.username_registry where username = 'fakegrant') <> 'reserved' then
    raise exception 'ASSERT: a refused grant must not touch the registry row';
  end if;
  select max(id) into v_google_audit
  from public.username_registry_audit where username = 'google';
  if (select state from public.username_registry where username = 'google') <> 'reserved' then
    raise exception 'ASSERT: the protected name must not be granted (%)', v_google_audit;
  end if;
  if (select count(*) from public.username_registry_audit where username = 'plainname') <> 0 then
    raise exception 'ASSERT: a refused plain name must not be audited';
  end if;
end $$;

select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
set role authenticated;

-- =====================================================================
-- 3) المنح الناجح: الحجز اليدوي يُمنح، العدّادات لا تتغيّر، والقائمة تُظهر المالك
-- =====================================================================
do $$
declare
  v_before jsonb := public.aani_admin_premium_usernames();
  v_result jsonb;
  v_after jsonb;
  v_row jsonb;
  v_found boolean := false;
begin
  v_result := public.aani_admin_grant_premium_username('manualgrant', 'mg_target_two');
  if (v_result ->> 'ok') is distinct from 'true' then
    raise exception 'ASSERT: granting the proven manual reservation must succeed (%)', v_result;
  end if;
  if (v_result ->> 'changed')::boolean is not true then
    raise exception 'ASSERT: the first manual grant must report changed=true (%)', v_result;
  end if;
  if (v_result ->> 'username') is distinct from 'manualgrant' then
    raise exception 'ASSERT: the grant must return the granted name (%)', v_result;
  end if;

  -- idempotent: إعادة المنح للمالك نفسه (باسمه الحالي بعد المنح) لا تغيّر ولا
  -- تضيف تدقيقاً جديداً. الطلب بالاسم القديم لم يبق له حساب ⇒ رفض عادي.
  v_result := public.aani_admin_grant_premium_username('manualgrant', 'manualgrant');
  if (v_result ->> 'ok') is distinct from 'true' or (v_result ->> 'changed')::boolean is not false then
    raise exception 'ASSERT: regranting to the same owner must be idempotent (%)', v_result;
  end if;
  v_result := public.aani_admin_grant_premium_username('manualgrant', 'mg_target_two');
  if (v_result ->> 'ok') is distinct from 'false' then
    raise exception 'ASSERT: the renamed-away username is no longer an account (%)', v_result;
  end if;

  v_after := public.aani_admin_premium_usernames();
  if (v_after ->> 'total')::integer <> (v_before ->> 'total')::integer then
    raise exception 'ASSERT: granting a manual reservation must not change total';
  end if;
  if (v_after ->> 'granted')::integer <> (v_before ->> 'granted')::integer
     or (v_after ->> 'available')::integer <> (v_before ->> 'available')::integer then
    raise exception 'ASSERT: granting a manual reservation must not change premium granted/available';
  end if;

  for v_row in select e.row from jsonb_array_elements(v_after -> 'rows') with ordinality as e(row, ord) where ord > 36
  loop
    if (v_row ->> 'username') = 'manualgrant' then
      v_found := true;
      if (v_row ->> 'kind') is distinct from 'manual_reserved'
         or (v_row ->> 'granted')::boolean is not true
         or (v_row ->> 'ownerUsername') is distinct from 'manualgrant' then
        raise exception 'ASSERT: the granted manual row must expose granted=true and its owner current username (%)', v_row;
      end if;
      if (v_row - 'kind' - 'username' - 'granted' - 'ownerUsername') <> '{}'::jsonb then
        raise exception 'ASSERT: a granted manual row must expose only the four fields (%)', v_row;
      end if;
    end if;
  end loop;
  if not v_found then
    raise exception 'ASSERT: the granted manual reservation must stay in the list';
  end if;
end $$;

-- =====================================================================
-- 4) الاسم المملوك لحساب آخر مرفوض، والحساب الذي يملك اسماً مميزاً آخر مرفوض
-- =====================================================================
reset role;

insert into public.username_registry
  (username, state, user_id, actor_id, actor_kind, reason, reserved_until, created_at, updated_at)
values
  ('manualowned', 'reserved', null, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'admin',
   'حجز يدوي من الإدارة', null, now() - interval '5 minutes', now() - interval '5 minutes')
on conflict (username) do update
  set state = 'reserved', user_id = null, actor_id = excluded.actor_id, actor_kind = 'admin',
      reason = excluded.reason, reserved_until = null;

delete from public.username_registry_audit where username = 'manualowned';
insert into public.username_registry_audit
  (username, previous_state, new_state, actor_id, actor_kind, reason)
values
  ('manualowned', 'available', 'reserved', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'admin',
   'حجز يدوي من الإدارة');

-- حجز ثانٍ يُمنح لحساب يملك اسماً مميزاً.
insert into public.username_registry
  (username, state, user_id, actor_id, actor_kind, reason, reserved_until, created_at, updated_at)
values
  ('manualpremium', 'reserved', null, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'admin',
   'حجز يدوي من الإدارة', null, now() - interval '4 minutes', now() - interval '4 minutes')
on conflict (username) do update
  set state = 'reserved', user_id = null, actor_id = excluded.actor_id, actor_kind = 'admin',
      reason = excluded.reason, reserved_until = null;
delete from public.username_registry_audit where username = 'manualpremium';
insert into public.username_registry_audit
  (username, previous_state, new_state, actor_id, actor_kind, reason)
values
  ('manualpremium', 'available', 'reserved', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'admin',
   'حجز يدوي من الإدارة');

-- حساب mg_target_three يحمل الاسم 'manualowned' فعلاً مع سلسلة إثبات مالك
-- صحيحة (حجز يدوي موثّق ثم مطالبة مباشرة منه)، فيصبح الاسم مملوكاً لحساب آخر
-- غير الحساب المستهدف. يُحذف صف الحجز أولاً لأن حارس أسماء profiles يمنع
-- المطالبة باسم reserved، ثم يُبنى الصف والتاريخ من جديد.
delete from public.username_registry_audit where username = 'manualowned';
delete from public.username_registry where username = 'manualowned';

update public.profiles
set username = 'manualowned'
where id = 'f0000000-0001-4000-8000-000000000003';

delete from public.username_registry_audit where username = 'manualowned';
update public.username_registry
set state = 'claimed',
    user_id = 'f0000000-0001-4000-8000-000000000003',
    actor_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    actor_kind = 'admin',
    reason = 'منح اسم مستخدم مميز',
    reserved_until = null,
    updated_at = now()
where username = 'manualowned';
insert into public.username_registry_audit
  (username, previous_state, new_state, new_user_id, actor_id, actor_kind, reason)
values
  ('manualowned', 'available', 'reserved', null, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'admin',
   'حجز يدوي من الإدارة'),
  ('manualowned', 'reserved', 'claimed', 'f0000000-0001-4000-8000-000000000003',
   'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'admin', 'منح حجز إداري يدوي');

-- mg_target_one يملك اسماً مميزاً (أول اسم مميز غير مملوك) لاختبار رفض منح
-- الحجز اليدوي لحساب يملك اسماً مميزاً آخر.
do $$
declare
  v_premium text;
begin
  select names.name into v_premium
  from unnest(public._aani_username_premium_names()) as names(name)
  where not exists (select 1 from public.profiles as p where p.username = names.name)
    and not exists (
      select 1 from public.username_registry as registry
      where registry.username = names.name and registry.state = 'claimed'
    )
  order by names.name
  limit 1;
  if v_premium is null then
    raise exception 'ASSERT: no free premium name to build the fixture';
  end if;
  -- صف الاسم المميز reserved في السجل، وحارس profiles يمنع المطالبة باسم محجوز،
  -- فيُحذف الصف ثم يُنشئه مشغّل المزامنة claimed للمالك الجديد.
  delete from public.username_registry_audit where username = v_premium;
  delete from public.username_registry where username = v_premium;
  update public.profiles
  set username = v_premium
  where id = 'f0000000-0001-4000-8000-000000000001';
  perform set_config('test.mg_premium_name', v_premium, false);
end $$;

select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
set role authenticated;

do $$
declare
  v_result jsonb;
begin
  v_result := public.aani_admin_grant_premium_username('manualowned', 'mg_target_four');
  if (v_result ->> 'ok') is distinct from 'false' then
    raise exception 'ASSERT: a manual reservation owned by another account must be refused (%)', v_result;
  end if;
  if (v_result ->> 'error') is distinct from 'هذا الاسم المميز ممنوح لحساب آخر.' then
    raise exception 'ASSERT: the refusal must report the other owner (%)', v_result;
  end if;
  if not exists (
    select 1
    from public.profiles
    where id = 'f0000000-0001-4000-8000-000000000004'
      and username = 'mg_target_four'
  ) then
    raise exception 'ASSERT: refusing the grant must not change mg_target_four username';
  end if;

  -- mg_target_one يملك اسماً مميزاً ثم يُطلب منحه حجزاً يدوياً.
  v_result := public.aani_admin_grant_premium_username(
    'manualpremium', current_setting('test.mg_premium_name')
  );
  if (v_result ->> 'ok') is distinct from 'false' then
    raise exception 'ASSERT: an account owning another premium name must be refused (%)', v_result;
  end if;
  if (v_result ->> 'error') is distinct from 'هذا الحساب يملك اسماً مميزاً آخر.' then
    raise exception 'ASSERT: the refusal must name the other premium name (%)', v_result;
  end if;
end $$;

reset role;

-- =====================================================================
-- 5) سجل الحجز اليدوي الذي أُتيح لاحقاً لا يُعرض حجزاً يدوياً صالحاً
-- =====================================================================
delete from public.username_registry_audit where username = 'manualreleased';
insert into public.username_registry
  (username, state, user_id, actor_id, actor_kind, reason, reserved_until, created_at, updated_at)
values
  ('manualreleased', 'available', null, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'admin',
   'حجز يدوي من الإدارة', null, now() - interval '3 minutes', now() - interval '3 minutes')
on conflict (username) do update
  set state = 'available', user_id = null, actor_kind = 'admin', reason = excluded.reason;
insert into public.username_registry_audit
  (username, previous_state, new_state, actor_id, actor_kind, reason)
values
  ('manualreleased', null, 'reserved', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'admin',
   'حجز يدوي من الإدارة'),
  ('manualreleased', 'reserved', 'available', null, 'system', 'username released by rename');

do $$
begin
  if public._aani_username_manual_reservation_grantable('manualreleased') then
    raise exception 'ASSERT: a released reservation must not be listed or granted as manual';
  end if;
end $$;

select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
set role authenticated;

do $$
declare
  v_list jsonb := public.aani_admin_premium_usernames();
  v_row jsonb;
begin
  for v_row in select e.row from jsonb_array_elements(v_list -> 'rows') with ordinality as e(row, ord) where ord > 36
  loop
    if (v_row ->> 'username') = 'manualreleased' then
      raise exception 'ASSERT: a released reservation must not appear as manual (%)', v_row;
    end if;
  end loop;
end $$;

reset role;

-- =====================================================================
-- 6) لا مساس بالقوائم المحمية ولا بالأسماء المميزة الـ36
-- =====================================================================
do $$
begin
  if cardinality(public._aani_username_premium_names()) <> 36 then
    raise exception 'ASSERT: the premium list must stay exactly 36 names';
  end if;
  if has_function_privilege('authenticated', 'public._aani_username_manual_reservation_grantable(text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public._aani_username_manual_reservation_owner(text)', 'EXECUTE') then
    raise exception 'ASSERT: the manual reservation helpers must not be client-callable';
  end if;
end $$;

-- =====================================================================
-- 7) رفض الحالات المتناقضة: actor_id غير مطابق، reserved_until غير فارغ،
--    واسم الحساب الرسمي ani — وفشل التحقق لا يغيّر profiles ولا السجل ولا التدقيق
-- =====================================================================
reset role;

-- حساب مستهدف محايد لهذا الاختبار وحده (لا يملك أي اسم مميز).
insert into auth.users (id, email) values
  ('ffffffff-ffff-4fff-8fff-ffffffffffff', 'refusetarget@example.com')
on conflict (id) do nothing;
insert into public.profiles (id, username, full_name, created_at) values
  ('ffffffff-ffff-4fff-8fff-ffffffffffff', 'refusetarget', 'Refuse Target', now() - interval '5 days')
on conflict (id) do update set username = excluded.username;

delete from public.username_registry where username in ('actorwrong', 'withuntil', 'refusetarget');
delete from public.username_registry_audit
  where username in ('actorwrong', 'withuntil', 'refusetarget');

insert into public.username_registry
  (username, state, user_id, actor_id, actor_kind, reason, reserved_until, created_at, updated_at)
values
  ('actorwrong', 'reserved', null, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'admin',
   'حجز يدوي من الإدارة', null, now() - interval '2 minutes', now() - interval '2 minutes'),
  ('withuntil', 'reserved', null, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'admin',
   'حجز يدوي من الإدارة', now() + interval '1 day', now() - interval '1 minute', now() - interval '1 minute');

-- actorwrong: الجهة الإدارية في الحدث التاريخي ليست نفسها المسجلة في الصف.
insert into public.username_registry_audit
  (username, previous_state, new_state, actor_id, actor_kind, reason)
values
  ('actorwrong', 'available', 'reserved', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'admin',
   'حجز يدوي من الإدارة'),
  ('withuntil', 'available', 'reserved', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'admin',
   'حجز يدوي من الإدارة');

create temp table manual_grant_snapshot as
select
  (select count(*) from public.username_registry
    where username in ('actorwrong', 'withuntil')) as registry_rows,
  (select count(*) from public.username_registry_audit
    where username in ('actorwrong', 'withuntil')) as audit_rows,
  (select count(*) from public.profiles
    where username in ('actorwrong', 'withuntil')) as profile_rows,
  (select count(*) from public.aani_username_grant_context
    where username in ('actorwrong', 'withuntil')) as context_rows;

do $$
begin
  if public._aani_username_manual_reservation_grantable('actorwrong') then
    raise exception 'ASSERT: a history row with a different admin actor must not be grantable';
  end if;
  if public._aani_username_manual_reservation_grantable('withuntil') then
    raise exception 'ASSERT: a reservation with reserved_until must not be grantable';
  end if;
  if public._aani_username_manual_reservation_grantable('ani') then
    raise exception 'ASSERT: the official account name ani is not a manual reservation';
  end if;
  if public._aani_username_manual_reservation_grantable('a') then
    raise exception 'ASSERT: a premium name is never a manual reservation';
  end if;
end $$;

select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
set role authenticated;

do $$
declare
  v_result jsonb;
begin
  v_result := public.aani_admin_grant_premium_username('actorwrong', 'refusetarget');
  if (v_result ->> 'ok') is distinct from 'false' then
    raise exception 'ASSERT: granting actorwrong must be refused (%)', v_result;
  end if;
  v_result := public.aani_admin_grant_premium_username('withuntil', 'refusetarget');
  if (v_result ->> 'ok') is distinct from 'false' then
    raise exception 'ASSERT: granting withuntil must be refused (%)', v_result;
  end if;
end $$;

reset role;

do $$
declare
  v_snapshot manual_grant_snapshot%rowtype;
begin
  select * into v_snapshot from manual_grant_snapshot;
  if (select count(*) from public.username_registry
        where username in ('actorwrong', 'withuntil')) <> v_snapshot.registry_rows
     or (select count(*) from public.username_registry_audit
        where username in ('actorwrong', 'withuntil')) <> v_snapshot.audit_rows
     or (select count(*) from public.profiles
        where username in ('actorwrong', 'withuntil')) <> v_snapshot.profile_rows
     or (select count(*) from public.aani_username_grant_context
        where username in ('actorwrong', 'withuntil')) <> v_snapshot.context_rows then
    raise exception 'ASSERT: a refused grant must not change profiles, registry, audit or the grant context';
  end if;
  if (select state from public.username_registry where username = 'actorwrong') <> 'reserved'
     or (select state from public.username_registry where username = 'withuntil') <> 'reserved' then
    raise exception 'ASSERT: a refused grant must leave the reservation reserved';
  end if;
  if (select username from public.profiles where id = 'ffffffff-ffff-4fff-8fff-ffffffffffff')
     is distinct from 'refusetarget' then
    raise exception 'ASSERT: the refused target must keep its username';
  end if;
end $$;

-- =====================================================================
-- 8) إثبات المالك: تسلسل الأحداث الصحيح فقط، والتناقضات تُرفض
-- =====================================================================
insert into auth.users (id, email) values
  ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'chain@example.com'),
  ('dddddddd-eeee-4eee-8eee-eeeeeeeeeeee', 'chain2@example.com')
on conflict (id) do nothing;
insert into public.profiles (id, username, full_name, created_at) values
  ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', 'chainowner', 'Chain Owner', now() - interval '6 days'),
  ('dddddddd-eeee-4eee-8eee-eeeeeeeeeeee', 'chainowner2', 'Chain Owner Two', now() - interval '4 days')
on conflict (id) do update set username = excluded.username;

-- manualvalid: حجز يدوي موثّق ثم مطالبة مباشرة منه ⇒ إثبات مالك صحيح.
update public.profiles set username = 'manualvalid'
where id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
delete from public.username_registry_audit where username = 'manualvalid';
delete from public.username_registry where username = 'manualvalid';
insert into public.username_registry
  (username, state, user_id, actor_id, actor_kind, reason, reserved_until, created_at, updated_at)
values
  ('manualvalid', 'claimed', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
   'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'admin', 'منح اسم مستخدم مميز', null, now(), now());
insert into public.username_registry_audit
  (username, previous_state, new_state, new_user_id, actor_id, actor_kind, reason)
values
  ('manualvalid', 'available', 'reserved', null, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'admin',
   'حجز يدوي من الإدارة'),
  ('manualvalid', 'reserved', 'claimed', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
   'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'admin', 'منح يدوي');

-- manualchain: حجز يدوي قديم، ثم انتقال آخر غير الحجز، ثم claimed ⇒ لا إثبات.
update public.profiles set username = 'manualchain'
where id = 'dddddddd-eeee-4eee-8eee-eeeeeeeeeeee';
delete from public.username_registry_audit where username = 'manualchain';
delete from public.username_registry where username = 'manualchain';
insert into public.username_registry
  (username, state, user_id, actor_id, actor_kind, reason, reserved_until, created_at, updated_at)
values
  ('manualchain', 'claimed', 'dddddddd-eeee-4eee-8eee-eeeeeeeeeeee',
   'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'admin', 'منح اسم مستخدم مميز', null, now(), now());
insert into public.username_registry_audit
  (username, previous_state, new_state, new_user_id, actor_id, actor_kind, reason)
values
  ('manualchain', 'available', 'reserved', null, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'admin',
   'حجز يدوي من الإدارة'),
  ('manualchain', 'reserved', 'reserved', null, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'admin',
   'سبب آخر'),
  ('manualchain', 'reserved', 'claimed', 'dddddddd-eeee-4eee-8eee-eeeeeeeeeeee',
   'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'admin', 'منح يدوي');

-- manualmismatch: صف claimed باسم لا يحمله مالكه في profiles ⇒ لا إثبات.
insert into auth.users (id, email) values
  ('abababab-abab-4aba-8aba-abababababab', 'mismatch@example.com')
on conflict (id) do nothing;
insert into public.profiles (id, username, full_name, created_at) values
  ('abababab-abab-4aba-8aba-abababababab', 'mismatchholder', 'Mismatch Holder', now() - interval '3 days')
on conflict (id) do update set username = excluded.username;
delete from public.username_registry_audit where username in ('mismatchholder', 'manualmismatch');
delete from public.username_registry where username in ('mismatchholder', 'manualmismatch');
insert into public.username_registry
  (username, state, user_id, actor_id, actor_kind, reason, reserved_until, created_at, updated_at)
values
  ('manualmismatch', 'claimed', 'abababab-abab-4aba-8aba-abababababab',
   'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'admin', 'منح اسم مستخدم مميز', null, now(), now());
insert into public.username_registry_audit
  (username, previous_state, new_state, new_user_id, actor_id, actor_kind, reason)
values
  ('manualmismatch', 'available', 'reserved', null, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'admin',
   'حجز يدوي من الإدارة'),
  ('manualmismatch', 'reserved', 'claimed', 'abababab-abab-4aba-8aba-abababababab',
   'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'admin', 'منح يدوي');

do $$
begin
  if public._aani_username_manual_reservation_owner('manualvalid')
     is distinct from 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'::uuid then
    raise exception 'ASSERT: the valid manual grant chain must prove its owner';
  end if;
  if public._aani_username_manual_reservation_owner('manualchain') is not null then
    raise exception 'ASSERT: a chain whose preceding event is not the manual reservation must not prove an owner';
  end if;
  if public._aani_username_manual_reservation_owner('manualmismatch') is not null then
    raise exception 'ASSERT: a registry row that disagrees with profiles must not prove an owner';
  end if;
end $$;

create temp table manual_grant_audit_snapshot as
select
  (select count(*) from public.username_registry_audit where username = 'manualchain') as chain_audits,
  (select count(*) from public.username_registry_audit where username = 'manualvalid') as valid_audits;

select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
set role authenticated;

do $$
declare
  v_result jsonb;
begin
  v_result := public.aani_admin_grant_premium_username('manualchain', 'manualchain');
  if (v_result ->> 'ok') is distinct from 'false' then
    raise exception 'ASSERT: an unproven manual ownership chain must be refused (%)', v_result;
  end if;

  v_result := public.aani_admin_grant_premium_username('manualvalid', 'manualvalid');
  if (v_result ->> 'ok') is distinct from 'true' or (v_result ->> 'changed')::boolean is not false then
    raise exception 'ASSERT: the safe retry must return changed=false (%)', v_result;
  end if;
end $$;

reset role;

do $$
declare
  v_snapshot manual_grant_audit_snapshot%rowtype;
begin
  select * into v_snapshot from manual_grant_audit_snapshot;
  if (select count(*) from public.username_registry_audit where username = 'manualchain') <> v_snapshot.chain_audits then
    raise exception 'ASSERT: a refused regrant must not write audit rows';
  end if;
  if (select count(*) from public.username_registry_audit where username = 'manualvalid') <> v_snapshot.valid_audits then
    raise exception 'ASSERT: the safe retry must not write audit rows';
  end if;
  if (select count(*) from public.aani_username_grant_context) <> 0 then
    raise exception 'ASSERT: the grant context must be empty after a safe retry';
  end if;
end $$;

-- =====================================================================
-- 9) aani_claim_username ومشغّلاته وسياق txid_current() سليمة بعد المنح
-- =====================================================================
select set_config('request.jwt.claim.sub', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', false);
set role authenticated;

do $$
declare
  v_claimed text;
begin
  v_claimed := public.aani_claim_username('freshclaim');
  if v_claimed is distinct from 'freshclaim' then
    raise exception 'ASSERT: aani_claim_username must keep working (got %)', v_claimed;
  end if;
end $$;

reset role;

do $$
begin
  if (select username from public.profiles where id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc') <> 'freshclaim' then
    raise exception 'ASSERT: the claimed username must be written to profiles';
  end if;
  if not exists (
    select 1 from public.username_registry_audit
    where username = 'freshclaim' and new_state = 'claimed'
  ) then
    raise exception 'ASSERT: the claim must still be audited by the sync trigger';
  end if;
  if (select count(*) from public.aani_username_grant_context) <> 0 then
    raise exception 'ASSERT: the grant context must be empty after the grants';
  end if;
end $$;


