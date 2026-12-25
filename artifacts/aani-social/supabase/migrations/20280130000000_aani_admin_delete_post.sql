-- حذف منشور إداري عبر RPC خادمياً بصلاحية admin.content.moderate.
-- الحذف يمرّ على جدول public.posts وحده حتى يعمل Trigger media_deletion_jobs
-- وتُدار وسائط ImageKit بآلية التنظيف الحالية. الهوية من auth.uid() حصراً.
begin;

create or replace function public.aani_admin_delete_post(
  p_post_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  v_deleted integer;
begin
  if auth.uid() is null then
    raise exception 'auth required'
      using errcode = '42501';
  end if;

  if p_post_id is null then
    raise exception 'post id required'
      using errcode = '22023';
  end if;

  perform public._aani_admin_require('admin.content.moderate');

  select p.user_id
    into v_owner
  from public.posts p
  where p.id = p_post_id
  for update;

  if not found then
    perform public._aani_admin_write_audit(
      'delete_post',
      'post',
      p_post_id,
      'قرار إداري',
      'error',
      'result',
      'not_found',
      true
    );

    return jsonb_build_object(
      'ok', false,
      'error', 'post_not_found'
    );
  end if;

  delete from public.posts p
  where p.id = p_post_id;

  get diagnostics v_deleted = row_count;

  if v_deleted <> 1 then
    perform public._aani_admin_write_audit(
      'delete_post',
      'post',
      p_post_id,
      'قرار إداري',
      'error',
      'result',
      'delete_failed',
      true
    );

    return jsonb_build_object(
      'ok', false,
      'error', 'delete_failed'
    );
  end if;

  perform public._aani_admin_write_audit(
    'delete_post',
    'post',
    p_post_id,
    'قرار إداري',
    'ok',
    'owner_id',
    v_owner::text,
    true
  );

  return jsonb_build_object(
    'ok', true,
    'post_id', p_post_id
  );
end;
$$;

revoke all on function public.aani_admin_delete_post(uuid)
  from public, anon, authenticated;

grant execute on function public.aani_admin_delete_post(uuid)
  to authenticated;

commit;
