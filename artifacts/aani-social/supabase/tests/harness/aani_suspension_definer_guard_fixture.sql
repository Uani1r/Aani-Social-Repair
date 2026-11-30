-- =====================================================================
-- Fixture: دوال قراءة SECURITY DEFINER لاختبار غلاف التعطيل
-- =====================================================================
-- تُطبَّق بعد 20271206000000 وقبل 20271207000000، فتُغلَّف الدوال القابلة
-- للاستدعاء من العميل بالتحقق الخادمي. لا تُستخدم في الإنتاج: جداول وأسماء
-- اختبارية فقط.
-- =====================================================================

begin;

-- جدول مجتمع اختباري (بديل posts) بقراءة محجوبة عن العميل.
drop table if exists public.aani_guard_test_posts cascade;
create table public.aani_guard_test_posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  body text not null
);

alter table public.aani_guard_test_posts enable row level security;
revoke all on table public.aani_guard_test_posts from public, anon, authenticated;

insert into public.aani_guard_test_posts (user_id, body)
values
  ('a0000000-0000-0000-0000-000000000004', 'منشور اختباري أول'),
  ('a0000000-0000-0000-0000-000000000002', 'منشور اختباري ثانٍ');

-- 1) قراءة تغذية عبر SECURITY DEFINER (تتجاوز RLS) — تُغلَّف.
create or replace function public.aani_guard_test_feed()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(to_jsonb(post) order by post.body), '[]'::jsonb)
  from public.aani_guard_test_posts as post;
$$;
revoke all on function public.aani_guard_test_feed() from public, anon;
grant execute on function public.aani_guard_test_feed() to authenticated;

-- 2) قراءة رسائل عبر SECURITY DEFINER (تتجاوز RLS) — تُغلَّف.
create or replace function public.aani_guard_test_messages()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(to_jsonb(message) order by message.created_at), '[]'::jsonb)
  from public.messages as message;
$$;
revoke all on function public.aani_guard_test_messages() from public, anon;
grant execute on function public.aani_guard_test_messages() to authenticated;

-- 3) قراءة SETOF (تُغلَّف بـRETURN QUERY).
create or replace function public.aani_guard_test_rows()
returns setof public.aani_guard_test_posts
language sql
stable
security definer
set search_path = ''
as $$
  select * from public.aani_guard_test_posts order by body;
$$;
revoke all on function public.aani_guard_test_rows() from public, anon;
grant execute on function public.aani_guard_test_rows() to authenticated;

-- 4) كتابة اجتماعية عبر SECURITY DEFINER — تُغلَّف أيضاً.
create or replace function public.aani_guard_test_touch(p_body text)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  insert into public.aani_guard_test_posts (user_id, body)
  values ((select auth.uid()), p_body);
$$;
revoke all on function public.aani_guard_test_touch(text) from public, anon;
grant execute on function public.aani_guard_test_touch(text) to authenticated;

-- 5) TABLE بدون قيم افتراضية — تُغلَّف (RETURN QUERY).
create or replace function public.aani_guard_test_table(p_limit integer)
returns table (id uuid, body text)
language sql
stable
security definer
set search_path = ''
as $$
  select post.id, post.body
  from public.aani_guard_test_posts as post
  order by post.body
  limit greatest(1, least(coalesce(p_limit, 10), 50));
$$;
revoke all on function public.aani_guard_test_table(integer) from public, anon;
grant execute on function public.aani_guard_test_table(integer) to authenticated;

-- 6) TABLE بقيمة افتراضية — لا تُغلَّف بأمان، فتُسجَّل صراحةً.
create or replace function public.aani_guard_test_table_default(p_limit integer default 10)
returns table (id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select post.id from public.aani_guard_test_posts as post limit greatest(1, least(p_limit, 50));
$$;
revoke all on function public.aani_guard_test_table_default(integer) from public, anon;
grant execute on function public.aani_guard_test_table_default(integer) to authenticated;

-- 7) دالة يستخدمها حارس RLS: لا تُغلَّف (وإلا صار فحص السياسة يرفع استثناءً).
create or replace function public.aani_guard_test_policy_helper(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null and p_user_id is not null;
$$;
revoke all on function public.aani_guard_test_policy_helper(uuid) from public, anon;
grant execute on function public.aani_guard_test_policy_helper(uuid) to authenticated;

drop policy if exists aani_guard_test_policy on public.aani_guard_test_posts;
create policy aani_guard_test_policy on public.aani_guard_test_posts
  as restrictive for select to authenticated
  using (public.aani_guard_test_policy_helper(user_id));

-- 8) دالة IMMUTABLE: لا تُغلَّف (لا يمكن لدالة immutable نداء دالة stable).
create or replace function public.aani_guard_test_immutable(p_value integer)
returns integer
language sql
immutable
security definer
set search_path = ''
as $$
  select coalesce(p_value, 0) + 1;
$$;
revoke all on function public.aani_guard_test_immutable(integer) from public, anon;
grant execute on function public.aani_guard_test_immutable(integer) to authenticated;

-- 9) VARIADIC: لا تُغلَّف (لا يمكن لِغلاف أن يمرّر variadic بلا تغيير التوقيع).
create or replace function public.aani_guard_test_variadic(variadic p_values integer[])
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(value), 0)::integer from unnest(p_values) as value;
$$;
revoke all on function public.aani_guard_test_variadic(integer[]) from public, anon;
grant execute on function public.aani_guard_test_variadic(integer[]) to authenticated;

-- 10) record بلا تعريف أعمدة: لا تُغلَّف (يحتاج المستدعي قائمة أعمدة).
create or replace function public.aani_guard_test_record()
returns record
language sql
stable
security definer
set search_path = ''
as $$
  select post.id, post.body
  from public.aani_guard_test_posts as post
  order by post.body
  limit 1;
$$;
revoke all on function public.aani_guard_test_record() from public, anon;
grant execute on function public.aani_guard_test_record() to authenticated;

-- 11) إجراء مخزّن: لا يُغلَّف (الغلاف دالة، والإجراء لا يُستدعى بـSELECT).
create or replace procedure public.aani_guard_test_procedure(p_body text)
language sql
security definer
set search_path = ''
as $$
  insert into public.aani_guard_test_posts (user_id, body)
  values ((select auth.uid()), p_body);
$$;
revoke all on procedure public.aani_guard_test_procedure(text) from public, anon;
grant execute on procedure public.aani_guard_test_procedure(text) to authenticated;

commit;
