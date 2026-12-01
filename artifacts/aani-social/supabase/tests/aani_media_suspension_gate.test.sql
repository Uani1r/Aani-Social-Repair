-- =====================================================================
-- اختبار بوابة التعطيل على مسار الوسائط (storage.objects + media_assets)
-- =====================================================================
-- يُشغَّل في القاعدة نفسها التي تحمل: تعريف aani_public_profile الحقيقي،
-- وسياسات الوسائط (20270206000000 و20270207000000)، والتعطيل والطعون،
-- والغلاف والتصنيف، ثم بوابة الملف العام (20271209000000) وبوابة الوسائط
-- (20271210000000). لا يستخدم Supabase الإنتاجي.
--
-- يثبت:
--   * bucket الوسائط خاص ⇒ مسار /object/public/ لم يعد يخدم وسائط المجتمع.
--   * الحساب العادي يقرأ صفوف الوسائط المسموح بها (فتُوقَّع لها روابط).
--   * الحساب المعطّل لا يقرأ أي صف في bucket الوسائط ولا في media_assets ⇒
--     لا قائمة ولا رابط موقّع (التوقيع يشترط قراءة الصف).
--   * المعطّل يبقى يقرأ مرفق طعنه في bucket الطعون (لا تُقفل شاشة الطعن).
--   * الحساب العادي لا يتأثر، وبعد قبول الطعن تعود قراءة الوسائط.
--
-- حدّ صريح: سلوك HTTP لمسارات Storage (/object/public و/object/sign)
-- يملكه خدمة Storage لا Postgres؛ المُثبت هنا هو الشرطان اللذان يحكمانه:
-- bucket خاص، ولا صف مقروء للمعطّل. ووسائط ImageKit (الرفع الحالي) خارج
-- قاعدة البيانات وتحميها توقيع ImageKit وحده.
-- =====================================================================

\set ON_ERROR_STOP on

\set A 'a0000000-0000-0000-0000-000000000001'
\set B 'a0000000-0000-0000-0000-000000000004'
\set adm1 'a0000000-0000-0000-0000-000000000002'
-- المسار كما يصل إلى السياسة: اسم الكائن في الـbucket، ويبدأ بمعرّف صاحبه.
\set mA 'a0000000-0000-0000-0000-000000000001/posts/a.jpg'
\set mB 'a0000000-0000-0000-0000-000000000004/posts/b.jpg'

create or replace function public.aani_media_test_assert(p_condition boolean, p_message text)
returns void
language plpgsql
as $$
begin
  if p_condition is not true then
    raise exception 'ASSERT: %', p_message;
  end if;
end
$$;

-- =====================================================================
-- 1) البنية: بوابة، bucket خاص، وثلاث سياسات قراءة
-- =====================================================================
do $$
declare
  v_source text;
begin
  if to_regprocedure('public.aani_can_read_media_object_gated(text)') is null then
    raise exception 'ASSERT: the media gate is missing';
  end if;
  if not exists (
    select 1 from pg_proc
    where oid = 'public.aani_can_read_media_object_gated(text)'::regprocedure
      and prosecdef and provolatile = 's'
      and proconfig::text like '%search_path=%'
  ) then
    raise exception 'ASSERT: the media gate must be definer stable with a pinned search_path';
  end if;
  select proc.prosrc into v_source
  from pg_proc as proc
  where proc.oid = 'public.aani_can_read_media_object_gated(text)'::regprocedure;
  if coalesce(v_source, '') not like '%aani_current_account_suspended%' then
    raise exception 'ASSERT: the media gate must check the caller suspension first';
  end if;
  if coalesce(v_source, '') not like '%aani_can_read_media_object%' then
    raise exception 'ASSERT: the media gate must forward to the reviewed media decision';
  end if;

  if has_function_privilege('anon', 'public.aani_can_read_media_object_gated(text)', 'execute') then
    raise exception 'ASSERT: anon must not execute the media gate';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_can_read_media_object_gated(text)', 'execute') then
    raise exception 'ASSERT: authenticated must execute the media gate';
  end if;

  if to_regclass('public.aani_can_read_media_object(text)') is not null
     and to_regprocedure('public.aani_can_read_media_object(text)') is null then
    raise exception 'ASSERT: the reviewed media decision must keep its signature';
  end if;

  if not exists (select 1 from storage.buckets where id = 'aani-media') then
    raise exception 'ASSERT: the media bucket must exist in this database';
  end if;
  if (select bucket.public from storage.buckets as bucket where bucket.id = 'aani-media') then
    raise exception 'ASSERT: the media bucket must be private (a public bucket bypasses RLS)';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'Aani media is readable by signed-in users'
      and permissive = 'PERMISSIVE' and cmd = 'SELECT'
  ) then
    raise exception 'ASSERT: the permissive media read policy is missing';
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'aani_media_objects_read_guard'
      and permissive = 'RESTRICTIVE' and cmd = 'SELECT'
  ) then
    raise exception 'ASSERT: the restrictive media guard is missing';
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'aani_media_suspended_block'
      and permissive = 'RESTRICTIVE' and cmd = 'SELECT'
  ) then
    raise exception 'ASSERT: the suspended media block is missing';
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'media_assets'
      and policyname = 'aani_block_suspended_select'
      and permissive = 'RESTRICTIVE' and cmd = 'SELECT'
  ) then
    raise exception 'ASSERT: the media_assets suspended block is missing';
  end if;
end
$$;

-- =====================================================================
-- 2) حساب عادي: يقرأ الوسائط المسموح بها (فتُوقَّع لها روابط)
-- =====================================================================
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'A', false);

select public.aani_media_test_assert(
  public.aani_can_read_media_object_gated(:'mB') is true,
  'a normal account must read media it is allowed to read'
);
select public.aani_media_test_assert(
  (select count(*) from storage.objects
   where bucket_id = 'aani-media' and name = :'mB') = 1,
  'a normal account must select the media row (a signed URL needs it)'
);
select public.aani_media_test_assert(
  (select count(*) from storage.objects where bucket_id = 'aani-media') = 2,
  'a normal account must select the readable media rows'
);
select public.aani_media_test_assert(
  (select count(*) from public.media_assets) = 2,
  'a normal account must read the media asset rows'
);

-- =====================================================================
-- 3) تعطيل الحساب الثاني: لا صف وسائط ولا سجل، والعادي لا يتأثر
-- =====================================================================
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);
select (public.aani_admin_suspend_user(
  :'B'::uuid, 'تعطيل لاختبار مسار الوسائط', null
) ->> 'suspension_id') as media_susp \gset

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'B', false);

select public.aani_media_test_assert(
  public.aani_can_read_media_object_gated(:'mB') is false,
  'the media gate must be false for a suspended account'
);
select public.aani_media_test_assert(
  (select count(*) from storage.objects where bucket_id = 'aani-media') = 0,
  'a suspended account must not select any media row (no signed URL possible)'
);
select public.aani_media_test_assert(
  (select count(*) from storage.objects
   where bucket_id = 'aani-media' and name = :'mA') = 0,
  'a suspended account must not select another account media row'
);
select public.aani_media_test_assert(
  (select count(*) from public.media_assets) = 0,
  'a suspended account must not read the media asset rows'
);
-- مرفق طعنه في bucket الطعون يبقى مقروءاً: لا تُقفل شاشة الطعن.
select public.aani_media_test_assert(
  (select count(*) from storage.objects
   where bucket_id = 'appeal-attachments'
     and name = 'a0000000-0000-0000-0000-000000000004/scope-b.png') = 1,
  'the suspended account must still read its own appeal attachment'
);

-- العادي أثناء تعطيل الآخر: ما زال يقرأ الوسائط المسموح بها.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'A', false);
select public.aani_media_test_assert(
  (select count(*) from storage.objects where bucket_id = 'aani-media') = 2,
  'a normal account must not be affected by another account suspension'
);

-- =====================================================================
-- 4) الطعن ثم القبول: تعود قراءة الوسائط
-- =====================================================================
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'B', false);
select (public.aani_admin_submit_appeal(
  'سبب واضح لاختبار وسائط التعطيل',
  'a0000000-0000-0000-0000-000000000004/scope-b.png'
) ->> 'appeal_id') as media_appeal \gset

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);
select public.aani_media_test_assert(
  (public.aani_admin_review_appeal(:'media_appeal'::uuid, 'accepted', 'قبول لاختبار الوسائط') ->> 'ok')::boolean,
  'the reviewer must accept the appeal'
);

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'B', false);
select public.aani_media_test_assert(
  (public.aani_admin_my_suspension() ->> 'suspended')::boolean is false,
  'the accepted appeal must reinstate the account'
);
select public.aani_media_test_assert(
  public.aani_can_read_media_object_gated(:'mB') is true,
  'after reinstatement the media gate must allow what it allowed before'
);
select public.aani_media_test_assert(
  (select count(*) from storage.objects where bucket_id = 'aani-media') = 2,
  'after reinstatement the media rows must be selectable again'
);
select public.aani_media_test_assert(
  (select count(*) from public.media_assets) = 2,
  'after reinstatement the media asset rows must be readable again'
);

-- =====================================================================
-- 5) غير المسجّل: لا بوابة ولا صف
-- =====================================================================
reset role;
select set_config('request.jwt.claim.sub', '', false);
set role anon;

do $$
begin
  if has_function_privilege('anon', 'public.aani_can_read_media_object_gated(text)', 'execute') then
    raise exception 'ASSERT: anon must not execute the media gate';
  end if;
  if (select count(*) from storage.objects where bucket_id = 'aani-media') <> 0 then
    raise exception 'ASSERT: anon must not select any media row';
  end if;
end
$$;

reset role;
select set_config('request.jwt.claim.sub', '', false);

\echo 'asserted: the media bucket is private, so /object/public/ serves no community media,'
\echo 'asserted: a normal account selects the readable media rows (for signed URLs),'
\echo 'asserted: a suspended account selects no media row and no media_assets row,'
\echo 'asserted: the suspended account still reads its own appeal attachment,'
\echo 'asserted: access returns after the appeal is accepted, and anon gets nothing,'
\echo 'NOT asserted here: the Storage HTTP endpoints themselves and ImageKit signing (outside Postgres).'


-- =====================================================================
-- 6) الرفع: المعطّل لا يرفع إلى وسائط المجتمع، ومرفق طعنه يبقى ممكناً
-- =====================================================================
-- ما يُثبت: سياسة restrictive (20271211000000) تمنع المعطّل من الإدراج في
-- bucket `aani-media` وفي `media_assets`، ولا تمسّ bucket آخر (مرفق الطعن).
-- الحساب العادي لا يتأثر، وبعد إعادة التفعيل يعود الرفع.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);
select (public.aani_admin_suspend_user(
  :'B'::uuid, 'تعطيل لاختبار رفع الوسائط', null
) ->> 'suspension_id') as media_upload_susp \gset

reset role;
create or replace function public.aani_media_insert_probe(
  p_bucket text, p_name text, p_owner uuid
) returns text
language plpgsql
as $$
begin
  insert into storage.objects (bucket_id, name, owner, owner_id, metadata)
  values (p_bucket, p_name, p_owner, p_owner::text,
          '{"mimetype": "image/jpeg", "size": "1"}'::jsonb);
  return 'inserted';
exception when insufficient_privilege then
  return 'denied';
end
$$;

create or replace function public.aani_media_asset_insert_probe(
  p_owner uuid, p_url text
) returns text
language plpgsql
as $$
begin
  insert into public.media_assets (owner_id, media_url) values (p_owner, p_url);
  return 'inserted';
exception when insufficient_privilege then
  return 'denied';
end
$$;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname = 'aani_media_suspended_upload_block'
      and permissive = 'RESTRICTIVE' and cmd = 'INSERT'
  ) then
    raise exception 'ASSERT: the suspended upload block on storage.objects is missing';
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'media_assets'
      and policyname = 'aani_block_suspended_insert'
      and permissive = 'RESTRICTIVE' and cmd = 'INSERT'
  ) then
    raise exception 'ASSERT: the suspended insert block on media_assets is missing';
  end if;
end
$$;

set role authenticated;
select set_config('request.jwt.claim.sub', :'B', false);
select public.aani_media_test_assert(
  public.aani_media_insert_probe('aani-media', :'B' || '/posts/blocked.jpg', :'B'::uuid) = 'denied',
  'a suspended account must not upload into the community media bucket'
);
select public.aani_media_test_assert(
  public.aani_media_insert_probe('appeal-attachments', :'B' || '/appeal.png', :'B'::uuid) = 'inserted',
  'a suspended account must still upload its own appeal attachment'
);
select public.aani_media_test_assert(
  public.aani_media_asset_insert_probe(:'B'::uuid, :'B' || '/posts/blocked.jpg') = 'denied',
  'a suspended account must not insert a media asset row'
);

-- الحساب العادي: يرفع إلى مجلده وحده ولا يرفع إلى مجلد غيره.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'A', false);
select public.aani_media_test_assert(
  public.aani_media_insert_probe('aani-media', :'A' || '/posts/allowed.jpg', :'A'::uuid) = 'inserted',
  'a normal account must upload into its own media folder'
);
select public.aani_media_test_assert(
  public.aani_media_insert_probe('aani-media', :'B' || '/posts/spoof.jpg', :'A'::uuid) = 'denied',
  'a normal account must not upload into another account folder'
);
select public.aani_media_test_assert(
  public.aani_media_asset_insert_probe(:'A'::uuid, :'A' || '/posts/allowed.jpg') = 'inserted',
  'a normal account must insert its own media asset row'
);

-- بعد إعادة التفعيل: الرفع يعود للمعطّل السابق.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'adm1', false);
select public.aani_media_test_assert(
  public.aani_admin_reinstate_user(
    :'media_upload_susp'::uuid, 'إعادة بعد اختبار رفع الوسائط'
  ) ->> 'ok' is not null,
  'the suspension must be liftable after the upload checks'
);

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'B', false);
select public.aani_media_test_assert(
  public.aani_media_insert_probe('aani-media', :'B' || '/posts/after-reinstatement.jpg', :'B'::uuid) = 'inserted',
  'upload must return after the suspension is lifted'
);

\echo 'asserted: a suspended account cannot upload into aani-media and cannot insert media_assets rows,'
\echo 'asserted: a suspended account still uploads its own appeal attachment,'
\echo 'asserted: a normal account uploads only into its own folder, and upload returns after reinstatement.'
