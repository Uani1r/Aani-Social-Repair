\set ON_ERROR_STOP on
\pset pager off

-- =====================================================================
-- وجود aani_emit_interaction_notification: تطبيق 20270215000000 يسحب EXECUTE
-- من PUBLIC وanon وauthenticated ويبقيه لـservice_role (وللمالك).
-- يثبت بـhas_function_privilege وaclexplode (لا بقراءة أوامر GRANT).
-- يُشغَّل بعد harness/aani_emit_notification_presence.sql وإعادة تطبيق
-- 20270215000000_harden_story_viewer_entries_and_notification_emit.sql.
-- =====================================================================

do $$
declare
  v_oid oid := to_regprocedure(
    'public.aani_emit_interaction_notification(uuid, uuid, text, uuid, uuid, uuid, text, jsonb)'
  )::oid;
  v_public_execute boolean;
begin
  if v_oid is null then
    raise exception 'ASSERT: aani_emit_interaction_notification must exist';
  end if;

  select exists (
    select 1
    from pg_proc as p
    cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) as acl
    where p.oid = v_oid
      and acl.grantee = 0
      and acl.privilege_type = 'EXECUTE'
  ) into v_public_execute;
  if coalesce(v_public_execute, false) then
    raise exception 'ASSERT: PUBLIC must not hold EXECUTE on aani_emit_interaction_notification';
  end if;

  if has_function_privilege('anon', v_oid, 'EXECUTE') then
    raise exception 'ASSERT: anon must not hold EXECUTE on aani_emit_interaction_notification';
  end if;

  if has_function_privilege('authenticated', v_oid, 'EXECUTE') then
    raise exception 'ASSERT: authenticated must not hold EXECUTE on aani_emit_interaction_notification';
  end if;

  if not has_function_privilege('service_role', v_oid, 'EXECUTE') then
    raise exception 'ASSERT: service_role must hold EXECUTE on aani_emit_interaction_notification';
  end if;

  if not has_function_privilege('postgres', v_oid, 'EXECUTE') then
    raise exception 'ASSERT: the function owner postgres must keep EXECUTE';
  end if;
end
$$;
