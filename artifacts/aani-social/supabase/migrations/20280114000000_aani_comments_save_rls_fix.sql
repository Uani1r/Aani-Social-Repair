-- ============================================================================
-- إصلاح جذري لحفظ التعليقات على مستوى RLS
--
-- الخلل المثبت:
--   1) سياسة القراءة التقييدية aani_comments_restriction_read_guard كانت
--      تستدعي aani_comment_visible_under_restriction(post_id, user_id) وحدها،
--      والدالة تشترط وجود صف مطابق في public.comments.
--   2) في INSERT ... RETURNING (وهو ما يرسله .insert(...).select().maybeSingle())
--      لا ترى الاستعلامات الفرعية داخل الأمر نفسه الصفَّ المُدرَج بعد (cmin =
--      curcid)، فتفشل دالة التقييد وتُرشَّح الصفوف المُعادة، فيظهر الطلب
--      كأنه لم يُعِد صفاً رغم نجاح الإدخال. وكذلك لا يستطيع صاحب التعليق
--      قراءة تعليقه إذا تغيّرت صلة المتابعة أو التقييد لاحقاً.
--
-- الإصلاح:
--   (1) صاحب التعليق يقرأ تعليقه دائماً: صراحةً في حراس القراءة، وفي الدالة
--       ذات المعاملين بلا اعتماد على رؤية الصف في نفس الأمر.
--   (2) إبقاء شروط الخصوصية كما هي لبقية المستخدمين: خصوصية المنشور و
--       hide_comments والحساب الخاص والمتابعة المعتمدة
--       (aani_can_view_post_comments) والتقييد
--       (aani_comment_visible_under_restriction) عبر AND التقييدي.
--   (3) إعادة تثبيت سياسة INSERT المتساهلة والتقييدية بالشرطين المطلوبين:
--       user_id = auth.uid() و aani_can_comment_on_post(post_id, auth.uid()).
--
-- آمن لإعادة التطبيق: CREATE OR REPLACE + DROP POLICY IF EXISTS للأسماء
-- المعروفة نفسها فقط، بلا حذف سياسات أخرى، وبلا تعطيل RLS، وبلا تغيير منح
-- الجداول أو الأعمدة أو الإشعارات.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 0) شروط مسبقة
-- ============================================================================
do $$
declare
  v_missing text[] := array[]::text[];
begin
  if to_regclass('public.comments') is null then
    v_missing := v_missing || 'public.comments';
  end if;
  if to_regclass('public.posts') is null then
    v_missing := v_missing || 'public.posts';
  end if;
  if to_regclass('public.profiles') is null then
    v_missing := v_missing || 'public.profiles';
  end if;
  if to_regclass('public.follows') is null then
    v_missing := v_missing || 'public.follows';
  end if;
  if to_regclass('public.user_restrictions') is null then
    v_missing := v_missing || 'public.user_restrictions';
  end if;

  if array_length(v_missing, 1) is not null then
    raise exception 'aani: جداول مطلوبة غير موجودة: %. أوقف الترحيل.',
      array_to_string(v_missing, ', ')
      using errcode = '42P01';
  end if;

  if to_regprocedure('public.aani_comment_visible_under_restriction(uuid, uuid)') is null then
    v_missing := v_missing || 'public.aani_comment_visible_under_restriction(uuid, uuid)';
  end if;
  if to_regprocedure('public.aani_can_view_post_comments(uuid, uuid)') is null then
    v_missing := v_missing || 'public.aani_can_view_post_comments(uuid, uuid)';
  end if;
  if to_regprocedure('public.aani_can_comment_on_post(uuid, uuid)') is null then
    v_missing := v_missing || 'public.aani_can_comment_on_post(uuid, uuid)';
  end if;

  if array_length(v_missing, 1) is not null then
    raise exception 'aani: دوال مطلوبة غير موجودة: %. أوقف الترحيل.',
      array_to_string(v_missing, ', ')
      using errcode = '42883';
  end if;

  if to_regprocedure('auth.uid()') is null then
    raise exception 'aani: auth.uid() غير موجودة. أوقف الترحيل.'
      using errcode = '42883';
  end if;

  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    raise exception 'aani: الدور authenticated غير موجود. أوقف الترحيل.'
      using errcode = '42704';
  end if;

  if not exists (select 1 from pg_roles where rolname = 'anon') then
    raise exception 'aani: الدور anon غير موجود. أوقف الترحيل.'
      using errcode = '42704';
  end if;

  if not exists (
    select 1 from pg_attribute
    where attrelid = 'public.comments'::regclass
      and attname = 'post_id' and attnum > 0 and not attisdropped
  ) or not exists (
    select 1 from pg_attribute
    where attrelid = 'public.comments'::regclass
      and attname = 'user_id' and attnum > 0 and not attisdropped
  ) then
    raise exception 'aani: public.comments بلا post_id أو user_id. أوقف الترحيل.'
      using errcode = '42703';
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 1) دالة التقييد ذات المعاملين: صاحب التعليق يقرأ تعليقه دائماً
--    لا نعتمد على رؤية الصف داخل الأمر نفسه (INSERT ... RETURNING)، ولا على
--    وجود علاقة تقييد قديمة. لغير الصاحب نُبقي شرط وجود التعليق الحقيقي
--    (حتى لا تُستعمل الدالة لاستكشاف معرّفات اعتباطية) وشرط التقييد.
-- ============================================================================
create or replace function public.aani_comment_visible_under_restriction(
  p_post_id uuid,
  p_author_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select auth.uid()) is not null
    and p_author_id is not null
    and (
      -- صاحب التعليق: يقرأ تعليقه هو دائماً.
      p_author_id = (select auth.uid())
      -- غيره: تعليق حقيقي لهذا الزوج وغير محجوب بتقييد من صاحب المنشور.
      or (
        exists (
          select 1
          from public.comments as comment
          where comment.post_id = p_post_id
            and comment.user_id = p_author_id
        )
        and not exists (
          select 1
          from public.posts as post
          join public.user_restrictions as restriction
            on restriction.restricter_id = post.user_id
           and restriction.restricted_user_id = p_author_id
          where post.id = p_post_id
            and p_author_id <> post.user_id
            and (select auth.uid()) <> post.user_id
            and (select auth.uid()) <> p_author_id
        )
      )
    ),
    false
  );
$$;

revoke all on function public.aani_comment_visible_under_restriction(uuid, uuid) from public, anon;
grant execute on function public.aani_comment_visible_under_restriction(uuid, uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 2) سياسات القراءة: صاحب التعليق يقرأ تعليقه مع بقاء قيود الخصوصية
--    الحارسان restrictive يُجمعان بـAND مع السياسة permissive القائمة.
-- ============================================================================
alter table public.comments enable row level security;

drop policy if exists aani_comments_restriction_read_guard on public.comments;
create policy aani_comments_restriction_read_guard on public.comments
  as restrictive for select to authenticated
  using (
    user_id = (select auth.uid())
    or public.aani_comment_visible_under_restriction(post_id, user_id)
  );

drop policy if exists aani_comments_privacy_read_guard on public.comments;
create policy aani_comments_privacy_read_guard on public.comments
  as restrictive for select to authenticated
  using (
    -- الإضافة مقصورة على صفوف صاحب التعليق وحده (user_id = auth.uid())؛
    -- لغير الصاحب تبقى النتيجة كما هي تماماً: aani_can_view_post_comments.
    -- ولا تتجاوز حارس التعطيل aani_suspended_author_read_guard لأن كل
    -- السياسات التقييدية تُجمع بـAND.
    user_id = (select auth.uid())
    or public.aani_can_view_post_comments(post_id, (select auth.uid()))
  );

-- ----------------------------------------------------------------------------
-- 3) سياسات INSERT: user_id = auth.uid() و aani_can_comment_on_post
-- ============================================================================
drop policy if exists "Users can create comments as themselves" on public.comments;
create policy "Users can create comments as themselves" on public.comments
  as permissive for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists aani_comments_privacy_insert_guard on public.comments;
create policy aani_comments_privacy_insert_guard on public.comments
  as restrictive for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and public.aani_can_comment_on_post(post_id, (select auth.uid()))
  );

-- ----------------------------------------------------------------------------
-- 4) تحقق بعد التعديل
-- ============================================================================
do $$
declare
  v_qual text;
  v_check text;
  v_roles name[];
  v_proc record;
  v_count integer;
begin
  if not (select relrowsecurity from pg_class where oid = 'public.comments'::regclass) then
    raise exception 'aani: RLS على public.comments غير مفعّلة بعد الترحيل.'
      using errcode = '42501';
  end if;

  -- (أ) الدالة ذات المعاملين: definer وstable وتعيد boolean وsearch_path مغلق
  select prosecdef, provolatile, prorettype, proconfig
    into v_proc
  from pg_proc
  where oid = 'public.aani_comment_visible_under_restriction(uuid, uuid)'::regprocedure;

  if not found then
    raise exception 'aani: aani_comment_visible_under_restriction(uuid, uuid) غير موجودة.'
      using errcode = '42883';
  end if;

  if v_proc.prosecdef is not true
     or v_proc.provolatile <> 's'
     or v_proc.prorettype <> 'boolean'::regtype then
    raise exception 'aani: aani_comment_visible_under_restriction(uuid, uuid) فقدت عقد definer/stable/boolean.'
      using errcode = '42501';
  end if;

  if v_proc.proconfig is null
     or not (array_to_string(v_proc.proconfig, ',') ~ '^search_path=(""|)$') then
    raise exception 'aani: aani_comment_visible_under_restriction(uuid, uuid) لا تثبّت search_path.'
      using errcode = '42501';
  end if;

  if has_function_privilege(
    'authenticated',
    'public.aani_comment_visible_under_restriction(uuid, uuid)'::regprocedure,
    'EXECUTE'
  ) is not true then
    raise exception 'aani: authenticated لا تملك EXECUTE على aani_comment_visible_under_restriction.'
      using errcode = '42501';
  end if;

  if has_function_privilege(
    'anon',
    'public.aani_comment_visible_under_restriction(uuid, uuid)'::regprocedure,
    'EXECUTE'
  ) then
    raise exception 'aani: anon تملك EXECUTE على aani_comment_visible_under_restriction.'
      using errcode = '42501';
  end if;

  -- (ب) سياسة التقييد: restrictive select، صاحب التعليق مقبول صراحةً
  select coalesce(qual, ''), roles
    into v_qual, v_roles
  from pg_policies
  where schemaname = 'public'
    and tablename = 'comments'
    and policyname = 'aani_comments_restriction_read_guard'
    and permissive = 'RESTRICTIVE'
    and cmd = 'SELECT';

  if v_qual is null or v_qual = '' then
    raise exception 'aani: سياسة aani_comments_restriction_read_guard غير موجودة كـ restrictive select.'
      using errcode = '42501';
  end if;

  if v_roles is distinct from array['authenticated']::name[] then
    raise exception 'aani: aani_comments_restriction_read_guard موجّهة إلى % بدل authenticated.',
      v_roles
      using errcode = '42501';
  end if;

  if position('user_id' in v_qual) = 0
     or position('auth.uid()' in v_qual) = 0
     or position('aani_comment_visible_under_restriction' in v_qual) = 0 then
    raise exception 'aani: aani_comments_restriction_read_guard لا تسمح لصاحب التعليق أو لا تستدعي دالة التقييد: %',
      v_qual
      using errcode = '42501';
  end if;

  -- (ج) حارس خصوصية المنشور والحساب الخاص: restrictive select مع صاحب التعليق
  select coalesce(qual, ''), roles
    into v_qual, v_roles
  from pg_policies
  where schemaname = 'public'
    and tablename = 'comments'
    and policyname = 'aani_comments_privacy_read_guard'
    and permissive = 'RESTRICTIVE'
    and cmd = 'SELECT';

  if v_qual is null or v_qual = '' then
    raise exception 'aani: سياسة aani_comments_privacy_read_guard غير موجودة كـ restrictive select.'
      using errcode = '42501';
  end if;

  if v_roles is distinct from array['authenticated']::name[] then
    raise exception 'aani: aani_comments_privacy_read_guard موجّهة إلى % بدل authenticated.',
      v_roles
      using errcode = '42501';
  end if;

  if position('user_id' in v_qual) = 0
     or position('auth.uid()' in v_qual) = 0
     or position('aani_can_view_post_comments' in v_qual) = 0 then
    raise exception 'aani: aani_comments_privacy_read_guard لا تسمح لصاحب التعليق أو لا تحفظ خصوصية المنشور: %',
      v_qual
      using errcode = '42501';
  end if;

  -- (د) توجد سياسة قراءة permissive للمصادقين تُجمع معها الحراس
  select count(*) into v_count
  from pg_policies
  where schemaname = 'public'
    and tablename = 'comments'
    and cmd = 'SELECT'
    and permissive = 'PERMISSIVE'
    and 'authenticated' = any(roles)
    and coalesce(qual, '') <> '';

  if v_count < 1 then
    raise exception 'aani: لا توجد سياسة SELECT permissive للمصادقين على public.comments.'
      using errcode = '42501';
  end if;

  -- (هـ) سياسة INSERT المتساهلة: user_id = auth.uid()
  select coalesce(with_check, ''), roles
    into v_check, v_roles
  from pg_policies
  where schemaname = 'public'
    and tablename = 'comments'
    and policyname = 'Users can create comments as themselves'
    and permissive = 'PERMISSIVE'
    and cmd = 'INSERT';

  if v_check is null or v_check = '' then
    raise exception 'aani: سياسة "Users can create comments as themselves" غير موجودة كـ permissive insert.'
      using errcode = '42501';
  end if;

  if v_roles is distinct from array['authenticated']::name[] then
    raise exception 'aani: سياسة INSERT المتساهلة موجّهة إلى % بدل authenticated.', v_roles
      using errcode = '42501';
  end if;

  if position('user_id' in v_check) = 0 or position('auth.uid()' in v_check) = 0 then
    raise exception 'aani: سياسة INSERT المتساهلة لا تشترط user_id = auth.uid(): %', v_check
      using errcode = '42501';
  end if;

  -- (و) حارس INSERT التقييدي: user_id = auth.uid() و aani_can_comment_on_post
  select coalesce(with_check, ''), roles
    into v_check, v_roles
  from pg_policies
  where schemaname = 'public'
    and tablename = 'comments'
    and policyname = 'aani_comments_privacy_insert_guard'
    and permissive = 'RESTRICTIVE'
    and cmd = 'INSERT';

  if v_check is null or v_check = '' then
    raise exception 'aani: سياسة aani_comments_privacy_insert_guard غير موجودة كـ restrictive insert.'
      using errcode = '42501';
  end if;

  if v_roles is distinct from array['authenticated']::name[] then
    raise exception 'aani: aani_comments_privacy_insert_guard موجّهة إلى % بدل authenticated.',
      v_roles
      using errcode = '42501';
  end if;

  if position('user_id' in v_check) = 0
     or position('auth.uid()' in v_check) = 0
     or position('aani_can_comment_on_post' in v_check) = 0 then
    raise exception 'aani: aani_comments_privacy_insert_guard لا تشترط user_id = auth.uid() و aani_can_comment_on_post: %',
      v_check
      using errcode = '42501';
  end if;
end $$;

notify pgrst, 'reload schema';

commit;

-- ============================================================================
-- تحقق يدوي اختياري بعد التطبيق (قراءة فقط):
-- select policyname, permissive, cmd, roles, qual, with_check from pg_policies
--  where schemaname='public' and tablename='comments' order by permissive, cmd, policyname;
-- ============================================================================
