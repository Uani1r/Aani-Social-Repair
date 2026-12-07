-- =====================================================================
-- اختبار: حذف الحساب لا يحذف سجل الحركات ولا يعدّله.
--
-- المشكلة التي يثبت حلها:
--   السجل aani_wallet_ledger كان مرتبطاً بـprofiles بمفتاح خارجي
--   ON DELETE CASCADE، ومشغّل aani_wallet_ledger_append_only يرفض DELETE.
--   فحذف حساب لديه حركات مالية كان يفشل (أو يحذف السجل لو أُلغي المشغّل).
--
-- يثبت هذا الملف:
--   1) حذف صف الملف الشخصي (التتابع من auth.users) ينجح مع وجود حركات.
--   2) حذف سجل الدخول نفسه (مسار Admin API) ينجح أيضاً.
--   3) السجل يبقى كما هو: عدد الصفوف والمبالغ والأرصدة بعد الحركة.
--   4) جدولا المحفظة والمعاملات يُحذفان بالتتابع كالمعتاد (لا تعطيل للمسار).
--   5) السجل يبقى إضافة فقط بعد الحذف: لا تحديث ولا حذف (42501)، ولا
--      كتابة للعميل، وبلا مفتاح خارجي متتابع من profiles.
--   6) إعادة الحذف بلا أثر: لا يتغيّر السجل.
--
-- التشغيل: بعد ترحيل مصادر الأرصدة (وظيفة aani-wallet-sources-sql في CI).
-- يعمل داخل معاملة ويُعيد التراجع (rollback)؛ لا يغيّر بيانات دائمة.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- تجهيز حسابين بمحفظة وحركات مالية في السجل
-- ---------------------------------------------------------------------
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('77777777-7777-7777-7777-777777777777', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ledger_deleted@test.local', '', now(), now(), now()),
  ('88888888-8888-8888-8888-888888888888', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ledger_cascaded@test.local', '', now(), now(), now())
on conflict (id) do nothing;

insert into public.profiles (id, username, is_private) values
  ('77777777-7777-7777-7777-777777777777', 'ledger_deleted', false),
  ('88888888-8888-8888-8888-888888888888', 'ledger_cascaded', false)
on conflict (id) do nothing;

insert into public.gifts (id, name, price, popularity_points, is_active)
values ('55555555-5555-5555-5555-555555555555', 'LEDGER_DELETION_GIFT', 10, 2, true)
on conflict (id) do nothing;

insert into public.user_wallets (user_id, free_balance, legacy_balance, paid_balance, balance)
values
  ('77777777-7777-7777-7777-777777777777', 40, 30, 30, 100),
  ('88888888-8888-8888-8888-888888888888', 20, 0, 0, 20)
on conflict (user_id) do update
  set free_balance = excluded.free_balance,
      legacy_balance = excluded.legacy_balance,
      paid_balance = excluded.paid_balance,
      balance = excluded.balance;

-- إرسالان من الحساب الأول (صفان في السجل) وإرسال من الثاني (صف واحد).
do $$
begin
  perform set_config('request.jwt.claims', '{"sub":"77777777-7777-7777-7777-777777777777"}', true);
  perform public.aani_send_gift(
    '77777777-7777-7777-7777-777777777777',
    '88888888-8888-8888-8888-888888888888',
    '55555555-5555-5555-5555-555555555555',
    'deletion-ledger-1'
  );
  perform public.aani_send_gift(
    '77777777-7777-7777-7777-777777777777',
    '88888888-8888-8888-8888-888888888888',
    '55555555-5555-5555-5555-555555555555',
    'deletion-ledger-2'
  );

  perform set_config('request.jwt.claims', '{"sub":"88888888-8888-8888-8888-888888888888"}', true);
  perform public.aani_send_gift(
    '88888888-8888-8888-8888-888888888888',
    '77777777-7777-7777-7777-777777777777',
    '55555555-5555-5555-5555-555555555555',
    'deletion-ledger-3'
  );
end $$;

do $$
declare
  v_count integer;
  v_sum integer;
begin
  select count(*) into v_count from public.aani_wallet_ledger
  where user_id = '77777777-7777-7777-7777-777777777777';
  if v_count <> 2 then
    raise exception 'FAIL: expected 2 ledger rows before deletion (got %)', v_count;
  end if;

  select count(*) into v_count from public.aani_wallet_ledger
  where user_id = '88888888-8888-8888-8888-888888888888';
  if v_count <> 1 then
    raise exception 'FAIL: expected 1 ledger row before deletion (got %)', v_count;
  end if;

  select coalesce(sum(amount), 0) into v_sum from public.aani_wallet_ledger
  where user_id = '77777777-7777-7777-7777-777777777777';
  if v_sum <> 20 then
    raise exception 'FAIL: expected 20 deducted before deletion (got %)', v_sum;
  end if;
  raise notice 'PASS: 3 ledger rows exist before deleting the accounts';
end $$;

-- ---------------------------------------------------------------------
-- الحذف: (1) صف الملف الشخصي مباشرة، (2) سجل الدخول (مسار Admin API).
-- أي فشل من مشغّل السجل يُفشل هذا الملف فوراً (ON_ERROR_STOP).
-- ---------------------------------------------------------------------
delete from public.profiles where id = '77777777-7777-7777-7777-777777777777';
delete from auth.users where id = '88888888-8888-8888-8888-888888888888';

-- ---------------------------------------------------------------------
-- 1) السجل بقي كما هو، والمحفظة والمعاملات حُذفت بالتتابع
-- ---------------------------------------------------------------------
do $$
declare
  v_count integer;
  v_sum integer;
begin
  select count(*) into v_count from public.aani_wallet_ledger
  where user_id = '77777777-7777-7777-7777-777777777777';
  if v_count <> 2 then
    raise exception 'FAIL: profile deletion removed ledger rows (left %)', v_count;
  end if;

  select count(*) into v_count from public.aani_wallet_ledger
  where user_id = '88888888-8888-8888-8888-888888888888';
  if v_count <> 1 then
    raise exception 'FAIL: auth deletion removed ledger rows (left %)', v_count;
  end if;

  select coalesce(sum(amount), 0) into v_sum from public.aani_wallet_ledger
  where user_id = '77777777-7777-7777-7777-777777777777';
  if v_sum <> 20 then
    raise exception 'FAIL: ledger amounts changed on deletion (sum %)', v_sum;
  end if;

  if (select count(*) from public.aani_wallet_ledger
      where user_id = '77777777-7777-7777-7777-777777777777'
        and movement_type = 'gift_deduction'
        and operation_reference = 'gift'
        and source = 'free_balance'
        and (
          (amount = 10 and balance_after = 90 and free_after = 30 and legacy_after = 30 and paid_after = 30)
          or (amount = 10 and balance_after = 80 and free_after = 20 and legacy_after = 30 and paid_after = 30)
        )) <> 2 then
    raise exception 'FAIL: the kept ledger rows lost their recorded balances';
  end if;

  if (select count(*) from public.aani_wallet_ledger
      where user_id = '88888888-8888-8888-8888-888888888888'
        and source = 'free_balance' and amount = 10
        and balance_after = 10 and free_after = 10
        and legacy_after = 0 and paid_after = 0) <> 1 then
    raise exception 'FAIL: the cascaded account ledger row lost its balances';
  end if;

  if exists (select 1 from public.aani_wallet_ledger where user_id is null) then
    raise exception 'FAIL: a ledger row lost its user reference';
  end if;

  -- مسار الحذف لم يُعطَّل: المحفظة والمعاملات تُحذف بالتتابع كالمعتاد.
  select count(*) into v_count from public.user_wallets
  where user_id in ('77777777-7777-7777-7777-777777777777', '88888888-8888-8888-8888-888888888888');
  if v_count <> 0 then
    raise exception 'FAIL: wallet rows were not removed with the accounts (left %)', v_count;
  end if;

  select count(*) into v_count from public.gift_transactions
  where sender_id in ('77777777-7777-7777-7777-777777777777', '88888888-8888-8888-8888-888888888888');
  if v_count <> 0 then
    raise exception 'FAIL: gift transactions were not removed with the accounts (left %)', v_count;
  end if;

  if (select count(*) from public.aani_wallet_ledger) <> 3 then
    raise exception 'FAIL: the ledger gained or lost rows on deletion';
  end if;
  raise notice 'PASS: account deletion kept all 3 ledger rows and removed the wallets';
end $$;

-- ---------------------------------------------------------------------
-- 2) إعادة الحذف بلا أثر (idempotent): لا يتغيّر السجل
-- ---------------------------------------------------------------------
delete from public.profiles where id = '77777777-7777-7777-7777-777777777777';
delete from auth.users where id = '88888888-8888-8888-8888-888888888888';

do $$
declare v_count integer;
begin
  select count(*) into v_count from public.aani_wallet_ledger
  where user_id in ('77777777-7777-7777-7777-777777777777', '88888888-8888-8888-8888-888888888888');
  if v_count <> 3 then
    raise exception 'FAIL: repeated deletion changed the ledger (rows %)', v_count;
  end if;
  raise notice 'PASS: repeated deletion leaves the ledger unchanged';
end $$;

-- ---------------------------------------------------------------------
-- 3) السجل يبقى إضافة فقط بعد حذف الحساب
-- ---------------------------------------------------------------------
do $$
declare
  v_id uuid;
  v_rejected boolean;
begin
  select id into v_id from public.aani_wallet_ledger
  where user_id = '77777777-7777-7777-7777-777777777777'
  order by created_at, id
  limit 1;
  if v_id is null then raise exception 'FAIL: no ledger row to protect'; end if;

  v_rejected := false;
  begin
    update public.aani_wallet_ledger set amount = 0 where id = v_id;
    raise exception 'FAIL: ledger update allowed after account deletion';
  exception when sqlstate '42501' then v_rejected := true;
  end;
  if not v_rejected then raise exception 'FAIL: ledger update not rejected'; end if;

  v_rejected := false;
  begin
    delete from public.aani_wallet_ledger where id = v_id;
    raise exception 'FAIL: ledger delete allowed after account deletion';
  exception when sqlstate '42501' then v_rejected := true;
  end;
  if not v_rejected then raise exception 'FAIL: ledger delete not rejected'; end if;

  if not exists (select 1 from public.aani_wallet_ledger where id = v_id) then
    raise exception 'FAIL: the rejected delete removed the ledger row';
  end if;

  if exists (
    select 1 from pg_constraint
    where conrelid = 'public.aani_wallet_ledger'::regclass
      and contype = 'f'
  ) then
    raise exception 'FAIL: the ledger still has a foreign key that could cascade from profiles';
  end if;

  if has_table_privilege('authenticated', 'public.aani_wallet_ledger', 'INSERT')
     or has_table_privilege('authenticated', 'public.aani_wallet_ledger', 'UPDATE')
     or has_table_privilege('authenticated', 'public.aani_wallet_ledger', 'DELETE') then
    raise exception 'FAIL: the client holds write privileges on the ledger';
  end if;
  if not has_table_privilege('authenticated', 'public.aani_wallet_ledger', 'SELECT') then
    raise exception 'FAIL: the client lost read access to its own ledger';
  end if;

  raise notice 'PASS: the kept ledger stays append-only and cannot cascade again';
end $$;

rollback;
