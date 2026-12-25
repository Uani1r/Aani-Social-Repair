-- اختبار الهدايا المجانية للإدارة (20280115000000).
-- يُشغَّل بعد تطبيق الترحيلات (RBAC + permission management + Qi + gifts +
-- wallet sources + 20280115000000). لا Supabase حقيقي.

\set ON_ERROR_STOP on

grant select, insert, update on public.user_wallets to authenticated;
grant select on public.gift_transactions to authenticated;
grant select on public.aani_wallet_ledger to authenticated;

\set fin 'a0000000-0000-0000-0000-000000000001'
\set adm 'a0000000-0000-0000-0000-000000000002'
\set off 'a0000000-0000-0000-0000-000000000003'
\set usr 'a0000000-0000-0000-0000-000000000004'
\set rec 'a0000000-0000-0000-0000-000000000005'

-- هدية اختبار.
insert into public.gifts (id, name, price, popularity_points, is_active)
values ('55555555-5555-5555-5555-555555555555', 'TEST_GIFT', 10, 7, true)
on conflict (id) do nothing;

-- محفظة المرسل (عادي) برصيد 100.
insert into public.user_wallets (user_id, free_balance, legacy_balance, paid_balance, balance)
values ('a0000000-0000-0000-0000-000000000004', 100, 0, 0, 100)
on conflict (user_id) do update set free_balance=100, legacy_balance=0, paid_balance=0, balance=100;

-- 1) الأهلية: admin true, normal false, financial false, official false.
do $$
begin
  perform set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000002"}', true);
  set role authenticated;
  if not public.aani_can_send_gifts_free() then
    raise exception 'FAIL: admin should be free';
  end if;
  reset role;

  perform set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000004"}', true);
  set role authenticated;
  if public.aani_can_send_gifts_free() then
    raise exception 'FAIL: normal should not be free';
  end if;
  reset role;

  perform set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000001"}', true);
  set role authenticated;
  if public.aani_can_send_gifts_free() then
    raise exception 'FAIL: financial should not be free';
  end if;
  reset role;

  perform set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000003"}', true);
  set role authenticated;
  if public.aani_can_send_gifts_free() then
    raise exception 'FAIL: official should not be free';
  end if;
  reset role;
  raise notice 'PASS: free eligibility by account type';
end $$;

-- امتلاك صلاحية قراءة البلاغات وحدها لا يمنح الهدايا المجانية.
insert into public.aani_admin_permissions
  (user_id, permission, granted_by, reason,
   granted_at, expires_at, revoked_at)
values
  (
    'a0000000-0000-0000-0000-000000000004',
    'admin.problem_reports.read',
    'a0000000-0000-0000-0000-000000000002',
    'regression test',
    now(),
    null,
    null
  )
on conflict (user_id, permission) do update
set granted_by = excluded.granted_by,
    reason = excluded.reason,
    granted_at = now(),
    expires_at = null,
    revoked_at = null;
select set_config(
  'request.jwt.claims',
  '{"sub":"a0000000-0000-0000-0000-000000000004"}',
  false
);
set role authenticated;
do $$
begin
  if public.aani_can_send_gifts_free() then
    raise exception
      'FAIL: problem_reports.read must not grant free gifts';
  end if;
  raise notice
    'PASS: unrelated admin permission does not grant free gifts';
end
$$;
reset role;
select set_config('request.jwt.claims', '{}', false);
delete from public.aani_admin_permissions
where user_id = 'a0000000-0000-0000-0000-000000000004'
  and permission = 'admin.problem_reports.read';

-- 2) admin.gifts.grant منح/سحب يغيّر الأهلية لحساب عادي.
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000002"}', false);
set role authenticated;
do $$
declare v jsonb;
begin
  v := public.aani_admin_grant_permission('a0000000-0000-0000-0000-000000000004', 'admin.gifts.grant', 'test', null);
  if (v ->> 'ok')::boolean is not true then
    raise exception 'FAIL: grant admin.gifts.grant failed: %', v;
  end if;
end
$$;
reset role;
select set_config('request.jwt.claims', '{}', false);

select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000004"}', false);
set role authenticated;
do $$
declare
  v jsonb;
begin
  v := public.aani_admin_actor();
  if coalesce((v ->> 'panelAccess')::boolean, false) then
    raise exception
      'FAIL: gifts-only beneficiary must not access admin panel: %', v;
  end if;
  if not public.aani_can_send_gifts_free() then
    raise exception
      'FAIL: gifts-only beneficiary must retain free gift sending';
  end if;
  raise notice
    'PASS: gifts-only account has no panel access and retains free gifts';
end
$$;
reset role;
select set_config('request.jwt.claims', '{}', false);

select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000002"}', false);
set role authenticated;
do $$
declare v jsonb;
begin
  v := public.aani_admin_revoke_permission('a0000000-0000-0000-0000-000000000004', 'admin.gifts.grant', 'test');
  if (v ->> 'ok')::boolean is not true then
    raise exception 'FAIL: revoke admin.gifts.grant failed: %', v;
  end if;
end
$$;
reset role;
select set_config('request.jwt.claims', '{}', false);

select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000004"}', false);
set role authenticated;
do $$
begin
  if public.aani_can_send_gifts_free() then
    raise exception 'FAIL: revoked account should not be free';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claims', '{}', false);
do $$ begin raise notice 'PASS: grant/revoke changes eligibility'; end $$;

-- 2ب) رفض منح admin.gifts.grant من مسؤول لا يملك admin.roles.delegate.
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000001"}', false);
set role authenticated;
do $$
declare v jsonb;
begin
  v := public.aani_admin_grant_permission('a0000000-0000-0000-0000-000000000004', 'admin.gifts.grant', 'test', null);
  if (v ->> 'ok')::boolean is true then
    raise exception 'FAIL: non-delegate admin granted admin.gifts.grant';
  end if;
  raise notice 'PASS: non-delegate cannot grant admin.gifts.grant';
end
$$;
reset role;
select set_config('request.jwt.claims', '{}', false);

-- 2ج) صلاحية بلاغات المشاكل لا يمكن منحها دون امتلاك المفوّض لها.
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000002"}', false);
set role authenticated;
do $$
declare v jsonb;
begin
  v := public.aani_admin_grant_permission('a0000000-0000-0000-0000-000000000004', 'admin.problem_reports.read', 'test', null);
  if (v ->> 'ok')::boolean is true then
    raise exception 'FAIL: problem_reports.read granted without ownership';
  end if;
  raise notice 'PASS: problem_reports.read requires ownership';
end
$$;
reset role;
select set_config('request.jwt.claims', '{}', false);

-- 2.1) الحساب الإداري الحقيقي يحتفظ بدخول لوحة الإدارة.
select set_config(
  'request.jwt.claims',
  '{"sub":"a0000000-0000-0000-0000-000000000002"}',
  false
);
set role authenticated;
do $$
declare
  v jsonb;
begin
  v := public.aani_admin_actor();
  if coalesce((v ->> 'panelAccess')::boolean, false) is not true then
    raise exception
      'FAIL: real admin must retain panel access: %', v;
  end if;
  raise notice 'PASS: real admin retains panel access';
end
$$;
reset role;
select set_config('request.jwt.claims', '{}', false);

-- 2.2) صلاحية إدارية حقيقية أخرى (admin.problem_reports.read) تمنح panelAccess.
insert into public.aani_admin_permissions
  (user_id, permission, granted_by, reason,
   granted_at, expires_at, revoked_at)
values
  (
    'a0000000-0000-0000-0000-000000000004',
    'admin.problem_reports.read',
    'a0000000-0000-0000-0000-000000000002',
    'panel access regression test',
    now(),
    null,
    null
  )
on conflict (user_id, permission) do update
set granted_by = excluded.granted_by,
    reason = excluded.reason,
    granted_at = now(),
    expires_at = null,
    revoked_at = null;
select set_config(
  'request.jwt.claims',
  '{"sub":"a0000000-0000-0000-0000-000000000004"}',
  false
);
set role authenticated;
do $$
declare
  v jsonb;
begin
  v := public.aani_admin_actor();
  if coalesce((v ->> 'panelAccess')::boolean, false) is not true then
    raise exception
      'FAIL: real delegated admin permission must retain panel access: %', v;
  end if;
  if not (v -> 'permissions' ? 'admin.problem_reports.read') then
    raise exception
      'FAIL: problem_reports.read must remain in effective permissions: %', v;
  end if;
  raise notice
    'PASS: real delegated admin permission retains panel access';
end
$$;
reset role;
select set_config('request.jwt.claims', '{}', false);
delete from public.aani_admin_permissions
where user_id = 'a0000000-0000-0000-0000-000000000004'
  and permission = 'admin.problem_reports.read';

-- 3) إرسال مجاني: لا خصم، price_paid=0، نقاط كاملة، إشعار.
insert into public.user_wallets (user_id, free_balance, legacy_balance, paid_balance, balance)
values ('a0000000-0000-0000-0000-000000000002', 50, 0, 0, 50)
on conflict (user_id) do nothing;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000002"}', false);
set role authenticated;
do $$
declare v jsonb; v_before integer; v_after integer;
begin
  select balance into v_before from public.user_wallets where user_id='a0000000-0000-0000-0000-000000000002';

  v := public.aani_send_gift('a0000000-0000-0000-0000-000000000002','a0000000-0000-0000-0000-000000000005','55555555-5555-5555-5555-555555555555','free-key-1');
  if (v->>'ok')::boolean is not true then raise exception 'FAIL: free send not ok: %', v; end if;
  if (v->>'price_paid')::integer <> 0 then raise exception 'FAIL: price_paid not 0: %', v; end if;
  if (v->>'popularity_points')::integer <> 7 then raise exception 'FAIL: points not full: %', v; end if;
  if (v->>'total_deducted')::integer <> 0 then raise exception 'FAIL: total_deducted not 0: %', v; end if;

  select balance into v_after from public.user_wallets where user_id='a0000000-0000-0000-0000-000000000002';
  if v_before is distinct from v_after then
    raise exception 'FAIL: wallet changed on free send (% -> %)', v_before, v_after;
  end if;
  if exists (select 1 from public.aani_wallet_ledger where user_id='a0000000-0000-0000-0000-000000000002') then
    raise exception 'FAIL: ledger row written on free send';
  end if;
  if not exists (select 1 from public.gift_transactions where sender_id='a0000000-0000-0000-0000-000000000002' and idempotency_key='free-key-1') then
    raise exception 'FAIL: gift transaction not recorded';
  end if;
  if not exists (select 1 from public.notifications where user_id='a0000000-0000-0000-0000-000000000005' and actor_id='a0000000-0000-0000-0000-000000000002' and type='gift') then
    raise exception 'FAIL: notification not recorded';
  end if;
  if public.aani_user_popularity('a0000000-0000-0000-0000-000000000005') < 7 then
    raise exception 'FAIL: recipient popularity not increased';
  end if;
  raise notice 'PASS: free send no debit, price_paid 0, full points, popularity';
end
$$;
reset role;
select set_config('request.jwt.claims', '{}', false);

-- 4) منع إرسال الهدية للنفس.
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000002"}', false);
set role authenticated;
do $$
declare v_code text;
begin
  begin
    perform public.aani_send_gift('a0000000-0000-0000-0000-000000000002','a0000000-0000-0000-0000-000000000002','55555555-5555-5555-5555-555555555555','self-1');
    raise exception 'FAIL: self send did not raise';
  exception when sqlstate '22023' then v_code := '22023'; end;
  if v_code is distinct from '22023' then raise exception 'FAIL: self code %', v_code; end if;
  raise notice 'PASS: self send blocked';
end
$$;
reset role;
select set_config('request.jwt.claims', '{}', false);

-- 5) idempotency free.
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000002"}', false);
set role authenticated;
do $$
declare v1 jsonb; v2 jsonb;
begin
  v1 := public.aani_send_gift('a0000000-0000-0000-0000-000000000002','a0000000-0000-0000-0000-000000000005','55555555-5555-5555-5555-555555555555','idem-free-1');
  v2 := public.aani_send_gift('a0000000-0000-0000-0000-000000000002','a0000000-0000-0000-0000-000000000005','55555555-5555-5555-5555-555555555555','idem-free-1');
  if (v2->>'duplicate')::boolean is not true then raise exception 'FAIL: second not duplicate'; end if;
  if (select count(*) from public.gift_transactions where idempotency_key='idem-free-1') <> 1 then raise exception 'FAIL: duplicate tx'; end if;
  raise notice 'PASS: free idempotency';
end
$$;
reset role;
select set_config('request.jwt.claims', '{}', false);

-- 6) منع الإرسال عند حظر متبادل.
insert into public.user_blocks (blocker_id, blocked_user_id) values ('a0000000-0000-0000-0000-000000000002','a0000000-0000-0000-0000-000000000005')
on conflict do nothing;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000002"}', false);
set role authenticated;
do $$
declare v_code text;
begin
  begin
    perform public.aani_send_gift('a0000000-0000-0000-0000-000000000002','a0000000-0000-0000-0000-000000000005','55555555-5555-5555-5555-555555555555','blocked-1');
    raise exception 'FAIL: blocked send did not raise';
  exception when sqlstate '42501' then v_code := '42501'; end;
  if v_code is distinct from '42501' then raise exception 'FAIL: blocked code %', v_code; end if;
  raise notice 'PASS: blocked send prevented';
end
$$;
reset role;
select set_config('request.jwt.claims', '{}', false);
delete from public.user_blocks where blocker_id='a0000000-0000-0000-0000-000000000002' and blocked_user_id='a0000000-0000-0000-0000-000000000005';

-- 7) مستخدم عادي بعد سحب الصلاحية: مسار دفع، إرسال при رصيد كافٍ.
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000004"}', false);
set role authenticated;
do $$
declare v jsonb; v_before integer; v_after integer; v_ledger_before integer; v_ledger_after integer;
begin
  if public.aani_can_send_gifts_free() then
    raise exception 'FAIL: normal should not be free';
  end if;

  select balance into v_before from public.user_wallets where user_id='a0000000-0000-0000-0000-000000000004';
  select count(*) into v_ledger_before from public.aani_wallet_ledger where user_id='a0000000-0000-0000-0000-000000000004';

  v := public.aani_send_gift('a0000000-0000-0000-0000-000000000004','a0000000-0000-0000-0000-000000000005','55555555-5555-5555-5555-555555555555','paid-key-1');
  if (v->>'ok')::boolean is not true then raise exception 'FAIL: paid send not ok: %', v; end if;
  if (v->>'price_paid')::integer <> 10 then raise exception 'FAIL: price_paid not 10: %', v; end if;
  if (v->>'total_deducted')::integer <> 10 then raise exception 'FAIL: total_deducted not 10: %', v; end if;

  select balance into v_after from public.user_wallets where user_id='a0000000-0000-0000-0000-000000000004';
  if v_after <> v_before - 10 then
    raise exception 'FAIL: wallet not deducted (% -> %)', v_before, v_after;
  end if;
  select count(*) into v_ledger_after from public.aani_wallet_ledger where user_id='a0000000-0000-0000-0000-000000000004';
  if v_ledger_after <= v_ledger_before then
    raise exception 'FAIL: ledger not written on paid send';
  end if;
  if not exists (select 1 from public.gift_transactions where sender_id='a0000000-0000-0000-0000-000000000004' and idempotency_key='paid-key-1') then
    raise exception 'FAIL: paid gift transaction not recorded';
  end if;
  if not exists (select 1 from public.notifications where user_id='a0000000-0000-0000-0000-000000000005' and actor_id='a0000000-0000-0000-0000-000000000004' and type='gift') then
    raise exception 'FAIL: paid notification not recorded';
  end if;
  raise notice 'PASS: normal paid send deducts wallet + ledger';
end
$$;
reset role;
select set_config('request.jwt.claims', '{}', false);