-- =====================================================================
-- Profile Cinematic Entry — استحقاق مستقل تماماً عن صلاحيات admin.*
-- =====================================================================
-- 1) جدول استحقاق مستقل (صف واحد لكل حساب ممنوح). لا يُمنح افتراضياً لأي حساب:
--    لا صف = لا أنيميشن.
-- 2) لا علاقة للجدول بصلاحيات admin.* ولا بجدول aani_admin_permissions: المنح
--    هنا لا يمنح المستفيد أي صلاحية إدارية، ولا يُشتق منه أي دور.
-- 3) الكتابة المباشرة من العميل ممنوعة (RLS مفعّل بلا سياسات + سحب كل المنح على
--    الجدول من anon/authenticated)، فلا قراءة ولا كتابة إلا عبر RPC أدناه.
-- 4) كل عملية منح/سحب تتحقق خادمياً من admin.roles.delegate، وتُسجَّل في سجل
--    التدقيق (منح/سحب ناجح ومرفوض)، وتمنع المنح الذاتي.
-- 5) استعلام الاستحقاق يعيد Boolean فقط (fail-closed: أي فشل = false).
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 1) جدول الاستحقاق
-- ---------------------------------------------------------------------
create table if not exists public.aani_profile_cinematic_entries (
  user_id uuid primary key references auth.users (id) on delete cascade,
  granted_by uuid references auth.users (id) on delete set null,
  reason text not null default '',
  granted_at timestamptz not null default now()
);

-- RLS مفعّل بلا أي سياسة: لا يقرأ العميل الجدول ولا يكتب فيه مباشرة.
alter table public.aani_profile_cinematic_entries enable row level security;
revoke all on table public.aani_profile_cinematic_entries from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2) تدقيق موحّد: صف واحد لكل محاولة (نجحت أو رُفضت) ما دامت الجلسة موثقة.
-- ---------------------------------------------------------------------
create or replace function public._aani_cinematic_entry_refuse(
  p_action text,
  p_target_id uuid,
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
      'error', 'entitlement', 'profile_cinematic_entry', true);
  end if;
  return jsonb_build_object('ok', false, 'error', p_message);
end;
$$;
revoke all on function public._aani_cinematic_entry_refuse(text, uuid, text, text)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 3) قراءة حالة الاستحقاق — Boolean فقط. أي فشل أو جلسة غير موثقة = false.
-- ---------------------------------------------------------------------
create or replace function public.aani_profile_cinematic_entry_eligible(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    auth.uid() is not null
    and p_user_id is not null
    and exists (
      select 1
      from public.aani_profile_cinematic_entries as entry
      where entry.user_id = p_user_id
    ),
    false
  );
$$;
revoke all on function public.aani_profile_cinematic_entry_eligible(uuid) from public, anon;
grant execute on function public.aani_profile_cinematic_entry_eligible(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 4) قراءة حالة الاستحقاق للوحة الإدارة — Boolean فقط، ولا تُمنح إلا لمن
--    يملك admin.roles.delegate (من لا يملكها يرى false بدل استثناء).
-- ---------------------------------------------------------------------
create or replace function public.aani_admin_profile_cinematic_entry_state(p_user_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    return false;
  end if;
  if not public.aani_admin_has_permission('admin.roles.delegate') then
    return false;
  end if;
  if p_user_id is null then
    return false;
  end if;
  return exists (
    select 1
    from public.aani_profile_cinematic_entries as entry
    where entry.user_id = p_user_id
  );
end;
$$;
revoke all on function public.aani_admin_profile_cinematic_entry_state(uuid) from public, anon;
grant execute on function public.aani_admin_profile_cinematic_entry_state(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 5) منح الأنيميشن: حساب يملك admin.roles.delegate يمنح غيره (لا نفسه).
--    المنح لا يمسّ aani_admin_permissions ولا أي دور أو صلاحية.
-- ---------------------------------------------------------------------
create or replace function public.aani_admin_grant_profile_cinematic_entry(
  p_user_id uuid,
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
begin
  if auth.uid() is null then
    return jsonb_build_object(
      'ok', false,
      'error', 'الجلسة غير موثقة: لا يُمنح الأنيميشن.');
  end if;

  if not public.aani_admin_has_permission('admin.roles.delegate') then
    return public._aani_cinematic_entry_refuse(
      'grant_cinematic_entry', v_target, p_reason,
      'لا تملك صلاحية إدارة الأدوار: لا منح للأنيميشن.');
  end if;

  if public.aani_admin_is_suspended(auth.uid()) then
    return public._aani_cinematic_entry_refuse(
      'grant_cinematic_entry', v_target, p_reason,
      'الحساب معطّل: لا منح للأنيميشن حتى يُلغى التعطيل.');
  end if;

  if v_target is null
     or not exists (select 1 from auth.users u where u.id = v_target) then
    return public._aani_cinematic_entry_refuse(
      'grant_cinematic_entry', v_target, p_reason,
      'الحساب الهدف غير مسجّل: لا يُمنح أنيميشن.');
  end if;

  -- منع المنح الذاتي: المسؤول يمنح غيره فقط.
  if v_target = auth.uid() then
    return public._aani_cinematic_entry_refuse(
      'grant_cinematic_entry', v_target, p_reason,
      'لا يمنح المسؤول الأنيميشن لنفسه: المنح لغيره وحده.');
  end if;

  insert into public.aani_profile_cinematic_entries (user_id, granted_by, reason, granted_at)
  values (v_target, auth.uid(), v_reason, now())
  on conflict (user_id) do update
    set granted_by = excluded.granted_by,
        reason = excluded.reason,
        granted_at = now();

  perform public._aani_admin_write_audit(
    'grant_cinematic_entry', 'user', v_target, v_reason,
    'ok', 'entitlement', 'profile_cinematic_entry', true);

  return jsonb_build_object('ok', true, 'userId', v_target, 'granted', true);
end;
$$;
revoke all on function public.aani_admin_grant_profile_cinematic_entry(uuid, text) from public, anon;
grant execute on function public.aani_admin_grant_profile_cinematic_entry(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- 6) سحب الأنيميشن: يحذف صف الاستحقاق وحده، بلا أثر على أي صلاحية إدارية.
-- ---------------------------------------------------------------------
create or replace function public.aani_admin_revoke_profile_cinematic_entry(
  p_user_id uuid,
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
  v_removed integer := 0;
begin
  if auth.uid() is null then
    return jsonb_build_object(
      'ok', false,
      'error', 'الجلسة غير موثقة: لا يُسحب الأنيميشن.');
  end if;

  if not public.aani_admin_has_permission('admin.roles.delegate') then
    return public._aani_cinematic_entry_refuse(
      'revoke_cinematic_entry', v_target, p_reason,
      'لا تملك صلاحية إدارة الأدوار: لا سحب للأنيميشن.');
  end if;

  if public.aani_admin_is_suspended(auth.uid()) then
    return public._aani_cinematic_entry_refuse(
      'revoke_cinematic_entry', v_target, p_reason,
      'الحساب معطّل: لا سحب للأنيميشن حتى يُلغى التعطيل.');
  end if;

  if v_target is null
     or not exists (select 1 from auth.users u where u.id = v_target) then
    return public._aani_cinematic_entry_refuse(
      'revoke_cinematic_entry', v_target, p_reason,
      'الحساب الهدف غير مسجّل: لا يُسحب منه أنيميشن.');
  end if;

  if v_target = auth.uid() then
    return public._aani_cinematic_entry_refuse(
      'revoke_cinematic_entry', v_target, p_reason,
      'لا يسحب المسؤول الأنيميشن من نفسه: السحب من غيره وحده.');
  end if;

  delete from public.aani_profile_cinematic_entries
  where user_id = v_target;
  get diagnostics v_removed = row_count;

  if v_removed = 0 then
    return public._aani_cinematic_entry_refuse(
      'revoke_cinematic_entry', v_target, p_reason,
      'لا استحقاق فعّال لهذا الحساب لسحبه.');
  end if;

  perform public._aani_admin_write_audit(
    'revoke_cinematic_entry', 'user', v_target, v_reason,
    'ok', 'entitlement', 'profile_cinematic_entry', true);

  return jsonb_build_object('ok', true, 'userId', v_target, 'granted', false);
end;
$$;
revoke all on function public.aani_admin_revoke_profile_cinematic_entry(uuid, text) from public, anon;
grant execute on function public.aani_admin_revoke_profile_cinematic_entry(uuid, text) to authenticated;

notify pgrst, 'reload schema';

commit;
