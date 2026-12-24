-- اختبار الهدايا المجانية للإدارة (20280115000000).
-- يُشغَّل بعد تطبيق الترحيلات (RBAC + permission management + Qi + gifts +
-- wallet sources + 20280115000000). لا Supabase حقيقي.

\set ON_ERROR_STOP on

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

-- 2) admin.gifts.grant منح/سحب يغيّر الأهلية لحساب عادي.
set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', false);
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
select set_config('request.jwt.claim.sub', '', false);

perform set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000004"}', true);
set role authenticated;
do $$
begin
  if not public.aani_can_send_gifts_free() then
    raise exception 'FAIL: granted account should be free';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claims', '', true);

set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000002', false);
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
select set_config('request.jwt.claim.sub', '', false);

perform set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000004"}', true);
set role authenticated;
do $$
begin
  if public.aani_can_send_gifts_free() then
    raise exception 'FAIL: revoked account should not be free';
  end if;
end
$$;
reset role;
select set_config('request.jwt.claims', '', true);
raise notice 'PASS: grant/revoke changes eligibility';

-- 3) إرسال مجاني: لا خصم، price_paid=0، نقاط كاملة، إشعار.
perform set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000002"}', true);
set role authenticated;
do $$
declare v jsonb; v_before integer; v_after integer;
begin
  select balance into v_before from public.user_wallets where user_id='a0000000-0000-0000-0000-000000000002';
  -- ensure wallet exists
  insert into public.user_wallets (user_id, free_balance, legacy_balance, paid_balance, balance)
  values ('a0000000-0000-0000-0000-000000000002', 50, 0, 0, 50)
  on conflict (user_id) do nothing;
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
  if public.aani_user_popularity('a0000000-0000-0000-0000-000000000005') <> 7 then
    raise exception 'FAIL: recipient popularity not 7';
  end if;
  raise notice 'PASS: free send no debit, price_paid 0, full points, popularity 7';
end
$$;
reset role;
select set_config('request.jwt.claims', '', true);

-- 4) منع إرسال الهدية للنفس.
perform set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000002"}', true);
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
select set_config('request.jwt.claims', '', true);

-- 5) idempotency free.
perform set_config('request.jwt.claims', '{"sub":"a0000000-0000-0000-0000-000000000002"}', true);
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
select set_config('request.jwt.claims', '', true);