-- مخطط اختباري معزول لترحيلات 20280201000000/0001/0002.
--
-- يُبنى على مخطط لوحة الإدارة المختبرية (aani_admin_console_schema.sql) ثم
-- تُضاف فقط الجداول/الأعمدة التي تحتاجها الترحيلات الثلاثة في الإنتاج:
--   * profiles.is_verified / display_name / is_private (اقتراحات المستخدمين)
--   * follows / follow_requests / user_blocks (aani_get_user_suggestions)
--   * message_reports (قائمة مراجعة الرسائل في اللوحة)
-- لا Supabase ولا شبكة ولا بيانات إنتاج.

\set ON_ERROR_STOP on

\ir aani_admin_console_schema.sql

alter table public.profiles
  add column if not exists is_verified boolean default false;
alter table public.profiles
  add column if not exists display_name text;
alter table public.profiles
  add column if not exists is_private boolean not null default false;

create table if not exists public.follows (
  follower_id uuid not null references auth.users (id) on delete cascade,
  following_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, following_id)
);

create table if not exists public.follow_requests (
  requester_id uuid not null references auth.users (id) on delete cascade,
  recipient_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (requester_id, recipient_id)
);

create table if not exists public.user_blocks (
  id uuid primary key default gen_random_uuid(),
  blocker_id uuid not null references auth.users (id) on delete cascade,
  blocked_id uuid references auth.users (id) on delete cascade,
  blocked_user_id uuid references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.message_reports (
  id uuid primary key default gen_random_uuid(),
  message_id uuid,
  reporter_id uuid not null references auth.users (id) on delete cascade,
  reported_user_id uuid not null references auth.users (id) on delete cascade,
  category text not null default 'other',
  details text not null default '',
  status text not null default 'pending',
  created_at timestamptz not null default now()
);

-- الحد الأدنى من جدولي التعليقات وبلاغاتها لترحيل 20271226000000
-- (aani_admin_list_reports يقرأ target_comment_id وtarget_post_id منه).
create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  parent_id uuid references public.comments (id) on delete set null,
  content text not null default '',
  image_url text,
  created_at timestamptz not null default now()
);

create table if not exists public.comment_reports (
  id uuid primary key default gen_random_uuid(),
  comment_id uuid not null references public.comments (id) on delete cascade,
  post_id uuid not null references public.posts (id) on delete cascade,
  reporter_id uuid not null references auth.users (id) on delete cascade,
  reported_user_id uuid not null references auth.users (id) on delete cascade,
  category text not null default 'other',
  details text not null default '',
  status text not null default 'pending',
  created_at timestamptz not null default now()
);

-- بوابة قراءة تعليقات مبسّطة للاختبار فقط (لا تخصّ منطق الترحيلات المختبَرة).
create or replace function public.aani_can_view_post_comments(p_post_id uuid, p_user_id uuid)
returns boolean
language sql
stable
as $$
  select true;
$$;
revoke all on function public.aani_can_view_post_comments(uuid, uuid) from public;
grant execute on function public.aani_can_view_post_comments(uuid, uuid) to authenticated;

