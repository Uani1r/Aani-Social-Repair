-- =====================================================================
-- بيئة اختبار نظام الحظر (PostgreSQL مؤقت، بلا Supabase).
-- تطابق أعمدة الإنتاج الأساسية، وخاصة user_blocks بعمودي blocked_id
-- و blocked_user_id، ثم تُطبَّق الترحيلات الفعلية من المستودع.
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

-- profiles بالأعمدة التي تستعملها دوال الملف والملفات المحيطة.
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text,
  full_name text,
  display_name text not null default 'Member',
  avatar_url text,
  cover_url text,
  cover_position_x real default 50,
  cover_position_y real default 50,
  bio text not null default '',
  job text,
  website text,
  gender text default 'male',
  is_private boolean not null default false,
  is_deactivated boolean not null default false,
  is_verified boolean not null default false,
  show_city boolean not null default true,
  show_job boolean not null default false,
  show_birth_date boolean not null default false,
  city text,
  location text,
  birth_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  blocked_user_id uuid references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id)
);

create table if not exists public.follows (
  follower_id uuid not null references public.profiles (id) on delete cascade,
  following_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, following_id)
);

create table if not exists public.follow_requests (
  requester_id uuid not null references public.profiles (id) on delete cascade,
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (requester_id, recipient_id)
);

create table if not exists public.close_friends (
  user_id uuid not null references public.profiles (id) on delete cascade,
  friend_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, friend_id)
);

create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  content text not null default '',
  visibility text not null default 'public',
  comments_disabled boolean not null default false,
  hide_comments boolean not null default false,
  hide_likes boolean not null default false,
  comment_privacy text not null default 'public',
  allowed_commenters uuid[] not null default '{}'::uuid[],
  created_at timestamptz not null default now()
);

create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  parent_id uuid,
  content text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.likes (
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists public.comment_likes (
  comment_id uuid not null references public.comments (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (comment_id, user_id)
);

create table if not exists public.comment_dislikes (
  comment_id uuid not null references public.comments (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (comment_id, user_id)
);

create table if not exists public.reposts (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.post_shares (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.post_feedback (
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles (id) on delete cascade,
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  content text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.message_reactions (
  message_id uuid not null references public.messages (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  emoji text not null,
  created_at timestamptz not null default now(),
  primary key (message_id, user_id)
);

create table if not exists public.message_conversation_requests (
  participant_one_id uuid not null references public.profiles (id) on delete cascade,
  participant_two_id uuid not null references public.profiles (id) on delete cascade,
  requester_id uuid not null references public.profiles (id) on delete cascade,
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  decided_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (participant_one_id, participant_two_id),
  constraint message_conversation_requests_order_check check (participant_one_id < participant_two_id),
  constraint message_conversation_requests_participants_check check (
    requester_id <> recipient_id
    and requester_id in (participant_one_id, participant_two_id)
    and recipient_id in (participant_one_id, participant_two_id)
  )
);

create table if not exists public.aani_message_conversation_members (
  user_a uuid not null references public.profiles (id) on delete cascade,
  user_b uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_a, user_b),
  constraint aani_message_conversation_members_order check (user_a < user_b)
);

-- بديل مبسّط لجدول Realtime وسياساته في Supabase: عمود extension وrealtime.topic().
create schema if not exists realtime;
create table if not exists realtime.messages (
  id bigserial primary key,
  topic text not null,
  extension text not null default 'broadcast',
  payload jsonb,
  event text,
  private boolean not null default true,
  inserted_at timestamptz not null default now()
);
create or replace function realtime.topic()
returns text
language sql
stable
as $$
  select nullif(current_setting('realtime.topic', true), '');
$$;
grant usage on schema realtime to authenticated;
grant select, insert on realtime.messages to authenticated;
grant usage, select on sequence realtime.messages_id_seq to authenticated;
grant execute on function realtime.topic() to authenticated;
-- بديل realtime.send في الإنتاج (توقيع Supabase نفسه): يُدرج الرسالة في realtime.messages.
create or replace function realtime.send(
  p_payload jsonb,
  p_event text,
  p_topic text,
  p_private boolean default true
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into realtime.messages (topic, extension, payload, event, private)
  values (p_topic, 'broadcast', p_payload, p_event, coalesce(p_private, true));
$$;
grant execute on function realtime.send(jsonb, text, text, boolean) to authenticated;
alter table realtime.messages enable row level security;
-- صلاحية أساسية مفتوحة (كما في القنوات العامة) كي يظهر أثر الحراس restrictive.
create policy realtime_messages_read_all on realtime.messages
  for select to authenticated using (true);
create policy realtime_messages_insert_all on realtime.messages
  for insert to authenticated with check (true);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  type text not null default 'system',
  content text,
  reference_id uuid,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.notification_outbox (
  id uuid primary key default gen_random_uuid(),
  recipient_user_id uuid,
  event_type text,
  aggregate_type text,
  aggregate_id uuid,
  reference_id uuid,
  dedupe_key text unique,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending',
  created_at timestamptz not null default now()
);

create table if not exists public.stories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  media_url text,
  media_type text default 'image',
  is_close_friends boolean not null default false,
  audience text default 'all',
  original_story_id uuid references public.stories (id) on delete set null,
  share_type text not null default 'original',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours')
);

create table if not exists public.story_likes (
  story_id uuid not null references public.stories (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (story_id, user_id)
);

create table if not exists public.story_views (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references public.stories (id) on delete cascade,
  viewer_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.story_mentions (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references public.stories (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete cascade,
  mentioned_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.profile_highlights (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  media_url text,
  media_type text not null default 'image',
  caption text,
  is_close_friends boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.profile_highlight_likes (
  highlight_id uuid not null references public.profile_highlights (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (highlight_id, user_id)
);

-- aani_is_mutual_follow (المعرّف في ترحيل قصص سابق).
create or replace function public.aani_is_mutual_follow(p_user_id uuid, p_friend_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.follows outgoing
    join public.follows incoming
      on incoming.follower_id = outgoing.following_id
     and incoming.following_id = outgoing.follower_id
    where outgoing.follower_id = p_user_id
      and outgoing.following_id = p_friend_id
  );
$$;
grant execute on function public.aani_is_mutual_follow(uuid, uuid) to authenticated;

-- منح وسياسات permissive أساسية تحاكي الإنتاج قبل الترحيل الجديد.
grant usage on schema public to anon, authenticated, service_role;
grant select on public.profiles, public.posts, public.comments, public.likes,
  public.comment_likes, public.comment_dislikes, public.follows, public.follow_requests,
  public.close_friends, public.messages, public.notifications,
  public.stories, public.story_likes, public.story_views, public.story_mentions,
  public.profile_highlights, public.profile_highlight_likes, public.reposts,
  public.post_shares, public.post_feedback, public.user_blocks,
  public.notification_outbox, public.message_reactions,
  public.message_conversation_requests, public.aani_message_conversation_members
  to authenticated;
grant insert, delete on public.follows, public.follow_requests, public.close_friends,
  public.messages, public.comments, public.likes, public.comment_likes,
  public.comment_dislikes, public.reposts, public.post_shares, public.post_feedback,
  public.notifications, public.stories, public.story_likes, public.story_views,
  public.story_mentions, public.profile_highlights, public.profile_highlight_likes,
  public.user_blocks, public.posts
  to authenticated;
grant update on public.notifications, public.messages, public.posts to authenticated;
-- كما في الإنتاج: التفاعلات أربع صلاحيات، والطلبات والعضوية قراءة فقط عبر REST.
grant select, insert, update, delete on public.message_reactions to authenticated;

alter table public.profiles enable row level security;
alter table public.user_blocks enable row level security;
alter table public.follows enable row level security;
alter table public.follow_requests enable row level security;
alter table public.close_friends enable row level security;
alter table public.posts enable row level security;
alter table public.comments enable row level security;
alter table public.likes enable row level security;
alter table public.comment_likes enable row level security;
alter table public.comment_dislikes enable row level security;
alter table public.reposts enable row level security;
alter table public.post_shares enable row level security;
alter table public.post_feedback enable row level security;
alter table public.messages enable row level security;
alter table public.message_reactions enable row level security;
alter table public.message_conversation_requests enable row level security;
alter table public.aani_message_conversation_members enable row level security;
alter table public.notifications enable row level security;
alter table public.stories enable row level security;
alter table public.story_likes enable row level security;
alter table public.story_views enable row level security;
alter table public.story_mentions enable row level security;
alter table public.profile_highlights enable row level security;
alter table public.profile_highlight_likes enable row level security;

create policy profiles_read on public.profiles for select to authenticated using (true);
create policy user_blocks_read_own on public.user_blocks for select to authenticated using (blocker_id = auth.uid());
create policy follows_read on public.follows for select to authenticated using (true);
create policy follows_insert_own on public.follows for insert to authenticated with check (follower_id = auth.uid());
create policy follows_delete_own on public.follows for delete to authenticated using (follower_id = auth.uid());
create policy follow_requests_read on public.follow_requests for select to authenticated using (requester_id = auth.uid() or recipient_id = auth.uid());
create policy follow_requests_insert_own on public.follow_requests for insert to authenticated with check (requester_id = auth.uid());
create policy follow_requests_delete_own on public.follow_requests for delete to authenticated using (requester_id = auth.uid() or recipient_id = auth.uid());
create policy close_friends_read on public.close_friends for select to authenticated using (true);
create policy close_friends_insert_own on public.close_friends for insert to authenticated with check (user_id = auth.uid());
create policy posts_read on public.posts for select to authenticated using (true);
create policy posts_insert_own on public.posts for insert to authenticated with check (user_id = auth.uid());
create policy comments_read on public.comments for select to authenticated using (true);
create policy comments_insert_own on public.comments for insert to authenticated with check (user_id = auth.uid());
create policy likes_read on public.likes for select to authenticated using (true);
create policy likes_insert_own on public.likes for insert to authenticated with check (user_id = auth.uid());
create policy comment_likes_read on public.comment_likes for select to authenticated using (true);
create policy comment_likes_insert_own on public.comment_likes for insert to authenticated with check (user_id = auth.uid());
create policy comment_dislikes_read on public.comment_dislikes for select to authenticated using (true);
create policy comment_dislikes_insert_own on public.comment_dislikes for insert to authenticated with check (user_id = auth.uid());
create policy reposts_read on public.reposts for select to authenticated using (true);
create policy reposts_insert_own on public.reposts for insert to authenticated with check (user_id = auth.uid());
create policy post_shares_read on public.post_shares for select to authenticated using (true);
create policy post_shares_insert_own on public.post_shares for insert to authenticated with check (user_id = auth.uid());
create policy post_feedback_read on public.post_feedback for select to authenticated using (true);
create policy post_feedback_insert_own on public.post_feedback for insert to authenticated with check (user_id = auth.uid());
create policy messages_read_own on public.messages for select to authenticated using (sender_id = auth.uid() or recipient_id = auth.uid());
create policy messages_insert_own on public.messages for insert to authenticated with check (sender_id = auth.uid());
create policy notifications_read_own on public.notifications for select to authenticated using (user_id = auth.uid());
create policy notifications_insert_own on public.notifications for insert to authenticated with check (actor_id = auth.uid());
create policy notifications_update_own on public.notifications for update to authenticated using (user_id = auth.uid());
create policy stories_read on public.stories for select to authenticated using (true);
create policy stories_insert_own on public.stories for insert to authenticated with check (user_id = auth.uid());
create policy story_likes_read on public.story_likes for select to authenticated using (true);
create policy story_likes_insert_own on public.story_likes for insert to authenticated with check (user_id = auth.uid());
create policy story_views_read on public.story_views for select to authenticated using (true);
create policy story_views_insert_own on public.story_views for insert to authenticated with check (viewer_id = auth.uid());
create policy story_mentions_read on public.story_mentions for select to authenticated using (true);
create policy story_mentions_insert_own on public.story_mentions for insert to authenticated with check (author_id = auth.uid());
create policy profile_highlights_read on public.profile_highlights for select to authenticated using (true);
create policy profile_highlights_insert_own on public.profile_highlights for insert to authenticated with check (user_id = auth.uid());
create policy profile_highlights_delete_own on public.profile_highlights for delete to authenticated using (user_id = auth.uid());create policy profile_highlight_likes_read on public.profile_highlight_likes for select to authenticated using (true);
create policy profile_highlight_likes_insert_own on public.profile_highlight_likes for insert to authenticated with check (user_id = auth.uid());
create policy profile_highlight_likes_delete_own on public.profile_highlight_likes for delete to authenticated using (user_id = auth.uid());

-- سياسات الإنتاج الأساسية لتفاعلات الرسائل: المشارك يقرأ، وصاحب التفاعل يكتب/يحذف.
create policy message_reactions_select_participant on public.message_reactions
  for select to authenticated using (
    exists (
      select 1 from public.messages as message
      where message.id = message_reactions.message_id
        and (message.sender_id = auth.uid() or message.recipient_id = auth.uid())
    )
  );
create policy message_reactions_insert_own on public.message_reactions
  for insert to authenticated with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.messages as message
      where message.id = message_reactions.message_id
        and (message.sender_id = auth.uid() or message.recipient_id = auth.uid())
    )
  );
create policy message_reactions_update_own on public.message_reactions
  for update to authenticated using (
    user_id = auth.uid()
    and exists (
      select 1 from public.messages as message
      where message.id = message_reactions.message_id
        and (message.sender_id = auth.uid() or message.recipient_id = auth.uid())
    )
  ) with check (user_id = auth.uid());
create policy message_reactions_delete_own on public.message_reactions
  for delete to authenticated using (
    user_id = auth.uid()
    and exists (
      select 1 from public.messages as message
      where message.id = message_reactions.message_id
        and (message.sender_id = auth.uid() or message.recipient_id = auth.uid())
    )
  );

create policy message_requests_select_participant on public.message_conversation_requests
  for select to authenticated using (
    participant_one_id = auth.uid() or participant_two_id = auth.uid()
  );
create policy message_conversation_members_select_own on public.aani_message_conversation_members
  for select to authenticated using (
    user_a = auth.uid() or user_b = auth.uid()
  );

-- إشعارات الإشعارات القديمة: لا مشغّل حذف طلبات في هذا الهارنس إلا ما يُنشئه الترحيل.
notify pgrst, 'reload schema';
