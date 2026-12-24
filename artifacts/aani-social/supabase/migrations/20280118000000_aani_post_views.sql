-- ترحيل: عدّاد مشاهدات المنشورات الأصلية في شبكة الملف الشخصي.
--
-- البنية الجديدة:
--   * public.post_views: صف واحد لكل (منشور، حساب مشاهد) بقيد فريد/مفتاح أساسي
--     (post_id, viewer_id)، فلا تتضاعف مشاهدة الحساب نفسه للمنشور مهما تكررت
--     الزيارة أو تزامنت الطلبات.
--   * aani_record_post_view(p_post_id): تسجيل ذري لمشاهدة حساب مسجّل بعد التحقق
--     من صلاحيته لرؤية المنشور ومن أن المشاهد ليس صاحب المنشور، ثم إعادة العدد
--     الحقيقي من القاعدة (لا يوجد عدّاد محلي وهمي في الواجهة).
--   * aani_get_post_view_counts(p_post_ids): قراءة الأعداد فقط، بلا كشف هويات
--     المشاهدين، وبعد التحقق من صلاحية المشاهد لرؤية كل منشور.
--
-- الخصوصية تعتمد على القاعدة الحالية نفسها: aani_can_read_post (خصوصية المنشور
-- والحساب والمتابعة المعتمدة) + aani_is_user_blocked عبر
-- aani_can_read_post_interactions. لا تُعدّل هذه الترحيلات جداول posts أو
-- profiles أو القصص أو الإشعارات ولا سياساتها.
--
-- الجدول محمي بـRLS وبلا أي سياسة قراءة/كتابة مباشرة للمستخدمين: الصلاحيات
-- التنفيذية الوحيدة هي الدالتان أدناه، فلا يستطيع الزائر قراءة صفوف المشاهدين.
-- آمن للتكرار.
begin;

-- ---------------------------------------------------------------------
-- 0) التحقق من المتطلبات المسبقة (القاعدة الحالية تعتمد على هذه الدوال)
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('public.posts') is null
     or to_regclass('public.profiles') is null then
    raise exception 'public.posts أو public.profiles غير موجود — لا يمكن تطبيق ترحيل مشاهدات المنشورات';
  end if;

  if to_regprocedure('public.aani_can_read_post(uuid, uuid)') is null then
    raise exception 'الدالة public.aani_can_read_post(uuid, uuid) مفقودة — طبّق 20270203000000 أولاً';
  end if;

  if to_regprocedure('public.aani_can_read_post_interactions(uuid, uuid)') is null then
    raise exception 'الدالة public.aani_can_read_post_interactions(uuid, uuid) مفقودة — طبّق 20270205000000 أولاً';
  end if;

  if to_regprocedure('public.aani_is_user_blocked(uuid, uuid)') is null then
    raise exception 'الدالة public.aani_is_user_blocked(uuid, uuid) مفقودة — طبّق 20270204000000 أولاً';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 1) جدول المشاهدات: قيد فريد على (post_id, viewer_id) يمنع التكرار
-- ---------------------------------------------------------------------
create table if not exists public.post_views (
  post_id uuid not null references public.posts(id) on delete cascade,
  viewer_id uuid not null references public.profiles(id) on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key (post_id, viewer_id)
);

-- حماية صفوف المشاهدين: لا قراءة ولا كتابة مباشرة من anon/authenticated؛
-- العدد فقط عبر الدالة أدناه (Security definer) التي تفحص صلاحية الرؤية.
alter table public.post_views enable row level security;
revoke all on table public.post_views from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2) قراءة الأعداد فقط، مع احترام صلاحية رؤية المنشور (وليس الهويات)
-- ---------------------------------------------------------------------
create or replace function public.aani_get_post_view_counts(p_post_ids uuid[])
returns table (post_id uuid, view_count bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select
    post.id as post_id,
    count(view_row.viewer_id)::bigint as view_count
  from public.posts as post
  left join public.post_views as view_row on view_row.post_id = post.id
  where post.id = any(coalesce(p_post_ids, '{}'::uuid[]))
    and public.aani_can_read_post_interactions(post.id, auth.uid())
  group by post.id;
$$;

revoke all on function public.aani_get_post_view_counts(uuid[]) from public, anon, authenticated;
grant execute on function public.aani_get_post_view_counts(uuid[]) to authenticated, anon;

-- ---------------------------------------------------------------------
-- 3) تسجيل ذري لمشاهدة واحدة لكل حساب على كل منشور
--    * صاحب المنشور لا تُحتسب مشاهدته، لكن الدالة تعيد العدد الحالي له.
--    * المنشور غير المرئي للمشاهد يُرفض (لا تسجيل ولا كشف).
--    * on conflict do nothing + القيد الفريد يمنع التضاعف عند تزامن الطلبات.
-- ---------------------------------------------------------------------
create or replace function public.aani_record_post_view(p_post_id uuid)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_viewer_id uuid := auth.uid();
  v_owner_id uuid;
  v_view_count bigint;
begin
  if v_viewer_id is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;

  if p_post_id is null then
    raise exception 'Post id is required' using errcode = '22023';
  end if;

  select post.user_id
    into v_owner_id
  from public.posts as post
  where post.id = p_post_id
    and public.aani_can_read_post_interactions(post.id, v_viewer_id);

  if v_owner_id is null then
    raise exception 'Post is not available to this viewer' using errcode = '42501';
  end if;

  if v_owner_id <> v_viewer_id then
    insert into public.post_views (post_id, viewer_id)
    values (p_post_id, v_viewer_id)
    on conflict (post_id, viewer_id) do nothing;
  end if;

  select count(*)
    into v_view_count
  from public.post_views as view_row
  where view_row.post_id = p_post_id;

  return v_view_count;
end;
$$;

revoke all on function public.aani_record_post_view(uuid) from public, anon, authenticated;
grant execute on function public.aani_record_post_view(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 4) تحقق داخل الترحيل
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('public.post_views') is null then
    raise exception 'الجدول public.post_views غير موجود';
  end if;

  if not exists (
    select 1
    from pg_constraint as con
    where con.conrelid = 'public.post_views'::regclass
      and con.contype = 'p'
      and pg_catalog.pg_get_constraintdef(con.oid) = 'PRIMARY KEY (post_id, viewer_id)'
  ) then
    raise exception 'المفتاح الأساسي (post_id, viewer_id) غير موجود على public.post_views';
  end if;

  if has_table_privilege('anon', 'public.post_views', 'select')
     or has_table_privilege('authenticated', 'public.post_views', 'select')
     or has_table_privilege('anon', 'public.post_views', 'insert')
     or has_table_privilege('authenticated', 'public.post_views', 'insert') then
    raise exception 'صلاحيات مباشرة واسعة ما زالت ممنوحة على public.post_views';
  end if;

  if not exists (
    select 1
    from pg_proc as proc
    join pg_namespace as namespace on namespace.oid = proc.pronamespace
    where namespace.nspname = 'public'
      and proc.proname in ('aani_get_post_view_counts', 'aani_record_post_view')
      and proc.prosecdef
      and proc.prosrc like '%aani_can_read_post_interactions%'
  ) or (
    select count(*)
    from pg_proc as proc
    join pg_namespace as namespace on namespace.oid = proc.pronamespace
    where namespace.nspname = 'public'
      and proc.proname in ('aani_get_post_view_counts', 'aani_record_post_view')
      and proc.prosecdef
      and proc.prosrc like '%aani_can_read_post_interactions%'
  ) <> 2 then
    raise exception 'دالتا مشاهدات المنشور غير مكتملتين أو لا تفحصان صلاحية الرؤية';
  end if;

  if not has_function_privilege('authenticated', 'public.aani_record_post_view(uuid)', 'execute')
     or not has_function_privilege('authenticated', 'public.aani_get_post_view_counts(uuid[])', 'execute')
     or not has_function_privilege('anon', 'public.aani_get_post_view_counts(uuid[])', 'execute') then
    raise exception 'صلاحيات تنفيذ دوال مشاهدات المنشور ناقصة';
  end if;

  if has_function_privilege('anon', 'public.aani_record_post_view(uuid)', 'execute') then
    raise exception 'aani_record_post_view ممنوحة لـanon رغم أن التسجيل يتطلب حساباً';
  end if;
end $$;

notify pgrst, 'reload schema';

commit;
