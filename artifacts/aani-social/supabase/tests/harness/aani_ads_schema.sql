-- =====================================================================
-- بيئة اختبار دنيا لترحيلات الإعلانات العادية على PostgreSQL مؤقت في CI.
--
-- يُطبَّق بعد gifts_test_harness.sql (الأدوار وauth.uid() وpublic.profiles)،
-- وينشئ فقط ما يشير إليه ترحيل إعدادات الإعلانات
-- (20280109000000_aani_ads_settings.sql): فحص صلاحية الإدارة وسجل التدقيق.
-- بعده يُطبَّق ترحيل الإعدادات نفسه كما هو، ثم ترحيل حجوزات الظهور
-- (20280110000000) موضع الاختبار. ليس ترحيلاً، ولا Supabase حقيقي ولا شبكة.
-- =====================================================================

-- فحص الصلاحية الإدارية: في قاعدة الاختبار لا يوجد مستخدم إداري، فكل فحص
-- يُرفض (الاختبار لا يلمس مسار الإدارة، ولا يحتاج صلاحية حقيقية).
create or replace function public.aani_admin_has_permission(p_permission text)
returns boolean
language sql
stable
as $$
  select false
$$;

-- سجل التدقيق: نفس أعمدة الترحيل الحقيقية التي يستخدمها تحديث الإعدادات.
create table if not exists public.aani_admin_audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid not null,
  action text not null,
  target_type text not null,
  target_id uuid,
  reason text not null default '',
  result text not null check (result in ('ok', 'error')),
  ref_type text,
  ref_id text,
  sensitive boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.aani_admin_audit_log enable row level security;
revoke all on table public.aani_admin_audit_log from public, anon, authenticated;
