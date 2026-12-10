-- =====================================================================
-- احتساب الظهور الفعلي فقط: حجز ← عرض ← تثبيت (أو تحرير).
--
-- المشكلة قبله: `aani_ads_record_impression` يُدرج الظهور قبل عرض الإعلان،
-- فتستهلك الحصة اليومية عند غياب المخزون أو الحجب أو فشل التحميل أو المهلة،
-- بلا ظهور فعلي، ولا معرّف صف يسمح بالتراجع.
--
-- ما ينشئه (idempotent، ولا يمسّ أي جدول أو دالة أخرى):
--   1) عمود `status` ('reserved' | 'shown') مع أعمدة `reserved_at` و
--      `expires_at` و`confirmed_at`، وافتراض `shown` للصفوف القديمة.
--   2) `aani_ads_reserve_impression(placement, provider)`: حجز ذرّي بمهلة
--      دقيقتين يحترم المفتاح العام وإعداد الموضع والسقف اليومي، ويعيد
--      `impression_id`، ويحذف الحجوزات المنتهية قبل العدّ.
--   3) `aani_ads_confirm_impression(id)`: يحوّل حجزاً سارياً إلى `shown`،
--      ويُعيد `already = true` عند تكرار التثبيت بلا تعديل أي صف.
--   4) `aani_ads_cancel_impression(id)`: يحذف حجزاً سارياً لم يظهر (`shown`
--      والمنتهي لا يُمسّان).
--   5) `aani_ads_record_impression(placement, provider)`: نفس الدالة القديمة
--      بنفس الاحتساب والسقف والصلاحيات، ويُصحّح تسلسلها إلى `max(seq)+1`
--      فلا يصطدم بالمفتاح الفريد بعد تحرير حجز أو حذف صف (فجوة في `seq`).
--
-- الحد اليومي = صفوف اليوم (المثبتة + الحجوزات السارية)؛ الحجز المنتهي أو
-- المحرَّر لا يُحتسب. اليوم بتوقيت العراق من now() في الخادم وحده.
--
-- الصفوف القديمة `shown` لا تُحذف ولا تُعدّل هنا؛ ولا يتغيّر أي احتساب أو سقف.
-- العملاء القدامى يبقون على `aani_ads_record_impression` بلا كسر، والعميل
-- الحالي يستخدم حجز ← عرض ← تثبيت.
-- =====================================================================
begin;

alter table public.aani_ads_impressions
  add column if not exists status text not null default 'shown';
alter table public.aani_ads_impressions
  drop constraint if exists aani_ads_impressions_status_check;
alter table public.aani_ads_impressions
  add constraint aani_ads_impressions_status_check
  check (status in ('reserved', 'shown'));

alter table public.aani_ads_impressions
  add column if not exists reserved_at timestamptz;
alter table public.aani_ads_impressions
  add column if not exists expires_at timestamptz;
alter table public.aani_ads_impressions
  add column if not exists confirmed_at timestamptz;

create index if not exists aani_ads_impressions_active_idx
  on public.aani_ads_impressions (user_id, placement, impression_day, status, expires_at);

comment on column public.aani_ads_impressions.status is
  'reserved = مكان محجوز بمهلة قصيرة قبل العرض؛ shown = ظهور وقع فعلاً.';

-- =====================================================================
-- 1) الحجز: مكان في السقف اليومي بلا احتساب ظهور
-- =====================================================================
create or replace function public.aani_ads_reserve_impression(
  p_placement text,
  p_provider text default 'unknown'
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_placement text := lower(btrim(coalesce(p_placement, '')));
  v_provider text := lower(btrim(coalesce(nullif(p_provider, ''), 'unknown')));
  v_day date := public.aani_ads_day();
  v_global boolean;
  v_row public.aani_ads_placements%rowtype;
  v_used integer;
  v_seq integer;
  v_id uuid;
begin
  if v_user_id is null then
    raise exception 'AANI_ADS_AUTH_REQUIRED' using errcode = '42501';
  end if;
  if v_placement not in ('home_feed', 'reels', 'stories') then
    raise exception 'AANI_ADS_PLACEMENT_INVALID' using errcode = '22023';
  end if;

  select s.global_enabled into v_global
  from public.aani_ads_settings s where s.id = 1;
  if not coalesce(v_global, false) then
    return jsonb_build_object('allowed', false, 'reason', 'global_disabled');
  end if;

  select * into v_row
  from public.aani_ads_placements p where p.placement = v_placement;
  if not found or not v_row.enabled then
    return jsonb_build_object('allowed', false, 'reason', 'placement_disabled');
  end if;

  -- قفل تسلسلي لكل (مستخدم، موضع): طلبان متزامنان لا يتجاوزان السقف.
  perform pg_advisory_xact_lock(
    hashtext('aani_ads:' || v_user_id::text || ':' || v_placement)
  );

  -- الحجوزات المنتهية لا تُحتسب: تُحذف قبل العدّ (لم يظهر معها إعلان).
  delete from public.aani_ads_impressions i
  where i.user_id = v_user_id
    and i.placement = v_placement
    and i.impression_day = v_day
    and i.status = 'reserved'
    and (i.expires_at is null or i.expires_at <= now());

  select count(*)::int into v_used
  from public.aani_ads_impressions i
  where i.user_id = v_user_id
    and i.placement = v_placement
    and i.impression_day = v_day;

  if v_used >= v_row.max_ads_per_user_per_day then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'daily_cap',
      'used_today', v_used,
      'remaining', 0
    );
  end if;

  -- التسلسل لا يُعاد استخدامه بعد التحرير: max(seq) + 1.
  select coalesce(max(i.seq), 0) + 1 into v_seq
  from public.aani_ads_impressions i
  where i.user_id = v_user_id
    and i.placement = v_placement
    and i.impression_day = v_day;

  insert into public.aani_ads_impressions (
    user_id, placement, impression_day, seq, provider, status, reserved_at, expires_at
  ) values (
    v_user_id, v_placement, v_day, v_seq, v_provider, 'reserved',
    now(), now() + interval '2 minutes'
  )
  returning id into v_id;

  return jsonb_build_object(
    'allowed', true,
    'impression_id', v_id,
    'used_today', v_used + 1,
    'remaining', v_row.max_ads_per_user_per_day - (v_used + 1)
  );
end;
$$;
revoke all on function public.aani_ads_reserve_impression(text, text)
  from public, anon, authenticated;
grant execute on function public.aani_ads_reserve_impression(text, text)
  to authenticated;

-- =====================================================================
-- 2) التثبيت: بعد ظهور الإعلان فعلاً، وللحجز الساري وحده
-- =====================================================================
create or replace function public.aani_ads_confirm_impression(
  p_impression_id uuid
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_id uuid;
begin
  if v_user_id is null then
    raise exception 'AANI_ADS_AUTH_REQUIRED' using errcode = '42501';
  end if;
  if p_impression_id is null then
    raise exception 'AANI_ADS_IMPRESSION_REQUIRED' using errcode = '22023';
  end if;

  update public.aani_ads_impressions i
  set status = 'shown',
      confirmed_at = now(),
      expires_at = null
  where i.id = p_impression_id
    and i.user_id = v_user_id
    and i.status = 'reserved'
    and (i.expires_at is null or i.expires_at > now())
  returning i.id into v_id;

  if v_id is null then
    -- تكرار التثبيت آمن: صف ظهر فعلاً لهذا المستخدم يُعاد «مثبَّت سابقاً»
    -- بلا أي تعديل عليه. حجز منتهٍ أو محرَّر أو حجز مستخدم آخر → false.
    select i.id into v_id
    from public.aani_ads_impressions i
    where i.id = p_impression_id
      and i.user_id = v_user_id
      and i.status = 'shown';
    if v_id is null then
      return jsonb_build_object('confirmed', false);
    end if;
    return jsonb_build_object(
      'confirmed', true,
      'impression_id', v_id,
      'already', true
    );
  end if;

  return jsonb_build_object(
    'confirmed', true,
    'impression_id', v_id,
    'already', false
  );
end;
$$;
revoke all on function public.aani_ads_confirm_impression(uuid)
  from public, anon, authenticated;
grant execute on function public.aani_ads_confirm_impression(uuid)
  to authenticated;

-- =====================================================================
-- 3) التحرير: عند عدم ظهور أي إعلان (غياب مخزون/حجب/فشل/مهلة)
-- =====================================================================
create or replace function public.aani_ads_cancel_impression(
  p_impression_id uuid
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_deleted integer := 0;
begin
  if v_user_id is null then
    raise exception 'AANI_ADS_AUTH_REQUIRED' using errcode = '42501';
  end if;
  if p_impression_id is null then
    raise exception 'AANI_ADS_IMPRESSION_REQUIRED' using errcode = '22023';
  end if;

  -- التحرير لحجز سارٍ فقط: المنتهي ليس حجزاً فعلياً (يُحذف تلقائياً قبل العدّ
  -- في الحجز والتسجيل)، وصف `shown` لا يُمسّ إطلاقاً.
  delete from public.aani_ads_impressions i
  where i.id = p_impression_id
    and i.user_id = v_user_id
    and i.status = 'reserved'
    and (i.expires_at is null or i.expires_at > now());
  get diagnostics v_deleted = row_count;

  return jsonb_build_object('cancelled', v_deleted > 0);
end;
$$;
revoke all on function public.aani_ads_cancel_impression(uuid)
  from public, anon, authenticated;
grant execute on function public.aani_ads_cancel_impression(uuid)
  to authenticated;

-- =====================================================================
-- 3-ب) إعادة تعريف قراءة العميل: `used_today` = المثبّت + الحجوزات السارية
--
-- السبب: `aani_ads_client_config` عُرِّفت في 20280109000000 قبل وجود
-- `status`/`expires_at`، فتعدّ كل صف ظهوراً. هنا تُعاد التعريف بعد إضافة
-- العمودين، فالحجز المنتهي أو المحرَّر لا يُحتسب — تماماً كعدّ السقف في
-- `aani_ads_reserve_impression` الذي يحذف الحجوزات المنتهية قبل العدّ.
-- الصفوف `shown` لا تُمسّ، ولا يتغيّر أي شكل آخر في الرد.
-- =====================================================================
create or replace function public.aani_ads_client_config()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_day date := public.aani_ads_day();
  v_global boolean;
  v_placements jsonb;
begin
  if v_user_id is null then
    raise exception 'AANI_ADS_AUTH_REQUIRED' using errcode = '42501';
  end if;

  select s.global_enabled into v_global
  from public.aani_ads_settings s where s.id = 1;
  v_global := coalesce(v_global, false);

  select coalesce(jsonb_object_agg(
    p.placement,
    jsonb_build_object(
      'placement', p.placement,
      'enabled', p.enabled and v_global,
      'max_ads_per_user_per_day', p.max_ads_per_user_per_day,
      'insert_after_items', p.insert_after_items,
      'min_interval_items', p.min_interval_items,
      'used_today', coalesce(used.used_today, 0)
    )
  ), '{}'::jsonb)
  into v_placements
  from public.aani_ads_placements p
  left join (
    select i.placement, count(*)::int as used_today
    from public.aani_ads_impressions i
    where i.user_id = v_user_id
      and i.impression_day = v_day
      and (
        i.status = 'shown'
        or (i.status = 'reserved' and (i.expires_at is null or i.expires_at > now()))
      )
    group by i.placement
  ) used on used.placement = p.placement;

  return jsonb_build_object(
    'ok', true,
    'global_enabled', v_global,
    'day', v_day,
    'placements', v_placements
  );
end;
$$;
revoke all on function public.aani_ads_client_config() from public, anon, authenticated;
grant execute on function public.aani_ads_client_config() to authenticated;

-- =====================================================================
-- 4) التوافق: `aani_ads_record_impression` كما هي، مع تصحيح التسلسل
--
-- المشكلة: النسخة القديمة تُدرج `seq = عدد اليوم + 1`، فيصطدم المفتاح الفريد
-- (user_id, placement, impression_day, seq) متى وُجدت فجوة في التسلسل (حجز
-- محرَّر أو صف قديم محذوف) — فيفشل الإدراج بخطأ قيد، ويضيع الظهور.
--
-- ما يتغيّر هنا فقط: `seq = max(seq) + 1`، وحذف الحجوزات المنتهية قبل العدّ
-- (فلا يُحتسب حجز منتهٍ على عميل قديم). الاحتساب والسقف والمفتاح العام
-- والموضع والصلاحيات والنتيجة كما هي تماماً، والصفوف `shown` لا تُمسّ.
-- =====================================================================
create or replace function public.aani_ads_record_impression(
  p_placement text,
  p_provider text default 'unknown'
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_placement text := lower(btrim(coalesce(p_placement, '')));
  v_provider text := lower(btrim(coalesce(nullif(p_provider, ''), 'unknown')));
  v_day date := public.aani_ads_day();
  v_global boolean;
  v_placement_row public.aani_ads_placements%rowtype;
  v_used integer;
  v_seq integer;
begin
  if v_user_id is null then
    raise exception 'AANI_ADS_AUTH_REQUIRED' using errcode = '42501';
  end if;
  if v_placement not in ('home_feed', 'reels', 'stories') then
    raise exception 'AANI_ADS_PLACEMENT_INVALID' using errcode = '22023';
  end if;

  select s.global_enabled into v_global
  from public.aani_ads_settings s where s.id = 1;
  if not coalesce(v_global, false) then
    return jsonb_build_object('allowed', false, 'reason', 'global_disabled');
  end if;

  select * into v_placement_row
  from public.aani_ads_placements p where p.placement = v_placement;
  if not found or not v_placement_row.enabled then
    return jsonb_build_object('allowed', false, 'reason', 'placement_disabled');
  end if;

  -- قفل تسلسلي لكل (مستخدم، موضع): طلبان متزامنان لا يتجاوزان السقف.
  perform pg_advisory_xact_lock(
    hashtext('aani_ads:' || v_user_id::text || ':' || v_placement)
  );

  -- الحجوزات المنتهية لا تُحتسب: تُحذف قبل العدّ (لم يظهر معها إعلان).
  delete from public.aani_ads_impressions i
  where i.user_id = v_user_id
    and i.placement = v_placement
    and i.impression_day = v_day
    and i.status = 'reserved'
    and (i.expires_at is null or i.expires_at <= now());

  select count(*)::int into v_used
  from public.aani_ads_impressions i
  where i.user_id = v_user_id
    and i.placement = v_placement
    and i.impression_day = v_day;

  if v_used >= v_placement_row.max_ads_per_user_per_day then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'daily_cap',
      'shown_today', v_used,
      'remaining', 0
    );
  end if;

  -- التسلسل لا يُعاد استخدامه بعد التحرير أو الحذف: max(seq) + 1.
  select coalesce(max(i.seq), 0) + 1 into v_seq
  from public.aani_ads_impressions i
  where i.user_id = v_user_id
    and i.placement = v_placement
    and i.impression_day = v_day;

  insert into public.aani_ads_impressions (
    user_id, placement, impression_day, seq, provider, status, confirmed_at
  ) values (
    v_user_id, v_placement, v_day, v_seq, v_provider, 'shown', now()
  );

  return jsonb_build_object(
    'allowed', true,
    'shown_today', v_used + 1,
    'remaining', v_placement_row.max_ads_per_user_per_day - (v_used + 1)
  );
end;
$$;
revoke all on function public.aani_ads_record_impression(text, text)
  from public, anon, authenticated;
grant execute on function public.aani_ads_record_impression(text, text)
  to authenticated;

commit;
