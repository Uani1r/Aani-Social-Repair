\set ON_ERROR_STOP on
\pset pager off

-- =====================================================================
-- خيار إظهار مشاهدات المنشورات (20280119000000) — PostgreSQL فقط، بلا Supabase.
--
-- التشغيل (وظيفة aani-post-views-sql في CI، PostgreSQL مؤقت):
--   harness/aani_post_views_schema.sql
--   -> 20280118000000_aani_post_views.sql
--   -> اختبار مشاهدات المنشورات
--   -> 20280119000000_profile_show_post_views.sql
--   -> هذا الملف
--
-- يثبت:
--   1. العمود show_post_views boolean NOT NULL DEFAULT false لكل الحسابات.
--   2. قراءة العمود ممنوحة لـauthenticated، وتعديله لصاحب الحساب وحده وفق
--      سياسة UPDATE الحالية (id = auth.uid())، ولا تعديل لـanon.
--   3. صاحب الحساب يغيّر قيمته لصفه فقط، ولا يمسّ صف حساب آخر.
-- =====================================================================

begin;

do $$
declare
  v_column record;
begin
  select data_type, is_nullable, column_default
    into v_column
  from information_schema.columns
  where table_schema = 'public'
    and table_name = 'profiles'
    and column_name = 'show_post_views';

  if v_column is null then
    raise exception 'ASSERT: profiles.show_post_views column must exist';
  end if;

  if v_column.data_type <> 'boolean'
     or v_column.is_nullable <> 'NO'
     or v_column.column_default not like 'false%' then
    raise exception 'ASSERT: show_post_views must be boolean NOT NULL DEFAULT false, got (%, %, %)',
      v_column.data_type, v_column.is_nullable, v_column.column_default;
  end if;

  if not has_column_privilege('authenticated', 'public.profiles', 'show_post_views', 'select') then
    raise exception 'ASSERT: authenticated must read show_post_views';
  end if;

  if not has_column_privilege('authenticated', 'public.profiles', 'show_post_views', 'update') then
    raise exception 'ASSERT: authenticated must be able to update its own show_post_views';
  end if;

  if has_column_privilege('anon', 'public.profiles', 'show_post_views', 'update') then
    raise exception 'ASSERT: anon must not update show_post_views';
  end if;

  raise notice 'PASS: show_post_views column metadata and privileges are correct';
end $$;

insert into auth.users (id, email) values
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1', 'pv_show_one@test.local'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'pv_show_two@test.local')
on conflict (id) do nothing;

insert into public.profiles (id, username) values
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1', 'pv_show_one'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'pv_show_two')
on conflict (id) do nothing;

do $$
begin
  if (select show_post_views from public.profiles
      where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1') is not false then
    raise exception 'ASSERT: show_post_views must default to false for existing accounts';
  end if;

  if (select show_post_views from public.profiles
      where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2') is not false then
    raise exception 'ASSERT: show_post_views must default to false for new accounts';
  end if;

  raise notice 'PASS: show_post_views defaults to false';
end $$;

-- صاحب الحساب يعدّل عموده وحده تحت RLS وسياسة التحديث الحالية.
select set_config('request.jwt.claim.sub', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1', true);
set local role authenticated;

do $$
declare
  v_rows integer;
  v_value boolean;
begin
  update public.profiles
  set show_post_views = true
  where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then
    raise exception 'ASSERT: the owner must be able to update their own show_post_views';
  end if;

  -- صف حساب آخر خارج نطاق RLS: لا يتغير شيء.
  update public.profiles
  set show_post_views = true
  where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
  get diagnostics v_rows = row_count;
  if v_rows <> 0 then
    raise exception 'ASSERT: the owner must not update another profile''s show_post_views';
  end if;

  select show_post_views into v_value
  from public.profiles
  where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
  if v_value is not true then
    raise exception 'ASSERT: the owner update must persist';
  end if;

  raise notice 'PASS: only the account owner can toggle show_post_views';
end $$;

reset role;

do $$
declare
  v_refused boolean := false;
begin
  execute 'set local role anon';
  begin
    update public.profiles
    set show_post_views = true
    where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
  exception when insufficient_privilege then
    v_refused := true;
  end;
  execute 'reset role';

  if not v_refused then
    raise exception 'ASSERT: anon must be refused when updating show_post_views';
  end if;

  if (select show_post_views from public.profiles
      where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2') is not false then
    raise exception 'ASSERT: another account''s show_post_views must remain false';
  end if;

  raise notice 'PASS: anon cannot modify show_post_views';
end $$;

rollback;

\echo 'ALL PROFILE SHOW POST VIEWS SQL TESTS PASSED'
