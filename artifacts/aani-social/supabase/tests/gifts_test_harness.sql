-- =====================================================================
-- بيئة اختبار دنيا (Postgres عادي) لتشغيل اختبارات الهدايا.
-- ليست ترحيلاً — مجرد تجهيز لقاعدة اختبارية محلية.
-- تُنشئ الأدوار و auth.users و auth.uid() والجداول الدنيا التي تشير إليها
-- دوال/سياسات الهدايا (profiles/follows/user_blocks/notifications) ودالة
-- aani_is_user_blocked، ثم تُطبَّق ترحيلات الهدايا بعدها.
-- =====================================================================
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  -- service_role مطلوب لصلاحيات دوال Qi التي يستبدلها ترحيل مصادر الأرصدة
  -- (التأكيد والاسترداد خادميان فقط)، ولا تُستدعى هنا.
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin;
  end if;
end $$;

create schema if not exists auth;

create table if not exists auth.users (
  id uuid primary key,
  instance_id uuid,
  aud text,
  role text,
  email text,
  encrypted_password text,
  email_confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'sub', '')::uuid
$$;

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text,
  is_private boolean not null default false
);

create table if not exists public.follows (
  follower_id uuid not null references public.profiles (id) on delete cascade,
  following_id uuid not null references public.profiles (id) on delete cascade,
  primary key (follower_id, following_id)
);

create table if not exists public.user_blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_user_id uuid not null references public.profiles (id) on delete cascade,
  primary key (blocker_id, blocked_user_id)
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid,
  actor_id uuid,
  type text,
  content text,
  reference_id uuid,
  created_at timestamptz not null default now()
);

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
-- صلاحيات الإنتاج على profiles: RLS (قراءة كل الصفوف للمصادقين، تعديل صاحبها فقط)
-- + منح أعمدة (أقل صلاحية) — لتعكس Supabase production، ولا تتجاوز RLS.
alter table public.profiles enable row level security;
drop policy if exists "Signed-in users can read profiles" on public.profiles;
create policy "Signed-in users can read profiles"
  on public.profiles for select to authenticated
  using (true);
drop policy if exists "Users can create their own profile" on public.profiles;
create policy "Users can create their own profile"
  on public.profiles for insert to authenticated
  with check (id = (select auth.uid()));
drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile"
  on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));
grant select (id, username, is_private) on table public.profiles to authenticated;
grant insert on public.profiles to authenticated;

-- مستخدمو اختبار خصوصية سجل هدايا «وسم الشعبية» (aani_popularity_gift_history_privacy.test.sql).
insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-000000000004', 'normal@example.com'),
  ('a0000000-0000-0000-0000-000000000005', 'recipient@example.com'),
  ('a0000000-0000-0000-0000-000000000002', 'admin@example.com')
on conflict (id) do nothing;

insert into public.profiles (id, username, is_private) values
  ('a0000000-0000-0000-0000-000000000004', 'normal_user', false),
  ('a0000000-0000-0000-0000-000000000005', 'recipient_user', false),
  ('a0000000-0000-0000-0000-000000000002', 'admin_one', false)
on conflict (id) do nothing;
