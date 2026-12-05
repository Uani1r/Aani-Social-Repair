-- مخطط اختباري مصغّر لمشتريات Qi (20280103000000).
-- أدوار Supabase + auth.uid() + الجداول القائمة التي يقرأها الترحيل فقط:
-- profiles وuser_wallets، مع gift_transactions وsandbox.top_ups لإثبات عدم
-- المساس بهما. لا Supabase ولا شبكة ولا بيانات إنتاج.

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
  id uuid primary key,
  is_verified boolean not null default false
);

-- المحفظة الحقيقية القائمة (20261124181406): يُقرأ الرصيد ويُضاف فقط عند
-- تأكيد دفع خادمي. لا يغيّر الترحيل تعريفها.
create table public.user_wallets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique,
  balance integer not null default 0 check (balance >= 0),
  updated_at timestamptz not null default now()
);

-- كما في الإنتاج (20261124181406): المستخدم يقرأ رصيده وحده.
alter table public.user_wallets enable row level security;
create policy aani_user_wallets_select_own on public.user_wallets
  for select to authenticated using (auth.uid() = user_id);
grant select on public.user_wallets to authenticated;

-- جداول قائمة يجب ألّا يمسّها الترحيل (لقطة قبل/بعد في الاختبار).
create table public.gifts (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  price integer not null default 0
);

create table public.gift_transactions (
  id uuid primary key default gen_random_uuid(),
  gift_id uuid not null,
  sender_id uuid not null,
  recipient_id uuid not null
);

create schema if not exists sandbox;

create table sandbox.top_ups (
  id uuid primary key default gen_random_uuid(),
  user_id uuid,
  amount integer not null default 0,
  status text not null default 'pending'
);

grant usage on schema public to anon, authenticated, service_role;
grant usage on schema auth to anon, authenticated, service_role;
grant select, insert, update, delete on public.profiles to service_role;
grant select, insert, update, delete on public.user_wallets to service_role;
