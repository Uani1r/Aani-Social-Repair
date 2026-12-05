-- =====================================================================
-- Aani Social — لوحة الإدارة: إدارة صلاحيات فردية لأي حساب مسجّل
-- الإصدار: 20280102000000
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على الإنتاج من هذه المهمة.
-- يعتمد على 20271201000000 (aani_admin_accounts + aani_admin_permissions +
-- aani_admin_actor + aani_admin_has_permission) و20271201000001 (سجل التدقيق +
-- الحارسان _aani_admin_require و_aani_admin_capability_of) و20261129155915
-- (فحص النظام).
--
-- ما يفعله هذا الترحيل (ولا شيء غيره):
--   1) يُفعّل المنح/السحب الفعليين: كانا معطّلين ويعيدان رفضاً دائماً. المنح
--      الآن صف واحد في aani_admin_permissions، والصلاحية الفعلية للحساب هي
--      الافتراضية + الممنوحة غير المنتهية (بلا مسحوبة).
--   2) لا يُنشئ كتالوج صلاحيات موازياً: المفاتيح هي نفسها في
--      _aani_admin_default_permissions('admin')، ولا يُعاد بناء RBAC.
--   3) يحترم الفصل: financial وofficial نطاقان افتراضيان فقط، ولا يُمنح منهما
--      ولا عليهما شيء من اللوحة. الحسابات الثلاثة المعتمدة محمية: لا تُعدَّل.
--   4) لا تصعيد: المفوّض حساب إداري يملك admin.roles.delegate، ولا يمنح
--      صلاحية لا يملكها، ولا يمنح نفسه، ولا يمنح إدارة الأدوار أصلاً.
--   5) كل منح/سحب يُكتب في aani_admin_audit_log داخل المعاملة نفسها قبل
--      العودة، وفشلُ الكتابة يُرجع التغيير كله.
--   6) يُضيف قراءة الحسابات المسجّلة (بحث) لأن قائمة الحسابات الإدارية وحدها
--      لا تغطي الحسابات العادية المطلوب منحها صلاحيات. مصدر البحث auth.users
--      مع left join profiles: لا يُستبعد حساب مسجّل بلا صف ملف شخصي، والبريد
--      بديلاً للاسم والصورة الافتراضية.
--   7) محاولات المنح/السحب المرفوضة من جلسة موثقة (غير مخوّلة أو معطّلة) تُكتب
--      في سجل التدقيق وتُرفض بـok=false بلا تغيير؛ الاستثناء 42501 كان يُرجع
--      المعاملة كلها فتضيع سطور الرفض. الجلسة غير الموثقة تُرفض بلا تدقيق.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1) الصلاحيات القابلة للتفويض (خادمياً): نطاق admin دون إدارة الأدوار
-- ---------------------------------------------------------------------
create or replace function public._aani_admin_delegable_permissions()
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(d.permission order by d.permission), '{}')
  from unnest(public._aani_admin_default_permissions('admin')) as d (permission)
  where d.permission <> 'admin.roles.delegate';
$$;

create or replace function public._aani_admin_is_delegable(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(p_permission = any (public._aani_admin_delegable_permissions()), false);
$$;

-- ---------------------------------------------------------------------
-- 2) حالة استثناء واحدة لحساب: granted (فعّالة) / revoked (مسحوبة) / NULL
--    الصف المنتهي لا يُعدّ فعّالاً، والصف المسحوب يبقى مسجوباً دائماً.
-- ---------------------------------------------------------------------
create or replace function public._aani_admin_override_state(
  p_user_id uuid,
  p_permission text
)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when p.revoked_at is null then 'granted' else 'revoked' end
  from public.aani_admin_permissions p
  where p.user_id = p_user_id
    and p.permission = p_permission
    and (p.revoked_at is not null or p.expires_at is null or p.expires_at > now())
  limit 1;
$$;

-- ---------------------------------------------------------------------
-- 3) الصلاحيات الفعلية: الافتراضية (دون المسحوبة) + الممنوحة صراحةً
--    المالي والرسمي: افتراضيان فقط؛ لا صف تفويض يوسّعهما (حماية مزدوجة).
--    الحساب بلا نطاق (none): لا افتراضية له، فما مُنح صراحةً هو كل ما يملك.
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
      -- التفويض للنطاق الإداري وبلا نطاق فقط؛ المالي والرسمي لا يقبلان صفاً.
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
  select coalesce(array_agg(r.permission order by r.permission), '{}')
  from resolved r;
$$;

-- ---------------------------------------------------------------------
-- 4) هيكل الدور: نفس الحقول، والصلاحيات الفعلية المحسوبة خادمياً، وpanelAccess
--    الحساب بلا نطاق يدخل اللوحة إذا مُنح صلاحية إدارية واحدة على الأقل،
--    فيبقى المنح ذا أثر فعلي لا مجرد صف. المالي والرسمي لا يدخلانها أبداً.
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

-- ---------------------------------------------------------------------
-- 5) aani_admin_has_permission: نفس الاسم والنتيجة، ويحترم القرار الفردي
--    (الافتراضي ما لم يُسحب، والممنوح صراحةً)، fail-closed في كل حالة أخرى.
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

  -- بلا قرار صريح: الافتراضي للحساب الإداري وحده.
  return v_cap = 'admin';
end;
$$;

-- ---------------------------------------------------------------------
-- 5ب) رفض منظّم يُسجَّل في التدقيق: الاستثناء 42501 كان يُرجع المعاملة كلها
--     فتُفقد معها سطور الرفض. الرفض هنا يعيد ok=false ويُبقي المعاملة حيّة
--     (فيُحفظ سطر التدقيق)، ولا يغيّر أي صلاحية. الجلسة غير الموثقة لا تُسجَّل
--     أبداً: auth.uid() = null لا يكتب تدقيقاً ولا يُقبل كجلسة موثقة.
-- ---------------------------------------------------------------------
create or replace function public._aani_admin_refuse(
  p_action text,
  p_target_id uuid,
  p_permission text,
  p_reason text,
  p_message text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null then
    perform public._aani_admin_write_audit(
      p_action, 'user', p_target_id, coalesce(p_reason, ''),
      'error', 'permission', p_permission, true);
  end if;
  return jsonb_build_object('ok', false, 'error', p_message);
end;
$$;

-- ---------------------------------------------------------------------
-- 6) المنح: حساب إداري يملك إدارة الأدوار، لصلاحية قابلة للتفويض، على حساب
--    مسجّل غير محمي وغير نفسه. كل رفض (غير مصرّح أو معطّل أو مقيّد) يُسجَّل في
--    التدقيق ويعيد ok=false بلا تغيير، وهو الحدّ الخادمي نفسه لا تجاوز له.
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
  -- الجلسة غير الموثقة: رفض بلا تدقيق (لا تُسجَّل محاولة مجهولة كموثقة).
  if auth.uid() is null then
    return jsonb_build_object(
      'ok', false,
      'error', 'الجلسة غير موثقة: لا تُعدَّل الصلاحيات.');
  end if;

  -- حساب معطّل فعّالاً أو بلا إدارة الأدوار: رفض يُسجَّل ثم لا تغيير.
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

  -- لا منح الذات: المسؤول يمنح غيره فقط.
  if v_target = auth.uid() then
    return public._aani_admin_refuse(
      'grant_permission', v_target, p_permission, p_reason,
      'لا يمنح المسؤول صلاحية لنفسه: المنح لغيره وحده.');
  end if;

  -- الحسابات الثلاثة المعتمدة محمية: نطاقها ثابت ولا يُمس من اللوحة.
  if public._aani_admin_is_protected(v_target) then
    return public._aani_admin_refuse(
      'grant_permission', v_target, p_permission, p_reason,
      'الحسابات المعتمدة الثلاثة محمية: لا تُمنح ولا تُسحب صلاحياتها من اللوحة.');
  end if;

  -- لا تصعيد: المفوّض لا يمنح ما لا يملكه هو.
  if not public.aani_admin_has_permission(p_permission) then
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

-- ---------------------------------------------------------------------
-- 7) السحب: صف واحد فقط (لا يمس بقية الصلاحيات). إن كانت الصلاحية افتراضية
--    غير مسحوبة يُكتب صف مسحوب يعلوها؛ وإن كانت منحة يُلغى الصف نفسه.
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
  -- الجلسة غير الموثقة: رفض بلا تدقيق (لا تُسجَّل محاولة مجهولة كموثقة).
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

  -- لا سحب لصلاحية غير فعّالة (لا صف يُنشأ بلا أثر).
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

-- ---------------------------------------------------------------------
-- 8) قراءة الحسابات المسجّلة لقسم الأدوار والصلاحيات: بحث في كل الحسابات
--    (لا الحسابات الإدارية وحدها) مع النطاق والصلاحيات الفعلية لكل صف.
--    البحث: اسم المستخدم + الاسم الكامل + بريد auth.users.
-- ---------------------------------------------------------------------
create or replace function public.aani_admin_search_permission_accounts(
  p_search text,
  p_limit integer,
  p_offset integer
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_total bigint := 0;
  v_rows jsonb := '[]'::jsonb;
begin
  perform public._aani_admin_require('admin.roles.delegate');

  with matched as (
    -- المصدر auth.users: كل حساب مسجّل مضمون الظهور حتى لو غاب صف profiles
    -- (الملف الشخصي قد لا يكون قد أُنشئ بعد). الاسم والصورة من profiles إن
    -- وُجدت، والبريد بديلاً للاسم، والواجهة تعرض الصورة الافتراضية عند غيابها.
    select
      u.id,
      p.username,
      p.full_name,
      p.avatar_url,
      u.email,
      coalesce(p.created_at, u.created_at) as created_at,
      coalesce(a.capability, 'none') as capability,
      public._aani_admin_is_protected(u.id) as protected
    from auth.users u
    left join public.profiles p on p.id = u.id
    left join public.aani_admin_accounts a on a.user_id = u.id
    where v_search is null
       or p.username ilike '%' || v_search || '%'
       or p.full_name ilike '%' || v_search || '%'
       or u.email ilike '%' || v_search || '%'
  ),
  ordered as (
    select
      m.*,
      row_number() over (order by m.created_at desc, m.id asc) as rn,
      count(*) over () as total
    from matched m
  )
  -- total على كل النتائج المطابقة لا على الصفحة: الإزاحة البعيدة تُعيد صفر
  -- صفوف مع total حقيقي، لا صفراً مضلِّلاً.
  select
    coalesce(max(o.total), 0),
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'userId', o.id,
          'username', o.username,
          'fullName', o.full_name,
          'avatarUrl', o.avatar_url,
          'email', o.email,
          'capability', o.capability,
          'protected', o.protected,
          'permissions', to_jsonb(public._aani_admin_effective_permissions(o.id, o.capability))
        )
        order by o.rn
      ) filter (where o.rn > v_offset and o.rn <= v_offset + v_limit),
      '[]'::jsonb
    )
    into v_total, v_rows
  from ordered o;

  return jsonb_build_object(
    'total', v_total,
    'limit', v_limit,
    'offset', v_offset,
    'rows', v_rows);
end;
$$;

-- ---------------------------------------------------------------------
-- 8b) قائمة الحسابات الإدارية المعتمدة: نفس الشكل، والصلاحيات الفعلية
--     المحسوبة (الافتراضية + الممنوحة) لا الافتراضية وحدها، فمصدر واحد
--     للصلاحيات في كل الشاشات.
-- ---------------------------------------------------------------------
create or replace function public.aani_admin_list_admin_accounts()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public._aani_admin_require('admin.roles.delegate');

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'userId', a.user_id,
      'username', p.username,
      'fullName', p.full_name,
      'avatarUrl', p.avatar_url,
      'capability', a.capability,
      'permissions', to_jsonb(public._aani_admin_effective_permissions(a.user_id, a.capability))
    ) order by a.created_at asc)
    from public.aani_admin_accounts a
    left join public.profiles p on p.id = a.user_id
  ), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------
-- 9) فحص النظام: التفويض مفعّل الآن خادمياً (كان يُعلن معطّلاً).
--    بقية الحقول كما هي، ولا تُعاد أي قراءة مخزّنة أو وهمية.
-- ---------------------------------------------------------------------
create or replace function public.aani_admin_system_health()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_devices bigint := 0;
  v_outbox jsonb := '{}'::jsonb;
  v_last_audit timestamptz;
  v_last_error text;
begin
  perform public._aani_admin_require('admin.system.diagnostics');

  if to_regclass('public.device_tokens') is not null then
    execute 'select count(*) from public.device_tokens where revoked_at is null' into v_devices;
  end if;

  if to_regclass('public.notification_outbox') is not null then
    execute $q$
      select jsonb_build_object(
        'pending', count(*) filter (where status = 'pending'),
        'processing', count(*) filter (where status = 'processing'),
        'sent', count(*) filter (where status = 'sent'),
        'failed', count(*) filter (where status = 'failed')
      ) from public.notification_outbox
    $q$ into v_outbox;

    execute 'select last_error from public.notification_outbox where status = ''failed'' order by created_at desc limit 1'
      into v_last_error;
  end if;

  select max(a.created_at) into v_last_audit from public.aani_admin_audit_log a;

  return jsonb_build_object(
    'database', true,
    'actorsOnline', 0,
    'devicesActive', v_devices,
    'outbox', v_outbox,
    'lastOutboxError', nullif(v_last_error, ''),
    'lastAuditAt', v_last_audit,
    'checkedAt', now(),
    -- الحقول غير المفعلة معلنة صراحةً، ولا تُعرض حالة نجاح وهمية.
    'messageReviewEnabled', false,
    'finalDeleteEnabled', false,
    'delegationEnabled', true
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 10) منح التنفيذ: الدوال الداخلية مسحوبة من كل الأدوار، والدوال العامة
--     لـauthenticated وحده (لا anon). تبقى المنح على الدوال القائمة كما هي.
-- ---------------------------------------------------------------------
revoke all on function public._aani_admin_delegable_permissions() from public, anon, authenticated;
revoke all on function public._aani_admin_is_delegable(text) from public, anon, authenticated;
revoke all on function public._aani_admin_override_state(uuid, text) from public, anon, authenticated;
revoke all on function public._aani_admin_effective_permissions(uuid, text) from public, anon, authenticated;
revoke all on function public._aani_admin_refuse(text, uuid, text, text, text) from public, anon, authenticated;

revoke all on function public.aani_admin_actor() from public, anon;
grant execute on function public.aani_admin_actor() to authenticated;

revoke all on function public.aani_admin_has_permission(text) from public, anon;
grant execute on function public.aani_admin_has_permission(text) to authenticated;

revoke all on function public.aani_admin_grant_permission(uuid, text, text, timestamptz) from public, anon;
grant execute on function public.aani_admin_grant_permission(uuid, text, text, timestamptz) to authenticated;

revoke all on function public.aani_admin_revoke_permission(uuid, text, text) from public, anon;
grant execute on function public.aani_admin_revoke_permission(uuid, text, text) to authenticated;

revoke all on function public.aani_admin_search_permission_accounts(text, integer, integer) from public, anon;
grant execute on function public.aani_admin_search_permission_accounts(text, integer, integer) to authenticated;

revoke all on function public.aani_admin_list_admin_accounts() from public, anon;
grant execute on function public.aani_admin_list_admin_accounts() to authenticated;

revoke all on function public.aani_admin_system_health() from public, anon;
grant execute on function public.aani_admin_system_health() to authenticated;

-- توقيع دالة جديدة يُطلب من PostgREST إعادة تحميل المخطط.
notify pgrst, 'reload schema';

commit;
