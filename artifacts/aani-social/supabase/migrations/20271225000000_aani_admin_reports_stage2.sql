-- =====================================================================
-- 20271225000000 — البلاغات (المرحلة الثانية): قائمة موحّدة لثلاثة مصادر،
-- هوية الهدف، تفاصيل آمنة، وثلاثة قرارات منفصلة مع تدقيق.
--
-- المصادر الحقيقية (لا جداول مكرّرة ولا أعمدة مفترضة):
--   * public.reports        → بلاغات المنشورات والريلز (post_id/reported_user_id).
--   * public.story_reports  → بلاغات القصص (story_id/reported_user_id).
--   * public.user_reports   → بلاغات الحسابات (reported_user_id) من الملف
--                             الشخصي ومشاهد القصص والمحادثات.
--
-- ما يُضاف هنا (إضافي فقط، ولا يعيد إنشاء أي كائن قائم):
--   1. public._aani_admin_report_rows(): صف موحّد لكل بلاغ مع المصدر والنوع
--      والمعرّف الأصلي، وهوية الهدف المستنتجة من علاقة موثوقة وحدها.
--   2. public.aani_admin_list_reports(...): إعادة تعريف القائمة القائمة لتقرأ
--      المصادر الثلاثة (نفس التوقيع ونفس الحقول السابقة + حقول المصدر/الهدف).
--   3. public.aani_admin_report_details(uuid, uuid): الأطراف وروابط الملفات
--      والمعاينة الآمنة وسجل القرارات، مع تدقيق كل عرض.
--   4. public.aani_admin_decide_report(...): ثلاثة قرارات (حذف المحتوى الهدف،
--      تعطيل الحساب الهدف عبر المسار المعتمد، رفض بلا أثر) بسبب إلزامي،
--      وقفل صف واحد، وتدقيق النتيجة دائماً.
--   5. public.aani_admin_resolve_report(...): يبقى كغلاف توافقي يوجّه إلى
--      القرار الجديد، فلا يوجد مسار حسم رابع بلا أثر ولا تدقيق.
--
-- هوية الهدف (بلا تخمين):
--   * منشور/ريل → لا هدف يُثبت إلا بملكية المنشور (posts.user_id) عبر post_id:
--     اختلاف reported_user_id عن صاحب المنشور = «متعارض» وبلا حساب، وغياب المنشور
--     مع reported_user_id = «غير مُتحقَّق» وبلا حساب، فلا يُعطّل حساب بلا ملكية مثبتة.
--   * قصة → تُتحقّق story_id مقابل صاحب القصة (stories.user_id)؛ أي اختلاف
--     يجعل الهدف «غير متاح» ولا يُفتح محتوى.
--   * حساب → reported_user_id مباشرةً.
--   * البلاغ القديم بلا reported_user_id: يُستنتج من صاحب المحتوى عبر post_id
--     فقط، وإلا يبقى الهدف غير متاح (لا حساب مُخترع).
--
-- ملاحظة: حذف المنشور يحذف بلاغه (cascade) في المخطط الإنتاجي، فحالة «المنشور
-- المفقود» هنا حماية احتياطية (صفوف قديمة/مخطّط مصغّر) لا مسار عادي.
--
-- ما لا يمسّه هذا الترحيل: التغذية والريلز والترتيب والخوارزميات، والمحادثة
-- والإشعارات (خارج مسار تقديم البلاغ)، والأدوار والصلاحيات والفصل المالي،
-- ومهلة التنظيف (60 دقيقة). ولا يُحذف أي محتوى غير هدف البلاغ.
-- =====================================================================

begin;

do $$
begin
  if to_regclass('public.reports') is null
     or to_regclass('public.story_reports') is null
     or to_regclass('public.user_reports') is null then
    raise exception 'apply the report tables (20261027000001, 20261117000000, 20261115000000) before 20271225000000';
  end if;
  if to_regclass('public.posts') is null or to_regclass('public.stories') is null
     or to_regclass('public.profiles') is null then
    raise exception 'apply the social features migration (20261025000000) before 20271225000000';
  end if;
  if to_regclass('public.aani_admin_audit_log') is null then
    raise exception 'apply 20271201000001 (admin actions) before 20271225000000';
  end if;
  if to_regprocedure('public._aani_admin_require(text)') is null
     or to_regprocedure('public._aani_admin_write_audit(text, text, uuid, text, text, text, text, boolean)') is null then
    raise exception 'apply 20271201000001 (admin actions) before 20271225000000';
  end if;
  if to_regprocedure('public.aani_admin_suspend_user(uuid, text, timestamptz)') is null then
    raise exception 'apply 20271201000001 (admin actions) before 20271225000000';
  end if;
  if to_regproc('auth.uid') is null then
    raise exception 'auth.uid() is missing: this migration runs inside Supabase, not a bare PostgreSQL';
  end if;

  -- أعمدة الحسم التي يضيفها 20261129155915 (لا تُفترض).
  if not exists (
    select 1 from pg_attribute
    where attrelid = 'public.reports'::regclass and attname = 'details' and not attisdropped
  ) or not exists (
    select 1 from pg_attribute
    where attrelid = 'public.story_reports'::regclass and attname = 'details' and not attisdropped
  ) then
    raise exception 'apply 20261129155915 (admin console) before 20271225000000';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 1) صفوف البلاغات الموحّدة: مصدر + نوع + معرّف أصلي + هوية هدف موثوقة
-- ---------------------------------------------------------------------
-- دالة قرائية (STABLE) بلا أي كتابة: تُستخدم في القائمة والتفاصيل معاً، فلا
-- تتكرّر شروط المصادر الثلاثة في مكانين.
create or replace function public._aani_admin_report_rows()
returns table (
  source text,
  kind text,
  id uuid,
  reason text,
  details text,
  status text,
  created_at timestamptz,
  resolved_at timestamptz,
  resolution text,
  resolution_note text,
  reporter_id uuid,
  reporter_username text,
  reporter_full_name text,
  reporter_avatar_url text,
  target_user_id uuid,
  target_source text,
  target_username text,
  target_full_name text,
  target_avatar_url text,
  target_available boolean,
  target_excerpt text,
  target_content_id uuid,
  content_available boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  -- بلاغات المنشورات والريلز: الهدف من reported_user_id، وإلا من صاحب
  -- المنشور عبر post_id (علاقة موثوقة). وإذا كان المسجّل موجوداً وخالف صاحب
  -- المنشور فلا هدف موثوق: target = NULL وsource = 'mismatch'، فلا يُعرض
  -- حساب مستهدف غير موثوق ولا يُستخدم لتعطيل حساب.
  select
    'reports'::text,
    case
      when coalesce(post.destination, 'feed') = 'reels' or coalesce(post.type, '') = 'reel' then 'reel'
      else 'post'
    end,
    r.id,
    coalesce(r.reason, ''),
    coalesce(r.details, ''),
    r.status,
    r.created_at,
    r.resolved_at,
    r.resolution,
    coalesce(r.resolution_note, ''),
    r.reporter_id,
    reporter.username,
    reporter.full_name,
    reporter.avatar_url,
    rtarget.target_id,
    rtarget.target_source,
    target.username,
    target.full_name,
    target.avatar_url,
    rtarget.target_id is not null,
    -- مقتطف المنشور لا يُقرأ إلا وفق شرط القراءة نفسه (عام أو صاحبه).
    case
      when post.id is null then null
      when coalesce(post.visibility, 'public') = 'public' then left(coalesce(post.content, ''), 160)
      when post.user_id = auth.uid() then left(coalesce(post.content, ''), 160)
      else null
    end,
    post.id,
    post.id is not null
  from public.reports r
  left join public.profiles reporter on reporter.id = r.reporter_id
  left join public.posts post on post.id = r.post_id
  left join lateral (
    select
      -- لا هدف موثوق دون التحقق من ملكية المنشور: منشور مفقود = بلا هدف،
      -- والمسجّل المخالف لصاحبه = بلا هدف كذلك.
      case
        when post.user_id is null then null::uuid
        when r.reported_user_id is not null
             and r.reported_user_id <> post.user_id then null::uuid
        else coalesce(r.reported_user_id, post.user_id)
      end as target_id,
      case
        when post.user_id is null and r.reported_user_id is not null then 'unverified'
        when post.user_id is null then 'missing'
        when r.reported_user_id is not null
             and r.reported_user_id <> post.user_id then 'mismatch'
        when r.reported_user_id is not null then 'reported'
        else 'content_owner'
      end as target_source
  ) as rtarget on true
  left join public.profiles target on target.id = rtarget.target_id

  union all

  -- بلاغات القصص: الهدف هو صاحب القصة نفسه، وأي اختلاف مع reported_user_id
  -- يجعل الهدف غير متاح (لا يُختار حساب آخر).
  select
    'story_reports'::text,
    'story'::text,
    s.id,
    coalesce(s.reason, ''),
    coalesce(s.details, ''),
    s.status,
    s.created_at,
    s.resolved_at,
    s.resolution,
    coalesce(s.resolution_note, ''),
    s.reporter_id,
    reporter.username,
    reporter.full_name,
    reporter.avatar_url,
    case
      when story.user_id is null then null
      when s.reported_user_id is not null and s.reported_user_id <> story.user_id then null
      else story.user_id
    end,
    case
      when story.user_id is null then 'missing'
      when s.reported_user_id is not null and s.reported_user_id <> story.user_id then 'mismatch'
      when s.reported_user_id is null then 'content_owner'
      else 'reported'
    end,
    target.username,
    target.full_name,
    target.avatar_url,
    story.user_id is not null
      and (s.reported_user_id is null or s.reported_user_id = story.user_id),
    null::text,
    story.id,
    story.id is not null
  from public.story_reports s
  left join public.profiles reporter on reporter.id = s.reporter_id
  left join public.stories story on story.id = s.story_id
  left join public.profiles target on target.id = story.user_id

  union all

  -- بلاغات الحسابات: الهدف reported_user_id مباشرةً، ولا محتوى مرتبط بها.
  select
    'user_reports'::text,
    'account'::text,
    u.id,
    coalesce(u.category, 'other'),
    coalesce(u.details, ''),
    u.status,
    u.created_at,
    null::timestamptz,
    null::text,
    ''::text,
    u.reporter_id,
    reporter.username,
    reporter.full_name,
    reporter.avatar_url,
    u.reported_user_id,
    case when u.reported_user_id is null then 'missing' else 'reported' end,
    target.username,
    target.full_name,
    target.avatar_url,
    u.reported_user_id is not null,
    left(coalesce(target.full_name, target.username, ''), 160),
    null::uuid,
    false
  from public.user_reports u
  left join public.profiles reporter on reporter.id = u.reporter_id
  left join public.profiles target on target.id = u.reported_user_id
$$;

revoke all on function public._aani_admin_report_rows() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2) القائمة الموحّدة (إعادة تعريف الدالة القائمة بنفس التوقيع)
-- ---------------------------------------------------------------------
-- الحقول السابقة تبقى بنفس الأسماء (لا تكسر الواجهة أو الاختبار القائم)،
-- وتُضاف: source/kind/target_source/target_available/target_content_id.
create or replace function public.aani_admin_list_reports(
  p_state text,
  p_limit integer,
  p_offset integer,
  p_search text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_state text := case when p_state = 'resolved' then 'resolved' else 'pending' end;
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_like text := case when v_search is null then null else '%' || v_search || '%' end;
  v_total bigint := 0;
  v_rows jsonb := '[]'::jsonb;
begin
  perform public._aani_admin_require('admin.reports.review');

  -- البحث خادمي: السبب والتفاصيل وأسماء المُبلِّغ والهدف.
  select count(*) into v_total
  from public._aani_admin_report_rows() r
  where (case when v_state = 'pending' then r.status = 'pending' else r.status <> 'pending' end)
    and (v_like is null
      or r.reason ilike v_like
      or r.details ilike v_like
      or coalesce(r.reporter_username, '') ilike v_like
      or coalesce(r.reporter_full_name, '') ilike v_like
      or coalesce(r.target_username, '') ilike v_like
      or coalesce(r.target_full_name, '') ilike v_like);

  select coalesce(jsonb_agg(row_to_json(page)::jsonb order by page.created_at desc), '[]'::jsonb)
    into v_rows
  from (
    select
      r.source,
      r.kind,
      r.id,
      r.reason,
      r.details,
      r.status,
      r.created_at,
      r.resolved_at,
      r.resolution,
      r.resolution_note,
      r.reporter_id,
      r.reporter_username,
      r.reporter_full_name,
      r.reporter_avatar_url,
      r.target_user_id,
      r.target_source,
      r.target_available,
      r.target_username,
      r.target_full_name,
      r.target_avatar_url,
      r.target_excerpt,
      r.target_content_id,
      r.content_available
    from public._aani_admin_report_rows() r
    where (case when v_state = 'pending' then r.status = 'pending' else r.status <> 'pending' end)
      and (v_like is null
        or r.reason ilike v_like
        or r.details ilike v_like
        or coalesce(r.reporter_username, '') ilike v_like
        or coalesce(r.reporter_full_name, '') ilike v_like
        or coalesce(r.target_username, '') ilike v_like
        or coalesce(r.target_full_name, '') ilike v_like)
    order by r.created_at desc
    limit v_limit offset v_offset
  ) as page;

  return jsonb_build_object(
    'state', v_state,
    'total', v_total,
    'limit', v_limit,
    'offset', v_offset,
    'rows', v_rows
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 3) تفاصيل البلاغ: الأطراف، الروابط، المعاينة الآمنة، وسجل القرارات
-- ---------------------------------------------------------------------
create or replace function public.aani_admin_report_details(
  p_source text,
  p_report_id uuid
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_source text := case
    when p_source in ('post', 'reports') then 'reports'
    when p_source in ('story', 'story_reports') then 'story_reports'
    when p_source in ('account', 'user_reports') then 'user_reports'
    else null
  end;
  v_target_type text;
  v_row record;
  v_history jsonb := '[]'::jsonb;
  v_preview jsonb := 'null'::jsonb;
  v_target_preview jsonb := 'null'::jsonb;
  v_allowed text[] := array[]::text[];
  v_suspended boolean := false;
  v_post_id uuid;
  v_post_content text;
  v_post_media text;
  v_post_media_count integer;
  v_post_type text;
  v_post_destination text;
  v_post_visibility text;
  v_post_owner uuid;
  v_post_created timestamptz;
  v_story_id uuid;
  v_story_owner uuid;
  v_story_caption text;
  v_story_media text;
  v_story_media_type text;
  v_story_duration integer;
  v_story_close_friends boolean;
  v_story_created timestamptz;
  v_can_view boolean := false;
  v_profile_id uuid;
  v_profile_username text;
  v_profile_full_name text;
  v_profile_avatar text;
  v_profile_city text;
  v_profile_created timestamptz;
  v_profile_deactivated boolean;
begin
  perform public._aani_admin_require('admin.reports.review');

  if v_source is null or p_report_id is null then
    raise exception 'invalid report source' using errcode = '22023';
  end if;

  select * into v_row
  from public._aani_admin_report_rows() r
  where r.source = v_source and r.id = p_report_id;
  if not found then
    raise exception 'report not found' using errcode = 'P0002';
  end if;

  v_target_type := case v_source
    when 'reports' then 'post_report'
    when 'story_reports' then 'story_report'
    else 'account_report'
  end;

  -- القرارات المتاحة بحسب المصدر: الحساب بلا محتوى يُحذف.
  v_allowed := case v_source
    when 'user_reports' then array['suspend_account', 'reject']
    else array['delete_content', 'suspend_account', 'reject']
  end;

  -- ------------------------- معاينة المحتوى -------------------------
  if v_source = 'reports' and v_row.target_content_id is not null then
    select
      p.id, coalesce(p.content, ''), coalesce(p.media_url, (p.media_urls)[1]),
      coalesce(array_length(p.media_urls, 1), case when p.media_url is null then 0 else 1 end),
      coalesce(p.type, 'text'), coalesce(p.destination, 'feed'),
      coalesce(p.visibility, 'public'), p.user_id, p.created_at
      into
      v_post_id, v_post_content, v_post_media, v_post_media_count,
      v_post_type, v_post_destination, v_post_visibility, v_post_owner, v_post_created
    from public.posts p
    where p.id = v_row.target_content_id;

    if v_post_id is not null then
      -- نفس شرط قراءة المنشورات: العام للجميع، والخاص لصاحبه وحده.
      v_can_view := v_post_visibility = 'public' or v_post_owner = auth.uid();
      if v_can_view then
        v_preview := jsonb_build_object(
          'available', true,
          'type', case when v_post_destination = 'reels' or v_post_type = 'reel' then 'reel' else 'post' end,
          'content', left(v_post_content, 600),
          'media_url', v_post_media,
          'media_count', greatest(coalesce(v_post_media_count, 0), 0),
          'post_type', v_post_type,
          'destination', v_post_destination,
          'visibility', v_post_visibility,
          'created_at', v_post_created
        );
      else
        v_preview := jsonb_build_object(
          'available', false,
          'type', 'post',
          'reason', 'منشور بحساب خاص: لا يُفتح لمجرّد وجود بلاغ.'
        );
      end if;
    end if;
  elsif v_source = 'story_reports' and v_row.target_content_id is not null then
    select
      s.id, s.user_id, s.caption, s.media_url, coalesce(s.media_type, 'text'),
      coalesce(s.duration_seconds, 5), coalesce(s.is_close_friends, false), s.created_at
      into
      v_story_id, v_story_owner, v_story_caption, v_story_media, v_story_media_type,
      v_story_duration, v_story_close_friends, v_story_created
    from public.stories s
    where s.id = v_row.target_content_id;

    if v_story_id is not null then
      -- جمهور القصة يُتحقّق بالدالة القائمة نفسها (لا تجاوز بسبب البلاغ).
      if to_regprocedure('public.aani_can_view_story(uuid, uuid)') is null then
        v_can_view := false;
      else
        execute 'select public.aani_can_view_story($1, $2)'
          into v_can_view
          using v_story_id, auth.uid();
      end if;
      v_can_view := coalesce(v_can_view, false) and v_story_owner is not null;
      if v_can_view then
        v_preview := jsonb_build_object(
          'available', true,
          'type', 'story',
          'caption', v_story_caption,
          'media_url', v_story_media,
          'media_type', v_story_media_type,
          'duration_seconds', v_story_duration,
          'close_friends', v_story_close_friends,
          'created_at', v_story_created
        );
      else
        v_preview := jsonb_build_object(
          'available', false,
          'type', 'story',
          'reason', 'القصة خارج جمهورك المسموح: لا تُفتح لمجرّد وجود بلاغ.'
        );
      end if;
    end if;
  elsif v_source = 'user_reports' and v_row.target_user_id is not null then
    select
      p.id, p.username, p.full_name, p.avatar_url, p.city, p.created_at,
      coalesce(p.is_deactivated, false)
      into
      v_profile_id, v_profile_username, v_profile_full_name, v_profile_avatar,
      v_profile_city, v_profile_created, v_profile_deactivated
    from public.profiles p
    where p.id = v_row.target_user_id;

    if v_profile_id is not null then
      v_suspended := public.aani_admin_is_suspended(v_profile_id);
      v_preview := jsonb_build_object(
        'available', true,
        'type', 'account',
        'username', v_profile_username,
        'full_name', v_profile_full_name,
        'avatar_url', v_profile_avatar,
        'city', v_profile_city,
        'created_at', v_profile_created,
        'deactivated', v_profile_deactivated,
        'suspended', coalesce(v_suspended, false)
      );
    end if;
  end if;

  -- معاينة الهدف نفسه (الحساب) لكل بلاغ، بلا بريد ولا هاتف ولا كلمة مرور.
  if v_row.target_user_id is not null then
    v_target_preview := jsonb_build_object(
      'username', v_row.target_username,
      'full_name', v_row.target_full_name,
      'avatar_url', v_row.target_avatar_url,
      'suspended', coalesce(v_suspended, public.aani_admin_is_suspended(v_row.target_user_id)),
      'href', case when v_row.target_username is not null then '/profile/' || v_row.target_user_id else null end
    );
  end if;

  -- ------------------------- سجل القرارات -------------------------
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'action', a.action,
        'decision', case when a.ref_type = 'decision' then a.ref_id else null end,
        'result', a.result,
        'reason', a.reason,
        'outcome_at', a.created_at,
        'admin_username', actor.username,
        'admin_full_name', actor.full_name
      ) order by a.created_at desc
    ),
    '[]'::jsonb
  )
    into v_history
  from public.aani_admin_audit_log a
  left join public.profiles actor on actor.id = a.actor_user_id
  where a.target_id = v_row.id
    and a.target_type in ('post_report', 'story_report', 'account_report', 'report');

  -- كل عرض للتفاصيل يُسجَّل في التدقيق (فعل قرائي لكنه حسّاس).
  perform public._aani_admin_write_audit(
    'view_report_details', v_target_type, v_row.id,
    'reading report details', 'ok', 'report', v_source, true);

  return jsonb_build_object(
    'source', v_source,
    'kind', v_row.kind,
    'report', jsonb_build_object(
      'id', v_row.id,
      'source', v_source,
      'kind', v_row.kind,
      'reason', v_row.reason,
      'details', v_row.details,
      'status', v_row.status,
      'created_at', v_row.created_at,
      'resolved_at', v_row.resolved_at,
      'resolution', v_row.resolution,
      'resolution_note', v_row.resolution_note
    ),
    'reporter', jsonb_build_object(
      'id', v_row.reporter_id,
      'username', v_row.reporter_username,
      'full_name', v_row.reporter_full_name,
      'avatar_url', v_row.reporter_avatar_url,
      'available', v_row.reporter_id is not null,
      'href', case when v_row.reporter_id is not null then '/profile/' || v_row.reporter_id else null end
    ),
    'target', jsonb_build_object(
      'id', v_row.target_user_id,
      'username', v_row.target_username,
      'full_name', v_row.target_full_name,
      'avatar_url', v_row.target_avatar_url,
      'available', coalesce(v_row.target_available, false),
      'source', v_row.target_source,
      'preview', v_target_preview,
      'href', case
        when coalesce(v_row.target_available, false) and v_row.target_user_id is not null
          then '/profile/' || v_row.target_user_id
        else null
      end
    ),
    'content', jsonb_build_object(
      'id', v_row.target_content_id,
      'available', coalesce(v_row.content_available, false),
      'excerpt', v_row.target_excerpt,
      'preview', v_preview
    ),
    'allowed_actions', to_jsonb(v_allowed),
    'history', v_history
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 4) القرار: حذف المحتوى الهدف، تعطيل الحساب الهدف، أو رفض بلا أثر
-- ---------------------------------------------------------------------
create or replace function public.aani_admin_decide_report(
  p_source text,
  p_report_id uuid,
  p_action text,
  p_reason text,
  p_duration_hours integer default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_source text := case
    when p_source in ('post', 'reports') then 'reports'
    when p_source in ('story', 'story_reports') then 'story_reports'
    when p_source in ('account', 'user_reports') then 'user_reports'
    else null
  end;
  v_action text := case
    when p_action in ('delete_content') then 'delete_content'
    when p_action in ('suspend_account') then 'suspend_account'
    when p_action in ('reject', 'rejected') then 'reject'
    else null
  end;
  v_target_type text;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_status text;
  v_content_id uuid;
  v_reported uuid;
  v_target uuid;
  v_post_owner uuid;
  v_story_owner uuid;
  v_target_owner uuid;
  v_decision text;
  v_end_at timestamptz;
  v_suspension jsonb;
  v_updated integer := 0;
begin
  perform public._aani_admin_require('admin.reports.review');

  if v_source is null then
    raise exception 'invalid report source' using errcode = '22023';
  end if;
  if v_action is null then
    raise exception 'invalid decision action' using errcode = '22023';
  end if;
  if v_reason = '' then
    raise exception 'reason required' using errcode = '22023';
  end if;
  if p_duration_hours is not null and (p_duration_hours < 1 or p_duration_hours > 8760) then
    raise exception 'duration must be between 1 and 8760 hours' using errcode = '22023';
  end if;
  if p_report_id is null then
    raise exception 'report id required' using errcode = '22023';
  end if;

  v_target_type := case v_source
    when 'reports' then 'post_report'
    when 'story_reports' then 'story_report'
    else 'account_report'
  end;

  v_end_at := case
    when p_duration_hours is null then null
    else now() + make_interval(hours => p_duration_hours)
  end;

  begin
    -- قفل صف البلاغ: قرار واحد فقط، ولا قرار متزامن ثانٍ.
    if v_source = 'reports' then
      select r.status, r.post_id, r.reported_user_id
        into v_status, v_content_id, v_reported
      from public.reports r
      where r.id = p_report_id
      for update;
    elsif v_source = 'story_reports' then
      select s.status, s.story_id, s.reported_user_id
        into v_status, v_content_id, v_reported
      from public.story_reports s
      where s.id = p_report_id
      for update;
    else
      select u.status, null::uuid, u.reported_user_id
        into v_status, v_content_id, v_reported
      from public.user_reports u
      where u.id = p_report_id
      for update;
    end if;

    if v_status is null then
      perform public._aani_admin_write_audit(
        'decide_report', v_target_type, p_report_id, v_reason, 'error', 'decision', v_action, true);
      return jsonb_build_object(
        'ok', false, 'code', 'not_found', 'action', v_action,
        'error', 'البلاغ غير موجود أو حُسم سابقاً.');
    end if;

    if v_status <> 'pending' then
      perform public._aani_admin_write_audit(
        'decide_report', v_target_type, p_report_id, v_reason, 'error', 'decision', v_action, true);
      return jsonb_build_object(
        'ok', false, 'code', 'already_decided', 'action', v_action, 'status', v_status,
        'error', 'البلاغ محسوم سابقاً؛ لا قرار ثانٍ.');
    end if;

    -- الهدف من علاقة موثوقة وحدها (post/story/reported)، ولا تخمين.
    v_target := public._aani_admin_report_owner(v_source, p_report_id);

    if v_action = 'reject' then
      v_decision := 'rejected';
      if v_source = 'reports' then
        update public.reports
          set status = v_decision, resolution = 'rejected',
              resolution_note = v_reason, resolved_by = auth.uid(), resolved_at = now()
          where id = p_report_id and status = 'pending';
      elsif v_source = 'story_reports' then
        update public.story_reports
          set status = v_decision, resolution = 'rejected',
              resolution_note = v_reason, resolved_by = auth.uid(), resolved_at = now()
          where id = p_report_id and status = 'pending';
      else
        update public.user_reports
          set status = v_decision
          where id = p_report_id and status = 'pending';
      end if;
      get diagnostics v_updated = row_count;

      if v_updated <> 1 then
        perform public._aani_admin_write_audit(
          'decide_report', v_target_type, p_report_id, v_reason, 'error', 'decision', v_action, true);
        return jsonb_build_object(
          'ok', false, 'code', 'already_decided', 'action', v_action,
          'error', 'البلاغ حُسم خلال التنفيذ؛ لا قرار ثانٍ.');
      end if;

    elsif v_action = 'delete_content' then
      if v_source = 'user_reports' or v_content_id is null then
        perform public._aani_admin_write_audit(
          'decide_report', v_target_type, p_report_id, v_reason, 'error', 'decision', v_action, true);
        return jsonb_build_object(
          'ok', false, 'code', 'no_content', 'action', v_action,
          'error', 'بلاغ حساب بلا محتوى؛ القرار المتاح تعطيل الحساب أو الرفض.');
      end if;

      -- تحقّق النوع والملكية قبل الحذف: لا يُحذف إلا المحتوى الهدف نفسه.
      if v_source = 'reports' then
        select p.user_id into v_post_owner from public.posts p where p.id = v_content_id;
        if v_post_owner is null then
          perform public._aani_admin_write_audit(
            'decide_report', v_target_type, p_report_id, v_reason, 'error', 'decision', v_action, true);
          return jsonb_build_object(
            'ok', false, 'code', 'no_content', 'action', v_action,
            'error', 'المحتوى الهدف غير موجود؛ لا حذف.');
        end if;
        if v_reported is not null and v_reported <> v_post_owner then
          perform public._aani_admin_write_audit(
            'decide_report', v_target_type, p_report_id, v_reason, 'error', 'decision', v_action, true);
          return jsonb_build_object(
            'ok', false, 'code', 'target_mismatch', 'action', v_action,
            'error', 'الهدف المسجّل يخالف صاحب المحتوى؛ لا حذف.');
        end if;
      else
        select s.user_id into v_story_owner from public.stories s where s.id = v_content_id;
        if v_story_owner is null then
          perform public._aani_admin_write_audit(
            'decide_report', v_target_type, p_report_id, v_reason, 'error', 'decision', v_action, true);
          return jsonb_build_object(
            'ok', false, 'code', 'no_content', 'action', v_action,
            'error', 'القصة الهدف غير موجودة؛ لا حذف.');
        end if;
        if v_reported is not null and v_reported <> v_story_owner then
          perform public._aani_admin_write_audit(
            'decide_report', v_target_type, p_report_id, v_reason, 'error', 'decision', v_action, true);
          return jsonb_build_object(
            'ok', false, 'code', 'target_mismatch', 'action', v_action,
            'error', 'الهدف المسجّل يخالف صاحب القصة؛ لا حذف.');
          end if;
      end if;

      v_decision := 'resolved';
      if v_source = 'reports' then
        update public.reports
          set status = v_decision, resolution = 'content_deleted',
              resolution_note = v_reason, resolved_by = auth.uid(), resolved_at = now()
          where id = p_report_id and status = 'pending';
      else
        update public.story_reports
          set status = v_decision, resolution = 'content_deleted',
              resolution_note = v_reason, resolved_by = auth.uid(), resolved_at = now()
          where id = p_report_id and status = 'pending';
      end if;
      get diagnostics v_updated = row_count;
      if v_updated <> 1 then
        perform public._aani_admin_write_audit(
          'decide_report', v_target_type, p_report_id, v_reason, 'error', 'decision', v_action, true);
        return jsonb_build_object(
          'ok', false, 'code', 'already_decided', 'action', v_action,
          'error', 'البلاغ حُسم خلال التنفيذ؛ لا قرار ثانٍ.');
      end if;

      -- حذف المحتوى الهدف وحده (لا صفوف أخرى ولا ملفات مشتركة).
      if v_source = 'reports' then
        delete from public.posts where id = v_content_id;
      else
        delete from public.stories where id = v_content_id;
      end if;

    else
      -- تعطيل الحساب الهدف عبر المسار المعتمد وحده (تحقّق الحماية والذات داخله).
      -- هوية هدف موثوقة أولاً: لا تعطيل دون إثبات ملكية المنشور، ولا عند تعارض
      -- المسجّل مع صاحب المحتوى، فلا يُستدعى مسار التعطيل المعتمد في الحالتين،
      -- ويُسجَّل الرفض في التدقيق دون تغيير حالة أي حساب ودون حسم البلاغ.
      if v_source = 'reports' or v_source = 'story_reports' then
        if v_source = 'reports' then
          select p.user_id into v_target_owner from public.posts p where p.id = v_content_id;
        else
          select s.user_id into v_target_owner from public.stories s where s.id = v_content_id;
        end if;

        -- هدف مسجّل ومنشوره غير موجود: الملكية غير مثبتة، فلا تعطيل.
        if v_source = 'reports'
           and v_reported is not null
           and v_target_owner is null then
          perform public._aani_admin_write_audit(
            'decide_report', v_target_type, p_report_id, v_reason, 'error', 'decision', v_action, true);
          return jsonb_build_object(
            'ok', false, 'code', 'target_unverified', 'action', v_action,
            'error', 'المنشور المرتبط غير موجود؛ لا يمكن إثبات ملكية الهدف، فلا تعطيل.');
        end if;

        if v_reported is not null
           and v_target_owner is not null
           and v_reported <> v_target_owner then
          perform public._aani_admin_write_audit(
            'decide_report', v_target_type, p_report_id, v_reason, 'error', 'decision', v_action, true);
          return jsonb_build_object(
            'ok', false, 'code', 'target_mismatch', 'action', v_action,
            'error', 'هدف البلاغ يخالف صاحب المحتوى؛ لا تعطيل لأي حساب.');
        end if;
      end if;

      if v_target is null then
        perform public._aani_admin_write_audit(
          'decide_report', v_target_type, p_report_id, v_reason, 'error', 'decision', v_action, true);
        return jsonb_build_object(
          'ok', false, 'code', 'no_target', 'action', v_action,
          'error', 'لا حساب هدف موثوق؛ لا تعطيل.');
      end if;

      v_suspension := public.aani_admin_suspend_user(v_target, v_reason, v_end_at);
      if (v_suspension ->> 'ok')::boolean is not true then
        perform public._aani_admin_write_audit(
          'decide_report', v_target_type, p_report_id, v_reason, 'error', 'decision', v_action, true);
        return jsonb_build_object(
          'ok', false, 'code', 'suspension_refused', 'action', v_action,
          'error', 'رفض الخادم تعطيل الحساب الهدف.');
      end if;

      v_decision := 'resolved';
      if v_source = 'reports' then
        update public.reports
          set status = v_decision, resolution = 'account_suspended',
              resolution_note = v_reason, resolved_by = auth.uid(), resolved_at = now()
          where id = p_report_id and status = 'pending';
      elsif v_source = 'story_reports' then
        update public.story_reports
          set status = v_decision, resolution = 'account_suspended',
              resolution_note = v_reason, resolved_by = auth.uid(), resolved_at = now()
          where id = p_report_id and status = 'pending';
      else
        update public.user_reports
          set status = v_decision
          where id = p_report_id and status = 'pending';
      end if;
      get diagnostics v_updated = row_count;
      if v_updated <> 1 then
        perform public._aani_admin_write_audit(
          'decide_report', v_target_type, p_report_id, v_reason, 'error', 'decision', v_action, true);
        return jsonb_build_object(
          'ok', false, 'code', 'already_decided', 'action', v_action,
          'error', 'البلاغ حُسم خلال التنفيذ؛ لا قرار ثانٍ.');
      end if;
    end if;

    -- التدقيق داخل المعاملة نفسها: الفعل المنفّذ في ref_id، والنتيجة والفاعل.
    perform public._aani_admin_write_audit(
      'decide_report', v_target_type, p_report_id, v_reason, 'ok', 'decision', v_action, true);

    return jsonb_build_object(
      'ok', true,
      'source', v_source,
      'kind', case v_source when 'reports' then 'post' when 'story_reports' then 'story' else 'account' end,
      'report_id', p_report_id,
      'action', v_action,
      'decision', v_decision,
      'target_user_id', v_target,
      'content_id', case when v_action = 'delete_content' then v_content_id else null end,
      'suspended', v_action = 'suspend_account'
    );
  exception
    when others then
      -- فشل التنفيذ يُسجَّل كذلك، والصفوف تُرجَع (لا نجاح جزئي).
      perform public._aani_admin_write_audit(
        'decide_report', v_target_type, p_report_id, v_reason, 'error', 'decision', v_action, true);
      return jsonb_build_object(
        'ok', false, 'code', 'failed', 'action', v_action,
        'error', sqlerrm);
  end;
end;
$$;

-- ---------------------------------------------------------------------
-- 5) الغلاف التوافقي للدالة القديمة: يوجّه إلى القرار الجديد وحده
-- ---------------------------------------------------------------------
create or replace function public.aani_admin_resolve_report(
  p_kind text,
  p_report_id uuid,
  p_decision text,
  p_note text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_action text := case p_decision
    when 'resolved' then 'delete_content'
    when 'rejected' then 'reject'
    else null
  end;
  v_result jsonb;
begin
  if v_action is null then
    raise exception 'invalid decision' using errcode = '22023';
  end if;

  v_result := public.aani_admin_decide_report(
    case when p_kind = 'story' then 'story' else 'post' end,
    p_report_id, v_action, p_note, null);

  if (v_result ->> 'ok')::boolean is not true then
    return v_result;
  end if;

  return jsonb_build_object(
    'ok', true,
    'kind', case when p_kind = 'story' then 'story' else 'post' end,
    'decision', p_decision,
    'report_id', p_report_id
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 6) هوية الهدف (دالة مساعدة داخلية، لا تُستدعى من العميل)
-- ---------------------------------------------------------------------
create or replace function public._aani_admin_report_owner(p_source text, p_report_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
begin
  if p_source = 'user_reports' then
    select u.reported_user_id into v_owner
    from public.user_reports u
    where u.id = p_report_id;
    return v_owner;
  elsif p_source = 'story_reports' then
    select case
        when story.user_id is null then null
        when s.reported_user_id is not null and s.reported_user_id <> story.user_id then null
        else story.user_id
      end
      into v_owner
    from public.story_reports s
    left join public.stories story on story.id = s.story_id
    where s.id = p_report_id;
    return v_owner;
  elsif p_source = 'reports' then
    -- لا هدف موثوق دون التحقق من ملكية المنشور: منشور مفقود = لا هدف، والمسجّل
    -- المخالف لصاحب المنشور = لا هدف، فلا يُستخدم reported_user_id وحده لتعطيل.
    select case
        when post.user_id is null then null
        when r.reported_user_id is not null
             and r.reported_user_id <> post.user_id then null
        else coalesce(r.reported_user_id, post.user_id)
      end
      into v_owner
    from public.reports r
    left join public.posts post on post.id = r.post_id
    where r.id = p_report_id;
    return v_owner;
  end if;
  return null;
end;
$$;

revoke all on function public._aani_admin_report_owner(text, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 7) الصلاحيات: الدوال العامة لـ authenticated وحدها، والمساعدة داخلية
-- ---------------------------------------------------------------------
revoke all on function public.aani_admin_list_reports(text, integer, integer, text) from public, anon;
grant execute on function public.aani_admin_list_reports(text, integer, integer, text) to authenticated;

revoke all on function public.aani_admin_report_details(text, uuid) from public, anon;
grant execute on function public.aani_admin_report_details(text, uuid) to authenticated;

revoke all on function public.aani_admin_decide_report(text, uuid, text, text, integer) from public, anon;
grant execute on function public.aani_admin_decide_report(text, uuid, text, text, integer) to authenticated;

revoke all on function public.aani_admin_resolve_report(text, uuid, text, text) from public, anon;
grant execute on function public.aani_admin_resolve_report(text, uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- 8) تحقق داخلي: العقد (definer/volatile/بحث_path) والصلاحيات
-- ---------------------------------------------------------------------
do $$
declare
  v_proc record;
begin
  select proc.prosecdef, proc.provolatile, proc.prorettype, proc.proconfig
    into v_proc
  from pg_proc as proc
  where proc.oid = to_regprocedure('public.aani_admin_list_reports(text, integer, integer, text)');
  if v_proc.prosecdef is not true or v_proc.provolatile <> 's' then
    raise exception 'ASSERT: aani_admin_list_reports must be definer and stable';
  end if;
  if v_proc.proconfig is null
     or not (array_to_string(v_proc.proconfig, ',') ~ '^search_path=(""|)$') then
    raise exception 'ASSERT: aani_admin_list_reports must pin search_path';
  end if;

  select proc.prosecdef, proc.provolatile, proc.proconfig
    into v_proc
  from pg_proc as proc
  where proc.oid = to_regprocedure('public.aani_admin_decide_report(text, uuid, text, text, integer)');
  if v_proc.prosecdef is not true or v_proc.provolatile <> 'v' then
    raise exception 'ASSERT: aani_admin_decide_report must be definer and volatile';
  end if;
  if v_proc.proconfig is null
     or not (array_to_string(v_proc.proconfig, ',') ~ '^search_path=(""|)$') then
    raise exception 'ASSERT: aani_admin_decide_report must pin search_path';
  end if;

  if has_function_privilege('anon', 'public.aani_admin_report_details(text, uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'public.aani_admin_decide_report(text, uuid, text, text, integer)', 'EXECUTE')
     or has_function_privilege('anon', 'public._aani_admin_report_rows()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public._aani_admin_report_rows()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public._aani_admin_report_owner(text, uuid)', 'EXECUTE') then
    raise exception 'ASSERT: internal or anonymous access to the report functions';
  end if;
end
$$;

notify pgrst, 'reload schema';

commit;
