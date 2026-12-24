-- =====================================================================
-- إصلاح منح admin.gifts.grant فعلياً (ترحيل مستقل، قابل لإعادة التطبيق).
--
-- المشكلة: _aani_admin_delegable_permissions() كانت تستخرج الصلاحيات من
-- _aani_admin_default_permissions('admin') فقط، فلا تشمل admin.gifts.grant
-- (صلاحية اختيارية). و aani_admin_grant_permission() كانت ترفض المنح
-- إذا لم يكن المسؤول يملك الصلاحية بنفسه. والنتيجة: RPC المنح يفشل،
-- والصلاحية لا تظهر في aani_admin_actor() للحساب العادي، ولا أهلية
-- الهدايا المجانية.
--
-- ما يفعله (idempotent، ولا يوسّع المالي/الرسمي):
--   1) _aani_admin_opt_in_permissions() = problem_reports.read + gifts.grant.
--   2) _aani_admin_delegable_permissions() = افتراضية admin (دون إدارة
--      الأدوار) ∪ الصلاحيات الاختيارية. (gifts.grant قابلة للتفويض now.)
--   3) _aani_admin_effective_permissions() تحتسب المنحة الصريحة
--      لـ gifts.grant للحساب العادي (capability 'none').
--   4) aani_admin_has_permission(): gifts.grant اختيارية → false افتراضياً
--      (تحتاج منحاً صريحاً).
--   5) aani_admin_grant_permission(): حامل admin.roles.delegate يمكنه منح
--      gifts.grant (وكل اختيارية) دون امتلاكها. بقية الصلاحيات تتطلب
--      امتلاك المفوّض. منع الذات/المحمي/المعطّل/غير المخوّل يبقى.
--   6) aani_admin_revoke_permission(): سحب gifts.grant يفقد الأهلية فوراً.
--   7) aani_can_send_gifts_free() وأهلية الهدايا.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 1) الصلاحيات الافتراضية (admin يشمل ads.manage من 20280111؛
--    gifts.grant و problem_reports.read اختياريتان، لا افتراضيتان).
-- ---------------------------------------------------------------------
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

-- ---------------------------------------------------------------------
-- 2) الصلاحيات الاختيارية (غير ممنوحة تلقائياً لأي حساب).
-- ---------------------------------------------------------------------
create or replace function public._aani_admin_opt_in_permissions()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    'admin.problem_reports.read',
    'admin.gifts.grant'
  ]::text[]
$$;
revoke all on function public._aani_admin_opt_in_permissions()
  from public, anon, authenticated;

create or replace function public._aani_admin_is_opt_in(p_permission text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_permission = any (public._aani_admin_opt_in_permissions())
$$;
revoke all on function public._aani_admin_is_opt_in(text)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 3) الصلاحيات القابلة للتفويض = افتراضية admin (دون إدارة الأدوار)
--    ∪ الصلاحيات الاختيارية. (gifts.grant قابلة للتفويض now.)
-- ---------------------------------------------------------------------
create or replace function public._aani_admin_delegable_permissions()
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(d.permission order by d.permission), '{}'::text[])
  from (
    select defaulted.permission
    from unnest(public._aani_admin_default_permissions('admin')) as defaulted (permission)
    where defaulted.permission <> 'admin.roles.delegate'
    union
    select opted.permission
    from unnest(public._aani_admin_opt_in_permissions()) as opted (permission)
  ) as d;
$$;
revoke all on function public._aani_admin_delegable_permissions()
  from public, anon, authenticated;

create or replace function public._aani_admin_is_delegable(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(p_permission = any (public._aani_admin_delegable_permissions()), false);
$$;
revoke all on function public._aani_admin_is_delegable(text)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 4) الصلاحيات الفعلية: الافتراضية (دون المسحوبة) + الممنوحة صراحةً.
--    gifts.grant (اختيارية) تُحتسب للحساب العادي (capability 'none')
--    عند وجود منحة صريحة غير منتهية/غير مسحوبة.
-- ---------------------------------------------------------------------
create or replace function public._aani_admin_effective_permissions(
  p_user_id uuid,
  p_capability text
)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  with capability as (
    select coalesce(p_capability, 'none') as capability
  ),
  defaults as (
    select d.permission
    from capability c
    cross join lateral unnest(public._aani_admin_default_permissions(c.capability)) as d (permission)
  ),
  overrides as (
    select
      o.permission,
      case when o.revoked_at is null then 'granted' else 'revoked' end as state
    from public.aani_admin_permissions o
    cross join capability c
    where o.user_id = p_user_id
      and c.capability in ('admin', 'none')
      and o.permission = any (public._aani_admin_delegable_permissions())
      and (o.revoked_at is not null or o.expires_at is null or o.expires_at > now())
  ),
  resolved as (
    select d.permission
    from defaults d
    where not exists (
      select 1
      from overrides o
      where o.permission = d.permission
        and o.state = 'revoked'
    )
    union
    select o.permission
    from overrides o
    where o.state = 'granted'
  )
  select coalesce(array_agg(r.permission order by r.permission), '{}'::text[])
  from resolved r;
$$;
revoke all on function public._aani_admin_effective_permissions(uuid, text)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 5) aani_admin_has_permission: gifts.grant اختيارية → false افتراضياً.
-- ---------------------------------------------------------------------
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
  v_state text;
begin
  if v_uid is null then
    return false;
  end if;

  v_cap := coalesce(public._aani_admin_capability(), 'none');

  -- المالي والرسمي: افتراضيان فقط، ولا يقبلان أي تفويض.
  if v_cap in ('financial', 'official') then
    return p_permission = any (public._aani_admin_default_permissions(v_cap));
  end if;

  -- إدارة الأدوار لا تُفوَّض أبداً: للحساب الإداري افتراضاً فقط.
  if p_permission = 'admin.roles.delegate' then
    return v_cap = 'admin';
  end if;

  -- صلاحية خارج نطاق اللوحة (مالية/رسمية) لا تُمنح لحساب إداري أو عادي.
  if not public._aani_admin_is_delegable(p_permission) then
    return false;
  end if;

  v_state := public._aani_admin_override_state(v_uid, p_permission);

  if v_state = 'revoked' then
    return false;
  end if;
  if v_state = 'granted' then
    return true;
  end if;

  -- الصلاحية الاختيارية لا تُمنح افتراضياً: تحتاج منحاً فردياً.
  if public._aani_admin_is_opt_in(p_permission) then
    return false;
  end if;

  -- بلا قرار صريح: الافتراضي للحساب الإداري وحده.
  return v_cap = 'admin';
end;
$$;
revoke all on function public.aani_admin_has_permission(text) from public, anon;
grant execute on function public.aani_admin_has_permission(text) to authenticated;

-- ---------------------------------------------------------------------
-- 6) aani_admin_grant_permission: حامل admin.roles.delegate يمكنه منح
--    gifts.grant (وكل اختيارية) دون امتلاكها. بقية الصلاحيات تتطلب
--    امتلاك المفوّض. منع الذات/المحمي/المعطّل/غير المخوّل يبقى.
-- ---------------------------------------------------------------------
create or replace function public.aani_admin_grant_permission(
  p_user_id uuid,
  p_permission text,
  p_reason text,
  p_expires_at timestamptz
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_target uuid := p_user_id;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if auth.uid() is null then
    return jsonb_build_object(
      'ok', false,
      'error', 'الجلسة غير موثقة: لا تُعدَّل الصلاحيات.');
  end if;

  if not public.aani_admin_has_permission('admin.roles.delegate') then
    return public._aani_admin_refuse(
      'grant_permission', v_target, p_permission, p_reason,
      'لا تملك صلاحية إدارة الأدوار: لا منح ولا تغيير.');
  end if;
  if public.aani_admin_is_suspended(auth.uid()) then
    return public._aani_admin_refuse(
      'grant_permission', v_target, p_permission, p_reason,
      'الحساب معطّل: لا منح للصلاحيات حتى يُلغى التعطيل.');
  end if;

  if not public._aani_admin_is_delegable(p_permission) then
    return public._aani_admin_refuse(
      'grant_permission', v_target, p_permission, p_reason,
      'هذه الصلاحية غير قابلة للتفويض: المالية والرسمية وإدارة الأدوار لا تُمنح من اللوحة.');
  end if;

  if v_target is null
     or not exists (select 1 from auth.users u where u.id = v_target) then
    return public._aani_admin_refuse(
      'grant_permission', v_target, p_permission, p_reason,
      'الحساب الهدف غير مسجّل: لا يُمنح صلاحية.');
  end if;

  if v_target = auth.uid() then
    return public._aani_admin_refuse(
      'grant_permission', v_target, p_permission, p_reason,
      'لا يمنح المسؤول صلاحية لنفسه: المنح لغيره وحده.');
  end if;

  if public._aani_admin_is_protected(v_target) then
    return public._aani_admin_refuse(
      'grant_permission', v_target, p_permission, p_reason,
      'الحسابات المعتمدة الثلاثة محمية: لا تُمنح ولا تُسحب صلاحياتها من اللوحة.');
  end if;

  -- لا تصعيد: المفوّض لا يمنح ما لا يملكه هو. استثناء واحد فقط:
  -- admin.gifts.grant (صلاحية الهدايا) يمكن منحها دون امتلاكها. بقية
  -- الصلاحيات (بما فيها admin.problem_reports.read) تتطلب امتلاك المفوّض.
  if not public.aani_admin_has_permission(p_permission)
     and p_permission <> 'admin.gifts.grant' then
    return public._aani_admin_refuse(
      'grant_permission', v_target, p_permission, p_reason,
      'المفوّض لا يملك هذه الصلاحية ليمنحها.');
  end if;

  insert into public.aani_admin_permissions
    (user_id, permission, granted_by, reason, granted_at, expires_at, revoked_at)
  values
    (v_target, p_permission, auth.uid(), coalesce(v_reason, ''), now(), p_expires_at, null)
  on conflict (user_id, permission) do update
    set granted_by = excluded.granted_by,
        reason = excluded.reason,
        granted_at = now(),
        expires_at = excluded.expires_at,
        revoked_at = null;

  perform public._aani_admin_write_audit(
    'grant_permission', 'user', v_target, coalesce(v_reason, ''),
    'ok', 'permission', p_permission, true);

  return jsonb_build_object(
    'ok', true,
    'userId', v_target,
    'permission', p_permission,
    'granted', true,
    'expiresAt', p_expires_at);
end;
$$;
revoke all on function public.aani_admin_grant_permission(uuid, text, text, timestamptz) from public, anon;
grant execute on function public.aani_admin_grant_permission(uuid, text, text, timestamptz) to authenticated;

-- ---------------------------------------------------------------------
-- 7) aani_admin_revoke_permission: سحب gifts.grant يفقد الأهلية فوراً.
-- ---------------------------------------------------------------------
create or replace function public.aani_admin_revoke_permission(
  p_user_id uuid,
  p_permission text,
  p_reason text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_target uuid := p_user_id;
  v_reason text := coalesce(nullif(btrim(coalesce(p_reason, '')), ''), '');
  v_target_cap text;
begin
  if auth.uid() is null then
    return jsonb_build_object(
      'ok', false,
      'error', 'الجلسة غير موثقة: لا تُعدَّل الصلاحيات.');
  end if;

  if not public.aani_admin_has_permission('admin.roles.delegate') then
    return public._aani_admin_refuse(
      'revoke_permission', v_target, p_permission, p_reason,
      'لا تملك صلاحية إدارة الأدوار: لا سحب ولا تغيير.');
  end if;
  if public.aani_admin_is_suspended(auth.uid()) then
    return public._aani_admin_refuse(
      'revoke_permission', v_target, p_permission, p_reason,
      'الحساب معطّل: لا سحب للصلاحيات حتى يُلغى التعطيل.');
  end if;

  if not public._aani_admin_is_delegable(p_permission) then
    return public._aani_admin_refuse(
      'revoke_permission', v_target, p_permission, p_reason,
      'هذه الصلاحية غير قابلة للتفويض: المالية والرسمية وإدارة الأدوار لا تُسحب من اللوحة.');
  end if;

  if v_target is null
     or not exists (select 1 from auth.users u where u.id = v_target) then
    return public._aani_admin_refuse(
      'revoke_permission', v_target, p_permission, p_reason,
      'الحساب الهدف غير مسجّل: لا يُسحب منه صلاحية.');
  end if;

  if v_target = auth.uid() then
    return public._aani_admin_refuse(
      'revoke_permission', v_target, p_permission, p_reason,
      'لا يسحب المسؤول صلاحية من نفسه: السحب من غيره وحده.');
  end if;

  if public._aani_admin_is_protected(v_target) then
    return public._aani_admin_refuse(
      'revoke_permission', v_target, p_permission, p_reason,
      'الحسابات المعتمدة الثلاثة محمية: لا تُمنح ولا تُسحب صلاحياتها من اللوحة.');
  end if;

  v_target_cap := coalesce(public._aani_admin_capability_of(v_target), 'none');

  if not (p_permission = any (public._aani_admin_effective_permissions(v_target, v_target_cap))) then
    return public._aani_admin_refuse(
      'revoke_permission', v_target, p_permission, p_reason,
      'لا صلاحية فعّالة بهذا المفتاح على هذا الحساب لسحبها.');
  end if;

  insert into public.aani_admin_permissions
    (user_id, permission, granted_by, reason, granted_at, expires_at, revoked_at)
  values
    (v_target, p_permission, auth.uid(), v_reason, now(), null, now())
  on conflict (user_id, permission) do update
    set granted_by = excluded.granted_by,
        reason = excluded.reason,
        revoked_at = now();

  perform public._aani_admin_write_audit(
    'revoke_permission', 'user', v_target, v_reason,
    'ok', 'permission', p_permission, true);

  return jsonb_build_object(
    'ok', true,
    'userId', v_target,
    'permission', p_permission,
    'granted', false);
end;
$$;
revoke all on function public.aani_admin_revoke_permission(uuid, text, text) from public, anon;
grant execute on function public.aani_admin_revoke_permission(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- 8) aani_can_send_gifts_free: أهلية الهدايا المجانية.
-- ---------------------------------------------------------------------
create or replace function public.aani_can_send_gifts_free()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    auth.uid() is not null
    and exists (
      select 1
      from unnest(
        public._aani_admin_effective_permissions(
          auth.uid(),
          coalesce(public._aani_admin_capability(), 'none')
        )
      ) as permission_item(permission)
      where permission_item.permission like 'admin.%'
    );
$$;
revoke all on function public.aani_can_send_gifts_free() from public, anon;
grant execute on function public.aani_can_send_gifts_free() to authenticated;

-- ---------------------------------------------------------------------
-- 9) aani_admin_actor: يعرض الصلاحيات الفعلية (بما فيها gifts.grant).
-- ---------------------------------------------------------------------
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
    return jsonb_build_object(
      'userId', null,
      'capability', 'none',
      'permissions', '[]'::jsonb,
      'authenticated', false,
      'panelAccess', false
    );
  end if;

  v_cap := coalesce(public._aani_admin_capability(), 'none');
  v_perms := public._aani_admin_effective_permissions(v_uid, v_cap);

  return jsonb_build_object(
    'userId', v_uid,
    'capability', v_cap,
    'permissions', to_jsonb(v_perms),
    'authenticated', true,
    'panelAccess', v_cap = 'admin'
      or (v_cap = 'none' and array_length(v_perms, 1) is not null)
  );
end;
$$;
revoke all on function public.aani_admin_actor() from public, anon;
grant execute on function public.aani_admin_actor() to authenticated;

notify pgrst, 'reload schema';

commit;
