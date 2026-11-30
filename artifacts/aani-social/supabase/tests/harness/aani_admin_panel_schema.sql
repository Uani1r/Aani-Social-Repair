-- بيئة اختبار لوحة الإدارة: auth مبسّط + profiles + الأدوار + الحسابات الثلاثة.
-- تُبنى فقط الأجزاء التي يلمسها الترحيل والاختبار (لا مشروع Supabase حقيقي).
-- تُطبَّق قبل الترحيل، ثم يُطبَّق الترحيل، ثم يُشغَّل الاختبار.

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

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text,
  -- أعمدة يستخدمها إخفاء الهوية في الحذف الإداري (20271201000005).
  -- display_name في الإنتاج NOT NULL افتراضه 'New member' (schema.sql)،
  -- فيُحاكى هنا بالقيد نفسه حتى يكشف الاختبار أي إخفاء هوية يكتب NULL.
  full_name text,
  display_name text not null default 'New member',
  avatar_url text,
  cover_url text,
  bio text,
  city text,
  location text,
  fcm_token text,
  is_private boolean not null default false,
  is_nearby_visible boolean not null default true,
  is_deactivated boolean not null default false,
  -- عمودا الزمن في المخطط الحقيقي: يقرأهما aani_admin_list_users (created_at)
  -- ويختمهما الحذف الإداري (updated_at).
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- صلاحيات إنتاجية واسعة قبل الترحيل: يثبت الاختبار أن الترحيل يسحب UPDATE
-- على مستوى الجدول من anon وauthenticated، ثم يمنح أعمدة محددة لـauthenticated.
grant select, insert, update, delete on public.profiles to anon, authenticated;

-- الإنتاج يمنح UPDATE على **أعمدة منفردة** أيضاً، لا على الجدول وحده. تُحاكى هنا
-- حتى يثبت الاختبار أن الترحيل يسحب منح الأعمدة المنفردة فعلاً.
do $$
declare
  v_all_columns text;
begin
  select string_agg(format('%I', a.attname), ', ')
    into v_all_columns
  from pg_attribute a
  where a.attrelid = 'public.profiles'::regclass
    and a.attnum > 0
    and not a.attisdropped;

  if v_all_columns is not null then
    execute format(
      'grant update (%s) on public.profiles to anon, authenticated',
      v_all_columns);
  end if;
end
$$;

drop policy if exists profiles_panel_read on public.profiles;
create policy profiles_panel_read on public.profiles
  for select to authenticated using (true);

drop policy if exists profiles_panel_insert on public.profiles;
create policy profiles_panel_insert on public.profiles
  for insert to authenticated with check (id = (select auth.uid()));

drop policy if exists profiles_panel_update on public.profiles;
create policy profiles_panel_update on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

alter table public.profiles enable row level security;

-- الحسابات المعتمدة (مالي/إداري مجتمعي/رسمي) + مستخدم عادي + حساب هدف للاختبارات.
-- النطاقات تُفرض من الترحيل عبر البريد: المالي والرسمي والإداري، وأي بريد آخر
-- يبقى none (الحساب العادي والحساب الخامس هدف فقط).
insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-000000000001', 'anilaw2000@gmail.com'),
  ('a0000000-0000-0000-0000-000000000002', 'ani.mohammed2000@gmail.com'),
  ('a0000000-0000-0000-0000-000000000003', 'ilawyerm.a.a@gmail.com'),
  ('a0000000-0000-0000-0000-000000000004', 'normal@example.com'),
  ('a0000000-0000-0000-0000-000000000005', 'second.admin@example.com')
on conflict (id) do nothing;

insert into public.profiles (id, username) values
  ('a0000000-0000-0000-0000-000000000001', 'founder_fin'),
  ('a0000000-0000-0000-0000-000000000002', 'admin_one'),
  ('a0000000-0000-0000-0000-000000000003', 'official_account'),
  ('a0000000-0000-0000-0000-000000000004', 'normal_user'),
  ('a0000000-0000-0000-0000-000000000005', 'target_user')
on conflict (id) do nothing;

-- جدول رسائل مبسّط لاختبار جلب الرسائل داخل منحة المراجعة.
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null,
  recipient_id uuid not null,
  content text not null,
  created_at timestamptz not null default now()
);
insert into public.messages (id, sender_id, recipient_id, content, created_at) values
  ('b0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000004', 'a0000000-0000-0000-0000-000000000005', 'رسالة تجريبية 1', now() - interval '2 hours'),
  ('b0000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000005', 'a0000000-0000-0000-0000-000000000004', 'رسالة تجريبية 2', now() - interval '1 hours')
on conflict (id) do nothing;

-- جداول الاختبار الحساسة (لإثبات منع الحساب المعطّل خادمياً على INSERT وUPDATE).
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  content text not null default '',
  display_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid,
  user_id uuid not null,
  content text not null,
  created_at timestamptz not null default now()
);

-- UPDATE وDELETE ممنوحتان لهذه الجداول: المنع يأتي من الحارس (trigger) لا من غياب الصلاحية.
grant select, insert, update, delete on public.posts to authenticated;
grant select, insert, update, delete on public.messages to authenticated;
grant select, insert, update, delete on public.comments to authenticated;

-- جداول النشاط الاجتماعي المحمي: شكل مبسّط موحّد يكفي لاختبار الحارس
-- (user_id يمثّل صاحب النشاط؛ الأعمدة الإنتاجية أوسع ولا يحتاجها الحارس).
do $$
declare guard_table text;
begin
  foreach guard_table in array array[
    'stories', 'story_views', 'story_likes', 'story_mentions',
    'likes', 'comment_likes', 'comment_dislikes',
    'reposts', 'post_shares', 'follows', 'follow_requests',
    'bookmarks', 'profile_highlights', 'profile_highlight_likes'
  ] loop
    execute format(
      'create table if not exists public.%I ('
      || ' id uuid primary key default gen_random_uuid(),'
      || ' user_id uuid not null,'
      || ' created_at timestamptz not null default now())',
      guard_table
    );
    -- كل الأحداث ممنوحة: المنع من الحارس لا من غياب الصلاحية.
    execute format('grant select, insert, update, delete on public.%I to authenticated', guard_table);
    -- مسار الخادم/المهام: يمرّ لأن auth.uid() فارغ.
    execute format('grant select, insert, update, delete on public.%I to service_role', guard_table);
  end loop;
end
$$;

-- مجموعات المبرزات: لها display_order لأن RPC إعادة الترتيب يعدّله.
create table if not exists public.profile_highlight_collections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  display_order integer not null default 0,
  created_at timestamptz not null default now()
);
grant select, insert, update, delete on public.profile_highlight_collections to authenticated;
grant select, insert, update, delete on public.profile_highlight_collections to service_role;


-- =====================================================================
-- مشغّلات profiles الفعلية (محاكاة 20270314000000 بأمانة)
-- =====================================================================
-- تُطبَّق مع الـharness قبل الترحيل 20271201000005، فيمرّ اختبار الحذف على
-- مسار الإنتاج نفسه: حارس الاسم، مزامنة سجل الأسماء، وحارس الموافقة.

alter table public.profiles
  add column if not exists onboarding_completed_at timestamptz,
  add column if not exists terms_accepted_at timestamptz,
  add column if not exists terms_version text;

create table if not exists public.username_registry (
  username text primary key,
  state text not null default 'available',
  user_id uuid references auth.users (id) on delete cascade,
  reason text,
  actor_id uuid,
  actor_kind text not null default 'system',
  reserved_until timestamptz,
  updated_at timestamptz not null default now()
);

-- كما في الإنتاج: مطالبة واحدة لكل مستخدم.
create unique index if not exists username_registry_one_claim_per_user_idx
  on public.username_registry (user_id) where state = 'claimed';

create table if not exists public.username_registry_audit (
  id bigint generated always as identity primary key,
  username text not null,
  previous_state text,
  new_state text not null,
  previous_user_id uuid,
  new_user_id uuid,
  reason text,
  actor_id uuid,
  actor_kind text not null default 'system',
  created_at timestamptz not null default now()
);

create or replace function public.aani_normalize_username(p_username text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := lower(btrim(coalesce(p_username, '')));
begin
  if v ~ '^[a-z0-9_.]{1,32}$' then
    return v;
  end if;
  return null;
end;
$$;

create or replace function public.aani_profiles_username_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  candidate text := public.aani_normalize_username(new.username);
  registry public.username_registry%rowtype;
begin
  if new.username is null then
    return new;
  end if;
  if candidate is null then
    raise exception 'invalid_username' using errcode = '22023';
  end if;
  new.username := candidate;
  if tg_op = 'UPDATE' and old.username is not distinct from new.username then
    return new;
  end if;
  select * into registry from public.username_registry where username = candidate;
  if found then
    if registry.state = 'blocked' then
      raise exception 'username blocked' using errcode = '42501';
    end if;
    if registry.state = 'reserved'
       and (registry.reserved_until is null or registry.reserved_until > now()) then
      raise exception 'username reserved' using errcode = '42501';
    end if;
    if registry.state = 'claimed'
       and registry.user_id is not null
       and registry.user_id <> new.id then
      raise exception 'username already claimed' using errcode = '23505';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.aani_profiles_username_sync()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  previous_name text;
begin
  if tg_op = 'UPDATE' then
    previous_name := public.aani_normalize_username(old.username);
  end if;

  if previous_name is not null and previous_name <> new.username then
    update public.username_registry
       set state = 'available', user_id = null, reserved_until = null, updated_at = now()
     where username = previous_name and state = 'claimed' and user_id = new.id;
    if found then
      insert into public.username_registry_audit
        (username, previous_state, new_state, previous_user_id, actor_id, actor_kind, reason)
      values
        (previous_name, 'claimed', 'available', new.id, new.id, 'system', 'username released by rename');
    end if;
  end if;

  insert into public.username_registry (username, state, user_id, actor_id, actor_kind, reason)
  values (new.username, 'claimed', new.id, new.id, 'system', 'username claimed')
  on conflict (username) do update
    set state = 'claimed', user_id = excluded.user_id, reserved_until = null, updated_at = now();

  insert into public.username_registry_audit
    (username, previous_state, new_state, new_user_id, actor_id, actor_kind, reason)
  select new.username, null, 'claimed', new.id, new.id, 'system', 'username claimed'
  where not exists (
    select 1 from public.username_registry_audit as audit
    where audit.username = new.username
      and audit.new_state = 'claimed'
      and audit.new_user_id = new.id
  );

  return null;
end;
$$;

-- حارس الموافقة: نفس تعريف الإنتاج بعد إصلاح سياق الأمان (invoker): current_user
-- هو المستدعي الحقيقي، فيمنع العميل ويسمح للدالة definer وحدها.
create or replace function public.aani_profiles_onboarding_guard()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') then
    if new.onboarding_completed_at is distinct from old.onboarding_completed_at then
      raise exception 'onboarding_completed_at changes only through aani_complete_onboarding'
        using errcode = '42501';
    end if;
    if new.terms_accepted_at is distinct from old.terms_accepted_at
       or new.terms_version is distinct from old.terms_version then
      raise exception 'the consent record changes only through aani_complete_onboarding'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists aani_profiles_username_guard_trg on public.profiles;
create trigger aani_profiles_username_guard_trg
  before insert or update of username on public.profiles
  for each row execute function public.aani_profiles_username_guard();

drop trigger if exists aani_profiles_username_sync_trg on public.profiles;
create trigger aani_profiles_username_sync_trg
  after insert or update of username on public.profiles
  for each row execute function public.aani_profiles_username_sync();

drop trigger if exists aani_profiles_onboarding_guard_trg on public.profiles;
create trigger aani_profiles_onboarding_guard_trg
  before update on public.profiles
  for each row execute function public.aani_profiles_onboarding_guard();
