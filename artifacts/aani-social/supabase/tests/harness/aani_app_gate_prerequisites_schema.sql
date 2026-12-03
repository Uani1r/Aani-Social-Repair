-- مخطط اختباري مصغّر لمتطلبات بوابة التطبيق (20271216000000).
-- أدوار Supabase + auth.uid() + auth.users + profiles فقط: لا Supabase ولا شبكة
-- ولا بيانات إنتاج. يُطبَّق بعده ترحيل المتطلبات نفسه ثم الاختبار.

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

grant usage on schema public to anon, authenticated, service_role;
grant select, insert, update, delete on public.profiles to service_role;
