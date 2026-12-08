-- =====================================================================
-- مكافأة إعلان المكافأة (Rewarded Ad) — تحقق خادمي موثوق ومنح 5 عملات.
--
-- المسار:
--   التطبيق → Edge (ad-reward-session) → جلسة إعلان موقّعة (custom_data)
--   → إعلان مكافأة أصلي (AdMob) → إشعار SSV من Google إلى
--   Edge (ad-reward-ssv) → تحقق التوقيع والمصدر والهوية والوحدة والقيمة
--   والزمن → aani_ad_reward_grant (service_role وحده) → منح ذري واحد.
--
-- ما ينشئه (كل الأوامر idempotent، وإعادة التطبيق لا تغيّر شيئاً):
--   1) aani_ad_reward_sessions: جلسة إعلان واحدة مفتوحة لكل مستخدم، بمعرّف
--      وحدة إعلان وقيمة مكافأة وعنصر مكافأة وانتهاء (10 دقائق).
--   2) aani_ad_reward_claims: مطالبة واحدة لكل جلسة ولكل معرّف معاملة من
--      المزود (مفتاحا uniqueness)، فلا منح مزدوج ولا إعادة استخدام.
--   3) aani_ad_reward_create_session(uuid...) — للمستخدم نفسه فقط.
--   4) aani_ad_reward_grant(...) — service_role وحده: يمنح 5 إلى
--      free_balance حصراً، ويحدّث balance في العبارة نفسها، ويسجّل الحركة في
--      aani_wallet_ledger، ويسجّل المطالبة، كل ذلك في معاملة واحدة.
--   5) توسيع قيدَي movement_type وoperation_reference في السجل لقيمة
--      ad_reward، وبلا تغيير أي قيمة قائمة.
--
-- ما لا يلمسه: ترتيب الخصم (free → legacy → paid)، ولا legacy/paid، ولا
-- gifts/gift_transactions، ولا Sandbox، ولا نظام الإيقاف والاستئناف، ولا أي
-- دالة أو جدول آخر. لا يبذر بيانات ولا يتصل بأي خدمة.
-- =====================================================================
begin;

-- =====================================================================
-- 1) توسيع قيدَي السجل: حركة مكافأة إعلان من free_balance
-- =====================================================================
alter table public.aani_wallet_ledger
  drop constraint if exists aani_wallet_ledger_movement_type_check;
alter table public.aani_wallet_ledger
  add constraint aani_wallet_ledger_movement_type_check
  check (
    movement_type in (
      'gift_deduction', 'qi_credit', 'qi_reversal', 'admin_review', 'ad_reward'
    )
  );

alter table public.aani_wallet_ledger
  drop constraint if exists aani_wallet_ledger_operation_reference_check;
alter table public.aani_wallet_ledger
  add constraint aani_wallet_ledger_operation_reference_check
  check (
    operation_reference is null
    or operation_reference in ('gift', 'qi_payment', 'qi_refund', 'ad_reward')
  );

-- =====================================================================
-- 2) جلسات الإعلان
-- =====================================================================
create table if not exists public.aani_ad_reward_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  ad_unit_id text not null check (length(btrim(ad_unit_id)) > 0),
  reward_amount integer not null check (reward_amount > 0 and reward_amount <= 100),
  reward_item text not null check (length(btrim(reward_item)) > 0),
  status text not null default 'open' check (status in ('open', 'claimed', 'expired')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  claimed_at timestamptz
);

-- جلسة مفتوحة واحدة لكل مستخدم: إعادة المحاولة تعيد الجلسة نفسها.
create unique index if not exists aani_ad_reward_sessions_open_uidx
  on public.aani_ad_reward_sessions (user_id)
  where status = 'open';

-- المنصة التي طُلبت لها الجلسة (android أو ios). تبقى قابلة للفراغ فقط
-- للجلسات القديمة قبل هذا العمود؛ وأي جلسة جديدة تُثبت منصتها، والجلسة
-- القديمة أو غير المتوافقة تُغلق عند أول طلب جديد.
alter table public.aani_ad_reward_sessions
  add column if not exists platform text;
alter table public.aani_ad_reward_sessions
  drop constraint if exists aani_ad_reward_sessions_platform_check;
alter table public.aani_ad_reward_sessions
  add constraint aani_ad_reward_sessions_platform_check
  check (platform is null or platform in ('android', 'ios'));

create index if not exists aani_ad_reward_sessions_user_idx
  on public.aani_ad_reward_sessions (user_id, created_at desc);

alter table public.aani_ad_reward_sessions enable row level security;

drop policy if exists aani_ad_reward_sessions_select_own on public.aani_ad_reward_sessions;
create policy aani_ad_reward_sessions_select_own on public.aani_ad_reward_sessions
  for select to authenticated
  using (auth.uid() = user_id);

revoke all on public.aani_ad_reward_sessions from public, anon, authenticated;
grant select on public.aani_ad_reward_sessions to authenticated;

-- =====================================================================
-- 3) مطالبــات المكافأة: مفتاحا uniqueness يمنعان التكرار والتزوير
-- =====================================================================
create table if not exists public.aani_ad_reward_claims (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null unique
    references public.aani_ad_reward_sessions (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  -- معرّف المعاملة الموثق من المزود: مفتاح idempotency، لا يتكرر ولا يُعاد
  -- استخدامه لحساب آخر.
  provider_transaction_id text not null unique
    check (length(btrim(provider_transaction_id)) > 0),
  ad_unit_id text not null check (length(btrim(ad_unit_id)) > 0),
  reward_amount integer not null check (reward_amount > 0),
  reward_item text not null check (length(btrim(reward_item)) > 0),
  status text not null default 'granted' check (status in ('granted')),
  ledger_id uuid,
  granted_at timestamptz not null default now()
);

create index if not exists aani_ad_reward_claims_user_idx
  on public.aani_ad_reward_claims (user_id, granted_at desc);

alter table public.aani_ad_reward_claims enable row level security;

drop policy if exists aani_ad_reward_claims_select_own on public.aani_ad_reward_claims;
create policy aani_ad_reward_claims_select_own on public.aani_ad_reward_claims
  for select to authenticated
  using (auth.uid() = user_id);

revoke all on public.aani_ad_reward_claims from public, anon, authenticated;
grant select on public.aani_ad_reward_claims to authenticated;

-- =====================================================================
-- 4) إنشاء جلسة إعلان — المستخدم نفسه فقط (auth.uid)
-- =====================================================================
-- التوقيع القديم (بلا منصة) يُسقط حتى لا يبقى مسار يسمح بجلسة بلا منصة.
drop function if exists public.aani_ad_reward_create_session(text, integer, text);

create or replace function public.aani_ad_reward_create_session(
  p_platform text,
  p_ad_unit_id text,
  p_reward_amount integer,
  p_reward_item text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_platform text := lower(btrim(coalesce(p_platform, '')));
  v_ad_unit_id text := btrim(coalesce(p_ad_unit_id, ''));
  v_reward_item text := btrim(coalesce(p_reward_item, ''));
  v_session public.aani_ad_reward_sessions%rowtype;
begin
  if v_user_id is null then
    raise exception 'AANI_AD_REWARD_AUTH_REQUIRED' using errcode = '42501';
  end if;
  if v_platform not in ('android', 'ios') then
    raise exception 'AANI_AD_REWARD_PLATFORM_INVALID' using errcode = '22023';
  end if;
  if length(v_ad_unit_id) = 0 then
    raise exception 'AANI_AD_REWARD_AD_UNIT_REQUIRED' using errcode = '22023';
  end if;
  if p_reward_amount is null or p_reward_amount <= 0 or p_reward_amount > 100 then
    raise exception 'AANI_AD_REWARD_AMOUNT_INVALID' using errcode = '22023';
  end if;
  if length(v_reward_item) = 0 then
    raise exception 'AANI_AD_REWARD_ITEM_REQUIRED' using errcode = '22023';
  end if;

  -- الإيقاف يُفحص خادمياً لحظة الطلب (لا حالة مخزنة في العميل).
  if public.aani_admin_is_suspended(v_user_id) then
    raise exception 'AANI_AD_REWARD_SUSPENDED' using errcode = '42501';
  end if;

  -- تُغلق الجلسات المنتهية، والقديمة بلا منصة، وكل جلسة لا تطابق إعدادات
  -- الخادم الحالية (منصة/وحدة/قيمة/عنصر): فلا تُعاد جلسة غير متوافقة.
  update public.aani_ad_reward_sessions
  set status = 'expired'
  where user_id = v_user_id and status = 'open'
    and (
      expires_at <= now()
      or platform is distinct from v_platform
      or ad_unit_id <> v_ad_unit_id
      or reward_amount <> p_reward_amount
      or reward_item <> v_reward_item
    );

  select * into v_session
  from public.aani_ad_reward_sessions
  where user_id = v_user_id and status = 'open' and expires_at > now()
  order by created_at desc
  limit 1;

  if found then
    -- إعادة المحاولة تعيد الجلسة نفسها بعد التأكد أنها مطابقة لإعدادات
    -- الخادم: لا جلسات مفتوحة مكررة ولا جلسة من منصة أخرى.
    return jsonb_build_object(
      'ok', true,
      'duplicate', true,
      'session_id', v_session.id,
      'platform', v_session.platform,
      'ad_unit_id', v_session.ad_unit_id,
      'reward_amount', v_session.reward_amount,
      'reward_item', v_session.reward_item,
      'expires_at', v_session.expires_at
    );
  end if;

  insert into public.aani_ad_reward_sessions (
    user_id, platform, ad_unit_id, reward_amount, reward_item, expires_at
  ) values (
    v_user_id, v_platform, v_ad_unit_id, p_reward_amount, v_reward_item,
    now() + interval '10 minutes'
  )
  returning * into v_session;

  return jsonb_build_object(
    'ok', true,
    'duplicate', false,
    'session_id', v_session.id,
    'platform', v_session.platform,
    'ad_unit_id', v_session.ad_unit_id,
    'reward_amount', v_session.reward_amount,
    'reward_item', v_session.reward_item,
    'expires_at', v_session.expires_at
  );
end;
$$;
revoke all on function public.aani_ad_reward_create_session(text, text, integer, text)
  from public, anon, authenticated;
grant execute on function public.aani_ad_reward_create_session(text, text, integer, text)
  to authenticated;

-- =====================================================================
-- 5) المنح — service_role وحده، بعد تحقق SSV، وعملية ذرية واحدة
--
-- يمنح 5 عملات إلى free_balance حصراً، ويحدّث balance في العبارة نفسها،
-- ويسجّل حركة ad_reward في aani_wallet_ledger ويسجّل المطالبة، كلها في
-- معاملة واحدة: أي فشل (مثلاً تسجيل السجل) يُرجع كل شيء بلا تعديل رصيد.
-- =====================================================================
create or replace function public.aani_ad_reward_grant(
  p_session_id uuid,
  p_provider_transaction_id text,
  p_ad_unit_id text,
  p_reward_amount integer,
  p_reward_item text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_session public.aani_ad_reward_sessions%rowtype;
  v_claim public.aani_ad_reward_claims%rowtype;
  v_wallet public.user_wallets%rowtype;
  v_ledger public.aani_wallet_ledger%rowtype;
  v_transaction_id text;
begin
  if p_session_id is null then
    raise exception 'AANI_AD_REWARD_SESSION_REQUIRED' using errcode = '22023';
  end if;
  if p_provider_transaction_id is null
     or length(btrim(p_provider_transaction_id)) = 0 then
    raise exception 'AANI_AD_REWARD_TRANSACTION_REQUIRED' using errcode = '22023';
  end if;
  if p_ad_unit_id is null or length(btrim(p_ad_unit_id)) = 0 then
    raise exception 'AANI_AD_REWARD_AD_UNIT_REQUIRED' using errcode = '22023';
  end if;
  if p_reward_amount is null or p_reward_amount <= 0 then
    raise exception 'AANI_AD_REWARD_AMOUNT_INVALID' using errcode = '22023';
  end if;
  if p_reward_item is null or length(btrim(p_reward_item)) = 0 then
    raise exception 'AANI_AD_REWARD_ITEM_REQUIRED' using errcode = '22023';
  end if;

  v_transaction_id := btrim(p_provider_transaction_id);

  -- المعاملة نفسها لا تُمنح مرتين (حتى مع إشعار متزامن أو إعادة محاولة).
  select * into v_claim from public.aani_ad_reward_claims
  where provider_transaction_id = v_transaction_id;
  if found then
    return jsonb_build_object(
      'ok', true,
      'duplicate', true,
      'status', 'granted',
      'session_id', v_claim.session_id,
      'reward_amount', v_claim.reward_amount,
      'ledger_id', v_claim.ledger_id
    );
  end if;

  select * into v_session
  from public.aani_ad_reward_sessions
  where id = p_session_id
  for update;
  if not found then
    raise exception 'AANI_AD_REWARD_SESSION_NOT_FOUND' using errcode = '42704';
  end if;
  if v_session.status = 'claimed' then
    raise exception 'AANI_AD_REWARD_SESSION_CLAIMED' using errcode = '22023';
  end if;
  if v_session.status <> 'open' or v_session.expires_at <= now() then
    raise exception 'AANI_AD_REWARD_SESSION_EXPIRED' using errcode = '22023';
  end if;

  -- الوحدة والقيمة والعنصر من جلسة الخادم، لا من جسم يرسله العميل.
  if v_session.ad_unit_id <> btrim(p_ad_unit_id) then
    raise exception 'AANI_AD_REWARD_AD_UNIT_MISMATCH' using errcode = '22023';
  end if;
  if v_session.reward_amount <> p_reward_amount then
    raise exception 'AANI_AD_REWARD_AMOUNT_MISMATCH' using errcode = '22023';
  end if;
  if v_session.reward_item <> btrim(p_reward_item) then
    raise exception 'AANI_AD_REWARD_ITEM_MISMATCH' using errcode = '22023';
  end if;

  -- الإيقاف يُفحص خادمياً لحظة المنح، لا من حالة مخزنة في العميل.
  if public.aani_admin_is_suspended(v_session.user_id) then
    raise exception 'AANI_AD_REWARD_SUSPENDED' using errcode = '42501';
  end if;

  insert into public.user_wallets (
    user_id, free_balance, legacy_balance, paid_balance, balance, updated_at
  ) values (
    v_session.user_id, 0, 0, 0, 0, now()
  )
  on conflict (user_id) do nothing;

  select * into v_wallet
  from public.user_wallets
  where user_id = v_session.user_id
  for update;

  if v_wallet.balance <> v_wallet.free_balance + v_wallet.legacy_balance
     + v_wallet.paid_balance then
    raise exception 'AANI_AD_REWARD_WALLET_MISMATCH' using errcode = '22023';
  end if;

  -- المنح إلى free_balance حصراً؛ legacy/paid بلا تغيير، وbalance في العبارة
  -- نفسها فيبقى balance = free + legacy + paid.
  update public.user_wallets
  set free_balance = free_balance + v_session.reward_amount,
      balance = balance + v_session.reward_amount,
      updated_at = now()
  where user_id = v_session.user_id
  returning * into v_wallet;

  insert into public.aani_wallet_ledger (
    user_id, movement_type, source, amount, balance_after,
    free_after, legacy_after, paid_after, reference,
    operation_reference, idempotency_key, details
  ) values (
    v_session.user_id, 'ad_reward', 'free_balance', v_session.reward_amount,
    v_wallet.balance, v_wallet.free_balance, v_wallet.legacy_balance,
    v_wallet.paid_balance, v_session.id, 'ad_reward',
    'ad_reward:' || v_session.id::text,
    jsonb_build_object(
      'provider_transaction_id', v_transaction_id,
      'ad_unit_id', v_session.ad_unit_id,
      'reward_amount', v_session.reward_amount,
      'reward_item', v_session.reward_item
    )
  )
  returning * into v_ledger;

  insert into public.aani_ad_reward_claims (
    session_id, user_id, provider_transaction_id, ad_unit_id,
    reward_amount, reward_item, status, ledger_id
  ) values (
    v_session.id, v_session.user_id, v_transaction_id, v_session.ad_unit_id,
    v_session.reward_amount, v_session.reward_item, 'granted', v_ledger.id
  )
  returning * into v_claim;

  update public.aani_ad_reward_sessions
  set status = 'claimed', claimed_at = now()
  where id = v_session.id;

  return jsonb_build_object(
    'ok', true,
    'duplicate', false,
    'status', 'granted',
    'session_id', v_session.id,
    'reward_amount', v_claim.reward_amount,
    'ledger_id', v_ledger.id,
    'balance', v_wallet.balance,
    'free_balance', v_wallet.free_balance,
    'legacy_balance', v_wallet.legacy_balance,
    'paid_balance', v_wallet.paid_balance
  );
end;
$$;
revoke all on function public.aani_ad_reward_grant(uuid, text, text, integer, text)
  from public, anon, authenticated;
grant execute on function public.aani_ad_reward_grant(uuid, text, text, integer, text)
  to service_role;

commit;
