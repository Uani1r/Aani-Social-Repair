-- =====================================================================
-- Aani Social — بوابة التعطيل على مسار الوسائط الحقيقي
-- الإصدار: 20271210000000
-- =====================================================================
-- ⚠️ للمراجعة فقط — لا يُطبَّق على الإنتاج من هذه المهمة.
--
-- المشكلة المركّبة (من فحص المسار الفعلي):
--   1) 20270119000000 تُعيد bucket `aani-media` إلى public = true. في bucket
--      عام تُخدم الملفات من /storage/v1/object/public/... **بلا RLS**، فأي سياسة
--      على storage.objects لا تحمي هذا المسار. السياسة وحدها شكلية هنا.
--   2) 20270206000000 حذفت السياسة المتساهلة وأبقت سياسة restrictive وحدها،
--      ولا سياسة permissive بعدها — فلا يقرأ أحد وسائط التخزين القديمة إطلاقاً
--      (لا رابط موقّع ولا قائمة)، ومسار الصور مكسور بدل أن يكون محكوماً.
--   3) لا شيء يمنع الحساب المعطّل من قراءة وسائط المجتمع: سياسة التعطيل في
--      20271206000000 تسري على جداول المجتمع، لا على storage.objects ولا على
--      public.media_assets.
--
-- الإصلاح (مسار الوصول نفسه، لا سياسة على الورق):
--   أ) bucket `aani-media` يصبح private ⇒ /object/public/ لم يعد يخدم شيئاً.
--   ب) سياسة permissive تقرأ الوسائط المسموح بها للحساب المسجّل العادي.
--   ج) سياسة restrictive تمنع **كل** صف في bucket الوسائط عن الحساب المعطّل،
--      مهما كان قرار الدالة — فلا قائمة ولا رابط موقّع (توقيع الرابط يشترط
--      قراءة الصف).
--   د) دالة بوابة `aani_can_read_media_object_gated` تُعيد false للمعطّل قبل
--      نداء الدالة الأصلية، وتُستخدم في السياستين.
--   هـ) restrictive على public.media_assets (سجلات الوسائط) بنفس المنع.
--   و) التحقق داخل الترحيل: الـbucket خاص، والسياستين موجودتان بالشكل الصحيح،
--      والدالة definer/stable/search_path وتتحقق من التعطيل أولاً.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0) شروط مسبقة
-- ---------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.aani_can_read_media_object(text)') is null then
    raise exception 'apply 20270206000000 and 20270207000000 before 20271210000000';
  end if;
  if to_regprocedure('public.aani_current_account_suspended()') is null then
    raise exception 'apply 20271206000000 before 20271210000000';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 1) دالة البوابة: لا قراءة وسائط لحساب معطّل
-- ---------------------------------------------------------------------
create or replace function public.aani_can_read_media_object_gated(p_object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- الحساب المعطّل: لا وسائط مجتمع بأي قرار.
  if public.aani_current_account_suspended() then
    return false;
  end if;
  return public.aani_can_read_media_object(p_object_name);
end;
$$;

revoke all on function public.aani_can_read_media_object_gated(text) from public, anon;
grant execute on function public.aani_can_read_media_object_gated(text) to authenticated;

-- ---------------------------------------------------------------------
-- 2) bucket الوسائط: private (يقتل مسار /object/public/ بلا RLS)
-- ---------------------------------------------------------------------
do $$
declare
  v_bucket boolean;
begin
  if to_regclass('storage.buckets') is null then
    raise warning 'storage.buckets غير موجود — بلا bucket الوسائط في هذه القاعدة';
    return;
  end if;

  update storage.buckets
     set public = false
   where id = 'aani-media';

  select bucket.public into v_bucket
  from storage.buckets as bucket
  where bucket.id = 'aani-media';

  if v_bucket is null then
    raise warning 'لا bucket باسم aani-media في هذه القاعدة — الوسائط الحالية على ImageKit (راجع docs/PRIVATE_MEDIA_AR.md)';
    return;
  end if;
  if v_bucket then
    raise exception 'ASSERT: bucket aani-media ما زال عاماً — مسار /object/public/ يتجاوز RLS';
  end if;

  raise notice 'bucket aani-media صار خاصاً: /object/public/ لم يعد يخدم وسائط المجتمع';
end
$$;

-- ---------------------------------------------------------------------
-- 3) سياسات storage.objects: قراءة محكومة، ومنع تام للمعطّل
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('storage.objects') is null then
    raise warning 'storage.objects غير موجود — تم تخطي سياسات الوسائط';
    return;
  end if;

  -- قراءة عادية: الوسائط المسموح بها فقط، وبعد بوابة التعطيل.
  execute 'drop policy if exists "Aani media is readable by signed-in users" on storage.objects';
  execute $policy$
    create policy "Aani media is readable by signed-in users" on storage.objects
      for select to authenticated
      using (
        bucket_id = 'aani-media'
        and public.aani_can_read_media_object_gated(name)
      )
  $policy$;

  -- حارس restrictive: البقّة الأخرى كما هي، ووسائط المجتمع بعد البوابة.
  execute 'drop policy if exists aani_media_objects_read_guard on storage.objects';
  execute $policy$
    create policy aani_media_objects_read_guard on storage.objects
      as restrictive for select to authenticated
      using (
        bucket_id <> 'aani-media'
        or public.aani_can_read_media_object_gated(name)
      )
  $policy$;

  -- منع التعطيل على bucket الوسائط مهما كان قرار الدالة.
  execute 'drop policy if exists aani_media_suspended_block on storage.objects';
  execute $policy$
    create policy aani_media_suspended_block on storage.objects
      as restrictive for select to authenticated
      using (
        bucket_id <> 'aani-media'
        or not public.aani_current_account_suspended()
      )
  $policy$;
end
$$;

-- ---------------------------------------------------------------------
-- 4) media_assets: سجلات الوسائط محجوبة عن المعطّل أيضاً
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('public.media_assets') is null then
    raise warning 'public.media_assets غير موجود — تم تخطي حارس سجلات الوسائط';
    return;
  end if;

  execute 'drop policy if exists aani_block_suspended_select on public.media_assets';
  execute $policy$
    create policy aani_block_suspended_select on public.media_assets
      as restrictive for select to authenticated
      using (not public.aani_current_account_suspended())
  $policy$;
end
$$;

-- ---------------------------------------------------------------------
-- 5) تحقق داخل الترحيل
-- ---------------------------------------------------------------------
do $$
declare
  v_source text;
begin
  if not exists (
    select 1 from pg_proc
    where oid = 'public.aani_can_read_media_object_gated(text)'::regprocedure
      and prosecdef
      and provolatile = 's'
      and proconfig::text like '%search_path=%'
  ) then
    raise exception 'ASSERT: the media gate must be a definer stable function with a pinned search_path';
  end if;

  select proc.prosrc into v_source
  from pg_proc as proc
  where proc.oid = 'public.aani_can_read_media_object_gated(text)'::regprocedure;
  if coalesce(v_source, '') not like '%aani_current_account_suspended%' then
    raise exception 'ASSERT: the media gate must check the caller suspension';
  end if;
  if coalesce(v_source, '') not like '%aani_can_read_media_object%' then
    raise exception 'ASSERT: the media gate must forward to the reviewed media decision';
  end if;

  if has_function_privilege('anon', 'public.aani_can_read_media_object_gated(text)', 'execute') then
    raise exception 'ASSERT: the media gate must not be anon-executable';
  end if;
  if not has_function_privilege('authenticated', 'public.aani_can_read_media_object_gated(text)', 'execute') then
    raise exception 'ASSERT: the media gate must be authenticated-executable (RLS needs it)';
  end if;

  if to_regclass('storage.buckets') is not null
     and exists (select 1 from storage.buckets where id = 'aani-media')
     and (select bucket.public from storage.buckets as bucket where bucket.id = 'aani-media') then
    raise exception 'ASSERT: the media bucket must stay private';
  end if;

  if to_regclass('storage.objects') is not null then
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
      raise exception 'ASSERT: the restrictive media read guard is missing';
    end if;
    if not exists (
      select 1 from pg_policies
      where schemaname = 'storage' and tablename = 'objects'
        and policyname = 'aani_media_suspended_block'
        and permissive = 'RESTRICTIVE' and cmd = 'SELECT'
    ) then
      raise exception 'ASSERT: the suspended media block is missing';
    end if;
  end if;

  if to_regclass('public.media_assets') is not null
     and not exists (
       select 1 from pg_policies
       where schemaname = 'public' and tablename = 'media_assets'
         and policyname = 'aani_block_suspended_select'
         and permissive = 'RESTRICTIVE' and cmd = 'SELECT'
     ) then
    raise exception 'ASSERT: media_assets lacks the suspended block';
  end if;
end
$$;

notify pgrst, 'reload schema';

commit;
