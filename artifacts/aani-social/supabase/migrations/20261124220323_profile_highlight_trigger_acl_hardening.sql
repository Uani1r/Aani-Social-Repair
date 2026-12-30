begin;
-- الدالة تُنشأ في ترحيلات highlights اللاحقة؛ إن كانت موجودة (الإنتاج) تُضبط
-- صلاحياتها وتُتحقق، وإن غابت (قاعدة فارغة قبل تلك الترحيلات) لا يفشل الملف.
do $$
declare
  v_fn regprocedure := to_regprocedure('public.aani_assign_profile_highlight_collection_display_order()');
  v_public_execute boolean;
begin
  if v_fn is null then
    return;
  end if;
  execute 'revoke all on function public.aani_assign_profile_highlight_collection_display_order() from public, anon, authenticated';
  execute 'grant execute on function public.aani_assign_profile_highlight_collection_display_order() to service_role';
  select exists (
    select 1
    from pg_proc p
    cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) as acl
    where p.oid = v_fn
      and acl.grantee = 0
      and acl.privilege_type = 'EXECUTE'
  ) into v_public_execute;
  if coalesce(v_public_execute, false)
     or has_function_privilege('anon', 'public.aani_assign_profile_highlight_collection_display_order()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.aani_assign_profile_highlight_collection_display_order()', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.aani_assign_profile_highlight_collection_display_order()', 'EXECUTE') then
    raise exception 'Profile highlight trigger function ACL verification failed';
  end if;
end $$;
notify pgrst, 'reload schema';
commit;
