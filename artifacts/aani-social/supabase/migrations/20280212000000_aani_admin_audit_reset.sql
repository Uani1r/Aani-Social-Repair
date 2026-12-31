-- إعادة تعيين سجلات التدقيق الإداري: حذف سجل التدقيق فقط عبر دالة خادمية محمية.
-- لا تُلمس أي جداول أخرى، ولا تُنشأ سجلات تدقيق جديدة بعد الحذف.

begin;

do $$
begin
  if to_regclass('public.aani_admin_audit_log') is null then
    raise exception 'apply admin panel actions migration first: public.aani_admin_audit_log is missing';
  end if;
  if to_regprocedure('public._aani_admin_require(text)') is null then
    raise exception 'apply admin panel actions migration first: public._aani_admin_require(text) is missing';
  end if;
end
$$;

create or replace function public.aani_admin_reset_audit_log()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_deleted integer;
begin
  perform public._aani_admin_require('admin.audit.read');
  delete from public.aani_admin_audit_log;
  get diagnostics v_deleted = row_count;
  return jsonb_build_object(
    'ok', true,
    'deleted_count', v_deleted
  );
end;
$$;

revoke all on function public.aani_admin_reset_audit_log() from public, anon;
grant execute on function public.aani_admin_reset_audit_log() to authenticated;

commit;
