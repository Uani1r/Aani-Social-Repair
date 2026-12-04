-- مخطط اختباري لبلاغات الرسائل (20271227000000): يعيد استخدام مخطط لوحة
-- الإدارة (الحسابات والأدوار والبلاغات)، ويضيف جدول الرسائل وبلاغاتها كما في
-- الإنتاج (20261025000000 و20261205000000).

\set ON_ERROR_STOP on

\i artifacts/aani-social/supabase/tests/harness/aani_admin_console_schema.sql

-- الرسائل: الشكل الإنتاجي (زوج sender/recipient، لا conversation_id).
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles (id) on delete cascade,
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  content text not null check (char_length(btrim(content)) between 1 and 4000),
  created_at timestamptz not null default now(),
  delivered_at timestamptz,
  read_at timestamptz,
  constraint messages_not_self_check check (sender_id <> recipient_id)
);

-- بلاغات الرسائل: الشكل الإنتاجي (20261205000000) + أعمدة الحذف المؤجل.
create table if not exists public.message_reports (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null,
  message_content text not null default '',
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  reported_user_id uuid not null references public.profiles (id) on delete cascade,
  category text not null default 'other'
    check (category in ('spam', 'harassment', 'hate', 'fake_account', 'other')),
  details text not null default '' check (char_length(details) <= 1000),
  status text not null default 'pending'
    check (status in ('pending', 'reviewing', 'resolved', 'rejected')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  content_purged_at timestamptz,
  constraint aani_message_reports_not_self check (reporter_id <> reported_user_id),
  constraint aani_message_reports_reporter_message_unique unique (reporter_id, message_id)
);

alter table public.messages enable row level security;
alter table public.message_reports enable row level security;
revoke all on table public.messages, public.message_reports from public, anon, authenticated;

-- لا قراءة عامة للرسائل ولا لبلاغاتها: الوصول عبر RPC محمي فقط.
drop policy if exists messages_harness_read on public.messages;
