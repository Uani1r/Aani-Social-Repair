\set ON_ERROR_STOP on
\pset pager off

-- =====================================================================
-- غياب aani_emit_interaction_notification: تطبيق 20270215000000 لا ينشئ دالة
-- وهمية، ويضبط security_invoker=true على story_viewer_entries.
-- يُشغَّل بعد harness/aani_story_reshare_schema.sql وترحيلات القصص ثم 20270215000000.
-- =====================================================================

do $$
begin
  if to_regprocedure(
    'public.aani_emit_interaction_notification(uuid, uuid, text, uuid, uuid, uuid, text, jsonb)'
  ) is not null then
    raise exception 'ASSERT: the absent path must not create aani_emit_interaction_notification';
  end if;

  if not exists (
    select 1 from pg_class
    where oid = 'public.story_viewer_entries'::regclass
      and 'security_invoker=true' = any (coalesce(reloptions, '{}'::text[]))
  ) then
    raise exception 'ASSERT: story_viewer_entries must have security_invoker=true';
  end if;
end
$$;
