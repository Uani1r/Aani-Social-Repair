-- =====================================================================
-- Aani Social — تعليقات الحساب المعطّل + إغلاق مسار القراءة بلا جلسة
-- الإصدار: 20271222000000
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على الإنتاج من هذه المهمة.
-- يعتمد على 20271220000000 (aani_account_content_hidden).
--
-- الجزء (أ) — التعليقات: منشورات الحساب المعطّل وقصصه محجوبة في
-- 20271220000000، لكن تعليقاته على منشورات الآخرين كانت تُقرأ من الجميع
-- (تعليقات نصية ومرفقاتها تُحلّ عبر وسائط التعليق). حارس تقييدي واحد على
-- public.comments بنفس مساعد المحتوى:
--   using (not public.aani_account_content_hidden(user_id))
-- فيسقط التعليق لكل قارئ مصادق، ويعود مع إعادة التفعيل بلا نسخ ولا حذف.
-- لا تُمسّ سياسات الإدخال/التعديل/الحذف، ولا تعليقات الحسابات النشطة.
--
-- الجزء (ب) — المسار العام (بلا تسجيل دخول): التطبيق يفتح على بوابة
-- الجلسة (authGate.ts: بلا مستخدم ⇒ signin) ولا يقرأ المحتوى قبلها، لكن
-- مفتاح anon في PostgREST كان يستطيع قراءة منشورات وقصص وتعليقات
-- الحسابات النشطة **والمعطّلة** (سياسة anon على public.posts من
-- schema.sql). ولا يوجد حارس anon للمحتوى المعطّل إلا بمنح مساعد
-- التعطيل لـanon — وهو كشف لحالة التعطيل لكل زائر. لذلك يُغلق المسار
-- نفسه: يُسحب SELECT من anon على الجداول الثلاثة (جدولاً وأعمدةً).
-- لا تغيير لـauthenticated ولا لأي مسار داخلي.
--
-- خارج هذا الترحيل صراحةً: عدّادات التفاعل (aani_post_interaction_rows)
-- لا تحمل نصاً؛ صفوف likes/reposts/bookmarks/post_shares تقرأها صاحبها فقط
-- (سياساتها own-only) فلا تكشف محتوى معطّل؛ البلاغات والتدقيق والمالي
-- كما هي. إعادة التطبيق آمنة (drop policy if exists + revoke متكرر).
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 0) شروط مسبقة
-- ---------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.aani_account_content_hidden(uuid)') is null then
    raise exception 'apply 20271220000000 (content guard helper) before 20271222000000';
  end if;
  if to_regclass('public.comments') is null then
    raise exception 'apply the comment management migrations before 20271222000000';
  end if;
  if to_regclass('public.posts') is null or to_regclass('public.stories') is null then
    raise exception 'apply the social features migrations before 20271222000000';
  end if;
  if not exists (
    select 1 from pg_class
    where oid = 'public.comments'::regclass and relrowsecurity
  ) then
    raise exception 'RLS must be enabled on public.comments before 20271222000000';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 1) حارس تقييدي على التعليقات (الحساب المصادق وحده، مثل المنشورات)
-- ---------------------------------------------------------------------
drop policy if exists aani_suspended_author_read_guard on public.comments;
create policy aani_suspended_author_read_guard on public.comments
  as restrictive for select to authenticated
  using (not public.aani_account_content_hidden(user_id));

-- ---------------------------------------------------------------------
-- 2) لا قراءة مجهولة (بلا جلسة) للمحتوى: جدولاً وأعمدةً
--    (سحب متكرر: إعادة التطبيق لا تفشل إن كانت المنح غائبة).
-- ---------------------------------------------------------------------
do $$
declare
  v_table text;
  v_column text;
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    raise warning 'دور anon غير موجود — لا مسار مجهول لإغلاقه';
    return;
  end if;

  foreach v_table in array array['posts', 'stories', 'comments'] loop
    if to_regclass(format('public.%I', v_table)) is null then
      continue;
    end if;

    execute format('revoke select on table public.%I from anon', v_table);

    for v_column in
      select attribute.attname
      from pg_attribute as attribute
      where attribute.attrelid = to_regclass(format('public.%I', v_table))
        and attribute.attnum > 0
        and not attribute.attisdropped
    loop
      execute format(
        'revoke select (%I) on table public.%I from anon',
        v_column, v_table
      );
    end loop;

    raise notice 'anon لا يقرأ public.%: الجدول والأعمدة', v_table;
  end loop;
end
$$;

-- ---------------------------------------------------------------------
-- 3) تحقق داخلي: السياسة والصلاحيات، والحسابات النشطة لم تُمسّ
-- ---------------------------------------------------------------------
do $$
declare
  v_policy record;
  v_table text;
begin
  select permissive, cmd, roles, coalesce(qual, '') as qual
    into v_policy
  from pg_policies
  where schemaname = 'public'
    and tablename = 'comments'
    and policyname = 'aani_suspended_author_read_guard';

  if v_policy.permissive is distinct from 'RESTRICTIVE'
     or v_policy.cmd is distinct from 'SELECT' then
    raise exception 'ASSERT: the comments guard must be a restrictive select policy';
  end if;
  if coalesce(v_policy.qual, '') not ilike '%aani_account_content_hidden%'
     or coalesce(v_policy.qual, '') not ilike '%user_id%' then
    raise exception 'ASSERT: the comments guard must check the author suspension';
  end if;
  if not ('authenticated' = any(v_policy.roles)) then
    raise exception 'ASSERT: the comments guard must target authenticated';
  end if;
  if 'anon' = any(v_policy.roles) or 'public' = any(v_policy.roles) then
    raise exception 'ASSERT: the comments guard must not target anon or PUBLIC';
  end if;

  -- العميل المصادق يبقى قارئاً (لا كسر لقراءة الحسابات النشطة).
  foreach v_table in array array['posts', 'stories', 'comments'] loop
    if not has_table_privilege('authenticated', format('public.%I', v_table), 'SELECT') then
      raise exception 'ASSERT: authenticated lost SELECT on public.%', v_table;
    end if;
    if has_table_privilege('anon', format('public.%I', v_table), 'SELECT') then
      raise exception 'ASSERT: anon can still read public.%', v_table;
    end if;
    if has_any_column_privilege('anon', format('public.%I', v_table), 'SELECT') then
      raise exception 'ASSERT: anon can still read columns of public.%', v_table;
    end if;
  end loop;

  -- المساعد نفسه لم يُمنح لـanon (لا كشف حالة التعطيل للزوار).
  if has_function_privilege('anon', 'public.aani_account_content_hidden(uuid)', 'EXECUTE') then
    raise exception 'ASSERT: the content guard helper must stay non-anon-callable';
  end if;
end
$$;

notify pgrst, 'reload schema';

commit;

-- =====================================================================
-- تحقق يدوي اختياري بعد التطبيق (قراءة فقط، لا يُنفَّذ هنا):
--
-- 1) تعليق الحساب المعطّل لا يظهر: select count(*) from public.comments
--    where user_id = '<suspended_user_id>';   -- 0 لقارئ مصادق نشط
-- 2) مفتاح anon لا يقرأ المحتوى: طلب PostgREST بمفتاح anon ⇒ 401/403.
-- 3) بعد انتهاء التعطيل يعود التعليق فوراً (بلا نسخ ولا حذف).
-- =====================================================================
