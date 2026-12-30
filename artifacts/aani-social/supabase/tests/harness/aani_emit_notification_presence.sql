-- Stub for the presence path of the notification emit ACL test: creates
-- public.aani_emit_interaction_notification with the broad PUBLIC EXECUTE that
-- Supabase default privileges give a new function, so 20270215000000 really
-- removes it. Runs only on temporary CI PostgreSQL, never on production.
create or replace function public.aani_emit_interaction_notification(
  p_actor_id uuid,
  p_recipient_id uuid,
  p_type text,
  p_reference_id uuid,
  p_parent_id uuid,
  p_story_id uuid,
  p_content text,
  p_payload jsonb
)
returns void
language sql
as $$
  select;
$$;

grant execute on function public.aani_emit_interaction_notification(uuid, uuid, text, uuid, uuid, uuid, text, jsonb) to public;
