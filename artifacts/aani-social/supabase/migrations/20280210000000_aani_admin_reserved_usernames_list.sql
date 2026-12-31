-- =====================================================================
-- Aani Social — قائمة «اليوزرات»: الأسماء المميزة الـ36 ثم الحجوزات اليدوية
-- الإصدار: 20280210000000
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على الإنتاج من هذه المهمة.
--
-- يعتمد على:
--   * 20280203000000_aani_username_reserved_and_admin_grant (القائمة والمنح والحجز)
--   * 20280205000000_aani_official_username_ani (اسم الحساب الرسمي separate)
--
-- ما يفعله هذا الترحيل (ولا شيء غيره):
--   1) يستبدل تعريف public.aani_admin_premium_usernames() مع الحفاظ على
--      security definer وsearch_path = '' والتحقق الخادمي من
--      admin.users.manage عبر _aani_admin_require.
--   2) يعيد أولاً الأسماء المميزة الـ36 بترتيبها a-z ثم 0-9 مع مالكها كما هي،
--      ويضيف لكل صف kind = 'premium'.
--   3) يعيد بعدها الحجوزات الإدارية اليدوية وحدها من username_registry:
--      state = 'reserved' وactor_kind = 'admin' وreason = 'حجز يدوي من الإدارة'
--      وuser_id is null، بترتيب created_at ASC ثم username ASC، ولكل صف
--      kind = 'manual_reserved' وgranted = false وownerUsername = null.
--   4) يستبعد القوائم المحمية A/B/C والأسماء المميزة من صفوف الحجوزات اليدوية
--      فلا تختلط ولا تظهر في الاستجابة.
--   5) العدّادات: total = 36 + عدد الحجوزات اليدوية المعروضة،
--      granted = عدد الأسماء المميزة الممنوحة فقط،
--      available = 36 - granted. الحجز اليدوي ليس منحة لاسم مميز.
--   6) لا UUID ولا بريد إلكتروني ولا بيانات حساسة في الاستجابة.
--
-- لا يُعدَّل أي ترحيل سابق ولا أي صف في username_registry ولا منطق المنح أو
-- الحجز أو الصلاحيات.
-- =====================================================================

begin;

create or replace function public.aani_admin_premium_usernames()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_names text[] := public._aani_username_premium_names();
  v_premium_rows jsonb := '[]'::jsonb;
  v_manual_rows jsonb := '[]'::jsonb;
  v_premium_count integer := cardinality(v_names);
  v_manual_count integer := 0;
  v_granted integer := 0;
begin
  perform public._aani_admin_require('admin.users.manage');

  -- أولاً: الأسماء المميزة الـ36 وحدها بترتيبها a-z ثم 0-9.
  select
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'kind', 'premium',
          'username', res.name,
          'granted', res.owner_username is not null,
          'ownerUsername', res.owner_username
        ) order by res.ordinality
      ),
      '[]'::jsonb
    ),
    count(*) filter (where res.owner_username is not null)
  into v_premium_rows, v_granted
  from (
    select r.name, r.ordinality, p.username as owner_username
    from unnest(v_names) with ordinality as r(name, ordinality)
    left join public.profiles as p on p.username = r.name
  ) as res;

  -- ثانياً: الحجوزات الإدارية اليدوية وحدها، من السجل، بلا مالك وبلا خلط
  -- مع الأسماء المميزة أو القوائم المحمية.
  select
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'kind', 'manual_reserved',
          'username', manual.username,
          'granted', false,
          'ownerUsername', null
        ) order by manual.created_at asc, manual.username asc
      ),
      '[]'::jsonb
    ),
    count(*)
  into v_manual_rows, v_manual_count
  from (
    select registry.username, registry.created_at
    from public.username_registry as registry
    where registry.state = 'reserved'
      and registry.actor_kind = 'admin'
      and registry.reason = 'حجز يدوي من الإدارة'
      and registry.user_id is null
      and registry.username <> all (v_names)
      and not public._aani_username_is_protected(registry.username)
  ) as manual;

  return jsonb_build_object(
    'ok', true,
    'total', v_premium_count + v_manual_count,
    'granted', v_granted,
    'available', v_premium_count - v_granted,
    'rows', v_premium_rows || v_manual_rows);
end;
$$;

revoke all on function public.aani_admin_premium_usernames() from public, anon;
grant execute on function public.aani_admin_premium_usernames() to authenticated;

notify pgrst, 'reload schema';

commit;
