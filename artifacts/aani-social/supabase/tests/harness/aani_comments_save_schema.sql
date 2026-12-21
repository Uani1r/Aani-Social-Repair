-- مخطط اختباري مصغّر لإصلاح حفظ التعليقات (20280114000000).
-- لا Supabase ولا شبكة: أدوار + auth.uid/auth.role + profiles/follows/posts/
-- comments/user_restrictions + دوال الخصوصية القائمة بصورتها في الإنتاج +
-- سياساتها قبل الترحيل. يُبنى قبل تطبيق الترحيل مرتين ثم يُشغَّل الاختبار.
--
-- لا مشغّل aani_comments_closed_guard هنا عمداً: اختبار رفض غير المصرح له
-- بسياسة INSERT التقييدية وحدها يثبت أن الحارس التقييدي يكفي، والمشغّل في
-- الإنتاج طبقة إضافية لا تُمسّ.

create role anon;
create role authenticated;
create role service_role;

create schema if not exists auth;

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

create or replace function auth.role()
returns text
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.role', true), '')
$$;

grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
grant execute on function auth.role() to anon, authenticated, service_role;

create table public.profiles (
  id uuid primary key,
  username text,
  is_private boolean not null default false
);

create table public.follows (
  follower_id uuid not null references public.profiles (id) on delete cascade,
  following_id uuid not null references public.profiles (id) on delete cascade,
  primary key (follower_id, following_id)
);

create table public.user_restrictions (
  restricter_id uuid not null references public.profiles (id) on delete cascade,
  restricted_user_id uuid not null references public.profiles (id) on delete cascade,
  primary key (restricter_id, restricted_user_id)
);

create table public.posts (
  id uuid primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  content text not null default '',
  visibility text not null default 'public',
  hide_comments boolean not null default false,
  comments_disabled boolean not null default false,
  comment_privacy text not null default 'everyone',
  allowed_commenters uuid[] not null default '{}'::uuid[]
);

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid references public.posts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  parent_id uuid references public.comments (id) on delete cascade,
  content text not null default '',
  image_url text,
  created_at timestamptz not null default now()
);

alter table public.comments enable row level security;

grant usage on schema public to anon, authenticated, service_role;
revoke all on table public.comments from public, anon, authenticated;
grant select, insert on table public.comments to authenticated;

-- ---------------------------------------------------------------------
-- الدوال كما هي في الإنتاج قبل 20280114000000
-- ---------------------------------------------------------------------
create or replace function public.aani_can_view_post_comments(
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
      and p_viewer_id = auth.uid()
      and (
        post.user_id = p_viewer_id
        or (
          not post.hide_comments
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
      )
  );
$$;

create or replace function public.aani_can_comment_on_post(
  p_post_id uuid,
  p_commenter_id uuid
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
      and coalesce(post.comments_disabled, false) = false
      and (p_commenter_id = auth.uid() or auth.role() = 'service_role')
      and (
        post.user_id = p_commenter_id
        or (
          coalesce(post.visibility, 'public') <> 'private'
          and not post.hide_comments
          and (
            not owner.is_private
            or exists (
              select 1
              from public.follows as accepted
              where accepted.follower_id = p_commenter_id
                and accepted.following_id = post.user_id
            )
          )
          and case post.comment_privacy
            when 'followers' then exists (
              select 1
              from public.follows as follower
              where follower.follower_id = p_commenter_id
                and follower.following_id = post.user_id
            )
            when 'custom' then
              post.allowed_commenters @> array[p_commenter_id]
              and exists (
                select 1
                from public.follows as outgoing
                join public.follows as incoming
                  on incoming.follower_id = outgoing.following_id
                 and incoming.following_id = outgoing.follower_id
                where outgoing.follower_id = post.user_id
                  and outgoing.following_id = p_commenter_id
              )
            else true
          end
        )
      )
  );
$$;

-- النسخة الأصلية ذات المعاملين (20270220000000): تشترط وجود صف التعليق.
create or replace function public.aani_comment_visible_under_restriction(
  p_post_id uuid,
  p_author_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and exists (
      select 1
      from public.comments as comment
      where comment.post_id = p_post_id
        and comment.user_id = p_author_id
    )
    and not exists (
      select 1
      from public.posts as post
      join public.user_restrictions as restriction
        on restriction.restricter_id = post.user_id
       and restriction.restricted_user_id = p_author_id
      where post.id = p_post_id
        and p_author_id <> post.user_id
        and (select auth.uid()) <> post.user_id
        and (select auth.uid()) <> p_author_id
    );
$$;

revoke all on function public.aani_can_view_post_comments(uuid, uuid) from public, anon;
revoke all on function public.aani_can_comment_on_post(uuid, uuid) from public, anon;
revoke all on function public.aani_comment_visible_under_restriction(uuid, uuid) from public, anon;
grant execute on function public.aani_can_view_post_comments(uuid, uuid) to authenticated;
grant execute on function public.aani_can_comment_on_post(uuid, uuid) to authenticated;
grant execute on function public.aani_comment_visible_under_restriction(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- السياسات كما هي في الإنتاج قبل 20280114000000
-- ---------------------------------------------------------------------
create policy "Signed-in users can read comments" on public.comments
  for select to authenticated using (true);

create policy aani_comments_privacy_read_guard on public.comments
  as restrictive for select to authenticated
  using (public.aani_can_view_post_comments(post_id, (select auth.uid())));

create policy aani_comments_restriction_read_guard on public.comments
  as restrictive for select to authenticated
  using (public.aani_comment_visible_under_restriction(post_id, user_id));

create policy "Users can create comments as themselves" on public.comments
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy aani_comments_privacy_insert_guard on public.comments
  as restrictive for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and public.aani_can_comment_on_post(post_id, (select auth.uid()))
  );

-- ---------------------------------------------------------------------
-- بذور الاختبار
--   1111 صاحب حساب عام                    3333 صاحب حساب خاص
--   2222 مستخدم عادي                       4444 متابع للحساب الخاص
--   5555 غير متابع                         6666 حساب مقيّد من صاحب 1111
--   7777 قارئ آخر
-- ---------------------------------------------------------------------
insert into public.profiles (id, username, is_private) values
  ('11111111-1111-4111-8111-111111111111', 'owner_public', false),
  ('22222222-2222-4222-8222-222222222222', 'commenter_a', false),
  ('33333333-3333-4333-8333-333333333333', 'owner_private', true),
  ('44444444-4444-4444-8444-444444444444', 'follower_private', false),
  ('55555555-5555-4555-8555-555555555555', 'outsider', false),
  ('66666666-6666-4666-8666-666666666666', 'restricted_author', false),
  ('77777777-7777-4777-8777-777777777777', 'other_reader', false);

insert into public.follows (follower_id, following_id) values
  ('44444444-4444-4444-8444-444444444444', '33333333-3333-4333-8333-333333333333');

insert into public.user_restrictions (restricter_id, restricted_user_id) values
  ('11111111-1111-4111-8111-111111111111', '66666666-6666-4666-8666-666666666666');

insert into public.posts (id, user_id, content, visibility, hide_comments, comments_disabled) values
  ('a0000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'منشور عام', 'public', false, false),
  ('a0000000-0000-4000-8000-000000000002', '33333333-3333-4333-8333-333333333333', 'منشور حساب خاص', 'public', false, false),
  ('a0000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', 'منشور خاص', 'private', false, false),
  ('a0000000-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111', 'منشور مخفي التعليقات', 'public', true, false),
  ('a0000000-0000-4000-8000-000000000005', '11111111-1111-4111-8111-111111111111', 'منشور مغلق التعليقات', 'public', false, true);

insert into public.comments (id, post_id, user_id, content) values
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', '66666666-6666-4666-8666-666666666666', 'تعليق حساب مقيّد'),
  ('b0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', 'تعليق عام'),
  ('b0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'تعليق صاحب المنشور'),
  ('b0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-000000000002', '44444444-4444-4444-8444-444444444444', 'تعليق متابع'),
  ('b0000000-0000-4000-8000-000000000005', 'a0000000-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111', 'تعليق منشور مخفي التعليقات'),
  ('b0000000-0000-4000-8000-000000000006', 'a0000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', 'تعليق منشور خاص');
