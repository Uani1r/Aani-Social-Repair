-- =====================================================================
-- Aani Social — تصحيح مسبار: سحب UPDATE على مستوى جدول public.profiles
-- الإصدار: 20271232000100
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على مشروع Supabase الإنتاجي من هذه المهمة.
-- ترحيل جديد يمضي إلى الأمام فقط، ولا يعدّل 20271232000000 ولا يعيد تطبيقه.
--
-- الفجوة التي يسدّها:
--   في PostgreSQL المنح تُجمع ولا تُطرح: منح UPDATE على **الجدول** يمنح كل
--   أعمدته، وسحب منح عمود بعده لا يزيل منح الجدول. فإذا بقي
--   `grant update on public.profiles ...` (كما في schema.sql:
--   grant insert, update on public.profiles to authenticated) بقي
--   rose_badge_enabled قابلاً للكتابة من العميل رغم سحب عموده، وكان الحارس
--   وحده هو ما يردّ الطلب — أي طبقة واحدة لا اثنتان.
--   الترحيل 20271232000000 سحب منح الجدول من anon وحده، فلم يكن يضمن غياب
--   منح الجدول من PUBLIC ولا من authenticated إن كانا موجودين قبله.
--
-- ما يفعله هذا الملف:
--   1) سحب UPDATE على مستوى الجدول من PUBLIC وanon وauthenticated.
--   2) إعادة تثبيت منح الأعمدة الثلاثة (rose_badge_x, rose_badge_y,
--      rose_badge_scale) لـauthenticated بعد السحب: منح الجدول قد يكون سابقاً
--      لمنح العمود عند بعض الترتيبات، فلا يُترك حفظ موضع الوردة للاحتمال.
--      rose_badge_enabled لا يُمنح لأي دور عميل — لا هنا ولا في 20271232000000.
--   3) لا يمسّ منح UPDATE على بقية أعمدة الملف الشخصي، ولا منح SELECT.
--   4) لا يمسّ سياسات RLS ولا الدوال ولا الحارس ولا صفوف data.
--   5) idempotent: إعادة التطبيق لا تُفشل الترحيل (سحب منح غير موجود تحذير
--      لا خطأ، وإعادة المنح لا تغيّر شيئاً).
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
-- 2) تثبيت منح الأعمدة الثلاثة لصاحب الحساب
-- ---------------------------------------------------------------------
-- هذا هو المنح الوحيد للكتابة على أعمدة الوسام، وهو ما يحفظ به صاحب الحساب
-- موضع وردته وحجمها. rose_badge_enabled غير مشمول إطلاقاً.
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

  if not has_column_privilege('authenticated', 'public.profiles', 'rose_badge_x', 'UPDATE')
     or not has_column_privilege('authenticated', 'public.profiles', 'rose_badge_y', 'UPDATE')
     or not has_column_privilege('authenticated', 'public.profiles', 'rose_badge_scale', 'UPDATE') then
    raise exception 'the account owner must keep saving the rose placement';
  end if;

  if has_column_privilege('authenticated', 'public.profiles', 'rose_badge_enabled', 'UPDATE')
     or has_column_privilege('anon', 'public.profiles', 'rose_badge_enabled', 'UPDATE') then
    raise exception 'no client role may write rose_badge_enabled';
  end if;
end
$$;

commit;
