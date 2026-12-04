begin;

-- =====================================================================
-- 20271218000000 — قائمة منشورات لوحة الإدارة (المحتوى والتوصية والترويج)
--
-- القسم كان يعرض الحسابات وحدها ويطلب معرّف المنشور (UUID) يدوياً، فلا يُختار
-- المنشور مباشرة ولا تظهر بياناته. هذا الترحيل يُضيف دالة قراءة واحدة فقط
-- (لا يعيد تعريف أي دالة قائمة، ولا يمسّ محرك الترتيب في 20271201000002):
--   * بحث خادمي في نص المنشور واسم المؤلف واسم المستخدم.
--   * صف لكل منشور: صاحب المنشور ووسائطه ووجهته ورؤيته وتاريخه.
--   * حالة التوصية الفعّالة (داخل المدة) وسببها وأولويّتها وانتهاؤها والمسؤول.
--   * الصلاحية `admin.posts.recommend` تُتحقق خادمياً، والتدقيق يبقى في أفعال
--     التوصية وإلغائها القائمة (`aani_admin_recommend_post`/`_unrecommend_post`).
-- لا تُمنح قراءة مباشرة للجداول: الاستدعاء عبر SECURITY DEFINER وحده.
-- =====================================================================

do $$
begin
  if to_regclass('public.posts') is null or to_regclass('public.profiles') is null then
    raise exception 'apply the social features migration (20261025000000) before 20271218000000';
  end if;
  if to_regclass('public.aani_admin_post_recommendations') is null then
    raise exception 'apply 20271201000001 (admin actions) before 20271218000000';
  end if;
  if to_regprocedure('public._aani_admin_require(text)') is null then
    raise exception 'apply 20271201000001 (admin actions) before 20271218000000';
  end if;
  if to_regproc('auth.uid') is null then
    raise exception 'auth.uid() is missing: this migration runs inside Supabase, not a bare PostgreSQL';
  end if;
end
$$;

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
          'admin_full_name', ad.full_name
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

revoke all on function public.aani_admin_list_posts(text, integer, integer) from public, anon;
grant execute on function public.aani_admin_list_posts(text, integer, integer) to authenticated;

-- تحقق داخلي: العقد والصلاحيات، ولا تغيير لدالة التوصية القائمة.
do $$
declare
  v_proc record;
begin
  select proc.prosecdef, proc.provolatile, proc.prorettype, proc.proconfig
    into v_proc
  from pg_proc as proc
  where proc.oid = to_regprocedure('public.aani_admin_list_posts(text, integer, integer)');
  if v_proc.prosecdef is not true or v_proc.provolatile <> 's' then
    raise exception 'ASSERT: aani_admin_list_posts must be SECURITY DEFINER and STABLE';
  end if;
  if v_proc.prorettype <> 'jsonb'::regtype then
    raise exception 'ASSERT: aani_admin_list_posts must return jsonb';
  end if;
  if v_proc.proconfig is null
     or not (array_to_string(v_proc.proconfig, ',') ~ '^search_path=(""|)$') then
    raise exception 'ASSERT: aani_admin_list_posts must pin search_path';
  end if;
  if has_function_privilege('anon', 'public.aani_admin_list_posts(text, integer, integer)', 'EXECUTE') then
    raise exception 'ASSERT: anon must not read the posts list';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_admin_list_posts(text, integer, integer)', 'EXECUTE') then
    raise exception 'ASSERT: authenticated must execute the posts list';
  end if;
end
$$;

notify pgrst, 'reload schema';

commit;
