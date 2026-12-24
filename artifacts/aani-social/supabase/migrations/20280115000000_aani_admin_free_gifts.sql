-- =====================================================================
-- هدايا مجانية للإدارة والصلاحيات + admin.gifts.grant (ترحيل مستقل).
-- =====================================================================
begin;

-- 1) صلاحيات اختيارية: بلاغات المشاكل + منح الهدايا.
create or replace function public._aani_admin_opt_in_permissions()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    'admin.problem_reports.read',
    'admin.gifts.grant'
  ]::text[]
$$;
revoke all on function public._aani_admin_opt_in_permissions()
  from public, anon, authenticated;

-- 2) أهلية إرسال الهدايا مجاناً.
create or replace function public.aani_can_send_gifts_free()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    auth.uid() is not null
    and exists (
      select 1
      from unnest(
        public._aani_admin_effective_permissions(
          auth.uid(),
          coalesce(public._aani_admin_capability(), 'none')
        )
      ) as permission_item(permission)
      where permission_item.permission like 'admin.%'
    );
$$;
revoke all on function public.aani_can_send_gifts_free()
  from public, anon;
grant execute on function public.aani_can_send_gifts_free()
  to authenticated;

-- 3) استبدال aani_send_gift: إضافة مسار مجاني.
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
  v_free_gift boolean := false;
begin
  if auth.uid() is null then raise exception 'auth required' using errcode='42501'; end if;
  if auth.uid() <> p_sender_id then raise exception 'forbidden' using errcode='42501'; end if;
  if p_sender_id = p_recipient_id then raise exception 'self' using errcode='22023'; end if;
  if p_idempotency_key is null or length(trim(p_idempotency_key)) = 0 then
    raise exception 'idempotency key required' using errcode='22023';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_sender_id::text || ':' || p_idempotency_key));

  select * into v_existing from public.gift_transactions
  where sender_id = p_sender_id and idempotency_key = p_idempotency_key
  limit 1;
  if found then
    return jsonb_build_object('ok',true,'duplicate',true,'transaction_id',v_existing.id,'price_paid',v_existing.price_paid,'popularity_points',v_existing.popularity_points);
  end if;

  if to_regprocedure('public.aani_is_user_blocked(uuid,uuid)') is not null
     and public.aani_is_user_blocked(p_sender_id, p_recipient_id) then
    raise exception 'blocked' using errcode='42501';
  end if;

  select price, popularity_points into v_price, v_points from public.gifts where id=p_gift_id and is_active=true;
  if not found then raise exception 'gift unavailable' using errcode='42704'; end if;

  v_free_gift := public.aani_can_send_gifts_free();

  if v_free_gift then
    insert into public.gift_transactions (gift_id,sender_id,recipient_id,price_paid,popularity_points,created_at,idempotency_key)
    values (p_gift_id,p_sender_id,p_recipient_id,0,v_points,now(),p_idempotency_key)
    returning * into v_tx;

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
      'balance',null,
      'price_paid',0,
      'popularity_points',v_points,
      'total_deducted',0
    );
  end if;

  -- paid path (unchanged)
  insert into public.user_wallets (user_id, free_balance, legacy_balance, paid_balance, balance, updated_at)
  values (p_sender_id, 0, 0, 0, 0, now())
  on conflict (user_id) do nothing;
  select * into v_wallet from public.user_wallets where user_id=p_sender_id for update;

  if v_wallet.balance <> v_wallet.free_balance + v_wallet.legacy_balance + v_wallet.paid_balance then
    raise exception 'wallet balance mismatch' using errcode='22023';
  end if;
  if v_wallet.balance < v_price then
    raise exception 'insufficient balance' using errcode='42001';
  end if;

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
revoke all on function public.aani_send_gift(uuid,uuid,uuid,text)
  from public, anon;
grant execute on function public.aani_send_gift(uuid,uuid,uuid,text)
  to authenticated;

commit;
