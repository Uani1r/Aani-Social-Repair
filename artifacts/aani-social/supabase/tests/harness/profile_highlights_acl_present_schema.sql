-- Minimal throwaway schema for the Profile Highlights ACL hardening presence path.
-- Creates the four functions with the broad PUBLIC EXECUTE that production/Supabase
-- default privileges give them, so the two hardening migrations really remove it.
-- Runs only on temporary CI PostgreSQL, never on a Supabase project.

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin;
  end if;
end
$$;

grant usage on schema public to anon, authenticated, service_role;

create or replace function public.aani_add_profile_highlight(
  p_user_id uuid,
  p_media_url text,
  p_media_type text,
  p_caption text,
  p_collection_id text,
  p_story_id uuid
)
returns uuid
language sql
as $$
  select p_user_id;
$$;

create or replace function public.aani_can_view_profile_highlight(
  p_highlight_id uuid,
  p_is_owner boolean
)
returns boolean
language sql
as $$
  select coalesce(p_is_owner, false);
$$;

create or replace function public.aani_reorder_profile_content(
  p_content_type text,
  p_ordered_ids uuid[]
)
returns void
language sql
as $$
  select;
$$;

create or replace function public.aani_assign_profile_highlight_collection_display_order()
returns trigger
language plpgsql
as $$
begin
  return new;
end;
$$;

-- كما تمنح Supabase الصلاحيات الافتراضية للدوال الجديدة.
grant execute on function public.aani_add_profile_highlight(uuid, text, text, text, text, uuid) to public;
grant execute on function public.aani_can_view_profile_highlight(uuid, boolean) to public;
grant execute on function public.aani_reorder_profile_content(text, uuid[]) to public;
grant execute on function public.aani_assign_profile_highlight_collection_display_order() to public;
