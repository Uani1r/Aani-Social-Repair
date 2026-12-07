-- =====================================================================
-- مصادر أرصدة المحفظة الثلاثة: free / legacy / paid (ترحيل مستقل جديد).
--
-- السياق:
--   public.user_wallets كانت تحمل عموداً واحداً `balance` بلا مصدر معلن.
--   هذا الترحيل يفصل المصادر الثلاثة ويُبقي `balance` إجمالياً متوافقاً:
--       balance = free_balance + legacy_balance + paid_balance
--   فتظل كل المسارات القديمة (aani_send_gift، Qi، aani_user_popularity،
--   fetchMyBalance) تعمل بلا تغيير في نداءاتها.
--
-- ما يفعله هذا الترحيل (كل أمر قابل لإعادة التطبيق بلا تكرار أو إعادة تصنيف):
--   1) إضافة الأعمدة الثلاثة إلى user_wallets، بلا تغيير تعريف `balance`.
--   2) النقل التاريخي مرة واحدة فقط: الرصيد القائم غير المُصنَّف ينتقل كما هو
--      إلى legacy_balance، ويبدآن free_balance وpaid_balance صفراً للحسابات
--      التاريخية. لا يُصفَّر رصيد، ولا يُخصم منه، ولا يُصنَّف free/paid
--      بالتخمين. لا يُعاد هذا النقل عند إعادة التطبيق (شرط وجود الأعمدة).
--   3) قيود المصادر: كل مصدر >= 0، والإجمالي = مجموع المصادر. القيود
--      `not valid` فلا تُفشل الترحيل على صف قديم، لكنها تُطبَّق على كل صف
--      جديد أو مُعدَّل، فلا يُنشأ اختلاف جديد.
--   4) سجل مراجعة aani_wallet_balance_reviews: كل اختلاف قائم بين الإجمالي
--      والمصادر يُسجَّل للمراجعة الإدارية ولا يُصحَّح بالتخمين، وكل استرداد
--      يحتاج تدقيقاً يُسجَّل فيه كذلك.
--   5) سجل حركات دائم aani_wallet_ledger: إضافة فقط (لا تعديل ولا حذف)، صف
--      لكل مصدر مستخدم في الحركة، بمفتاح idempotency فريد، وقراءة الصاحب فقط.
--      السجل غير مرتبط بـprofiles بمفتاح خارجي: حذف الحساب لا يحذف سجل حركاته
--      ولا يتعارض مع قاعدة الإضافة فقط.
--   6) استبدال aani_send_gift: الخصم بالترتيب الإلزامي free ثم legacy ثم
--      paid في معاملة واحدة، مع الحفاظ الكامل على التحقق من الهوية والمفتاح
--      والتكرار وقفل الحظر وقفل advisory وقفل صف المحفظة والإشعار الاختياري.
--   7) استبدال aani_qi_confirm_payment: بعد التأكيد الخادمي يُضاف عدد عملات
--      الطلب إلى paid_balance فقط (وإلى الإجمالي في العبارة نفسها).
--      واستبدال aani_qi_refund_payment: يعكس من paid_balance فقط، ولا يمسّ
--      free/legacy إطلاقاً، ولا يجعل paid سالباً؛ وعند نقص المدفوع يتوقف
--      العكس التلقائي ويُسجَّل الطلب للمراجعة الإدارية مع الحفاظ على
--      idempotency (الحدث نفسه لا يُعالج مرتين).
--
-- ما لا يلمسه إطلاقاً: public.gifts وpublic.gift_transactions (بقيا كما هما)،
-- ومخطط sandbox بالكامل (Sandbox منفصل عن المحفظة الحقيقية)، ولا جدول أو دالة
-- أخرى، ولا RBAC، ولا is_verified، ولا نقاط الشعبية.
--
-- لا يبذر أي بيانات، ولا يتصل بأي خدمة، ولا يطبّق نفسه على أي قاعدة هنا،
-- ولا يغيّر سياسة الاسترداد خارج نطاق المصادر أعلاه.
-- =====================================================================
begin;

-- =====================================================================
-- 1) الأعمدة الثلاثة والنقل التاريخي (مرة واحدة فقط)
-- =====================================================================
do $$
declare
  v_existing integer;
begin
  select count(*) into v_existing
  from information_schema.columns
  where table_schema = 'public'
    and table_name = 'user_wallets'
    and column_name in ('free_balance', 'legacy_balance', 'paid_balance');

  -- سبق الترحيل (أو جزء منه): لا إعادة تصنيف ولا نقل تاريخي ثانٍ إطلاقاً،
  -- فالصفوف التي أُنشئت بعد الترحيل تحتفظ بمصادرها (free/legacy/paid) كما هي.
  if v_existing > 0 then
    raise notice 'user_wallets: مصادر الأرصدة موجودة مسبقاً — تم تخطي النقل التاريخي.';
    return;
  end if;

  alter table public.user_wallets
    add column if not exists free_balance integer not null default 0,
    add column if not exists legacy_balance integer not null default 0,
    add column if not exists paid_balance integer not null default 0;

  -- النقل التاريخي: الرصيد غير المُصنَّف يصبح رصيداً قديماً كما هو (بلا تصفير
  -- وبلا خصم). الصفوف الصفرية تبقى صفراً في المصادر الثلاثة.
  update public.user_wallets
  set legacy_balance = balance
  where balance > 0;

  raise notice 'user_wallets: تم نقل الرصيد التاريخي إلى legacy_balance مرة واحدة.';
end $$;

-- =====================================================================
-- 2) قيود المصادر — تُطبَّق على كل صف جديد أو مُعدَّل (not valid للقديم)
-- =====================================================================
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'aani_wallet_sources_non_negative'
      and conrelid = 'public.user_wallets'::regclass
  ) then
    alter table public.user_wallets
      add constraint aani_wallet_sources_non_negative
      check (
        free_balance >= 0
        and legacy_balance >= 0
        and paid_balance >= 0
      ) not valid;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'aani_wallet_sources_total'
      and conrelid = 'public.user_wallets'::regclass
  ) then
    alter table public.user_wallets
      add constraint aani_wallet_sources_total
      check (balance = free_balance + legacy_balance + paid_balance) not valid;
  end if;
end $$;

-- =====================================================================
-- 3) سجل المراجعة: اختلاف قائم أو استرداد يحتاج تدقيقاً إدارياً
-- =====================================================================
create table if not exists public.aani_wallet_balance_reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  reason text not null
    check (reason in ('migration_mismatch', 'refund_shortfall', 'negative_source')),
  stored_balance integer not null,
  free_balance integer not null,
  legacy_balance integer not null,
  paid_balance integer not null,
  required_amount integer check (required_amount is null or required_amount >= 0),
  details jsonb,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create index if not exists aani_wallet_balance_reviews_user_idx
  on public.aani_wallet_balance_reviews (user_id, created_at desc);

-- مراجعة مفتوحة واحدة لكل (مستخدم، سبب): تكرار الترحيل أو الحدث لا يكررها.
create unique index if not exists aani_wallet_balance_reviews_open_uidx
  on public.aani_wallet_balance_reviews (user_id, reason)
  where resolved_at is null;

alter table public.aani_wallet_balance_reviews enable row level security;

drop policy if exists aani_wallet_balance_reviews_select_own
  on public.aani_wallet_balance_reviews;
create policy aani_wallet_balance_reviews_select_own
  on public.aani_wallet_balance_reviews
  for select to authenticated
  using (auth.uid() = user_id);

-- لا كتابة للعميل: التسجيل من الدوال (security definer) والمشغّل الإداري فقط.
revoke all on public.aani_wallet_balance_reviews from public, anon, authenticated;
grant select on public.aani_wallet_balance_reviews to authenticated;

-- تسجيل أي اختلاف قائم بين الإجمالي والمصادر للمراجعة (بلا تصحيح بالتخمين
-- وبلا فقدان رصيد). لا يُنشأ اختلاف جديد بعد القيود، لكن الصفوف القديمة
-- التي وصلت مختلفة تُسجَّل هنا بدل تجاهلها.
insert into public.aani_wallet_balance_reviews (
  user_id, reason, stored_balance, free_balance, legacy_balance, paid_balance, details
)
select
  wallet.user_id,
  'migration_mismatch',
  wallet.balance,
  wallet.free_balance,
  wallet.legacy_balance,
  wallet.paid_balance,
  jsonb_build_object('source', '20280107000000_aani_wallet_balance_sources')
from public.user_wallets as wallet
where wallet.balance <> wallet.free_balance + wallet.legacy_balance + wallet.paid_balance
on conflict (user_id, reason) where resolved_at is null do nothing;

-- =====================================================================
-- 4) سجل الحركات الدائم (إضافة فقط): صف لكل مصدر مستخدم في الحركة
-- =====================================================================
create table if not exists public.aani_wallet_ledger (
  id uuid primary key default gen_random_uuid(),
  -- لا مفتاح خارجي إلى profiles: السجل يبقى بعد حذف الحساب، فلا يُحذف
  -- بالتتابع (ON DELETE CASCADE) ولا يتعارض حذف الحساب مع قاعدة الإضافة فقط.
  user_id uuid not null,
  movement_type text not null
    check (movement_type in ('gift_deduction', 'qi_credit', 'qi_reversal', 'admin_review')),
  source text
    check (source in ('free_balance', 'legacy_balance', 'paid_balance')),
  -- مقدار الحركة من هذا المصدر (موجب دائماً؛ الاتجاه من movement_type).
  amount integer not null check (amount >= 0),
  -- الأرصدة بعد الحركة: الإجمالي والمصادر الثلاثة (تتبّع كافٍ بلا تخمين).
  balance_after integer not null,
  free_after integer not null,
  legacy_after integer not null,
  paid_after integer not null,
  -- مرجع العملية: معاملة الهدية أو طلب Qi.
  reference uuid,
  operation_reference text
    check (operation_reference is null or operation_reference in ('gift', 'qi_payment', 'qi_refund')),
  -- مفتاح منع التكرار: حركة واحدة فقط لكل مفتاح (ولا صف مكرر للحدث نفسه).
  idempotency_key text not null unique
    check (length(btrim(idempotency_key)) > 0),
  details jsonb,
  created_at timestamptz not null default now()
);

-- أي نسخة سابقة من هذا الجدول ربطته بـprofiles بمفتاح خارجي متتابع: يُزال
-- الآن، فيبقى السجل بعد حذف الحساب ولا يفشل الحذف بسبب قاعدة الإضافة فقط.
alter table public.aani_wallet_ledger
  drop constraint if exists aani_wallet_ledger_user_id_fkey;

create index if not exists aani_wallet_ledger_user_idx
  on public.aani_wallet_ledger (user_id, created_at desc);
create index if not exists aani_wallet_ledger_reference_idx
  on public.aani_wallet_ledger (reference);

alter table public.aani_wallet_ledger enable row level security;

drop policy if exists aani_wallet_ledger_select_own on public.aani_wallet_ledger;
create policy aani_wallet_ledger_select_own on public.aani_wallet_ledger
  for select to authenticated
  using (auth.uid() = user_id);

revoke all on public.aani_wallet_ledger from public, anon, authenticated;
grant select on public.aani_wallet_ledger to authenticated;

-- السجل إضافة فقط: لا حذف ولا تعديل لأي صف. التصحيح يكون بحركة عكسية جديدة،
-- فلا يُفقد أثر مالي ولا يُعاد كتابة التاريخ.
create or replace function public.aani_wallet_ledger_append_only()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  raise exception 'AANI_WALLET_LEDGER_APPEND_ONLY'
    using errcode = '42501',
          hint = 'سجّل حركة تصحيحية عكسية جديدة بدل تعديل أو حذف صف قائم.';
end;
$$;
revoke all on function public.aani_wallet_ledger_append_only() from public, anon, authenticated;

drop trigger if exists aani_wallet_ledger_append_only on public.aani_wallet_ledger;
create trigger aani_wallet_ledger_append_only
  before update or delete on public.aani_wallet_ledger
  for each row execute function public.aani_wallet_ledger_append_only();

-- =====================================================================
-- 5) إرسال الهدية: الخصم بالترتيب free → legacy → paid في معاملة واحدة
--
-- نفس توقيع الدالة السابق ونفس التحقق والسلوك في كل ما عدا توزيع الخصم:
--   * التحقق من الهوية ومنع الإرسال للنفس ومنع الحظر.
--   * idempotency: نفس المفتاح مرتين → معاملة واحدة وخصم واحد (duplicate).
--   * قفل advisory لكل (sender, key) وقفل صف المحفظة (for update).
--   * إشعار اختياري لا يُفشل الإرسال.
-- =====================================================================
create or replace function public.aani_send_gift(
  p_sender_id uuid,
  p_recipient_id uuid,
  p_gift_id uuid,
  p_idempotency_key text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_price integer;
  v_points integer;
  v_wallet public.user_wallets%rowtype;
  v_existing public.gift_transactions%rowtype;
  v_tx public.gift_transactions%rowtype;
  v_free_taken integer := 0;
  v_legacy_taken integer := 0;
  v_paid_taken integer := 0;
  v_remaining integer;
begin
  if auth.uid() is null then raise exception 'auth required' using errcode='42501'; end if;
  if auth.uid() <> p_sender_id then raise exception 'forbidden' using errcode='42501'; end if;
  if p_sender_id = p_recipient_id then raise exception 'self' using errcode='22023'; end if;
  if p_idempotency_key is null or length(trim(p_idempotency_key)) = 0 then
    raise exception 'idempotency key required' using errcode='22023';
  end if;

  -- advisory lock per (sender, key)
  perform pg_advisory_xact_lock(hashtext(p_sender_id::text || ':' || p_idempotency_key));

  select * into v_existing from public.gift_transactions
  where sender_id = p_sender_id and idempotency_key = p_idempotency_key
  limit 1;
  if found then
    return jsonb_build_object('ok',true,'duplicate',true,'transaction_id',v_existing.id,'price_paid',v_existing.price_paid,'popularity_points',v_existing.popularity_points);
  end if;

  -- منع إرسال هدية جديدة إلى مستخدم محظور (إن وجدت دالة الحظر).
  -- بعد فحص idempotency، فإعادة المحاولة بنفس المفتاح تعيد المعاملة السابقة
  -- (duplicate) حتى لو حدث حظر لاحقاً، ويُمنع الحظر كل إرسال جديد.
  if to_regprocedure('public.aani_is_user_blocked(uuid,uuid)') is not null
     and public.aani_is_user_blocked(p_sender_id, p_recipient_id) then
    raise exception 'blocked' using errcode='42501';
  end if;

  select price, popularity_points into v_price, v_points from public.gifts where id=p_gift_id and is_active=true;
  if not found then raise exception 'gift unavailable' using errcode='42704'; end if;

  insert into public.user_wallets (user_id, free_balance, legacy_balance, paid_balance, balance, updated_at)
  values (p_sender_id, 0, 0, 0, 0, now())
  on conflict (user_id) do nothing;
  select * into v_wallet from public.user_wallets where user_id=p_sender_id for update;

  -- الإجمالي المخزّن يجب أن يساوي مجموع المصادر: لا خصم من كائن مختلف،
  -- ولا تصحيح بالتخمين (يُرفض الطلب ويُقرأ الرصيد كما هو).
  if v_wallet.balance <> v_wallet.free_balance + v_wallet.legacy_balance + v_wallet.paid_balance then
    raise exception 'wallet balance mismatch' using errcode='22023';
  end if;
  if v_wallet.balance < v_price then
    raise exception 'insufficient balance' using errcode='42001';
  end if;

  -- الترتيب الإلزامي: المجاني أولاً ثم القديم ثم المدفوع.
  v_remaining := v_price;

  v_free_taken := least(v_wallet.free_balance, v_remaining);
  v_remaining := v_remaining - v_free_taken;

  v_legacy_taken := least(v_wallet.legacy_balance, v_remaining);
  v_remaining := v_remaining - v_legacy_taken;

  v_paid_taken := least(v_wallet.paid_balance, v_remaining);
  v_remaining := v_remaining - v_paid_taken;

  if v_remaining <> 0 then
    raise exception 'insufficient balance' using errcode='42001';
  end if;

  update public.user_wallets
  set free_balance = free_balance - v_free_taken,
      legacy_balance = legacy_balance - v_legacy_taken,
      paid_balance = paid_balance - v_paid_taken,
      balance = balance - v_price,
      updated_at = now()
  where user_id = p_sender_id
  returning * into v_wallet;

  insert into public.gift_transactions (gift_id,sender_id,recipient_id,price_paid,popularity_points,created_at,idempotency_key)
  values (p_gift_id,p_sender_id,p_recipient_id,v_price,v_points,now(),p_idempotency_key)
  returning * into v_tx;

  -- سجل الحركات: صف لكل مصدر استُخدم فعلاً في هذه المعاملة (بلا صف صفري).
  insert into public.aani_wallet_ledger (
    user_id, movement_type, source, amount, balance_after,
    free_after, legacy_after, paid_after, reference,
    operation_reference, idempotency_key, details
  )
  select
    p_sender_id, 'gift_deduction', moved.source, moved.amount,
    v_wallet.balance, v_wallet.free_balance, v_wallet.legacy_balance,
    v_wallet.paid_balance, v_tx.id, 'gift',
    p_idempotency_key || ':' || moved.source,
    jsonb_build_object(
      'gift_id', p_gift_id,
      'recipient_id', p_recipient_id,
      'price_paid', v_price
    )
  from (values
    ('free_balance', v_free_taken),
    ('legacy_balance', v_legacy_taken),
    ('paid_balance', v_paid_taken)
  ) as moved(source, amount)
  where moved.amount > 0;

  begin
    insert into public.notifications (user_id,actor_id,type,content,reference_id,created_at)
    values (p_recipient_id,p_sender_id,'gift','تلقيت هديةً جديدة.',v_tx.id,now());
  exception when others then
    raise warning 'gift notification failed: %', SQLERRM;
  end;

  return jsonb_build_object(
    'ok',true,
    'duplicate',false,
    'transaction_id',v_tx.id,
    'balance',v_wallet.balance,
    'free_balance',v_wallet.free_balance,
    'legacy_balance',v_wallet.legacy_balance,
    'paid_balance',v_wallet.paid_balance,
    'price_paid',v_price,
    'popularity_points',v_points,
    'total_deducted',v_price,
    'deducted',jsonb_build_object(
      'free_balance',v_free_taken,
      'legacy_balance',v_legacy_taken,
      'paid_balance',v_paid_taken
    )
  );
end;
$$;
revoke all on function public.aani_send_gift(uuid,uuid,uuid,text) from public, anon;
grant execute on function public.aani_send_gift(uuid,uuid,uuid,text) to authenticated;

-- =====================================================================
-- 6) مشتريات Qi: التأكيد يُضيف إلى paid_balance فقط
--
-- لا تغيير في التحقق الخادمي ولا في منع التكرار ولا في منح الاستحقاق:
-- يُضاف عدد عملات الطلب إلى paid_balance (وإلى الإجمالي في العبارة نفسها)،
-- ولا يُمسّ free_balance ولا legacy_balance.
-- =====================================================================
create or replace function public.aani_qi_confirm_payment(
  p_order_id uuid,
  p_provider_order_ref text,
  p_paid_amount_iqd integer,
  p_provider_event_id text,
  p_user_id uuid default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_order public.aani_qi_purchase_orders%rowtype;
  v_wallet public.user_wallets%rowtype;
  v_balance integer;
begin
  if p_order_id is null then
    raise exception 'AANI_QI_ORDER_REQUIRED' using errcode = '22023';
  end if;
  if p_provider_order_ref is null or length(btrim(p_provider_order_ref)) = 0 then
    raise exception 'AANI_QI_PROVIDER_REF_REQUIRED' using errcode = '22023';
  end if;
  if p_provider_event_id is null or length(btrim(p_provider_event_id)) = 0 then
    raise exception 'AANI_QI_EVENT_REQUIRED' using errcode = '22023';
  end if;

  select * into v_order
  from public.aani_qi_purchase_orders
  where id = p_order_id
  for update;
  if not found then
    raise exception 'AANI_QI_ORDER_NOT_FOUND' using errcode = '42704';
  end if;

  -- الإشعار نفسه لا يُعالج مرتين: أول إشعار ناجح يمنح مرة واحدة.
  if exists (
    select 1 from public.aani_qi_payment_events
    where provider_event_id = p_provider_event_id
  ) then
    return jsonb_build_object(
      'ok', true, 'duplicate', true, 'credited', false,
      'status', v_order.status, 'balance', null
    );
  end if;

  -- الطلب المدفوع أو المسترد لا يُعاد منحه.
  if v_order.status = 'paid' then
    insert into public.aani_qi_payment_events (
      provider_event_id, order_id, event_type, signature_verified,
      transaction_verified, result
    ) values (
      p_provider_event_id, v_order.id, 'payment.succeeded', true, true, 'duplicate'
    );
    return jsonb_build_object(
      'ok', true, 'duplicate', true, 'credited', false,
      'status', v_order.status, 'balance', null
    );
  end if;
  if v_order.status in ('failed', 'cancelled', 'refunded') then
    raise exception 'AANI_QI_ORDER_NOT_PENDING' using errcode = '22023';
  end if;

  -- مبلغ الإشعار يجب أن يساوي مبلغ الطلب، والمستخدم يجب أن يطابقه.
  if p_paid_amount_iqd is null or p_paid_amount_iqd <> v_order.price_iqd then
    raise exception 'AANI_QI_AMOUNT_MISMATCH' using errcode = '22023';
  end if;
  if p_user_id is not null and p_user_id <> v_order.user_id then
    raise exception 'AANI_QI_USER_MISMATCH' using errcode = '42501';
  end if;
  -- مرجع الطلب عند المزود لا يُستبدل بمرجع مختلف بعد ربطه.
  if v_order.provider_order_ref is not null
     and v_order.provider_order_ref <> p_provider_order_ref then
    raise exception 'AANI_QI_PROVIDER_REF_MISMATCH' using errcode = '22023';
  end if;

  update public.aani_qi_purchase_orders
  set status = 'paid',
      provider_order_ref = p_provider_order_ref,
      paid_at = now(),
      updated_at = now()
  where id = v_order.id
  returning * into v_order;

  if v_order.kind = 'coin_pack' then
    -- العملات تُضاف إلى الرصيد المدفوع فقط، مرة واحدة، بلا تعديل مباشر من العميل.
    insert into public.user_wallets (user_id, free_balance, legacy_balance, paid_balance, balance, updated_at)
    values (v_order.user_id, 0, 0, 0, 0, now())
    on conflict (user_id) do nothing;

    update public.user_wallets
    set paid_balance = paid_balance + v_order.coin_amount,
        balance = balance + v_order.coin_amount,
        updated_at = now()
    where user_id = v_order.user_id
    returning * into v_wallet;
    v_balance := v_wallet.balance;

    insert into public.aani_wallet_ledger (
      user_id, movement_type, source, amount, balance_after,
      free_after, legacy_after, paid_after, reference,
      operation_reference, idempotency_key, details
    ) values (
      v_order.user_id, 'qi_credit', 'paid_balance', v_order.coin_amount,
      v_wallet.balance, v_wallet.free_balance, v_wallet.legacy_balance,
      v_wallet.paid_balance, v_order.id, 'qi_payment',
      'qi_credit:' || p_provider_event_id,
      jsonb_build_object(
        'price_iqd', v_order.price_iqd,
        'provider_order_ref', p_provider_order_ref
      )
    );
  else
    -- الخدمة لا تخصم عملات: تُسجَّل استحقاقاً مرتبطاً بالطلب.
    insert into public.aani_service_entitlements (user_id, service_code, order_id, status)
    values (v_order.user_id, v_order.service_code, v_order.id, 'active')
    on conflict (order_id) do nothing;
    v_balance := null;
  end if;

  insert into public.aani_qi_payment_events (
    provider_event_id, order_id, event_type, signature_verified,
    transaction_verified, result
  ) values (
    p_provider_event_id, v_order.id, 'payment.succeeded', true, true, 'credited'
  );

  return jsonb_build_object(
    'ok', true,
    'duplicate', false,
    'credited', v_order.kind = 'coin_pack',
    'status', v_order.status,
    'balance', v_balance,
    'kind', v_order.kind,
    'service_code', v_order.service_code,
    'order_id', v_order.id,
    'price_iqd', v_order.price_iqd
  );
end;
$$;
-- لا execute لمستخدمي التطبيق: الاستدعاء من الخادم الموثوق وحده (service_role).
revoke all on function public.aani_qi_confirm_payment(uuid, text, integer, text, uuid)
  from public, anon, authenticated;
grant execute on function public.aani_qi_confirm_payment(uuid, text, integer, text, uuid)
  to service_role;

-- =====================================================================
-- 7) استرداد Qi: عكس من paid_balance فقط، وبلا رصيد سالب
--
-- الاسترداد كامل فقط (المبلغ = قيمة الطلب). لا عكس جزئي: إن كان المتبقي من
-- المدفوع أقل من عملات الطلب لا يُعكس جزء، ولا تُمسّ free/legacy، ولا يصبح
-- paid سالباً؛ تتوقف المعالجة التلقائية ويُسجَّل الطلب للمراجعة الإدارية،
-- ويُحفظ idempotency (الحدث نفسه لا يُعالج مرتين، ولا صف مراجعة مكرر).
-- =====================================================================
create or replace function public.aani_qi_refund_payment(
  p_order_id uuid,
  p_provider_event_id text,
  p_provider_refund_ref text,
  p_refund_amount_iqd integer
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_order public.aani_qi_purchase_orders%rowtype;
  v_wallet public.user_wallets%rowtype;
  v_reverse integer := 0;
  v_shortfall integer := 0;
  v_review boolean := false;
begin
  if p_order_id is null then
    raise exception 'AANI_QI_ORDER_REQUIRED' using errcode = '22023';
  end if;
  if p_provider_event_id is null or length(btrim(p_provider_event_id)) = 0 then
    raise exception 'AANI_QI_EVENT_REQUIRED' using errcode = '22023';
  end if;
  if p_provider_refund_ref is null or length(btrim(p_provider_refund_ref)) = 0 then
    raise exception 'AANI_QI_REFUND_REF_REQUIRED' using errcode = '22023';
  end if;

  select * into v_order
  from public.aani_qi_purchase_orders
  where id = p_order_id
  for update;
  if not found then
    raise exception 'AANI_QI_ORDER_NOT_FOUND' using errcode = '42704';
  end if;

  if v_order.status = 'refunded' then
    return jsonb_build_object(
      'ok', true, 'duplicate', true, 'status', v_order.status,
      'coins_reversed', 0, 'coins_shortfall', 0, 'review_required', false
    );
  end if;
  if v_order.status <> 'paid' then
    raise exception 'AANI_QI_ORDER_NOT_REFUNDABLE' using errcode = '22023';
  end if;
  -- استرداد كامل فقط: لا استرداد جزئي يعكس كل العملات أو يلغي الاستحقاق
  -- كاملاً مقابل جزء من المبلغ. لا سياسة تناسبية منفذة أو مختبرة هنا.
  if p_refund_amount_iqd is null or p_refund_amount_iqd <> v_order.price_iqd then
    raise exception 'AANI_QI_REFUND_NOT_FULL' using errcode = '22023';
  end if;

  update public.aani_qi_purchase_orders
  set status = 'refunded', updated_at = now()
  where id = v_order.id
  returning * into v_order;

  if v_order.kind = 'coin_pack' then
    select * into v_wallet
    from public.user_wallets
    where user_id = v_order.user_id
    for update;

    if v_wallet.user_id is null or v_wallet.paid_balance < v_order.coin_amount then
      -- لا عكس جزئي ولا مساس بـfree/legacy: تُوقف المعالجة التلقائية،
      -- ويُسجَّل الطلب للمراجعة الإدارية مع كامل تفاصيله.
      v_shortfall := v_order.coin_amount - coalesce(v_wallet.paid_balance, 0);
      v_review := true;

      insert into public.aani_wallet_balance_reviews (
        user_id, reason, stored_balance, free_balance, legacy_balance,
        paid_balance, required_amount, details
      ) values (
        v_order.user_id,
        'refund_shortfall',
        coalesce(v_wallet.balance, 0),
        coalesce(v_wallet.free_balance, 0),
        coalesce(v_wallet.legacy_balance, 0),
        coalesce(v_wallet.paid_balance, 0),
        v_order.coin_amount,
        jsonb_build_object(
          'order_id', v_order.id,
          'provider_refund_ref', p_provider_refund_ref,
          'price_iqd', v_order.price_iqd,
          'shortfall', v_shortfall
        )
      )
      on conflict (user_id, reason) where resolved_at is null do nothing;

      insert into public.aani_wallet_ledger (
        user_id, movement_type, source, amount, balance_after,
        free_after, legacy_after, paid_after, reference,
        operation_reference, idempotency_key, details
      ) values (
        v_order.user_id, 'admin_review', 'paid_balance', 0,
        coalesce(v_wallet.balance, 0),
        coalesce(v_wallet.free_balance, 0),
        coalesce(v_wallet.legacy_balance, 0),
        coalesce(v_wallet.paid_balance, 0),
        v_order.id, 'qi_refund', 'qi_review:' || p_provider_event_id,
        jsonb_build_object(
          'required_amount', v_order.coin_amount,
          'shortfall', v_shortfall,
          'provider_refund_ref', p_provider_refund_ref
        )
      );
    else
      update public.user_wallets
      set paid_balance = paid_balance - v_order.coin_amount,
          balance = balance - v_order.coin_amount,
          updated_at = now()
      where user_id = v_order.user_id
      returning * into v_wallet;
      v_reverse := v_order.coin_amount;

      insert into public.aani_wallet_ledger (
        user_id, movement_type, source, amount, balance_after,
        free_after, legacy_after, paid_after, reference,
        operation_reference, idempotency_key, details
      ) values (
        v_order.user_id, 'qi_reversal', 'paid_balance', v_order.coin_amount,
        v_wallet.balance, v_wallet.free_balance, v_wallet.legacy_balance,
        v_wallet.paid_balance, v_order.id, 'qi_refund',
        'qi_reversal:' || p_provider_event_id,
        jsonb_build_object(
          'price_iqd', v_order.price_iqd,
          'provider_refund_ref', p_provider_refund_ref
        )
      );
    end if;
  else
    -- إلغاء الاستحقاق المرتبط بالطلب المسترد (الإضافة لم تبق فعّالة).
    update public.aani_service_entitlements
    set status = 'revoked', revoked_at = now()
    where order_id = v_order.id and status = 'active';
  end if;

  insert into public.aani_qi_refunds (
    order_id, provider_refund_ref, amount_iqd, coins_reversed, coins_shortfall
  ) values (
    v_order.id, p_provider_refund_ref, p_refund_amount_iqd, v_reverse, v_shortfall
  );

  insert into public.aani_qi_payment_events (
    provider_event_id, order_id, event_type, signature_verified,
    transaction_verified, result
  ) values (
    p_provider_event_id, v_order.id, 'payment.refunded', true, true, 'refunded'
  );

  return jsonb_build_object(
    'ok', true, 'duplicate', false, 'status', v_order.status,
    'coins_reversed', v_reverse, 'coins_shortfall', v_shortfall,
    'review_required', v_review
  );
end;
$$;
revoke all on function public.aani_qi_refund_payment(uuid, text, text, integer)
  from public, anon, authenticated;
grant execute on function public.aani_qi_refund_payment(uuid, text, text, integer)
  to service_role;

-- =====================================================================
-- 8) تنبيه realtime على السجل عند توفّر النشر (لا يغيّر أي بيانات)
-- =====================================================================
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'aani_wallet_ledger'
     ) then
    execute 'alter publication supabase_realtime add table public.aani_wallet_ledger';
  end if;
end $$;

commit;
