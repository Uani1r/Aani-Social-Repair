-- =====================================================================
-- Aani Social — تصحيح مسبار: سحب UPDATE على مستوى جدول public.profiles
-- الإصدار: 20271232000100
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على مشروع Supabase الإنتاجي من هذه المهمة.
-- ترحيل جديد يمضي إلى الأمام فقط، ولا يعدّل 20271232000000 ولا يعيد تطبيقه.
--
-- الفجوة التي يسدّها:
--   في PostgreSQL المنح تُجمع ولا تُطرح: منح UPDATE على **الجدول** يمنح كل
--   أعمدته، وسحب منح عمود بعده لا يزيل منح الجدول. وقد كان schema.sql يمنحه
--   (`grant insert, update on public.profiles to authenticated`)، فبقي
--   rose_badge_enabled وis_verified قابلين للكتابة من العميل رغم سحب عمودهما،
--   وكان الحارس وحده هو ما يردّ الطلب — أي طبقة واحدة لا اثنتان.
--   صُحّح السطر في schema.sql وفي fresh_schema_cloudflare_r2.sql إلى
--   `grant insert` وحده، وهذا الترحيل يغلق أثره في قاعدة قائمة.
--   الترحيل 20271232000000 سحب منح الجدول من anon وحده، فلم يكن يضمن غياب
--   منح الجدول من PUBLIC ولا من authenticated إن كانا موجودين قبله.
--
-- ما يفعله هذا الملف:
--   1) سحب UPDATE على مستوى الجدول من PUBLIC وanon وauthenticated.
--   2) إعادة تثبيت منح أعمدة تعديل الملف لـauthenticated بعد السحب: القائمة
--      نفسها التي يمنحها 20271201000005 (كل الأعمدة إلا is_verified
--      وis_deactivated وid وcreated_at وupdated_at)، ويُستثنى معها
--      rose_badge_enabled فلا يُكتب من أي دور عميل.
--      السبب: الترحيل 20271201000005 يمنح الأعمدة قبل أن يوجد منح الجدول في
--      بعض الترتيبات، ومنح الجدول يجعلها زائدة فلا تبقى بعد سحبه. أثبت اختبار
--      CI ذلك: بعد سحب منح الجدول وحده فقد صاحب الحساب UPDATE على username.
--   3) لا يمسّ منح SELECT ولا سياسات RLS ولا الدوال ولا الحارس ولا الصفوف،
--      ولا يُنشئ منحاً لأي عمود محمي (is_verified, is_deactivated,
--      rose_badge_enabled, id, created_at, updated_at).
--   4) idempotent: إعادة التطبيق تحذير لا خطأ، وإعادة المنح لا تغيّر شيئاً.
--
-- الشرط: يُطبَّق بعد 20271232000000 (أعمدة الوسام ومنح الأعمدة).
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0) شرط مسبق واضح بدل فشل غامض
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('public.profiles') is null then
    raise exception 'apply the profiles schema before 20271232000100';
  end if;
  if not exists (
    select 1 from pg_attribute
    where attrelid = 'public.profiles'::regclass
      and attname = 'rose_badge_enabled'
      and not attisdropped
  ) then
    raise exception 'apply 20271232000000 before 20271232000100';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 1) سحب منح الجدول: هو ما يمنح كل الأعمدة
-- ---------------------------------------------------------------------
-- service_role لا يُمسّ هنا: الخادم يحتاج كتابة الملفات، والتقييد المطلوب
-- يخص أدوار العميل وPUBLIC وحدهما.
revoke update on table public.profiles from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2) إعادة تثبيت منح تعديل الملف، ثم منح الإحداثيات والحجم
-- ---------------------------------------------------------------------
-- القائمة نفسها التي يمنحها 20271201000005، ومعها استثناء عمود الوسام.
-- تُحسب من الأعمدة الفعلية فلا تفشل إن غاب عمود (is_deactivated مثلاً).
do $$
declare
  v_allowed_columns text;
begin
  select string_agg(format('%I', a.attname), ', ') into v_allowed_columns
  from pg_attribute a
  where a.attrelid = 'public.profiles'::regclass
    and a.attnum > 0
    and not a.attisdropped
    and a.attname not in (
      'is_verified', 'is_deactivated', 'id', 'created_at', 'updated_at',
      'rose_badge_enabled'
    );

  if v_allowed_columns is not null then
    execute format(
      'grant update (%s) on public.profiles to authenticated',
      v_allowed_columns);
  end if;
end
$$;

-- منح صريح لأعمدة الوسام الثلاثة (مشمولة أعلاه، ويُبقى للتوثيق والضمان).
grant update (rose_badge_x, rose_badge_y, rose_badge_scale)
  on table public.profiles to authenticated;

-- ---------------------------------------------------------------------
-- 3) تحقق بعد التنفيذ: الحارس ليس بديلاً عن غياب المنح
-- ---------------------------------------------------------------------
do $$
begin
  if exists (
    select 1
    from pg_class c
    cross join lateral aclexplode(coalesce(c.relacl, '{}'::aclitem[])) a
    left join pg_roles r on r.oid = a.grantee
    where c.oid = 'public.profiles'::regclass
      and a.privilege_type = 'UPDATE'
      and coalesce(r.rolname, 'PUBLIC') in ('PUBLIC', 'anon', 'authenticated')
  ) then
    raise exception 'the table-level UPDATE revoke on public.profiles did not take effect';
  end if;

  if not has_column_privilege('authenticated', 'public.profiles', 'full_name', 'UPDATE')
     or not has_column_privilege('authenticated', 'public.profiles', 'rose_badge_x', 'UPDATE')
     or not has_column_privilege('authenticated', 'public.profiles', 'rose_badge_y', 'UPDATE')
     or not has_column_privilege('authenticated', 'public.profiles', 'rose_badge_scale', 'UPDATE') then
    raise exception 'the account owner must keep editing the profile and saving the rose placement';
  end if;

  if has_column_privilege('authenticated', 'public.profiles', 'rose_badge_enabled', 'UPDATE')
     or has_column_privilege('authenticated', 'public.profiles', 'is_verified', 'UPDATE')
     or has_column_privilege('anon', 'public.profiles', 'rose_badge_enabled', 'UPDATE') then
    raise exception 'no client role may write the rose flag or the verified flag';
  end if;
end
$$;

commit;
