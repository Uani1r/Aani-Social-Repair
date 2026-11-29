-- إصلاح تصحيحي: سياق أمان حارس الموافقة على التسجيل.
--
-- السبب: الفحص المباشر للمشروع الإنتاجي auqqqwfjxrxizlmeweka أثبت أن
-- public.aani_profiles_onboarding_guard() ما زال SECURITY DEFINER، وأن anon
-- وauthenticated يملكان UPDATE على الجدول نفسه (منح على مستوى الجدول، لا أعمدة).
-- داخل definer يصبح current_user مالك الدالة، فشرط
-- current_user in ('anon','authenticated') لا يتحقق أبداً، والحارس لا يمنع أحداً
-- من كتابة أعمدة الموافقة مباشرة.
-- سجل ترحيلات الإنتاج لم يُقرأ من هذه الجولة (مفتاح Management API مرفوض)، فلا
-- يُدَّعى أن الملف الأصلي غائب عن السجل. الثابت أن تعديل ملف سُجّل إصداره لا
-- يُعاد تطبيقه على القاعدة، لذلك يأتي الإصلاح ترحيلاً جديداً لاحقاً لا تعديلاً
-- في 20270314000000.
--
-- ما لا يفعله هذا الملف، عمداً:
--   * لا يغيّر منح الجدول أو الأعمدة لأي دور، ولا RLS، ولا أي سياسة.
--   * لا يعيد إنشاء الجداول أو الفهارس أو سجل الأسماء، ولا يعيد التهيئة.
--   * لا يلمس aani_complete_onboarding: تبقى SECURITY DEFINER، وهي المسار الوحيد
--     الذي يكتب أعمدة الموافقة (current_user داخلها مالكها لا العميل).
-- إعادة التطبيق آمنة: create or replace، وإعادة إنشاء المشغّل بنفس الاسم والشكل.

begin;

-- 0) شرط مسبق: الإصلاح يفترض أن aani_complete_onboarding هي المسار الوحيد
--    المسموح، أي أنها SECURITY DEFINER. إن لم تكن كذلك في القاعدة، يفشل الترحيل
--    كاملاً بلا أي تغيير بدل أن يُغلق التسجيل على المستخدمين.
do $$
declare
  v_total integer;
  v_definer integer;
begin
  select count(*), count(*) filter (where p.prosecdef)
    into v_total, v_definer
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = 'aani_complete_onboarding';

  if v_total = 0 or v_definer <> v_total then
    raise exception 'aani_complete_onboarding must exist and be SECURITY DEFINER before the guard fix';
  end if;
end $$;

-- 1) الدالة: نفس الاسم والتوقيع، ونفس منطق التحقق ورسائل الرفض، وsearch_path فارغ.
--    security invoker وحدها هي التغيير: current_user يصبح المستدعي الحقيقي.
create or replace function public.aani_profiles_onboarding_guard()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') then
    if new.onboarding_completed_at is distinct from old.onboarding_completed_at then
      raise exception 'onboarding_completed_at changes only through aani_complete_onboarding'
        using errcode = '42501';
    end if;
    if new.terms_accepted_at is distinct from old.terms_accepted_at
       or new.terms_version is distinct from old.terms_version then
      raise exception 'the consent record changes only through aani_complete_onboarding'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

-- 2) المشغّل: نفسه BEFORE UPDATE ... FOR EACH ROW، ويُعاد إنشاؤه بنفس الاسم حتى
--    لا يبقى مشغّل قديم معلّق على تعريف آخر.
drop trigger if exists aani_profiles_onboarding_guard_trg on public.profiles;
create trigger aani_profiles_onboarding_guard_trg
  before update on public.profiles
  for each row execute function public.aani_profiles_onboarding_guard();

commit;
