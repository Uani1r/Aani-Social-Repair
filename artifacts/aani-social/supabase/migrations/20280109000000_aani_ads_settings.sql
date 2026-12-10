-- =====================================================================
-- إعدادات الإعلانات العادية (Feed / Reels / Stories) — مصدر مركزي واحد.
--
-- ما ينشئه (كل الأوامر idempotent):
--   1) aani_ads_settings: صف واحد (id=1) فيه المفتاح العام global_enabled.
--      افتراضياً false: لا إعلان عادي قبل تشغيله من لوحة الإدارة.
--   2) aani_ads_placements: إعداد مستقل لكل موضع (home_feed/reels/stories)
--      مع قيود تمنع السالب وتحدّ السقف اليومي والفاصل بين إعلانين.
--   3) aani_ads_impressions: عدد الظهور الموثوق خادمياً (يوم + تسلسل)،
--      والمفتاح (user_id, placement, impression_day, seq) يمنع العدّ المزدوج.
--   4) aani_ads_client_config(): قراءة للسويت (عام + مواضع + المستخدم اليوم)،
--      و`used_today` يحسب الظهور المثبّت والحجوزات السارية فقط: الحجز
--      المنتهي أو المحرَّر لا يُحتسب، تماماً كعدّ السقف في 20280110000000.
--   5) aani_ads_record_impression(text): تسجيل ذرّي يفرض السقف والموضع.
--   6) aani_admin_ads_settings() وaani_admin_ads_update_settings(...)
--      بصلاحية admin.ads.manage وحدها، مع سجل تدقيق.
--
-- ما لا يلمسه: مسار «اكسب مجاناً» (aani_ad_reward_*) ووسم الشعبية
-- والمحفظة (لا حركة مالية هنا) ولا أي دالة/جدول آخر. لا يبذر بيانات مستخدمين
-- ولا يتصل بأي خدمة خارجية.
--
-- اليوم يُحسب بتوقيت العراق (Asia/Baghdad) من now() في الخادم وحده، فلا
-- تتأثر الحدود بساعة الجهاز.
-- =====================================================================
begin;

-- =====================================================================
-- 1) الإعداد العام
-- =====================================================================
create table if not exists public.aani_ads_settings (
  id smallint primary key default 1 check (id = 1),
  -- المفتاح العام: يتحكم في الإعلانات العادية فقط، ولا يتحكم إطلاقاً في
  -- «اكسب مجاناً» ولا في إعلانات المكافأة ولا في منح العملات.
  global_enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);

comment on table public.aani_ads_settings is
  'Central switch for regular ads (feed/reels/stories). It never controls rewarded ads ("اكسب مجاناً").';

insert into public.aani_ads_settings (id, global_enabled)
values (1, false)
on conflict (id) do nothing;

-- =====================================================================
-- 2) إعدادات المواضع
-- =====================================================================
create table if not exists public.aani_ads_placements (
  placement text primary key
    check (placement in ('home_feed', 'reels', 'stories')),
  enabled boolean not null default false,
  -- أقصى عدد إعلانات يظهر للمستخدم في هذا الموضع خلال 24 ساعة (يوم العراق).
  max_ads_per_user_per_day integer not null default 3
    check (max_ads_per_user_per_day between 0 and 50),
  -- عدد العناصر العادية قبل إدراج الإعلان الأول.
  insert_after_items integer not null default 3
    check (insert_after_items between 1 and 50),
  -- أقل فاصل بالعناصر العادية بين إعلانين.
  min_interval_items integer not null default 2
    check (min_interval_items between 1 and 50),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);

comment on table public.aani_ads_placements is
  'Per-placement ad settings. Limits are enforced server-side only; the client cannot bypass them.';

insert into public.aani_ads_placements (placement) values
  ('home_feed'), ('reels'), ('stories')
on conflict (placement) do nothing;

alter table public.aani_ads_settings enable row level security;
alter table public.aani_ads_placements enable row level security;

-- لا سياسة للعميل: القراءة عبر aani_ads_client_config، والكتابة عبر RPC إداري.
revoke all on table public.aani_ads_settings from public, anon, authenticated;
revoke all on table public.aani_ads_placements from public, anon, authenticated;

-- =====================================================================
-- 3) سجل الظهور الموثوق
-- =====================================================================
create table if not exists public.aani_ads_impressions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  placement text not null references public.aani_ads_placements (placement) on delete cascade,
  -- يوم العراق الذي يُحسب من now() داخل الخادم لحظة التسجيل.
  impression_day date not null,
  -- تسلسل الظهور في اليوم: مع المفتاح الفريد يمنع العدّ المزدوج والتجاوز.
  seq integer not null check (seq >= 1),
  provider text not null default 'unknown'
    check (length(btrim(provider)) > 0),
  created_at timestamptz not null default now(),
  unique (user_id, placement, impression_day, seq)
);

create index if not exists aani_ads_impressions_day_idx
  on public.aani_ads_impressions (user_id, placement, impression_day);

comment on table public.aani_ads_impressions is
  'Server-recorded regular-ad impressions (one row per shown ad). No client insert/update/delete.';

alter table public.aani_ads_impressions enable row level security;
revoke all on table public.aani_ads_impressions from public, anon, authenticated;

-- =====================================================================
-- 4) يوم العراق (مصدر واحد للحساب)
-- =====================================================================
create or replace function public.aani_ads_day()
returns date
language sql
stable
as $$
  select (now() at time zone 'asia/baghdad')::date;
$$;
revoke all on function public.aani_ads_day() from public, anon, authenticated;

-- =====================================================================
-- 5) قراءة إعدادات العميل: عام + مواضع + المستخدم اليوم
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
    -- `used_today` = الظهور المثبّت (`shown`) + الحجوزات السارية فقط.
    -- الحجز المنتهي أو المحرَّر لا يُحتسب، تماماً كعدّ السقف في
    -- `aani_ads_reserve_impression` (20280110000000) الذي يحذف الحجوزات
    -- المنتهية قبل العدّ ولا يحذف صفوف `shown`.
    -- (العمودان `status` و`expires_at` يُضيفهما 20280110000000.)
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
-- 6) تسجيل الظهور: ذرّي، ويفرض المفتاح العام والموضع والسقف اليومي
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

  insert into public.aani_ads_impressions (
    user_id, placement, impression_day, seq, provider
  ) values (
    v_user_id, v_placement, v_day, v_used + 1, v_provider
  );

  return jsonb_build_object(
    'allowed', true,
    'shown_today', v_used + 1,
    'remaining', v_placement_row.max_ads_per_user_per_day - (v_used + 1)
  );
end;
$$;
revoke all on function public.aani_ads_record_impression(text, text) from public, anon, authenticated;
grant execute on function public.aani_ads_record_impression(text, text) to authenticated;

-- =====================================================================
-- 7) الإدارة: قراءة وتحديث بصلاحية admin.ads.manage وحدها
-- =====================================================================
create or replace function public.aani_admin_ads_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if auth.uid() is null then
    raise exception 'AANI_ADMIN_AUTH_REQUIRED' using errcode = '42501';
  end if;
  if not public.aani_admin_has_permission('admin.ads.manage') then
    raise exception 'AANI_ADMIN_FORBIDDEN' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'ok', true,
    'global_enabled', coalesce((
      select s.global_enabled from public.aani_ads_settings s where s.id = 1
    ), false),
    'updated_at', (select s.updated_at from public.aani_ads_settings s where s.id = 1),
    'placements', coalesce((
      select jsonb_object_agg(p.placement, jsonb_build_object(
        'placement', p.placement,
        'enabled', p.enabled,
        'max_ads_per_user_per_day', p.max_ads_per_user_per_day,
        'insert_after_items', p.insert_after_items,
        'min_interval_items', p.min_interval_items,
        'updated_at', p.updated_at
      ))
      from public.aani_ads_placements p
    ), '{}'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;
revoke all on function public.aani_admin_ads_settings() from public, anon, authenticated;
grant execute on function public.aani_admin_ads_settings() to authenticated;

create or replace function public.aani_admin_ads_update_settings(
  p_global_enabled boolean,
  p_placements jsonb
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_entry jsonb;
  v_placement text;
  v_enabled boolean;
  v_max integer;
  v_after integer;
  v_interval integer;
begin
  if v_actor is null then
    raise exception 'AANI_ADMIN_AUTH_REQUIRED' using errcode = '42501';
  end if;
  if not public.aani_admin_has_permission('admin.ads.manage') then
    raise exception 'AANI_ADMIN_FORBIDDEN' using errcode = '42501';
  end if;

  update public.aani_ads_settings
  set global_enabled = coalesce(p_global_enabled, false),
      updated_at = now(),
      updated_by = v_actor
  where id = 1;

  if p_placements is not null and jsonb_typeof(p_placements) <> 'array' then
    raise exception 'AANI_ADS_PLACEMENTS_INVALID' using errcode = '22023';
  end if;

  for v_entry in
    select * from jsonb_array_elements(coalesce(p_placements, '[]'::jsonb))
  loop
    v_placement := lower(btrim(coalesce(v_entry ->> 'placement', '')));
    if v_placement not in ('home_feed', 'reels', 'stories') then
      raise exception 'AANI_ADS_PLACEMENT_INVALID' using errcode = '22023';
    end if;

    v_enabled := coalesce((v_entry ->> 'enabled')::boolean, false);
    v_max := coalesce((v_entry ->> 'max_ads_per_user_per_day')::int, 3);
    v_after := coalesce((v_entry ->> 'insert_after_items')::int, 3);
    v_interval := coalesce((v_entry ->> 'min_interval_items')::int, 2);

    if v_max < 0 or v_max > 50 then
      raise exception 'AANI_ADS_MAX_INVALID' using errcode = '22023';
    end if;
    if v_after < 1 or v_after > 50 then
      raise exception 'AANI_ADS_INSERT_AFTER_INVALID' using errcode = '22023';
    end if;
    if v_interval < 1 or v_interval > 50 then
      raise exception 'AANI_ADS_MIN_INTERVAL_INVALID' using errcode = '22023';
    end if;

    update public.aani_ads_placements
    set enabled = v_enabled,
        max_ads_per_user_per_day = v_max,
        insert_after_items = v_after,
        min_interval_items = v_interval,
        updated_at = now(),
        updated_by = v_actor
    where placement = v_placement;
  end loop;

  insert into public.aani_admin_audit_log (
    actor_user_id, action, target_type, target_id, reason, result, sensitive
  ) values (
    v_actor, 'ads.settings.update', 'ads_settings', null, '', 'ok', false
  );

  return public.aani_admin_ads_settings();
end;
$$;
revoke all on function public.aani_admin_ads_update_settings(boolean, jsonb)
  from public, anon, authenticated;
grant execute on function public.aani_admin_ads_update_settings(boolean, jsonb)
  to authenticated;

commit;
