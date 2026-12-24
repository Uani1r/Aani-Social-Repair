\set ON_ERROR_STOP on
\pset pager off

-- =====================================================================
-- مشاهدات المنشورات (20280118000000) — PostgreSQL فقط، بلا Supabase حقيقي.
--
-- التشغيل (وظيفة aani-post-views-sql في CI، PostgreSQL مؤقت):
--   harness/aani_post_views_schema.sql
--   -> 20280118000000_aani_post_views.sql
--   -> هذا الملف
--
-- يثبت:
--   1. نجاح تطبيق الترحيل: الجدول، المفتاح الأساسي (post_id, viewer_id)،
--      RLS، منع القراءة المباشرة للهويات، والصلاحيات التنفيذية الصحيحة.
--   2. منع احتساب المشاهدة نفسها أكثر من مرة للحساب نفسه على المنشور نفسه.
--   3. استثناء صاحب المنشور من المشاهدات.
--   4. قراءة الأعداد فقط بلا كشف هويات المشاهدين.
--   5. منع قراءة عدد منشور لا يملك المشاهد صلاحية رؤيته (حساب خاص أو منشور
--      visibility = private)، ومنع تسجيل مشاهدة له أيضاً.
--
-- يعمل داخل معاملة ويُعيد التراجع؛ لا يغيّر بيانات دائمة.
-- =====================================================================

begin;

insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'pv_owner_public@test.local'),
  ('22222222-2222-4222-8222-222222222222', 'pv_owner_private@test.local'),
  ('33333333-3333-4333-8333-333333333333', 'pv_follower@test.local'),
  ('44444444-4444-4444-8444-444444444444', 'pv_stranger@test.local')
on conflict (id) do nothing;

insert into public.profiles (id, username, is_private) values
  ('11111111-1111-4111-8111-111111111111', 'pv_owner_public', false),
  ('22222222-2222-4222-8222-222222222222', 'pv_owner_private', true),
  ('33333333-3333-4333-8333-333333333333', 'pv_follower', false),
  ('44444444-4444-4444-8444-444444444444', 'pv_stranger', false)
on conflict (id) do nothing;

insert into public.follows (follower_id, following_id) values
  ('33333333-3333-4333-8333-333333333333', '22222222-2222-4222-8222-222222222222')
on conflict do nothing;

insert into public.posts (id, user_id, content, visibility) values
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
    '11111111-1111-4111-8111-111111111111',
    'منشور عام لصاحب حساب عام',
    'public'
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
    '22222222-2222-4222-8222-222222222222',
    'منشور عام لصاحب حساب خاص',
    'public'
  ),
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
    '11111111-1111-4111-8111-111111111111',
    'منشور خاص لصاحب حساب عام',
    'private'
  )
on conflict (id) do nothing;

-- ---------------------------------------------------------------------
-- 1) نجاح تطبيق الترحيل: البنية والصلاحيات
-- ---------------------------------------------------------------------
do $$
declare
  v_result text;
begin
  if to_regclass('public.post_views') is null then
    raise exception 'ASSERT: public.post_views was not created by the migration';
  end if;

  if not (select relrowsecurity from pg_class where oid = 'public.post_views'::regclass) then
    raise exception 'ASSERT: RLS must be enabled on public.post_views';
  end if;

  if not exists (
    select 1
    from pg_constraint as con
    where con.conrelid = 'public.post_views'::regclass
      and con.contype = 'p'
      and pg_catalog.pg_get_constraintdef(con.oid) = 'PRIMARY KEY (post_id, viewer_id)'
  ) then
    raise exception 'ASSERT: the unique (post_id, viewer_id) primary key is missing';
  end if;

  if exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'post_views'
  ) then
    raise exception 'ASSERT: post_views must not expose direct row policies to clients';
  end if;

  if has_table_privilege('anon', 'public.post_views', 'select')
     or has_table_privilege('authenticated', 'public.post_views', 'select')
     or has_table_privilege('anon', 'public.post_views', 'insert')
     or has_table_privilege('authenticated', 'public.post_views', 'insert') then
    raise exception 'ASSERT: direct table privileges on post_views must stay revoked';
  end if;

  if not has_function_privilege('authenticated', 'public.aani_record_post_view(uuid)', 'execute')
     or not has_function_privilege('authenticated', 'public.aani_get_post_view_counts(uuid[])', 'execute')
     or not has_function_privilege('anon', 'public.aani_get_post_view_counts(uuid[])', 'execute') then
    raise exception 'ASSERT: required EXECUTE grants are missing';
  end if;

  if has_function_privilege('anon', 'public.aani_record_post_view(uuid)', 'execute') then
    raise exception 'ASSERT: aani_record_post_view must stay authenticated-only';
  end if;

  v_result := pg_get_function_result('public.aani_get_post_view_counts(uuid[])'::regprocedure);
  if v_result not like '%post_id%'
     or v_result not like '%view_count%'
     or position('viewer_id' in v_result) > 0 then
    raise exception 'ASSERT: counts RPC must return only post_id and view_count, got %', v_result;
  end if;

  raise notice 'PASS: migration structure, key, RLS and grants are present';
end $$;

-- ---------------------------------------------------------------------
-- 2) منع تكرار المشاهدة للحساب نفسه على المنشور نفسه
-- ---------------------------------------------------------------------
select set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', true);

do $$
declare
  v_first bigint;
  v_second bigint;
  v_duplicate_refused boolean := false;
begin
  v_first := public.aani_record_post_view('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1');
  v_second := public.aani_record_post_view('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1');

  if v_first <> 1 or v_second <> 1 then
    raise exception 'ASSERT: repeated view must keep count at 1, got % then %', v_first, v_second;
  end if;

  if (select count(*) from public.post_views
      where post_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1') <> 1 then
    raise exception 'ASSERT: repeated view created more than one row';
  end if;

  begin
    insert into public.post_views (post_id, viewer_id)
    values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', '33333333-3333-4333-8333-333333333333');
  exception when unique_violation then
    v_duplicate_refused := true;
  end;

  if not v_duplicate_refused then
    raise exception 'ASSERT: the unique constraint must refuse a duplicate viewer row';
  end if;

  raise notice 'PASS: the same viewer counts once per post';
end $$;

-- ---------------------------------------------------------------------
-- 3) استثناء صاحب المنشور من المشاهدات
-- ---------------------------------------------------------------------
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);

do $$
declare
  v_count bigint;
begin
  v_count := public.aani_record_post_view('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1');
  if v_count <> 1 then
    raise exception 'ASSERT: owner call must return the existing count (1), got %', v_count;
  end if;

  if exists (
    select 1 from public.post_views
    where post_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
      and viewer_id = '11111111-1111-4111-8111-111111111111'
  ) then
    raise exception 'ASSERT: the post owner must not have a view row';
  end if;

  -- منشور خاص لصاحب المنشور: يراه لكن مشاهدته لا تُسجَّل.
  v_count := public.aani_record_post_view('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3');
  if v_count <> 0 then
    raise exception 'ASSERT: owner view of their private post must not increment the count';
  end if;

  if exists (
    select 1 from public.post_views
    where post_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3'
  ) then
    raise exception 'ASSERT: owner view of their private post must not insert a row';
  end if;

  raise notice 'PASS: the owner view is excluded';
end $$;

-- ---------------------------------------------------------------------
-- 4) قراءة الأعداد فقط بلا هويات، مع تحديث العدد بعد مشاهدة زائر ثانٍ
-- ---------------------------------------------------------------------
select set_config('request.jwt.claim.sub', '44444444-4444-4444-8444-444444444444', true);

do $$
declare
  v_count bigint;
begin
  v_count := public.aani_record_post_view('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1');
  if v_count <> 2 then
    raise exception 'ASSERT: a second viewer must raise the count to 2, got %', v_count;
  end if;
  raise notice 'PASS: a second viewer increments the count';
end $$;

select set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', true);

do $$
declare
  v_count bigint;
  v_rows integer;
  v_denied boolean := false;
begin
  select view_count into v_count
  from public.aani_get_post_view_counts(array['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'::uuid]);

  if v_count <> 2 then
    raise exception 'ASSERT: the allowed viewer must read count 2, got %', v_count;
  end if;

  select count(*) into v_rows
  from public.aani_get_post_view_counts(array['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'::uuid]);
  if v_rows <> 1 then
    raise exception 'ASSERT: the counts RPC must return one aggregated row per visible post';
  end if;

  -- لا قراءة مباشرة لجدول المشاهدات من دور authenticated: لا هويات ولا صفوف.
  execute 'set local role authenticated';
  begin
    perform 1 from public.post_views limit 1;
  exception when insufficient_privilege then
    v_denied := true;
  end;
  execute 'reset role';

  if not v_denied then
    raise exception 'ASSERT: authenticated must not read post_views rows directly';
  end if;

  raise notice 'PASS: counts are readable without exposing viewer identities';
end $$;

-- ---------------------------------------------------------------------
-- 5) احترام صلاحية رؤية المنشور (حساب خاص ومنشور visibility = private)
-- ---------------------------------------------------------------------
select set_config('request.jwt.claim.sub', '44444444-4444-4444-8444-444444444444', true);

do $$
declare
  v_rows integer;
  v_refused boolean := false;
begin
  -- الغريب لا يرى منشور صاحب الحساب الخاص (لا متابعة معتمدة).
  select count(*) into v_rows
  from public.aani_get_post_view_counts(array['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2'::uuid]);
  if v_rows <> 0 then
    raise exception 'ASSERT: a stranger must not read the private-account post count';
  end if;

  begin
    perform public.aani_record_post_view('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2');
  exception when insufficient_privilege then
    v_refused := true;
  end;
  if not v_refused then
    raise exception 'ASSERT: a stranger view on a private-account post must be refused';
  end if;

  if exists (
    select 1 from public.post_views
    where post_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2'
  ) then
    raise exception 'ASSERT: a refused view must not insert a row';
  end if;

  -- المنشور الخاص لا يُقرأ إلا لصاحبه.
  select count(*) into v_rows
  from public.aani_get_post_view_counts(array['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3'::uuid]);
  if v_rows <> 0 then
    raise exception 'ASSERT: a non-owner must not read a private-visibility post count';
  end if;

  raise notice 'PASS: a stranger cannot read or record views on inaccessible posts';
end $$;

-- المتابع المعتمد يرى منشور الحساب الخاص ويسجّل مشاهدته.
select set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', true);

do $$
declare
  v_count bigint;
  v_rows integer;
  v_refused boolean := false;
begin
  select count(*) into v_rows
  from public.aani_get_post_view_counts(array['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2'::uuid]);
  if v_rows <> 1 then
    raise exception 'ASSERT: an approved follower must see the private-account post count row';
  end if;

  select view_count into v_count
  from public.aani_get_post_view_counts(array['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2'::uuid]);
  if v_count <> 0 then
    raise exception 'ASSERT: initial visible count must be 0, got %', v_count;
  end if;

  v_count := public.aani_record_post_view('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2');
  if v_count <> 1 then
    raise exception 'ASSERT: an approved follower view must count once, got %', v_count;
  end if;

  -- المتابع المعتمد لا يرى منشور visibility = private لصاحبه الآخر.
  select count(*) into v_rows
  from public.aani_get_post_view_counts(array['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3'::uuid]);
  if v_rows <> 0 then
    raise exception 'ASSERT: a follower must not read a private-visibility post count';
  end if;

  begin
    perform public.aani_record_post_view('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3');
  exception when insufficient_privilege then
    v_refused := true;
  end;
  if not v_refused then
    raise exception 'ASSERT: a follower view on a private-visibility post must be refused';
  end if;

  raise notice 'PASS: an approved follower can read and record the private-account post';
end $$;

-- صاحب الحساب الخاص يرى العدد، ولا تزيد مشاهدته العدد.
select set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);

do $$
declare
  v_count bigint;
begin
  select view_count into v_count
  from public.aani_get_post_view_counts(array['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2'::uuid]);
  if v_count <> 1 then
    raise exception 'ASSERT: the private-account owner must read count 1, got %', v_count;
  end if;

  v_count := public.aani_record_post_view('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2');
  if v_count <> 1 then
    raise exception 'ASSERT: the owner view must not increment the count, got %', v_count;
  end if;

  if (select count(*) from public.post_views
      where post_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2') <> 1 then
    raise exception 'ASSERT: the owner view must not insert a row';
  end if;

  raise notice 'PASS: the private-account owner reads the count and is excluded from views';
end $$;

-- الزائر المجهول يقرأ عدد المنشور العام فقط، ولا يرى منشورات الحساب الخاص أو الخاص visibility.
select set_config('request.jwt.claim.sub', '', true);

do $$
declare
  v_count bigint;
  v_rows integer;
begin
  select view_count into v_count
  from public.aani_get_post_view_counts(array['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'::uuid]);
  if v_count <> 2 then
    raise exception 'ASSERT: an anonymous visitor must read the public post count 2, got %', v_count;
  end if;

  select count(*) into v_rows
  from public.aani_get_post_view_counts(array[
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2'::uuid,
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3'::uuid
  ]);
  if v_rows <> 0 then
    raise exception 'ASSERT: an anonymous visitor must not read private-account or private-visibility counts';
  end if;

  raise notice 'PASS: anonymous count reads respect post and account privacy';
end $$;

rollback;

\echo 'ALL POST VIEW SQL TESTS PASSED'
