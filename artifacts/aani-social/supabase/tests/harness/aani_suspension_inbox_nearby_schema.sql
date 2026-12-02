-- مخطط اختباري مصغّر لحارس التعطيل على دالتي صندوق الرسائل والأشخاص القريبين.
-- لا Supabase ولا شبكة: أدوار Supabase، مخطط auth، والجداول التي تقرأها الدالتان
-- فقط. يُطبَّق قبل الترحيل، ثم يُطبَّق الترحيل، ثم يُشغَّل الاختبار.

create role anon;
create role authenticated;
create role service_role;

create schema if not exists auth;

create table auth.users (
  id uuid primary key
);

-- نفس عقد Supabase: auth.uid() يقرأ الجلسة. في الاختبار نضبطه بمتغيّر جلسة.
create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('aani.test_uid', true), '')::uuid
$$;

create table public.profiles (
  id uuid primary key,
  username text,
  full_name text,
  display_name text,
  avatar_url text,
  city text,
  city_key text,
  show_city boolean not null default true,
  is_nearby_visible boolean not null default true,
  is_deactivated boolean not null default false,
  created_at timestamptz not null default now()
);

-- العمود الثاني كما في الإنتاج (blocked_user_id).
create table public.user_blocks (
  blocker_id uuid not null,
  blocked_user_id uuid not null,
  created_at timestamptz not null default now()
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null,
  recipient_id uuid not null,
  content text,
  created_at timestamptz not null default now(),
  delivered_at timestamptz,
  read_at timestamptz
);

create table public.message_hides (
  user_id uuid not null,
  message_id uuid not null
);

create table public.aani_admin_suspensions (
  user_id uuid not null,
  state text not null,
  start_at timestamptz not null default now(),
  end_at timestamptz
);

create or replace function public.aani_admin_is_suspended(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.aani_admin_suspensions as suspension
    where suspension.user_id = p_user_id
      and suspension.state = 'active'
      and (suspension.end_at is null or suspension.end_at > now())
  )
$$;

-- نفس عقد حارس الإنتاج: 42501 للحساب المعطّل، وصامت لغيره.
create or replace function public.aani_assert_not_suspended()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.aani_admin_is_suspended(auth.uid()) then
    raise exception 'account suspended' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.aani_is_user_blocked(p_actor uuid, p_other uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_blocks as blocked
    where (blocked.blocker_id = p_actor and blocked.blocked_user_id = p_other)
       or (blocked.blocker_id = p_other and blocked.blocked_user_id = p_actor)
  )
$$;

create or replace function public.aani_try_parse_messages_inbox_cutoff(p_value text)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_value is null or btrim(p_value) = '' then
    return null;
  end if;
  return p_value::timestamptz;
exception when others then
  return null;
end;
$$;

grant usage on schema public to anon, authenticated, service_role;

revoke all on function public.aani_assert_not_suspended() from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- النسختان الأصليتان (بلا حارس) كما في الإنتاج: الترحيل 20271213000000
-- يستبدلهما بنسخة محمية، والاختبار يثبت الفرق.
-- ---------------------------------------------------------------------
create or replace function public.aani_get_messages_inbox_summaries(
  p_read_at_by_contact jsonb default '{}'::jsonb,
  p_request_tab_read_at timestamptz default null
)
returns table (
  contact_id uuid,
  last_message jsonb,
  unread_count bigint
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
begin
  if actor_id is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;

  return query
  with visible_messages as (
    select
      message.id,
      message.sender_id,
      message.recipient_id,
      message.content,
      message.created_at,
      message.delivered_at,
      message.read_at,
      case
        when message.sender_id = actor_id then message.recipient_id
        else message.sender_id
      end as contact_id
    from public.messages as message
    where (message.sender_id = actor_id or message.recipient_id = actor_id)
      and not public.aani_is_user_blocked(
        actor_id,
        case
          when message.sender_id = actor_id then message.recipient_id
          else message.sender_id
        end
      )
      and not exists (
        select 1
        from public.message_hides as hidden
        where hidden.user_id = actor_id
          and hidden.message_id = message.id
      )
  ), latest_messages as (
    select distinct on (visible.contact_id)
      visible.contact_id,
      visible.id,
      visible.sender_id,
      visible.recipient_id,
      visible.content,
      visible.created_at,
      visible.delivered_at,
      visible.read_at
    from visible_messages as visible
    order by visible.contact_id, visible.created_at desc, visible.id desc
  ), unread_messages as (
    select
      message.sender_id as contact_id,
      count(*) as unread_count
    from public.messages as message
    where message.recipient_id = actor_id
      and message.read_at is null
      and not public.aani_is_user_blocked(actor_id, message.sender_id)
      and message.created_at > greatest(
        coalesce(
          public.aani_try_parse_messages_inbox_cutoff(p_read_at_by_contact ->> message.sender_id::text),
          'epoch'::timestamptz
        ),
        coalesce(p_request_tab_read_at, 'epoch'::timestamptz)
      )
      and not exists (
        select 1
        from public.message_hides as hidden
        where hidden.user_id = actor_id
          and hidden.message_id = message.id
      )
    group by message.sender_id
  )
  select
    latest.contact_id,
    jsonb_build_object(
      'id', latest.id,
      'sender_id', latest.sender_id,
      'recipient_id', latest.recipient_id,
      'content', latest.content,
      'created_at', latest.created_at,
      'delivered_at', latest.delivered_at,
      'read_at', latest.read_at
    ),
    coalesce(unread.unread_count, 0)::bigint
  from latest_messages as latest
  left join unread_messages as unread on unread.contact_id = latest.contact_id
  order by latest.created_at desc, latest.id desc;
end;
$$;

create or replace function public.aani_nearby_people(p_limit integer default 200)
returns table (
  id uuid,
  username text,
  full_name text,
  display_name text,
  avatar_url text,
  city text
)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select profile.id, profile.city_key
    from public.profiles as profile
    where profile.id = (select auth.uid())
      and coalesce(profile.show_city, true)
  )
  select
    other.id,
    other.username,
    other.full_name,
    other.display_name,
    other.avatar_url,
    case when coalesce(other.show_city, true) then other.city else null end
  from public.profiles as other
  cross join me
  where (select auth.uid()) is not null
    and other.id <> me.id
    and me.city_key is not null
    and other.city_key = me.city_key
    and coalesce(other.show_city, true)
    and coalesce(other.is_nearby_visible, true)
    and not coalesce(other.is_deactivated, false)
    and not exists (
      select 1
      from public.user_blocks as blocked
      where (
        blocked.blocker_id = me.id
        and coalesce(to_jsonb(blocked) ->> 'blocked_user_id', to_jsonb(blocked) ->> 'blocked_id') = other.id::text
      ) or (
        blocked.blocker_id = other.id
        and coalesce(to_jsonb(blocked) ->> 'blocked_user_id', to_jsonb(blocked) ->> 'blocked_id') = me.id::text
      )
    )
  order by other.created_at desc
  limit least(greatest(coalesce(p_limit, 200), 1), 500);
$$;

revoke all on function public.aani_get_messages_inbox_summaries(jsonb, timestamptz) from public, anon;
grant execute on function public.aani_get_messages_inbox_summaries(jsonb, timestamptz) to authenticated;
revoke all on function public.aani_nearby_people(integer) from public, anon;
grant execute on function public.aani_nearby_people(integer) to authenticated;
