-- بيئة اختبار مكافأة الإعلان: تعطيل الحساب (للفحص الخادمي) فقط.
-- تُشغَّل بعد gifts_test_harness.sql وترحيل مصادر الأرصدة، وقبل ترحيل
-- 20280108000000_aani_ad_rewards.sql. لا تمسّ الإنتاج ولا تنشئ بيانات.
create table if not exists public.aani_test_suspensions (
  user_id uuid primary key
);

-- نفس تعريف الإنتاج (20271201000001): Boolean لتعطيل فعّال.
create or replace function public.aani_admin_is_suspended(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.aani_test_suspensions as suspension
    where suspension.user_id = p_user_id
  );
$$;
revoke all on function public.aani_admin_is_suspended(uuid)
  from public, anon, authenticated;
