-- =====================================================================
-- Aani Social — زوار الملف الشخصي + صلاحية profile.visitors.read
-- الإصدار: 20280207000000
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على الإنتاج من هذه المهمة.
-- يعتمد على 20280120000000 (aani_admin_opt_in_permissions + aani_admin_actor +
-- aani_admin_grant_permission) و20280202000000 (نظام الحظر: aani_blocks_exist +
-- aani_profile_blocked_for_viewer) و20271224000000 (aani_account_profile_visible).
--
-- ما يفعله هذا الترحيل (ولا شيء غيره):
--   1) جدول public.profile_visits: صف واحد لكل زوج (صاحب الملف، الزائر) مع
--      last_visited_at (timestamptz) و visit_count و created_at، ومفتاح أساسي
--      مركّب يمنع تكرار الصفوف، وقيود تمنع الزيارة الذاتية.
--   2) RLS مفعّل: صاحب الملف المخوّل وحده يقرأ زواره (الصلاحية + عدم حجب
--      الزائر لصاحب الملف + بقاء ملف الزائر مرئياً). لا كتابة مباشرة للعميل:
--      كل زيارة تُكتب عبر دالة RPC تستمد هوية الزائر من auth.uid().
--   3) دالة aani_record_profile_visit(p_profile_owner_id): تسجّل/تحدّث الزيارة
--      (upsert) بعد التحقق من الحساب والملف والحظر، بلا زيارة ذاتية.
--   4) دالة aani_profile_visitors(p_limit, p_offset): قائمة زوار صاحب الجلسة
--      فقط، مرتّبة بالأحدث ثم الأقدم، بالصفحات، مع حالة المتابعة الحقيقية،
--      وتفشل مغلقة دون الصلاحية.
--   5) الصلاحية الجديدة تُضاف إلى نظام الصلاحيات القائم نفسه (aani_admin_permissions
--      عبر دوال المنح/السحب الحالية): مفتاح profile.visitors.read اختياري
--      (لا يُمنح افتراضياً)، قابل للتفويض لحساب عادي، ولا يُعدّ وصولاً للوحة
--      (panelAccess لا يحسبه هو ولا admin.gifts.grant). منحه لا يتطلب أن يملكه
--      المفوّض (كصلاحية الهدايا).
--   6) لا تغيير في الخصوصية ولا الإشعارات ولا المنشورات ولا القصص ولا غيرها.
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 0) شروط مسبقة
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('public.profiles') is null then
    raise exception 'apply the social features migrations (profiles) before 20280207000000';
  end if;
  if to_regproc('auth.uid') is null then
    raise exception 'auth.uid() is missing: this migration runs inside Supabase, not a bare PostgreSQL';
  end if;
  if to_regprocedure('public._aani_admin_effective_permissions(uuid,text)') is null
     or to_regprocedure('public.aani_admin_grant_permission(uuid,text,text,timestamptz)') is null then
    raise exception 'apply 20280102000000 and 20280120000000 (admin permission management) before 20280207000000';
  end if;
  if to_regprocedure('public.aani_blocks_exist(uuid,uuid)') is null
     or to_regprocedure('public.aani_profile_blocked_for_viewer(uuid)') is null then
    raise exception 'apply 20280202000000 (blocking system) before 20280207000000';
  end if;
  if to_regprocedure('public.aani_account_profile_visible(uuid)') is null then
    raise exception 'apply 20271224000000 (profile visibility) before 20280207000000';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 1) جدول الزيارات: صف واحد لكل (صاحب ملف، زائر)
-- ---------------------------------------------------------------------
create table if not exists public.profile_visits (
  profile_owner_id uuid not null references auth.users (id) on delete cascade,
  visitor_id uuid not null references auth.users (id) on delete cascade,
  last_visited_at timestamptz not null default now(),
  visit_count integer not null default 1,
  created_at timestamptz not null default now(),
  constraint profile_visits_pkey primary key (profile_owner_id, visitor_id),
  constraint profile_visits_not_self check (profile_owner_id <> visitor_id),
  constraint profile_visits_visit_count_positive check (visit_count > 0)
);

comment on table public.profile_visits is
  'زوار الملف الشخصي: صف واحد لكل زوج (صاحب الملف، الزائر) يُحدَّث عند كل زيارة جديدة. لا كتابة مباشرة من العميل؛ الكتابة عبر aani_record_profile_visit وحدها.';

create index if not exists profile_visits_owner_recent_idx
  on public.profile_visits (profile_owner_id, last_visited_at desc, visitor_id);

-- RLS: قراءة صاحب الملف المخوّل وحدها؛ لا كتابة مباشرة لأي دور عميل.
alter table public.profile_visits enable row level security;
revoke all on table public.profile_visits from public, anon, authenticated;
grant select on table public.profile_visits to authenticated;
grant all on table public.profile_visits to service_role;

-- ---------------------------------------------------------------------
-- 2) الصلاحية: profile.visitors.read (اختيارية، مستقلة عن الإدارة)
-- ---------------------------------------------------------------------
create or replace function public._aani_admin_opt_in_permissions()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    'admin.problem_reports.read',
    'admin.gifts.grant',
    'profile.visitors.read'
  ]::text[]
$$;
revoke all on function public._aani_admin_opt_in_permissions()
  from public, anon, authenticated;

-- هل يملك المستدعي الحالي صلاحية قراءة زوار ملفه؟ (fail-closed)
create or replace function public._aani_profile_visitors_allowed()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    auth.uid() is not null
    and 'profile.visitors.read' = any (
      public._aani_admin_effective_permissions(
        auth.uid(),
        coalesce(public._aani_admin_capability(), 'none')
      )
    ),
    false
  );
$$;
revoke all on function public._aani_profile_visitors_allowed()
  from public, anon;
-- سياسة RLS على الجدول تُنفَّذ بصلاحيات المستدعي، فتحتاج authenticated تنفيذها
-- (تُعيد Boolean فقط عن صلاحية المستدعي نفسه، ولا تكشف بيانات أحد).
grant execute on function public._aani_profile_visitors_allowed()
  to authenticated;

-- ---------------------------------------------------------------------
-- 3) سياسة القراءة: صاحب الملف وحده، بصلاحية، وبلا كشف حساب محظور
--    الزائر الذي حظر صاحب الملف لا يظهر له (وفق اتجاه سياسة الحظر القائمة).
-- ---------------------------------------------------------------------
drop policy if exists aani_profile_visits_owner_select on public.profile_visits;
create policy aani_profile_visits_owner_select on public.profile_visits
  for select to authenticated
  using (
    profile_owner_id = auth.uid()
    and public._aani_profile_visitors_allowed()
    and not public.aani_profile_blocked_for_viewer(visitor_id)
    and public.aani_account_profile_visible(visitor_id)
  );

-- ---------------------------------------------------------------------
-- 4) تسجيل الزيارة: الهوية من الجلسة (auth.uid()) لا من العميل
-- ---------------------------------------------------------------------
create or replace function public.aani_record_profile_visit(p_profile_owner_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_visitor uuid := auth.uid();
  v_last timestamptz;
begin
  if v_visitor is null then
    return jsonb_build_object('ok', false, 'error', 'الجلسة غير موثقة: لا تُسجَّل زيارة.');
  end if;
  if p_profile_owner_id is null then
    return jsonb_build_object('ok', false, 'error', 'صاحب الملف غير محدد.');
  end if;
  if p_profile_owner_id = v_visitor then
    -- لا تُسجَّل زيارة المستخدم لملفه الشخصي.
    return jsonb_build_object('ok', false, 'error', 'لا تُسجَّل زيارة الملف الشخصي لصاحبه.');
  end if;
  if not exists (select 1 from public.profiles p where p.id = p_profile_owner_id) then
    return jsonb_build_object('ok', false, 'error', 'الملف الشخصي غير موجود.');
  end if;
  -- احترام الحظر: صاحب الملف الذي حظر الزائر لا يُسجَّل فتحه (ملفه غير مرئي أصلاً).
  if public.aani_blocks_exist(p_profile_owner_id, v_visitor) then
    return jsonb_build_object('ok', false, 'error', 'الملف غير مرئي لهذا الزائر.');
  end if;
  -- احترام قيود ظهور الملفات الشخصية القائمة (حساب معطّل/غير مرئي).
  if not public.aani_account_profile_visible(p_profile_owner_id) then
    return jsonb_build_object('ok', false, 'error', 'الملف غير مرئي لهذا الزائر.');
  end if;

  insert into public.profile_visits
    (profile_owner_id, visitor_id, last_visited_at, visit_count, created_at)
  values
    (p_profile_owner_id, v_visitor, now(), 1, now())
  on conflict (profile_owner_id, visitor_id) do update
    set last_visited_at = now()
  returning last_visited_at into v_last;

  return jsonb_build_object('ok', true, 'lastVisitedAt', v_last);
end;
$$;
revoke all on function public.aani_record_profile_visit(uuid) from public, anon;
grant execute on function public.aani_record_profile_visit(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 5) قائمة زوار صاحب الجلسة فقط (بصفحات، بالأحدث أولاً، بحالة المتابعة)
-- ---------------------------------------------------------------------
create or replace function public.aani_profile_visitors(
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
  v_uid uuid := auth.uid();
  v_limit integer := least(greatest(coalesce(p_limit, 30), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_total bigint := 0;
  v_rows jsonb := '[]'::jsonb;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'الجلسة غير موثقة.');
  end if;
  if not public._aani_profile_visitors_allowed() then
    return jsonb_build_object('ok', false, 'error', 'لا تملك صلاحية عرض زوار الملف.');
  end if;

  with eligible as (
    select
      v.visitor_id,
      v.last_visited_at,
      v.visit_count,
      p.username,
      p.full_name,
      p.display_name,
      p.avatar_url,
      coalesce(p.is_private, false) as is_private,
      coalesce(p.is_verified, false) as is_verified
    from public.profile_visits v
    join public.profiles p on p.id = v.visitor_id
    where v.profile_owner_id = v_uid
      and v.visitor_id <> v_uid
      -- لا كشف لحساب حظر صاحب الملف (وفق اتجاه سياسة الحظر)، ولا لملف غير مرئي.
      and not public.aani_profile_blocked_for_viewer(v.visitor_id)
      and public.aani_account_profile_visible(v.visitor_id)
  ),
  ordered as (
    select
      e.*,
      row_number() over (order by e.last_visited_at desc, e.visitor_id asc) as rn,
      count(*) over () as total
    from eligible e
  )
  select
    coalesce(max(o.total), 0),
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'userId', o.visitor_id,
          'username', o.username,
          'fullName', o.full_name,
          'displayName', o.display_name,
          'avatarUrl', o.avatar_url,
          'isPrivate', o.is_private,
          'isVerified', o.is_verified,
          'lastVisitedAt', o.last_visited_at,
          'visitCount', o.visit_count,
          'isFollowing', exists (
            select 1 from public.follows f
            where f.follower_id = v_uid and f.following_id = o.visitor_id
          ),
          'followsMe', exists (
            select 1 from public.follows f
            where f.follower_id = o.visitor_id and f.following_id = v_uid
          ),
          'requestPending', exists (
            select 1 from public.follow_requests r
            where r.requester_id = v_uid and r.recipient_id = o.visitor_id
          )
        ) order by o.rn
      ) filter (where o.rn > v_offset and o.rn <= v_offset + v_limit),
      '[]'::jsonb
    )
    into v_total, v_rows
  from ordered o;

  return jsonb_build_object(
    'ok', true,
    'total', v_total,
    'limit', v_limit,
    'offset', v_offset,
    'rows', v_rows
  );
end;
$$;
revoke all on function public.aani_profile_visitors(integer, integer) from public, anon;
grant execute on function public.aani_profile_visitors(integer, integer) to authenticated;

-- ---------------------------------------------------------------------
-- 6) aani_admin_actor: profile.visitors.read لا يُعدّ وصولاً إلى لوحة الإدارة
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
    -- صلاحيتا ميزة الملف الشخصي والهدايا وحدهما لا تفتحان لوحة الإدارة.
    'panelAccess', v_cap = 'admin'
      or (
        v_cap = 'none'
        and exists (
          select 1 from unnest(v_perms) as p (permission)
          where p.permission not in (
            'profile.visitors.read',
            'admin.gifts.grant'
          )
        )
      )
  );
end;
$$;
revoke all on function public.aani_admin_actor() from public, anon;
grant execute on function public.aani_admin_actor() to authenticated;

-- ---------------------------------------------------------------------
-- 7) aani_admin_grant_permission: يُسمح بمنح profile.visitors.read دون
--    امتلاك المفوّض لها (مثل admin.gifts.grant)، وتبقى بقية الحراسات كما هي.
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

  -- لا تصعيد: المفوّض لا يمنح ما لا يملكه هو. استثناءان فقط:
  -- admin.gifts.grant و profile.visitors.read يمكن منحهما دون امتلاك المفوّض.
  if not public.aani_admin_has_permission(p_permission)
     and p_permission not in ('admin.gifts.grant', 'profile.visitors.read') then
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

notify pgrst, 'reload schema';

commit;
