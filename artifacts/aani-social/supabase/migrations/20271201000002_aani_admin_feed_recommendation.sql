-- =====================================================================
-- Aani Social — ربط توصية/ترويج المنشورات بترتيب الخلاصة
-- الإصدار: 20271201000002
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على الإنتاج من هذه المهمة.
-- يعتمد على 20271201000001 (جدول aani_admin_post_recommendations).
--
-- المبدأ: التوصية/الترويج إشارة ترتيب **محدّدة المدة** (promoted_until) داخل
-- نفس درجة الظهور (impression tier) فقط، فلا تكسر ترتيب المحتوى الطبيعي ولا
-- نظام المتابعة (الذي يبقى هو الفاصل الأعمق)، ولا تزيد مشاهدات/إعجابات.
-- التوصية المنتهية (promoted_until < now) أو الملغاة تُسقط أثرها تلقائياً.
-- =====================================================================

begin;

-- دالة مساعدة: أولوية التوصية لبوست (0 = لا توصية فعّالة).
create or replace function public.aani_admin_recommendation_priority(p_post_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select r.priority
    from public.aani_admin_post_recommendations r
    where r.post_id = p_post_id
      and r.state = 'recommended'
      and (r.promoted_until is null or r.promoted_until > now())
  ), 0);
$$;

revoke all on function public.aani_admin_recommendation_priority(uuid) from public, anon, authenticated;
grant execute on function public.aani_admin_recommendation_priority(uuid) to authenticated;

-- إعادة تعريف get_personalized_feed مع إشارة التوصية كفاصل مقيّد.
-- (نفس العقد ونفس الأعمدة؛ إضافة recommendation_priority كفاصل بعد درجة الظهور.)
create or replace function public.get_personalized_feed(
  p_limit integer default 20,
  p_candidate_limit integer default 80
)
returns table (
  post_id uuid,
  reposter_id uuid,
  reposted_at timestamptz,
  rank_position integer
)
language sql
stable
security invoker
set search_path = ''
as $$
  with relevance as (
    select
      ranked.post_id,
      ranked.reposter_id,
      ranked.reposted_at,
      ranked.rank_position as relevance_rank
    from aani_internal.aani_get_personalized_feed_relevance(p_limit, p_candidate_limit) as ranked
  ),
  feed_impression_history as (
    select
      impression.post_id,
      max(impression.impression_at) as last_feed_impression_at,
      count(*)::integer as feed_impression_count
    from public.post_impressions as impression
    where impression.user_id = auth.uid()
      and impression.surface = 'feed'
      and impression.post_id in (select relevance.post_id from relevance)
    group by impression.post_id
  ),
  recommendation as (
    select r.post_id, r.priority
    from public.aani_admin_post_recommendations r
    where r.state = 'recommended'
      and (r.promoted_until is null or r.promoted_until > now())
  ),
  rotation_inputs as (
    select
      relevance.post_id,
      relevance.reposter_id,
      relevance.reposted_at,
      relevance.relevance_rank,
      history.last_feed_impression_at,
      coalesce(history.feed_impression_count, 0) as feed_impression_count,
      case
        when history.last_feed_impression_at is null then 0
        when history.last_feed_impression_at < now() - interval '7 days' then 1
        when history.last_feed_impression_at < now() - interval '24 hours' then 2
        else 3
      end as impression_priority,
      coalesce(recommendation.priority, 0) as recommendation_priority
    from relevance
    left join feed_impression_history as history on history.post_id = relevance.post_id
    left join recommendation on recommendation.post_id = relevance.post_id
  ),
  rotated as (
    select
      rotation_inputs.*,
      row_number() over (
        order by
          rotation_inputs.impression_priority asc,
          -- إشارة التوصية محدّدة المدة: داخل نفس درجة الظهور فقط، لا تكسر
          -- التنويع الطبيعي ولا نظام المتابعة (الفواصل الأعمق تبقى كما هي).
          rotation_inputs.recommendation_priority desc,
          rotation_inputs.last_feed_impression_at asc nulls first,
          rotation_inputs.relevance_rank asc,
          rotation_inputs.post_id asc
      )::integer as rotation_rank
    from rotation_inputs
  )
  select
    rotated.post_id,
    rotated.reposter_id,
    rotated.reposted_at,
    rotated.rotation_rank as rank_position
  from rotated
  where rotated.rotation_rank <= least(greatest(coalesce(p_limit, 20), 1), 40)
  order by rotated.rotation_rank asc;
$$;

revoke all on function public.get_personalized_feed(integer, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.get_personalized_feed(integer, integer)
  to authenticated;

commit;