-- =====================================================================
-- Aani Social — توحيد مصدر RBAC بين النظام القديم (PR #138) والجديد
-- الإصدار: 20271201000003
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على الإنتاج من هذه المهمة.
-- يعتمد على 20271201000000 (aani_admin_accounts + aani_admin_has_permission).
--
-- الهدف: مصدر قرار خادمي واحد (aani_admin_accounts) ينفذ على المسارات
-- القديمة والجديدة. لا يُعيد إنشاء RBAC القديم من الصفر ولا يعيد تطبيق
-- الترحيل 20261128131724؛ فقط يعيد تعريف الدوال الأربع القديمة (المعروفة
-- التواقيع) لتفوّض إلى المصدر المعتمد، مع الحفاظ على منح التنفيذ.
--
-- خريطة النطاق → الدور القديم (للتوافق):
--   financial → 'founder'  (يرفع لوحة المؤسس/المالية عبر sandbox.founders،
--                            لكن بوابات المجتمع تُصبح admin-only أدناه)
--   admin     → 'admin'    (إدارة المجتمع)
--   official  → 'official' (نشر وإعلانات رسمية فقط؛ لا لوحة إدارة ولا مالية)
--   none      → 'user'     (حساب عادي)
--
-- الصلاحيات المالية الفعلية تبقى مرتبطة بـ sandbox.founders (لا تُمس هنا).
-- =====================================================================

begin;

-- الدور القديم مشتق من النطاق المعتمد.
create or replace function public.aani_current_account_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case public._aani_admin_capability()
    when 'financial' then 'founder'
    when 'admin'     then 'admin'
    when 'official'  then 'official'
    else 'user'
  end;
$$;

create or replace function public.aani_is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public._aani_admin_capability() = 'admin';
$$;

-- النطاق الرسمي محفوظ ومستقل: صحيح للحساب الرسمي فقط، ولا يمنح أي صلاحية
-- إدارية مجتمعية (ولا يدخل لوحة الإدارة، ولا يمس المالية).
create or replace function public.aani_is_official()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public._aani_admin_capability() = 'official';
$$;

-- الصلاحية القديمة تفوّض إلى المصدر المعتمد. المفاتيح المالية القديمة
-- تُمنح للنطاق المالي فقط، ومفاتيح المجتمع للنطاق الإداري فقط.
create or replace function public.aani_has_permission(p_permission text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cap text;
begin
  if auth.uid() is null then
    return false;
  end if;
  v_cap := public._aani_admin_capability();
  if v_cap is null then
    return false;
  end if;

  if v_cap = 'financial' then
    -- المالي: صلاحيات الخزينة والعمليات المالية المعتمدة فقط. لا إدارة أدوار،
    -- ولا إدارة حسابات، ولا أي صلاحية إدارية مجتمعية، ولا صلاحية نشر رسمي.
    return p_permission in (
      'core.founder.financial.read',
      'core.founder.financial.write'
    );
  end if;

  if v_cap = 'official' then
    -- الرسمي: النشر والإعلانات والتنبيهات الرسمية فقط. لا إدارة مستخدمين،
    -- ولا تعطيل، ولا حذف محتوى، ولا مراجعة رسائل، ولا مالية، ولا إدارة.
    return p_permission in (
      'core.official.posts.create',
      'core.official.announcements.create',
      'core.official.notifications.send'
    );
  end if;

  -- نطاق إداري (المجتمع): مفاتيح المجتمع القديمة + أي صلاحية إدارية معتمدة.
  -- صلاحيات النشر الرسمي ليست جزءاً من هذا النطاق: النطاق الرسمي مستقل.
  if p_permission in (
    'core.admin.users.manage',
    'core.admin.reports.manage',
    'core.admin.content.moderate',
    'core.admin.audit.read',
    'core.accounts.read'
  ) then
    return true;
  end if;

  return public.aani_admin_has_permission(p_permission);
end;
$$;

-- منح التنفيذ: authenticated فقط (لا anon).
revoke all on function public.aani_current_account_role() from public, anon;
revoke all on function public.aani_is_admin() from public, anon;
revoke all on function public.aani_is_official() from public, anon;
revoke all on function public.aani_has_permission(text) from public, anon;

grant execute on function public.aani_current_account_role() to authenticated;
grant execute on function public.aani_is_admin() to authenticated;
grant execute on function public.aani_is_official() to authenticated;
grant execute on function public.aani_has_permission(text) to authenticated;

commit;