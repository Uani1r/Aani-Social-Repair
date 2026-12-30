-- بيئة اختبار «إخفاء قوائم المتابعين» (20280208000000).
--
-- تُبنى هنا الجداول المصغّرة التي تلمسها الترحيلات والاختبار: auth.users وauth.uid()،
-- profiles بالأعمدة المستخدمة فعلياً، follows (follower_id/following_id/created_at)،
-- الأدوار anon وauthenticated، وجداول RBAC (تُنشئها ترحيلات الإدارة الفعلية).
-- لا مشروع Supabase حقيقي ولا بيانات حقيقية.
--
-- ترتيب التطبيق في CI: هذا الملف، ثم 20271201000000 (RBAC)، ثم 20271201000001
-- (actions/audit)، ثم 20280102000000 (إدارة الصلاحيات)، ثم 20280120000000
-- (تفويض منح الهدايا)، ثم 20280208000000_aani_hide_follow_lists_apply.sql، ثم
-- إعادة تطبيقه (idempotency)، ثم aani_hide_follow_lists.test.sql.
-- ملف التنفيذ الفعلي هو 20280208000000_aani_hide_follow_lists_apply.sql، أما
-- الملف التاريخي 20261230082052_aani_hide_follow_lists.sql فهو ملف توافق لا
-- يحتوي على SQL تنفيذي.
--
-- يوفّر أيضاً «سياسة خصوصية/حظر» قائمة على follows (aani_follows_privacy_guard)
-- مع دالة بديلة aani_follows_privacy_visible، ليثبت الاختبار أن سياسة الإخفاء
-- الجديدة تُضاف فوقها ولا تحذفها ولا تستبدلها.

\set ON_ERROR_STOP on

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
  email text,
  phone text,
  last_sign_in_at timestamptz,
  created_at timestamptz not null default now()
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

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text,
  full_name text,
  display_name text,
  avatar_url text,
  is_private boolean not null default false,
  is_verified boolean not null default false,
  is_deactivated boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
revoke all on table public.profiles from public, anon;
grant select on table public.profiles to authenticated;
drop policy if exists profiles_select_authenticated on public.profiles;
create policy profiles_select_authenticated on public.profiles
  for select to authenticated using (true);

create table if not exists public.follows (
  follower_id uuid not null references auth.users (id) on delete cascade,
  following_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, following_id)
);

-- follows كما في التطبيق: RLS مفعّلة، وسياسة قراءة عامة قائمة، وسياسة خصوصية/
-- حظر قائمة (restrictive) لا يجوز أن يحذفها أو يستبدلها ترحيل الإخفاء.
alter table public.follows enable row level security;
revoke all on table public.follows from public, anon;
grant select on table public.follows to authenticated;

drop policy if exists follows_select_authenticated on public.follows;
create policy follows_select_authenticated on public.follows
  for select to authenticated using (true);

-- بديلة مبسّطة لخصوصية الحساب/الحظر: علاقة محظورة (aani_blocked_pair) لا تُقرأ.
create table if not exists public.aani_blocked_pairs (
  follower_id uuid not null,
  following_id uuid not null,
  primary key (follower_id, following_id)
);
revoke all on table public.aani_blocked_pairs from public, anon, authenticated;

create or replace function public.aani_follows_privacy_visible(p_follower uuid, p_following uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (
    select 1
    from public.aani_blocked_pairs b
    where b.follower_id = p_follower and b.following_id = p_following
  );
$$;
revoke all on function public.aani_follows_privacy_visible(uuid, uuid) from public, anon;
grant execute on function public.aani_follows_privacy_visible(uuid, uuid) to authenticated;

drop policy if exists aani_follows_privacy_guard on public.follows;
create policy aani_follows_privacy_guard on public.follows
  as restrictive for select to authenticated
  using (public.aani_follows_privacy_visible(follower_id, following_id));

create table if not exists public.follow_requests (
  requester_id uuid not null references auth.users (id) on delete cascade,
  recipient_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (requester_id, recipient_id)
);

grant usage on schema public to anon, authenticated, service_role;
