-- ترحيل: تبويب «الاقتراحات» في شاشة الإشعارات — دالة اقتراحات المستخدمين.
--
-- محفوظ في المستودع فقط، ولم يُطبَّق على الإنتاج. آمن للتكرار.
--
-- الدالة public.aani_get_user_suggestions(p_limit, p_offset, p_seed):
--   * الهوية من auth.uid() وحدها؛ لا تُقبل user_id من الوسائط إطلاقاً.
--   * تُرجع حقول الاقتراح المحددة فقط: ملف عام (username, full_name,
--     display_name, avatar_url, is_private) + حقول الاقتراح
--     (follows_me, mutual_count, reason, reason_name). لا تُرجع صفوف
--     user_blocks ولا قوائم متابعة خامة.
--   * تستبعد: المستخدم نفسه، الحسابات المعطّلة، من أتابعهم، طلبات المتابعة
--     المعلّقة التي أرسلتها، والحظر في أي اتجاه (blocked_id أو blocked_user_id).
--   * مجموعتان: Social (رابط اجتماعي واحد على الأقل) ثم Discovery.
--     الترتيب: Social تنازلياً حسب mutual_count ثم قيمة md5 ثابتة، والدمج 2:1
--     (مرشحان Social ثم مرشح Discovery) عبر row_number() وترتيب نهائي ثابت
--     قبل LIMIT/OFFSET — فالصفحات مستقرة ولا تتكرر عند ثبات seed.
--
-- SECURITY DEFINER بمبرر محدد: حساب المتابعات والمرشحين يحتاج قراءة صفوف
-- العلاقات (follows) بين مستخدمين آخرين، وسياسات RLS الحالية لا تمنحها
-- للمستدعي. لذلك:
--   * التحقق من auth.uid() داخل الدالة ورفض الطلب بلا جلسة.
--   * SET search_path = '' وكل الجداول مؤهلة (public.*).
--   * لا وسيط هوية، ولا مخرجات إلا الحقول المذكورة.
--   * سحب EXECUTE من PUBLIC و anon، ومنحه إلى authenticated فقط.
--   * SECURITY DEFINER لا يتجاوز RLS صاحب الجداول فحسب؛ مخرجات الدالة محددة
--     بقائمة returns table، فلا تُسرَّب علاقات خامة.
--
-- الأداء: قراءة follows تستخدم الفهارس القائمة
--   follows_pkey (follower_id, following_id) و follows_following_idx
--   (following_id, follower_id). استبعاد الحظر يستخدم user_blocks_pkey
--   (blocker_id, blocked_id) و aani_user_blocks_blocked_user_idx
--   (blocked_user_id, blocker_id). لا فهرس جديد هنا: لم يثبت بالقياس على
--   بيانات اختبار أن أحدهما لزم، ولا يُضاف فهرس مكرر بلا دليل.
begin;

create or replace function public.aani_get_user_suggestions(
  p_limit integer default 20,
  p_offset integer default 0,
  p_seed text default ''
)
returns table (
  id uuid,
  username text,
  full_name text,
  display_name text,
  avatar_url text,
  is_private boolean,
  follows_me boolean,
  mutual_count integer,
  reason text,
  reason_name text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_limit integer := greatest(1, least(coalesce(p_limit, 20), 50));
  v_offset integer := greatest(0, coalesce(p_offset, 0));
  v_seed text := coalesce(p_seed, '');
begin
  -- بلا جلسة مصادقة لا اقتراحات: لا هوية بديلة من الوسائط.
  if v_user_id is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;

  return query
  with
  -- من أتابعهم (أصدقائي) ومن يتابعني (دائرتي)، من الجدول نفسه.
  my_following as (
    select f.following_id as user_id
    from public.follows as f
    where f.follower_id = v_user_id
  ),
  my_followers as (
    select f.follower_id as user_id
    from public.follows as f
    where f.following_id = v_user_id
  ),
  -- أصدقاء الأصدقاء: من يتابعه من أتابعهم (بلا المستخدم نفسه وبلا من أتابعه
  -- بالفعل — الاستبعاد النهائي في eligible).
  friend_of_friend as (
    select
      graph.following_id as candidate_id,
      graph.follower_id as via_id
    from my_following as mine
    join public.follows as graph
      on graph.follower_id = mine.user_id
  ),
  -- صلة المتابعين: من يتابعه شخص من دائرتي.
  follower_connection as (
    select
      graph.following_id as candidate_id,
      graph.follower_id as via_id
    from my_followers as mine
    join public.follows as graph
      on graph.follower_id = mine.user_id
  ),
  -- اتحاد المسارين بلا تكرار للرابط نفسه (candidate_id, via_id)، ثم عدد
  -- الروابط المشتركة DISTINCT لكل مرشح — الرابط المتداخل عبر المسارين
  -- يُحسب مرة واحدة.
  social_links as (
    select link.candidate_id, link.via_id
    from friend_of_friend as link
    union
    select link.candidate_id, link.via_id
    from follower_connection as link
  ),
  social_counts as (
    select
      link.candidate_id,
      count(distinct link.via_id)::integer as mutual_count,
      exists (
        select 1 from friend_of_friend as fof
        where fof.candidate_id = link.candidate_id
      ) as from_friend_of_friend
    from social_links as link
    group by link.candidate_id
  ),
  -- المرشحون المؤهلون: ملف عام فقط، بلا الحساب الحالي، بلا تعطيل، بلا متابعة
  -- حالية، بلا طلب معلّق أرسلته، وبلا حظر في أي اتجاه.
  eligible as (
    select
      p.id,
      p.username,
      coalesce(p.full_name, '') as full_name,
      coalesce(p.display_name, p.full_name, '') as display_name,
      p.avatar_url,
      coalesce(p.is_private, false) as is_private,
      exists (
        select 1
        from public.follows as back
        where back.follower_id = p.id
          and back.following_id = v_user_id
      ) as follows_me
    from public.profiles as p
    where p.id <> v_user_id
      and p.is_deactivated = false
      and not exists (
        select 1
        from public.follows as existing
        where existing.follower_id = v_user_id
          and existing.following_id = p.id
      )
      and not exists (
        select 1
        from public.follow_requests as pending
        where pending.requester_id = v_user_id
          and pending.recipient_id = p.id
      )
      -- حظر في أي اتجاه، مع فحص العمودين معاً (blocked_id وblocked_user_id)
      -- بلا COALESCE يُسقط أحد الاحتمالين.
      and not exists (
        select 1
        from public.user_blocks as b
        where
          (
            b.blocker_id = v_user_id
            and (
              b.blocked_id = p.id
              or b.blocked_user_id = p.id
            )
          )
          or
          (
            b.blocker_id = p.id
            and (
              b.blocked_id = v_user_id
              or b.blocked_user_id = v_user_id
            )
          )
      )
  ),
  -- Social: المرشحون الذين لهم رابط اجتماعي واحد على الأقل.
  social_ranked as (
    select
      eligible.id,
      eligible.username,
      eligible.full_name,
      eligible.display_name,
      eligible.avatar_url,
      eligible.is_private,
      eligible.follows_me,
      counts.mutual_count,
      case
        when counts.from_friend_of_friend then 'mutual'
        else 'follower_connection'
      end as reason,
      row_number() over (
        order by
          counts.mutual_count desc,
          md5(v_user_id::text || eligible.id::text || v_seed),
          eligible.id
      ) as rn
    from eligible
    join social_counts as counts on counts.candidate_id = eligible.id
  ),
  -- Discovery: مرشحون بلا أي رابط مشترك، بترتيب مشتق من seed.
  discovery_ranked as (
    select
      eligible.id,
      eligible.username,
      eligible.full_name,
      eligible.display_name,
      eligible.avatar_url,
      eligible.is_private,
      eligible.follows_me,
      0::integer as mutual_count,
      'discovery'::text as reason,
      row_number() over (
        order by
          md5(v_user_id::text || eligible.id::text || v_seed),
          eligible.id
      ) as rn
    from eligible
    where not exists (
      select 1 from social_counts as counts
      where counts.candidate_id = eligible.id
    )
  ),
  -- الدمج 2:1: كل دورة Social من عنصرين ثم Discovery من عنصر واحد.
  -- bucket مشترك، ثم side (0 = Social) وslot (0/1) وid للترتيب الثابت.
  mixed as (
    select
      ranked.*,
      (ranked.rn - 1) / 2 as bucket,
      0::integer as side,
      (ranked.rn - 1) % 2 as slot
    from social_ranked as ranked
    union all
    select
      ranked.*,
      ranked.rn - 1 as bucket,
      1::integer as side,
      0::integer as slot
    from discovery_ranked as ranked
  ),
  ordered as (
    select
      mixed.*,
      row_number() over (
        order by mixed.bucket, mixed.side, mixed.slot, mixed.id
      ) as position
    from mixed
  )
  select
    ordered.id,
    ordered.username,
    ordered.full_name,
    ordered.display_name,
    ordered.avatar_url,
    ordered.is_private,
    ordered.follows_me,
    ordered.mutual_count,
    ordered.reason,
    (case ordered.reason
      when 'mutual' then 'لديكم أصدقاء مشتركون'
      when 'follower_connection' then 'يتابعه شخص من دائرتك'
      else 'حساب مقترح لك'
    end)::text as reason_name
  from ordered
  order by ordered.position
  limit v_limit
  offset v_offset;
end;
$$;

revoke all on function public.aani_get_user_suggestions(integer, integer, text) from public;
revoke all on function public.aani_get_user_suggestions(integer, integer, text) from anon;
grant execute on function public.aani_get_user_suggestions(integer, integer, text) to authenticated;

notify pgrst, 'reload schema';

commit;

-- =====================================================================
-- تحقق يدوي بعد التطبيق (ليس جزءاً من الترحيل)
-- =====================================================================
-- 1) صلاحيات الدالة: definer، search_path مغلق، ومنح authenticated فقط
--    select p.proname, p.prosecdef, p.proconfig, p.proacl
--    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--    where n.nspname = 'public' and p.proname = 'aani_get_user_suggestions';
--
-- 2) خطة الاستعلام الفعلية (بيانات اختبار، لا الإنتاج):
--    explain (analyze, buffers)
--    select * from public.aani_get_user_suggestions(20, 0, 'seed');
--    أضف فهرساً فقط إذا أظهرت الخطة مسحاً كاملاً مكلفاً على follows أو
--    user_blocks لا يخدمه فهرس قائم.
--
-- 3) ثبات الصفحات: نفس p_seed مع p_offset 0 ثم 20 لا يعيد معرّفاً مرتين:
--    select id from public.aani_get_user_suggestions(20, 0, 'seed')
--    intersect
--    select id from public.aani_get_user_suggestions(20, 20, 'seed');
--    -- المتوقع: صفر صفوف
