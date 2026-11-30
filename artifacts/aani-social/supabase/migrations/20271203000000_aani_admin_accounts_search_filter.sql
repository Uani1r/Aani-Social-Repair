-- =====================================================================
-- Aani Social — قسم الحسابات: بحث بالبريد + تصفية + ترتيب
-- الإصدار: 20271203000000
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على الإنتاج من هذه المهمة.
-- يعتمد على 20271201000005 (is_verified + aani_admin_suspensions + list_users).
--
-- المشكلة: `aani_admin_list_users` يبحث في username وfull_name فقط، بلا تصفية
-- ولا ترتيب، مع أن قسم الحسابات يعرض البريد في التفاصيل فيلزمه البحث به، ويحتاج
-- تصفية (موثّق/غير موثّق/معطّل/موقوف ذاتياً) وترتيباً (الأحدث/الأقدم/الاسم).
--
-- ما لا يفعله هذا الملف: لا يغيّر RLS ولا منح الجدول، ولا المشغّلات، ولا يمنح
-- anon أي تنفيذ. الدالة تبقى SECURITY DEFINER وتتحقق من admin.users.manage قبل
-- أي قراءة، وكل صف يُبنى من profiles + آخر تعطيل فعّال. الصلاحيات كما هي:
-- revoke من public/anon وgrant إلى authenticated فقط.
--
-- إعادة التطبيق آمنة: drop/create بنفس الاسم، والوسائط الجديدة لها قيم افتراضية
-- فتبقى الاستدعاءات الثلاثية القديمة صالحة.

begin;

-- 0) شرط مسبق واضح بدل فشل غامض إن لم يُطبَّق 20271201000005.
--    يُقبل وجود الدالة القديمة (أول تطبيق) أو الجديدة (إعادة التطبيق).
do $$
begin
  if (select count(*) from information_schema.columns
      where table_schema = 'public'
        and table_name = 'profiles'
        and column_name in ('is_verified', 'is_deactivated')) <> 2
     or to_regclass('public.aani_admin_suspensions') is null
     or (
       to_regprocedure('public.aani_admin_list_users(text,integer,integer)') is null
       and to_regprocedure('public.aani_admin_list_users(text,integer,integer,text,text)') is null
     ) then
    raise exception 'apply 20271201000005 before 20271203000000';
  end if;
end $$;

-- 1) الدالة: نفس الاسم والنتيجة، ووسائط إضافية بقيم افتراضية.
--    البحث: اسم المستخدم + الاسم الكامل + بريد auth.users (بحسب بيانات الاعتماد).
--    التصفية: all | verified | unverified | suspended | deactivated.
--    الترتيب: newest | oldest | name (بلا كسر ترتيب النتائج المتساوية بـid).
--    أي قيمة غير مدعومة → 22023 (لا تصفية صامتة، ولا نتيجة مضلِّلة).
drop function if exists public.aani_admin_list_users(text, integer, integer);

create or replace function public.aani_admin_list_users(
  p_search text,
  p_limit integer,
  p_offset integer,
  p_filter text default 'all',
  p_sort text default 'newest'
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
  v_filter text := lower(btrim(coalesce(p_filter, 'all')));
  v_sort text := lower(btrim(coalesce(p_sort, 'newest')));
  v_total bigint := 0;
  v_rows jsonb := '[]'::jsonb;
begin
  perform public._aani_admin_require('admin.users.manage');

  if v_filter not in ('all', 'verified', 'unverified', 'suspended', 'deactivated') then
    raise exception 'unsupported account filter' using errcode = '22023';
  end if;
  if v_sort not in ('newest', 'oldest', 'name') then
    raise exception 'unsupported account sort' using errcode = '22023';
  end if;

  with matched as (
    select
      p.id,
      p.username,
      p.full_name,
      p.avatar_url,
      p.city,
      p.is_deactivated,
      p.is_verified,
      p.created_at,
      exists (
        select 1 from public.aani_admin_suspensions s
        where s.user_id = p.id
          and s.state = 'active'
          and (s.end_at is null or s.end_at > now())
      ) as suspended
    from public.profiles p
    where v_search is null
       or p.username ilike '%' || v_search || '%'
       or p.full_name ilike '%' || v_search || '%'
       or exists (
         select 1 from auth.users u
         where u.id = p.id
           and u.email ilike '%' || v_search || '%'
       )
  ),
  filtered as (
    select * from matched
    where v_filter = 'all'
       or (v_filter = 'verified' and is_verified)
       or (v_filter = 'unverified' and not is_verified)
       or (v_filter = 'suspended' and suspended)
       or (v_filter = 'deactivated' and is_deactivated)
  ),
  ordered as (
    select
      filtered.*,
      row_number() over (
        order by
          case when v_sort = 'name'
               then coalesce(nullif(btrim(full_name), ''), username, '') end asc nulls last,
          case when v_sort = 'oldest' then created_at end asc,
          case when v_sort = 'newest' then created_at end desc,
          id asc
      ) as rn,
      count(*) over () as total
    from filtered
  )
  -- total يُحسب على كل النتائج المصفّاة (لا على الصفحة)، فالإزاحة البعيدة
  -- تُعيد صفر صفوف مع total حقيقي لا صفراً مضلِّلاً.
  select
    coalesce(max(ordered.total), 0),
    coalesce(
      jsonb_agg(to_jsonb(ordered) - 'rn' - 'total' order by ordered.rn)
        filter (where ordered.rn > v_offset
                  and ordered.rn <= v_offset + v_limit),
      '[]'::jsonb)
    into v_total, v_rows
  from ordered;

  return jsonb_build_object(
    'total', v_total,
    'limit', v_limit,
    'offset', v_offset,
    'filter', v_filter,
    'sort', v_sort,
    'rows', v_rows);
end;
$$;

-- 2) المنح كما هي: anon بلا تنفيذ، authenticated وحده.
revoke all on function public.aani_admin_list_users(text, integer, integer, text, text)
  from public, anon;
grant execute on function public.aani_admin_list_users(text, integer, integer, text, text)
  to authenticated;

-- تغيّر توقيع الدالة: يُطلب من PostgREST إعادة تحميل المخطط.
notify pgrst, 'reload schema';

commit;
