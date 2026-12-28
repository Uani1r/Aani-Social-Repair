-- =====================================================================
-- Aani Reels — إغلاق فجوة أهلية المتابعات (30 يوماً ← 180 يوماً)
-- public.aani_get_personalized_reels_relevance(p_limit, p_candidate_limit)
--
-- السبب الجذري:
--   follow_slice كان يقرأ منشورات الحسابات المتابَعة داخل نافذة 30 يوماً فقط،
--   بينما discovery_steps يستبعد الحسابات المتابَعة ويمدّ نافذته إلى 180 يوماً.
--   فمنشورات الحساب المتابَع التي عمرها بين 30 و180 يوماً لم تكن تدخل أي مصدر
--   (لا المتابعات ولا الاكتشاف)، فتختفي الريلز رغم أهليتها وظهورها العلني.
--
-- الإصلاح:
--   * نافذة follow_slice تصبح 180 يوماً، مطابقة لنافذة الاكتشاف.
--   * يبقى استبعاد الحسابات المتابَعة من discovery_steps كما هو (منع التكرار).
--   * تُوسَّع استثناءات repost_steps للحسابات المتابَعة إلى 180 يوماً أيضاً،
--     لأن ما يغطيه مصدر المتابعات صار حتى 180 يوماً، فلا يتكرر في إعادة النشر.
--   * لا يتغيّر شيء في حصص المصادر ولا الترتيب ولا التنويع ولا التدوير ولا
--     سقف المرشحين ولا تعريف الريل (type = 'reel' OR destination = 'reels')
--     ولا شروط الخصوصية/الحظر/RLS ولا SECURITY INVOKER ولا search_path.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 0) شروط مسبقة: المحرك الداخلي وطبقة التدوير موجودان، والدالة الحالية
--    ما زالت تحمل نافذة المتابعات القديمة (30 يوماً).
-- ---------------------------------------------------------------------
do $$
declare
  v_relevance oid := to_regprocedure('public.aani_get_personalized_reels_relevance(integer,integer)');
  v_wrapper oid := to_regprocedure('public.get_personalized_reels(integer,integer)');
  v_definition text;
begin
  if v_relevance is null then
    raise exception 'public.aani_get_personalized_reels_relevance(integer, integer) غير موجودة. أوقف الترحيل.'
      using errcode = '42883';
  end if;
  if v_wrapper is null then
    raise exception 'public.get_personalized_reels(integer, integer) غير موجودة. أوقف الترحيل.'
      using errcode = '42883';
  end if;

  v_definition := pg_get_functiondef(v_relevance);
  if position('follow_slice' in v_definition) = 0
     or position('discovery_steps' in v_definition) = 0
     or position('repost_steps' in v_definition) = 0 then
    raise exception 'جسم المحرك الداخلي لا يطابق المصادر المتوقعة. أوقف الترحيل.'
      using errcode = '42804';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1) المحرك الداخلي: نفس التعريف الحالي كاملاً، مع توسيع نافذة متابعات
--    المتابَعين إلى 180 يوماً وتوسيع استثناء إعادات النشر تبعاً لها.
-- ---------------------------------------------------------------------
create or replace function public.aani_get_personalized_reels_relevance(
  p_limit integer default 20,
  p_candidate_limit integer default 100
)
returns table (
  post_id uuid,
  reposter_id uuid,
  reposted_at timestamptz,
  rank_position integer
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_viewer uuid := auth.uid();
  -- الحد المطلوب عرضًا (يبقى حدًّا أدنى لعدد المرشحين فقط).
  v_requested_limit integer := least(greatest(coalesce(p_limit, 20), 1), 40);
  -- سقف مجموعة المرشحين كاملة: p_candidate_limit بحد أقصى 200.
  v_candidates integer := least(
    greatest(coalesce(p_candidate_limit, 100), coalesce(p_limit, 20), 1),
    200
  );
  v_quota_follow integer;
  v_quota_discovery integer;
  v_quota_reposts integer;
  v_bound_follow integer;
  v_bound_discovery integer;
  v_bound_reposts integer;
begin
  if v_viewer is null then
    return;
  end if;
  v_candidates := greatest(v_candidates, v_requested_limit);
  -- حصص مستقلة عن محرك الرئيسية: 40% متابعات، 40% اكتشاف، والباقي
  -- إعادات نشر. كل حصة تُقصّ على السقف المتبقي، فلا يتجاوز المجموع الحد.
  v_quota_follow := least(
    v_candidates,
    greatest(1, ceil(v_candidates::numeric * 0.40)::integer)
  );
  v_quota_discovery := least(
    v_candidates - v_quota_follow,
    greatest(0, ceil(v_candidates::numeric * 0.40)::integer)
  );
  v_quota_reposts := v_candidates - v_quota_follow - v_quota_discovery;
  v_bound_follow := least(300, greatest(v_quota_follow * 3, v_quota_follow + 20));
  v_bound_discovery := least(300, greatest(v_quota_discovery * 3, v_quota_discovery + 20));
  v_bound_reposts := least(300, greatest(v_quota_reposts * 3, v_quota_reposts + 20));
  return query
  with followed_authors as (
    select relation.following_id as author_id
    from public.follows as relation
    where relation.follower_id = v_viewer
  ),
  -- ---------------------------------------------------------------
  -- 1) المرشحون: نفس تعريف الريل في واجهة التطبيق:
  --    type = 'reel' أو destination = 'reels'.
  --    كل قراءة من posts/reposts تخضع إلى RLS بسبب SECURITY INVOKER.
  -- ---------------------------------------------------------------
  follow_slice as (
    select
      1 as window_step,
      post.id as post_id,
      post.created_at as post_created_at,
      post.created_at as candidate_at,
      post.user_id as author_id,
      post.sound_id as sound_id,
      coalesce(post.likes_count, 0) as likes_count,
      coalesce(post.comments_count, 0) as comments_count,
      coalesce(post.reposts_count, 0) as reposts_count,
      coalesce(post.shares_count, 0) as shares_count,
      case
        when post.type = 'photo'
          or coalesce(post.media_url, post.media_urls[1], '') ~* '[.](jpe?g|png|webp|gif|avif)([?#]|$)'
          then 'image'
        else 'video'
      end as media_kind
    from public.posts as post
    join followed_authors as followed on followed.author_id = post.user_id
    -- نافذة المتابعات تساوي نافذة الاكتشاف (180 يوماً) حتى لا تسقط منشورات
    -- الحساب المتابَع الأقدم من 30 يوماً والأحدث من 180 يوماً بين المصدرين.
    where post.created_at >= now() - interval '180 days'
      and (post.type = 'reel' or post.destination = 'reels')
    order by post.created_at desc, post.id asc
    limit v_bound_follow
  ),
  -- التوسع التدريجي للاكتشاف: نافذة 14 يومًا أولًا، ثم 60، ثم 180، بحدود صفوف
  -- صريحة لكل مصدر. النوافذ مفصولة (كل خطوة تستبعد ما غطّته السابقة) فلا يُقرأ
  -- المنشور الواحد مرتين ولا تضيع حصة النافذة الضيقة لصالح محتوى أقدم.
  -- كل الخطوات تحتفظ بشروط الخصوصية والحظر والحذف وأهلية الريلز نفسها.
  discovery_steps as (
    (select
      1 as window_step,
      post.id as post_id,
      post.created_at as post_created_at,
      post.created_at as candidate_at,
      post.user_id as author_id,
      post.sound_id as sound_id,
      coalesce(post.likes_count, 0) as likes_count,
      coalesce(post.comments_count, 0) as comments_count,
      coalesce(post.reposts_count, 0) as reposts_count,
      coalesce(post.shares_count, 0) as shares_count,
      case
        when post.type = 'photo'
          or coalesce(post.media_url, post.media_urls[1], '') ~* '[.](jpe?g|png|webp|gif|avif)([?#]|$)'
          then 'image'
        else 'video'
      end as media_kind
    from public.posts as post
    join public.profiles as owner on owner.id = post.user_id
    where coalesce(post.visibility, 'public') <> 'private'
      and owner.is_private = false
      and owner.is_deactivated = false
      and post.created_at >= now() - interval '14 days'
      and (post.type = 'reel' or post.destination = 'reels')
      and not exists (
        select 1
        from followed_authors as followed
        where followed.author_id = post.user_id
      )
      order by post.created_at desc, post.id asc
      limit v_bound_discovery)
    union all
    (select
      2 as window_step,
      post.id,
      post.created_at,
      post.created_at,
      post.user_id,
      post.sound_id,
      coalesce(post.likes_count, 0),
      coalesce(post.comments_count, 0),
      coalesce(post.reposts_count, 0),
      coalesce(post.shares_count, 0),
      case
        when post.type = 'photo'
          or coalesce(post.media_url, post.media_urls[1], '') ~* '[.](jpe?g|png|webp|gif|avif)([?#]|$)'
          then 'image'
        else 'video'
      end
    from public.posts as post
    join public.profiles as owner on owner.id = post.user_id
    where coalesce(post.visibility, 'public') <> 'private'
      and owner.is_private = false
      and owner.is_deactivated = false
      and post.created_at >= now() - interval '60 days'
      and post.created_at < now() - interval '14 days'
      and (post.type = 'reel' or post.destination = 'reels')
      and not exists (
        select 1
        from followed_authors as followed
        where followed.author_id = post.user_id
      )
      order by post.created_at desc, post.id asc
      limit v_bound_discovery)
    union all
    (select
      3 as window_step,
      post.id,
      post.created_at,
      post.created_at,
      post.user_id,
      post.sound_id,
      coalesce(post.likes_count, 0),
      coalesce(post.comments_count, 0),
      coalesce(post.reposts_count, 0),
      coalesce(post.shares_count, 0),
      case
        when post.type = 'photo'
          or coalesce(post.media_url, post.media_urls[1], '') ~* '[.](jpe?g|png|webp|gif|avif)([?#]|$)'
          then 'image'
        else 'video'
      end
    from public.posts as post
    join public.profiles as owner on owner.id = post.user_id
    where coalesce(post.visibility, 'public') <> 'private'
      and owner.is_private = false
      and owner.is_deactivated = false
      and post.created_at >= now() - interval '180 days'
      and post.created_at < now() - interval '60 days'
      and (post.type = 'reel' or post.destination = 'reels')
      and not exists (
        select 1
        from followed_authors as followed
        where followed.author_id = post.user_id
      )
      order by post.created_at desc, post.id asc
      limit v_bound_discovery)
  ),
  -- حصة الاكتشاف تُملأ من النافذة الأضيق أولًا ثم تُكمَّل من الأوسع عند الحاجة،
  -- بسقف صفوف واحد لكل مصدر: لا استعلام غير محدود.
  discovery_slice as (
    select
      ranked.window_step,
      ranked.post_id,
      ranked.post_created_at,
      ranked.candidate_at,
      ranked.author_id,
      ranked.sound_id,
      ranked.likes_count,
      ranked.comments_count,
      ranked.reposts_count,
      ranked.shares_count,
      ranked.media_kind
    from (
      select
        candidate.*,
        row_number() over (
          order by candidate.window_step asc, candidate.post_created_at desc,
                   candidate.post_id asc
        ) as slice_position
      from discovery_steps as candidate
    ) as ranked
    where ranked.slice_position <= v_bound_discovery
  ),
  -- إعادة نشر المستخدم الحالي: نفس التوسع التدريجي (30 ثم 90 ثم 365 يومًا)
  -- بنوافذ مفصولة وحدود صفوف صريحة، وبنفس شروط الخصوصية وأهلية الريلز.
  -- تُستبعد المنشورات التي يغطيها مصدر المتابعات (180 يومًا) أو الاكتشاف
  -- (حتى 180 يومًا) حتى لا تتكرر، فيبقى مصدر إعادة النشر لما هو أقدم فقط.
  repost_steps as (
    (select
      1 as window_step,
      repost.post_id,
      post.created_at as post_created_at,
      repost.created_at as reposted_at,
      post.user_id as author_id,
      post.sound_id as sound_id,
      coalesce(post.likes_count, 0) as likes_count,
      coalesce(post.comments_count, 0) as comments_count,
      coalesce(post.reposts_count, 0) as reposts_count,
      coalesce(post.shares_count, 0) as shares_count,
      case
        when post.type = 'photo'
          or coalesce(post.media_url, post.media_urls[1], '') ~* '[.](jpe?g|png|webp|gif|avif)([?#]|$)'
          then 'image'
        else 'video'
      end as media_kind
    from public.reposts as repost
    join public.posts as post on post.id = repost.post_id
    where repost.created_at >= now() - interval '30 days'
      -- إعادة نشر المستخدم الحالي فقط: aani_reposts_select_own هي سياسة
      -- SELECT المتساهلة الوحيدة على reposts، فلا تُقرأ إعادات الآخرين.
      and repost.user_id = v_viewer
      and (post.type = 'reel' or post.destination = 'reels')
      and not (
        post.created_at >= now() - interval '180 days'
        and exists (
          select 1 from followed_authors as followed
          where followed.author_id = post.user_id
        )
      )
      and not (
        post.created_at >= now() - interval '180 days'
        and coalesce(post.visibility, 'public') <> 'private'
        and exists (
          select 1 from public.profiles as owner
          where owner.id = post.user_id
            and owner.is_private = false
            and owner.is_deactivated = false
        )
        and not exists (
          select 1 from followed_authors as followed
          where followed.author_id = post.user_id
        )
      )
      order by repost.created_at desc, repost.post_id asc
      limit v_bound_reposts)
    union all
    (select
      2 as window_step,
      repost.post_id,
      post.created_at,
      repost.created_at,
      post.user_id,
      post.sound_id,
      coalesce(post.likes_count, 0),
      coalesce(post.comments_count, 0),
      coalesce(post.reposts_count, 0),
      coalesce(post.shares_count, 0),
      case
        when post.type = 'photo'
          or coalesce(post.media_url, post.media_urls[1], '') ~* '[.](jpe?g|png|webp|gif|avif)([?#]|$)'
          then 'image'
        else 'video'
      end
    from public.reposts as repost
    join public.posts as post on post.id = repost.post_id
    where repost.created_at >= now() - interval '90 days'
      and repost.created_at < now() - interval '30 days'
      and repost.user_id = v_viewer
      and (post.type = 'reel' or post.destination = 'reels')
      and not (
        post.created_at >= now() - interval '180 days'
        and exists (
          select 1 from followed_authors as followed
          where followed.author_id = post.user_id
        )
      )
      and not (
        post.created_at >= now() - interval '180 days'
        and coalesce(post.visibility, 'public') <> 'private'
        and exists (
          select 1 from public.profiles as owner
          where owner.id = post.user_id
            and owner.is_private = false
            and owner.is_deactivated = false
        )
        and not exists (
          select 1 from followed_authors as followed
          where followed.author_id = post.user_id
        )
      )
      order by repost.created_at desc, repost.post_id asc
      limit v_bound_reposts)
    union all
    (select
      3 as window_step,
      repost.post_id,
      post.created_at,
      repost.created_at,
      post.user_id,
      post.sound_id,
      coalesce(post.likes_count, 0),
      coalesce(post.comments_count, 0),
      coalesce(post.reposts_count, 0),
      coalesce(post.shares_count, 0),
      case
        when post.type = 'photo'
          or coalesce(post.media_url, post.media_urls[1], '') ~* '[.](jpe?g|png|webp|gif|avif)([?#]|$)'
          then 'image'
        else 'video'
      end
    from public.reposts as repost
    join public.posts as post on post.id = repost.post_id
    where repost.created_at >= now() - interval '365 days'
      and repost.created_at < now() - interval '90 days'
      and repost.user_id = v_viewer
      and (post.type = 'reel' or post.destination = 'reels')
      and not (
        post.created_at >= now() - interval '180 days'
        and exists (
          select 1 from followed_authors as followed
          where followed.author_id = post.user_id
        )
      )
      and not (
        post.created_at >= now() - interval '180 days'
        and coalesce(post.visibility, 'public') <> 'private'
        and exists (
          select 1 from public.profiles as owner
          where owner.id = post.user_id
            and owner.is_private = false
            and owner.is_deactivated = false
        )
        and not exists (
          select 1 from followed_authors as followed
          where followed.author_id = post.user_id
        )
      )
      order by repost.created_at desc, repost.post_id asc
      limit v_bound_reposts)
  ),
  -- إعادة النشر الأحدث فقط لكل منشور (من أوضح خطوة)، ثم حصة الإعادات كاملة
  -- بسقف صفوف واحد: لا استعلام غير محدود.
  repost_ranked as (
    select
      candidate.*,
      row_number() over (
        partition by candidate.post_id
        order by candidate.window_step asc, candidate.reposted_at desc,
                 candidate.post_id asc
      ) as repost_position
    from repost_steps as candidate
  ),
  repost_slice as (
    select
      latest.window_step,
      latest.post_id,
      latest.post_created_at,
      latest.reposted_at as candidate_at,
      latest.author_id,
      latest.sound_id,
      latest.likes_count,
      latest.comments_count,
      latest.reposts_count,
      latest.shares_count,
      latest.media_kind
    from (
      select
        ranked.*,
        row_number() over (
          order by ranked.window_step asc, ranked.reposted_at desc,
                   ranked.post_id asc
        ) as slice_position
      from repost_ranked as ranked
      where ranked.repost_position = 1
    ) as latest
    where latest.slice_position <= v_bound_reposts
  ),
  raw_candidates as (
    select 1 as source_rank, follow_slice.* from follow_slice
    union all
    select 2 as source_rank, discovery_slice.* from discovery_slice
    union all
    select 3 as source_rank, repost_slice.* from repost_slice
  ),
  -- شبكة أمان تمنع تكرار post_id بين المصادر؛ الأولوية للمتابعات
  -- ثم الاكتشاف ثم إعادة النشر. tie-breakers ثابتة.
  assigned as (
    select
      candidate.*,
      row_number() over (
        partition by candidate.post_id
        order by candidate.source_rank asc, candidate.window_step asc,
                 candidate.candidate_at desc, candidate.post_id asc
      ) as assignment_position
    from raw_candidates as candidate
  ),
  one_per_post as (
    select
      assigned.post_id,
      assigned.source_rank,
      assigned.post_created_at,
      assigned.candidate_at,
      assigned.author_id,
      assigned.sound_id,
      assigned.likes_count,
      assigned.comments_count,
      assigned.reposts_count,
      assigned.shares_count,
      assigned.media_kind,
      exists (
        select 1 from followed_authors as followed
        where followed.author_id = assigned.author_id
      ) as from_follow
    from assigned
    where assigned.assignment_position = 1
  ),
  quota_ranked as (
    select
      candidate.*,
      row_number() over (
        partition by candidate.source_rank
        order by candidate.candidate_at desc, candidate.post_id asc
      ) as source_position
    from one_per_post as candidate
  ),
  quota_selected as (
    select *
    from quota_ranked
    where source_position <= case source_rank
      when 1 then v_quota_follow
      when 2 then v_quota_discovery
      else v_quota_reposts
    end
  ),
  quota_overflow as (
    select
      candidate.*,
      row_number() over (
        order by candidate.source_rank asc, candidate.candidate_at desc,
                 candidate.post_id asc
      ) as overflow_position
    from quota_ranked as candidate
    where not exists (
      select 1 from quota_selected as selected
      where selected.post_id = candidate.post_id
    )
  ),
  candidates as (
    select
      selected.post_id, selected.source_rank, selected.post_created_at,
      selected.candidate_at, selected.author_id, selected.sound_id,
      selected.from_follow, selected.likes_count, selected.comments_count,
      selected.reposts_count, selected.shares_count, selected.media_kind
    from quota_selected as selected
    union all
    select
      overflow.post_id, overflow.source_rank, overflow.post_created_at,
      overflow.candidate_at, overflow.author_id, overflow.sound_id,
      overflow.from_follow, overflow.likes_count, overflow.comments_count,
      overflow.reposts_count, overflow.shares_count, overflow.media_kind
    from quota_overflow as overflow
    where overflow.overflow_position <= greatest(
      0, v_candidates - (select count(*)::integer from quota_selected)
    )
  ),
  -- ---------------------------------------------------------------
  -- 2) الإشارات العامة على المرشح: مجمّعة مسبقاً إلى صف واحد لكل post_id،
  --    ومقروءة تحت RLS. LEFT JOIN لاحقاً يمنع إسقاط المرشح عند غياب أي سجل،
  --    وغياب إشارة المشاهدة يبقى صفراً محايداً لا عقوبة.
  -- ---------------------------------------------------------------
  signal_impressions as (
    select impression.post_id, count(*)::integer as impression_count
    from public.post_impressions as impression
    where impression.user_id = v_viewer
      and impression.surface = 'reels'
      and impression.post_id in (select candidate.post_id from candidates as candidate)
      and impression.impression_at >= now() - interval '7 days'
    group by impression.post_id
  ),
  signal_video_views as (
    select
      view_event.post_id,
      count(*)::integer as view_count,
      count(view_event.completion_ratio)::integer as completion_known_count,
      avg(view_event.completion_ratio)::numeric as avg_completion,
      avg(view_event.played_duration_ms)::numeric as avg_played_ms,
      count(*) filter (where view_event.early_skip)::integer as early_skip_count,
      coalesce(sum(view_event.replay_count), 0)::bigint as replay_total
    from public.post_view_events as view_event
    where view_event.user_id = v_viewer
      and view_event.surface = 'reels'
      and view_event.content_type = 'video'
      and view_event.post_id in (select candidate.post_id from candidates as candidate)
      and view_event.event_at >= now() - interval '14 days'
    group by view_event.post_id
  ),
  signal_image_views as (
    select
      view_event.post_id,
      count(*)::integer as view_count,
      avg(view_event.visible_duration_ms)::numeric as avg_visible_ms
    from public.post_view_events as view_event
    where view_event.user_id = v_viewer
      and view_event.surface = 'reels'
      and view_event.content_type = 'image'
      and view_event.post_id in (select candidate.post_id from candidates as candidate)
      and view_event.event_at >= now() - interval '14 days'
    group by view_event.post_id
  ),
  signal_feedback as (
    select
      feedback.post_id,
      bool_or(feedback.feedback = 'interested') as interested,
      bool_or(feedback.feedback = 'not_interested') as not_interested
    from public.post_feedback as feedback
    where feedback.user_id = v_viewer
      and feedback.post_id in (select candidate.post_id from candidates as candidate)
    group by feedback.post_id
  ),
  -- أحدث إسناد إعادة نشر **للمستخدم الحالي** لكل منشور مرشح.
  repost_latest as (
    select ranked.post_id, ranked.reposter_id, ranked.reposted_at
    from (
      select
        repost.post_id,
        repost.user_id as reposter_id,
        repost.created_at as reposted_at,
        row_number() over (
          partition by repost.post_id
          order by repost.created_at desc, repost.user_id asc, repost.post_id asc
        ) as repost_position
      from public.reposts as repost
      where repost.user_id = v_viewer
        and repost.post_id in (select candidate.post_id from candidates as candidate)
    ) as ranked
    where ranked.repost_position = 1
  ),
  -- ---------------------------------------------------------------
  -- 3) V2-B: كبح التكرار — أحدث تفاعل شخصي لكل منشور مرشح.
  --    المصادر الخمسة كلها مقيدة بـ user_id = v_viewer وتحت RLS.
  --    النافذة 72 ساعة فقط لأن الخصم يصبح صفراً بعدها.
  -- ---------------------------------------------------------------
  interaction_times as (
    select
      activity.post_id,
      max(activity.interacted_at) as last_interaction_at
    from (
      select view_event.post_id, view_event.event_at as interacted_at
      from public.post_view_events as view_event
      where view_event.user_id = v_viewer
        and view_event.surface = 'reels'
        and view_event.event_at >= now() - interval '72 hours'
      union all
      select interaction.post_id, interaction.created_at
      from public.likes as interaction
      where interaction.user_id = v_viewer
        and interaction.created_at >= now() - interval '72 hours'
      union all
      select interaction.post_id, interaction.created_at
      from public.bookmarks as interaction
      where interaction.user_id = v_viewer
        and interaction.created_at >= now() - interval '72 hours'
      union all
      select interaction.post_id, interaction.created_at
      from public.post_shares as interaction
      where interaction.user_id = v_viewer
        and interaction.created_at >= now() - interval '72 hours'
      union all
      select interaction.post_id, interaction.created_at
      from public.reposts as interaction
      where interaction.user_id = v_viewer
        and interaction.created_at >= now() - interval '72 hours'
    ) as activity
    group by activity.post_id
  ),
  -- V2-B (1-ب): إشارة مستقلة «هل سبق للمستخدم مشاهدة هذا المنشور أو التفاعل
  -- معه؟» بلا نافذة زمنية، منفصلة تماماً عن interaction_times ذات الـ72 ساعة.
  prior_interactions as (
    select distinct activity.post_id
    from (
      select view_event.post_id
      from public.post_view_events as view_event
      where view_event.user_id = v_viewer
        and view_event.surface = 'reels'
        and view_event.post_id in (select candidate.post_id from candidates as candidate)
      union
      select interaction.post_id
      from public.likes as interaction
      where interaction.user_id = v_viewer
        and interaction.post_id in (select candidate.post_id from candidates as candidate)
      union
      select interaction.post_id
      from public.bookmarks as interaction
      where interaction.user_id = v_viewer
        and interaction.post_id in (select candidate.post_id from candidates as candidate)
      union
      select interaction.post_id
      from public.post_shares as interaction
      where interaction.user_id = v_viewer
        and interaction.post_id in (select candidate.post_id from candidates as candidate)
      union
      select interaction.post_id
      from public.reposts as interaction
      where interaction.user_id = v_viewer
        and interaction.post_id in (select candidate.post_id from candidates as candidate)
      union
      select feedback.post_id
      from public.post_feedback as feedback
      where feedback.user_id = v_viewer
        and feedback.post_id in (select candidate.post_id from candidates as candidate)
    ) as activity
  ),
  -- ---------------------------------------------------------------
  -- 4) V2-B: إشارات الذوق — كل سجل شخصي للمستخدم مع وزنه، مربوطاً بجدول
  --    posts لاستخراج صاحب الحساب (user_id) والصوت (sound_id).
  --    join داخلي: أي سجل لا يُقرأ بسبب RLS يُهمل، بلا تجاوز للسياسة.
  --    التناقص الزمني بنصف عمر 7 أيام: weight * 0.5^(age_days / 7).
  -- ---------------------------------------------------------------
  taste_signals as (
    select
      signal.post_id as source_post_id,
      post.user_id as author_id,
      post.sound_id as sound_id,
      signal.weight * power(
        0.5::numeric,
        greatest(
          extract(epoch from (now() - signal.signal_at))::numeric / 86400.0,
          0::numeric
        ) / 7.0::numeric
      ) as decayed_weight
    from (
      select
        0.30::numeric as weight,
        interaction.user_id,
        interaction.post_id,
        interaction.created_at as signal_at
      from public.likes as interaction
      where interaction.user_id = v_viewer
        and interaction.created_at >= now() - interval '60 days'
      union all
      select 0.45::numeric, interaction.user_id, interaction.post_id, interaction.created_at
      from public.bookmarks as interaction
      where interaction.user_id = v_viewer
        and interaction.created_at >= now() - interval '60 days'
      union all
      select 0.35::numeric, interaction.user_id, interaction.post_id, interaction.created_at
      from public.post_shares as interaction
      where interaction.user_id = v_viewer
        and interaction.created_at >= now() - interval '60 days'
      union all
      select 0.40::numeric, interaction.user_id, interaction.post_id, interaction.created_at
      from public.reposts as interaction
      where interaction.user_id = v_viewer
        and interaction.created_at >= now() - interval '60 days'
      union all
      select 0.15::numeric, view_event.user_id, view_event.post_id, view_event.event_at
      from public.post_view_events as view_event
      where view_event.user_id = v_viewer
        and view_event.surface = 'reels'
        and view_event.content_type = 'video'
        and view_event.completion_ratio is not null
        and view_event.completion_ratio >= 0.90
        and view_event.event_at >= now() - interval '60 days'
      union all
      select 0.10::numeric, view_event.user_id, view_event.post_id, view_event.event_at
      from public.post_view_events as view_event
      where view_event.user_id = v_viewer
        and view_event.surface = 'reels'
        and coalesce(view_event.replay_count, 0) > 0
        and view_event.event_at >= now() - interval '60 days'
      union all
      select (-0.25)::numeric, view_event.user_id, view_event.post_id, view_event.event_at
      from public.post_view_events as view_event
      where view_event.user_id = v_viewer
        and view_event.surface = 'reels'
        and view_event.early_skip
        and view_event.event_at >= now() - interval '60 days'
      union all
      select
        (-0.60)::numeric,
        feedback.user_id,
        feedback.post_id,
        coalesce(feedback.updated_at, feedback.created_at)
      from public.post_feedback as feedback
      where feedback.user_id = v_viewer
        and feedback.feedback = 'not_interested'
        and coalesce(feedback.updated_at, feedback.created_at) >= now() - interval '60 days'
    ) as signal
    join public.posts as post on post.id = signal.post_id
  ),
  -- ربط الاهتمام بصاحب الحساب: يُستبعد المنشور المصدر نفسه صراحةً حتى لا
  -- يرفع نقاط المنشور الذي تفاعل معه المستخدم.
  author_affinity as (
    select
      candidate.post_id,
      sum(signal.decayed_weight) as affinity
    from candidates as candidate
    join taste_signals as signal
      on signal.author_id = candidate.author_id
     and signal.source_post_id <> candidate.post_id
    group by candidate.post_id
  ),
  -- ربط الاهتمام بالصوت نفسه، بالاستبعاد نفسه، وفقط للأصوات غير الفارغة.
  sound_affinity as (
    select
      candidate.post_id,
      sum(signal.decayed_weight) as affinity
    from candidates as candidate
    join taste_signals as signal
      on candidate.sound_id is not null
     and signal.sound_id = candidate.sound_id
     and signal.source_post_id <> candidate.post_id
    group by candidate.post_id
  ),
  scored as (
    select
      candidate.post_id,
      candidate.author_id,
      candidate.sound_id,
      candidate.post_created_at,
      candidate.from_follow,
      candidate.media_kind,
      coalesce(impressions.impression_count, 0) as impression_count,
      coalesce(video_views.view_count, 0) as video_view_count,
      video_views.completion_known_count,
      video_views.avg_completion,
      video_views.avg_played_ms,
      video_views.early_skip_count,
      video_views.replay_total,
      coalesce(image_views.view_count, 0) as image_view_count,
      image_views.avg_visible_ms,
      coalesce(feedback.interested, false) as interested,
      coalesce(feedback.not_interested, false) as not_interested,
      coalesce(candidate.likes_count, 0) as likes_count,
      coalesce(candidate.comments_count, 0) as comments_count,
      coalesce(candidate.reposts_count, 0) as reposts_count,
      coalesce(candidate.shares_count, 0) as shares_count,
      interaction_times.last_interaction_at,
      (prior_interactions.post_id is not null) as has_prior_interaction,
      coalesce(author_affinity.affinity, 0) as author_affinity,
      coalesce(sound_affinity.affinity, 0) as sound_affinity,
      1.0::numeric / (
        1.0::numeric + greatest(
          extract(epoch from (now() - candidate.candidate_at))::numeric / 3600.0,
          0::numeric
        ) / 48.0::numeric
      ) as recency_score,
      ln(
        1::numeric
        + greatest(coalesce(candidate.likes_count, 0), 0)::numeric
        + 2::numeric * greatest(coalesce(candidate.comments_count, 0), 0)::numeric
        + 2::numeric * greatest(coalesce(candidate.reposts_count, 0), 0)::numeric
        + 2::numeric * greatest(coalesce(candidate.shares_count, 0), 0)::numeric
      ) as engagement_raw
    from candidates as candidate
    left join signal_impressions as impressions on impressions.post_id = candidate.post_id
    left join signal_video_views as video_views on video_views.post_id = candidate.post_id
    left join signal_image_views as image_views on image_views.post_id = candidate.post_id
    left join signal_feedback as feedback on feedback.post_id = candidate.post_id
    left join interaction_times on interaction_times.post_id = candidate.post_id
    left join prior_interactions on prior_interactions.post_id = candidate.post_id
    left join author_affinity on author_affinity.post_id = candidate.post_id
    left join sound_affinity on sound_affinity.post_id = candidate.post_id
  ),
  weighted as (
    select
      scored.post_id,
      scored.author_id,
      scored.post_created_at,
      (
        scored.recency_score
        + case when scored.from_follow then 0.30::numeric else 0::numeric end
        + case when scored.not_interested then -1.00::numeric else 0::numeric end
        + least(0.15::numeric, scored.engagement_raw * 0.02::numeric)
        + case
            when scored.media_kind = 'video'
             and coalesce(scored.completion_known_count, 0) > 0
             and scored.avg_completion is not null
              then (scored.avg_completion - 0.5::numeric) * 0.12::numeric
            else 0::numeric
          end
        + case
            when scored.media_kind = 'video'
             and coalesce(scored.replay_total, 0) > 0
              then 0.05::numeric
            else 0::numeric
          end
        + case
            when scored.media_kind = 'video'
             and coalesce(scored.avg_played_ms, 0) > 0
              then least(0.08::numeric, ln(1::numeric + scored.avg_played_ms / 1000.0) * 0.02::numeric)
            else 0::numeric
          end
        - case
            when scored.media_kind = 'video'
             and coalesce(scored.video_view_count, 0) > 0
              then least(
                0.08::numeric,
                (coalesce(scored.early_skip_count, 0)::numeric
                  / scored.video_view_count::numeric) * 0.08::numeric
              )
            else 0::numeric
          end
        + case
            when scored.media_kind = 'image'
             and coalesce(scored.image_view_count, 0) > 0
             and scored.avg_visible_ms is not null
              then least(0.08::numeric, ln(1::numeric + greatest(scored.avg_visible_ms, 0) / 1000.0) * 0.02::numeric)
            else 0::numeric
          end
        - case
            when scored.impression_count > 0
              then least(0.10::numeric, ln(1::numeric + scored.impression_count::numeric) * 0.02::numeric)
            else 0::numeric
          end
        - case
            when scored.last_interaction_at is null then 0::numeric
            when extract(epoch from (now() - scored.last_interaction_at))::numeric / 3600.0 <= 6.0
              then 0.90::numeric
            when extract(epoch from (now() - scored.last_interaction_at))::numeric / 3600.0 < 72.0
              then 0.90::numeric * (
                72.0::numeric
                - extract(epoch from (now() - scored.last_interaction_at))::numeric / 3600.0
              ) / 66.0::numeric
            else 0::numeric
          end
        + case
            when not scored.has_prior_interaction
              then least(0.30::numeric, greatest(0::numeric, scored.author_affinity * 0.35::numeric))
            else 0::numeric
          end
        + case
            when not scored.has_prior_interaction
              then least(0.20::numeric, greatest(0::numeric, scored.sound_affinity * 0.30::numeric))
            else 0::numeric
          end
        + greatest(-0.30::numeric, least(0::numeric, scored.author_affinity * 0.35::numeric))
        + greatest(-0.20::numeric, least(0::numeric, scored.sound_affinity * 0.30::numeric))
      )::numeric as base_score
    from scored
  ),
  author_ranked as (
    select
      weighted.*,
      row_number() over (
        partition by weighted.author_id
        order by weighted.base_score desc, weighted.post_created_at desc,
                 weighted.post_id asc
      ) as author_position
    from weighted
  ),
  diversified as (
    select
      author_ranked.post_id,
      author_ranked.author_id,
      author_ranked.post_created_at,
      author_ranked.author_position,
      (
        author_ranked.base_score
        - least(0.20::numeric, 0.04::numeric * (author_ranked.author_position - 1)::numeric)
      )::numeric as final_score
    from author_ranked
  ),
  -- V2-B (3): ترتيب متناوب: أول منشور من كل صاحب حساب، ثم الثاني، ثم الثالث...
  -- ولا يُسقَط أي مرشح؛ إن كان صاحب واحد فقط تبقى قائمته كاملة.
  final_ranking as (
    select
      diversified.post_id,
      row_number() over (
        order by diversified.author_position asc,
                 diversified.final_score desc,
                 diversified.post_created_at desc,
                 diversified.post_id asc
      )::integer as rank_position
    from diversified
  )
  select
    final_ranking.post_id,
    repost_latest.reposter_id,
    repost_latest.reposted_at,
    final_ranking.rank_position
  from final_ranking
  left join repost_latest on repost_latest.post_id = final_ranking.post_id
  -- القصّ على كامل مجموعة المرشحين (حتى 200) لا على حد العرض. طبقة التدوير
  -- هي التي تختار أول p_limit بعد تطبيق أولوية الظهور.
  where final_ranking.rank_position <= v_candidates
  order by final_ranking.rank_position asc;
end;
$$;

-- ---------------------------------------------------------------------
-- 2) الصلاحيات: تبقى لـ authenticated فقط، بلا PUBLIC ولا anon ولا تجاوز.
--    CREATE OR REPLACE يحافظ على المالك، ونعيد تأكيد المنح نفسه دون تغيير.
-- ---------------------------------------------------------------------
revoke all on function public.aani_get_personalized_reels_relevance(integer, integer)
  from public, anon, service_role;
grant execute on function public.aani_get_personalized_reels_relevance(integer, integer)
  to authenticated;

-- ---------------------------------------------------------------------
-- 3) تحقق بعد التعديل
-- ---------------------------------------------------------------------
do $$
declare
  v_relevance oid := to_regprocedure('public.aani_get_personalized_reels_relevance(integer,integer)');
  v_wrapper oid := to_regprocedure('public.get_personalized_reels(integer,integer)');
  v_relevance_definer boolean;
  v_relevance_settings text[];
  v_definition text;
  v_public_or_anon_execute boolean;
  v_authenticated_execute_count integer;
begin
  if v_relevance is null or v_wrapper is null then
    raise exception 'إحدى دالتي الريلز غائبة بعد الترحيل. أوقف الترحيل.'
      using errcode = '42883';
  end if;

  select proc.prosecdef, proc.proconfig
  into v_relevance_definer, v_relevance_settings
  from pg_catalog.pg_proc as proc where proc.oid = v_relevance;

  if v_relevance_definer then
    raise exception 'المحرك الداخلي صار SECURITY DEFINER. أوقف الترحيل.'
      using errcode = '42501';
  end if;

  if v_relevance_settings is null
     or not exists (
       select 1 from unnest(v_relevance_settings) as setting
       where setting like 'search_path=%'
         and btrim(btrim(substr(setting, length('search_path=') + 1)), '"''') = ''
     ) then
    raise exception 'المحرك الداخلي لا يضبط search_path فارغًا.'
      using errcode = '42501';
  end if;

  v_definition := pg_get_functiondef(v_relevance);
  if position('follow_slice' in v_definition) = 0
     or position('where post.created_at >= now() - interval ''180 days''' in v_definition) = 0 then
    raise exception 'نافذة follow_slice لم تصبح 180 يوماً.'
      using errcode = '42804';
  end if;
  if position('where post.created_at >= now() - interval ''30 days''' in v_definition) > 0 then
    raise exception 'ما زالت نافذة متابعات القديمة (30 يوماً) موجودة.'
      using errcode = '42804';
  end if;

  select exists (
    select 1
    from pg_catalog.pg_proc as proc,
         aclexplode(coalesce(proc.proacl, acldefault('f', proc.proowner))) as acl
    where proc.oid = v_relevance
      and acl.privilege_type = 'EXECUTE'
      and acl.grantee in (
        0,
        (select role.oid from pg_catalog.pg_roles as role where role.rolname = 'anon')
      )
  ) into v_public_or_anon_execute;
  if v_public_or_anon_execute then
    raise exception 'المحرك الداخلي ممنوح لـ PUBLIC أو anon. أوقف الترحيل.'
      using errcode = '42501';
  end if;

  select count(distinct proc.oid)
  into v_authenticated_execute_count
  from pg_catalog.pg_proc as proc,
       aclexplode(coalesce(proc.proacl, acldefault('f', proc.proowner))) as acl
  where proc.oid = v_relevance
    and acl.privilege_type = 'EXECUTE'
    and acl.grantee = (
      select role.oid from pg_catalog.pg_roles as role where role.rolname = 'authenticated'
    );
  if v_authenticated_execute_count <> 1 then
    raise exception 'authenticated لا تملك EXECUTE على المحرك الداخلي (% من 1).', v_authenticated_execute_count
      using errcode = '42501';
  end if;
end $$;

notify pgrst, 'reload schema';
commit;
