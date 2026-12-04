-- مخطط اختباري مصغّر لإخفاء محتوى الحساب المعطّل (20271220000000).
-- يُبنى قبل الترحيلين: 20271219000000 (مساعد التعطيل) و20271220000000
-- (حارسا قراءة public.posts وpublic.stories). لا Supabase ولا شبكة.
--
-- الغرض: جداول بسيطة RLS مفعّلة فيها، وسياسة قراءة **permissive** تسمح
-- لكل مستخدم مصادق بقراءة كل الصفوف — فيثبت الاختبار أن الحارس التقييدي
-- وحده هو ما يُسقط صفوف الحساب المعطّل، لا السياسة المتساهلة.

create role anon;
create role authenticated;
create role service_role;

create schema if not exists auth;

create table auth.users (
  id uuid primary key
);

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('aani.test_uid', true), '')::uuid
$$;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text
);

-- الجدول القائم: الحالة والبداية والنهاية (نهاية NULL = تعطيل دائم).
create table public.aani_admin_suspensions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  state text not null default 'active' check (state in ('active', 'reinstated', 'revoked')),
  start_at timestamptz not null default now(),
  end_at timestamptz,
  reason text not null default 'test',
  created_at timestamptz not null default now()
);

create index aani_admin_suspensions_user_idx
  on public.aani_admin_suspensions (user_id, state, start_at desc);

-- رسائل: يحتاجها ترحيل الحارس 20271219000000 (مشغّلان BEFORE INSERT/UPDATE).
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users (id) on delete cascade,
  recipient_id uuid references auth.users (id) on delete cascade,
  content text not null default '',
  created_at timestamptz not null default now()
);

-- منشورات وريلز وقصص: يقرأها العميل مباشرة عبر RLS.
create table public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  content text not null default '',
  type text not null default 'photo' check (type in ('photo', 'video', 'text', 'reel')),
  destination text default 'feed' check (destination in ('feed', 'reels', 'story')),
  created_at timestamptz not null default now()
);

create table public.stories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  media_url text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours'
);

alter table public.profiles enable row level security;
alter table public.aani_admin_suspensions enable row level security;
alter table public.messages enable row level security;
alter table public.posts enable row level security;
alter table public.stories enable row level security;

revoke all on table public.profiles from public, anon, authenticated;
revoke all on table public.aani_admin_suspensions from public, anon, authenticated;
revoke all on table public.messages from public, anon, authenticated;
revoke all on table public.posts from public, anon, authenticated;
revoke all on table public.stories from public, anon, authenticated;

create policy aani_test_profiles_select on public.profiles
  for select to authenticated using (true);

-- سياسة القراءة المتساهلة التي تُحاكي سياسات الإنتاج: تسمح بكل الصفوف،
-- فيكون الفرق الوحيد في القاعدة التجريبية هو الحارس التقييدي المضاف.
create policy aani_test_posts_select on public.posts
  for select to authenticated using (true);

create policy aani_test_stories_select on public.stories
  for select to authenticated using (true);

grant usage on schema public to anon, authenticated, service_role;
grant select on table public.profiles to authenticated;
grant select on table public.posts to authenticated;
grant select on table public.stories to authenticated;
grant select on table public.messages to authenticated;
