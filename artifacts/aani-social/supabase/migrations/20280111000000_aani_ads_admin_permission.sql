-- =====================================================================
-- صلاحية `admin.ads.manage` في RBAC الافتراضي للنطاق الإداري.
--
-- المشكلة: `_aani_admin_default_permissions('admin')` لا تضم هذه الصلاحية،
-- فالحساب الإداري يرى الأقسام التسعة السابقة ويُرفض في قسم الإعلانات من
-- الخادم: `aani_admin_ads_settings` و`aani_admin_ads_update_settings` ترفع
-- AANI_ADMIN_FORBIDDEN لأن `aani_admin_has_permission` يعتمد هذه القائمة
-- وحدها. إضافة المفتاح إلى كتالوج TypeScript لا تمنح شيئاً خادمياً.
--
-- ما يفعله (idempotent، ولا يوسّع أي نطاق آخر):
--   1) إعادة تعريف `_aani_admin_default_permissions` بمصفوفاتها الحالية
--      تماماً (المالية 5، الرسمية 3، الإدارية 10 من 20280105000000)،
--      وإضافة `admin.ads.manage` إلى مصفوفة 'admin' وحدها (11).
--   2) لا صف تفويض جديد، ولا دور جديد، ولا تغيير على
--      `_aani_admin_opt_in_permissions` ولا على `aani_admin_permissions`،
--      فالنطاق المالي والرسمي والحسابات العادية لا تحصل على الصلاحية.
--   3) لا يُمسّ أي جدول إعدادات أو ظهور، ولا يُطبَّق شيء على الإنتاج هنا.
-- =====================================================================
begin;

create or replace function public._aani_admin_default_permissions(p_capability text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case p_capability
    when 'financial' then array[
      'financial.balance.read',
      'financial.payments.read',
      'financial.transfers.write',
      'financial.withdrawals.manage',
      'financial.records.read'
    ]
    when 'admin' then array[
      'admin.users.manage',
      'admin.users.suspend',
      'admin.users.delete',
      'admin.content.moderate',
      'admin.posts.recommend',
      'admin.reports.review',
      'admin.messages.review',
      'admin.roles.delegate',
      'admin.system.diagnostics',
      'admin.ads.manage',
      'admin.audit.read'
    ]
    when 'official' then array[
      'core.official.posts.create',
      'core.official.announcements.create',
      'core.official.notifications.send'
    ]
    else array[]::text[]
  end;
$$;
revoke all on function public._aani_admin_default_permissions(text)
  from public, anon, authenticated;

commit;
