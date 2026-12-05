-- مخطط اختباري مصغّر لبلاغات المشاكل (20280105000000).
-- أدوار Supabase + auth.uid + profiles + بديل مطابق لدوال الصلاحية القائمة
-- (aani_admin_has_permission و_aani_admin_require). لا Supabase ولا شبكة.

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
  full_name text,
  username text,
  avatar_url text
);

-- جدول بلاغات المنشورات الحالي (لقطة مستقلة): يجب ألّا يمسّه شيء هنا.
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid,
  reason text
);

-- بديل مطابق للتحقق الخادمي القائم: صلاحية واحدة للجلسة من إعداد الاختبار.
create or replace function public.aani_admin_has_permission(p_permission text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(current_setting('aani.test_permission', true), '') = p_permission
$$;

create or replace function public._aani_admin_require(p_permission text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.aani_admin_has_permission(p_permission) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
end;
$$;

grant usage on schema public to anon, authenticated, service_role;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
grant select, insert, update, delete on public.profiles to service_role;
grant select, insert, update, delete on public.reports to service_role;
