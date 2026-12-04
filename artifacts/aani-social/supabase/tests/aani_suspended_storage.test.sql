\set ON_ERROR_STOP on
\pset pager off

-- =====================================================================
-- قراءة التخزين المباشرة للحساب المعطّل (20271221000000) — PostgreSQL 17.
-- المخطط المصغّر يعرّف storage.buckets/storage.objects مع RLS، والبقّة
-- aani-media تبدأ عامة ليُثبت الترحيل أنه يجعلها خاصة.
--
-- 1) البقّة خاصة، وكل سياسة تخزين تُفحص **على حدة**: الوجود، النوع
--    (permissive/restrictive + SELECT)، والشرط الذي يستدعي البوابة.
-- 2) قارئ نشط: يرى صفوف صاحب نشط وحده (لا صف صاحب معطّل) قبل التعطيل.
-- 3) قارئ معطّل: لا يرى أي صف (حتى صفوفه).
-- 4) إعادة التفعيل تعيد الصفوف، وعودة التعطيل تحجبها.
-- 5) anon: لا صلاحية قراءة ولا سياسة له.
-- =====================================================================

insert into storage.objects (bucket_id, name, owner_id) values
  ('aani-media', 'aani/a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1/posts/x.jpg',
   'a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1'),
  ('aani-media', 'aani/a2a2a2a2-a2a2-42a2-82a2-a2a2a2a2a2a2/posts/y.jpg',
   'a2a2a2a2-a2a2-42a2-82a2-a2a2a2a2a2a2'),
  ('aani-media', 'processed/a2a2a2a2-a2a2-42a2-82a2-a2a2a2a2a2a2/e3e3e3e3-e3e3-43e3-83e3-e3e3e3e3e3e3.mp4',
   'a2a2a2a2-a2a2-42a2-82a2-a2a2a2a2a2a2');

-- ---------------------------------------------------------------------
-- 1) البقّة خاصة
-- ---------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from storage.buckets where id = 'aani-media') then
    raise exception 'ASSERT: bucket aani-media is missing';
  end if;
  if (select bucket.public from storage.buckets as bucket where bucket.id = 'aani-media') then
    raise exception 'ASSERT: bucket aani-media must be private';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 2) سياسة القراءة المتساهلة على حدة
-- ---------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'Aani media is readable by signed-in users'
  ) then
    raise exception 'ASSERT: the storage read policy is missing';
  end if;
end
$$;

do $$
begin
  if exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'Aani media is readable by signed-in users'
      and (permissive <> 'PERMISSIVE' or cmd <> 'SELECT')
  ) then
    raise exception 'ASSERT: the storage read policy must be a permissive SELECT policy';
  end if;
end
$$;

do $$
begin
  if exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'Aani media is readable by signed-in users'
      and coalesce(qual, '') not ilike '%aani_can_read_media_object_gated%'
  ) then
    raise exception 'ASSERT: the storage read policy must call the media gate';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 3) aani_media_objects_read_guard على حدة
-- ---------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'aani_media_objects_read_guard'
  ) then
    raise exception 'ASSERT: aani_media_objects_read_guard is missing';
  end if;
end
$$;

do $$
begin
  if exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'aani_media_objects_read_guard'
      and (permissive <> 'RESTRICTIVE' or cmd <> 'SELECT')
  ) then
    raise exception 'ASSERT: aani_media_objects_read_guard must be restrictive SELECT';
  end if;
end
$$;

do $$
begin
  if exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'aani_media_objects_read_guard'
      and coalesce(qual, '') not ilike '%aani_can_read_media_object_gated%'
  ) then
    raise exception 'ASSERT: aani_media_objects_read_guard must call the media gate';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 4) aani_media_suspended_block على حدة
-- ---------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'aani_media_suspended_block'
  ) then
    raise exception 'ASSERT: aani_media_suspended_block is missing';
  end if;
end
$$;

do $$
begin
  if exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'aani_media_suspended_block'
      and (permissive <> 'RESTRICTIVE' or cmd <> 'SELECT')
  ) then
    raise exception 'ASSERT: aani_media_suspended_block must be restrictive SELECT';
  end if;
end
$$;

do $$
begin
  if exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'aani_media_suspended_block'
      and coalesce(qual, '') not ilike '%aani_current_account_suspended%'
  ) then
    raise exception 'ASSERT: aani_media_suspended_block must check the viewer suspension';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 5) anon: لا صلاحية ولا سياسة
-- ---------------------------------------------------------------------
do $$
begin
  if has_table_privilege('anon', 'storage.objects', 'SELECT') then
    raise exception 'ASSERT: anon must not read storage.objects';
  end if;
  if exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname in (
        'Aani media is readable by signed-in users',
        'aani_media_objects_read_guard',
        'aani_media_suspended_block'
      )
      and ('anon' = any(roles) or 'public' = any(roles))
  ) then
    raise exception 'ASSERT: no storage policy may target anon or PUBLIC';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 6) قارئ نشط: صفوف صاحب نشط فقط
-- ---------------------------------------------------------------------
begin;
select set_config('aani.test_uid', 'a3a3a3a3-a3a3-43a3-83a3-a3a3a3a3a3a3', true);
select set_config('aani.test_suspended', 'false', true);
set local role authenticated;
do $$
declare
  v_rows integer;
begin
  select count(*) into v_rows from storage.objects where bucket_id = 'aani-media';
  if v_rows <> 2 then
    raise exception 'ASSERT: an active reader must see the two active rows, got %', v_rows;
  end if;
  if exists (
    select 1 from storage.objects
    where name = 'aani/a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1/posts/x.jpg'
  ) then
    raise exception 'ASSERT: a suspended owner''s storage row is still readable';
  end if;
end
$$;
reset role;
commit;

-- ---------------------------------------------------------------------
-- 7) قارئ معطّل: لا صفوف إطلاقاً
-- ---------------------------------------------------------------------
begin;
select set_config('aani.test_uid', 'a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1', true);
select set_config('aani.test_suspended', 'true', true);
set local role authenticated;
do $$
begin
  if exists (select 1 from storage.objects) then
    raise exception 'ASSERT: a suspended reader must not read any storage row';
  end if;
end
$$;
reset role;
commit;

-- ---------------------------------------------------------------------
-- 8) إعادة التفعيل تعيد الصفوف، وعودة التعطيل تحجبها
-- ---------------------------------------------------------------------
update public.aani_admin_suspensions
   set state = 'reinstated', end_at = null
 where user_id = 'a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1';

begin;
select set_config('aani.test_uid', 'a3a3a3a3-a3a3-43a3-83a3-a3a3a3a3a3a3', true);
select set_config('aani.test_suspended', 'false', true);
set local role authenticated;
do $$
declare
  v_rows integer;
begin
  select count(*) into v_rows from storage.objects where bucket_id = 'aani-media';
  if v_rows <> 3 then
    raise exception 'ASSERT: reinstatement must restore every storage row, got %', v_rows;
  end if;
end
$$;
reset role;
commit;

update public.aani_admin_suspensions
   set state = 'active', start_at = now(), end_at = null
 where user_id = 'a1a1a1a1-a1a1-41a1-81a1-a1a1a1a1a1a1';

begin;
select set_config('aani.test_uid', 'a3a3a3a3-a3a3-43a3-83a3-a3a3a3a3a3a3', true);
select set_config('aani.test_suspended', 'false', true);
set local role authenticated;
do $$
declare
  v_rows integer;
begin
  select count(*) into v_rows from storage.objects where bucket_id = 'aani-media';
  if v_rows <> 2 then
    raise exception 'ASSERT: a new suspension must hide the storage row again, got %', v_rows;
  end if;
end
$$;
reset role;
commit;

\echo 'suspended storage reads: all assertions passed'
