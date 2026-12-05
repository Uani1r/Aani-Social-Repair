-- =====================================================================
-- مشتريات آني عبر بوابة Qi — طبقة قاعدة البيانات فقط (لم تُطبَّق على أي قاعدة).
--
-- وسيلة الدفع الوحيدة: بطاقة Qi Mastercard الصادرة بالتعاون مع مصرف
-- الرافدين. لا محفظة ولا بوابة أخرى في هذا الترحيل.
--
-- ما ينشئه هذا الترحيل (كل الأوامر idempotent، وإعادة تطبيقه لا تغيّر شيئاً):
--   1) كتالوج واحد قابل للتوسع لنوعي المشتريات: باقات العملات والخدمات
--      الرقمية المدفوعة. لا يُبذر أي سعر ولا باقة: كل الصفوف تأتي من مصدر
--      موثوق (service_role) وتبقى `active = false` حتى يعتمدها المشغّل.
--   2) طلب شراء مستقل لكل عملية، بمرجع مزوّد وحالة
--      pending / paid / failed / cancelled / refunded.
--   3) أحداث الدفع (Webhook) بمفتاح فريد لكل حدث ومفتاح تحقق، ومنع التكرار.
--   4) الاسترداد، واستحقاقات الخدمات (بما فيها طلب التوثيق) في جدول منفصل
--      تماماً عن profiles.is_verified.
--
-- ما لا يلمسه: public.gifts وpublic.gift_transactions وpublic.user_wallets
-- (يُقرأ ويُحدَّث رصيد العملات فيها فقط عند تأكيد دفع خادمي)، ومخطط
-- sandbox بالكامل (Sandbox منفصل عن المحفظة الحقيقية)، ولا أي جدول أو دالة
-- قائمة أخرى.
--
-- الأمان: لا يُضاف رصيد عملات ولا استحقاق خدمة إلا من دالة تأكيد الدفع
-- التي تُستدعى من الخادم الموثوق (service_role) بعد التحقق من الإشعار،
-- وبعد مطابقة المرجع والمبلغ والمستخدم والطلب. العميل لا يكتب في أي جدول
-- هنا، ولا يحدد مبلغاً ولا عدد عملات: المبلغ والعملات منسوخان من الكتالوج.
-- =====================================================================
begin;

-- =====================================================================
-- 1) كتالوج المشتريات (باقات العملات + الخدمات الرقمية)
-- =====================================================================
create table if not exists public.aani_qi_catalog_items (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (length(btrim(code)) > 0),
  kind text not null check (kind in ('coin_pack', 'service')),
  title_ar text not null check (length(btrim(title_ar)) > 0),
  description_ar text,
  coin_amount integer check (coin_amount is null or coin_amount > 0),
  price_iqd integer check (price_iqd is null or price_iqd > 0),
  service_code text check (service_code is null or length(btrim(service_code)) > 0),
  sort_order integer not null default 0,
  active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint aani_qi_catalog_item_shape check (
    (
      kind = 'coin_pack'
      and coin_amount is not null
      and coin_amount > 0
      and price_iqd is not null
      and price_iqd > 0
      and service_code is null
    )
    or (
      kind = 'service'
      and service_code is not null
      and length(btrim(service_code)) > 0
      and coin_amount is null
      and price_iqd is not null
      and price_iqd > 0
    )
  )
);

alter table public.aani_qi_catalog_items enable row level security;

-- يقرأ المستخدم الصفوف المعتمدة فقط؛ الإيقاف الافتراضي يخفي كل صف غير معتمد.
drop policy if exists aani_qi_catalog_items_select_active on public.aani_qi_catalog_items;
create policy aani_qi_catalog_items_select_active on public.aani_qi_catalog_items
  for select to authenticated
  using (active = true and price_iqd is not null and price_iqd > 0);

-- لا سياسة إدراج/تحديث/حذف: الصفوف تُدار من الخادم الموثوق فقط.
revoke all on public.aani_qi_catalog_items from public, anon, authenticated;
grant select on public.aani_qi_catalog_items to authenticated;

-- =====================================================================
-- 2) طلبات الشراء: طلب مستقل لكل عملية
-- =====================================================================
create table if not exists public.aani_qi_purchase_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('coin_pack', 'service')),
  item_code text not null check (length(btrim(item_code)) > 0),
  title_ar text not null check (length(btrim(title_ar)) > 0),
  coin_amount integer check (coin_amount is null or coin_amount > 0),
  price_iqd integer not null check (price_iqd > 0),
  currency text not null default 'IQD' check (currency = 'IQD'),
  service_code text check (service_code is null or length(btrim(service_code)) > 0),
  payment_method text not null default 'qi_mastercard_rafidain'
    check (payment_method = 'qi_mastercard_rafidain'),
  provider text not null default 'qi' check (provider = 'qi'),
  status text not null default 'pending'
    check (status in ('pending', 'paid', 'failed', 'cancelled', 'refunded')),
  provider_order_ref text,
  idempotency_key uuid not null,
  failure_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  paid_at timestamptz,
  constraint aani_qi_purchase_orders_idempotency_key unique (user_id, idempotency_key),
  constraint aani_qi_purchase_orders_kind_shape check (
    (kind = 'coin_pack' and coin_amount is not null and service_code is null)
    or (kind = 'service' and service_code is not null and coin_amount is null)
  )
);

create unique index if not exists aani_qi_purchase_orders_provider_ref_uidx
  on public.aani_qi_purchase_orders (provider_order_ref)
  where provider_order_ref is not null;

create index if not exists aani_qi_purchase_orders_user_idx
  on public.aani_qi_purchase_orders (user_id, created_at desc);

alter table public.aani_qi_purchase_orders enable row level security;

-- المستخدم يقرأ طلباته فقط، ولا يكتب فيها مباشرة (كل الكتابة عبر الدوال).
drop policy if exists aani_qi_purchase_orders_select_own on public.aani_qi_purchase_orders;
create policy aani_qi_purchase_orders_select_own on public.aani_qi_purchase_orders
  for select to authenticated
  using (auth.uid() = user_id);

revoke all on public.aani_qi_purchase_orders from public, anon, authenticated;
grant select on public.aani_qi_purchase_orders to authenticated;

-- =====================================================================
-- 3) أحداث الدفع: مفتاح فريد لكل إشعار، بلا معالجة مزدوجة
-- =====================================================================
create table if not exists public.aani_qi_payment_events (
  id uuid primary key default gen_random_uuid(),
  provider_event_id text not null unique
    check (length(btrim(provider_event_id)) > 0),
  order_id uuid references public.aani_qi_purchase_orders (id) on delete cascade,
  event_type text not null
    check (event_type in ('payment.succeeded', 'payment.failed', 'payment.refunded')),
  signature_verified boolean not null default false,
  transaction_verified boolean not null default false,
  result text not null
    check (result in ('credited', 'failed', 'refunded', 'duplicate')),
  received_at timestamptz not null default now()
);

create index if not exists aani_qi_payment_events_order_idx
  on public.aani_qi_payment_events (order_id, received_at desc);

alter table public.aani_qi_payment_events enable row level security;

-- لا سياسات ولا صلاحيات للعملاء: الأحداث تُكتب وتُقرأ من الخادم الموثوق فقط.
revoke all on public.aani_qi_payment_events from public, anon, authenticated;

-- =====================================================================
-- 4) الاسترداد: صف واحد لكل طلب، مع عكس العملات في حدود الرصيد
-- =====================================================================
create table if not exists public.aani_qi_refunds (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.aani_qi_purchase_orders (id) on delete cascade,
  provider_refund_ref text not null check (length(btrim(provider_refund_ref)) > 0),
  amount_iqd integer not null check (amount_iqd > 0),
  coins_reversed integer not null default 0 check (coins_reversed >= 0),
  coins_shortfall integer not null default 0 check (coins_shortfall >= 0),
  created_at timestamptz not null default now()
);

alter table public.aani_qi_refunds enable row level security;

-- المستخدم يقرأ استرداد طلباته فقط (عبر ربط الطلب)، بلا كتابة.
drop policy if exists aani_qi_refunds_select_own on public.aani_qi_refunds;
create policy aani_qi_refunds_select_own on public.aani_qi_refunds
  for select to authenticated
  using (
    exists (
      select 1
      from public.aani_qi_purchase_orders as purchase_order
      where purchase_order.id = aani_qi_refunds.order_id
        and purchase_order.user_id = (select auth.uid())
    )
  );

revoke all on public.aani_qi_refunds from public, anon, authenticated;
grant select on public.aani_qi_refunds to authenticated;

-- =====================================================================
-- 5) استحقاق الخدمات (طلب التوثيق والإضافات) — منفصل عن is_verified
-- =====================================================================
create table if not exists public.aani_service_entitlements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  service_code text not null check (length(btrim(service_code)) > 0),
  order_id uuid not null unique references public.aani_qi_purchase_orders (id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'revoked')),
  granted_at timestamptz not null default now(),
  revoked_at timestamptz
);

create index if not exists aani_service_entitlements_user_idx
  on public.aani_service_entitlements (user_id, granted_at desc);

alter table public.aani_service_entitlements enable row level security;

drop policy if exists aani_service_entitlements_select_own on public.aani_service_entitlements;
create policy aani_service_entitlements_select_own on public.aani_service_entitlements
  for select to authenticated
  using (auth.uid() = user_id);

revoke all on public.aani_service_entitlements from public, anon, authenticated;
grant select on public.aani_service_entitlements to authenticated;

-- ملاحظة صريحة: استحقاق `verification_request` يعني «دُفع طلب التوثيق»،
-- ولا يعني منح شارة التوثيق. الشارة تبقى في profiles.is_verified، ولا يكتبها
-- هذا الترحيل ولا أي دالة هنا؛ الموافقة تبقى في آلية التوثيق الإدارية القائمة.

-- =====================================================================
-- 6) إنشاء طلب شراء — يستدعيه المستخدم من التطبيق
-- =====================================================================
create or replace function public.aani_qi_create_purchase_order(
  p_kind text,
  p_item_code text,
  p_idempotency_key uuid
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_item public.aani_qi_catalog_items%rowtype;
  v_existing public.aani_qi_purchase_orders%rowtype;
  v_order public.aani_qi_purchase_orders%rowtype;
begin
  if v_user_id is null then
    raise exception 'AANI_QI_AUTH_REQUIRED' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('coin_pack', 'service') then
    raise exception 'AANI_QI_KIND_INVALID' using errcode = '22023';
  end if;
  if p_item_code is null or length(btrim(p_item_code)) = 0 then
    raise exception 'AANI_QI_ITEM_REQUIRED' using errcode = '22023';
  end if;
  if p_idempotency_key is null then
    raise exception 'AANI_QI_IDEMPOTENCY_REQUIRED' using errcode = '22023';
  end if;

  -- قفل لكل (مستخدم، مفتاح) فلا يُنشأ طلبان لنفس العملية المتزامنة.
  perform pg_advisory_xact_lock(hashtext(v_user_id::text || ':qi:' || p_idempotency_key::text));

  select * into v_existing
  from public.aani_qi_purchase_orders
  where user_id = v_user_id and idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object(
      'ok', true,
      'duplicate', true,
      'order_id', v_existing.id,
      'status', v_existing.status,
      'price_iqd', v_existing.price_iqd,
      'coin_amount', v_existing.coin_amount,
      'kind', v_existing.kind
    );
  end if;

  -- المبلغ وعدد العملات منسوخان من الكتالوج المعتمد فقط، ولا يأتيان من العميل.
  select * into v_item
  from public.aani_qi_catalog_items
  where code = p_item_code
    and kind = p_kind
    and active = true
    and price_iqd is not null
    and price_iqd > 0
    and (kind = 'service' or coin_amount > 0);
  if not found then
    raise exception 'AANI_QI_ITEM_UNAVAILABLE' using errcode = '42704';
  end if;

  insert into public.aani_qi_purchase_orders (
    user_id, kind, item_code, title_ar, coin_amount, price_iqd, service_code,
    idempotency_key
  ) values (
    v_user_id, v_item.kind, v_item.code, v_item.title_ar, v_item.coin_amount,
    v_item.price_iqd, v_item.service_code, p_idempotency_key
  )
  returning * into v_order;

  return jsonb_build_object(
    'ok', true,
    'duplicate', false,
    'order_id', v_order.id,
    'status', v_order.status,
    'price_iqd', v_order.price_iqd,
    'coin_amount', v_order.coin_amount,
    'kind', v_order.kind,
    'payment_method', v_order.payment_method
  );
end;
$$;
revoke all on function public.aani_qi_create_purchase_order(text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.aani_qi_create_purchase_order(text, text, uuid)
  to authenticated;

-- =====================================================================
-- 7) إلغاء طلب لم يُدفع بعد — يستدعيه صاحبه فقط
-- =====================================================================
create or replace function public.aani_qi_cancel_purchase_order(p_order_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_order public.aani_qi_purchase_orders%rowtype;
begin
  if v_user_id is null then
    raise exception 'AANI_QI_AUTH_REQUIRED' using errcode = '42501';
  end if;

  select * into v_order
  from public.aani_qi_purchase_orders
  where id = p_order_id
  for update;
  if not found then
    raise exception 'AANI_QI_ORDER_NOT_FOUND' using errcode = '42704';
  end if;
  if v_order.user_id <> v_user_id then
    raise exception 'AANI_QI_ORDER_FORBIDDEN' using errcode = '42501';
  end if;
  if v_order.status = 'cancelled' then
    return jsonb_build_object('ok', true, 'duplicate', true, 'status', v_order.status);
  end if;
  if v_order.status <> 'pending' then
    raise exception 'AANI_QI_ORDER_NOT_CANCELLABLE' using errcode = '22023';
  end if;

  update public.aani_qi_purchase_orders
  set status = 'cancelled', updated_at = now()
  where id = p_order_id
  returning * into v_order;

  return jsonb_build_object('ok', true, 'duplicate', false, 'status', v_order.status);
end;
$$;
revoke all on function public.aani_qi_cancel_purchase_order(uuid)
  from public, anon, authenticated;
grant execute on function public.aani_qi_cancel_purchase_order(uuid)
  to authenticated;

-- =====================================================================
-- 8) تأكيد الدفع — خادمي فقط، بعد التحقق من الإشعار
--
-- مبدأ fail-closed: الطلب يبقى pending، ولا تُضاف عملات ولا استحقاق، إلى أن
-- يُستدعى هذا التأكيد من الخادم الموثوق بعد تحقق الإشعار. لا نداء من العميل.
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
    -- العملات تُضاف إلى المحفظة الحقيقية مرة واحدة فقط، بلا تعديل مباشر من العميل.
    insert into public.user_wallets (user_id, balance, updated_at)
    values (v_order.user_id, 0, now())
    on conflict (user_id) do nothing;

    update public.user_wallets
    set balance = balance + v_order.coin_amount,
        updated_at = now()
    where user_id = v_order.user_id
    returning balance into v_balance;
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
-- 9) فشل الدفع — خادمي فقط
-- =====================================================================
create or replace function public.aani_qi_mark_payment_failed(
  p_order_id uuid,
  p_provider_event_id text,
  p_reason text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_order public.aani_qi_purchase_orders%rowtype;
begin
  if p_order_id is null then
    raise exception 'AANI_QI_ORDER_REQUIRED' using errcode = '22023';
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

  if v_order.status = 'paid' then
    -- لا يُخفَّض طلب مدفوع إلى فشل، ولا تُسحب عملات أُضيفت.
    raise exception 'AANI_QI_ORDER_ALREADY_PAID' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.aani_qi_payment_events
    where provider_event_id = p_provider_event_id
  ) then
    return jsonb_build_object('ok', true, 'duplicate', true, 'status', v_order.status);
  end if;

  if v_order.status = 'failed' then
    insert into public.aani_qi_payment_events (
      provider_event_id, order_id, event_type, signature_verified,
      transaction_verified, result
    ) values (
      p_provider_event_id, v_order.id, 'payment.failed', true, true, 'duplicate'
    );
    return jsonb_build_object('ok', true, 'duplicate', true, 'status', v_order.status);
  end if;
  if v_order.status <> 'pending' then
    raise exception 'AANI_QI_ORDER_NOT_PENDING' using errcode = '22023';
  end if;

  update public.aani_qi_purchase_orders
  set status = 'failed',
      failure_reason = nullif(btrim(coalesce(p_reason, '')), ''),
      updated_at = now()
  where id = v_order.id
  returning * into v_order;

  insert into public.aani_qi_payment_events (
    provider_event_id, order_id, event_type, signature_verified,
    transaction_verified, result
  ) values (
    p_provider_event_id, v_order.id, 'payment.failed', true, true, 'failed'
  );

  return jsonb_build_object('ok', true, 'duplicate', false, 'status', v_order.status);
end;
$$;
revoke all on function public.aani_qi_mark_payment_failed(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.aani_qi_mark_payment_failed(uuid, text, text)
  to service_role;

-- =====================================================================
-- 10) الاسترداد الكامل — خادمي فقط، بعكس العملات في حدود الرصيد
--
-- استرداد كامل فقط: المبلغ يجب أن يساوي قيمة الطلب تماماً. لا استرداد جزئي
-- يعكس كل العملات أو يلغي الاستحقاق كاملاً، إلى أن تُنفَّذ سياسة تناسبية
-- واضحة ومختبرة (غير موجودة هنا).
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
  v_balance integer;
  v_reverse integer := 0;
  v_shortfall integer := 0;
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
      'coins_reversed', 0, 'coins_shortfall', 0
    );
  end if;
  if v_order.status <> 'paid' then
    raise exception 'AANI_QI_ORDER_NOT_REFUNDABLE' using errcode = '22023';
  end if;
  -- استرداد كامل فقط: لا استرداد جزئي. المبلغ يساوي قيمة الطلب تماماً،
  -- فلا تُعكس كل العملات مقابل جزء من المبلغ، ولا يُلغى الاستحقاق كاملاً
  -- مقابل استرداد جزئي. لا سياسة تناسبية منفذة أو مختبرة هنا.
  if p_refund_amount_iqd is null or p_refund_amount_iqd <> v_order.price_iqd then
    raise exception 'AANI_QI_REFUND_NOT_FULL' using errcode = '22023';
  end if;

  update public.aani_qi_purchase_orders
  set status = 'refunded', updated_at = now()
  where id = v_order.id
  returning * into v_order;

  if v_order.kind = 'coin_pack' then
    select balance into v_balance
    from public.user_wallets
    where user_id = v_order.user_id
    for update;

    if v_balance is null then
      v_reverse := 0;
    else
      v_reverse := least(v_balance, v_order.coin_amount);
      if v_reverse > 0 then
        update public.user_wallets
        set balance = balance - v_reverse, updated_at = now()
        where user_id = v_order.user_id;
      end if;
    end if;
    v_shortfall := v_order.coin_amount - v_reverse;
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
    'coins_reversed', v_reverse, 'coins_shortfall', v_shortfall
  );
end;
$$;
revoke all on function public.aani_qi_refund_payment(uuid, text, text, integer)
  from public, anon, authenticated;
grant execute on function public.aani_qi_refund_payment(uuid, text, text, integer)
  to service_role;

commit;
