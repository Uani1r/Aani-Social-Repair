-- =====================================================================
-- بيئة اختبار قصص الحسابين وظهورها للمشاهد (PostgreSQL مؤقت، بلا Supabase).
--
-- تعيد إنتاج الجداول والدوال وسياسات RLS الحالية التي تحكم قراءة الشريط:
-- profiles / follows / close_friends / user_blocks / stories / story_hides،
-- aani_can_view_story بقواعد الجمهور (عام، متابعون، حساب خاص، مقربون
-- بمتابعة متبادلة، حظر في أي اتجاه، انتهاء الصلاحية)، وسياسات القراءة
-- permissive + restrictive. وتنشئ منشور supabase_realtime لاختبار ترحيل
-- aani_stories_realtime_publication.
-- =====================================================================

create schema if not exists auth;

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

create table if not exists auth.users (
  id uuid primary key,
  email text
);

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'
  )::uuid;
$$;

grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text,
  full_name text,
  is_private boolean not null default false,
  is_verified boolean not null default false
);

create table public.follows (
  follower_id uuid not null references public.profiles (id) on delete cascade,
  following_id uuid not null references public.profiles (id) on delete cascade,
  primary key (follower_id, following_id)
);

create table public.close_friends (
  user_id uuid not null references public.profiles (id) on delete cascade,
  friend_id uuid not null references public.profiles (id) on delete cascade,
  primary key (user_id, friend_id)
);

create table public.user_blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  primary key (blocker_id, blocked_id)
);

create table public.story_hides (
  hider_id uuid not null references public.profiles (id) on delete cascade,
  hidden_user_id uuid not null references public.profiles (id) on delete cascade,
  primary key (hider_id, hidden_user_id)
);

create table public.stories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  media_url text,
  media_type text not null default 'photo',
  thumbnail_url text,
  caption text,
  is_close_friends boolean not null default false,
  audience text not null default 'all',
  duration_seconds integer not null default 60,
  timed_texts jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours'),
  filter_key text,
  original_story_id uuid,
  share_type text not null default 'original',
  sound_id uuid,
  sound_trim_start real,
  sound_trim_end real
);

grant usage on schema public to anon, authenticated, service_role;
grant select on public.profiles, public.follows, public.close_friends,
  public.user_blocks, public.story_hides, public.stories to authenticated;

alter table public.profiles enable row level security;
alter table public.follows enable row level security;
alter table public.stories enable row level security;

create policy aani_test_profiles_select on public.profiles
  for select to authenticated using (true);

create policy aani_test_follows_select on public.follows
  for select to authenticated using (true);

create or replace function public.aani_is_mutual_follow(p_user_id uuid, p_friend_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.follows as outgoing
    join public.follows as incoming
      on incoming.follower_id = outgoing.following_id
     and incoming.following_id = outgoing.follower_id
    where outgoing.follower_id = p_user_id
      and outgoing.following_id = p_friend_id
  );
$$;

revoke all on function public.aani_is_mutual_follow(uuid, uuid) from public;
grant execute on function public.aani_is_mutual_follow(uuid, uuid) to authenticated;

-- مرآة لقواعد aani_can_view_story الحالية (20270225000000): الجمهور،
-- الحساب الخاص، المقربون بمتابعة متبادلة، الحظر في أي اتجاه، الانتهاء،
-- وسلامة سلسلة إعادة المشاركة.
create or replace function public.aani_can_view_story(p_story_id uuid, p_viewer_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result boolean;
begin
  with recursive story_chain (
    id,
    user_id,
    is_close_friends,
    original_story_id,
    media_url,
    media_type,
    created_at,
    expires_at,
    share_type,
    parent_link_valid,
    audience
  ) as (
    select
      story.id,
      story.user_id,
      story.is_close_friends,
      story.original_story_id,
      story.media_url,
      story.media_type,
      story.created_at,
      story.expires_at,
      story.share_type,
      true,
      coalesce(
        nullif(to_jsonb(story) ->> 'audience', ''),
        case when story.is_close_friends then 'close_friends' else 'all' end
      )
    from public.stories as story
    where story.id = p_story_id

    union all

    select
      original.id,
      original.user_id,
      original.is_close_friends,
      original.original_story_id,
      original.media_url,
      original.media_type,
      original.created_at,
      original.expires_at,
      original.share_type,
      child.share_type = 'reshare'
        and child.media_url is not distinct from original.media_url
        and child.media_type = original.media_type,
      coalesce(
        nullif(to_jsonb(original) ->> 'audience', ''),
        case when original.is_close_friends then 'close_friends' else 'all' end
      )
    from public.stories as original
    join story_chain as child on child.original_story_id = original.id
  )
  select
    p_viewer_id is not null
    and exists (select 1 from story_chain where id = p_story_id)
    and not exists (
      select 1
      from story_chain as story
      join public.profiles as owner on owner.id = story.user_id
      where story.created_at < now() - interval '24 hours'
        or story.created_at > now() + interval '5 minutes'
        or story.expires_at <= now()
        or story.expires_at > story.created_at + interval '24 hours'
        or not story.parent_link_valid
        or (
          story.user_id <> p_viewer_id
          and (
            exists (
              select 1 from public.user_blocks as blocked
              where (blocked.blocker_id = story.user_id and blocked.blocked_id = p_viewer_id)
                 or (blocked.blocker_id = p_viewer_id and blocked.blocked_id = story.user_id)
            )
            or exists (
              select 1 from public.story_hides as hidden
              where hidden.hider_id = story.user_id
                and hidden.hidden_user_id = p_viewer_id
            )
            or (owner.is_private and not exists (
              select 1
              from public.follows as accepted
              where accepted.follower_id = p_viewer_id
                and accepted.following_id = story.user_id
            ))
            or (
              story.is_close_friends
              and (
                not exists (
                  select 1
                  from public.close_friends as listed
                  where listed.user_id = story.user_id
                    and listed.friend_id = p_viewer_id
                )
                or not public.aani_is_mutual_follow(p_viewer_id, story.user_id)
              )
            )
            or (
              not story.is_close_friends
              and case lower(coalesce(story.audience, 'all'))
                when 'all' then false
                when 'public' then false
                when 'close_friends' then (
                  not exists (
                    select 1
                    from public.close_friends as listed
                    where listed.user_id = story.user_id
                      and listed.friend_id = p_viewer_id
                  )
                  or not public.aani_is_mutual_follow(p_viewer_id, story.user_id)
                )
                when 'followers' then not exists (
                  select 1
                  from public.follows as accepted
                  where accepted.follower_id = p_viewer_id
                    and accepted.following_id = story.user_id
                )
                else true
              end
            )
          )
        )
    )
  into v_result;

  return coalesce(v_result, false);
end;
$$;

revoke all on function public.aani_can_view_story(uuid, uuid) from public, anon;
grant execute on function public.aani_can_view_story(uuid, uuid) to authenticated, service_role;

create policy aani_test_stories_select_visible on public.stories
  as permissive for select to authenticated
  using (
    (
      user_id = auth.uid()
      and created_at >= now() - interval '24 hours'
      and created_at <= now() + interval '5 minutes'
      and expires_at > now()
      and expires_at <= created_at + interval '24 hours'
    )
    or public.aani_can_view_story(id, auth.uid())
  );

create policy aani_test_stories_guard on public.stories
  as restrictive for select to authenticated
  using (
    created_at >= now() - interval '24 hours'
    and created_at <= now() + interval '5 minutes'
    and expires_at > now()
    and expires_at <= created_at + interval '24 hours'
    and (
      user_id = auth.uid()
      or public.aani_can_view_story(id, auth.uid())
    )
  );

-- منشور Realtime لاختبار ترحيل عضوية stories.
do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
end
$$;
