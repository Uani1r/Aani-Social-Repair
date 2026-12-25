-- =====================================================================
-- إصلاح: صلاحية admin.gifts.grant (وأي منحة gifts-only) لا تفتح لوحة
-- الإدارة. "الإدارة" تُعرض فقط للحساب الإداري (capability='admin') أو
-- لحساب عادي مُنح صلاحية إدارية حقيقية غير gifts.grant.
--
-- ما يفعله (idempotent، قابل لإعادة التطبيق):
--   - إعادة تعريف aani_admin_actor() بحيث:
--       panelAccess = (v_cap = 'admin')
--                  or (v_cap = 'none' and exists permission in v_perms
--                      other than 'admin.gifts.grant')
--   - لا يمسّ aani_can_send_gifts_free، ولا الصلاحيات، ولا الأنيميشن،
--     ولا أي جدول.
-- =====================================================================
begin;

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
      or (
        v_cap = 'none'
        and exists (
          select 1
          from unnest(v_perms) as p (permission)
          where p.permission <> 'admin.gifts.grant'
        )
      )
  );
end;
$$;

revoke all on function public.aani_admin_actor() from public, anon;
grant execute on function public.aani_admin_actor() to authenticated;

notify pgrst, 'reload schema';

commit;
