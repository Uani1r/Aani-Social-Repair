-- حذف التعليقات والقصص إدارياً عبر RPC خادمي بصلاحية admin.content.moderate.
-- الهوية من auth.uid() حصراً، والتدقيق عبر _aani_admin_write_audit في المعاملة نفسها.
-- حذف القصة يمرّ على public.stories وحده حتى يعمل Trigger media_deletion_jobs
-- وتُدار وسائط ImageKit بآلية التنظيف الحالية. حذف التعليق يحذف صفّه وحده فقط:
-- الردود تبقى (parent_id يصبح null) ولا يُحذف المنشور الأب.
begin;

create or replace function public.aani_admin_delete_comment(
  p_comment_id uuid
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

  if p_comment_id is null then
    raise exception 'comment id required'
      using errcode = '22023';
  end if;

  perform public._aani_admin_require('admin.content.moderate');

  select comment.user_id
    into v_owner
  from public.comments as comment
  where comment.id = p_comment_id
  for update;

  if not found then
    perform public._aani_admin_write_audit(
      'delete_comment',
      'comment',
      p_comment_id,
      'قرار إداري',
      'error',
      'result',
      'not_found',
      true
    );
    return jsonb_build_object(
      'ok', false,
      'error', 'comment_not_found'
    );
  end if;

  delete from public.comments as comment
  where comment.id = p_comment_id;

  get diagnostics v_deleted = row_count;

  if v_deleted <> 1 then
    perform public._aani_admin_write_audit(
      'delete_comment',
      'comment',
      p_comment_id,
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
    'delete_comment',
    'comment',
    p_comment_id,
    'قرار إداري',
    'ok',
    'owner_id',
    v_owner::text,
    true
  );

  return jsonb_build_object(
    'ok', true,
    'comment_id', p_comment_id
  );
end;
$$;

create or replace function public.aani_admin_delete_story(
  p_story_id uuid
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

  if p_story_id is null then
    raise exception 'story id required'
      using errcode = '22023';
  end if;

  perform public._aani_admin_require('admin.content.moderate');

  select story.user_id
    into v_owner
  from public.stories as story
  where story.id = p_story_id
  for update;

  if not found then
    perform public._aani_admin_write_audit(
      'delete_story',
      'story',
      p_story_id,
      'قرار إداري',
      'error',
      'result',
      'not_found',
      true
    );
    return jsonb_build_object(
      'ok', false,
      'error', 'story_not_found'
    );
  end if;

  delete from public.stories as story
  where story.id = p_story_id;

  get diagnostics v_deleted = row_count;

  if v_deleted <> 1 then
    perform public._aani_admin_write_audit(
      'delete_story',
      'story',
      p_story_id,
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
    'delete_story',
    'story',
    p_story_id,
    'قرار إداري',
    'ok',
    'owner_id',
    v_owner::text,
    true
  );

  return jsonb_build_object(
    'ok', true,
    'story_id', p_story_id
  );
end;
$$;

revoke all on function public.aani_admin_delete_comment(uuid)
  from public, anon, authenticated;
revoke all on function public.aani_admin_delete_story(uuid)
  from public, anon, authenticated;

grant execute on function public.aani_admin_delete_comment(uuid)
  to authenticated;
grant execute on function public.aani_admin_delete_story(uuid)
  to authenticated;

do $$
declare
  v_proc record;
begin
  if to_regprocedure('public.aani_admin_delete_comment(uuid)') is null then
    raise exception 'ASSERT: aani_admin_delete_comment(uuid) is missing';
  end if;
  if to_regprocedure('public.aani_admin_delete_story(uuid)') is null then
    raise exception 'ASSERT: aani_admin_delete_story(uuid) is missing';
  end if;
  for v_proc in
    select proc.oid, proc.proname, proc.prosecdef, proc.proconfig,
           proc.prorettype, proc.prosrc
    from pg_proc as proc
    where proc.oid in (
      to_regprocedure('public.aani_admin_delete_comment(uuid)'),
      to_regprocedure('public.aani_admin_delete_story(uuid)')
    )
  loop
    if v_proc.prosecdef is not true then
      raise exception 'ASSERT: % must be SECURITY DEFINER', v_proc.proname;
    end if;
    if v_proc.prorettype <> 'jsonb'::regtype then
      raise exception 'ASSERT: % must return jsonb', v_proc.proname;
    end if;
    if v_proc.proconfig is null
       or not (array_to_string(v_proc.proconfig, ',') ~ '^search_path=(""|)$') then
      raise exception 'ASSERT: % must pin search_path', v_proc.proname;
    end if;
    if v_proc.prosrc !~* '_aani_admin_require\(''admin\.content\.moderate''\)' then
      raise exception 'ASSERT: % must require admin.content.moderate', v_proc.proname;
    end if;
    if has_function_privilege('anon', v_proc.oid, 'EXECUTE') then
      raise exception 'ASSERT: anon must not execute %', v_proc.proname;
    end if;
    if not has_function_privilege('authenticated', v_proc.oid, 'EXECUTE') then
      raise exception 'ASSERT: authenticated must execute %', v_proc.proname;
    end if;
  end loop;
end
$$;

notify pgrst, 'reload schema';

commit;
