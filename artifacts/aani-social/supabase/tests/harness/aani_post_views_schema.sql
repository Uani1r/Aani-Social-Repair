-- =====================================================================
-- بيئة اختبار ترحيل مشاهدات المنشورات (20280118000000) على PostgreSQL مؤقت.
--
-- تُنشئ الحد الأدنى الذي يعتمد عليه الترحيل والاختبار فقط: الأدوار،
-- auth.uid()، profiles/follows/posts/user_blocks، ودوال الخصوصية الحالية
-- (aani_can_read_post و aani_is_user_blocked و aani_can_read_post_interactions)
-- بصورتها في الإنتاج. لا Supabase ولا شبكة ولا بيانات إنتاج.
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
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text,
  is_private boolean not null default false
);

create table public.follows (
  follower_id uuid not null references public.profiles (id) on delete cascade,
  following_id uuid not null references public.profiles (id) on delete cascade,
  primary key (follower_id, following_id)
);

create table public.user_blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_user_id uuid not null references public.profiles (id) on delete cascade,
  primary key (blocker_id, blocked_user_id)
);

create table public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  content text not null default '',
  visibility text not null default 'public' check (visibility in ('public', 'private'))
);

grant usage on schema public to anon, authenticated, service_role;
grant select on public.posts to authenticated, anon;
grant select on public.profiles to authenticated;

-- سياسات profiles كما في الإنتاج: القراءة لكل مسجّل، والتعديل لصاحب الحساب وحده.
alter table public.profiles enable row level security;

drop policy if exists "Signed-in users can read profiles" on public.profiles;
create policy "Signed-in users can read profiles"
  on public.profiles for select to authenticated
  using (true);

drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile"
  on public.profiles for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- ---------------------------------------------------------------------
-- دوال الخصوصية الحالية بصورتها في الإنتاج (20270203، 20270204، 20270205)
-- ---------------------------------------------------------------------
create or replace function public.aani_can_read_post(
  p_post_id uuid,
  p_viewer_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.posts as post
    join public.profiles as owner on owner.id = post.user_id
    where post.id = p_post_id
      and (
        (
          p_viewer_id is not null
          and p_viewer_id = auth.uid()
          and post.user_id = p_viewer_id
        )
        or (
          p_viewer_id is not null
          and p_viewer_id = auth.uid()
          and coalesce(post.visibility, 'public') <> 'private'
          and (
            not owner.is_private
            or exists (
              select 1
              from public.follows as accepted
              where accepted.follower_id = p_viewer_id
                and accepted.following_id = post.user_id
            )
          )
        )
        or (
          auth.uid() is null
          and p_viewer_id is null
          and coalesce(post.visibility, 'public') <> 'private'
          and not owner.is_private
        )
      )
  );
$$;

revoke all on function public.aani_can_read_post(uuid, uuid) from public, anon, authenticated;
grant execute on function public.aani_can_read_post(uuid, uuid) to authenticated, anon;

create or replace function public.aani_is_user_blocked(p_user_a uuid, p_user_b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    auth.uid() is not null
    and auth.uid() in (p_user_a, p_user_b)
    and exists (
      select 1
      from public.user_blocks as blocked
      where (blocked.blocker_id = p_user_a and blocked.blocked_user_id = p_user_b)
         or (blocked.blocker_id = p_user_b and blocked.blocked_user_id = p_user_a)
    ),
    false
  );
$$;

revoke all on function public.aani_is_user_blocked(uuid, uuid) from public;
grant execute on function public.aani_is_user_blocked(uuid, uuid) to authenticated;

create or replace function public.aani_can_read_post_interactions(
  p_post_id uuid,
  p_viewer_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.aani_can_read_post(p_post_id, p_viewer_id)
    and not public.aani_is_user_blocked(
      p_viewer_id,
      (select post.user_id from public.posts as post where post.id = p_post_id)
    );
$$;

revoke all on function public.aani_can_read_post_interactions(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.aani_can_read_post_interactions(uuid, uuid)
  to authenticated;
