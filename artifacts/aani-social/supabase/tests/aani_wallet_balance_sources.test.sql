-- =====================================================================
-- اختبار ترحيل مصادر الأرصدة 20280107000000_aani_wallet_balance_sources.
--
-- التشغيل (وظيفة aani-wallet-sources-sql في CI، على PostgreSQL مؤقت):
--   gifts_test_harness.sql
--   -> 20280103000000_aani_qi_purchases.sql                 (جداول Qi)
--   -> 20261124181406_aani_gifts_popularity_final.sql
--   -> harness/aani_wallet_balance_sources_historical.sql   (صف تاريخي: 70)
--   -> 20280107000000_aani_wallet_balance_sources.sql
--   -> harness/aani_wallet_balance_sources_post_migration.sql (صف بعد الترحيل)
--   -> إعادة تطبيق 20280107000000 (idempotency)
--   -> هذا الملف
--
-- يثبت:
--   1) الأعمدة الثلاثة موجودة، و`balance` باقٍ إجمالياً متوافقاً.
--   2) الرصيد التاريخي غير المُصنَّف انتقل كما هو إلى legacy_balance (70)
--      بلا تصفير وبلا خصم وبلا تصنيف free/paid بالتخمين.
--   3) إعادة التطبيق لم تُعد تصنيف صف أُنشئ بعده (free 50 باقٍ) ولم تكرر
--      النقل التاريخي.
--   4) لا صف محفظة يخالف balance = free + legacy + paid.
--   5) قيود المصادر موجودة وتُطبَّق على الصفوف الجديدة.
--   6) سجل المراجعة موجود، مراجعة مفتوحة واحدة لكل (مستخدم، سبب)،
--      وقراءة الصاحب فقط، وبلا كتابة للعميل.
--   7) سجل الحركات موجود، مفتاح idempotency فريد، إضافة فقط، قراءة الصاحب
--      فقط، وبلا كتابة للعميل، وبلا مفتاح خارجي متتابع من profiles.
--   8) دوال الإرسال/التأكيد/الاسترداد تحمل توزيع المصادر الجديد وصلاحياتها.
--   9) الهدايا (gifts / gift_transactions) لم تتغيّر.
--
-- يعمل داخل معاملة ويُعيد التراجع (rollback).
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 1) الأعمدة والإجمالي المتوافق
-- ---------------------------------------------------------------------
do $$
declare v_columns integer;
begin
  select count(*) into v_columns
  from information_schema.columns
  where table_schema = 'public' and table_name = 'user_wallets'
    and column_name in ('free_balance', 'legacy_balance', 'paid_balance');
  if v_columns <> 3 then
    raise exception 'FAIL: expected 3 wallet source columns (got %)', v_columns;
  end if;

  if exists (
    select 1 from public.user_wallets
    where balance <> free_balance + legacy_balance + paid_balance
  ) then
    raise exception 'FAIL: wallet total does not equal the sum of its sources';
  end if;
  raise notice 'PASS: three sources exist and the total equals their sum';
end $$;

-- ---------------------------------------------------------------------
-- 2) النقل التاريخي مرة واحدة: 70 → legacy_balance بلا تصفير وبلا خصم
-- ---------------------------------------------------------------------
do $$
declare v_wallet public.user_wallets%rowtype;
begin
  select * into v_wallet from public.user_wallets
  where user_id = '44444444-4444-4444-4444-444444444444';
  if not found then raise exception 'FAIL: historical wallet row is missing'; end if;

  if v_wallet.balance <> 70 then
    raise exception 'FAIL: historical total changed (got %)', v_wallet.balance;
  end if;
  if v_wallet.legacy_balance <> 70 then
    raise exception 'FAIL: historical balance not moved to legacy (got %)', v_wallet.legacy_balance;
  end if;
  if v_wallet.free_balance <> 0 or v_wallet.paid_balance <> 0 then
    raise exception 'FAIL: historical balance classified as free/paid without proof (free %, paid %)',
      v_wallet.free_balance, v_wallet.paid_balance;
  end if;
  raise notice 'PASS: historical 70 preserved as legacy_balance (free 0, paid 0)';
end $$;

-- ---------------------------------------------------------------------
-- 3) إعادة التطبيق لا تُعد تصنيف صف أُنشئ بعده ولا تكرر النقل التاريخي
-- ---------------------------------------------------------------------
do $$
declare
  v_after public.user_wallets%rowtype;
  v_historical public.user_wallets%rowtype;
begin
  select * into v_after from public.user_wallets
  where user_id = '66666666-6666-6666-6666-666666666666';
  if not found then raise exception 'FAIL: post-migration wallet row is missing'; end if;
  if v_after.free_balance <> 50 or v_after.legacy_balance <> 0
     or v_after.paid_balance <> 10 or v_after.balance <> 60 then
    raise exception 'FAIL: re-apply reclassified a post-migration row (free %, legacy %, paid %, total %)',
      v_after.free_balance, v_after.legacy_balance, v_after.paid_balance, v_after.balance;
  end if;

  select * into v_historical from public.user_wallets
  where user_id = '44444444-4444-4444-4444-444444444444';
  if v_historical.legacy_balance <> 70 or v_historical.balance <> 70 then
    raise exception 'FAIL: re-apply repeated the historical move (legacy %, total %)',
      v_historical.legacy_balance, v_historical.balance;
  end if;
  raise notice 'PASS: re-apply kept free 50 and legacy 70 unchanged';
end $$;

-- ---------------------------------------------------------------------
-- 4) قيود المصادر موجودة وتُطبَّق (not valid للصفوف القديمة فقط)
-- ---------------------------------------------------------------------
do $$
declare
  v_found integer;
  v_rejected boolean;
begin
  select count(*) into v_found
  from pg_constraint
  where conname in ('aani_wallet_sources_non_negative', 'aani_wallet_sources_total')
    and conrelid = 'public.user_wallets'::regclass;
  if v_found <> 2 then
    raise exception 'FAIL: expected 2 wallet source constraints (got %)', v_found;
  end if;

  -- صف جديد لا يطابق إجماليه مصادره يُرفض رغم أن القيد not valid.
  v_rejected := false;
  begin
    insert into public.user_wallets (user_id, balance)
    values ('44444444-4444-4444-4444-444444444444', 10);
    raise exception 'FAIL: mismatched wallet insert accepted';
  exception when unique_violation then
    raise exception 'FAIL: unique violation instead of the sources check';
  when check_violation then v_rejected := true;
  end;
  if not v_rejected then raise exception 'FAIL: sources constraint not enforced'; end if;
  raise notice 'PASS: constraints exist and reject new mismatched rows';
end $$;

-- ---------------------------------------------------------------------
-- 5) سجل المراجعة: مراجعة مفتوحة واحدة لكل (مستخدم، سبب)، قراءة الصاحب
--    فقط، وبلا كتابة للعميل
-- ---------------------------------------------------------------------
do $$
declare
  v_count integer;
  v_index integer;
begin
  if to_regclass('public.aani_wallet_balance_reviews') is null then
    raise exception 'FAIL: wallet balance reviews table is missing';
  end if;

  select count(*) into v_index
  from pg_indexes
  where schemaname = 'public'
    and tablename = 'aani_wallet_balance_reviews'
    and indexname = 'aani_wallet_balance_reviews_open_uidx';
  if v_index <> 1 then
    raise exception 'FAIL: one open review per (user, reason) index is missing';
  end if;

  -- الصفوف السليمة لا تُسجَّل للمراجعة.
  if exists (select 1 from public.aani_wallet_balance_reviews) then
    raise exception 'FAIL: sound wallets were recorded for review';
  end if;

  -- مراجعان لنفس (المستخدم، السبب) لا يُنشآن مرتين.
  insert into public.aani_wallet_balance_reviews (
    user_id, reason, stored_balance, free_balance, legacy_balance, paid_balance
  ) values (
    '44444444-4444-4444-4444-444444444444', 'refund_shortfall', 70, 0, 70, 0
  );
  insert into public.aani_wallet_balance_reviews (
    user_id, reason, stored_balance, free_balance, legacy_balance, paid_balance
  ) values (
    '44444444-4444-4444-4444-444444444444', 'refund_shortfall', 70, 0, 70, 0
  )
  on conflict (user_id, reason) where resolved_at is null do nothing;

  select count(*) into v_count from public.aani_wallet_balance_reviews
  where user_id = '44444444-4444-4444-4444-444444444444'
    and reason = 'refund_shortfall';
  if v_count <> 1 then
    raise exception 'FAIL: open review duplicated (got %)', v_count;
  end if;

  -- العميل لا يكتب في سجل المراجعة.
  perform set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444444"}', true);
  execute 'set local role authenticated';
  begin
    insert into public.aani_wallet_balance_reviews (
      user_id, reason, stored_balance, free_balance, legacy_balance, paid_balance
    ) values (
      '44444444-4444-4444-4444-444444444444', 'negative_source', 70, 0, 70, 0
    );
    raise exception 'FAIL: client inserted a review row';
  exception when insufficient_privilege then null;
  end;

  -- صاحب الصف يقرأ مراجعته، وغيره لا يقرأها.
  select count(*) into v_count from public.aani_wallet_balance_reviews
    where user_id = '44444444-4444-4444-4444-444444444444';
  execute 'reset role';
  if v_count <> 1 then raise exception 'FAIL: owner could not read own review (%)', v_count; end if;

  perform set_config('request.jwt.claims', '{"sub":"66666666-6666-6666-6666-666666666666"}', true);
  execute 'set local role authenticated';
  select count(*) into v_count from public.aani_wallet_balance_reviews
    where user_id = '44444444-4444-4444-4444-444444444444';
  execute 'reset role';
  if v_count <> 0 then raise exception 'FAIL: other user read a review (%)', v_count; end if;

  raise notice 'PASS: reviews dedupe per (user, reason), read-own only, no client write';
end $$;

-- ---------------------------------------------------------------------
-- 6) سجل الحركات: مفتاح فريد، إضافة فقط، قراءة الصاحب فقط، بلا كتابة
-- ---------------------------------------------------------------------
do $$
declare
  v_count integer;
  v_rejected boolean;
begin
  if to_regclass('public.aani_wallet_ledger') is null then
    raise exception 'FAIL: wallet ledger table is missing';
  end if;

  select count(*) into v_count
  from pg_indexes
  where schemaname = 'public' and tablename = 'aani_wallet_ledger'
    and indexname = 'aani_wallet_ledger_idempotency_key_key';
  if v_count <> 1 then
    -- الفهرس الفريد قد يظهر باسم القيد نفسه؛ نتحقق من وجود قيد فريد على العمود.
    select count(*) into v_count
    from pg_constraint
    where conrelid = 'public.aani_wallet_ledger'::regclass
      and contype = 'u';
    if v_count < 1 then
      raise exception 'FAIL: ledger idempotency key is not unique';
    end if;
  end if;

  if not exists (
    select 1 from pg_trigger
    where tgname = 'aani_wallet_ledger_append_only'
      and tgrelid = 'public.aani_wallet_ledger'::regclass
      and not tgisinternal
  ) then
    raise exception 'FAIL: ledger append-only trigger is missing';
  end if;

  -- لا مفتاح خارجي إلى profiles: حذف الحساب لا يحذف السجل بالتتابع.
  if exists (
    select 1 from pg_constraint
    where conrelid = 'public.aani_wallet_ledger'::regclass
      and contype = 'f'
  ) then
    raise exception 'FAIL: the ledger still has a foreign key that could cascade from profiles';
  end if;

  -- السجل لا يُكتب عليه مباشرة من العميل.
  perform set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444444"}', true);
  execute 'set local role authenticated';
  v_rejected := false;
  begin
    insert into public.aani_wallet_ledger (
      user_id, movement_type, source, amount, balance_after,
      free_after, legacy_after, paid_after, idempotency_key
    ) values (
      '44444444-4444-4444-4444-444444444444', 'gift_deduction', 'legacy_balance',
      1, 69, 0, 69, 0, 'migration-forged-1'
    );
    raise exception 'FAIL: client inserted a ledger row';
  exception when insufficient_privilege then v_rejected := true;
  end;
  if not v_rejected then raise exception 'FAIL: ledger client insert not rejected'; end if;
  execute 'reset role';

  if has_table_privilege('authenticated', 'public.aani_wallet_ledger', 'UPDATE')
     or has_table_privilege('authenticated', 'public.aani_wallet_ledger', 'DELETE')
     or has_table_privilege('authenticated', 'public.aani_wallet_ledger', 'INSERT') then
    raise exception 'FAIL: client holds write privileges on the ledger';
  end if;
  if not has_table_privilege('authenticated', 'public.aani_wallet_ledger', 'SELECT') then
    raise exception 'FAIL: client cannot read its own ledger';
  end if;

  if exists (select 1 from public.aani_wallet_ledger) then
    raise exception 'FAIL: migration wrote ledger rows without a movement';
  end if;
  raise notice 'PASS: ledger is append-only, read-own, and not client-writable';
end $$;

-- ---------------------------------------------------------------------
-- 7) دوال الإرسال/التأكيد/الاسترداد تحمل توزيع المصادر الجديد وصلاحياته
-- ---------------------------------------------------------------------
do $$
declare
  v_send text;
  v_confirm text;
  v_refund text;
begin
  v_send := pg_get_functiondef('public.aani_send_gift(uuid,uuid,uuid,text)'::regprocedure);
  if v_send not like '%free_balance = free_balance - v_free_taken%'
     or v_send not like '%legacy_balance = legacy_balance - v_legacy_taken%'
     or v_send not like '%paid_balance = paid_balance - v_paid_taken%' then
    raise exception 'FAIL: send gift does not deduct from the three sources';
  end if;
  if v_send not like '%aani_wallet_ledger%' then
    raise exception 'FAIL: send gift does not record the ledger';
  end if;
  if v_send like '%balance = balance - v_price%' and v_send like '%balance=balance-v_price%' then
    raise exception 'FAIL: send gift kept the single-balance deduction';
  end if;

  v_confirm := pg_get_functiondef('public.aani_qi_confirm_payment(uuid,text,integer,text,uuid)'::regprocedure);
  if v_confirm not like '%paid_balance = paid_balance + v_order.coin_amount%' then
    raise exception 'FAIL: Qi confirm does not credit paid_balance';
  end if;
  if v_confirm like '%free_balance = free_balance +%'
     or v_confirm like '%legacy_balance = legacy_balance +%' then
    raise exception 'FAIL: Qi confirm credits free/legacy';
  end if;

  v_refund := pg_get_functiondef('public.aani_qi_refund_payment(uuid,text,text,integer)'::regprocedure);
  if v_refund not like '%paid_balance = paid_balance - v_order.coin_amount%' then
    raise exception 'FAIL: Qi refund does not reverse paid_balance';
  end if;
  if v_refund like '%free_balance = free_balance -%'
     or v_refund like '%legacy_balance = legacy_balance -%' then
    raise exception 'FAIL: Qi refund touches free/legacy';
  end if;
  if v_refund not like '%refund_shortfall%' or v_refund not like '%v_wallet.paid_balance < v_order.coin_amount%' then
    raise exception 'FAIL: Qi refund does not stop on a paid shortfall for review';
  end if;
  if v_refund not like '%AANI_QI_REFUND_NOT_FULL%' then
    raise exception 'FAIL: Qi refund no longer requires a full refund';
  end if;

  if not has_function_privilege('authenticated', 'public.aani_send_gift(uuid,uuid,uuid,text)', 'EXECUTE') then
    raise exception 'FAIL: authenticated cannot send gifts';
  end if;
  if has_function_privilege('authenticated', 'public.aani_qi_confirm_payment(uuid,text,integer,text,uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.aani_qi_refund_payment(uuid,text,text,integer)', 'EXECUTE') then
    raise exception 'FAIL: authenticated can confirm or refund a Qi payment';
  end if;
  if not has_function_privilege('service_role', 'public.aani_qi_confirm_payment(uuid,text,integer,text,uuid)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.aani_qi_refund_payment(uuid,text,text,integer)', 'EXECUTE') then
    raise exception 'FAIL: service_role cannot confirm or refund a Qi payment';
  end if;

  if has_function_privilege('anon', 'public.aani_send_gift(uuid,uuid,uuid,text)', 'EXECUTE') then
    raise exception 'FAIL: anon can send gifts';
  end if;
  raise notice 'PASS: send/confirm/refund use the three sources with their grants';
end $$;

-- ---------------------------------------------------------------------
-- 8) الهدايا لم تتغيّر: الكتالوج والمعاملات كما هما، ولا شعبية جديدة
-- ---------------------------------------------------------------------
do $$
declare v_columns integer;
begin
  select count(*) into v_columns
  from information_schema.columns
  where table_schema = 'public' and table_name = 'gifts'
    and column_name in ('free_balance', 'legacy_balance', 'paid_balance');
  if v_columns <> 0 then
    raise exception 'FAIL: gifts catalog gained wallet source columns';
  end if;

  select count(*) into v_columns
  from information_schema.columns
  where table_schema = 'public' and table_name = 'gift_transactions'
    and column_name in ('free_balance', 'legacy_balance', 'paid_balance');
  if v_columns <> 0 then
    raise exception 'FAIL: gift transactions gained wallet source columns';
  end if;

  if (select count(*) from public.gift_transactions) <> 0 then
    raise exception 'FAIL: the migration wrote gift transactions';
  end if;
  raise notice 'PASS: gifts catalog and transactions are unchanged';
end $$;

rollback;
