-- أثباتات ترحيل 20280212000000: منح الحجز الإداري اليدوي الموثّق من قسم اليوزرات.
-- يُشغَّل على قاعدة CI مؤقتة بعد ترحيلات 20270314 و20271202 و20280203 و20280205
-- و20280210 ثم 20280212000000 (مرتين). لا يُشغَّل على الإنتاج.

set client_min_messages = warning;

-- =====================================================================
-- 0) تحضير: حجز يدوي حقيقي موثّق، وحجز مزعوم بلا تاريخ، واسم محمي بتاريخ
-- =====================================================================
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
    perform public.aani_admin_grant_premium_username('manualgrant', 'target_two');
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
  v_google_audit bigint;
begin
  -- حجز مزعوم بلا تاريخ مطابق.
  v_result := public.aani_admin_grant_premium_username('fakegrant', 'target_two');
  if (v_result ->> 'ok') is distinct from 'false' then
    raise exception 'ASSERT: granting an unproven reservation must be refused (%)', v_result;
  end if;

  -- اسم محمي (google) محجوز إدارياً بتاريخ: يبقى مرفوضاً.
  v_result := public.aani_admin_grant_premium_username('google', 'target_two');
  if (v_result ->> 'ok') is distinct from 'false' then
    raise exception 'ASSERT: a protected name must stay refused (%)', v_result;
  end if;

  -- اسم عادي غير محجوز إدارياً.
  v_result := public.aani_admin_grant_premium_username('plainname', 'target_two');
  if (v_result ->> 'ok') is distinct from 'false' then
    raise exception 'ASSERT: a plain name must not be granted by the manual path (%)', v_result;
  end if;

  if (select state from public.username_registry where username = 'fakegrant') <> 'reserved' then
    raise exception 'ASSERT: a refused grant must not touch the registry row';
  end if;
  select max(id) into v_google_audit
  from public.username_registry_audit where username = 'google';
  if (select state from public.username_registry where username = 'google') <> 'reserved' then
    raise exception 'ASSERT: the protected name must not be granted (%)', v_google_audit;
  end if;
end $$;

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
  v_result := public.aani_admin_grant_premium_username('manualgrant', 'target_two');
  if (v_result ->> 'ok') is distinct from 'true' then
    raise exception 'ASSERT: granting the proven manual reservation must succeed (%)', v_result;
  end if;
  if (v_result ->> 'changed')::boolean is not true then
    raise exception 'ASSERT: the first manual grant must report changed=true (%)', v_result;
  end if;
  if (v_result ->> 'username') is distinct from 'manualgrant' then
    raise exception 'ASSERT: the grant must return the granted name (%)', v_result;
  end if;

  -- idempotent: إعادة المنح للمالك نفسه لا تغيّر.
  v_result := public.aani_admin_grant_premium_username('manualgrant', 'target_two');
  if (v_result ->> 'ok') is distinct from 'true' or (v_result ->> 'changed')::boolean is not false then
    raise exception 'ASSERT: regranting to the same owner must be idempotent (%)', v_result;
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
         or (v_row ->> 'ownerUsername') is distinct from 'target_two' then
        raise exception 'ASSERT: the granted manual row must expose granted=true and its owner (%)', v_row;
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

-- حجز ثانٍ يُمنح لـtarget_one بعد أن يملك اسماً مميزاً.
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

update public.username_registry
set state = 'claimed', user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', actor_kind = 'admin',
    reason = 'حجز يدوي من الإدارة', reserved_until = null
where username = 'manualowned';
insert into public.username_registry_audit
  (username, previous_state, new_state, new_user_id, actor_id, actor_kind, reason)
values
  ('manualowned', 'reserved', 'claimed', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
   'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'admin', 'منح حجز إداري يدوي');

select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
set role authenticated;

do $$
declare
  v_result jsonb;
begin
  v_result := public.aani_admin_grant_premium_username('manualowned', 'target_two');
  if (v_result ->> 'ok') is distinct from 'false' then
    raise exception 'ASSERT: a manual reservation owned by another account must be refused (%)', v_result;
  end if;

  -- target_one يملك اسماً مميزاً (x) ثم يُطلب منحه حجزاً يدوياً.
  v_result := public.aani_admin_grant_premium_username('x', 'target_one');
  if (v_result ->> 'ok') is distinct from 'true' then
    raise exception 'ASSERT: granting the premium name x to target_one must succeed (%)', v_result;
  end if;
  v_result := public.aani_admin_grant_premium_username('manualpremium', 'target_one');
  if (v_result ->> 'ok') is distinct from 'false' then
    raise exception 'ASSERT: an account owning another premium name must be refused (%)', v_result;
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
