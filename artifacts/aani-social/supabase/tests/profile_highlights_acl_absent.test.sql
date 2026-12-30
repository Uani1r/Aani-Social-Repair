\set ON_ERROR_STOP on
\pset pager off

-- =====================================================================
-- تحقق مسار غياب دوال Profile Highlights:
--   20261124214847_profile_highlights_anon_rpc_acl_hardening.sql
--   20261124220323_profile_highlight_trigger_acl_hardening.sql
-- يُشغَّل بعد harness/profile_highlights_acl_absent_schema.sql ثم الترحيلين.
-- يثبت أن الترحيلين ينجحان دون إنشاء أي دالة وهمية.
-- =====================================================================

do $$
declare
  v_sig text;
begin
  foreach v_sig in array array[
    'public.aani_add_profile_highlight(uuid, text, text, text, text, uuid)',
    'public.aani_can_view_profile_highlight(uuid, boolean)',
    'public.aani_reorder_profile_content(text, uuid[])',
    'public.aani_assign_profile_highlight_collection_display_order()'
  ]
  loop
    if to_regprocedure(v_sig) is not null then
      raise exception 'ASSERT: the absent path must not create %', v_sig;
    end if;
  end loop;

  if exists (
    select 1
    from pg_proc as p
    join pg_namespace as n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'aani_add_profile_highlight',
        'aani_can_view_profile_highlight',
        'aani_reorder_profile_content',
        'aani_assign_profile_highlight_collection_display_order'
      )
  ) then
    raise exception 'ASSERT: the absent path must not create any highlight function';
  end if;
end
$$;
