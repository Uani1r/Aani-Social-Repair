-- =====================================================================
-- Aani Social — لوحة الإدارة: طبقة RBAC الدقيقة (إضافة آمنة، لا إعادة إنشاء)
-- الإصدار: 20271201000000
-- =====================================================================
-- ⚠️ تحذير إلزامي: هذا الترحيل للمراجعة فقط. لا يُطبَّق على مشروع Supabase
--    الإنتاجي من هذه المهمة. يُراجع ويُطبَّق يدوياً بعد موافقة مستقلة.
--
-- العلاقة بالنظام الحالي (PR #138):
--   - لا يُعيد هذا الترحيل إنشاء RBAC السابق ولا يعيد تطبيق migrations قديمة.
--   - يعتمد على دوال النظام القائمة (aani_current_account_role / aani_has_permission)
--     دون تعديلها، ويضيف طبقة دقيقة قابلة للتوسعة فوقها.
--   - SEPARATION: النطاق المالي (financial) والنطاق الإداري (admin) منفصلان
--     تماماً؛ لا دور يملك النطاقين معاً.
--
-- التوزيع المعتمد (يُفرض خادمياً من جدول aani_admin_accounts):
--   anilaw2000@gmail.com      → financial (خزينة وأموال فقط، ممنوع من المجتمع؛
--                                          يبقى مرتبطاً بـ sandbox.founders)
--   ani.mohammed2000@gmail.com → admin     (إدارة المجتمع الكاملة، ممنوع من المالي)
--   ilawyerm.a.a@gmail.com     → official  (نشر وإعلانات وتنبيهات رسمية فقط: لا
--                                          إدارة مستخدمين، لا تعطيل، لا حذف محتوى،
--                                          لا مراجعة رسائل، لا مالية، ولا دخول
--                                          لوحة الإدارة المجتمعية)
--   أي حساب آخر             → none      (حساب عادي، لا صلاحيات إدارية/مالية/رسمية)
--
-- النطاق official مستقل: لا يُمنح admin لمجرد تمكين النشر الرسمي، ولا يُمنح
-- official أي صلاحية إدارية مجتمعية. النطاقات الثلاثة (financial/admin/official)
-- لا تتقاطع: كل حساب في نطاق واحد فقط.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1) جدول الحسابات الإدارية/المالية (مصدر الحقيقة الخادمي للأدوار)
-- ---------------------------------------------------------------------
create table if not exists public.aani_admin_accounts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  capability text not null check (capability in ('financial', 'admin', 'official')),
  source_email text,
  created_at timestamptz not null default now()
);

-- القيد يُعاد بناؤه أيضاً: قاعدة سبق أن طُبِّق عليها الترحيل قبل إضافة النطاق
-- الرسمي تحمل القيد القديم (financial, admin) ولا يغيّره create table if not exists.
alter table public.aani_admin_accounts
  drop constraint if exists aani_admin_accounts_capability_check;
alter table public.aani_admin_accounts
  add constraint aani_admin_accounts_capability_check
  check (capability in ('financial', 'admin', 'official'));

comment on table public.aani_admin_accounts is
  'Accounts with a financial/admin/official capability. Server-side source of truth; no client write.';
comment on column public.aani_admin_accounts.capability is
  'financial (treasury only) | admin (community management) | official (official publishing only). Never combined.';

alter table public.aani_admin_accounts enable row level security;
-- لا سياسة للعميل: القراءة/الكتابة عبر دوال security-definer أو service_role فقط.
revoke all on table public.aani_admin_accounts from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2) جدول التفويض (منح/سحب صلاحيات مفوّضة مضبوطة)
-- ---------------------------------------------------------------------
create table if not exists public.aani_admin_permissions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  permission text not null,
  granted_by uuid references auth.users (id) on delete set null,
  reason text not null default '',
  granted_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  unique (user_id, permission)
);

comment on table public.aani_admin_permissions is
  'Delegated admin permissions. Only admin-capability accounts may grant, only delegable permissions, never financial.';

create index if not exists aani_admin_permissions_user_idx
  on public.aani_admin_permissions (user_id, revoked_at, expires_at);

alter table public.aani_admin_permissions enable row level security;
revoke all on table public.aani_admin_permissions from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 3) تعبئة الحسابات الثلاثة (تحلّ البريد إلى id من auth.users خادمياً)
--    idempotent: upsert يصحّح التوزيع على قاعدة سبق تطبيقها، ولا يمس أي
--    حساب آخر (أي حساب غير هذه العناوين يبقى بلا صف → نطاقه none).
-- ---------------------------------------------------------------------
insert into public.aani_admin_accounts (user_id, capability, source_email)
select u.id, v.capability, v.email
from (values
  ('anilaw2000@gmail.com', 'financial'),
  ('ani.mohammed2000@gmail.com', 'admin'),
  ('ilawyerm.a.a@gmail.com', 'official')
) as v (email, capability)
join auth.users u on lower(u.email) = v.email
on conflict (user_id) do update
  set capability = excluded.capability,
      source_email = excluded.source_email;

-- ---------------------------------------------------------------------
-- 4) دوال مساعدة (security-definer، search_path فارغ، هوية من auth.uid())
-- ---------------------------------------------------------------------

-- النطاق الحالي للجلسة (financial | admin | official | null).
create or replace function public._aani_admin_capability()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select a.capability
  from public.aani_admin_accounts a
  where a.user_id = auth.uid()
  limit 1;
$$;

-- هل المستخدم محمي (أحد الحسابات الثلاثة)؟
create or replace function public._aani_admin_is_protected(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.aani_admin_accounts a where a.user_id = p_user_id
  );
$$;

-- الصلاحيات الافتراضية لنطاق (قبل التفويض).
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
      'admin.audit.read'
    ]
    -- النطاق الرسمي: النشر الرسمي فقط (لا إدارة، لا تعطيل، لا حذف محتوى،
    -- لا مراجعة رسائل، لا مالية). مفاتيح النشر الرسمية القديمة نفسها.
    when 'official' then array[
      'core.official.posts.create',
      'core.official.announcements.create',
      'core.official.notifications.send'
    ]
    else array[]::text[]
  end;
$$;

-- الصلاحيات الفعلية للجلسة: الافتراضية + المفوّضة غير المنتهية.
-- (التفويض لا يوسّع النطاق المالي أبداً؛ المفوّض إداري فقط.)
create or replace function public.aani_admin_actor()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_cap text;
  v_perms text[];
begin
  if v_uid is null then
    return jsonb_build_object('userId', null, 'capability', 'none', 'permissions', '[]'::jsonb, 'authenticated', false);
  end if;

  v_cap := public._aani_admin_capability();
  if v_cap is null then
    return jsonb_build_object('userId', v_uid, 'capability', 'none', 'permissions', '[]'::jsonb, 'authenticated', true);
  end if;

  select coalesce(array_agg(p.permission), '{}')
    into v_perms
  from public.aani_admin_permissions p
  where p.user_id = v_uid
    and p.revoked_at is null
    and (p.expires_at is null or p.expires_at > now())
    -- التفويض لا يوسّع إلا النطاق الإداري المجتمعي؛ النطاقان المالي والرسمي
    -- افتراضيان فقط ولا يقبلان صفوف تفويض.
    and v_cap = 'admin'
    -- لا تُ honor أي صلاحية خارج نطاق الدور (حماية مزدوجة).
    and p.permission = any (public._aani_admin_default_permissions(v_cap));

  return jsonb_build_object(
    'userId', v_uid,
    'capability', v_cap,
    'permissions', to_jsonb(v_perms),
    'authenticated', true
  );
end;
$$;

-- هل يملك auth.uid() صلاحية معينة؟ (fail-closed)
create or replace function public.aani_admin_has_permission(p_permission text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_cap text;
begin
  if v_uid is null then
    return false;
  end if;
  v_cap := public._aani_admin_capability();
  if v_cap is null then
    return false;
  end if;

  -- ضمن الافتراضي؟
  if p_permission = any (public._aani_admin_default_permissions(v_cap)) then
    return true;
  end if;

  -- النطاق المالي والنطاق الرسمي لا يقبلان تفويضاً إضافياً: افتراضيان فقط.
  if v_cap in ('financial', 'official') then
    return false;
  end if;

  -- تفويض إداري فعّال (غير منتهٍ، غير ملغى، ضمن نطاق admin).
  return exists (
    select 1
    from public.aani_admin_permissions p
    where p.user_id = v_uid
      and p.permission = p_permission
      and p.revoked_at is null
      and (p.expires_at is null or p.expires_at > now())
      and p.permission = any (public._aani_admin_default_permissions('admin'))
  );
end;
$$;

create or replace function public.aani_admin_is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public._aani_admin_capability() = 'admin';
$$;

create or replace function public.aani_admin_is_financial()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public._aani_admin_capability() = 'financial';
$$;

-- النطاق الرسمي مستقل: صحيح للحساب الرسمي فقط، ولا يدخل لوحة الإدارة.
create or replace function public.aani_admin_is_official()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public._aani_admin_capability() = 'official';
$$;

-- ---------------------------------------------------------------------
-- 5) منح التنفيذ: authenticated فقط (لا anon). كل الأفعال الحساسة تتحقق
--    داخلياً من النطاق والصلاحية.
-- ---------------------------------------------------------------------
revoke all on function public._aani_admin_capability() from public, anon, authenticated;
revoke all on function public._aani_admin_is_protected(uuid) from public, anon, authenticated;
revoke all on function public._aani_admin_default_permissions(text) from public, anon, authenticated;

revoke all on function public.aani_admin_actor() from public, anon;
revoke all on function public.aani_admin_has_permission(text) from public, anon;
revoke all on function public.aani_admin_is_admin() from public, anon;
revoke all on function public.aani_admin_is_financial() from public, anon;
revoke all on function public.aani_admin_is_official() from public, anon;

grant execute on function public.aani_admin_actor() to authenticated;
grant execute on function public.aani_admin_has_permission(text) to authenticated;
grant execute on function public.aani_admin_is_admin() to authenticated;
grant execute on function public.aani_admin_is_financial() to authenticated;
grant execute on function public.aani_admin_is_official() to authenticated;

commit;