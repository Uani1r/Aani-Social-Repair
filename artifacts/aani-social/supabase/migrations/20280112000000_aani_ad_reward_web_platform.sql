-- =====================================================================
-- مكافأة إعلان الويب: السماح بمنصة `web` في جلسة المكافأة.
--
-- السبب: `aani_ad_reward_create_session` تقبل `android` و`ios` فقط، فترفض
-- جلسة مكافأة الويب؛ وبدون جلسة لا يُعرض إعلان مكافأة الويب إطلاقاً.
--
-- ما يفعله (idempotent، ولا يمسّ Wallet/PopularityGiftsSheet/siyasat المكافأة):
--   1) قيد `platform` في `aani_ad_reward_sessions` يقبل `web` مع المنصتين
--      (ويبقى الفراغ مقبولاً للجلسات القديمة كما في القيد السابق، فلا يفشل
--      التطبيق على صفوف سابقة بلا منصة).
--   2) إعادة تعريف `aani_ad_reward_create_session` بنفس الجسم تماماً
--      (نفس المهلة 10 دقائق، ونفس الإرجاع، ونفس الإيقاف، ونفس إغلاق
--      الجلسات غير المتوافقة) مع قبول `web` في فحص المنصة.
--
-- القيمة والعنصر (5 عملات إلى free_balance) والمنح من `ad-reward-ssv` بعد
-- تحقق SSV لا يتغيّران هنا. لا يُطبَّق هذا الملف على الإنتاج من هذه المهمة.
-- =====================================================================
begin;

alter table public.aani_ad_reward_sessions
  drop constraint if exists aani_ad_reward_sessions_platform_check;
alter table public.aani_ad_reward_sessions
  add constraint aani_ad_reward_sessions_platform_check
  check (platform is null or platform in ('android', 'ios', 'web'));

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
  -- مكافأة الويب (GAM out-of-page REWARDED) منصة ثالثة مستقلة عن التطبيقين.
  if v_platform not in ('android', 'ios', 'web') then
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

commit;
