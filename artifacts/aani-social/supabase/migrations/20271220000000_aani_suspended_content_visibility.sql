-- =====================================================================
-- Aani Social — إخفاء محتوى الحساب المعطّل عن بقية المجتمع (خادمياً)
-- الإصدار: 20271220000000
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على الإنتاج من هذه المهمة.
-- يعتمد على 20271219000000 (public.aani_account_is_hidden).
--
-- الفجوة التي يُغلقها هذا الترحيل:
--   الحساب المعطّل كان ممنوعاً من **الكتابة** (20271201000004) ومن
--   **قراءة محتوى غيره** (20271206000000: aani_block_suspended_select)، لكن
--   محتواه هو (منشوراته وريلزه وقصصه) كان يبقى معروضاً لكل مستخدم نشط:
--   في الرئيسية والريلز والاستكشاف وملفه ومنشوره المباشر ورابطه ومشاركته.
--   وإخفاؤه في الواجهة وحده لا يمنع طلب PostgREST مباشراً ولا مستدعياً آخر.
--
-- الحل: حارس قراءة **restrictive** على public.posts وpublic.stories وحدهما
-- (سياسة تقييدية تُجمع بـAND مع السياسات القائمة، فلا توسّع أي صلاحية):
--   using (not public.aani_account_content_hidden(user_id))
-- فتُسقَط صفوف صاحب الحساب المعطّل من كل قراءة يُجريها مستخدم مصادق،
-- ويعود الصف مسموحاً تلقائياً فور انتهاء التعطيل أو رفعه (لا نسخ، لا حذف).
--
-- لماذا هذا المسار كافٍ لكل الواجهات:
--   * الرئيسية والريلز: محركا get_personalized_feed وget_personalized_reels
--     (وأيضاً aani_get_personalized_feed_relevance وaani_get_personalized_
--     reels_relevance) كلها **SECURITY INVOKER** و`search_path = ''`، فكل
--     قراءتها من public.posts تمرّ بـRLS وتُرشَّح بهذا الحارس. لا يُغيّر
--     الترحيل ترتيباً ولا وزناً ولا حصة ولا نوافذ المصادر.
--   * الاستكشاف والبحث والملف والريلز في الملف وأصوات المنشورات والمنشور
--     المباشر (PostDetailPage) والمشاركة: كلها قراءة مباشرة من public.posts
--     عبر RLS (usePosts, ProfilePage, SoundDetailSheet, SharedPostPreview،
--     PostDetailPage) وتُرشَّح بالحارس نفسه.
--   * القصص: قراءة مباشرة من public.stories، والحارس يمنع قصص صاحب الحساب
--     المعطّل بعد سياسة aani_can_view_story المسموحة.
--   * دوال SECURITY DEFINER في المسار المرئي لا تُعرض بها منشورات ولا قصص:
--     aani_public_profile (profiles فقط)، aani_post_interaction_rows
--     (عدّادات لا نصوص)، aani_can_read_media_object/aani_media_object_readable
--     (ملفات، تُعالَج في ترحيل الوسائط التالي)، aani_admin_posts_list
--     (لوحة الإدارة وحدها)، ومشغّلات الإشعارات (metadata لا محتوى). لم يُمسّ
--     أي منها في هذا الترحيل.
--
-- حدود مقصودة صراحةً (لا يُوصِل هذا الترحيل أنها مُغطّاة):
--   * وسائط الحساب المعطّل وملفاته: مرحلة تالية (20271215000000 موجود لكن
--     الحارس صاحبها يحتاج مراجعة مستقلة). تُذكر في التقرير النهائي.
--   * ملفه العام وحالة التعطيل في الواجهة: مرحلة تالية (ProfilePage).
--   * دردشته (إخفاء صندوق الكتابة): مرحلة تالية (الواجهة) — والرسائل محجوبة
--     خادمياً أصلاً في 20271219000000.
--   * تعليقاته وإعجاباته وريبوستاته: لا تُعدّ «منشوراً/ريلز/قصة»، ولم تُمسّ.
--   * ترتيب الرئيسية والريلز للحسابات النشطة، والبحث عن الملفات، والحجب
--     والخصوصية وRBAC: كلها كما هي حرفياً.
--
-- الصاحب المعطّل نفسه: لا استثناء لصاحبه في الحارس، لأنه محجوب عن قراءة
-- كل محتوى المجتمع أصلاً بـaani_block_suspended_select (20271206000000)،
-- وشاشة التعطيل والطعن والإعادة إلى النشاط تعمل من دوالها الخاصة (definer)
-- ولا تقرأ public.posts. إعادة التطبيق آمنة (drop policy if exists).
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 0) شروط مسبقة صريحة
-- ---------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.aani_account_is_hidden(uuid)') is null then
    raise exception 'apply 20271219000000 (suspended messaging guard) before 20271220000000';
  end if;
  if to_regclass('public.posts') is null or to_regclass('public.stories') is null then
    raise exception 'apply the social features migrations (public.posts, public.stories) before 20271220000000';
  end if;
  if not exists (
    select 1 from pg_class
    where oid = 'public.posts'::regclass and relrowsecurity
  ) or not exists (
    select 1 from pg_class
    where oid = 'public.stories'::regclass and relrowsecurity
  ) then
    raise exception 'RLS must be enabled on public.posts and public.stories before 20271220000000';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 1) مساعد المحتوى: Boolean للسياستين، يُفوَّض إلى مساعد المرحلة الأولى
--    (definer/stable/search_path = ''، ولا يُستدعى من anon ولا من PUBLIC).
--    لا يكشف صف التعطيل ولا سببه ولا بدايته ولا مدته، ولا حالة حساب آخر
--    إلا بالقدر الذي تُخفي به صفوفه.
-- ---------------------------------------------------------------------
create or replace function public.aani_account_content_hidden(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  -- لا تعريف ثانٍ لمعنى «معطّل»: التعطيل الفعّال (state = 'active' و
  -- end_at غائب أو مستقبلي) يُقرأ من aani_account_is_hidden نفسها.
  select coalesce(public.aani_account_is_hidden(p_user_id), false)
$$;

comment on function public.aani_account_content_hidden(uuid) is
  'هل محتوى صاحب هذا المعرّف مخفي عن المجتمع (تعطيل فعّال الآن)؟ Boolean لسياسات RLS التقييدية على public.posts وpublic.stories؛ لا يكشف صف التعطيل ولا سببه ولا مدته.';

revoke all on function public.aani_account_content_hidden(uuid)
  from public, anon, authenticated;
grant execute on function public.aani_account_content_hidden(uuid)
  to authenticated;

-- ---------------------------------------------------------------------
-- 2) حارسا القراءة التقييديان: منشوراته (ومنها الريلز) وقصصه
--    نفس الاسم في الجدولين، ونفس الشرط، ولا استثناء لصاحبه.
-- ---------------------------------------------------------------------
drop policy if exists aani_suspended_author_read_guard on public.posts;
create policy aani_suspended_author_read_guard on public.posts
  as restrictive for select to authenticated
  using (not public.aani_account_content_hidden(user_id));

drop policy if exists aani_suspended_author_read_guard on public.stories;
create policy aani_suspended_author_read_guard on public.stories
  as restrictive for select to authenticated
  using (not public.aani_account_content_hidden(user_id));

-- ---------------------------------------------------------------------
-- 3) تحقق داخلي: العقد والصلاحيات والسياسات (فحص فقط، لا تعديل)
-- ---------------------------------------------------------------------
do $$
declare
  v_proc record;
  v_guard record;
  v_qualified integer;
begin
  select proc.prosecdef, proc.provolatile, proc.prorettype, proc.proconfig
    into v_proc
  from pg_proc as proc
  where proc.oid = to_regprocedure('public.aani_account_content_hidden(uuid)');

  if v_proc.prosecdef is not true or v_proc.provolatile <> 's' then
    raise exception 'ASSERT: aani_account_content_hidden must be definer and stable';
  end if;
  if v_proc.prorettype <> 'boolean'::regtype then
    raise exception 'ASSERT: aani_account_content_hidden must return boolean';
  end if;
  if v_proc.proconfig is null
     or not (array_to_string(v_proc.proconfig, ',') ~ '^search_path=(""|)$') then
    raise exception 'ASSERT: aani_account_content_hidden must pin search_path';
  end if;

  if has_function_privilege('authenticated', 'public.aani_account_content_hidden(uuid)', 'EXECUTE') is not true then
    raise exception 'ASSERT: authenticated must execute the content guard helper (policies run as the caller)';
  end if;
  -- لا PUBLIC ولا anon: السياسات تُقيَّم بصلاحيات المستدعي، والدور المصادق وحده.
  if exists (
    select 1
    from pg_proc as proc,
         aclexplode(coalesce(proc.proacl, acldefault('f', proc.proowner))) as acl
    where proc.oid = to_regprocedure('public.aani_account_content_hidden(uuid)')
      and acl.privilege_type = 'EXECUTE'
      and acl.grantee in (
        0,
        (select role.oid from pg_roles as role where role.rolname = 'anon')
      )
  ) then
    raise exception 'ASSERT: the content guard helper must not be granted to PUBLIC or anon';
  end if;

  -- مساعد المرحلة الأولى يبقى غير قابل للاستدعاء من العميل (لا تراجع).
  if has_function_privilege('anon', 'public.aani_account_is_hidden(uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.aani_account_is_hidden(uuid)', 'EXECUTE') then
    raise exception 'ASSERT: aani_account_is_hidden must stay non-client-callable';
  end if;

  select count(*)
    into v_qualified
  from pg_policies
  where schemaname = 'public'
    and policyname = 'aani_suspended_author_read_guard'
    and permissive = 'RESTRICTIVE'
    and cmd = 'SELECT'
    and coalesce(qual, '') ilike '%aani_account_content_hidden%'
    and coalesce(qual, '') ilike '%user_id%'
    and not coalesce(qual, '') ilike '%auth.uid()%';
  if v_qualified <> 2 then
    raise exception 'ASSERT: the two restrictive content guards are missing or malformed (got %)', v_qualified;
  end if;

  -- الحارسان لمستخدم مصادق وحده، وليسا لـPUBLIC ولا anon.
  for v_guard in
    select policyname, tablename, roles
    from pg_policies
    where schemaname = 'public'
      and policyname = 'aani_suspended_author_read_guard'
  loop
    if not ('authenticated' = any(v_guard.roles)) or 'anon' = any(v_guard.roles) or 'public' = any(v_guard.roles) then
      raise exception 'ASSERT: % must target authenticated only (roles: %)',
        v_guard.tablename, array_to_string(v_guard.roles, ',');
    end if;
  end loop;

  -- لا مساس بالملف الشخصي في هذه المرحلة (حالته المرئية في مرحلة تالية).
  if exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'profiles'
      and policyname = 'aani_suspended_author_read_guard'
  ) then
    raise exception 'ASSERT: this stage must not touch profile visibility';
  end if;
end
$$;

notify pgrst, 'reload schema';

commit;

-- =====================================================================
-- تحقق يدوي اختياري بعد التطبيق (قراءة فقط، لا يُنفَّذ هنا):
--
-- 1) مستخدم نشط يقرأ منشورات الحساب المعطّل: لا صف.
--    select count(*) from public.posts
--    where user_id = '<suspended_user_id>';
--
-- 2) القراءة المباشرة (رابط منشور) تحجب أيضاً:
--    select count(*) from public.posts where id = '<suspended_post_id>';
--
-- 3) الرئيسية والريلز: المحركان SECURITY INVOKER، فالحارس يُطبَّق داخلهما:
--    select count(*) from public.get_personalized_feed(40, 160);
--    select count(*) from public.get_personalized_reels(40, 200);
--
-- 4) بعد انتهاء التعطيل أو رفعه يُعاد الصف فوراً (لا نسخ ولا حذف):
--    update public.aani_admin_suspensions set end_at = now() - interval '1 minute'
--    where user_id = '<suspended_user_id>';
-- =====================================================================
