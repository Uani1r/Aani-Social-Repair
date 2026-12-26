-- إضافة حالة التوثيق الحقيقية (profiles.is_verified) إلى نتائج RPC لوحة الإدارة
-- التي تعرض أشخاصاً حقيقيين، حتى تُعرض شارة التوثيق الموحّدة بجانب أسمائهم.
-- لا عمود جديد ولا مصدر توثيق بديل؛ نفس التواقيع فتُستبدل الدوال فقط.
begin;

-- 1) قائمة المنشورات: author_is_verified + admin_is_verified في التوصية
create or replace function public.aani_admin_list_posts(
  p_search text default null,
  p_limit integer default 20,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_search text := lower(btrim(coalesce(p_search, '')));
  v_total bigint;
  v_rows jsonb;
begin
  perform public._aani_admin_require('admin.posts.recommend');

  select count(*) into v_total
  from public.posts p
  join public.profiles a on a.id = p.user_id
  where v_search = ''
     or position(v_search in lower(coalesce(p.content, ''))) > 0
     or position(v_search in lower(coalesce(a.username, ''))) > 0
     or position(v_search in lower(coalesce(a.full_name, ''))) > 0;

  select coalesce(jsonb_agg(page.row_json order by page.created_at desc), '[]'::jsonb)
    into v_rows
  from (
    select
      jsonb_build_object(
        'id', p.id,
        'user_id', p.user_id,
        'author_username', a.username,
        'author_full_name', a.full_name,
        'author_avatar_url', a.avatar_url,
        'author_is_verified', coalesce(a.is_verified, false),
        'content', p.content,
        'post_type', p.type,
        'destination', p.destination,
        'visibility', p.visibility,
        'media_url', coalesce(p.media_url, (p.media_urls)[1]),
        'created_at', p.created_at,
        'recommendation', case when r.post_id is null then null else jsonb_build_object(
          'state', r.state,
          'priority', r.priority,
          'reason', r.reason,
          'promoted_until', r.promoted_until,
          'admin_username', ad.username,
          'admin_full_name', ad.full_name,
          'admin_is_verified', coalesce(ad.is_verified, false)
        ) end
      ) as row_json,
      p.created_at
    from public.posts p
    join public.profiles a on a.id = p.user_id
    left join public.aani_admin_post_recommendations r
      on r.post_id = p.id
     and r.state = 'recommended'
     and (r.promoted_until is null or r.promoted_until > now())
    left join public.profiles ad on ad.id = r.admin_id
    where v_search = ''
       or position(v_search in lower(coalesce(p.content, ''))) > 0
       or position(v_search in lower(coalesce(a.username, ''))) > 0
       or position(v_search in lower(coalesce(a.full_name, ''))) > 0
    order by p.created_at desc
    limit v_limit offset v_offset
  ) as page;

  return jsonb_build_object(
    'total', v_total,
    'limit', v_limit,
    'offset', v_offset,
    'rows', v_rows
  );
end;
$$;

-- 2) سجل التدقيق: actor_is_verified و target_is_verified
create or replace function public.aani_admin_read_audit_page(
  p_limit integer,
  p_offset integer,
  p_filter text,
  p_search text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_filter text := case when p_filter in ('moderation', 'permissions', 'promotion') then p_filter else 'all' end;
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_like text := case when v_search is null then null else '%' || v_search || '%' end;
  v_where text;
  v_total bigint := 0;
  v_rows jsonb := '[]'::jsonb;
begin
  perform public._aani_admin_require('admin.audit.read');

  v_where := case v_filter
    when 'moderation' then
      '(a.action like ''%suspend%'' or a.action like ''%reinstate%'' or a.action like ''%ban%'''
      || ' or a.action like ''%delete%'' or a.action like ''%appeal%'' or a.action like ''%content%'''
      || ' or a.action like ''%report%'')'
    when 'permissions' then
      '(a.action like ''%permission%'' or a.action like ''%role%'' or a.action like ''%delegat%'')'
    when 'promotion' then
      '(a.action like ''%recommend%'' or a.action like ''%promot%'')'
    else 'true'
  end;

  v_where := v_where || format($f$ and (%L is null
      or a.action ilike %L
      or coalesce(a.reason, '') ilike %L
      or coalesce(actor.username, '') ilike %L
      or coalesce(actor.full_name, '') ilike %L
      or coalesce(target.username, '') ilike %L
      or coalesce(target.full_name, '') ilike %L)$f$,
    v_like, v_like, v_like, v_like, v_like, v_like, v_like);

  execute format($q$
    select count(*)
    from public.aani_admin_audit_log a
    left join public.profiles actor on actor.id = a.actor_user_id
    left join public.profiles target on target.id = a.target_id and a.target_type in ('user', 'profile')
    where %s
  $q$, v_where) into v_total;

  execute format($q$
    select coalesce(jsonb_agg(row_to_json(page)::jsonb order by page.created_at desc), '[]'::jsonb)
    from (
      select
        a.id,
        a.action,
        a.target_type,
        a.target_id,
        a.reason,
        a.result,
        a.ref_type,
        a.ref_id,
        a.sensitive,
        a.created_at,
        a.actor_user_id,
        actor.username as actor_username,
        actor.full_name as actor_full_name,
        coalesce(actor.is_verified, false) as actor_is_verified,
        target.username as target_username,
        target.full_name as target_full_name,
        coalesce(target.is_verified, false) as target_is_verified
      from public.aani_admin_audit_log a
      left join public.profiles actor on actor.id = a.actor_user_id
      left join public.profiles target on target.id = a.target_id and a.target_type in ('user', 'profile')
      where %s
      order by a.created_at desc
      limit %s offset %s
    ) as page
  $q$, v_where, v_limit, v_offset) into v_rows;

  return jsonb_build_object('filter', v_filter, 'total', v_total, 'limit', v_limit, 'offset', v_offset, 'rows', v_rows);
end;
$$;

-- 3) خيوط الطعون: is_verified
create or replace function public.aani_admin_list_appeal_threads(
  p_search text,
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
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_total bigint := 0;
  v_rows jsonb := '[]'::jsonb;
begin
  perform public._aani_admin_require('admin.users.suspend');

  select count(*) into v_total
  from public.aani_admin_appeals a
  join public.profiles p on p.id = a.user_id
  where v_search is null
     or p.username ilike '%' || v_search || '%'
     or p.full_name ilike '%' || v_search || '%';

  select coalesce(jsonb_agg(row_to_json(page)::jsonb order by page.created_at desc), '[]'::jsonb)
    into v_rows
  from (
    select
      a.id,
      a.status,
      a.reason as appeal_reason,
      a.notes,
      a.created_at,
      a.suspension_id,
      s.reason as suspension_reason,
      s.end_at as suspension_end_at,
      p.id as user_id,
      p.username,
      p.full_name,
      p.avatar_url,
      coalesce(p.is_verified, false) as is_verified,
      (
        select m.body from public.aani_admin_appeal_messages m
        where m.appeal_id = a.id
        order by m.created_at desc
        limit 1
      ) as last_message,
      (
        select count(*) from public.aani_admin_appeal_messages m where m.appeal_id = a.id
      ) as message_count
    from public.aani_admin_appeals a
    join public.profiles p on p.id = a.user_id
    left join public.aani_admin_suspensions s on s.id = a.suspension_id
    where v_search is null
       or p.username ilike '%' || v_search || '%'
       or p.full_name ilike '%' || v_search || '%'
    order by a.created_at desc
    limit v_limit offset v_offset
  ) as page;

  return jsonb_build_object('total', v_total, 'limit', v_limit, 'offset', v_offset, 'rows', v_rows);
end;
$$;

-- 4) قائمة البلاغات الموحّدة: reporter_is_verified و target_is_verified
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
      coalesce(rep.is_verified, false) as reporter_is_verified,
      r.target_user_id,
      r.target_source,
      r.target_available,
      r.target_username,
      r.target_full_name,
      r.target_avatar_url,
      coalesce(tgt.is_verified, false) as target_is_verified,
      r.target_excerpt,
      r.target_content_id,
      r.content_available,
      r.target_comment_id,
      r.target_post_id
    from public._aani_admin_report_rows() r
    left join public.profiles rep on rep.id = r.reporter_id
    left join public.profiles tgt on tgt.id = r.target_user_id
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

-- 5) قائمة بلاغات الرسائل: is_verified داخل reporter و reported
create or replace function public.aani_admin_message_review_queue(
  p_search text,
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
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_like text := case
    when nullif(btrim(coalesce(p_search, '')), '') is null then null
    else '%' || btrim(p_search) || '%'
  end;
  v_total bigint := 0;
  v_rows jsonb := '[]'::jsonb;
begin
  perform public._aani_admin_require('admin.messages.review');

  if to_regclass('public.message_reports') is null then
    return jsonb_build_object('enabled', false, 'total', 0, 'limit', v_limit, 'offset', v_offset, 'rows', '[]'::jsonb);
  end if;

  select count(*) into v_total
  from public.message_reports r
  join public.profiles reporter on reporter.id = r.reporter_id
  join public.profiles reported on reported.id = r.reported_user_id
  where r.status in ('pending', 'reviewing')
    and (v_like is null
      or coalesce(reporter.username, '') ilike v_like
      or coalesce(reporter.full_name, '') ilike v_like
      or coalesce(reported.username, '') ilike v_like
      or coalesce(reported.full_name, '') ilike v_like);

  select coalesce(jsonb_agg(row_to_json(page)::jsonb order by page.created_at desc), '[]'::jsonb)
    into v_rows
  from (
    select
      r.id,
      r.id as report_id,
      r.message_id,
      r.category,
      r.details,
      r.status,
      r.created_at,
      jsonb_build_object(
        'id', reporter.id,
        'username', reporter.username,
        'full_name', reporter.full_name,
        'avatar_url', reporter.avatar_url,
        'is_verified', coalesce(reporter.is_verified, false)
      ) as reporter,
      jsonb_build_object(
        'id', reported.id,
        'username', reported.username,
        'full_name', reported.full_name,
        'avatar_url', reported.avatar_url,
        'is_verified', coalesce(reported.is_verified, false)
      ) as reported
    from public.message_reports r
    join public.profiles reporter on reporter.id = r.reporter_id
    join public.profiles reported on reported.id = r.reported_user_id
    where r.status in ('pending', 'reviewing')
      and (v_like is null
        or coalesce(reporter.username, '') ilike v_like
        or coalesce(reporter.full_name, '') ilike v_like
        or coalesce(reported.username, '') ilike v_like
        or coalesce(reported.full_name, '') ilike v_like)
    order by r.created_at desc
    limit v_limit offset v_offset
  ) as page;

  return jsonb_build_object(
    'enabled', true,
    'total', v_total,
    'limit', v_limit,
    'offset', v_offset,
    'rows', v_rows
  );
end;
$$;

-- 6) بلاغات المشاكل: isVerified داخل reporter
create or replace function public.aani_admin_problem_reports(
  p_search text default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 50), 100));
  v_offset integer := greatest(0, coalesce(p_offset, 0));
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_total bigint := 0;
  v_rows jsonb := '[]'::jsonb;
begin
  perform public._aani_admin_require('admin.problem_reports.read');

  select count(*) into v_total
  from public.aani_problem_reports r
  left join public.profiles p on p.id = r.user_id
  where v_search is null
     or r.description ilike '%' || v_search || '%'
     or coalesce(p.username, '') ilike '%' || v_search || '%'
     or coalesce(p.full_name, '') ilike '%' || v_search || '%';

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', row.id,
      'description', row.description,
      'imagePath', row.image_path,
      'status', row.status,
      'createdAt', row.created_at,
      'reporter', jsonb_build_object(
        'userId', row.user_id,
        'fullName', row.full_name,
        'username', row.username,
        'avatarUrl', row.avatar_url,
        'isVerified', coalesce(row.is_verified, false)
      )
    ) order by row.created_at desc
  ), '[]'::jsonb)
  into v_rows
  from (
    select r.id, r.description, r.image_path, r.status, r.created_at, r.user_id,
           p.full_name, p.username, p.avatar_url, p.is_verified
    from public.aani_problem_reports r
    left join public.profiles p on p.id = r.user_id
    where v_search is null
       or r.description ilike '%' || v_search || '%'
       or coalesce(p.username, '') ilike '%' || v_search || '%'
       or coalesce(p.full_name, '') ilike '%' || v_search || '%'
    order by r.created_at desc
    limit v_limit offset v_offset
  ) as row;

  return jsonb_build_object(
    'total', v_total,
    'rows', v_rows,
    'limit', v_limit,
    'offset', v_offset
  );
end;
$$;

-- 7) تفاصيل المستخدم: verified من profiles.is_verified الحقيقي (وليس null)
create or replace function public.aani_admin_user_details(p_user_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_profile jsonb;
  v_auth jsonb;
  v_devices jsonb := '[]'::jsonb;
  v_suspension jsonb;
  v_last_suspension jsonb;
  v_state text;
begin
  perform public._aani_admin_require('admin.users.manage');

  select to_jsonb(p) into v_profile from public.profiles p where p.id = p_user_id;
  if v_profile is null then
    raise exception 'user not found' using errcode = 'P0002';
  end if;

  -- بريد/هاتف/آخر دخول من auth.users عبر to_jsonb: لا يُقرأ الجدول من العميل،
  -- ولا يفشل إن غاب عمود في بيئة اختبار.
  select to_jsonb(u) into v_auth from auth.users u where u.id = p_user_id;

  if to_regclass('public.device_tokens') is not null then
    execute $q$
      select coalesce(jsonb_agg(jsonb_build_object(
        'platform', d.platform,
        'device_name', d.device_name,
        'installation_id', d.installation_id,
        'last_seen_at', d.last_seen_at,
        'revoked', d.revoked_at is not null
      ) order by d.last_seen_at desc), '[]'::jsonb)
      from public.device_tokens d
      where d.user_id = $1
    $q$ into v_devices using p_user_id;
  end if;

  -- التعطيل الفعّال وحده (دائم، أو مؤقت لم ينتهِ). التعطيل المنتهي يُعرض في
  -- lastSuspension بحالته 'expired' ولا يُقرأ كتعطيل قائم.
  select to_jsonb(s) into v_suspension
  from public.aani_admin_suspensions s
  where s.user_id = p_user_id
    and s.state = 'active'
    and (s.end_at is null or s.end_at > now())
  order by s.start_at desc
  limit 1;

  select to_jsonb(s) into v_last_suspension
  from public.aani_admin_suspensions s
  where s.user_id = p_user_id
  order by s.start_at desc
  limit 1;

  v_state := public.aani_admin_effective_suspension_state(p_user_id);

  perform public._aani_admin_write_audit(
    'view_user_details', 'user', p_user_id,
    'admin viewed the allowed account fields', 'ok', 'user_details', null, true);

  return jsonb_build_object(
    'id', p_user_id,
    'username', v_profile ->> 'username',
    'fullName', v_profile ->> 'full_name',
    'avatarUrl', v_profile ->> 'avatar_url',
    'email', v_auth ->> 'email',
    'phone', nullif(v_auth ->> 'phone', ''),
    'birthDate', v_profile ->> 'birth_date',
    'createdAt', v_profile ->> 'created_at',
    'city', v_profile ->> 'city',
    'location', v_profile ->> 'location',
    'country', null,
    'lastSignInAt', nullif(v_auth ->> 'last_sign_in_at', ''),
    'ipAddress', null,
    'devices', v_devices,
    'suspension', v_suspension,
    'lastSuspension', v_last_suspension,
    'suspended', v_suspension is not null,
    'suspensionState', v_state,
    'isDeactivated', (v_profile ->> 'is_deactivated') = 'true',
    -- المصدر الحقيقي للتوثيق: profiles.is_verified؛ غير الموثّق يعيد false لا null.
    'verified', coalesce((v_profile ->> 'is_verified') = 'true', false)
  );
end;
$$;

revoke all on function public.aani_admin_user_details(uuid) from public, anon;
grant execute on function public.aani_admin_user_details(uuid) to authenticated;

-- 8) بحث حسابات الأدوار والصلاحيات: is_verified من profiles.is_verified الحقيقي
create or replace function public.aani_admin_search_permission_accounts(
  p_search text,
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
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_total bigint := 0;
  v_rows jsonb := '[]'::jsonb;
begin
  perform public._aani_admin_require('admin.roles.delegate');

  with matched as (
    -- المصدر auth.users: كل حساب مسجّل مضمون الظهور حتى لو غاب صف profiles
    -- (الملف الشخصي قد لا يكون قد أُنشئ بعد). الاسم والصورة من profiles إن
    -- وُجدت، والبريد بديلاً للاسم، والواجهة تعرض الصورة الافتراضية عند غيابها.
    select
      u.id,
      p.username,
      p.full_name,
      p.avatar_url,
      u.email,
      coalesce(p.created_at, u.created_at) as created_at,
      coalesce(a.capability, 'none') as capability,
      public._aani_admin_is_protected(u.id) as protected,
      coalesce(p.is_verified, false) as is_verified
    from auth.users u
    left join public.profiles p on p.id = u.id
    left join public.aani_admin_accounts a on a.user_id = u.id
    where v_search is null
       or p.username ilike '%' || v_search || '%'
       or p.full_name ilike '%' || v_search || '%'
       or u.email ilike '%' || v_search || '%'
  ),
  ordered as (
    select
      m.*,
      row_number() over (order by m.created_at desc, m.id asc) as rn,
      count(*) over () as total
    from matched m
  )
  -- total على كل النتائج المطابقة لا على الصفحة: الإزاحة البعيدة تُعيد صفر
  -- صفوف مع total حقيقي، لا صفراً مضلِّلاً.
  select
    coalesce(max(o.total), 0),
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'userId', o.id,
          'username', o.username,
          'fullName', o.full_name,
          'avatarUrl', o.avatar_url,
          'email', o.email,
          'capability', o.capability,
          'protected', o.protected,
          'permissions', to_jsonb(public._aani_admin_effective_permissions(o.id, o.capability)),
          'is_verified', o.is_verified
        )
        order by o.rn
      ) filter (where o.rn > v_offset and o.rn <= v_offset + v_limit),
      '[]'::jsonb
    )
    into v_total, v_rows
  from ordered o;

  return jsonb_build_object(
    'total', v_total,
    'limit', v_limit,
    'offset', v_offset,
    'rows', v_rows);
end;
$$;

revoke all on function public.aani_admin_search_permission_accounts(text, integer, integer) from public, anon;
grant execute on function public.aani_admin_search_permission_accounts(text, integer, integer) to authenticated;

notify pgrst, 'reload schema';

commit;
