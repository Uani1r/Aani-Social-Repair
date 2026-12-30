\set ON_ERROR_STOP on
\pset pager off

-- =====================================================================
-- تحقق ACL لترحيلَي تصليب Profile Highlights عند وجود الدوال:
--   20261124214847_profile_highlights_anon_rpc_acl_hardening.sql
--   20261124220323_profile_highlight_trigger_acl_hardening.sql
-- يُشغَّل بعد harness/profile_highlights_acl_present_schema.sql ثم الترحيلين.
-- يثبت بـhas_function_privilege وaclexplode (لا بقراءة أوامر GRANT):
--   aani_add_profile_highlight / aani_can_view_profile_highlight /
--   aani_reorder_profile_content: PUBLIC وanon بلا EXECUTE، authenticated يملكه.
--   aani_assign_profile_highlight_collection_display_order:
--   PUBLIC وanon وauthenticated بلا EXECUTE، service_role يملكه.
-- =====================================================================

do $$
declare
  v_sig text;
  v_oid oid;
  v_public_execute boolean;
begin
  foreach v_sig in array array[
    'public.aani_add_profile_highlight(uuid, text, text, text, text, uuid)',
    'public.aani_can_view_profile_highlight(uuid, boolean)',
    'public.aani_reorder_profile_content(text, uuid[])'
  ]
  loop
    v_oid := to_regprocedure(v_sig)::oid;
    if v_oid is null then
      raise exception 'ASSERT: % must exist', v_sig;
    end if;

    if (select count(*) from pg_proc where oid = v_oid) <> 1 then
      raise exception 'ASSERT: % must exist once', v_sig;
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
      raise exception 'ASSERT: PUBLIC must not hold EXECUTE on %', v_sig;
    end if;

    if has_function_privilege('anon', v_oid, 'EXECUTE') then
      raise exception 'ASSERT: anon must not hold EXECUTE on %', v_sig;
    end if;

    if not has_function_privilege('authenticated', v_oid, 'EXECUTE') then
      raise exception 'ASSERT: authenticated must hold EXECUTE on %', v_sig;
    end if;
  end loop;

  v_sig := 'public.aani_assign_profile_highlight_collection_display_order()';
  v_oid := to_regprocedure(v_sig)::oid;
  if v_oid is null then
    raise exception 'ASSERT: % must exist', v_sig;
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
    raise exception 'ASSERT: PUBLIC must not hold EXECUTE on %', v_sig;
  end if;

  if has_function_privilege('anon', v_oid, 'EXECUTE') then
    raise exception 'ASSERT: anon must not hold EXECUTE on %', v_sig;
  end if;

  if has_function_privilege('authenticated', v_oid, 'EXECUTE') then
    raise exception 'ASSERT: authenticated must not hold EXECUTE on %', v_sig;
  end if;

  if not has_function_privilege('service_role', v_oid, 'EXECUTE') then
    raise exception 'ASSERT: service_role must hold EXECUTE on %', v_sig;
  end if;
end
$$;
