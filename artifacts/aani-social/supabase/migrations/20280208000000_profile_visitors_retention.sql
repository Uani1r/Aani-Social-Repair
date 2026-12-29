-- =====================================================================
-- Aani Social — سياسة الاحتفاظ بزوار الملف (7 أيام) وعرض جميع الزوار
-- الإصدار: 20280208000000
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على الإنتاج من هذه المهمة.
-- يعتمد على 20280207000000 (جدول profile_visits + الصلاحية
-- profile.visitors.read + _aani_profile_visitors_allowed).
--
-- ما يفعله هذا الترحيل (ولا شيء غيره):
--   1) إعادة تعريف public.aani_profile_visitors(p_limit, p_offset) بنفس
--      التوقيع ونوع الإرجاع jsonb وصلاحيات EXECUTE الحالية.
--   2) لا تعرض الدالة إلا الزيارات التي آخر زيارة لها خلال السبعة أيام
--      الأخيرة: last_visited_at >= now() - interval '7 days'.
--   3) تعيد جميع الزوار المؤهلين في استجابة واحدة، مرتّبين بالأحدث أولاً
--      (last_visited_at DESC ثم visitor_id ASC)، دون تقطيع بـp_limit أو p_offset.
--   4) تحتفظ بصلاحية الجلسة، ومنع قراءة زوار الآخرين، ومنع الزيارة الذاتية،
--      وفحص الحظر ورؤية الحساب، وحالة المتابعة الحقيقية، وشكل JSON نفسه.
--   5) limit في الرد يساوي total الفعلي وoffset يساوي 0، وrows مصفوفة فارغة []
--      عند غياب النتائج.
-- قابل لإعادة التطبيق بأمان (create or replace + revoke/grant).
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 1) قائمة زوار صاحب الجلسة فقط: آخر 7 أيام، جميع الزوار بلا تقطيع
-- ---------------------------------------------------------------------
create or replace function public.aani_profile_visitors(
  p_limit integer,
  p_offset integer
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_total bigint := 0;
  v_rows jsonb := '[]'::jsonb;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'الجلسة غير موثقة.');
  end if;
  if not public._aani_profile_visitors_allowed() then
    return jsonb_build_object('ok', false, 'error', 'لا تملك صلاحية عرض زوار الملف.');
  end if;

  with eligible as (
    select
      v.visitor_id,
      v.last_visited_at,
      v.visit_count,
      p.username,
      p.full_name,
      p.display_name,
      p.avatar_url,
      coalesce(p.is_private, false) as is_private,
      coalesce(p.is_verified, false) as is_verified
    from public.profile_visits v
    join public.profiles p on p.id = v.visitor_id
    where v.profile_owner_id = v_uid
      and v.visitor_id <> v_uid
      -- سياسة الاحتفاظ: آخر زيارة خلال السبعة أيام الأخيرة فقط.
      and v.last_visited_at >= now() - interval '7 days'
      -- لا كشف لحساب حظر صاحب الملف (وفق اتجاه سياسة الحظر)، ولا لملف غير مرئي.
      and not public.aani_profile_blocked_for_viewer(v.visitor_id)
      and public.aani_account_profile_visible(v.visitor_id)
  )
  select
    count(*),
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'userId', e.visitor_id,
          'username', e.username,
          'fullName', e.full_name,
          'displayName', e.display_name,
          'avatarUrl', e.avatar_url,
          'isPrivate', e.is_private,
          'isVerified', e.is_verified,
          'lastVisitedAt', e.last_visited_at,
          'visitCount', e.visit_count,
          'isFollowing', exists (
            select 1 from public.follows f
            where f.follower_id = v_uid and f.following_id = e.visitor_id
          ),
          'followsMe', exists (
            select 1 from public.follows f
            where f.follower_id = e.visitor_id and f.following_id = v_uid
          ),
          'requestPending', exists (
            select 1 from public.follow_requests r
            where r.requester_id = v_uid and r.recipient_id = e.visitor_id
          )
        ) order by e.last_visited_at desc, e.visitor_id asc
      ),
      '[]'::jsonb
    )
    into v_total, v_rows
  from eligible e;

  return jsonb_build_object(
    'ok', true,
    'total', v_total,
    'limit', v_total,
    'offset', 0,
    'rows', v_rows
  );
end;
$$;
revoke all on function public.aani_profile_visitors(integer, integer) from public, anon;
grant execute on function public.aani_profile_visitors(integer, integer) to authenticated;

notify pgrst, 'reload schema';

commit;
