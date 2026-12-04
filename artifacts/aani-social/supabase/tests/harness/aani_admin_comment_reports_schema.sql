-- مخطط اختباري لبلاغات التعليقات (20271226000000): يعيد استخدام مخطط لوحة
-- الإدارة، ويضيف جدول التعليقات وبلاغاتها ودالة قراءة التعليقات كما في الإنتاج.

\set ON_ERROR_STOP on

\i artifacts/aani-social/supabase/tests/harness/aani_admin_console_schema.sql

create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  content text not null default '',
  created_at timestamptz not null default now()
);

-- بلاغات التعليقات: الشكل الإنتاجي (20261201000000).
create table if not exists public.comment_reports (
  id uuid primary key default gen_random_uuid(),
  comment_id uuid not null,
  post_id uuid not null references public.posts (id) on delete cascade,
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  reported_user_id uuid not null references public.profiles (id) on delete cascade,
  category text not null default 'other'
    check (category in ('spam', 'harassment', 'hate', 'fake_account', 'other')),
  details text not null default '',
  status text not null default 'pending'
    check (status in ('pending', 'reviewing', 'resolved', 'rejected')),
  created_at timestamptz not null default now(),
  constraint aani_comment_reports_not_self check (reporter_id <> reported_user_id),
  constraint aani_comment_reports_reporter_comment_unique unique (reporter_id, comment_id)
);

alter table public.comments enable row level security;
alter table public.comment_reports enable row level security;
revoke all on table public.comments, public.comment_reports from public, anon, authenticated;

-- قراءة التعليقات: منشور عام أو صاحبه (كما في سياسة التعليقات الإنتاجية).
create or replace function public.aani_can_view_post_comments(p_post_id uuid, p_viewer_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    exists (
      select 1 from public.posts p
      where p.id = p_post_id
        and (p.visibility = 'public' or p.user_id = p_viewer_id)
    ),
    false
  )
$$;

revoke all on function public.aani_can_view_post_comments(uuid, uuid) from public, anon;
grant execute on function public.aani_can_view_post_comments(uuid, uuid) to authenticated;
